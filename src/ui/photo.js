import { h, svgEl } from '../lib/dom.js';
import { overlayStyle } from '../lib/light.js';

export function formaNode(forma, { fill, stroke, opacity = 0.35 } = {}) {
  if (forma.tipo === 'elipse') {
    return svgEl('ellipse', {
      cx: forma.cx,
      cy: forma.cy,
      rx: forma.rx,
      ry: forma.ry,
      fill: fill || 'rgba(181,69,42,0.35)',
      stroke: stroke || '#b5452a',
      'stroke-width': 0.008,
      opacity,
    });
  }
  const points = (forma.puntos || []).map((p) => p.join(',')).join(' ');
  return svgEl('polygon', {
    points,
    fill: fill || 'rgba(181,69,42,0.35)',
    stroke: stroke || '#b5452a',
    'stroke-width': 0.008,
    opacity,
  });
}

export function photoStage({
  url,
  alt,
  vista = 'frontal',
  luz = null,
  zonas = [],
  highlightZonas = null,
  luces = [],
  sombras = [],
  resaltar = null,
  foco = null,
  marcas = [],
  dimOthers = false,
  onTap = null,
  editableHint = '',
}) {
  const wrap = h('div', { class: 'photo-stage', dataset: { vista } });
  if (!url) {
    wrap.append(h('div', { class: 'photo-missing', text: 'Foto no disponible sin conexión.' }));
    return wrap;
  }
  const img = h('img', { src: url, alt: alt || 'Foto de la miniatura', draggable: 'false' });
  wrap.append(img);

  if (luz) {
    const overlay = h('div', { class: 'light-overlay', 'aria-hidden': 'true' });
    Object.assign(overlay.style, overlayStyle(luz.azimut, luz.elevacion, luz.temperatura, vista));
    wrap.append(overlay);
  }

  const svg = svgEl('svg', {
    class: 'photo-svg',
    viewBox: '0 0 1 1',
    preserveAspectRatio: 'none',
  });

  const zonaIds = highlightZonas;
  for (const zona of zonas) {
    const active = !zonaIds || zonaIds.length === 0 || zonaIds.includes(zona.id);
    if (dimOthers && zonaIds && zonaIds.length && !zonaIds.includes(zona.id)) continue;
    for (const forma of zona.formas || []) {
      if (forma.vista !== vista) continue;
      svg.append(
        formaNode(forma, {
          fill: active ? 'rgba(196,161,90,0.38)' : 'rgba(31,36,48,0.18)',
          stroke: active ? '#c4a15a' : '#1f2430',
          opacity: active ? 0.95 : 0.4,
        }),
      );
    }
  }

  if (resaltar === 'luces' || !resaltar) {
    for (const forma of luces) {
      if (forma.vista !== vista) continue;
      svg.append(formaNode(forma, { fill: 'rgba(255,236,180,0.45)', stroke: '#f0d48a', opacity: resaltar === 'luces' ? 1 : 0.7 }));
    }
  }
  if (resaltar === 'sombras' || !resaltar) {
    for (const forma of sombras) {
      if (forma.vista !== vista) continue;
      svg.append(formaNode(forma, { fill: 'rgba(30,36,56,0.42)', stroke: '#2a3144', opacity: resaltar === 'sombras' ? 1 : 0.7 }));
    }
  }

  if (foco && foco.vista === vista && Array.isArray(foco.punto)) {
    svg.append(
      svgEl('circle', {
        cx: foco.punto[0],
        cy: foco.punto[1],
        r: 0.025,
        fill: 'none',
        stroke: '#fff8ec',
        'stroke-width': 0.01,
      }),
    );
  }

  for (const marca of marcas) {
    if (marca.vista !== vista) continue;
    svg.append(
      svgEl('circle', {
        cx: marca.punto[0],
        cy: marca.punto[1],
        r: 0.018,
        fill: '#b5452a',
        stroke: '#fff8ec',
        'stroke-width': 0.006,
      }),
    );
  }

  wrap.append(svg);

  if (editableHint) wrap.append(h('p', { class: 'photo-hint', text: editableHint }));

  if (onTap) {
    wrap.classList.add('tappable');
    wrap.addEventListener('click', (ev) => {
      const rect = wrap.getBoundingClientRect();
      const x = (ev.clientX - rect.left) / rect.width;
      const y = (ev.clientY - rect.top) / rect.height;
      onTap([Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))], vista);
    });
  }
  return wrap;
}

export function viewToggle(vista, hasBack, onChange) {
  const row = h('div', { class: 'btn-row' });
  const front = h('button', {
    type: 'button',
    class: vista === 'frontal' ? 'btn primary' : 'btn',
    text: 'Frontal',
    onClick: () => onChange('frontal'),
  });
  row.append(front);
  if (hasBack) {
    row.append(
      h('button', {
        type: 'button',
        class: vista === 'trasera' ? 'btn primary' : 'btn',
        text: 'Trasera',
        onClick: () => onChange('trasera'),
      }),
    );
  }
  return row;
}
