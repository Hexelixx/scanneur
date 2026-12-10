import { describe, it, expect, beforeAll } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import jpeg from 'jpeg-js';
import { buildPdf, type PdfPageSource } from '../src/core/pdfBuild';
import { layoutPage, type PageFormatId } from '../src/core/pdfLayout';

const OUT = 'tests/output';

/** Fausse page scannée : fond blanc + bandes de « texte ». Réencodée à la taille demandée, comme dans l'app. */
function fakePage(w: number, h: number, label: number): PdfPageSource {
  return {
    size: { w, h },
    async jpeg(pw: number, ph: number) {
      const data = Buffer.alloc(pw * ph * 4, 255);
      for (let y = 0; y < ph; y++) {
        const line = Math.floor(y / Math.max(4, ph / 40));
        if (line % 2 === 1 && line < 10 + label * 4) {
          for (let x = Math.floor(pw * 0.1); x < pw * 0.8; x++) {
            const i = (y * pw + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 30;
          }
        }
      }
      return new Uint8Array(jpeg.encode({ data, width: pw, height: ph }, 75).data);
    },
  };
}

beforeAll(() => mkdirSync(OUT, { recursive: true }));

async function check(pdfBytes: ArrayBuffer, expected: { w: number; h: number }[]) {
  const doc = await PDFDocument.load(pdfBytes);
  expect(doc.getPageCount()).toBe(expected.length);
  doc.getPages().forEach((p, i) => {
    const { width, height } = p.getSize();
    expect(width).toBeCloseTo(expected[i].w, 0);
    expect(height).toBeCloseTo(expected[i].h, 0);
  });
  expect(doc.getTitle()).toBeTruthy();
}

describe('génération du PDF', () => {
  it('PDF multipage (Lettre US) : bon nombre de pages, bonnes tailles, orientation par page', async () => {
    const pages = [fakePage(1700, 2200, 1), fakePage(2400, 1600, 2), fakePage(1650, 2300, 3)];
    const progress: string[] = [];
    const pdf = await buildPdf(jsPDF, pages, 'letter', 'Test multipage', (d, t) => progress.push(`${d}/${t}`));
    writeFileSync(`${OUT}/multipage-letter.pdf`, Buffer.from(pdf));
    await check(pdf, [ { w: 612, h: 792 }, { w: 792, h: 612 }, { w: 612, h: 792 } ]);
    expect(progress).toEqual(['0/3', '1/3', '2/3', '3/3']);
    // Léger : ~200 DPI / qualité 0,75
    expect(pdf.byteLength).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('PDF d’une seule page (A4)', async () => {
    const pdf = await buildPdf(jsPDF, [fakePage(2000, 2800, 1)], 'a4', 'Une page');
    writeFileSync(`${OUT}/une-page-a4.pdf`, Buffer.from(pdf));
    await check(pdf, [{ w: 595.28, h: 841.89 }]);
  });

  for (const f of ['legal', 'a5', 'a3', 'tabloid', 'image'] as PageFormatId[]) {
    it(`format ${f}`, async () => {
      const pdf = await buildPdf(jsPDF, [fakePage(1800, 2400, 1), fakePage(2400, 1800, 2)], f, f);
      const a = layoutPage(f, 1800, 2400);
      const b = layoutPage(f, 2400, 1800);
      await check(pdf, [ { w: a.pageWidth, h: a.pageHeight }, { w: b.pageWidth, h: b.pageHeight } ]);
    });
  }

  it('refuse un projet vide', async () => {
    await expect(buildPdf(jsPDF, [], 'letter', 'vide')).rejects.toThrow();
  });
});
