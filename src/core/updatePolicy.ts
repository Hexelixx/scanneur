// Règles de la vérification des mises à jour. Module pur => testable.
import { isNewer, normalizeVersion } from './version';

export const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Vérification automatique au démarrage : au plus une fois par 24 h.
 * Si l'horloge du téléphone a reculé (dernière vérif « dans le futur »), on revérifie.
 */
export function shouldAutoCheck(lastCheckMs: number | null, nowMs: number, intervalMs = AUTO_CHECK_INTERVAL_MS): boolean {
  if (lastCheckMs === null || !Number.isFinite(lastCheckMs)) return true;
  if (lastCheckMs > nowMs) return true;
  return nowMs - lastCheckMs >= intervalMs;
}

/**
 * Faut-il proposer la version `latest` ?
 * - seulement si elle est plus récente que la version installée ;
 * - pas si l'utilisateur a choisi « Ignorer cette version » pour CETTE version précise
 *   (une version encore plus récente sera, elle, proposée).
 * `manual` = vérification lancée à la main depuis « À propos » : on montre même une version ignorée.
 */
export function shouldOffer(latest: string, installed: string, ignored: string | null, manual = false): boolean {
  if (!isNewer(latest, installed)) return false;
  if (manual) return true;
  if (ignored && normalizeVersion(ignored) === normalizeVersion(latest)) return false;
  return true;
}

export interface ReleaseInfo {
  version: string;
  notes: string;
  apkUrl: string | null;
  pageUrl: string;
}

interface GhAsset {
  name: string;
  browser_download_url: string;
}
interface GhRelease {
  tag_name: string;
  body?: string | null;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GhAsset[];
}

/** Extrait l'essentiel de la réponse de l'API « releases/latest » de GitHub. */
export function parseRelease(json: unknown): ReleaseInfo | null {
  const r = json as GhRelease;
  if (!r || typeof r.tag_name !== 'string' || r.draft) return null;
  const apk = (r.assets ?? []).find((a) => a.name.toLowerCase().endsWith('.apk'));
  return {
    version: normalizeVersion(r.tag_name),
    notes: (r.body ?? '').trim(),
    apkUrl: apk ? apk.browser_download_url : null,
    pageUrl: r.html_url,
  };
}
