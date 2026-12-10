import type { Quad } from './geometry';

export type FilterId = 'original' | 'enhanced' | 'gray' | 'bw';
export type Rotation = 0 | 90 | 180 | 270;

export const FILTERS: readonly { id: FilterId; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'enhanced', label: 'Couleur améliorée' },
  { id: 'gray', label: 'Gris' },
  { id: 'bw', label: 'Noir et blanc' },
];

export const DEFAULT_FILTER: FilterId = 'enhanced';

export const isFilterId = (v: unknown): v is FilterId => FILTERS.some((f) => f.id === v);

export interface Size {
  w: number;
  h: number;
}

export interface Page {
  id: string;
  createdAt: number;
  /** Photo d'origine (orientée, ≤ 3200 px) conservée pour pouvoir refaire le recadrage. */
  orig: Size;
  /** Coins choisis, en pixels de la photo d'origine. */
  corners: Quad;
  filter: FilterId;
  rotation: Rotation;
  /** Image finale (redressée + filtre + rotation). */
  proc: Size;
  /** Incrémenté à chaque modification (sert à invalider le cache des <img>). */
  rev: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  pages: Page[];
}

export interface Db {
  version: 1;
  projects: Project[];
}

export type PageFileKind = 'orig' | 'proc' | 'thumb';
