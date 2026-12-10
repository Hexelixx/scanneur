// Stockage local sur le téléphone : images via Filesystem (dossier privé de l'app),
// métadonnées des projets dans projects.json, réglages via Preferences.
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import type { FileStorage, MetaStorage } from '../core/projects';

const DIR = Directory.Data;
export const PROJECTS_DIR = 'projects';
export const PENDING_DIR = 'pending';
const META = 'projects.json';
const META_TMP = 'projects.json.tmp';

export const isNative = () => Capacitor.isNativePlatform();

export async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000; // évite « Maximum call stack size exceeded » sur les gros fichiers
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return btoa(bin);
}

export async function writeBlob(path: string, blob: Blob, directory: Directory = DIR): Promise<void> {
  await Filesystem.writeFile({ path, data: await blobToBase64(blob), directory, recursive: true });
}

let rootUri: string | null = null;
async function nativeUrl(path: string): Promise<string> {
  if (!rootUri) rootUri = (await Filesystem.getUri({ directory: DIR, path: '' })).uri.replace(/\/$/, '');
  return Capacitor.convertFileSrc(`${rootUri}/${path}`);
}

/** URL utilisable dans <img src> pour un fichier du dossier de l'app. */
export async function fileUrl(path: string): Promise<string> {
  if (isNative()) return nativeUrl(path);
  return URL.createObjectURL(await readBlob(path));
}

export async function readBlob(path: string, type = 'image/jpeg'): Promise<Blob> {
  if (isNative()) {
    const res = await fetch(await nativeUrl(path));
    if (!res.ok) throw new Error(`Lecture impossible : ${path}`);
    return res.blob();
  }
  const r = await Filesystem.readFile({ path, directory: DIR });
  const data = r.data;
  if (data instanceof Blob) return data;
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function deletePath(path: string): Promise<void> {
  await Filesystem.deleteFile({ path, directory: DIR }).catch(() => undefined);
}

export async function exists(path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path, directory: DIR });
    return true;
  } catch {
    return false;
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    const r = await Filesystem.readFile({ path, directory: DIR, encoding: Encoding.UTF8 });
    return typeof r.data === 'string' ? r.data : await r.data.text();
  } catch {
    return null;
  }
}

/**
 * projects.json écrit de façon atomique : d'abord dans un fichier temporaire, puis renommé.
 * Si le téléphone s'éteint en pleine écriture, on retrouve soit l'ancienne, soit la nouvelle version,
 * jamais un fichier à moitié écrit.
 */
export const metaStorage: MetaStorage = {
  async read() {
    for (const p of [META, META_TMP]) {
      const txt = await readText(p);
      if (txt) {
        try {
          JSON.parse(txt);
          return txt;
        } catch {
          /* fichier abîmé : on essaie le suivant */
        }
      }
    }
    return null;
  },
  async write(json: string) {
    await Filesystem.writeFile({ path: META_TMP, data: json, directory: DIR, encoding: Encoding.UTF8 });
    try {
      await Filesystem.rename({ from: META_TMP, to: META, directory: DIR, toDirectory: DIR });
    } catch {
      await Filesystem.deleteFile({ path: META, directory: DIR }).catch(() => undefined);
      await Filesystem.rename({ from: META_TMP, to: META, directory: DIR, toDirectory: DIR });
    }
  },
};

export const fileStorage: FileStorage = {
  async deleteProjectDir(projectId) {
    await Filesystem.rmdir({ path: `${PROJECTS_DIR}/${projectId}`, directory: DIR, recursive: true }).catch(() => undefined);
  },
  async listProjectDirs() {
    try {
      const r = await Filesystem.readdir({ path: PROJECTS_DIR, directory: DIR });
      return r.files.filter((f) => f.type === 'directory').map((f) => f.name);
    } catch {
      return [];
    }
  },
  async listFiles(projectId) {
    try {
      const r = await Filesystem.readdir({ path: `${PROJECTS_DIR}/${projectId}`, directory: DIR });
      return r.files.filter((f) => f.type === 'file').map((f) => f.name);
    } catch {
      return [];
    }
  },
  async deleteFile(projectId, name) {
    await deletePath(`${PROJECTS_DIR}/${projectId}/${name}`);
  },
};

export const pagePath = (projectId: string, fileName: string) => `${PROJECTS_DIR}/${projectId}/${fileName}`;

/** Supprime les fichiers temporaires du dossier « pending » qui ne sont plus utilisés. */
export async function cleanupPending(keep: Set<string>): Promise<void> {
  try {
    const r = await Filesystem.readdir({ path: PENDING_DIR, directory: DIR });
    for (const f of r.files) {
      const p = `${PENDING_DIR}/${f.name}`;
      if (!keep.has(p)) await deletePath(p);
    }
  } catch {
    /* dossier absent */
  }
}

// ---------- Réglages (Preferences) ----------

export async function getSetting(key: string): Promise<string | null> {
  return (await Preferences.get({ key })).value;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  if (value === null) await Preferences.remove({ key });
  else await Preferences.set({ key, value });
}

export async function getJson<T>(key: string): Promise<T | null> {
  const v = await getSetting(key);
  if (!v) return null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
}

export const setJson = (key: string, value: unknown) => setSetting(key, value === null ? null : JSON.stringify(value));
