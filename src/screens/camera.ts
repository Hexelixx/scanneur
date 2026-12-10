import { nav, registerScreen, type Screen } from '../app';
import { getFlow, importImage, replaceCurrent, startFlow, type PickContext } from '../flow';
import {
  capturePhoto,
  ensureCameraPermission,
  FLASH_LABEL,
  savedFlashMode,
  setFlashMode,
  startCamera,
  stopCamera,
  supportedFlashModes,
  type FlashMode,
} from '../platform/camera';
import { viewfinderRect } from '../core/viewfinder';
import { ScanneurNative } from '../platform/native';
import { alertBox, busy } from '../ui/dialogs';
import { h, icon } from '../ui/dom';
import { openGallery } from './gallery';

const FLASH_ICON = { auto: 'flashAuto', on: 'flashOn', off: 'flashOff', torch: 'torch' } as const;

registerScreen('camera', (params): Screen => {
  const ctx: PickContext = {
    mode: (params.mode as 'add' | 'quick') ?? 'add',
    projectId: (params.projectId as string | null) ?? null,
    retake: !!params.retake,
  };
  let alive = true;
  let active = false; // caméra censée tourner (écran visible et app au premier plan)
  let busyCapture = false;
  let pickerOpen = false; // sélecteur de galerie ouvert : ne pas relancer la caméra au retour
  let modes: FlashMode[] = [];
  let flash: FlashMode = 'auto';

  const flashBtn = h('button', { class: 'cam-btn flash-btn hidden', 'aria-label': 'Flash' });
  const shutter = h('button', { class: 'shutter', 'aria-label': 'Prendre la photo' }, h('span', { class: 'shutter-inner' }));
  const focusRing = h('div', { class: 'focus-ring' });
  const flashOverlay = h('div', { class: 'capture-flash' });
  const permPanel = h('div', { class: 'perm-panel hidden' });
  const status = h('div', { class: 'cam-status' }, 'Ouverture de la caméra…');

  const renderFlash = () => {
    flashBtn.classList.toggle('hidden', modes.length < 2);
    flashBtn.replaceChildren(icon(FLASH_ICON[flash]), h('span', { class: 'cam-btn-label' }, FLASH_LABEL[flash]));
    flashBtn.setAttribute('aria-label', `Flash : ${FLASH_LABEL[flash]}`);
  };

  flashBtn.addEventListener('click', async () => {
    if (modes.length < 2) return;
    flash = modes[(modes.indexOf(flash) + 1) % modes.length];
    renderFlash();
    await setFlashMode(flash).catch(() => undefined);
  });

  const showPermissionDenied = () => {
    status.textContent = '';
    permPanel.classList.remove('hidden');
    permPanel.replaceChildren(
      icon('camera', 'icon perm-icon'),
      h('h2', {}, 'Accès à la caméra refusé'),
      h(
        'p',
        {},
        'Scanneur a besoin de la caméra pour photographier tes documents. Les photos restent sur ton téléphone : rien n’est envoyé sur Internet.',
      ),
      h('p', {}, 'Ouvre les réglages de l’app, puis Autorisations › Caméra › Autoriser.'),
      h('button', { class: 'btn primary wide', onclick: () => void ScanneurNative.openAppSettings() }, 'Ouvrir les réglages'),
      h('button', { class: 'btn plain wide', onclick: () => void start() }, 'Réessayer'),
      h('button', { class: 'btn plain wide', onclick: () => void openGallery(ctx, !ctx.retake && ctx.mode === 'add') }, 'Choisir dans la galerie'),
    );
  };

  async function start() {
    if (!alive || document.visibilityState === 'hidden') return;
    active = true;
    permPanel.classList.add('hidden');
    status.textContent = 'Ouverture de la caméra…';
    const perm = await ensureCameraPermission().catch(() => 'denied' as const);
    if (!alive || !active) return;
    if (perm !== 'granted') {
      showPermissionDenied();
      return;
    }
    try {
      await startCamera(placeViewfinder());
      if (!alive || !active) {
        await stopCamera();
        return;
      }
      status.textContent = '';
      modes = await supportedFlashModes();
      const saved = await savedFlashMode();
      flash = modes.includes(saved) ? saved : modes.includes('auto') ? 'auto' : (modes[0] ?? 'off');
      if (modes.length) await setFlashMode(flash, false).catch(() => undefined);
      renderFlash();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/permission/i.test(msg)) showPermissionDenied();
      else status.textContent = `Caméra indisponible : ${msg}`;
    }
  }

  async function stop() {
    active = false;
    await stopCamera();
  }

  shutter.addEventListener('click', async () => {
    if (busyCapture || !active) return;
    busyCapture = true;
    flashOverlay.classList.remove('go');
    void flashOverlay.offsetWidth;
    flashOverlay.classList.add('go');
    let b: ReturnType<typeof busy> | null = null;
    try {
      const blob = await capturePhoto();
      // Après la capture, la caméra se ferme et on passe à la détection.
      await stop();
      b = busy('Préparation de la photo…');
      const item = await importImage(blob, 'camera');
      b.close();
      b = null;
      if (ctx.retake && getFlow()) {
        await replaceCurrent(item);
        await nav.replace('corners');
      } else {
        await startFlow(ctx.mode, ctx.projectId, [item]);
      }
    } catch (e) {
      b?.close();
      await alertBox('Photo impossible', e instanceof Error ? e.message : String(e));
      busyCapture = false;
      if (alive) void start();
    }
  });

  // Viseur 3:4 : même cadrage que la photo (le capteur est en 4:3), tout autour est masqué en noir.
  const frame = h('div', { class: 'cam-frame' });
  const previewWeb = h('div', { id: 'camera-preview-web' });
  function placeViewfinder() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const topBar = el.querySelector('.cam-top');
    const bottomBar = el.querySelector('.cam-bottom');
    const top = el.isConnected && topBar ? topBar.getBoundingClientRect().bottom : 72;
    const bottom = el.isConnected && bottomBar ? bottomBar.getBoundingClientRect().top : H - 150;
    const r = viewfinderRect(W, H, top, bottom);
    for (const node of [frame, previewWeb]) {
      Object.assign(node.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
    }
    return r;
  }

  // Toucher l'écran = mise au point (gérée nativement par le plugin) ; on affiche un repère visuel.
  const viewport = h('div', {
    class: 'cam-viewport',
    onclick: (e: MouseEvent) => {
      focusRing.style.left = `${e.clientX}px`;
      focusRing.style.top = `${e.clientY}px`;
      focusRing.classList.remove('go');
      void focusRing.offsetWidth;
      focusRing.classList.add('go');
    },
  });

  // En mode « Reprendre la photo », fermer la caméra ramène à la vérification des coins.
  const close = async () => {
    if (ctx.retake && getFlow()) await nav.replace('corners');
    else nav.pop();
  };

  const el = h(
    'div',
    { class: 'screen camera' },
    previewWeb,
    frame,
    viewport,
    focusRing,
    flashOverlay,
    h(
      'div',
      { class: 'cam-top' },
      h('button', { class: 'cam-btn', 'aria-label': 'Fermer la caméra', onclick: () => void close() }, icon('close')),
      h('div', { class: 'cam-hint' }, ctx.mode === 'quick' ? 'PDF rapide' : 'Cadre la feuille entière'),
      flashBtn,
    ),
    status,
    h(
      'div',
      { class: 'cam-bottom' },
      h(
        'button',
        {
          class: 'cam-btn gallery-btn',
          'aria-label': 'Choisir dans la galerie',
          onclick: async () => {
            await stop();
            pickerOpen = true;
            try {
              await openGallery(ctx, !ctx.retake && ctx.mode === 'add');
            } finally {
              pickerOpen = false;
            }
            // Si rien n'a été choisi, on reste sur la caméra : on la relance.
            if (alive && nav.top().name === 'camera') void start();
          },
        },
        icon('gallery'),
        h('span', { class: 'cam-btn-label' }, 'Galerie'),
      ),
      shutter,
      h('div', { class: 'cam-spacer' }),
    ),
    permPanel,
  );

  void start();

  return {
    el,
    transparent: true,
    dark: true,
    onBack() {
      void close();
      return true;
    },
    async destroy() {
      alive = false;
      await stop();
    },
    // L'app passe en arrière-plan : on coupe la caméra (batterie, confidentialité) et on la relance au retour.
    onPause() {
      void stop();
    },
    onResume() {
      if (alive && !busyCapture && !pickerOpen) void start();
    },
  };
});
