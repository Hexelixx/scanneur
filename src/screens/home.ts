import { nav, registerScreen, store, type Screen } from '../app';
import { defaultProjectName, pageFileName } from '../core/projects';
import type { Project } from '../core/types';
import { actionSheet, confirmBox, promptBox, toast } from '../ui/dialogs';
import { formatDate, h, icon, plural } from '../ui/dom';
import { fileUrl, pagePath } from '../platform/storage';

export async function renameProject(p: Project): Promise<boolean> {
  const name = await promptBox('Renommer le PDF', p.name, 'Renommer');
  if (name === null || name === p.name) return false;
  await store.rename(p.id, name);
  return true;
}

export async function deleteProject(p: Project): Promise<boolean> {
  const ok = await confirmBox(
    'Supprimer ce PDF ?',
    `« ${p.name} » et ses ${plural(p.pages.length, 'page', 'pages')} seront supprimés du téléphone. Cette action est définitive.`,
    'Supprimer',
    true,
  );
  if (!ok) return false;
  await store.remove(p.id);
  toast('PDF supprimé');
  return true;
}

export async function newMultipage(): Promise<void> {
  const name = await promptBox('Nouveau PDF multipage', defaultProjectName(new Date()), 'Créer');
  if (name === null) return;
  const p = await store.create(name);
  await nav.push('project', { id: p.id });
}

function thumb(p: Project): HTMLElement {
  const box = h('div', { class: 'card-thumb' });
  const first = p.pages[0];
  if (first) {
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async' });
    void fileUrl(pagePath(p.id, pageFileName(first, 'thumb'))).then((u) => (img.src = u), () => undefined);
    box.append(img);
  } else {
    box.append(icon('pdf', 'icon empty-thumb'));
  }
  return box;
}

registerScreen('home', (): Screen => {
  const list = h('div', { class: 'project-list' });

  const renderList = () => {
    list.replaceChildren();
    const projects = store.list();
    if (projects.length === 0) {
      list.append(
        h(
          'div',
          { class: 'empty' },
          icon('scan', 'icon empty-icon'),
          h('p', { class: 'empty-title' }, 'Aucun PDF pour le moment'),
          h('p', { class: 'empty-text' }, 'Touche « PDF rapide » pour scanner une feuille, ou « Nouveau PDF multipage » pour en assembler plusieurs.'),
        ),
      );
      return;
    }
    list.append(h('h2', { class: 'section-title' }, 'Mes PDF'));
    for (const p of projects) {
      const open = () => nav.push('project', { id: p.id });
      const more = async (e: Event) => {
        e.stopPropagation();
        const a = await actionSheet(p.name, [
          { label: 'Ouvrir', value: 'open', icon: 'open' },
          { label: 'Renommer', value: 'rename', icon: 'edit' },
          { label: 'Supprimer', value: 'delete', icon: 'trash', danger: true },
        ]);
        if (a === 'open') await open();
        if (a === 'rename' && (await renameProject(p))) renderList();
        if (a === 'delete' && (await deleteProject(p))) renderList();
      };
      list.append(
        h(
          'div',
          { class: 'card', role: 'button', tabindex: '0', onclick: open },
          thumb(p),
          h(
            'div',
            { class: 'card-body' },
            h('div', { class: 'card-title' }, p.name),
            h('div', { class: 'card-meta' }, plural(p.pages.length, 'page', 'pages')),
            h('div', { class: 'card-meta' }, `Modifié le ${formatDate(p.updatedAt)}`),
          ),
          h('button', { class: 'icon-btn', 'aria-label': `Actions pour ${p.name}`, onclick: more }, icon('more')),
        ),
      );
    }
  };
  renderList();

  const el = h(
    'div',
    { class: 'screen home' },
    h(
      'header',
      { class: 'topbar' },
      h('h1', { class: 'topbar-title brand' }, icon('scan'), 'Scanneur'),
      h('button', { class: 'icon-btn', 'aria-label': 'À propos', onclick: () => nav.push('about') }, icon('info')),
    ),
    h(
      'main',
      { class: 'content' },
      h(
        'div',
        { class: 'big-actions' },
        h('button', { class: 'big-btn primary', onclick: () => void newMultipage() }, icon('pages'), h('span', {}, 'Nouveau PDF multipage')),
        h(
          'button',
          { class: 'big-btn secondary', onclick: () => nav.push('camera', { mode: 'quick', projectId: null }) },
          icon('camera'),
          h('span', {}, 'PDF rapide (1 page)'),
        ),
      ),
      list,
    ),
  );
  return { el };
});
