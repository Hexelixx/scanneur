// Dialogues, feuilles d'actions, toasts et indicateurs de chargement.
import { h, icon, type ICONS } from './dom';

/** Le bouton retour d'Android ferme d'abord le dialogue ouvert (pile des dialogues). */
const dialogStack: { close: () => void }[] = [];
export const hasOpenDialog = () => dialogStack.length > 0;
export function closeTopDialog(): boolean {
  const d = dialogStack[dialogStack.length - 1];
  if (!d) return false;
  d.close();
  return true;
}

interface DialogButton<T> {
  label: string;
  value: T;
  kind?: 'primary' | 'danger' | 'plain';
}

function openModal<T>(
  build: (done: (v: T) => void) => HTMLElement,
  dismissValue: T,
  opts: { dismissible?: boolean } = {},
): Promise<T> {
  return new Promise<T>((resolve) => {
    const backdrop = h('div', { class: 'modal-backdrop' });
    let finished = false;
    const done = (v: T) => {
      if (finished) return;
      finished = true;
      const i = dialogStack.indexOf(entry);
      if (i >= 0) dialogStack.splice(i, 1);
      backdrop.classList.add('closing');
      setTimeout(() => backdrop.remove(), 150);
      resolve(v);
    };
    const entry = { close: () => (opts.dismissible === false ? undefined : done(dismissValue)) };
    dialogStack.push(entry);
    const box = build(done);
    backdrop.append(box);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && opts.dismissible !== false) done(dismissValue);
    });
    document.body.append(backdrop);
  });
}

export function dialog<T>(opts: {
  title: string;
  message?: string | Node;
  buttons: DialogButton<T>[];
  dismissValue: T;
  dismissible?: boolean;
}): Promise<T> {
  return openModal<T>(
    (done) =>
      h(
        'div',
        { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('h2', { class: 'modal-title' }, opts.title),
        opts.message ? h('div', { class: 'modal-body' }, opts.message) : null,
        h(
          'div',
          { class: `modal-actions ${opts.buttons.length > 2 ? 'stacked' : ''}` },
          opts.buttons.map((b) =>
            h('button', { class: `btn ${b.kind ?? 'plain'}`, onclick: () => done(b.value) }, b.label),
          ),
        ),
      ),
    opts.dismissValue,
    { dismissible: opts.dismissible },
  );
}

export const alertBox = (title: string, message?: string) =>
  dialog({ title, message, buttons: [{ label: 'OK', value: true, kind: 'primary' }], dismissValue: true });

export const confirmBox = (title: string, message: string, okLabel: string, danger = false) =>
  dialog({
    title,
    message,
    buttons: [
      { label: 'Annuler', value: false },
      { label: okLabel, value: true, kind: danger ? 'danger' : 'primary' },
    ],
    dismissValue: false,
  });

/** Saisie d'un texte (nom de projet…). Renvoie null si annulé. */
export function promptBox(title: string, initial: string, okLabel = 'OK'): Promise<string | null> {
  return openModal<string | null>((done) => {
    const input = h('input', {
      class: 'text-input',
      type: 'text',
      value: initial,
      maxlength: '100',
      autocomplete: 'off',
      enterkeyhint: 'done',
    });
    const submit = () => done(input.value.trim() || initial);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    setTimeout(() => {
      input.focus();
      input.select();
    }, 60);
    return h(
      'div',
      { class: 'modal', role: 'dialog' },
      h('h2', { class: 'modal-title' }, title),
      input,
      h(
        'div',
        { class: 'modal-actions' },
        h('button', { class: 'btn plain', onclick: () => done(null) }, 'Annuler'),
        h('button', { class: 'btn primary', onclick: submit }, okLabel),
      ),
    );
  }, null);
}

/** Feuille d'actions en bas de l'écran (accessible au pouce). */
export function actionSheet<T extends string>(
  title: string,
  actions: { label: string; value: T; icon?: keyof typeof ICONS; danger?: boolean }[],
): Promise<T | null> {
  return openModal<T | null>(
    (done) =>
      h(
        'div',
        { class: 'sheet', role: 'dialog' },
        h('div', { class: 'sheet-title' }, title),
        actions.map((a) =>
          h(
            'button',
            { class: `sheet-item ${a.danger ? 'danger' : ''}`, onclick: () => done(a.value) },
            a.icon ? icon(a.icon) : null,
            h('span', {}, a.label),
          ),
        ),
        h('button', { class: 'sheet-item cancel', onclick: () => done(null) }, 'Annuler'),
      ),
    null,
  );
}

// ---------- Toast / snackbar ----------

let toastEl: HTMLElement | null = null;
let toastTimer: number | undefined;

export function toast(message: string, opts: { action?: string; onAction?: () => void; duration?: number } = {}) {
  hideToast();
  const el = h(
    'div',
    { class: 'toast', role: 'status' },
    h('span', {}, message),
    opts.action
      ? h(
          'button',
          {
            class: 'toast-action',
            onclick: () => {
              hideToast();
              opts.onAction?.();
            },
          },
          opts.action,
        )
      : null,
  );
  document.body.append(el);
  toastEl = el;
  toastTimer = window.setTimeout(hideToast, opts.duration ?? 3500);
}

export function hideToast() {
  if (toastTimer) clearTimeout(toastTimer);
  toastEl?.remove();
  toastEl = null;
}

// ---------- Chargement / progression ----------

export interface Busy {
  set(text: string, progress?: number | null): void;
  close(): void;
}

/** Voile bloquant avec message et barre de progression optionnelle. */
export function busy(text: string, progress: number | null = null): Busy {
  const label = h('div', { class: 'busy-text' }, text);
  const bar = h('div', { class: 'progress-bar' });
  const track = h('div', { class: 'progress' }, bar);
  const box = h('div', { class: 'busy-box' }, h('div', { class: 'spinner' }), label, track);
  const el = h('div', { class: 'busy', role: 'alert', 'aria-live': 'polite' }, box);
  const entry = { close: () => undefined }; // le retour Android ne ferme pas un traitement en cours
  dialogStack.push(entry);
  const set = (t: string, p: number | null = null) => {
    label.textContent = t;
    track.style.display = p === null ? 'none' : '';
    if (p !== null) bar.style.width = `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%`;
  };
  set(text, progress);
  document.body.append(el);
  return {
    set,
    close() {
      const i = dialogStack.indexOf(entry);
      if (i >= 0) dialogStack.splice(i, 1);
      el.remove();
    },
  };
}

export async function withBusy<T>(text: string, fn: (b: Busy) => Promise<T>): Promise<T> {
  const b = busy(text);
  try {
    return await fn(b);
  } finally {
    b.close();
  }
}
