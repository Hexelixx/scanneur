import './styles.css';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { handleBack, initNav, nav, store } from './app';
import { preloadCv } from './cv/client';
import { loadFlow, pendingPick, resumeFlow } from './flow';
import { autoCheck } from './platform/updater';
import { closeTopDialog, hasOpenDialog } from './ui/dialogs';
import { showUpdateDialog } from './ui/update';
import { importPicked } from './screens/gallery';
import type { PickedImage } from './platform/camera';
import './screens/home';
import './screens/project';
import './screens/camera';
import './screens/corners';
import './screens/filter';
import './screens/export';
import './screens/about';

declare global {
  const __APP_VERSION__: string;
}

interface RestoredResult {
  pluginId: string;
  methodName: string;
  success: boolean;
  data?: { photos?: PickedImage[] };
}

async function boot() {
  const root = document.getElementById('app')!;
  initNav(root);

  // Si Android a tué l'app pendant que le sélecteur de galerie était ouvert, Capacitor nous rend
  // le résultat au redémarrage via cet événement. On le capte tout de suite, on le traite après le chargement.
  let restored: RestoredResult | null = null;
  let onRestored: ((r: RestoredResult) => void) | null = null;
  if (Capacitor.isNativePlatform()) {
    await App.addListener('appRestoredResult', (r) => {
      const res = r as unknown as RestoredResult;
      if (onRestored) onRestored(res);
      else restored = res;
    });
  }

  // OpenCV (≈ 13 Mo) se charge en arrière-plan dès le démarrage pour être prêt à la première photo.
  preloadCv().catch((e) => console.warn('OpenCV pas encore chargé', e));

  await store.load();
  const flow = await loadFlow();
  // Ménage des fichiers orphelins (sans bloquer l'affichage).
  void store.cleanupOrphans().catch(() => undefined);

  const processRestored = async (r: RestoredResult) => {
    if (r.pluginId !== 'Camera' || r.methodName !== 'pickImages') return false;
    const ctx = await pendingPick();
    if (!ctx || !r.success || !r.data?.photos?.length) return false;
    await importPicked(ctx, r.data.photos);
    return true;
  };

  await nav.reset([{ name: 'home', params: {} }]);
  if (restored && (await processRestored(restored))) {
    /* parcours démarré à partir des images restaurées */
  } else if (flow) {
    // L'app avait été fermée en pleine vérification des coins : on y revient.
    await resumeFlow();
  }
  onRestored = (r) => void processRestored(r);

  // Bouton retour Android : ferme d'abord un dialogue, puis revient à l'écran précédent ;
  // à l'accueil, l'app passe en arrière-plan (au lieu d'être quittée).
  void App.addListener('backButton', async () => {
    if (hasOpenDialog()) {
      closeTopDialog();
      return;
    }
    if (!(await handleBack())) await App.minimizeApp();
  });

  void App.addListener('pause', () => nav.current()?.onPause?.());
  void App.addListener('resume', () => nav.current()?.onResume?.());
  document.addEventListener('visibilitychange', () => {
    if (Capacitor.isNativePlatform()) return; // géré par pause/resume sur le téléphone
    if (document.visibilityState === 'hidden') nav.current()?.onPause?.();
    else nav.current()?.onResume?.();
  });

  // Vérification des mises à jour : en silence, au plus une fois par 24 h, sans jamais bloquer.
  setTimeout(async () => {
    const r = await autoCheck();
    if (r && r.status === 'available' && !hasOpenDialog() && nav.top().name === 'home') {
      await showUpdateDialog(r.release);
    }
  }, 2500);
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('app')!.textContent = `Erreur au démarrage : ${e instanceof Error ? e.message : String(e)}`;
});
