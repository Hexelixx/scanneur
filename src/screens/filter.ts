import { nav, registerScreen, type Screen } from '../app';
import { FILTERS, type FilterId, type Rotation } from '../core/types';
import { prepareWarp, preview, release } from '../cv/client';
import { commitCurrent, currentItem, defaultFilter, getFlow, saveFlow } from '../flow';
import { readBlob } from '../platform/storage';
import { alertBox, busy } from '../ui/dialogs';
import { h, icon } from '../ui/dom';

registerScreen('filter', async (): Promise<Screen> => {
  const flow = getFlow();
  const item = currentItem();
  if (!flow || !item || !item.corners) {
    queueMicrotask(() => nav.popTo('home'));
    return { el: h('div') };
  }
  let alive = true;
  let token: string | null = null;
  let filter: FilterId = flow.filter ?? (await defaultFilter());
  let rotation: Rotation = flow.rotation ?? 0;
  let renderSeq = 0;

  const canvas = h('canvas', { class: 'filter-canvas' });
  const spinner = h('div', { class: 'detecting' }, h('div', { class: 'spinner' }), h('span', {}, 'Redressement…'));
  const stage = h('div', { class: 'filter-stage' }, canvas, spinner);
  const chips = h('div', { class: 'filter-chips', role: 'radiogroup', 'aria-label': 'Filtre' });
  const rotateBtn = h('button', { class: 'tool-btn' }, icon('rotate'), h('span', {}, 'Pivoter 90°'));
  const validateBtn = h('button', { class: 'btn primary validate', disabled: true }, icon('check'), h('span', {}, 'Valider'));

  const renderChips = () => {
    chips.replaceChildren(
      ...FILTERS.map((f) =>
        h(
          'button',
          {
            class: `chip ${f.id === filter ? 'selected' : ''}`,
            role: 'radio',
            'aria-checked': String(f.id === filter),
            onclick: () => {
              if (filter === f.id) return;
              filter = f.id;
              renderChips();
              void refresh();
            },
          },
          f.label,
        ),
      ),
    );
  };

  async function refresh() {
    if (!token) return;
    const seq = ++renderSeq;
    flow!.filter = filter;
    flow!.rotation = rotation;
    void saveFlow();
    const r = stage.getBoundingClientRect();
    const maxSide = Math.round(Math.max(r.width, r.height) * Math.min(2, devicePixelRatio));
    spinner.classList.toggle('hidden', false);
    try {
      const bmp = await preview(token, filter, rotation, Math.max(600, Math.min(1600, maxSide)));
      if (!alive || seq !== renderSeq) {
        bmp.close();
        return;
      }
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
    } catch (e) {
      if (alive) await alertBox('Aperçu impossible', e instanceof Error ? e.message : String(e));
    } finally {
      if (seq === renderSeq) spinner.classList.add('hidden');
    }
  }

  rotateBtn.addEventListener('click', () => {
    rotation = ((rotation + 90) % 360) as Rotation;
    void refresh();
  });

  validateBtn.addEventListener('click', async () => {
    if (!token) return;
    const b = busy('Enregistrement de la page…');
    const t = token;
    try {
      token = null; // commitCurrent l'utilise (et change d'écran) ; on le libère ensuite nous-mêmes
      await commitCurrent({ filter, rotation, token: t });
      await release(t);
    } catch (e) {
      token = t; // on garde l'image redressée pour pouvoir réessayer
      await alertBox('Enregistrement impossible', e instanceof Error ? e.message : String(e));
    } finally {
      b.close();
    }
  });

  const back = async () => {
    flow!.stage = 'corners';
    await saveFlow();
    nav.pop();
    return true;
  };

  renderChips();
  const el = h(
    'div',
    { class: 'screen filter' },
    h(
      'header',
      { class: 'topbar dark' },
      h('button', { class: 'icon-btn', 'aria-label': 'Retour aux coins', onclick: () => void back() }, icon('back')),
      h('div', { class: 'topbar-center' }, h('div', { class: 'corner-msg' }, 'Filtre et rotation')),
      h('div', { class: 'icon-btn-spacer' }),
    ),
    stage,
    h('div', { class: 'filter-tools' }, chips, rotateBtn),
    h('footer', { class: 'footer dark' }, validateBtn),
  );

  // Redressement (une seule fois) ; l'image redressée reste dans le worker pour des aperçus instantanés.
  void (async () => {
    try {
      const prepared = await prepareWarp(await readBlob(item.path), item.corners!);
      if (!alive) {
        void release(prepared.token);
        return;
      }
      token = prepared.token;
      validateBtn.disabled = false;
      requestAnimationFrame(() => void refresh());
    } catch (e) {
      spinner.classList.add('hidden');
      await alertBox('Redressement impossible', e instanceof Error ? e.message : String(e));
    }
  })();

  return {
    el,
    dark: true,
    onBack: back,
    destroy() {
      alive = false;
      if (token) void release(token);
    },
  };
});
