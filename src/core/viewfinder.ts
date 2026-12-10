// Géométrie du viseur de la caméra. Module pur => testable.

/** Rectangle de l'aperçu, en px CSS (= dp Android, unité attendue par le plugin). */
export interface ViewfinderRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Viseur 3:4 (portrait), le plus grand possible entre `top` et `bottom` (px CSS), centré.
 * S'il ne tient pas entre les barres, il peut passer dessous (elles sont translucides) ;
 * s'il ne tient pas dans l'écran, il est réduit en gardant le 3:4.
 */
export function viewfinderRect(screenW: number, screenH: number, top: number, bottom: number): ViewfinderRect {
  let width = screenW;
  let height = (width * 4) / 3;
  let y: number;
  if (height <= bottom - top) y = top + (bottom - top - height) / 2;
  else if (height <= screenH) y = Math.min(Math.max(0, (screenH - height) / 2), screenH - height);
  else {
    height = screenH;
    width = (height * 3) / 4;
    y = 0;
  }
  const r = { x: (screenW - width) / 2, y, width, height };
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
}
