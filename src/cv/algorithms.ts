// Algorithmes OpenCV : détection de la feuille, redressement, filtres.
// `cv` est passé en paramètre : le même code tourne dans le Web Worker de l'app ET dans les tests Node.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { orderCorners, polygonArea, isValidQuad, outputSize, type Pt, type Quad } from '../core/geometry';
import type { FilterId, Rotation } from '../core/types';

export type CV = any;
type Mat = any;

/** Libère des Mat OpenCV (mémoire WebAssembly, non gérée par le ramasse-miettes JS). */
export function free(...mats: (Mat | null | undefined)[]) {
  for (const m of mats) {
    try {
      if (m && !m.isDeleted?.()) m.delete();
    } catch {
      /* déjà libérée */
    }
  }
}

function contourPoints(c: Mat): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < c.rows; i++) pts.push({ x: c.data32S[i * 2], y: c.data32S[i * 2 + 1] });
  return pts;
}

type Candidate = { quad: Quad; area: number };

/** Collecte les quadrilatères convexes plausibles parmi les contours d'une image binaire. */
function quadsInBinary(cv: CV, bin: Mat, minArea: number, maxArea: number, out: Candidate[]) {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  try {
    cv.findContours(bin, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      const hull = new cv.Mat();
      try {
        const area = cv.contourArea(c);
        if (area < minArea || area > maxArea) continue;
        cv.convexHull(c, hull, false, true);
        const hullArea = cv.contourArea(hull);
        // Un contour très « troué » par rapport à son enveloppe n'est pas une feuille.
        if (hullArea <= 0 || area / hullArea < 0.8) continue;
        const peri = cv.arcLength(hull, true);
        // On augmente progressivement la tolérance jusqu'à obtenir exactement 4 sommets.
        for (const eps of [0.02, 0.03, 0.04, 0.05, 0.06, 0.08]) {
          const approx = new cv.Mat();
          try {
            cv.approxPolyDP(hull, approx, eps * peri, true);
            if (approx.rows === 4 && cv.isContourConvex(approx)) {
              const quad = orderCorners(contourPoints(approx));
              const qa = polygonArea(quad);
              // Le quadrilatère doit bien « coller » au contour (sinon la forme n'a pas 4 côtés).
              if (isValidQuad(quad) && qa > 0 && hullArea / qa > 0.85 && hullArea / qa < 1.15) {
                out.push({ quad, area: qa });
              }
              break;
            }
            if (approx.rows < 4) break;
          } finally {
            free(approx);
          }
        }
      } finally {
        free(c, hull);
      }
    }
  } finally {
    free(contours, hierarchy);
  }
}

/**
 * Contraste le long des côtés : on compare la luminosité juste à l'intérieur et juste à l'extérieur
 * de chaque côté, et on renvoie celui du côté le PLUS FAIBLE : les 4 côtés doivent être de vrais bords.
 * (Évite de retenir un halo d'ombre ou un motif du fond plus grand que la feuille.)
 */
function edgeContrast(gray: Mat, q: Quad): number {
  const w = gray.cols;
  const h = gray.rows;
  const d: Uint8Array = gray.data;
  const at = (x: number, y: number) =>
    d[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];
  const off = Math.max(3, Math.round(Math.min(w, h) * 0.006));
  let worst = Infinity;
  for (let s = 0; s < 4; s++) {
    const a = q[s];
    const b = q[(s + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // Normale vers l'extérieur (quadrilatère horaire à l'écran => normale = (dy, -dx)).
    const nx = (b.y - a.y) / len;
    const ny = -(b.x - a.x) / len;
    let sum = 0;
    let n = 0;
    for (let t = 0.1; t <= 0.9; t += 0.04) {
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      sum += Math.abs(at(x - nx * off, y - ny * off) - at(x + nx * off, y + ny * off));
      n++;
    }
    worst = Math.min(worst, sum / n);
  }
  return worst;
}

const MIN_EDGE_CONTRAST = 12;

/**
 * Détecte les 4 coins de la feuille dans une image RGBA (déjà réduite à ~1000 px).
 * Plusieurs stratégies produisent des candidats (contours de Canny, seuil d'Otsu, seuil adaptatif) ;
 * parmi ceux dont les 4 côtés sont de vrais bords, on garde le plus grand. Renvoie null sinon.
 */
export function detectDocument(cv: CV, rgba: Mat): Quad | null {
  const gray = new cv.Mat();
  const blur = new cv.Mat();
  const work = new cv.Mat();
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  const imgArea = rgba.rows * rgba.cols;
  const minArea = imgArea * 0.12;
  const maxArea = imgArea * 0.995;
  const candidates: Candidate[] = [];
  try {
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);

    // 1) Contours de Canny, refermés par une fermeture morphologique.
    for (const [lo, hi] of [
      [30, 90],
      [60, 180],
    ]) {
      cv.Canny(blur, work, lo, hi);
      cv.morphologyEx(work, work, cv.MORPH_CLOSE, kernel);
      cv.dilate(work, work, kernel);
      quadsInBinary(cv, work, minArea, maxArea, candidates);
    }

    // 2) Seuil d'Otsu : feuille claire sur fond plus sombre.
    cv.threshold(blur, work, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.morphologyEx(work, work, cv.MORPH_OPEN, kernel);
    quadsInBinary(cv, work, minArea, maxArea, candidates);

    // 3) Seuil adaptatif (éclairage inégal).
    cv.adaptiveThreshold(blur, work, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY, 51, 5);
    cv.morphologyEx(work, work, cv.MORPH_OPEN, kernel);
    quadsInBinary(cv, work, minArea, maxArea, candidates);

    let best: Candidate | null = null;
    for (const c of candidates) {
      if (edgeContrast(gray, c.quad) < MIN_EDGE_CONTRAST) continue;
      if (!best || c.area > best.area) best = c;
    }
    return best ? best.quad : null;
  } finally {
    free(gray, blur, work, kernel);
  }
}

/**
 * Correction de perspective. Les dimensions de sortie sont calculées à partir des côtés du
 * quadrilatère (proportions conservées) puis plafonnées à `maxSide` px.
 */
export function warpDocument(cv: CV, src: Mat, quad: Quad, maxSide = 2500): Mat {
  const { width, height } = outputSize(quad, maxSide);
  const srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, quad.flatMap((p) => [p.x, p.y]));
  const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width, 0, width, height, 0, height]);
  const M = cv.getPerspectiveTransform(srcPts, dstPts);
  const dst = new cv.Mat();
  try {
    cv.warpPerspective(src, dst, M, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_REPLICATE, new cv.Scalar());
  } finally {
    free(srcPts, dstPts, M);
  }
  return dst;
}

function oddClamp(v: number, lo: number, hi: number): number {
  let n = Math.round(Math.min(hi, Math.max(lo, v)));
  if (n % 2 === 0) n += 1;
  return n;
}

/** Applique un filtre à une image RGBA. Renvoie une NOUVELLE Mat RGBA (la source est intacte). */
export function applyFilter(cv: CV, src: Mat, filter: FilterId): Mat {
  const out = new cv.Mat();
  if (filter === 'original') {
    src.copyTo(out);
    return out;
  }
  const gray = new cv.Mat();
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    if (filter === 'gray') {
      cv.cvtColor(gray, out, cv.COLOR_GRAY2RGBA);
      return out;
    }
    if (filter === 'enhanced') {
      // Étirement automatique des niveaux : on cale les 2 % les plus sombres sur le noir
      // et les 2 % les plus clairs sur le blanc, puis on éclaircit un peu.
      const { lo, hi } = percentiles(gray, 0.02, 0.98);
      const range = Math.max(30, hi - lo);
      const alpha = Math.min(2.2, Math.max(1, 255 / range)) * 1.04;
      const beta = -lo * alpha + 8;
      src.convertTo(out, -1, alpha, beta);
      return out;
    }
    // filter === 'bw' : document « scanné » — fond bien blanc, texte noir, lettres lisses.
    // 1) on estime le fond (ombres, dégradés) en « effaçant » le texte par une fermeture morphologique ;
    // 2) on divise l'image par ce fond => papier uniformément à ~255, encre plus sombre ;
    // 3) courbe de tons (et NON un seuil dur) : le papier part au blanc, l'encre au noir, mais les pixels
    //    de transition restent gris. Un seuil dur (tout noir / tout blanc) supprimait cet anticrénelage :
    //    sur du petit texte photographié, les lettres devenaient en escalier, cassées ou collées.
    const bg = new cv.Mat();
    const norm = new cv.Mat();
    const minSide = Math.min(src.rows, src.cols);
    const k = oddClamp(minSide / 40, 9, 61);
    const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k));
    try {
      cv.morphologyEx(gray, bg, cv.MORPH_CLOSE, kernel);
      cv.GaussianBlur(bg, bg, new cv.Size(0, 0), k / 3);
      cv.divide(gray, bg, norm, 255);
      const lut = documentToneCurve(norm);
      const d: Uint8Array = norm.data;
      for (let i = 0; i < d.length; i++) d[i] = lut[d[i]];
      cv.cvtColor(norm, out, cv.COLOR_GRAY2RGBA);
    } finally {
      free(bg, norm, kernel);
    }
    return out;
  } finally {
    free(gray);
  }
}

/**
 * Courbe de tons du filtre « Noir et blanc » sur l'image normalisée (papier ≈ 255).
 * - au-dessus du point blanc (≈ 88 % du papier) : blanc pur => fond propre, grain du papier effacé ;
 * - en dessous du point noir (niveau de l'encre, mesuré sur l'image) : noir pur => texte bien noir ;
 * - entre les deux : transition douce (smoothstep) qui préserve le contour des lettres.
 */
export function documentToneCurve(norm: Mat): Uint8Array {
  const { lo } = percentiles(norm, 0.005, 0.5);
  const white = 225;
  const black = Math.min(white - 60, Math.max(100, lo + 80));
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const t = Math.min(1, Math.max(0, (v - black) / (white - black)));
    lut[v] = Math.round(255 * t * t * (3 - 2 * t));
  }
  return lut;
}

function percentiles(gray: Mat, pLo: number, pHi: number): { lo: number; hi: number } {
  const hist = new Uint32Array(256);
  const d: Uint8Array = gray.data;
  // Échantillonnage (1 pixel sur 4) : largement suffisant et 4 × plus rapide.
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    hist[d[i]]++;
    n++;
  }
  let acc = 0;
  let lo = 0;
  let hi = 255;
  let loFound = false;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (!loFound && acc >= n * pLo) {
      lo = v;
      loFound = true;
    }
    if (acc >= n * pHi) {
      hi = v;
      break;
    }
  }
  return { lo, hi };
}

/** Rotation par quart de tour (horaire). Renvoie une NOUVELLE Mat (ou une copie si 0°). */
export function rotateMat(cv: CV, src: Mat, rotation: Rotation): Mat {
  const out = new cv.Mat();
  if (rotation === 90) cv.rotate(src, out, cv.ROTATE_90_CLOCKWISE);
  else if (rotation === 180) cv.rotate(src, out, cv.ROTATE_180);
  else if (rotation === 270) cv.rotate(src, out, cv.ROTATE_90_COUNTERCLOCKWISE);
  else src.copyTo(out);
  return out;
}

/** Redimensionne pour que le grand côté fasse au plus `maxSide`. Renvoie une NOUVELLE Mat. */
export function fitMat(cv: CV, src: Mat, maxSide: number): Mat {
  const out = new cv.Mat();
  const s = Math.min(1, maxSide / Math.max(src.rows, src.cols));
  if (s >= 1) src.copyTo(out);
  else cv.resize(src, out, new cv.Size(Math.max(1, Math.round(src.cols * s)), Math.max(1, Math.round(src.rows * s))), 0, 0, cv.INTER_AREA);
  return out;
}
