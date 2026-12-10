// Caméra intégrée : aperçu natif plein écran DERRIÈRE la WebView transparente
// (@capacitor-community/camera-preview), et sélection dans la galerie (@capacitor/camera).
import { Capacitor } from '@capacitor/core';
import { CameraPreview, type CameraPreviewFlashMode } from '@capacitor-community/camera-preview';
import { Camera } from '@capacitor/camera';
import { Filesystem } from '@capacitor/filesystem';
import { getSetting, setSetting } from './storage';
import type { ViewfinderRect } from '../core/viewfinder';

export type FlashMode = 'auto' | 'on' | 'off' | 'torch';
export const FLASH_ORDER: FlashMode[] = ['auto', 'on', 'off', 'torch'];
export const FLASH_LABEL: Record<FlashMode, string> = {
  auto: 'Auto',
  on: 'Activé',
  off: 'Désactivé',
  torch: 'Lampe',
};

/**
 * Résolution demandée (~12 Mpx, 4:3) : largement assez pour une sortie de 2500 px, sans exploser la mémoire.
 * Attention : le plugin choisit la taille de photo D'ABORD selon les proportions de l'aperçu, ensuite
 * seulement selon la taille demandée. Avec un aperçu plein écran (~20:9), il prenait une photo très allongée,
 * recadrée dans le capteur (moins de pixels sur la feuille). D'où l'aperçu en 3:4 : voir ViewfinderRect.
 */
const CAPTURE_W = 4032;
const CAPTURE_H = 3024;

let running = false;
let starting: Promise<void> | null = null;

export type CameraPermission = 'granted' | 'denied' | 'prompt';

/** Vérifie et, si besoin, demande l'autorisation caméra. */
export async function ensureCameraPermission(): Promise<CameraPermission> {
  if (!Capacitor.isNativePlatform()) return 'granted';
  let st = (await Camera.checkPermissions()).camera;
  if (st === 'prompt' || st === 'prompt-with-rationale') {
    st = (await Camera.requestPermissions({ permissions: ['camera'] })).camera;
  }
  return st === 'granted' || st === 'limited' ? 'granted' : st === 'denied' ? 'denied' : 'prompt';
}

export async function startCamera(rect?: ViewfinderRect): Promise<void> {
  if (running) return;
  if (starting) return starting;
  starting = (async () => {
    await CameraPreview.start({
      position: 'rear',
      toBack: true,
      storeToFile: true,
      disableExifHeaderStripping: true,
      enableZoom: false,
      disableAudio: true,
      parent: 'camera-preview-web',
      ...(rect ?? {}),
    });
    running = true;
  })().finally(() => {
    starting = null;
  });
  return starting;
}

export async function stopCamera(): Promise<void> {
  if (starting) await starting.catch(() => undefined);
  if (!running) return;
  running = false;
  await CameraPreview.stop().catch(() => undefined);
}

export const isCameraRunning = () => running;

/** Modes de flash réellement pris en charge par le téléphone, dans l'ordre du bouton. */
export async function supportedFlashModes(): Promise<FlashMode[]> {
  try {
    const r = await CameraPreview.getSupportedFlashModes();
    const list = (r.result ?? []) as string[];
    return FLASH_ORDER.filter((m) => list.includes(m));
  } catch {
    return [];
  }
}

export async function savedFlashMode(): Promise<FlashMode> {
  const v = (await getSetting('flash')) as FlashMode | null;
  return v && FLASH_ORDER.includes(v) ? v : 'auto';
}

export async function setFlashMode(mode: FlashMode, remember = true): Promise<void> {
  await CameraPreview.setFlashMode({ flashMode: mode as CameraPreviewFlashMode });
  if (remember) await setSetting('flash', mode);
}

/** Prend la photo en pleine résolution et renvoie son contenu (le fichier temporaire est supprimé). */
export async function capturePhoto(): Promise<Blob> {
  const r = await CameraPreview.capture({ quality: 92, width: CAPTURE_W, height: CAPTURE_H });
  if (!Capacitor.isNativePlatform()) {
    const b64 = r.value.includes(',') ? r.value : `data:image/jpeg;base64,${r.value}`;
    return (await fetch(b64)).blob();
  }
  const path = r.value;
  const res = await fetch(Capacitor.convertFileSrc(path.startsWith('file://') ? path : `file://${path}`));
  const blob = await res.blob();
  await Filesystem.deleteFile({ path: path.startsWith('file://') ? path : `file://${path}` }).catch(() => undefined);
  return blob;
}

export interface PickedImage {
  webPath: string;
  path?: string;
}

/**
 * Sélection dans la galerie. On utilise pickImages (et non chooseFromGallery) : c'est la méthode
 * qui passe par le mécanisme de Capacitor capable de rendre le résultat via « appRestoredResult »
 * si Android a tué l'app pendant que le sélecteur était ouvert.
 */
export async function pickFromGallery(multiple: boolean): Promise<PickedImage[]> {
  const r = await Camera.pickImages({
    quality: 92,
    width: 3200,
    height: 3200,
    correctOrientation: true,
    limit: multiple ? 0 : 1,
  });
  return r.photos.map((p) => ({ webPath: p.webPath, path: p.path }));
}

export async function readPicked(p: PickedImage): Promise<Blob> {
  const url = p.webPath || (p.path ? Capacitor.convertFileSrc(p.path) : '');
  const res = await fetch(url);
  if (!res.ok) throw new Error('Image illisible');
  return res.blob();
}
