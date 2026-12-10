// Navigation (pile d'écrans) et état global de l'app.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { ProjectStore } from './core/projects';
import { fileStorage, metaStorage } from './platform/storage';
import { clear } from './ui/dom';

export const store = new ProjectStore(metaStorage, fileStorage);

export interface Screen {
  el: HTMLElement;
  /** Appelé quand l'écran est retiré : libérer caméra, mémoire, écouteurs… */
  destroy?(): void | Promise<void>;
  /** Bouton retour : renvoyer true si l'écran a géré lui-même le retour. */
  onBack?(): boolean | Promise<boolean>;
  onPause?(): void;
  onResume?(): void;
  /** Écran caméra : fond transparent pour laisser voir l'aperçu natif. */
  transparent?: boolean;
  /** Écran à fond noir (caméra, coins, filtre) : icônes claires dans la barre d'état. */
  dark?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Params = Record<string, any>;
type Factory = (params: Params) => Screen | Promise<Screen>;

export type ScreenName = 'home' | 'project' | 'camera' | 'corners' | 'filter' | 'export' | 'about';

interface Entry {
  name: ScreenName;
  params: Params;
}

const registry = new Map<ScreenName, Factory>();
let stack: Entry[] = [];
let current: Screen | null = null;
let root: HTMLElement;
let renderSeq = 0;

export function registerScreen(name: ScreenName, f: Factory) {
  registry.set(name, f);
}

export function initNav(el: HTMLElement) {
  root = el;
}

async function render() {
  const seq = ++renderSeq;
  const top = stack[stack.length - 1];
  const prev = current;
  current = null;
  if (prev) {
    try {
      await prev.destroy?.();
    } catch (e) {
      console.error(e);
    }
  }
  if (seq !== renderSeq) return;
  const f = registry.get(top.name);
  if (!f) throw new Error(`Écran inconnu : ${top.name}`);
  const screen = await f(top.params);
  if (seq !== renderSeq) {
    // Une autre navigation a eu lieu pendant la construction : on jette cet écran.
    await screen.destroy?.();
    return;
  }
  // <html> ET <body> doivent être transparents, sinon l'aperçu natif placé derrière la WebView est masqué.
  document.documentElement.classList.toggle('transparent', !!screen.transparent);
  if (Capacitor.isNativePlatform()) {
    void SystemBars.setStyle({ style: screen.dark ? SystemBarsStyle.Dark : SystemBarsStyle.Default }).catch(() => undefined);
  }
  clear(root);
  root.append(screen.el);
  root.scrollTop = 0;
  current = screen;
}

export const nav = {
  push(name: ScreenName, params: Params = {}) {
    stack.push({ name, params });
    return render();
  },
  replace(name: ScreenName, params: Params = {}) {
    stack[stack.length - 1] = { name, params };
    return render();
  },
  /** Remplace toute la pile (ex. après un PDF rapide : accueil > projet > export). */
  reset(entries: Entry[]) {
    stack = entries;
    return render();
  },
  /** Revient à l'écran précédent. Renvoie false s'il n'y en a pas. */
  pop(): boolean {
    if (stack.length <= 1) return false;
    stack.pop();
    void render();
    return true;
  },
  /** Revient au dernier écran `name` de la pile (ou le place en haut s'il n'y est pas). */
  popTo(name: ScreenName, params?: Params) {
    let i = stack.length - 1;
    while (i >= 0 && stack[i].name !== name) i--;
    if (i < 0) stack = [{ name: 'home', params: {} }, ...(name === 'home' ? [] : [{ name, params: params ?? {} }])];
    else stack = stack.slice(0, i + 1);
    if (params) stack[stack.length - 1].params = params;
    return render();
  },
  current: () => current,
  top: () => stack[stack.length - 1],
  entries: () => [...stack],
};

/** Bouton retour Android : renvoie false si on est à la racine (l'appelant met alors l'app en arrière-plan). */
export async function handleBack(): Promise<boolean> {
  if (current?.onBack && (await current.onBack())) return true;
  return nav.pop();
}
