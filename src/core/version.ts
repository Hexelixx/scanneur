// Comparaison de versions selon SemVer 2.0 (https://semver.org/lang/fr/). Module pur => testable.

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const RE = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Accepte « 1.2.3 », « v1.2.3 », « 1.2 », « 1.2.3-beta.1 », « 1.2.3+build ». Renvoie null si invalide. */
export function parseVersion(input: string | null | undefined): SemVer | null {
  if (!input) return null;
  const m = RE.exec(input.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2] ?? 0),
    patch: Number(m[3] ?? 0),
    prerelease: m[4] ? m[4].split('.') : [],
  };
}

function compareIdentifiers(a: string, b: string): number {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na && nb) return Math.sign(Number(a) - Number(b));
  if (na) return -1; // un identifiant numérique a une priorité plus basse qu'un alphanumérique
  if (nb) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** -1 si a < b, 0 si égales, 1 si a > b. Lève une erreur si une version est invalide. */
export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) throw new Error(`Version invalide : ${!va ? a : b}`);
  for (const k of ['major', 'minor', 'patch'] as const) {
    if (va[k] !== vb[k]) return Math.sign(va[k] - vb[k]);
  }
  // Une préversion (1.0.0-beta) précède la version finale (1.0.0).
  const pa = va.prerelease;
  const pb = vb.prerelease;
  if (pa.length === 0 && pb.length === 0) return 0;
  if (pa.length === 0) return 1;
  if (pb.length === 0) return -1;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const c = compareIdentifiers(pa[i], pb[i]);
    if (c !== 0) return c;
  }
  return 0;
}

/** Vrai si `candidate` est strictement plus récente que `installed` (faux si l'une est invalide). */
export function isNewer(candidate: string, installed: string): boolean {
  try {
    return compareVersions(candidate, installed) > 0;
  } catch {
    return false;
  }
}

/** « v1.2.3 » -> « 1.2.3 » (forme canonique utilisée pour l'affichage et « Ignorer cette version »). */
export function normalizeVersion(v: string): string {
  const p = parseVersion(v);
  if (!p) return v.trim();
  return `${p.major}.${p.minor}.${p.patch}${p.prerelease.length ? '-' + p.prerelease.join('.') : ''}`;
}

/** versionCode Android dérivé de la version : 1.2.3 -> 10203. Doit croître à chaque version. */
export function versionCode(v: string): number {
  const p = parseVersion(v);
  if (!p) throw new Error(`Version invalide : ${v}`);
  return p.major * 10000 + p.minor * 100 + p.patch;
}
