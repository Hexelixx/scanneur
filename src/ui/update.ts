// Fenêtre « Mise à jour disponible » et installation de l'APK.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { ReleaseInfo } from '../core/updatePolicy';
import { canInstall, downloadApk, ignoreVersion, launchInstaller, openInBrowser, openInstallSettings } from '../platform/updater';
import { alertBox, busy, dialog } from './dialogs';
import { h } from './dom';

export async function showUpdateDialog(release: ReleaseInfo): Promise<void> {
  const notes = release.notes
    ? h('div', { class: 'release-notes' }, release.notes.replace(/\r/g, '').replace(/^#+\s*/gm, '').replace(/\*\*/g, ''))
    : h('p', {}, 'Aucune note de version.');
  const choice = await dialog<'update' | 'later' | 'ignore'>({
    title: 'Mise à jour disponible',
    message: h('div', {}, h('p', { class: 'release-version' }, `Version ${release.version}`), notes, h('p', { class: 'hint' }, 'Tes PDF et projets sont conservés lors de la mise à jour.')),
    buttons: [
      { label: 'Mettre à jour', value: 'update', kind: 'primary' },
      { label: 'Plus tard', value: 'later' },
      { label: 'Ignorer cette version', value: 'ignore' },
    ],
    dismissValue: 'later',
  });
  if (choice === 'ignore') await ignoreVersion(release.version);
  if (choice === 'update') await installUpdate(release);
}

function waitForResume(timeoutMs = 10 * 60 * 1000): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      void handle.then((x) => x.remove());
      resolve();
    };
    const handle = App.addListener('resume', () => setTimeout(finish, 300));
    setTimeout(finish, timeoutMs);
  });
}

export async function installUpdate(release: ReleaseInfo): Promise<void> {
  const apkUrl = release.apkUrl;
  if (!apkUrl || !Capacitor.isNativePlatform()) {
    await openInBrowser(apkUrl ?? release.pageUrl);
    return;
  }

  const b = busy('Téléchargement de la mise à jour…', 0);
  let uri: string;
  try {
    uri = await downloadApk(apkUrl, (p) =>
      b.set(p === null ? 'Téléchargement de la mise à jour…' : `Téléchargement… ${Math.round(p * 100)} %`, p),
    );
  } catch (e) {
    b.close();
    const again = await dialog({
      title: 'Téléchargement impossible',
      message: `${e instanceof Error ? e.message : String(e)}\n\nTu peux télécharger la mise à jour avec ton navigateur.`,
      buttons: [
        { label: 'Annuler', value: false },
        { label: 'Ouvrir dans le navigateur', value: true, kind: 'primary' },
      ],
      dismissValue: false,
    });
    if (again) await openInBrowser(apkUrl);
    return;
  }
  b.close();

  if (!(await canInstall())) {
    const c = await dialog<'settings' | 'browser' | 'cancel'>({
      title: 'Autorisation nécessaire',
      message:
        'Android doit autoriser Scanneur à installer des applications.\n\n1. Touche « Ouvrir le réglage ».\n2. Active « Autoriser depuis cette source ».\n3. Reviens dans Scanneur : l’installation démarrera toute seule.',
      buttons: [
        { label: 'Ouvrir le réglage', value: 'settings', kind: 'primary' },
        { label: 'Télécharger avec le navigateur', value: 'browser' },
        { label: 'Annuler', value: 'cancel' },
      ],
      dismissValue: 'cancel',
    });
    if (c === 'browser') {
      await openInBrowser(apkUrl);
      return;
    }
    if (c !== 'settings') return;
    await openInstallSettings();
    await waitForResume();
    if (!(await canInstall())) {
      await alertBox('Installation non autorisée', 'L’autorisation n’a pas été activée. Tu pourras réessayer depuis « À propos ».');
      return;
    }
  }

  try {
    await launchInstaller(uri);
  } catch {
    // Dernier recours : le navigateur télécharge l'APK et propose de l'installer.
    await openInBrowser(apkUrl);
  }
}
