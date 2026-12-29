import { h } from '../lib/dom.js';
import { analyzePhotoBlob } from '../lib/photo-quality.js';

const OVERLAY_KEY = 'miniaturas.camara.overlay';
const VIDEO_TIMEOUT_MS = 8000;
const RES_IDEAL = 1920;
const RES_MAX = 2560;

const TEXTOS = {
  frontal: 'Encuadra la figura entera con la peana y un poco de margen',
  trasera: 'Gira la figura 180° sin mover la cámara',
  pinturas: 'Que la etiqueta se lea y el tapón no tape el nombre',
};

const TITULOS = {
  frontal: 'Foto frontal de la figura',
  trasera: 'Foto trasera de la figura',
  pinturas: 'Foto de los botes',
};

let active = null;
let opening = false;

export function overlayEnabled() {
  try {
    const raw = localStorage.getItem(OVERLAY_KEY);
    if (raw == null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function setOverlayEnabled(on) {
  try {
    localStorage.setItem(OVERLAY_KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function cameraAvailable() {
  return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
}

function stopStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try { track.stop(); } catch { /* ignore */ }
  }
}

function isPermissionDenied(err) {
  const name = err?.name || '';
  return name === 'NotAllowedError' || name === 'PermissionDeniedError';
}

async function tuneTrack(track) {
  const caps = track.getCapabilities?.() || {};
  const next = {};
  if (caps.focusMode && caps.focusMode.includes('continuous')) {
    next.focusMode = 'continuous';
  }
  const maxW = Math.min(RES_MAX, caps.width?.max || RES_MAX);
  const maxH = Math.min(RES_MAX, caps.height?.max || RES_MAX);
  next.width = { ideal: Math.min(RES_IDEAL, maxW) };
  next.height = { ideal: Math.min(RES_IDEAL, maxH) };
  try {
    await track.applyConstraints(next);
  } catch {
    /* keep current */
  }
}

async function openStream() {
  const attempts = [
    {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: RES_IDEAL, max: RES_MAX },
        height: { ideal: RES_IDEAL, max: RES_MAX },
      },
    },
    { audio: false, video: { facingMode: { ideal: 'environment' } } },
    { audio: false, video: true },
  ];
  let lastError = null;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      if (track) await tuneTrack(track);
      return stream;
    } catch (err) {
      lastError = err;
      if (isPermissionDenied(err)) throw err;
    }
  }
  throw lastError || new Error('No se ha podido abrir la cámara.');
}

function waitForVideo(video, timeoutMs = VIDEO_TIMEOUT_MS) {
  if (video.readyState >= 2 && video.videoWidth) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('La cámara ha tardado demasiado en iniciar.'));
    }, timeoutMs);
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('No se ha podido iniciar el visor.'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onError);
  });
}

function captureFrame(video) {
  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.drawImage(video, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('No se ha podido capturar la foto.'));
        else resolve(blob);
      },
      'image/jpeg',
      0.92,
    );
  });
}

function figureSilhouette() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 140');
  svg.setAttribute('class', 'camera-silueta');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `
    <g fill="none" stroke="#1a120c" stroke-width="3.2" stroke-linejoin="round">
      <ellipse cx="50" cy="128" rx="28" ry="6"/>
      <path d="M38 118 L40 78 L36 52 Q50 44 64 52 L60 78 L62 118 Z"/>
      <circle cx="50" cy="34" r="12"/>
      <path d="M36 58 Q22 70 28 92"/>
      <path d="M64 58 Q80 68 74 96"/>
    </g>
    <g fill="rgba(255,248,236,0.10)" stroke="#fff8ec" stroke-width="1.5" stroke-linejoin="round">
      <ellipse cx="50" cy="128" rx="28" ry="6"/>
      <path d="M38 118 L40 78 L36 52 Q50 44 64 52 L60 78 L62 118 Z"/>
      <circle cx="50" cy="34" r="12"/>
      <path d="M36 58 Q22 70 28 92" fill="none"/>
      <path d="M64 58 Q80 68 74 96" fill="none"/>
    </g>
  `;
  return svg;
}

function overlayGuide(kind) {
  const wrap = h('div', { class: `camera-guia camera-guia-${kind}`, dataset: { testid: `overlay-${kind}` } });
  wrap.append(h('p', { class: 'camera-guia-texto', text: TEXTOS[kind] || TEXTOS.frontal }));
  if (kind === 'pinturas') {
    wrap.append(h('div', { class: 'camera-guia-rect', 'aria-hidden': 'true' }));
  } else {
    wrap.append(figureSilhouette());
  }
  return wrap;
}

function tipsBlock(kind) {
  const items = [
    h('li', { text: 'Luz difusa neutra: ventana sin sol directo o lámpara blanca.' }),
    h('li', { text: 'Fondo liso claro o gris.' }),
    h('li', { text: 'Sin flash.' }),
  ];
  if (kind !== 'pinturas') {
    items.push(h('li', { text: 'Cámara a la altura de la figura y paralela.' }));
  }
  return h(
    'details',
    { class: 'camera-tips', dataset: { testid: 'camara-consejos' } },
    h('summary', { text: 'Consejos para la foto' }),
    h('ul', {}, ...items),
  );
}

function videoContentBox(video, stage) {
  const stageRect = stage.getBoundingClientRect();
  const viewRect = video.getBoundingClientRect();
  const vw = video.videoWidth || 0;
  const vh = video.videoHeight || 0;
  if (!vw || !vh || !viewRect.width || !viewRect.height) {
    return {
      left: viewRect.left - stageRect.left,
      top: viewRect.top - stageRect.top,
      width: viewRect.width,
      height: viewRect.height,
    };
  }
  const scale = Math.min(viewRect.width / vw, viewRect.height / vh);
  const width = vw * scale;
  const height = vh * scale;
  return {
    left: viewRect.left - stageRect.left + (viewRect.width - width) / 2,
    top: viewRect.top - stageRect.top + (viewRect.height - height) / 2,
    width,
    height,
  };
}

function closeActive() {
  if (!active) return;
  const current = active;
  active = null;
  current.closed = true;
  stopStream(current.stream);
  current.stream = null;
  if (current.previewUrl) URL.revokeObjectURL(current.previewUrl);
  document.removeEventListener('keydown', current.onKey);
  window.removeEventListener('resize', current.onResize);
  current.resizeObserver?.disconnect();
  document.body.style.overflow = current.prevOverflow;
  current.root.remove();
}

export function closeCamera() {
  closeActive();
}

function showFallbackNotice({ fallbackInput, message }) {
  closeActive();
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  const root = h('div', {
    class: 'camera-layer camera-fallback',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Cámara no disponible',
    dataset: { testid: 'camara-fallback' },
  });
  const closeBtn = h('button', {
    class: 'camera-close',
    type: 'button',
    'aria-label': 'Cerrar',
    text: '×',
    onClick: () => {
      document.body.style.overflow = prevOverflow;
      root.remove();
    },
  });
  const useNative = h('button', {
    class: 'btn primary block',
    type: 'button',
    dataset: { testid: 'camara-usar-nativa' },
    text: 'Usar la cámara del móvil',
    onClick: () => {
      document.body.style.overflow = prevOverflow;
      root.remove();
      fallbackInput?.click();
    },
  });
  root.append(
    h('div', { class: 'camera-top' }, h('strong', { text: 'No se ha podido abrir el visor' }), closeBtn),
    h('div', { class: 'camera-fallback-body' },
      h('p', { text: message || 'La cámara de la app no está disponible. Puedes usar la cámara del sistema.' }),
      useNative,
    ),
  );
  document.body.append(root);
  useNative.focus();
}

export async function openCamera({
  kind = 'frontal',
  referenceUrl = '',
  fallbackInput = null,
  onUse,
} = {}) {
  if (opening || active) return { fallback: false, busy: true };
  opening = true;
  closeActive();

  if (!cameraAvailable()) {
    opening = false;
    showFallbackNotice({
      fallbackInput,
      message: 'Este navegador no permite el visor de la app. Usa la cámara del móvil.',
    });
    return { fallback: true };
  }

  let stream;
  try {
    stream = await openStream();
  } catch (err) {
    opening = false;
    showFallbackNotice({
      fallbackInput,
      message: isPermissionDenied(err)
        ? 'No hay permiso para la cámara de la app. Pulsa el botón para usar la cámara del móvil.'
        : 'No se ha podido abrir la cámara de la app. Pulsa el botón para usar la cámara del móvil.',
    });
    return { fallback: true };
  }

  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const root = h('div', {
    class: 'camera-layer',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': TITULOS[kind] || 'Cámara',
    dataset: { testid: 'camara-visor' },
  });

  const video = h('video', {
    class: 'camera-video',
    autoplay: true,
    muted: true,
    playsinline: true,
    'aria-label': 'Visor de la cámara',
  });
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.muted = true;
  video.srcObject = stream;

  const previewImg = h('img', {
    class: 'camera-preview',
    alt: 'Vista previa de la foto',
    dataset: { testid: 'camara-preview' },
    hidden: true,
  });

  const overlayWrap = h('div', { class: 'camera-overlay', dataset: { testid: 'camara-overlay' } });
  const refImg = referenceUrl
    ? h('img', {
      class: 'camera-ref',
      src: referenceUrl,
      alt: '',
      'aria-hidden': 'true',
      dataset: { testid: 'camara-ref-frontal' },
    })
    : null;

  const warningBox = h('div', {
    class: 'camera-avisos',
    dataset: { testid: 'camara-aviso' },
    hidden: true,
    role: 'status',
  });

  const shutter = h('button', {
    class: 'camera-shutter',
    type: 'button',
    'aria-label': 'Disparar',
    dataset: { testid: 'camara-disparar' },
  });

  const closeBtn = h('button', {
    class: 'camera-close',
    type: 'button',
    'aria-label': 'Cerrar cámara',
    dataset: { testid: 'camara-cerrar' },
    text: '×',
  });

  const overlayToggle = h('button', {
    class: 'btn camera-toggle',
    type: 'button',
    dataset: { testid: 'camara-overlay-toggle' },
  });

  const liveBar = h(
    'div',
    { class: 'camera-live-bar' },
    h('div', { class: 'camera-live-tools' }, overlayToggle, tipsBlock(kind)),
    shutter,
  );
  const previewBar = h('div', {
    class: 'camera-preview-bar',
    hidden: true,
    dataset: { testid: 'camara-preview-bar' },
  });

  const repeatBtn = h('button', {
    class: 'btn',
    type: 'button',
    dataset: { testid: 'camara-repetir' },
    text: 'Repetir',
  });
  const useBtn = h('button', {
    class: 'btn primary',
    type: 'button',
    dataset: { testid: 'camara-usar' },
    text: 'Usar',
    disabled: true,
  });
  previewBar.append(repeatBtn, useBtn);

  const stage = h('div', { class: 'camera-stage', dataset: { testid: 'camara-stage' } }, video, previewImg, overlayWrap, warningBox);
  root.append(
    h('div', { class: 'camera-top' }, h('strong', { text: TITULOS[kind] || 'Hacer foto' }), closeBtn),
    stage,
    liveBar,
    previewBar,
  );

  let overlayOn = overlayEnabled();
  let capturedBlob = null;
  let previewUrl = '';
  let mode = 'live';

  function placeOverlay() {
    const box = videoContentBox(video, stage);
    overlayWrap.style.left = `${box.left}px`;
    overlayWrap.style.top = `${box.top}px`;
    overlayWrap.style.width = `${box.width}px`;
    overlayWrap.style.height = `${box.height}px`;
    overlayWrap.style.right = 'auto';
    overlayWrap.style.bottom = 'auto';
  }

  function paintOverlay() {
    overlayWrap.replaceChildren();
    overlayToggle.textContent = overlayOn ? 'Ocultar guía' : 'Mostrar guía';
    overlayToggle.setAttribute('aria-pressed', overlayOn ? 'true' : 'false');
    if (!overlayOn || mode !== 'live') {
      overlayWrap.hidden = true;
      return;
    }
    overlayWrap.hidden = false;
    placeOverlay();
    if (kind === 'trasera' && refImg) overlayWrap.append(refImg);
    overlayWrap.append(overlayGuide(kind));
  }

  function showLive() {
    mode = 'live';
    video.hidden = false;
    previewImg.hidden = true;
    liveBar.hidden = false;
    previewBar.hidden = true;
    warningBox.hidden = true;
    warningBox.replaceChildren();
    paintOverlay();
  }

  async function showPreview(blob) {
    mode = 'preview';
    capturedBlob = blob;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    previewImg.src = previewUrl;
    previewImg.hidden = false;
    video.hidden = true;
    liveBar.hidden = true;
    previewBar.hidden = false;
    overlayWrap.hidden = true;
    useBtn.disabled = true;
    stopStream(stream);
    stream = null;
    video.srcObject = null;
    if (active) active.stream = null;
    if (active) active.previewUrl = previewUrl;

    let analysis = { warnings: [] };
    try {
      analysis = await analyzePhotoBlob(blob);
    } catch {
      analysis = { warnings: [] };
    }
    warningBox.replaceChildren();
    if (analysis.warnings.length) {
      warningBox.hidden = false;
      for (const text of analysis.warnings) warningBox.append(h('p', { text }));
    } else {
      warningBox.hidden = true;
    }
    useBtn.disabled = false;
  }

  async function restartStream() {
    const next = await openStream();
    if (!active || active.closed || active.root !== root) {
      stopStream(next);
      return false;
    }
    stream = next;
    video.srcObject = stream;
    active.stream = stream;
    await video.play().catch(() => {});
    await waitForVideo(video);
    return true;
  }

  const onKey = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeActive();
    }
  };
  const onResize = () => {
    if (mode === 'live') placeOverlay();
  };
  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
      if (mode === 'live') requestAnimationFrame(() => placeOverlay());
    })
    : null;
  resizeObserver?.observe(stage);
  liveBar.querySelector('.camera-tips')?.addEventListener('toggle', () => {
    placeOverlay();
    requestAnimationFrame(() => placeOverlay());
  });
  video.addEventListener('loadeddata', () => {
    if (mode === 'live') placeOverlay();
  });
  video.addEventListener('resize', () => {
    if (mode === 'live') placeOverlay();
  });

  overlayToggle.addEventListener('click', () => {
    overlayOn = !overlayOn;
    setOverlayEnabled(overlayOn);
    paintOverlay();
  });

  closeBtn.addEventListener('click', () => closeActive());

  shutter.addEventListener('click', async () => {
    shutter.disabled = true;
    try {
      await waitForVideo(video);
      const blob = await captureFrame(video);
      await showPreview(blob);
    } catch (err) {
      warningBox.hidden = false;
      warningBox.replaceChildren(h('p', { text: err.message || 'No se ha podido disparar.' }));
    } finally {
      shutter.disabled = false;
    }
  });

  repeatBtn.addEventListener('click', async () => {
    capturedBlob = null;
    try {
      const ok = await restartStream();
      if (ok) showLive();
    } catch {
      closeActive();
      showFallbackNotice({
        fallbackInput,
        message: 'No se ha podido reabrir el visor. Pulsa el botón para usar la cámara del móvil.',
      });
    }
  });

  useBtn.addEventListener('click', async () => {
    if (!capturedBlob) return;
    const blob = capturedBlob;
    closeActive();
    await onUse?.(blob);
  });

  document.body.append(root);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  active = { root, stream, previewUrl, onKey, prevOverflow, onResize, resizeObserver, closed: false };
  opening = false;

  paintOverlay();
  try {
    await video.play();
    await waitForVideo(video);
    placeOverlay();
  } catch {
    stopStream(stream);
    stream = null;
    if (active) active.stream = null;
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!active || active.closed) return { fallback: true };
      stream = await openStream();
      if (!active || active.closed) {
        stopStream(stream);
        return { fallback: true };
      }
      active.stream = stream;
      video.srcObject = stream;
      await video.play();
      await waitForVideo(video);
      placeOverlay();
    } catch {
      closeActive();
      showFallbackNotice({
        fallbackInput,
        message: 'El visor no ha llegado a iniciar. Pulsa el botón para usar la cámara del móvil.',
      });
      return { fallback: true };
    }
  }
  closeBtn.focus();
  return { fallback: false };
}
