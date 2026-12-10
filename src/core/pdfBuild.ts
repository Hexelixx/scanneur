// Assemblage du PDF avec jsPDF. La source des images est injectée => testable dans Node.
import type { jsPDF as JsPDF } from 'jspdf';
import { DEFAULT_FIT, layoutPage, type PageFit, type PageFormatId } from './pdfLayout';
import type { Size } from './types';

export interface PdfPageSource {
  size: Size;
  /** Renvoie le JPEG de la page réencodé à (pixelWidth × pixelHeight). */
  jpeg(pixelWidth: number, pixelHeight: number): Promise<Uint8Array>;
}

export async function buildPdf(
  jsPDF: typeof JsPDF,
  pages: PdfPageSource[],
  format: PageFormatId,
  title: string,
  onProgress?: (done: number, total: number) => void,
  fit: PageFit = DEFAULT_FIT,
): Promise<ArrayBuffer> {
  if (pages.length === 0) throw new Error('Le projet est vide');
  let doc: JsPDF | null = null;
  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i, pages.length);
    const p = pages[i];
    const L = layoutPage(format, p.size.w, p.size.h, fit);
    const bytes = await p.jpeg(L.pixelWidth, L.pixelHeight);
    const fmt: [number, number] = [L.pageWidth, L.pageHeight];
    if (!doc) {
      doc = new jsPDF({ unit: 'pt', format: fmt, orientation: L.orientation, compress: true });
    } else {
      doc.addPage(fmt, L.orientation);
    }
    doc.addImage(bytes, 'JPEG', L.x, L.y, L.width, L.height, `p${i}`, 'NONE');
  }
  onProgress?.(pages.length, pages.length);
  doc!.setProperties({ title, creator: 'Scanneur' });
  return doc!.output('arraybuffer');
}
