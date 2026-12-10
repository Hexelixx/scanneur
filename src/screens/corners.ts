import { nav, registerScreen, type Screen } from '../app';
import { MSG_DETECTED, MSG_NOT_DETECTED, initialCorners } from '../core/corners';
import { defaultQuad, fullQuad, moveCorner, type Pt, type Quad } from '../core/geometry';
import { detect, preloadCv } from '../cv/client';
import { abandonFlow, commitCurrent, currentItem, defaultFilter, getFlow, isBatch, saveFlow } from '../flow';
import { fileUrl, readBlob } from '../platform/storage';
import { alertBox, busy, confirmBox, toast } from '../ui/dialogs';
import { h, icon } from '../ui/dom';

const LOUPE = 132; // diamètre de la loupe (px CSS)
const ZOOM = 2.5;

registerScreen('corners', async (): Promise<Screen> => {
  const flow = getFlow();
  const item = currentItem();
  if (!flow || !item) {
    queueMicrotask(() => nav.popTo('home'));
    return { el: h('div') };
  }

  let alive = true;
  let quad: Quad | null = item.corners ?? null;
  // Affichage : rectangle de l'image dans la scène et facteur d'échelle image -> écran.
  let box = { x: 0, y: 0, w: 1, h: 1, s: 1 };
  let natW = item.w;
  let natH = item.h;

  const message = h('div', { class: 'corner-msg' });
  const counter = h('div', { class: 'corner-count' });
  const stage = h('div', { class: 'corner-stage' });
  const img = h('img', { class: 'corner-img', alt: 'Photo à recadrer', draggable: 'false' });
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'corner-svg');
  const shade = document.createElementNS(svgNS, 'path');
  shade.setAttribute('class', 'corner-shade');
  shade.setAttribute('fill-rule', 'evenodd');
  const outline = document.createElementNS(svgNS, 'polygon');
  outline.setAttribute('class', 'corner-outline');
  svg.append(shade, outline);
  const handles = [0, 1, 2, 3].map((i) =>
    h('div', { class: 'handle', role: 'slider', 'aria-label': ['Coin haut gauche', 'Coin haut droit', 'Coin bas droit', 'Coin bas gauche'][i] }, h('span', { class: 'handle-dot' })),
  );
  const loupe = h('canvas', { class: 'loupe hidden', width: String(LOUPE * devicePixelRatio), height: String(LOUPE * devicePixelRatio) });
  const detecting = h('div', { class: 'detecting hidden' }, h('div', { class: 'spinner' }), h('span', {}, 'Détection de la feuille…'));
  stage.append(img, svg, ...handles, loupe, detecting);

  const batch = isBatch();
  const isLast = flow.index === flow.items.length - 1;
  const validateBtn = h('button', { class: 'btn primary validate' }, icon('check'), h('span', {}, batch && !isLast ? 'Valider et suivante' : 'Valider'));
  const resetBtn = h('button', { class: 'tool-btn' }, icon('reset'), h('span', {}, 'Réinitialiser la détection'));
  const fullBtn = h('button', { class: 'tool-btn' }, icon('full'), h('span', {}, 'Image entière'));
  const retakeBtn = h('button', { class: 'tool-btn' }, icon('camera'), h('span', {}, 'Reprendre la photo'));

  if (batch) counter.textContent = `Page ${flow.index + 1} sur ${flow.items.length}`;

  // ---------- Affichage ----------

  const toScreen = (p: Pt): Pt => ({ x: box.x + p.x * box.s, y: box.y + p.y * box.s });

  function layout() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = Math.min(r.width / natW, r.height / natH);
    box = { w: natW * s, h: natH * s, x: (r.width - natW * s) / 2, y: (r.height - natH * s) / 2, s };
    Object.assign(img.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    draw();
  }

  function draw() {
    if (!quad) {
      handles.forEach((hd) => hd.classList.add('hidden'));
      outline.setAttribute('points', '');
      shade.setAttribute('d', '');
      return;
    }
    const pts = quad.map(toScreen);
    const poly = pts.map((p) => `${p.x},${p.y}`).join(' ');
    outline.setAttribute('points', poly);
    shade.setAttribute(
      'd',
      `M${box.x},${box.y}h${box.w}v${box.h}h${-box.w}z M${pts.map((p) => `${p.x},${p.y}`).join(' L')}z`,
    );
    pts.forEach((p, i) => {
      handles[i].classList.remove('hidden');
      handles[i].style.transform = `translate(${p.x}px, ${p.y}px)`;
    });
  }

  function setMessage(detected: boolean) {
    message.textContent = item!.source === 'page' || detected ? MSG_DETECTED : MSG_NOT_DETECTED;
    message.classList.toggle('warn', !(item!.source === 'page' || detected));
  }

  async function persist() {
    item!.corners = quad ?? undefined;
    await saveFlow();
  }

  // ---------- Loupe ----------

  function drawLoupe(imgPt: Pt, finger: Pt) {
    const r = stage.getBoundingClientRect();
    const dpr = devicePixelRatio;
    const ctx = loupe.getContext('2d')!;
    const L = LOUPE * dpr;
    const srcSize = LOUPE / (box.s * ZOOM); // côté de la zone source, en pixels de l'image
    ctx.save();
    ctx.clearRect(0, 0, L, L);
    ctx.beginPath();
    ctx.arc(L / 2, L / 2, L / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, L, L);
    ctx.drawImage(img, imgPt.x - srcSize / 2, imgPt.y - srcSize / 2, srcSize, srcSize, 0, 0, L, L);
    // Bords du quadrilatère dans la loupe
    if (quad) {
      const k = L / srcSize;
      ctx.strokeStyle = '#3fa9ff';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      quad.forEach((q, i) => {
        const x = (q.x - imgPt.x) * k + L / 2;
        const y = (q.y - imgPt.y) * k + L / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.stroke();
    }
    // Réticule
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(L / 2 - 12 * dpr, L / 2);
    ctx.lineTo(L / 2 + 12 * dpr, L / 2);
    ctx.moveTo(L / 2, L / 2 - 12 * dpr);
    ctx.lineTo(L / 2, L / 2 + 12 * dpr);
    ctx.stroke();
    ctx.restore();
    // Position : au-dessus du doigt, ou en dessous si on est trop près du haut ; décalée sur le côté opposé.
    let lx = finger.x - LOUPE / 2;
    let ly = finger.y - LOUPE - 48;
    if (ly < 4) ly = finger.y + 48;
    if (finger.x < r.width / 2) lx = Math.min(r.width - LOUPE - 4, finger.x + 24);
    else lx = Math.max(4, finger.x - LOUPE - 24);
    loupe.style.transform = `translate(${lx}px, ${ly}px)`;
    loupe.classList.remove('hidden');
  }

  // ---------- Déplacement des poignées ----------

  handles.forEach((hd, idx) => {
    let offset = { x: 0, y: 0 };
    let dragging = false;
    hd.addEventListener('pointerdown', (e) => {
      if (!quad) return;
      e.preventDefault();
      hd.setPointerCapture(e.pointerId);
      dragging = true;
      hd.classList.add('active');
      const r = stage.getBoundingClientRect();
      const p = toScreen(quad[idx]);
      offset = { x: e.clientX - r.left - p.x, y: e.clientY - r.top - p.y };
      drawLoupe(quad[idx], p);
    });
    hd.addEventListener('pointermove', (e) => {
      if (!dragging || !quad) return;
      const r = stage.getBoundingClientRect();
      const sx = e.clientX - r.left - offset.x;
      const sy = e.clientY - r.top - offset.y;
      const target = { x: (sx - box.x) / box.s, y: (sy - box.y) / box.s };
      // Refuse tout déplacement qui rendrait le quadrilatère croisé, concave ou trop petit.
      const next = moveCorner(quad, idx, target, natW, natH, natW * natH * 0.005);
      if (next) {
        quad = next;
        draw();
      }
      drawLoupe(quad[idx], toScreen(quad[idx]));
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      hd.classList.remove('active');
      loupe.classList.add('hidden');
      void persist();
    };
    hd.addEventListener('pointerup', end);
    hd.addEventListener('pointercancel', end);
  });

  // ---------- Détection ----------

  async function runDetection(): Promise<Quad | null> {
    detecting.classList.remove('hidden');
    try {
      await preloadCv();
      const r = await detect(await readBlob(item!.path));
      item!.detected = r.quad;
      return r.quad;
    } catch (e) {
      console.error(e);
      item!.detected = null;
      return null;
    } finally {
      detecting.classList.add('hidden');
    }
  }

  fullBtn.addEventListener('click', async () => {
    quad = fullQuad(natW, natH);
    draw();
    await persist();
  });

  resetBtn.addEventListener('click', async () => {
    const d = item.detected === undefined ? await runDetection() : item.detected;
    if (!alive) return;
    const init = initialCorners(d, natW, natH);
    quad = init.corners;
    if (!init.detected) toast('Feuille non détectée — coins replacés près des bords');
    setMessage(init.detected);
    draw();
    await persist();
  });

  retakeBtn.addEventListener('click', () => {
    void nav.replace('camera', { mode: flow.mode === 'quick' ? 'quick' : 'add', projectId: flow.projectId, retake: true });
  });

  validateBtn.addEventListener('click', async () => {
    if (!quad) return;
    await persist();
    if (batch) {
      // Import de plusieurs images : on enchaîne directement avec le filtre par défaut
      // (modifiable ensuite en touchant la page dans le projet).
      const b = busy(`Traitement de la page ${flow.index + 1} sur ${flow.items.length}…`);
      try {
        await commitCurrent({ filter: await defaultFilter(), rotation: 0 });
      } catch (e) {
        await alertBox('Enregistrement impossible', e instanceof Error ? e.message : String(e));
      } finally {
        b.close();
      }
      return;
    }
    flow.stage = 'filter';
    await saveFlow();
    await nav.push('filter');
  });

  // ---------- Construction ----------

  const el = h(
    'div',
    { class: 'screen corners' },
    h(
      'header',
      { class: 'topbar dark' },
      h('button', { class: 'icon-btn', 'aria-label': 'Retour', onclick: () => void back() }, icon('back')),
      h('div', { class: 'topbar-center' }, message, counter),
      h('div', { class: 'icon-btn-spacer' }),
    ),
    stage,
    h('div', { class: 'corner-tools' }, fullBtn, resetBtn, retakeBtn),
    h('footer', { class: 'footer dark' }, validateBtn),
  );

  async function back(): Promise<boolean> {
    const isEdit = flow!.mode === 'edit';
    const ok = await confirmBox(
      isEdit ? 'Abandonner les modifications ?' : 'Abandonner cette photo ?',
      isEdit ? 'La page restera telle qu’elle était.' : batch ? 'Les images pas encore validées ne seront pas ajoutées.' : 'La photo ne sera pas ajoutée au PDF.',
      'Abandonner',
      true,
    );
    if (ok) await abandonFlow();
    return true;
  }

  const ro = new ResizeObserver(() => layout());

  // Chargement de l'image puis détection si nécessaire.
  const url = await fileUrl(item.path);
  img.src = url;
  img.decode().then(
    async () => {
      if (!alive) return;
      natW = img.naturalWidth || item.w;
      natH = img.naturalHeight || item.h;
      ro.observe(stage);
      layout();
      if (!quad) {
        const d = await runDetection();
        if (!alive) return;
        const init = initialCorners(d, natW, natH);
        quad = init.corners;
        setMessage(init.detected);
        draw();
        await persist();
      } else {
        setMessage(item.source === 'page' || item.detected !== null);
        draw();
      }
    },
    async () => {
      if (!alive) return;
      quad = quad ?? defaultQuad(natW, natH);
      ro.observe(stage);
      layout();
      await alertBox('Image illisible', 'Cette image n’a pas pu être ouverte. Reprends la photo.');
    },
  );
  message.textContent = '…';

  return {
    el,
    dark: true,
    onBack: back,
    destroy() {
      alive = false;
      ro.disconnect();
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    },
  };
});
