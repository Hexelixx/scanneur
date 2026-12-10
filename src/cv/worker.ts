/// <reference lib="webworker" />
// Web Worker de traitement d'image : tout le travail lourd (décodage, OpenCV, encodage JPEG)
// se fait ici pour ne jamais figer l'interface.
import { applyFilter, detectDocument, fitMat, free, rotateMat, warpDocument, type CV } from './algorithms';
import { scaleQuad, type Quad } from '../core/geometry';
import type { FilterId, Rotation } from '../core/types';

declare const self: DedicatedWorkerGlobalScope & { cv?: unknown };

let cvPromise: Promise<CV> | null = null;

/** Charge opencv.js (embarqué dans l'app) une seule fois. */
function loadCv(): Promise<CV> {
  if (!cvPromise) {
    cvPromise = new Promise<CV>((resolve, reject) => {
      try {
        importScripts(new URL('opencv/opencv.js', self.location.origin + '/').href);
      } catch (e) {
        reject(e);
        return;
      }
      const mod = self.cv as CV;
      if (mod && typeof mod.then === 'function') {
        // OpenCV 5 : la variable globale est une promesse qui se résout en l'objet cv.
        mod.then((m: CV) => resolve(m), reject);
      } else if (mod && mod.Mat) {
        resolve(mod);
      } else if (mod) {
        mod.onRuntimeInitialized = () => resolve(mod);
      } else {
        reject(new Error('OpenCV introuvable'));
      }
    });
  }
  return cvPromise;
}

async function decode(blob: Blob, maxSide?: number): Promise<ImageBitmap> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  if (!maxSide || Math.max(bmp.width, bmp.height) <= maxSide) return bmp;
  const s = maxSide / Math.max(bmp.width, bmp.height);
  const resized = await createImageBitmap(bmp, {
    resizeWidth: Math.max(1, Math.round(bmp.width * s)),
    resizeHeight: Math.max(1, Math.round(bmp.height * s)),
    resizeQuality: 'high',
  });
  bmp.close();
  return resized;
}

function bitmapToMat(cv: CV, bmp: ImageBitmap) {
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const data = ctx.getImageData(0, 0, bmp.width, bmp.height);
  canvas.width = canvas.height = 1; // libère la mémoire du canvas au plus tôt
  return cv.matFromImageData(data);
}

function matToCanvas(mat: { cols: number; rows: number; data: Uint8Array }): OffscreenCanvas {
  const canvas = new OffscreenCanvas(mat.cols, mat.rows);
  const ctx = canvas.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(mat.data), mat.cols, mat.rows), 0, 0);
  return canvas;
}

async function bitmapToJpeg(bmp: ImageBitmap | OffscreenCanvas, w: number, h: number, quality: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  return canvas.convertToBlob({ type: 'image/jpeg', quality });
}

// Images redressées gardées en mémoire du worker pendant le choix du filtre (aperçu instantané).
const warpedCache = new Map<string, unknown>();
let tokenSeq = 0;

type Req =
  | { type: 'init' }
  | { type: 'normalize'; blob: Blob; maxSide: number }
  | { type: 'detect'; blob: Blob; detectSide: number }
  | { type: 'prepare'; blob: Blob; quad: Quad; maxSide: number }
  | { type: 'preview'; token: string; filter: FilterId; rotation: Rotation; maxSide: number }
  | { type: 'render'; token: string; filter: FilterId; rotation: Rotation; thumbSide: number }
  | { type: 'release'; token: string }
  | { type: 'pdfImage'; blob: Blob; width: number; height: number; quality: number };

async function handle(req: Req): Promise<{ result: unknown; transfer?: Transferable[] }> {
  switch (req.type) {
    case 'init': {
      await loadCv();
      return { result: true };
    }
    case 'normalize': {
      // Applique l'orientation EXIF, réduit à maxSide et réencode en JPEG : c'est la « photo d'origine » conservée.
      const bmp = await decode(req.blob, req.maxSide);
      const blob = await bitmapToJpeg(bmp, bmp.width, bmp.height, 0.92);
      const result = { blob, width: bmp.width, height: bmp.height };
      bmp.close();
      return { result };
    }
    case 'detect': {
      const cv = await loadCv();
      // Détection sur une copie réduite (~1000 px) : bien plus rapide, et largement assez précise ;
      // les coins sont ensuite remis à l'échelle de l'image pleine résolution.
      const full = await createImageBitmap(req.blob);
      const W = full.width;
      const H = full.height;
      const s = Math.min(1, req.detectSide / Math.max(W, H));
      const small =
        s < 1
          ? await createImageBitmap(full, {
              resizeWidth: Math.max(1, Math.round(W * s)),
              resizeHeight: Math.max(1, Math.round(H * s)),
              resizeQuality: 'high',
            })
          : full;
      if (small !== full) full.close();
      const mat = bitmapToMat(cv, small);
      const scale = W / small.width;
      small.close();
      try {
        const q = detectDocument(cv, mat);
        return { result: { quad: q ? scaleQuad(q, scale) : null, width: W, height: H } };
      } finally {
        free(mat);
      }
    }
    case 'prepare': {
      const cv = await loadCv();
      const bmp = await decode(req.blob);
      const src = bitmapToMat(cv, bmp);
      bmp.close();
      try {
        const warped = warpDocument(cv, src, req.quad, req.maxSide);
        const token = `w${++tokenSeq}`;
        warpedCache.set(token, warped);
        return { result: { token, width: warped.cols, height: warped.rows } };
      } finally {
        free(src);
      }
    }
    case 'preview': {
      const cv = await loadCv();
      const warped = warpedCache.get(req.token) as CV;
      if (!warped) throw new Error('Image expirée');
      const small = fitMat(cv, warped, req.maxSide);
      const filtered = applyFilter(cv, small, req.filter);
      const rotated = rotateMat(cv, filtered, req.rotation);
      try {
        const canvas = matToCanvas(rotated);
        const bitmap = canvas.transferToImageBitmap();
        return { result: bitmap, transfer: [bitmap] };
      } finally {
        free(small, filtered, rotated);
      }
    }
    case 'render': {
      const cv = await loadCv();
      const warped = warpedCache.get(req.token) as CV;
      if (!warped) throw new Error('Image expirée');
      const filtered = applyFilter(cv, warped, req.filter);
      const rotated = rotateMat(cv, filtered, req.rotation);
      free(filtered);
      try {
        const canvas = matToCanvas(rotated);
        const w = rotated.cols;
        const h = rotated.rows;
        const proc = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        const s = Math.min(1, req.thumbSide / Math.max(w, h));
        const thumb = await bitmapToJpeg(canvas, Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)), 0.8);
        return { result: { proc, thumb, width: w, height: h } };
      } finally {
        free(rotated);
      }
    }
    case 'release': {
      free(warpedCache.get(req.token) as CV);
      warpedCache.delete(req.token);
      return { result: true };
    }
    case 'pdfImage': {
      // Réencodage pour le PDF : ~200 DPI, JPEG qualité ~0,75 => PDF léger.
      const bmp = await createImageBitmap(req.blob);
      const blob = await bitmapToJpeg(bmp, req.width, req.height, req.quality);
      bmp.close();
      const buf = await blob.arrayBuffer();
      return { result: buf, transfer: [buf] };
    }
  }
}

self.onmessage = async (e: MessageEvent<{ id: number; req: Req }>) => {
  const { id, req } = e.data;
  try {
    const { result, transfer } = await handle(req);
    self.postMessage({ id, ok: true, result }, transfer ?? []);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
