import { describe, expect, it } from 'vitest';
import { viewfinderRect } from '../src/core/viewfinder';

describe('viseur de la caméra (3:4, même cadrage que la photo 4:3)', () => {
  it('téléphone allongé (20:9) : pleine largeur, 3:4, centré entre les barres', () => {
    const r = viewfinderRect(412, 915, 80, 760);
    expect(r.width).toBe(412);
    expect(r.height).toBe(549);
    expect(r.x).toBe(0);
    expect(r.y).toBeGreaterThanOrEqual(80);
    expect(r.y + r.height).toBeLessThanOrEqual(760);
    expect(Math.abs(r.y - 80 - (760 - r.y - r.height))).toBeLessThanOrEqual(1);
  });

  it('écran court : le viseur passe sous les barres mais reste dans l’écran, toujours en 3:4', () => {
    const r = viewfinderRect(400, 640, 80, 500);
    expect(r.height).toBe(533);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.height).toBeLessThanOrEqual(640);
  });

  it('écran plus large que 3:4 : hauteur pleine, largeur réduite, centré', () => {
    const r = viewfinderRect(800, 600, 60, 500);
    expect(r.height).toBe(600);
    expect(r.width).toBe(450);
    expect(r.x).toBe(175);
  });
});
