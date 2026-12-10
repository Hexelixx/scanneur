import { describe, it, expect } from 'vitest';
import { orderCorners, isValidQuad, outputSize, defaultQuad, fullQuad, moveCorner, type Quad, type Pt } from '../src/core/geometry';

const TL = { x: 10, y: 20 };
const TR = { x: 210, y: 30 };
const BR = { x: 220, y: 320 };
const BL = { x: 5, y: 300 };

function permutations<T>(a: T[]): T[][] {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
}

describe('tri des 4 coins', () => {
  it('remet n’importe quel ordre en [HG, HD, BD, BG]', () => {
    for (const perm of permutations([TL, TR, BR, BL])) {
      expect(orderCorners(perm)).toEqual([TL, TR, BR, BL]);
    }
  });

  it('gère une feuille tournée d’environ 45° (cas piège de la méthode x+y / y−x)', () => {
    // Losange : le haut, la droite, le bas, la gauche
    const top = { x: 100, y: 0 };
    const right = { x: 200, y: 100 };
    const bottom = { x: 100, y: 200 };
    const left = { x: 0, y: 100 };
    const q = orderCorners([bottom, left, top, right]);
    // 4 points distincts, tous présents, et ordre horaire valide
    expect(new Set(q.map((p) => `${p.x},${p.y}`)).size).toBe(4);
    expect(isValidQuad(q)).toBe(true);
  });

  it('gère une feuille fortement inclinée (≈ 30°)', () => {
    const pts: Pt[] = [ { x: 700, y: 180 }, { x: 1400, y: 640 }, { x: 860, y: 1840 }, { x: 120, y: 1300 } ];
    for (const perm of permutations(pts)) expect(orderCorners(perm)).toEqual(pts);
  });

  it('refuse un nombre de points différent de 4', () => {
    expect(() => orderCorners([TL, TR, BR])).toThrow();
  });
});

describe('validation du quadrilatère', () => {
  it('accepte un quadrilatère convexe dans le bon ordre', () => {
    expect(isValidQuad([TL, TR, BR, BL])).toBe(true);
  });
  it('refuse un quadrilatère croisé (« nœud papillon »)', () => {
    expect(isValidQuad([TL, TR, BL, BR])).toBe(false);
    expect(isValidQuad([TL, BR, TR, BL])).toBe(false);
  });
  it('refuse un quadrilatère concave', () => {
    expect(isValidQuad([TL, TR, { x: 100, y: 60 }, BL])).toBe(false);
  });
  it('refuse le sens antihoraire, les points confondus, alignés ou non finis', () => {
    expect(isValidQuad([TL, BL, BR, TR])).toBe(false);
    expect(isValidQuad([TL, TL, BR, BL])).toBe(false);
    expect(isValidQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 10 }])).toBe(false);
    expect(isValidQuad([TL, TR, { x: NaN, y: 1 }, BL])).toBe(false);
  });
  it('refuse une aire trop petite', () => {
    expect(isValidQuad([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }], 10)).toBe(false);
  });
  it('moveCorner refuse un déplacement qui croiserait le quadrilatère et borne aux limites de l’image', () => {
    const q: Quad = fullQuad(100, 100);
    expect(moveCorner(q, 0, { x: 150, y: 150 }, 100, 100)).toBeNull(); // HG traîné au-delà de BD
    const ok = moveCorner(q, 0, { x: -30, y: 20 }, 100, 100);
    expect(ok![0]).toEqual({ x: 0, y: 20 });
  });
});

describe('dimensions de sortie', () => {
  it('prend le plus long des deux côtés opposés', () => {
    const q: Quad = [ { x: 0, y: 0 }, { x: 800, y: 0 }, { x: 900, y: 1100 }, { x: -100, y: 1100 } ];
    // largeur = max(800, 1000) ; hauteur = max(|BL−TL|, |BR−TR|) = hypot(100, 1100)
    expect(outputSize(q, 5000)).toEqual({ width: 1000, height: Math.round(Math.hypot(100, 1100)) });
  });
  it('plafonne le grand côté à 2500 px en gardant les proportions', () => {
    const q = fullQuad(4000, 3000);
    expect(outputSize(q)).toEqual({ width: 2500, height: 1875 });
    const p = fullQuad(3000, 6000);
    expect(outputSize(p)).toEqual({ width: 1250, height: 2500 });
  });
  it('n’agrandit jamais une petite image', () => {
    expect(outputSize(fullQuad(600, 800))).toEqual({ width: 600, height: 800 });
  });
  it('coins par défaut à l’intérieur de l’image et valides', () => {
    const q = defaultQuad(1000, 2000);
    expect(isValidQuad(q)).toBe(true);
    q.forEach((p) => {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1000);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(2000);
    });
  });
});
