// Calcul de mise en page PDF. Module pur => testable.
// Unité PDF : le point typographique (1 pt = 1/72 pouce).

export type PageFormatId = 'letter' | 'legal' | 'a4' | 'a5' | 'a3' | 'tabloid' | 'image';

export interface PageFormat {
  id: PageFormatId;
  label: string;
  detail: string;
  /** Largeur × hauteur en portrait, en points. null = taille de l'image. */
  size: [number, number] | null;
}

const MM = 72 / 25.4;

export const PAGE_FORMATS: readonly PageFormat[] = [
  { id: 'letter', label: 'Lettre US', detail: '8,5 × 11 po', size: [612, 792] },
  { id: 'legal', label: 'Légal US', detail: '8,5 × 14 po', size: [612, 1008] },
  { id: 'a4', label: 'A4', detail: '210 × 297 mm', size: [210 * MM, 297 * MM] },
  { id: 'a5', label: 'A5', detail: '148 × 210 mm', size: [148 * MM, 210 * MM] },
  { id: 'a3', label: 'A3', detail: '297 × 420 mm', size: [297 * MM, 420 * MM] },
  { id: 'tabloid', label: 'Tabloïd', detail: '11 × 17 po', size: [792, 1224] },
  { id: 'image', label: "Taille de l'image", detail: 'Page aux dimensions du scan', size: null },
];

export const DEFAULT_FORMAT: PageFormatId = 'letter';

/**
 * Comment le scan occupe la page quand ses proportions diffèrent de celles du format :
 * - fit : le plus grand possible SANS déformation, le reste de la page en blanc ;
 * - stretch : étiré pour remplir toute la page (bord à bord), quitte à déformer un peu.
 */
export type PageFit = 'fit' | 'stretch';

export const PAGE_FITS: readonly { id: PageFit; label: string; detail: string }[] = [
  { id: 'fit', label: 'Ajuster', detail: 'Proportions gardées, blanc autour' },
  { id: 'stretch', label: 'Étirer', detail: 'Remplit toute la page, peut déformer' },
];

export const DEFAULT_FIT: PageFit = 'fit';

export function getFit(id: string | null | undefined): PageFit {
  return PAGE_FITS.find((f) => f.id === id)?.id ?? DEFAULT_FIT;
}

/** Résolution cible des images dans le PDF (compromis lisibilité / poids). */
export const PDF_DPI = 200;
/** Qualité JPEG des images dans le PDF. */
export const PDF_JPEG_QUALITY = 0.75;
/** Petite marge autour de l'image : 1/4 de pouce. */
export const PDF_MARGIN = 18;

export function getFormat(id: string | null | undefined): PageFormat {
  return PAGE_FORMATS.find((f) => f.id === id) ?? PAGE_FORMATS[0];
}

export interface PageLayout {
  pageWidth: number;
  pageHeight: number;
  orientation: 'portrait' | 'landscape';
  /** Rectangle de l'image dans la page (points, origine en haut à gauche comme jsPDF). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Taille en pixels à laquelle réencoder l'image (≈ PDF_DPI, jamais d'agrandissement). */
  pixelWidth: number;
  pixelHeight: number;
}

/**
 * Orientation automatique (paysage si l'image est plus large que haute).
 * - fit : image centrée, mise à l'échelle sans déformation dans la zone utile (page moins les marges) ;
 * - stretch : image étirée sur toute la page, sans marge.
 * Le format « Taille de l'image » ignore `fit` (la page a déjà les proportions du scan).
 */
export function layoutPage(
  formatId: PageFormatId,
  imgWidth: number,
  imgHeight: number,
  fit: PageFit = DEFAULT_FIT,
  margin = PDF_MARGIN,
  dpi = PDF_DPI,
): PageLayout {
  if (imgWidth <= 0 || imgHeight <= 0) throw new Error('Dimensions d’image invalides');
  const landscape = imgWidth > imgHeight;
  const format = getFormat(formatId);

  if (format.size === null) {
    // Page = image à PDF_DPI, sans marge.
    const w = (imgWidth / dpi) * 72;
    const h = (imgHeight / dpi) * 72;
    return {
      pageWidth: w,
      pageHeight: h,
      orientation: landscape ? 'landscape' : 'portrait',
      x: 0,
      y: 0,
      width: w,
      height: h,
      pixelWidth: imgWidth,
      pixelHeight: imgHeight,
    };
  }

  const [pw, ph] = format.size;
  const pageWidth = landscape ? Math.max(pw, ph) : Math.min(pw, ph);
  const pageHeight = landscape ? Math.min(pw, ph) : Math.max(pw, ph);
  if (fit === 'stretch') {
    // Réencodage à ~PDF_DPI pour la taille de la page, sans jamais agrandir l'image d'origine.
    return {
      pageWidth,
      pageHeight,
      orientation: landscape ? 'landscape' : 'portrait',
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
      pixelWidth: Math.max(1, Math.min(imgWidth, Math.round((pageWidth / 72) * dpi))),
      pixelHeight: Math.max(1, Math.min(imgHeight, Math.round((pageHeight / 72) * dpi))),
    };
  }

  const availW = pageWidth - 2 * margin;
  const availH = pageHeight - 2 * margin;
  const scale = Math.min(availW / imgWidth, availH / imgHeight);
  const width = imgWidth * scale;
  const height = imgHeight * scale;

  const targetW = Math.round((width / 72) * dpi);
  const ratio = Math.min(1, targetW / imgWidth);
  return {
    pageWidth,
    pageHeight,
    orientation: landscape ? 'landscape' : 'portrait',
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
    pixelWidth: Math.max(1, Math.round(imgWidth * ratio)),
    pixelHeight: Math.max(1, Math.round(imgHeight * ratio)),
  };
}
