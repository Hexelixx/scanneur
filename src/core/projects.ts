// Gestion des projets PDF. La logique est pure : le stockage réel (Filesystem/Preferences de Capacitor)
// est injecté, ce qui permet de la tester avec un stockage en mémoire.
import type { Db, Page, PageFileKind, Project } from './types';
import { isValidQuad } from './geometry';

export interface MetaStorage {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
}

export interface FileStorage {
  /** Supprime le dossier d'un projet et tout son contenu (sans erreur s'il n'existe pas). */
  deleteProjectDir(projectId: string): Promise<void>;
  /** Liste les dossiers de projets présents sur le téléphone. */
  listProjectDirs(): Promise<string[]>;
  /** Liste les noms de fichiers d'un projet. */
  listFiles(projectId: string): Promise<string[]>;
  deleteFile(projectId: string, name: string): Promise<void>;
}

export const pageFileName = (page: Pick<Page, 'id' | 'rev'>, kind: PageFileKind): string =>
  `${page.id}-${page.rev}-${kind}.jpg`;

const pad = (n: number) => String(n).padStart(2, '0');

/** « Scan AAAA-MM-JJ HHhMM » */
export function defaultProjectName(d: Date): string {
  return `Scan ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}h${pad(d.getMinutes())}`;
}

export function cleanName(name: string, fallback: string): string {
  const n = name.replace(/\s+/g, ' ').trim().slice(0, 100);
  return n || fallback;
}

/** Nom de fichier sûr pour Android (caractères interdits remplacés). */
export function safeFileName(name: string): string {
  const n = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 100);
  return n || 'Scan';
}

export function newId(): string {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${Date.now().toString(36)}${rnd}`;
}

function isPage(p: unknown): p is Page {
  const x = p as Page;
  return (
    !!x &&
    typeof x.id === 'string' &&
    !!x.orig &&
    !!x.proc &&
    Array.isArray(x.corners) &&
    x.corners.length === 4 &&
    typeof x.rev === 'number'
  );
}

/** Lit la base en tolérant les données partielles (on garde tout ce qui est lisible). */
export function parseDb(json: string | null): Db {
  if (!json) return { version: 1, projects: [] };
  const raw = JSON.parse(json) as Partial<Db>;
  const projects = Array.isArray(raw.projects) ? raw.projects : [];
  return {
    version: 1,
    projects: projects
      .filter((p) => p && typeof p.id === 'string')
      .map((p) => ({
        id: p.id,
        name: typeof p.name === 'string' ? p.name : 'Scan',
        createdAt: Number(p.createdAt) || Date.now(),
        updatedAt: Number(p.updatedAt) || Number(p.createdAt) || Date.now(),
        pages: Array.isArray(p.pages) ? p.pages.filter(isPage) : [],
      })),
  };
}

export class ProjectStore {
  private db: Db = { version: 1, projects: [] };
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly meta: MetaStorage,
    private readonly files: FileStorage,
    private readonly now: () => number = Date.now,
  ) {}

  async load(): Promise<void> {
    this.db = parseDb(await this.meta.read());
  }

  /** Sauvegarde immédiate et sérialisée (deux écritures ne se chevauchent jamais). */
  private save(): Promise<void> {
    const json = JSON.stringify(this.db);
    const p = this.chain.then(() => this.meta.write(json));
    this.chain = p.catch(() => undefined);
    return p;
  }

  /** Projets du plus récemment modifié au plus ancien. */
  list(): Project[] {
    return [...this.db.projects].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): Project | undefined {
    return this.db.projects.find((p) => p.id === id);
  }

  private mustGet(id: string): Project {
    const p = this.get(id);
    if (!p) throw new Error('Projet introuvable');
    return p;
  }

  private touch(p: Project) {
    // Garantit une date strictement croissante, même si deux changements tombent dans la même milliseconde.
    p.updatedAt = Math.max(this.now(), p.updatedAt + 1);
  }

  async create(name: string): Promise<Project> {
    const t = this.now();
    const project: Project = {
      id: newId(),
      name: cleanName(name, defaultProjectName(new Date(t))),
      createdAt: t,
      updatedAt: t,
      pages: [],
    };
    this.db.projects.push(project);
    await this.save();
    return project;
  }

  async rename(id: string, name: string): Promise<void> {
    const p = this.mustGet(id);
    p.name = cleanName(name, p.name);
    this.touch(p);
    await this.save();
  }

  /** Supprime le projet ET ses images du téléphone. */
  async remove(id: string): Promise<void> {
    this.db.projects = this.db.projects.filter((p) => p.id !== id);
    await this.save();
    await this.files.deleteProjectDir(id);
  }

  async addPage(projectId: string, page: Page): Promise<void> {
    if (!isValidQuad(page.corners)) throw new Error('Coins invalides');
    const p = this.mustGet(projectId);
    p.pages.push(page);
    this.touch(p);
    await this.save();
  }

  /** Remplace une page modifiée (nouveau recadrage/filtre/rotation) puis supprime les anciens fichiers. */
  async replacePage(projectId: string, page: Page): Promise<void> {
    const p = this.mustGet(projectId);
    const i = p.pages.findIndex((x) => x.id === page.id);
    if (i < 0) throw new Error('Page introuvable');
    const old = p.pages[i];
    p.pages[i] = page;
    this.touch(p);
    await this.save();
    if (old.rev !== page.rev) await this.deletePageFiles(projectId, old);
  }

  /**
   * Retire une page de la liste (sauvegardé tout de suite) SANS supprimer ses fichiers,
   * pour permettre « Annuler ». Appeler purgePageFiles() une fois le délai d'annulation passé.
   */
  async removePage(projectId: string, pageId: string): Promise<{ page: Page; index: number }> {
    const p = this.mustGet(projectId);
    const index = p.pages.findIndex((x) => x.id === pageId);
    if (index < 0) throw new Error('Page introuvable');
    const [page] = p.pages.splice(index, 1);
    this.touch(p);
    await this.save();
    return { page, index };
  }

  async restorePage(projectId: string, page: Page, index: number): Promise<void> {
    const p = this.mustGet(projectId);
    if (p.pages.some((x) => x.id === page.id)) return;
    p.pages.splice(Math.min(Math.max(index, 0), p.pages.length), 0, page);
    this.touch(p);
    await this.save();
  }

  async purgePageFiles(projectId: string, page: Page): Promise<void> {
    const p = this.get(projectId);
    if (p && p.pages.some((x) => x.id === page.id && x.rev === page.rev)) return; // restaurée entre-temps
    await this.deletePageFiles(projectId, page);
  }

  private async deletePageFiles(projectId: string, page: Page): Promise<void> {
    for (const kind of ['orig', 'proc', 'thumb'] as const) {
      await this.files.deleteFile(projectId, pageFileName(page, kind)).catch(() => undefined);
    }
  }

  async movePage(projectId: string, from: number, to: number): Promise<void> {
    const p = this.mustGet(projectId);
    if (from === to || from < 0 || to < 0 || from >= p.pages.length || to >= p.pages.length) return;
    const [page] = p.pages.splice(from, 1);
    p.pages.splice(to, 0, page);
    this.touch(p);
    await this.save();
  }

  /**
   * Ménage au démarrage : supprime les dossiers de projets supprimés et les fichiers qui ne sont plus
   * référencés (ex. app tuée pendant le délai « Annuler » ou au milieu d'une modification).
   */
  async cleanupOrphans(): Promise<number> {
    let removed = 0;
    const known = new Map(this.db.projects.map((p) => [p.id, p]));
    for (const dir of await this.files.listProjectDirs()) {
      const project = known.get(dir);
      if (!project) {
        await this.files.deleteProjectDir(dir);
        removed++;
        continue;
      }
      const keep = new Set<string>();
      for (const page of project.pages) {
        for (const kind of ['orig', 'proc', 'thumb'] as const) keep.add(pageFileName(page, kind));
      }
      for (const name of await this.files.listFiles(dir)) {
        if (!keep.has(name)) {
          await this.files.deleteFile(dir, name);
          removed++;
        }
      }
    }
    return removed;
  }
}
