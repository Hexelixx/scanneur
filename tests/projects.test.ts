import { describe, it, expect, beforeEach } from 'vitest';
import { ProjectStore, defaultProjectName, pageFileName, parseDb, safeFileName, type FileStorage, type MetaStorage } from '../src/core/projects';
import type { Page } from '../src/core/types';
import { fullQuad } from '../src/core/geometry';

/** Stockage en mémoire qui imite le dossier de l'app sur le téléphone. */
class MemoryFs implements FileStorage, MetaStorage {
  json: string | null = null;
  files = new Map<string, Set<string>>(); // projet -> noms de fichiers
  writes = 0;
  async read() { return this.json; }
  async write(json: string) { this.json = json; this.writes++; }
  add(projectId: string, name: string) {
    if (!this.files.has(projectId)) this.files.set(projectId, new Set());
    this.files.get(projectId)!.add(name);
  }
  addPage(projectId: string, page: Page) {
    for (const k of ['orig', 'proc', 'thumb'] as const) this.add(projectId, pageFileName(page, k));
  }
  async deleteProjectDir(id: string) { this.files.delete(id); }
  async listProjectDirs() { return [...this.files.keys()]; }
  async listFiles(id: string) { return [...(this.files.get(id) ?? [])]; }
  async deleteFile(id: string, name: string) { this.files.get(id)?.delete(name); }
}

let clock = 1_000_000;
const now = () => clock;
let n = 0;
const page = (over: Partial<Page> = {}): Page => ({
  id: `p${++n}`,
  createdAt: clock,
  orig: { w: 1000, h: 1400 },
  corners: fullQuad(1000, 1400),
  filter: 'bw',
  rotation: 0,
  proc: { w: 900, h: 1300 },
  rev: 1,
  ...over,
});

let fs: MemoryFs;
let store: ProjectStore;

beforeEach(async () => {
  fs = new MemoryFs();
  store = new ProjectStore(fs, fs, now);
  await store.load();
  clock = 1_000_000;
});

describe('gestion des projets', () => {
  it('nom par défaut « Scan AAAA-MM-JJ HHhMM »', () => {
    expect(defaultProjectName(new Date(2026, 11, 3, 9, 5))).toBe('Scan 2026-12-03 09h05');
  });

  it('création : sauvegardée immédiatement, nom nettoyé, nom par défaut si vide', async () => {
    const a = await store.create('  Mon   reçu  ');
    expect(a.name).toBe('Mon reçu');
    expect(fs.writes).toBe(1);
    const b = await store.create('   ');
    expect(b.name).toMatch(/^Scan \d{4}-\d{2}-\d{2} \d{2}h\d{2}$/);
    // relecture depuis le « disque »
    const again = new ProjectStore(fs, fs, now);
    await again.load();
    expect(again.list().map((p) => p.name).sort()).toEqual([a.name, b.name].sort());
  });

  it('liste du plus récemment modifié au plus ancien', async () => {
    const a = await store.create('A');
    clock += 10;
    const b = await store.create('B');
    clock += 10;
    expect(store.list().map((p) => p.name)).toEqual(['B', 'A']);
    await store.rename(a.id, 'A2'); // modifier A le remonte en tête
    expect(store.list().map((p) => p.name)).toEqual(['A2', 'B']);
    expect(store.get(b.id)!.name).toBe('B');
  });

  it('renommage sauvegardé, nom vide ignoré', async () => {
    const a = await store.create('A');
    await store.rename(a.id, 'Facture EDF');
    await store.rename(a.id, '   ');
    const again = new ProjectStore(fs, fs, now);
    await again.load();
    expect(again.get(a.id)!.name).toBe('Facture EDF');
  });

  it('ajout et réordonnancement des pages', async () => {
    const a = await store.create('A');
    const [p1, p2, p3] = [page(), page(), page()];
    for (const p of [p1, p2, p3]) await store.addPage(a.id, p);
    await store.movePage(a.id, 0, 2);
    expect(store.get(a.id)!.pages.map((p) => p.id)).toEqual([p2.id, p3.id, p1.id]);
    await store.movePage(a.id, 2, 0);
    expect(store.get(a.id)!.pages.map((p) => p.id)).toEqual([p1.id, p2.id, p3.id]);
    await store.movePage(a.id, 1, 9); // hors limites : ignoré
    expect(store.get(a.id)!.pages.map((p) => p.id)).toEqual([p1.id, p2.id, p3.id]);
    const again = new ProjectStore(fs, fs, now);
    await again.load();
    expect(again.get(a.id)!.pages.map((p) => p.id)).toEqual([p1.id, p2.id, p3.id]);
  });

  it('refuse une page aux coins invalides', async () => {
    const a = await store.create('A');
    const bad = page({ corners: [ { x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 } ] });
    await expect(store.addPage(a.id, bad)).rejects.toThrow();
  });

  it('suppression de page avec « Annuler » : fichiers gardés pendant le délai, restaurée à sa place', async () => {
    const a = await store.create('A');
    const [p1, p2, p3] = [page(), page(), page()];
    for (const p of [p1, p2, p3]) { await store.addPage(a.id, p); fs.addPage(a.id, p); }
    const { page: removed, index } = await store.removePage(a.id, p2.id);
    expect(store.get(a.id)!.pages.map((p) => p.id)).toEqual([p1.id, p3.id]);
    expect(await fs.listFiles(a.id)).toContain(pageFileName(p2, 'orig')); // pas encore effacée
    await store.restorePage(a.id, removed, index);
    expect(store.get(a.id)!.pages.map((p) => p.id)).toEqual([p1.id, p2.id, p3.id]);
    await store.purgePageFiles(a.id, p2); // restaurée => ses fichiers ne doivent PAS être effacés
    expect(await fs.listFiles(a.id)).toContain(pageFileName(p2, 'proc'));
  });

  it('suppression de page définitive : ses images sont effacées', async () => {
    const a = await store.create('A');
    const p1 = page();
    await store.addPage(a.id, p1);
    fs.addPage(a.id, p1);
    await store.removePage(a.id, p1.id);
    await store.purgePageFiles(a.id, p1);
    expect(await fs.listFiles(a.id)).toEqual([]);
  });

  it('modification d’une page : nouvelle révision, anciens fichiers supprimés', async () => {
    const a = await store.create('A');
    const p1 = page();
    await store.addPage(a.id, p1);
    fs.addPage(a.id, p1);
    const edited = { ...p1, filter: 'gray' as const, rev: 2 };
    fs.addPage(a.id, edited);
    await store.replacePage(a.id, edited);
    const files = await fs.listFiles(a.id);
    expect(files.sort()).toEqual(['orig', 'proc', 'thumb'].map((k) => `${p1.id}-2-${k}.jpg`).sort());
    expect(store.get(a.id)!.pages[0].filter).toBe('gray');
  });

  it('suppression d’un projet : métadonnées ET images supprimées', async () => {
    const a = await store.create('A');
    const b = await store.create('B');
    const p1 = page();
    await store.addPage(a.id, p1);
    fs.addPage(a.id, p1);
    fs.addPage(b.id, page());
    await store.remove(a.id);
    expect(store.get(a.id)).toBeUndefined();
    expect(fs.files.has(a.id)).toBe(false);
    expect(fs.files.has(b.id)).toBe(true);
    const again = new ProjectStore(fs, fs, now);
    await again.load();
    expect(again.list().map((p) => p.id)).toEqual([b.id]);
  });

  it('ménage au démarrage : dossiers et fichiers orphelins supprimés, le reste intact', async () => {
    const a = await store.create('A');
    const p1 = page();
    await store.addPage(a.id, p1);
    fs.addPage(a.id, p1);
    fs.add(a.id, 'zzz-1-proc.jpg'); // reste d'une page supprimée (app tuée pendant « Annuler »)
    fs.add('projet-fantome', 'x-1-orig.jpg');
    const removed = await store.cleanupOrphans();
    expect(removed).toBe(2);
    expect((await fs.listFiles(a.id)).sort()).toEqual(['orig', 'proc', 'thumb'].map((k) => pageFileName(p1, k as 'orig')).sort());
    expect(fs.files.has('projet-fantome')).toBe(false);
  });

  it('chaque changement est écrit sur le « disque »', async () => {
    const a = await store.create('A');
    const p1 = page();
    const before = fs.writes;
    await store.addPage(a.id, p1);
    await store.rename(a.id, 'B');
    await store.movePage(a.id, 0, 0); // aucun changement => pas d'écriture
    await store.removePage(a.id, p1.id);
    expect(fs.writes - before).toBe(3);
  });

  it('base abîmée : lecture tolérante des données partielles', () => {
    const db = parseDb(JSON.stringify({ projects: [{ id: 'x', name: 'Ok', pages: [{ id: 'bad' }] }, null, { nope: 1 }] }));
    expect(db.projects).toHaveLength(1);
    expect(db.projects[0].pages).toEqual([]);
    expect(parseDb(null).projects).toEqual([]);
  });

  it('nom de fichier sûr pour Android', () => {
    expect(safeFileName('Facture: 2026/12 "EDF"?')).toBe('Facture- 2026-12 -EDF--');
    expect(safeFileName('  ...  ')).toBe('Scan');
  });
});
