import { nav, registerScreen, store, type Screen } from '../app';
import { DEFAULT_FORMAT, PAGE_FITS, PAGE_FORMATS, getFit, getFormat, type PageFit, type PageFormatId } from '../core/pdfLayout';
import { generatePdf, savePdf, sharePdf } from '../platform/pdfExport';
import { getSetting, setSetting } from '../platform/storage';
import { alertBox, busy } from '../ui/dialogs';
import { h, icon, plural } from '../ui/dom';

registerScreen('export', async (params): Promise<Screen> => {
  const id = params.id as string;
  const quick = !!params.quick;
  const project = store.get(id);
  if (!project || project.pages.length === 0) {
    queueMicrotask(() => nav.pop());
    return { el: h('div') };
  }

  let format: PageFormatId = getFormat(await getSetting('pdfFormat') ?? DEFAULT_FORMAT).id;
  let fit: PageFit = getFit(await getSetting('pdfFit'));
  let pdf: ArrayBuffer | null = null;
  let pdfKey = '';

  const nameInput = h('input', { class: 'text-input', type: 'text', value: project.name, maxlength: '100', 'aria-label': 'Nom du fichier' });
  const formats = h('div', { class: 'format-list', role: 'radiogroup', 'aria-label': 'Format de page' });
  const fitLabel = h('label', { class: 'field-label' }, 'Si le scan n’a pas les proportions de la page');
  const fits = h('div', { class: 'format-list', role: 'radiogroup', 'aria-label': 'Mise en page du scan' });
  const result = h('div', { class: 'export-result hidden' });

  const renderFormats = () => {
    formats.replaceChildren(
      ...PAGE_FORMATS.map((f) =>
        h(
          'button',
          {
            class: `format-item ${f.id === format ? 'selected' : ''}`,
            role: 'radio',
            'aria-checked': String(f.id === format),
            onclick: async () => {
              format = f.id;
            
  // Choix Ajuster / Étirer : inutile pour « Taille de l'image » (la page a déjà les proportions du scan).
  const renderFits = () => {
    const hidden = format === 'image';
    fitLabel.classList.toggle('hidden', hidden);
    fits.classList.toggle('hidden', hidden);
    fits.replaceChildren(
      ...PAGE_FITS.map((f) =>
        h(
          'button',
          {
            class: `format-item ${f.id === fit ? 'selected' : ''}`,
            role: 'radio',
            'aria-checked': String(f.id === fit),
            onclick: async () => {
              fit = f.id;
              renderFits();
              await setSetting('pdfFit', f.id);
            },
          },
          h('span', { class: 'radio' }),
          h('span', { class: 'format-label' }, f.label),
          h('span', { class: 'format-detail' }, f.detail),
        ),
      ),
    );
  };
  renderFormats();
  renderFits();
              renderFits();
              await setSetting('pdfFormat', f.id);
            },
          },
          h('span', { class: 'radio' }),
          h('span', { class: 'format-label' }, f.label),
          h('span', { class: 'format-detail' }, f.detail),
        ),
      ),
    );
  };

  // Choix Ajuster / Étirer : inutile pour « Taille de l'image » (la page a déjà les proportions du scan).
  const renderFits = () => {
    const hidden = format === 'image';
    fitLabel.classList.toggle('hidden', hidden);
    fits.classList.toggle('hidden', hidden);
    fits.replaceChildren(
      ...PAGE_FITS.map((f) =>
        h(
          'button',
          {
            class: `format-item ${f.id === fit ? 'selected' : ''}`,
            role: 'radio',
            'aria-checked': String(f.id === fit),
            onclick: async () => {
              fit = f.id;
              renderFits();
              await setSetting('pdfFit', f.id);
            },
          },
          h('span', { class: 'radio' }),
          h('span', { class: 'format-label' }, f.label),
          h('span', { class: 'format-detail' }, f.detail),
        ),
      ),
    );
  };
  renderFormats();
  renderFits();

  const fileName = () => nameInput.value.trim() || project.name;

  /** Génère le PDF (ou réutilise celui déjà généré si rien n'a changé). */
  async function ensurePdf(): Promise<ArrayBuffer | null> {
    const p = store.get(id)!;
    const key = `${format}|${fit}|${p.updatedAt}|${fileName()}`;
    if (pdf && key === pdfKey) return pdf;
    const n = p.pages.length;
    const b = busy(`Page 1 sur ${n}…`, 0);
    try {
      pdf = await generatePdf(p, format, fileName(), (done, total) => {
        b.set(done < total ? `Page ${done + 1} sur ${total}…` : 'Finalisation…', done / total);
      }, fit);
      pdfKey = key;
      const kb = pdf.byteLength / 1024;
      result.classList.remove('hidden');
      result.textContent = `PDF prêt : ${plural(n, 'page', 'pages')}, ${kb > 1024 ? `${(kb / 1024).toFixed(1).replace('.', ',')} Mo` : `${Math.round(kb)} Ko`}`;
      return pdf;
    } catch (e) {
      await alertBox('Création du PDF impossible', e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      b.close();
    }
  }

  const share = async () => {
    const data = await ensurePdf();
    if (!data) return;
    try {
      await sharePdf(data, fileName());
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/cancel/i.test(msg)) await alertBox('Partage impossible', msg);
    }
  };

  const save = async () => {
    const data = await ensurePdf();
    if (!data) return;
    try {
      const where = await savePdf(data, fileName());
      await alertBox(
        'PDF enregistré',
        where.startsWith('Documents/')
          ? `Ton fichier est dans :\n${where}\n\nTu le retrouveras dans l’app « Fichiers » du téléphone, dossier Documents › Scanneur.`
          : `Ton fichier est dans :\n${where}`,
      );
    } catch (e) {
      await alertBox('Enregistrement impossible', e instanceof Error ? e.message : String(e));
    }
  };

  const el = h(
    'div',
    { class: 'screen export' },
    h(
      'header',
      { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': 'Retour', onclick: () => nav.pop() }, icon('back')),
      h('div', { class: 'topbar-center' }, h('h1', { class: 'topbar-title' }, 'Exporter en PDF'), h('div', { class: 'subtitle' }, plural(project.pages.length, 'page', 'pages'))),
      h('div', { class: 'icon-btn-spacer' }),
    ),
    h(
      'main',
      { class: 'content with-footer' },
      h('label', { class: 'field-label' }, 'Nom du fichier'),
      h('div', { class: 'name-row' }, nameInput, h('span', { class: 'ext' }, '.pdf')),
      h('label', { class: 'field-label' }, 'Format de page'),
      formats,
      fitLabel,
      fits,
      h('p', { class: 'hint' }, 'Orientation automatique pour chaque page. Qualité optimisée pour un fichier léger, facile à envoyer par courriel.'),
      result,
      quick
        ? h(
            'button',
            { class: 'btn plain wide', onclick: () => nav.popTo('project', { id }) },
            icon('plus'),
            h('span', {}, 'Ajouter une page (PDF multipage)'),
          )
        : null,
    ),
    h(
      'footer',
      { class: 'footer two' },
      h('button', { class: 'big-btn secondary', onclick: () => void save() }, icon('save'), h('span', {}, 'Enregistrer')),
      h('button', { class: 'big-btn primary', onclick: () => void share() }, icon('share'), h('span', {}, 'Partager')),
    ),
  );

  return { el };
});
