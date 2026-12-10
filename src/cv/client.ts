// Client du worker de traitement d'image : chaque appel renvoie une Promise.
import type { Quad } from '../core/geometry';
import type { FilterId, Rotation } from '../core/types';
import CvWorker from './worker?worker';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new CvWorker();
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      // Erreur fatale du worker (ex. mémoire) : on rejette tout et on repartira d'un worker neuf.
      const err = new Error(e.message || 'Erreur du traitement d’image');
      pending.forEach((p) => p.reject(err));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function call<T>(req: object, transfer: Transferable[] = []): Promise<T> {
  const w = getWorker();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, req }, transfer);
  });
}

let ready: Promise<boolean> | null = null;
/** À appeler dès le démarrage : charge OpenCV en arrière-plan pour qu'il soit prêt à la première photo. */
export function preloadCv(): Promise<boolean> {
  if (!ready) {
    ready = call<boolean>({ type: 'init' }).catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

export const ORIG_MAX_SIDE = 3200;
export const DETECT_SIDE = 1000;
export const OUTPUT_MAX_SIDE = 2500;
export const THUMB_SIDE = 360;

export const normalizeImage = (blob: Blob) =>
  call<{ blob: Blob; width: number; height: number }>({ type: 'normalize', blob, maxSide: ORIG_MAX_SIDE });

export const detect = (blob: Blob) =>
  call<{ quad: Quad | null; width: number; height: number }>({ type: 'detect', blob, detectSide: DETECT_SIDE });

export const prepareWarp = (blob: Blob, quad: Quad) =>
  call<{ token: string; width: number; height: number }>({ type: 'prepare', blob, quad, maxSide: OUTPUT_MAX_SIDE });

export const preview = (token: string, filter: FilterId, rotation: Rotation, maxSide: number) =>
  call<ImageBitmap>({ type: 'preview', token, filter, rotation, maxSide });

export const render = (token: string, filter: FilterId, rotation: Rotation) =>
  call<{ proc: Blob; thumb: Blob; width: number; height: number }>({ type: 'render', token, filter, rotation, thumbSide: THUMB_SIDE });

export const release = (token: string) => call<boolean>({ type: 'release', token }).catch(() => false);

export const pdfImage = (blob: Blob, width: number, height: number, quality: number) =>
  call<ArrayBuffer>({ type: 'pdfImage', blob, width, height, quality });
