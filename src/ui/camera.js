import { h } from '../lib/dom.js';
import { analyzePhotoBlob } from '../lib/photo-quality.js';

const OVERLAY_KEY = 'miniaturas.camara.overlay';

const TEXTOS = {
  frontal: 'Encuadra la figura entera con la peana y un poco de margen',
  trasera: 'Gira la figura 180° sin mover la cámara',
  pinturas: 'Que la etiqueta se lea y el tapón no tape el nombre',
};

let active = null;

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

async function pickBestResolution(track) {
  const caps = track.getCapabilities?.();
  if (!caps?.width?.max || !caps?.height?.max) return;
  try {
    await track.applyConstraints({
      width: { ideal: caps.width.max },
      height: { ideal: caps.height.max },
    });
  } catch {
    /* keep current */
  }
}

async function openStream() {
  const attempts = [
    { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1920 } } },
    { audio: false, video: { facingMode: 'environment' } },
    { audio: false, video: true },
  ];
  let lastError = null;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      if (track) await pickBestResolution(track);
      return stream;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('No se ha podido abrir la cámara.');
}

function waitForVideo(video) {
  if (video.readyState >= 2 && video.videoWidth) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('No se ha podido iniciar el visor.'));
    };
    const cleanup = () => {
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
    <ellipse cx="50" cy="128" rx="28" ry="6" fill="none" stroke="rgba(255,248,236,0.92)" stroke-width="1.6"/>
    <path d="M38 118 L40 78 L36 52 Q50 44 64 52 L60 78 L62 118 Z" fill="rgba(255,248,236,0.12)" stroke="rgba(255,248,236,0.92)" stroke-width="1.6"/>
    <circle cx="50" cy="34" r="12" fill="rgba(255,248,236,0.12)" stroke="rgba(255,248,236,0.92)" stroke-width="1.6"/>
    <path d="M36 58 Q22 70 28 92" fill="none" stroke="rgba(255,248,236,0.85)" stroke-width="1.6"/>
    <path d="M64 58 Q80 68 74 96" fill="none" stroke="rgba(255,248,236,0.85)" stroke-width="1.6"/>
  `;
  return svg;
}

function overlayGuide(kind) {
  const wrap = h('div', { class: `camera-guia camera-guia-${kind}`, dataset: { testid: `overlay-${kind}` } });
  if (kind === 'pinturas') {
    wrap.append(h('div', { class: 'camera-guia-rect', 'aria-hidden': 'true' }));
  } else {
    wrap.append(figureSilhouette());
  }
  wrap.append(h('p', { class: 'camera-guia-texto', text: TEXTOS[kind] || TEXTOS.frontal }));
  return wrap;
}

function tipsBlock() {
  return h(
    'details',
    { class: 'camera-tips', dataset: { testid: 'camara-consejos' } },
    h('summary', { text: 'Consejos para la foto' }),
    h(
      'ul',
      {},
      h('li', { text: 'Luz difusa neutra: ventana sin sol directo o lámpara blanca.' }),
      h('li', { text: 'Fondo liso claro o gris.' }),
      h('li', { text: 'Sin flash.' }),
      h('li', { text: 'Cámara a la altura de la figura y paralela.' }),
    ),
  );
}

function closeActive() {
  if (!active) return;
  const { root, stream, previewUrl, onKey, prevOverflow } = active;
  stopStream(stream);
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  document.removeEventListener('keydown', onKey);
  document.body.style.overflow = prevOverflow;
  root.remove();
  active = null;
}

export function closeCamera() {
  closeActive();
}

export async function openCamera({
  kind = 'frontal',
  referenceUrl = '',
  fallbackInput = null,
  onUse,
} = {}) {
  closeActive();

  if (!cameraAvailable()) {
    fallbackInput?.click();
    return { fallback: true };
  }

  let stream;
  try {
    stream = await openStream();
  } catch {
    fallbackInput?.click();
    return { fallback: true };
  }

  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const root = h('div', {
    class: 'camera-layer',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Cámara',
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

  const liveBar = h('div', { class: 'camera-live-bar' }, overlayToggle, tipsBlock(), shutter);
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

  const stage = h('div', { class: 'camera-stage' }, video, previewImg, overlayWrap, warningBox);
  root.append(
    h('div', { class: 'camera-top' }, h('strong', { text: 'Hacer foto' }), closeBtn),
    stage,
    liveBar,
    previewBar,
  );

  let overlayOn = overlayEnabled();
  let capturedBlob = null;
  let previewUrl = '';
  let mode = 'live';

  function paintOverlay() {
    overlayWrap.replaceChildren();
    overlayToggle.textContent = overlayOn ? 'Ocultar guía' : 'Mostrar guía';
    overlayToggle.setAttribute('aria-pressed', overlayOn ? 'true' : 'false');
    if (!overlayOn || mode !== 'live') {
      overlayWrap.hidden = true;
      return;
    }
    overlayWrap.hidden = false;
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
    stream = await openStream();
    video.srcObject = stream;
    if (active) active.stream = stream;
    await video.play().catch(() => {});
    await waitForVideo(video);
  }

  const onKey = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeActive();
    }
  };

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
      await restartStream();
      showLive();
    } catch {
      closeActive();
      fallbackInput?.click();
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
  active = { root, stream, previewUrl, onKey, prevOverflow };

  paintOverlay();
  try {
    await video.play();
    await waitForVideo(video);
  } catch {
    closeActive();
    fallbackInput?.click();
    return { fallback: true };
  }
  closeBtn.focus();
  return { fallback: false };
}
