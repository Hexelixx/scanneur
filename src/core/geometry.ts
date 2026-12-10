// Géométrie du quadrilatère de recadrage. Module pur (aucune dépendance au navigateur) => testable.

export interface Pt {
  x: number;
  y: number;
}

/** Quadrilatère ordonné : [haut-gauche, haut-droit, bas-droit, bas-gauche]. */
export type Quad = [Pt, Pt, Pt, Pt];

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Produit vectoriel (z) de (b - a) × (c - b). */
const cross = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

/** Aire signée (formule du lacet). Positive si le polygone tourne dans le sens horaire à l'écran (y vers le bas). */
export function signedArea(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export const polygonArea = (pts: readonly Pt[]): number => Math.abs(signedArea(pts));

/**
 * Trie 4 points quelconques en [HG, HD, BD, BG].
 *
 * Méthode : tri par angle autour du centre de gravité (ordre horaire à l'écran), puis rotation
 * de la liste pour commencer par le point dont x + y est minimal (le plus proche du coin haut-gauche).
 * Plus robuste que l'astuce classique « min(x+y) / max(x+y) / min(y-x) / max(y-x) », qui peut
 * attribuer deux fois le même point quand la feuille est fortement inclinée (≈ 45°).
 */
export function orderCorners(points: readonly Pt[]): Quad {
  if (points.length !== 4) throw new Error('orderCorners attend exactement 4 points');
  const cx = points.reduce((s, p) => s + p.x, 0) / 4;
  const cy = points.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  // atan2 croissant avec y vers le bas = sens horaire à l'écran : HG -> HD -> BD -> BG.
  let start = 0;
  for (let i = 1; i < 4; i++) {
    const p = sorted[i];
    const s = sorted[start];
    if (p.x + p.y < s.x + s.y) start = i;
  }
  const out = [0, 1, 2, 3].map((i) => {
    const p = sorted[(start + i) % 4];
    return { x: p.x, y: p.y };
  });
  return out as Quad;
}

/**
 * Vrai si le quadrilatère (dans l'ordre donné) est convexe, non croisé, non dégénéré,
 * orienté HG -> HD -> BD -> BG (sens horaire à l'écran) et d'aire suffisante.
 */
export function isValidQuad(q: readonly Pt[], minArea = 1): boolean {
  if (q.length !== 4) return false;
  if (q.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
  for (let i = 0; i < 4; i++) {
    // Tous les virages doivent être strictement « à droite » (sens horaire, y vers le bas) :
    // un virage dans l'autre sens = concave ; un signe qui change = quadrilatère croisé.
    if (cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]) <= 0) return false;
  }
  return signedArea(q) >= minArea;
}

/** Dimensions de sortie (en px) d'après les côtés du quadrilatère, plafonnées à maxSide sur le grand côté. */
export function outputSize(q: Quad, maxSide = 2500): { width: number; height: number } {
  const [tl, tr, br, bl] = q;
  const w = Math.max(dist(tl, tr), dist(bl, br));
  const h = Math.max(dist(tl, bl), dist(tr, br));
  const scale = Math.min(1, maxSide / Math.max(w, h, 1));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** Coins par défaut (feuille non détectée) : légèrement en retrait des bords de l'image. */
export function defaultQuad(width: number, height: number, insetRatio = 0.08): Quad {
  const dx = width * insetRatio;
  const dy = height * insetRatio;
  return [
    { x: dx, y: dy },
    { x: width - dx, y: dy },
    { x: width - dx, y: height - dy },
    { x: dx, y: height - dy },
  ];
}

/** Image entière. */
export const fullQuad = (width: number, height: number): Quad => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: height },
  { x: 0, y: height },
];

export const scaleQuad = (q: Quad, s: number): Quad => q.map((p) => ({ x: p.x * s, y: p.y * s })) as Quad;

export const clampPt = (p: Pt, width: number, height: number): Pt => ({
  x: Math.min(width, Math.max(0, p.x)),
  y: Math.min(height, Math.max(0, p.y)),
});

/**
 * Tente de déplacer le coin `index` à `to`. Renvoie le nouveau quadrilatère s'il reste valide,
 * sinon `null` (le coin reste alors à sa dernière position valide).
 */
export function moveCorner(q: Quad, index: number, to: Pt, width: number, height: number, minArea = 1): Quad | null {
  const next = q.map((p) => ({ ...p })) as Quad;
  next[index] = clampPt(to, width, height);
  return isValidQuad(next, minArea) ? next : null;
}

/** Fait tourner le quadrilatère d'un quart de tour horaire pour une image de taille (w, h) => (h, w). */
export function rotateQuad90(q: Quad, imgHeight: number): Quad {
  // Rotation horaire : (x, y) -> (H - y, x)
  const pts = q.map((p) => ({ x: imgHeight - p.y, y: p.x }));
  return orderCorners(pts);
}
