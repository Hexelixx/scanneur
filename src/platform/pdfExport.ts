// Export PDF : génération, enregistrement dans Documents/Scanneur, partage Android.
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { buildPdf } from '../core/pdfBuild';
import { PDF_JPEG_QUALITY, type PageFit, type PageFormatId } from '../core/pdfLayout';
import { pageFileName, safeFileName } from '../core/projects';
import type { Project } from '../core/types';
import { pdfImage } from '../cv/client';
import { arrayBufferToBase64, pagePath, readBlob } from './storage';

export async function generatePdf(
  project: Project,
  format: PageFormatId,
  title: string,
  onProgress: (done: number, total: number) => void,
  fit: PageFit,
): Promise<ArrayBuffer> {
  const { jsPDF } = await import('jspdf');
  const pages = project.pages.map((page) => ({
    size: page.proc,
    async jpeg(w: number, h: number) {
      const blob = await readBlob(pagePath(project.id, pageFileName(page, 'proc')));
      return new Uint8Array(await pdfImage(blob, w, h, PDF_JPEG_QUALITY));
    },
  }));
  return buildPdf(jsPDF, pages, format, title, onProgress, fit);
}

/** Écrit le PDF dans le cache puis ouvre la feuille de partage Android. */
export async function sharePdf(pdf: ArrayBuffer, name: string): Promise<void> {
  const file = `${safeFileName(name)}.pdf`;
  const data = arrayBufferToBase64(pdf);
  if (!Capacitor.isNativePlatform()) {
    downloadInBrowser(pdf, file);
    return;
  }
  await Filesystem.rmdir({ path: 'export', directory: Directory.Cache, recursive: true }).catch(() => undefined);
  const r = await Filesystem.writeFile({ path: `export/${file}`, data, directory: Directory.Cache, recursive: true });
  await Share.share({ title: name, files: [r.uri], dialogTitle: 'Partager le PDF' });
}

/** Enregistre dans Documents/Scanneur. Renvoie l'emplacement lisible par l'utilisateur. */
export async function savePdf(pdf: ArrayBuffer, name: string): Promise<string> {
  const base = safeFileName(name);
  if (!Capacitor.isNativePlatform()) {
    downloadInBrowser(pdf, `${base}.pdf`);
    return `Téléchargements/${base}.pdf`;
  }
  // Android 10 et moins : autorisation de stockage nécessaire pour écrire dans Documents.
  try {
    const st = await Filesystem.checkPermissions();
    if (st.publicStorage !== 'granted') await Filesystem.requestPermissions();
  } catch {
    /* Android 11+ : pas nécessaire */
  }
  // Ne jamais écraser un fichier existant : « Nom (2).pdf », « Nom (3).pdf »…
  let file = `${base}.pdf`;
  for (let i = 2; i < 1000; i++) {
    try {
      await Filesystem.stat({ path: `Scanneur/${file}`, directory: Directory.Documents });
      file = `${base} (${i}).pdf`;
    } catch {
      break;
    }
  }
  await Filesystem.writeFile({
    path: `Scanneur/${file}`,
    data: arrayBufferToBase64(pdf),
    directory: Directory.Documents,
    recursive: true,
  });
  return `Documents/Scanneur/${file}`;
}

function downloadInBrowser(pdf: ArrayBuffer, file: string) {
  const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
