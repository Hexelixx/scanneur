import { describe, it, expect, beforeAll } from 'vitest';
import { loadCv } from './helpers/cv';
import { makeTestImages, saveJpeg, decodeJpeg, type TestImage } from './helpers/images';
import { detectDocument, warpDocument, applyFilter, fitMat, free, type CV } from '../src/cv/algorithms';
import { defaultQuad, isValidQuad, scaleQuad, dist, outputSize, type Quad } from '../src/core/geometry';
import { initialCorners } from '../src/core/corners';

let cv: CV;
let images: TestImage[];
const OUT = 'tests/output';

beforeAll(async () => {
  cv = await loadCv();
  images = makeTestImages(cv);
});

/** Simule le pipeline de l'app : JPEG -> copie réduite à ~1000 px -> détection -> coins à pleine résolution. */
function detectLikeApp(img: TestImage): { quad: Quad | null; full: any } {
  const buf = saveJpeg(img.mat, `${OUT}/${img.name}.jpg`);
  const full = decodeJpeg(cv, buf);
  const small = fitMat(cv, full, 1000);
  const scale = full.cols / small.cols;
  const q = detectDocument(cv, small);
  free(small);
  return { quad: q ? scaleQuad(q, scale) : null, full };
}

describe('détection de la feuille (images générées)', () => {
  for (const name of ['feuille-bois', 'feuille-fond-sombre', 'feuille-inclinee']) {
    it(`trouve les 4 coins : ${name}`, () => {
      const img = images.find((i) => i.name === name)!;
      const { quad, full } = detectLikeApp(img);
      expect(quad).not.toBeNull();
      expect(isValidQuad(quad!)).toBe(true);
      // Chaque coin détecté est à moins de 2 % de la diagonale du coin réel.
      const tol = Math.hypot(full.cols, full.rows) * 0.02;
      quad!.forEach((p, i) => expect(dist(p, img.quad![i])).toBeLessThan(tol));

      // Redressement + filtres sur l'image pleine résolution, enregistrés pour contrôle visuel.
      const warped = warpDocument(cv, full, quad!, 2500);
      expect(Math.max(warped.cols, warped.rows)).toBeLessThanOrEqual(2500);
      // Dimensions de sortie = celles calculées à partir des côtés du quadrilatère.
      const expected = outputSize(quad!, 2500);
      expect([warped.cols, warped.rows]).toEqual([expected.width, expected.height]);
      for (const f of ['original', 'enhanced', 'gray', 'bw'] as const) {
        const out = applyFilter(cv, warped, f);
        saveJpeg(out, `${OUT}/${name}-${f}.jpg`);
        if (f === 'bw') {
          // Fond bien blanc : la grande majorité des pixels doit être blanche…
          let white = 0;
          let black = 0;
          let gray = 0;
          for (let i = 0; i < out.data.length; i += 4) {
            const v = out.data[i];
            if (v === 255) white++;
            else if (v < 40) black++;
            else if (v > 60 && v < 200) gray++;
          }
          const n = out.data.length / 4;
          expect(white / n).toBeGreaterThan(0.85);
          // …le texte bien noir…
          expect(black / n).toBeGreaterThan(0.005);
          // …et les contours des lettres gardent des pixels gris (anticrénelage). Un seuil dur tout
          // noir / tout blanc rendait le petit texte en escalier, cassé ou collé (bogue de la v1.0.0).
          expect(gray / n).toBeGreaterThan(0.002);
        }
        free(out);
      }
      free(warped, full);
    });
  }

  it('image sans feuille : non détectée => placement manuel avec coins par défaut', () => {
    const img = images.find((i) => i.name === 'sans-feuille')!;
    const { quad, full } = detectLikeApp(img);
    expect(quad).toBeNull();
    const init = initialCorners(quad, full.cols, full.rows);
    expect(init.detected).toBe(false);
    expect(init.message).toBe('Feuille non détectée — place les 4 coins toi-même');
    expect(init.corners).toEqual(defaultQuad(full.cols, full.rows));
    expect(isValidQuad(init.corners)).toBe(true);
    free(full);
  });

  it('feuille détectée => message « Vérifie les coins »', () => {
    const img = images.find((i) => i.name === 'feuille-bois')!;
    const { quad, full } = detectLikeApp(img);
    const init = initialCorners(quad, full.cols, full.rows);
    expect(init.detected).toBe(true);
    expect(init.message).toBe('Vérifie les coins');
    free(full);
  });
});
