import { describe, it, expect } from 'vitest';
import { compareVersions, isNewer, normalizeVersion, parseVersion, versionCode } from '../src/core/version';
import { shouldAutoCheck, shouldOffer, parseRelease, AUTO_CHECK_INTERVAL_MS } from '../src/core/updatePolicy';

describe('comparaison de versions (semver)', () => {
  it('compare numériquement, pas alphabétiquement', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('2.0.0', '10.0.0')).toBe(-1);
  });
  it('ignore le préfixe v et compare correctement les égalités', () => {
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('1.2.3+build.5', '1.2.3')).toBe(0);
  });
  it('les préversions précèdent la version finale (ordre SemVer officiel)', () => {
    const ordered = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(compareVersions(ordered[i], ordered[i + 1])).toBe(-1);
      expect(compareVersions(ordered[i + 1], ordered[i])).toBe(1);
    }
  });
  it('isNewer', () => {
    expect(isNewer('v1.0.1', '1.0.0')).toBe(true);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('0.9.9', '1.0.0')).toBe(false);
    expect(isNewer('pas-une-version', '1.0.0')).toBe(false);
  });
  it('parse / normalise / versionCode', () => {
    expect(parseVersion('n.importe.quoi')).toBeNull();
    expect(normalizeVersion('v2.3.4')).toBe('2.3.4');
    expect(versionCode('v1.0.0')).toBe(10000);
    expect(versionCode('1.2.3')).toBe(10203);
    expect(versionCode('1.2.4')).toBeGreaterThan(versionCode('1.2.3'));
    expect(versionCode('2.0.0')).toBeGreaterThan(versionCode('1.99.99'));
  });
});

describe('« Ignorer cette version »', () => {
  it('ne propose plus la version ignorée…', () => {
    expect(shouldOffer('1.1.0', '1.0.0', null)).toBe(true);
    expect(shouldOffer('v1.1.0', '1.0.0', '1.1.0')).toBe(false);
    expect(shouldOffer('1.1.0', '1.0.0', 'v1.1.0')).toBe(false);
  });
  it('…mais propose les suivantes', () => {
    expect(shouldOffer('1.2.0', '1.0.0', '1.1.0')).toBe(true);
  });
  it('ne propose jamais une version égale ou plus ancienne', () => {
    expect(shouldOffer('1.0.0', '1.0.0', null)).toBe(false);
    expect(shouldOffer('0.9.0', '1.0.0', null)).toBe(false);
  });
  it('la vérification manuelle montre aussi la version ignorée', () => {
    expect(shouldOffer('1.1.0', '1.0.0', '1.1.0', true)).toBe(true);
  });
});

describe('délai de 24 h', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  it('vérifie si jamais vérifié', () => expect(shouldAutoCheck(null, now)).toBe(true));
  it('ne revérifie pas avant 24 h', () => {
    expect(shouldAutoCheck(now - 1000, now)).toBe(false);
    expect(shouldAutoCheck(now - AUTO_CHECK_INTERVAL_MS + 1, now)).toBe(false);
  });
  it('revérifie à partir de 24 h', () => {
    expect(shouldAutoCheck(now - AUTO_CHECK_INTERVAL_MS, now)).toBe(true);
    expect(shouldAutoCheck(now - 3 * AUTO_CHECK_INTERVAL_MS, now)).toBe(true);
  });
  it('revérifie si l’horloge a reculé', () => expect(shouldAutoCheck(now + 60_000, now)).toBe(true));
});

describe('lecture de la réponse GitHub', () => {
  it('extrait version, notes et APK', () => {
    const r = parseRelease({
      tag_name: 'v1.2.0',
      body: 'Nouveautés',
      html_url: 'https://github.com/x/y/releases/tag/v1.2.0',
      assets: [
        { name: 'notes.txt', browser_download_url: 'https://e/notes.txt' },
        { name: 'Scanneur-v1.2.0.apk', browser_download_url: 'https://e/Scanneur-v1.2.0.apk' },
      ],
    });
    expect(r).toEqual({ version: '1.2.0', notes: 'Nouveautés', apkUrl: 'https://e/Scanneur-v1.2.0.apk', pageUrl: 'https://github.com/x/y/releases/tag/v1.2.0' });
  });
  it('ignore une réponse invalide ou un brouillon', () => {
    expect(parseRelease({ message: 'API rate limit exceeded' })).toBeNull();
    expect(parseRelease({ tag_name: 'v1.0.0', draft: true, html_url: '' })).toBeNull();
  });
});
