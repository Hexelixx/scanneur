import Sortable from 'sortablejs';
import { nav, registerScreen, store, type Screen } from '../app';
import { pageFileName } from '../core/projects';
import type { Page } from '../core/types';
import { startEdit } from '../flow';
import { fileUrl, pagePath } from '../platform/storage';
import { actionSheet, hideToast, toast } from '../ui/dialogs';
import { h, icon, plural } from '../ui/dom';
import { deleteProject, renameProject } from './home';
import { openGallery } from './gallery';

const UNDO_MS = 5000;

registerScreen('project', (params): Screen => {
  const id = params.id as string;
  let sortable: Sortable | null = null;
  const purgeTimers = new Set<number>();
  const pendingPurges = new Map<number, Page>();

  const title = h('h1', { class: 'topbar-title clickable' });
  const count = h('div', { class: 'subtitle' });
  const grid = h('div', { class: 'page-grid' });
  const exportBtn = h(
    'button',
    { class: 'big-btn primary export-btn', onclick: () => nav.push('export', { id }) },
    icon('pdf'),
    h('span', {}, 'Exporter en PDF'),
  );

  const project = () => store.get(id);

  const purgeNow = () => {
    // On quitte l'écran : les pages supprimées le sont définitivement (fichiers compris).
    purgeTimers.forEach((t) => clearTimeout(t));
    purgeTimers.clear();
    pendingPurges.forEach((page) => void store.purgePageFiles(id, page));
    pendingPurges.clear();
  };

  const removePage = async (page: Page) => {
    const { index } = await store.removePage(id, page.id);
    renderPages();
    const timer = window.setTimeout(() => {
      purgeTimers.delete(timer);
      pendingPurges.delete(timer);
      void store.purgePageFiles(id, page);
    }, UNDO_MS + 500);
    purgeTimers.add(timer);
    pendingPurges.set(timer, page);
    toast('Page supprimée', {
      action: 'Annuler',
      duration: UNDO_MS,
      onAction: async () => {
        clearTimeout(timer);
        purgeTimers.delete(timer);
        pendingPurges.delete(timer);
        await store.restorePage(id, page, index);
        renderPages();
      },
    });
  };

  const renderPages = () => {
    const p = project();
    if (!p) return;
    title.textContent = p.name;
    count.textContent = plural(p.pages.length, 'page', 'pages');
    exportBtn.disabled = p.pages.length === 0;
    grid.replaceChildren();
    if (p.pages.length === 0) {
      grid.append(h('div', { class: 'empty small' }, h('p', { class: 'empty-text' }, 'Ce PDF est vide. Ajoute une page avec la caméra ou depuis la galerie.')));
      return;
    }
    p.pages.forEach((page, i) => {
      const img = h('img', { alt: `Page ${i + 1}`, decoding: 'async', draggable: 'false' });
      void fileUrl(pagePath(id, pageFileName(page, 'thumb'))).then((u) => (img.src = u), () => undefined);
      grid.append(
        h(
          'div',
          { class: 'page-tile', 'data-id': page.id },
          h('button', { class: 'page-open', 'aria-label': `Modifier la page ${i + 1}`, onclick: () => void startEdit(id, page) }, img),
          h('span', { class: 'page-num' }, String(i + 1)),
          h(
            'button',
            { class: 'page-del', 'aria-label': `Supprimer la page ${i + 1}`, onclick: () => void removePage(page) },
            icon('trash'),
          ),
        ),
      );
    });
  };

  const actions = async () => {
    const p = project();
    if (!p) return;
    const a = await actionSheet(p.name, [
      { label: 'Renommer', value: 'rename', icon: 'edit' },
      { label: 'Supprimer ce PDF', value: 'delete', icon: 'trash', danger: true },
    ]);
    if (a === 'rename' && (await renameProject(p))) renderPages();
    if (a === 'delete' && (await deleteProject(p))) await nav.popTo('home');
  };

  title.addEventListener('click', async () => {
    const p = project();
    if (p && (await renameProject(p))) renderPages();
  });

  const el = h(
    'div',
    { class: 'screen project' },
    h(
      'header',
      { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': 'Retour', onclick: () => nav.pop() }, icon('back')),
      h('div', { class: 'topbar-center' }, title, count),
      h('button', { class: 'icon-btn', 'aria-label': 'Plus d’actions', onclick: () => void actions() }, icon('more')),
    ),
    h(
      'main',
      { class: 'content with-footer' },
      h(
        'div',
        { class: 'add-actions' },
        h('button', { class: 'btn-tile', onclick: () => nav.push('camera', { mode: 'add', projectId: id }) }, icon('camera'), h('span', {}, 'Ajouter avec la caméra')),
        h('button', { class: 'btn-tile', onclick: () => void openGallery({ mode: 'add', projectId: id }, true) }, icon('gallery'), h('span', {}, 'Ajouter depuis la galerie')),
      ),
      h('p', { class: 'hint' }, 'Touche une page pour la recadrer, changer son filtre ou la faire pivoter. Maintiens le doigt dessus puis glisse pour la déplacer.'),
      grid,
    ),
    h('footer', { class: 'footer' }, exportBtn),
  );

  if (!project()) {
    queueMicrotask(() => nav.popTo('home'));
  } else {
    renderPages();
    // Glisser-déposer tactile : appui long (200 ms) pour ne pas gêner le défilement.
    sortable = Sortable.create(grid, {
      animation: 160,
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 6,
      filter: '.page-del',
      preventOnFilter: false,
      draggable: '.page-tile',
      ghostClass: 'drag-ghost',
      chosenClass: 'drag-chosen',
      onEnd: async (evt) => {
        if (evt.oldIndex === undefined || evt.newIndex === undefined || evt.oldIndex === evt.newIndex) return;
        await store.movePage(id, evt.oldIndex, evt.newIndex);
        renderPages();
      },
    });
  }

  return {
    el,
    destroy() {
      sortable?.destroy();
      purgeNow();
      hideToast();
    },
  };
});
