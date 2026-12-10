// Parcours d'ajout/modification de page : photo(s) -> coins -> filtre -> page enregistrée.
// L'état est sauvegardé à CHAQUE étape (Preferences + fichiers dans « pending/ ») pour qu'une photo
// en cours de vérification survive à une fermeture de l'app, un arrêt par Android ou une coupure.
import { Directory, Filesystem } from '@capacitor/filesystem';
import { nav, store } from './app';
import type { Quad } from './core/geometry';
import { defaultProjectName, newId, pageFileName } from './core/projects';
import { DEFAULT_FILTER, isFilterId, type FilterId, type Page, type Rotation } from './core/types';
import { normalizeImage, prepareWarp, release, render } from './cv/client';
import { cleanupPending, deletePath, exists, getJson, getSetting, pagePath, PENDING_DIR, readBlob, setJson, setSetting, writeBlob } from './platform/storage';

export type FlowMode = 'add' | 'quick' | 'edit';

export interface FlowItem {
  /** Fichier de la photo d'origine (dans pending/, ou dans le projet pour une page existante). */
  path: string;
  w: number;
  h: number;
  source: 'camera' | 'gallery' | 'page';
  /** Identifiant de la future page (fixé d'avance : évite un doublon si l'app meurt pendant l'enregistrement). */
  pageId: string;
  /** Résultat de la détection (undefined = pas encore lancée ; null = rien trouvé). */
  detected?: Quad | null;
  /** Coins actuellement choisis (sauvegardés à chaque déplacement de poignée). */
  corners?: Quad;
}

export interface Flow {
  mode: FlowMode;
  projectId: string | null;
  items: FlowItem[];
  index: number;
  stage: 'corners' | 'filter';
  filter?: FilterId;
  rotation?: Rotation;
}

const KEY = 'flow';
const KEY_PICK = 'pendingPick';
let flow: Flow | null = null;

export const getFlow = () => flow;
export const currentItem = () => (flow ? flow.items[flow.index] : undefined);
export const isBatch = () => !!flow && flow.items.length > 1;

export async function saveFlow(): Promise<void> {
  await setJson(KEY, flow);
}

async function clearFlow(): Promise<void> {
  flow = null;
  await setJson(KEY, null);
}

/** Au démarrage : recharge un parcours interrompu (en ignorant les photos dont le fichier a disparu). */
export async function loadFlow(): Promise<Flow | null> {
  const f = await getJson<Flow>(KEY);
  if (!f || !Array.isArray(f.items)) {
    await cleanupPending(new Set());
    return null;
  }
  const items: FlowItem[] = [];
  for (let i = 0; i < f.items.length; i++) {
    const it = f.items[i];
    if (i < f.index) continue; // déjà enregistrées
    if (await exists(it.path)) items.push(it);
  }
  if (items.length === 0 || (f.projectId && !store.get(f.projectId))) {
    await cleanupPending(new Set());
    await setJson(KEY, null);
    return null;
  }
  flow = { ...f, items, index: 0 };
  await saveFlow();
  await cleanupPending(new Set(items.map((i) => i.path)));
  return flow;
}

export async function defaultFilter(): Promise<FilterId> {
  const v = await getSetting('filter');
  return isFilterId(v) ? v : DEFAULT_FILTER;
}

/** Normalise une image (orientation, taille ≤ 3200 px) et la range dans pending/. */
export async function importImage(blob: Blob, source: 'camera' | 'gallery'): Promise<FlowItem> {
  const n = await normalizeImage(blob);
  const path = `${PENDING_DIR}/${newId()}.jpg`;
  await writeBlob(path, n.blob);
  return { path, w: n.width, h: n.height, source, pageId: newId() };
}

/** Démarre un parcours avec de nouvelles images, puis ouvre la vérification des coins. */
export async function startFlow(mode: 'add' | 'quick', projectId: string | null, items: FlowItem[]): Promise<void> {
  if (items.length === 0) return;
  flow = { mode, projectId, items, index: 0, stage: 'corners' };
  await saveFlow();
  await openCornersScreen();
}

/** Rouvre une page existante (recadrage, filtre, rotation) à partir de sa photo d'origine. */
export async function startEdit(projectId: string, page: Page): Promise<void> {
  flow = {
    mode: 'edit',
    projectId,
    items: [
      {
        path: pagePath(projectId, pageFileName(page, 'orig')),
        w: page.orig.w,
        h: page.orig.h,
        source: 'page',
        pageId: page.id,
        corners: page.corners,
      },
    ],
    index: 0,
    stage: 'corners',
    filter: page.filter,
    rotation: page.rotation,
  };
  await saveFlow();
  await nav.push('corners');
}

/** « Reprendre la photo » : remplace l'image en cours par une nouvelle. */
export async function replaceCurrent(item: FlowItem): Promise<void> {
  if (!flow) return;
  const old = flow.items[flow.index];
  flow.items[flow.index] = { ...item, pageId: old.pageId };
  flow.stage = 'corners';
  await saveFlow();
  if (old.source !== 'page') await deletePath(old.path);
}

async function openCornersScreen() {
  const top = nav.top();
  if (top && (top.name === 'camera' || top.name === 'corners' || top.name === 'filter')) await nav.replace('corners');
  else await nav.push('corners');
}

/** Rendu final + enregistrement de la page courante, puis passage à la suivante (ou fin du parcours). */
export async function commitCurrent(opts: { filter: FilterId; rotation: Rotation; token?: string }): Promise<void> {
  if (!flow) return;
  const item = flow.items[flow.index];
  if (!item.corners) throw new Error('Coins manquants');

  let token = opts.token;
  let ownToken = false;
  if (!token) {
    token = (await prepareWarp(await readBlob(item.path), item.corners)).token;
    ownToken = true;
  }
  try {
    const out = await render(token, opts.filter, opts.rotation);

    // PDF rapide : le projet n'est créé qu'au moment d'enregistrer sa première page.
    if (!flow.projectId) {
      const p = await store.create(defaultProjectName(new Date()));
      flow.projectId = p.id;
      await saveFlow();
    }
    const pid = flow.projectId;
    const project = store.get(pid);
    if (!project) throw new Error('Projet introuvable');
    const existing = project.pages.find((p) => p.id === item.pageId);

    if (flow.mode === 'edit' || !existing) {
      const page: Page = {
        id: item.pageId,
        createdAt: existing?.createdAt ?? Date.now(),
        orig: { w: item.w, h: item.h },
        corners: item.corners,
        filter: opts.filter,
        rotation: opts.rotation,
        proc: { w: out.width, h: out.height },
        rev: existing ? existing.rev + 1 : 1,
      };
      await writeBlob(pagePath(pid, pageFileName(page, 'proc')), out.proc);
      await writeBlob(pagePath(pid, pageFileName(page, 'thumb')), out.thumb);
      const origTarget = pagePath(pid, pageFileName(page, 'orig'));
      await Filesystem.copy({ from: item.path, to: origTarget, directory: Directory.Data, toDirectory: Directory.Data });
      if (existing) await store.replacePage(pid, page);
      else await store.addPage(pid, page);
    }
    if (item.source !== 'page') await deletePath(item.path);
    if (!isBatch()) await setSetting('filter', opts.filter);
  } finally {
    if (ownToken) await release(token);
  }

  flow.index++;
  flow.stage = 'corners';
  flow.filter = undefined;
  flow.rotation = undefined;
  if (flow.index < flow.items.length) {
    await saveFlow();
    await nav.replace('corners');
    return;
  }
  const { mode, projectId } = flow;
  await clearFlow();
  if (mode === 'quick') {
    await nav.reset([
      { name: 'home', params: {} },
      { name: 'project', params: { id: projectId } },
      { name: 'export', params: { id: projectId, quick: true } },
    ]);
  } else {
    await nav.popTo('project', { id: projectId });
  }
}

/** Abandonne le parcours (photos non enregistrées supprimées) et revient à l'écran d'origine. */
export async function abandonFlow(): Promise<void> {
  if (!flow) return;
  const { projectId, items, index } = flow;
  for (let i = index; i < items.length; i++) if (items[i].source !== 'page') await deletePath(items[i].path);
  await clearFlow();
  if (projectId) await nav.popTo('project', { id: projectId });
  else await nav.popTo('home');
}

/** Restaure la pile d'écrans pour revenir sur la vérification interrompue. */
export async function resumeFlow(): Promise<void> {
  if (!flow) return;
  const entries: { name: 'home' | 'project' | 'corners'; params: Record<string, unknown> }[] = [{ name: 'home', params: {} }];
  if (flow.projectId) entries.push({ name: 'project', params: { id: flow.projectId } });
  flow.stage = 'corners';
  await saveFlow();
  entries.push({ name: 'corners', params: {} });
  await nav.reset(entries);
}

// ---------- Sélecteur de galerie et « appRestoredResult » ----------

export interface PickContext {
  mode: 'add' | 'quick';
  projectId: string | null;
  /** Remplacer l'image en cours (« Reprendre la photo ») plutôt que démarrer un nouveau parcours. */
  retake?: boolean;
}

export const rememberPick = (ctx: PickContext) => setJson(KEY_PICK, ctx);
export const forgetPick = () => setJson(KEY_PICK, null);
export const pendingPick = () => getJson<PickContext>(KEY_PICK);

/** Traite les images choisies dans la galerie (aussi après une restauration de l'app). */
export async function handlePicked(ctx: PickContext, blobs: (() => Promise<Blob>)[], onProgress?: (i: number, n: number) => void): Promise<void> {
  const items: FlowItem[] = [];
  for (let i = 0; i < blobs.length; i++) {
    onProgress?.(i, blobs.length);
    try {
      items.push(await importImage(await blobs[i](), 'gallery'));
    } catch (e) {
      console.warn('Image ignorée', e);
    }
  }
  await forgetPick();
  if (items.length === 0) throw new Error('Aucune image lisible');
  if (ctx.retake && flow) {
    await replaceCurrent(items[0]);
    for (const extra of items.slice(1)) await deletePath(extra.path);
    await nav.replace('corners');
    return;
  }
  await startFlow(ctx.mode, ctx.projectId, items);
}
