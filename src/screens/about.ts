import { nav, registerScreen, type Screen } from '../app';
import { checkNow, installedVersion, RELEASES_URL } from '../platform/updater';
import { h, icon } from '../ui/dom';
import { showUpdateDialog } from '../ui/update';
import { openInBrowser } from '../platform/updater';

registerScreen('about', async (): Promise<Screen> => {
  const version = await installedVersion();
  const status = h('p', { class: 'update-status', 'aria-live': 'polite' });
  const checkBtn = h('button', { class: 'big-btn primary' }, icon('update'), h('span', {}, 'Vérifier les mises à jour'));

  checkBtn.addEventListener('click', async () => {
    checkBtn.disabled = true;
    status.textContent = 'Vérification…';
    const r = await checkNow(true);
    checkBtn.disabled = false;
    switch (r.status) {
      case 'available':
        status.textContent = `Nouvelle version disponible : ${r.release.version}`;
        await showUpdateDialog(r.release);
        break;
      case 'uptodate':
        status.textContent = `Tu as la dernière version (${r.installed}).`;
        break;
      case 'offline':
        status.textContent = 'Pas de connexion Internet. Réessaie plus tard.';
        break;
      case 'error':
        status.textContent = `Vérification impossible pour le moment (${r.message}).`;
        break;
    }
  });

  const el = h(
    'div',
    { class: 'screen about' },
    h(
      'header',
      { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': 'Retour', onclick: () => nav.pop() }, icon('back')),
      h('h1', { class: 'topbar-title' }, 'À propos'),
      h('div', { class: 'icon-btn-spacer' }),
    ),
    h(
      'main',
      { class: 'content' },
      h('div', { class: 'about-head' }, h('img', { class: 'about-logo', src: 'icon.svg', alt: '' }), h('h2', {}, 'Scanneur'), h('p', { class: 'version' }, `Version ${version}`)),
      checkBtn,
      status,
      h(
        'div',
        { class: 'about-text' },
        h('h3', {}, 'Confidentialité'),
        h('p', {}, 'Tes scans ne quittent jamais ton téléphone : tout le traitement (détection, redressement, filtres, PDF) se fait sur l’appareil, sans serveur, et l’app fonctionne entièrement hors ligne.'),
        h('p', {}, 'Seule connexion : une vérification des nouvelles versions sur GitHub (au plus une fois par jour), qui n’envoie aucune donnée personnelle.'),
        h('h3', {}, 'Logiciels libres utilisés'),
        h('p', {}, 'OpenCV (Apache 2.0), jsPDF (MIT), SortableJS (MIT), Capacitor et ses plugins (MIT), camera-preview (MIT).'),
        h('button', { class: 'btn plain wide', onclick: () => void openInBrowser(RELEASES_URL) }, 'Voir les versions sur GitHub'),
      ),
    ),
  );
  return { el };
});
