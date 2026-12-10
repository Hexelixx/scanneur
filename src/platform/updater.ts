// Mises à jour depuis les GitHub Releases du dépôt public.
// Seule connexion Internet de l'app : elle ne doit JAMAIS bloquer ni faire planter l'app.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { FileTransfer } from '@capacitor/file-transfer';
import { Network } from '@capacitor/network';
import { parseRelease, shouldAutoCheck, shouldOffer, type ReleaseInfo } from '../core/updatePolicy';
import { normalizeVersion } from '../core/version';
import { getSetting, setSetting } from './storage';
import { ScanneurNative } from './native';

export const REPO = 'Hexelixx/scanneur';
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;

const KEY_LAST_CHECK = 'update.lastCheck';
const KEY_IGNORED = 'update.ignored';

export async function installedVersion(): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      return normalizeVersion((await App.getInfo()).version);
    } catch {
      /* repli ci-dessous */
    }
  }
  return __APP_VERSION__;
}

async function isOnline(): Promise<boolean> {
  try {
    return (await Network.getStatus()).connected;
  } catch {
    return navigator.onLine;
  }
}

export async function fetchLatestRelease(timeoutMs = 10000): Promise<ReleaseInfo | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`);
    return parseRelease(await res.json());
  } finally {
    clearTimeout(t);
  }
}

export type CheckResult =
  | { status: 'available'; release: ReleaseInfo; installed: string }
  | { status: 'uptodate'; installed: string; latest: string | null }
  | { status: 'offline' }
  | { status: 'error'; message: string };

/** Vérification manuelle (« À propos ») : montre aussi une version précédemment ignorée. */
export async function checkNow(manual: boolean): Promise<CheckResult> {
  const installed = await installedVersion();
  if (!(await isOnline())) return { status: 'offline' };
  try {
    const release = await fetchLatestRelease();
    await setSetting(KEY_LAST_CHECK, String(Date.now()));
    if (!release) return { status: 'uptodate', installed, latest: null };
    const ignored = await getSetting(KEY_IGNORED);
    if (shouldOffer(release.version, installed, ignored, manual)) return { status: 'available', release, installed };
    return { status: 'uptodate', installed, latest: release.version };
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Vérification automatique au démarrage : au plus une fois par 24 h, en silence si ça échoue. */
export async function autoCheck(): Promise<CheckResult | null> {
  try {
    const last = Number(await getSetting(KEY_LAST_CHECK)) || null;
    if (!shouldAutoCheck(last, Date.now())) return null;
    const r = await checkNow(false);
    return r.status === 'available' ? r : null;
  } catch {
    return null;
  }
}

export const ignoreVersion = (v: string) => setSetting(KEY_IGNORED, normalizeVersion(v));

/** Télécharge l'APK dans le cache de l'app, avec suivi de la progression (0..1, ou null si inconnue). */
export async function downloadApk(url: string, onProgress: (p: number | null) => void): Promise<string> {
  const path = 'update/Scanneur.apk';
  await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => undefined);
  await Filesystem.mkdir({ path: 'update', directory: Directory.Cache, recursive: true }).catch(() => undefined);
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  const listener = await FileTransfer.addListener('progress', (p) => {
    onProgress(p.lengthComputable && p.contentLength > 0 ? p.bytes / p.contentLength : null);
  });
  try {
    await FileTransfer.downloadFile({ url, path: uri, progress: true, connectTimeout: 20000, readTimeout: 60000 });
  } finally {
    await listener.remove();
  }
  return uri;
}

export async function canInstall(): Promise<boolean> {
  try {
    return (await ScanneurNative.canInstallPackages()).value;
  } catch {
    return false;
  }
}

export const launchInstaller = (uri: string) => ScanneurNative.installApk({ path: uri });
export const openInstallSettings = () => ScanneurNative.openInstallSettings();
export const openInBrowser = (url: string) => ScanneurNative.openUrl({ url });
