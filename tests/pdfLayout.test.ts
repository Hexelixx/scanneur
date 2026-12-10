import { describe, it, expect } from 'vitest';
import { layoutPage, PAGE_FORMATS, getFormat, PDF_MARGIN, type PageFormatId } from '../src/core/pdfLayout';

const SIZES: Record<Exclude<PageFormatId, 'image'>, [number, number]> = {
  letter: [612, 792],
  legal: [612, 1008],
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  a3: [841.89, 1190.55],
  tabloid: [792, 1224],
};

describe('mise en page PDF', () => {
  it('propose les 7 formats, Lettre US par défaut', () => {
    expect(PAGE_FORMATS.map((f) => f.id)).toEqual(['letter', 'legal', 'a4', 'a5', 'a3', 'tabloid', 'image']);
    expect(getFormat(undefined).id).toBe('letter');
    expect(getFormat('inconnu').id).toBe('letter');
  });

  for (const [id, [w, h]] of Object.entries(SIZES) as [PageFormatId, [number, number]][]) {
    describe(id, () => {
      it('portrait pour une image haute : centrée, sans déformation, dans les marges', () => {
        const L = layoutPage(id, 2000, 2600);
        expect(L.orientation).toBe('portrait');
        expect(L.pageWidth).toBeCloseTo(w, 1);
        expect(L.pageHeight).toBeCloseTo(h, 1);
        expect(L.width / L.height).toBeCloseTo(2000 / 2600, 6); // pas de déformation
        expect(L.x).toBeGreaterThanOrEqual(PDF_MARGIN - 1e-9);
        expect(L.y).toBeGreaterThanOrEqual(PDF_MARGIN - 1e-9);
        expect(L.x + L.width).toBeLessThanOrEqual(L.pageWidth - PDF_MARGIN + 1e-9);
        expect(L.y + L.height).toBeLessThanOrEqual(L.pageHeight - PDF_MARGIN + 1e-9);
        expect(L.x).toBeCloseTo(L.pageWidth - L.x - L.width, 6); // centrée horizontalement
        expect(L.y).toBeCloseTo(L.pageHeight - L.y - L.height, 6); // centrée verticalement
        // L'image touche les marges sur au moins un axe (ajustée au maximum)
        const touchesX = Math.abs(L.x - PDF_MARGIN) < 1e-6;
        const touchesY = Math.abs(L.y - PDF_MARGIN) < 1e-6;
        expect(touchesX || touchesY).toBe(true);
      });
      it('paysage pour une image large', () => {
        const L = layoutPage(id, 2500, 1600);
        expect(L.orientation).toBe('landscape');
        expect(L.pageWidth).toBeCloseTo(h, 1);
        expect(L.pageHeight).toBeCloseTo(w, 1);
        expect(L.width / L.height).toBeCloseTo(2500 / 1600, 6);
      });
      it('réencode à ~200 DPI sans jamais agrandir', () => {
        const L = layoutPage(id, 2500, 3300);
        const dpi = L.pixelWidth / (L.width / 72);
        if (L.pixelWidth < 2500) expect(dpi).toBeCloseTo(200, -1);
        else expect(L.pixelWidth).toBe(2500);
        expect(L.pixelWidth / L.pixelHeight).toBeCloseTo(2500 / 3300, 2);
        const small = layoutPage(id, 300, 400);
        expect(small.pixelWidth).toBe(300);
        expect(small.pixelHeight).toBe(400);
      });
    });
  }

  it('« Taille de l’image » : page aux dimensions de l’image à 200 DPI, sans marge', () => {
    const L = layoutPage('image', 1700, 2200);
    expect(L.pageWidth).toBeCloseTo((1700 / 200) * 72, 6);
    expect(L.pageHeight).toBeCloseTo((2200 / 200) * 72, 6);
    expect([L.x, L.y, L.width, L.height]).toEqual([0, 0, L.pageWidth, L.pageHeight]);
    expect([L.pixelWidth, L.pixelHeight]).toEqual([1700, 2200]);
    expect(layoutPage('image', 2200, 1700).orientation).toBe('landscape');
  });

  it('refuse des dimensions invalides', () => {
    expect(() => layoutPage('a4', 0, 100)).toThrow();
  });

  it('« Étirer » : le scan remplit toute la page, bord à bord, quelles que soient ses proportions', () => {
    for (const id of ['letter', 'legal', 'a4', 'a5', 'a3', 'tabloid'] as PageFormatId[]) {
      for (const [w, h] of [[1000, 2200], [2000, 2600], [2500, 1600]]) {
        const L = layoutPage(id, w, h, 'stretch');
        expect([L.x, L.y]).toEqual([0, 0]);
        expect(L.width).toBeCloseTo(L.pageWidth, 6);
        expect(L.height).toBeCloseTo(L.pageHeight, 6);
        expect(L.orientation).toBe(w > h ? 'landscape' : 'portrait');
        // Jamais d'agrandissement des pixels d'origine.
        expect(L.pixelWidth).toBeLessThanOrEqual(w);
        expect(L.pixelHeight).toBeLessThanOrEqual(h);
      }
    }
  });

  it('« Ajuster » (par défaut) garde les proportions et laisse du blanc ; « Taille de l\'image » ignore le choix', () => {
    const fit = layoutPage('letter', 1000, 2200, 'fit');
    expect(fit.width / fit.height).toBeCloseTo(1000 / 2200, 6);
    expect(fit.x).toBeGreaterThan(PDF_MARGIN); // bandes blanches sur les côtés
    expect(layoutPage('letter', 1000, 2200)).toEqual(fit);
    expect(layoutPage('image', 1000, 2200, 'stretch')).toEqual(layoutPage('image', 1000, 2200, 'fit'));
  });
});
