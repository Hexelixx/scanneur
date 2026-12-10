// Génération d'images de test réalistes : feuille A4 en perspective sur fond bois ou sombre.
import jpeg from 'jpeg-js';
import { writeFileSync, mkdirSync } from 'node:fs';
import type { CV } from '../../src/cv/algorithms';
import type { Quad } from '../../src/core/geometry';

export interface TestImage {
  name: string;
  mat: any; // Mat RGBA
  quad: Quad | null; // coins réels de la feuille (null = pas de feuille)
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function woodBackground(cv: CV, w: number, h: number, seed: number) {
  const rnd = seeded(seed);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const grain = Math.sin((y + Math.sin(x / 90) * 25) / 7) * 18 + Math.sin(y / 31) * 10;
      const n = (rnd() - 0.5) * 16;
      const i = (y * w + x) * 4;
      data[i] = Math.max(0, Math.min(255, 140 + grain + n));
      data[i + 1] = Math.max(0, Math.min(255, 92 + grain * 0.7 + n));
      data[i + 2] = Math.max(0, Math.min(255, 52 + grain * 0.4 + n));
      data[i + 3] = 255;
    }
  }
  return cv.matFromArray(h, w, cv.CV_8UC4, data);
}

function darkBackground(cv: CV, w: number, h: number, seed: number) {
  const rnd = seeded(seed);
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = 35 + (rnd() - 0.5) * 20;
    data[i * 4] = v;
    data[i * 4 + 1] = v + 3;
    data[i * 4 + 2] = v + 8;
    data[i * 4 + 3] = 255;
  }
  return cv.matFromArray(h, w, cv.CV_8UC4, data);
}

/** Dessine une feuille blanche avec des lignes de « texte », vue en perspective, avec une ombre douce. */
function drawSheet(cv: CV, img: any, quad: Quad, seed: number) {
  const sw = 840;
  const sh = 1188; // proportions A4
  const sheet = new cv.Mat(sh, sw, cv.CV_8UC4, new cv.Scalar(246, 246, 240, 255));
  const rnd = seeded(seed);
  cv.putText(sheet, 'FACTURE No 2026-118', new cv.Point(70, 120), cv.FONT_HERSHEY_SIMPLEX, 1.6, new cv.Scalar(20, 20, 20, 255), 4);
  for (let y = 210; y < sh - 120; y += 46) {
    const len = 300 + rnd() * 420;
    cv.putText(sheet, 'Lorem ipsum dolor sit amet consectetur', new cv.Point(70, y), cv.FONT_HERSHEY_SIMPLEX, 0.9, new cv.Scalar(30, 30, 30, 255), 2);
    cv.rectangle(sheet, new cv.Point(70 + len, y - 4), new cv.Point(70 + len + 40, y), new cv.Scalar(60, 60, 60, 255), -1);
  }
  const src = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, sw, 0, sw, sh, 0, sh]);
  const dst = cv.matFromArray(4, 1, cv.CV_32FC2, quad.flatMap((p) => [p.x, p.y]));
  const M = cv.getPerspectiveTransform(src, dst);
  const warped = new cv.Mat();
  cv.warpPerspective(sheet, warped, M, new cv.Size(img.cols, img.rows));
  // Masque de la feuille
  const mask = cv.Mat.zeros(img.rows, img.cols, cv.CV_8UC1);
  const poly = cv.matFromArray(4, 1, cv.CV_32SC2, quad.flatMap((p) => [Math.round(p.x), Math.round(p.y)]));
  const polys = new cv.MatVector();
  polys.push_back(poly);
  // Ombre portée légère
  const shadowMask = cv.Mat.zeros(img.rows, img.cols, cv.CV_8UC1);
  cv.fillPoly(shadowMask, polys, new cv.Scalar(255));
  cv.GaussianBlur(shadowMask, shadowMask, new cv.Size(41, 41), 0);
  for (let i = 0; i < img.rows * img.cols; i++) {
    const s = 1 - (shadowMask.data[i] / 255) * 0.35;
    img.data[i * 4] *= s;
    img.data[i * 4 + 1] *= s;
    img.data[i * 4 + 2] *= s;
  }
  cv.fillPoly(mask, polys, new cv.Scalar(255));
  warped.copyTo(img, mask);
  // Éclairage inégal sur la feuille (dégradé)
  for (let y = 0; y < img.rows; y++) {
    for (let x = 0; x < img.cols; x++) {
      const i = y * img.cols + x;
      if (mask.data[i]) {
        const f = 0.82 + 0.18 * (x / img.cols);
        img.data[i * 4] *= f;
        img.data[i * 4 + 1] *= f;
        img.data[i * 4 + 2] *= f;
      }
    }
  }
  [sheet, src, dst, M, warped, mask, poly, polys, shadowMask].forEach((m) => m.delete());
}

export function makeTestImages(cv: CV): TestImage[] {
  const W = 1500;
  const H = 2000; // ~ proportions d'une photo de téléphone en portrait
  const out: TestImage[] = [];

  const q1: Quad = [ { x: 330, y: 300 }, { x: 1220, y: 380 }, { x: 1300, y: 1650 }, { x: 210, y: 1580 } ];
  const img1 = woodBackground(cv, W, H, 1);
  drawSheet(cv, img1, q1, 7);
  out.push({ name: 'feuille-bois', mat: img1, quad: q1 });

  const q2: Quad = [ { x: 420, y: 520 }, { x: 1180, y: 420 }, { x: 1350, y: 1750 }, { x: 160, y: 1620 } ];
  const img2 = darkBackground(cv, W, H, 2);
  drawSheet(cv, img2, q2, 9);
  out.push({ name: 'feuille-fond-sombre', mat: img2, quad: q2 });

  // Feuille fortement inclinée (≈ 30°), cas difficile pour le tri des coins.
  const q3: Quad = [ { x: 700, y: 180 }, { x: 1400, y: 640 }, { x: 860, y: 1840 }, { x: 120, y: 1300 } ];
  const img3 = woodBackground(cv, W, H, 3);
  drawSheet(cv, img3, q3, 11);
  out.push({ name: 'feuille-inclinee', mat: img3, quad: q3 });

  // Aucune feuille : seulement du bois.
  out.push({ name: 'sans-feuille', mat: woodBackground(cv, W, H, 4), quad: null });
  return out;
}

export function saveJpeg(mat: any, path: string, quality = 85) {
  mkdirSync(path.replace(/[\/][^\/]+$/, ''), { recursive: true });
  const buf = jpeg.encode({ data: Buffer.from(mat.data), width: mat.cols, height: mat.rows }, quality);
  writeFileSync(path, buf.data);
  return buf.data as Buffer;
}

export function decodeJpeg(cv: CV, buf: Buffer) {
  const d = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  return cv.matFromArray(d.height, d.width, cv.CV_8UC4, d.data);
}
