import { h, svgEl } from '../lib/dom.js';
import { overlayStyle, puntoLuz } from '../lib/light.js';

export function formaNode(forma, { fill, stroke, opacity = 1, width = 0.01 } = {}) {
  if (forma.tipo === 'elipse') {
    return svgEl('ellipse', {
      cx: forma.cx,
      cy: forma.cy,
      rx: forma.rx,
      ry: forma.ry,
      fill: fill || 'none',
      stroke: stroke || '#c4a15a',
      'stroke-width': width,
      opacity,
    });
  }
  const points = (forma.puntos || []).map((p) => p.join(',')).join(' ');
  return svgEl('polygon', {
    points,
    fill: fill || 'none',
    stroke: stroke || '#c4a15a',
    'stroke-width': width,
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
  mode = 'result',
  onTap = null,
  editableHint = '',
}) {
  const wrap = h('div', { class: `photo-stage mode-${mode}`, dataset: { vista } });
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
    const p = puntoLuz(luz.azimut, luz.elevacion, vista);
    const marker = h('div', {
      class: 'light-marker',
      'aria-hidden': 'true',
      dataset: { testid: 'luz-indicador' },
    });
    marker.style.left = `${p.x * 100}%`;
    marker.style.top = `${p.y * 100}%`;
    wrap.append(marker);
  }

  const svg = svgEl('svg', {
    class: 'photo-svg',
    viewBox: '0 0 1 1',
    preserveAspectRatio: 'none',
  });

  const wholeFigure = mode === 'guide' && Array.isArray(highlightZonas) && highlightZonas.length === 0;
  if (!wholeFigure) {
    for (const zona of zonas) {
      const relevant = !highlightZonas || highlightZonas.length === 0 || highlightZonas.includes(zona.id);
      if (mode === 'guide' && highlightZonas && highlightZonas.length && !relevant) continue;
      for (const forma of zona.formas || []) {
        if (forma.vista !== vista) continue;
        svg.append(
          formaNode(forma, {
            fill: mode === 'guide' ? 'rgba(196,161,90,0.16)' : 'rgba(196,161,90,0.22)',
            stroke: '#e0c27a',
            width: mode === 'guide' ? 0.012 : 0.008,
          }),
        );
      }
    }
  }

  const showLuces = mode !== 'guide' || resaltar === 'luces' || !resaltar;
  const showSombras = mode !== 'guide' || resaltar === 'sombras' || !resaltar;
  if (showLuces && (mode !== 'guide' || resaltar === 'luces')) {
    for (const forma of luces) {
      if (forma.vista !== vista) continue;
      svg.append(formaNode(forma, { fill: 'rgba(255,236,180,0.18)', stroke: '#f3d48a', width: 0.01 }));
    }
  }
  if (showSombras && (mode !== 'guide' || resaltar === 'sombras')) {
    for (const forma of sombras) {
      if (forma.vista !== vista) continue;
      svg.append(formaNode(forma, { fill: 'rgba(30,36,56,0.16)', stroke: '#8d97b0', width: 0.01 }));
    }
  }

  if (foco && foco.vista === vista && Array.isArray(foco.punto)) {
    svg.append(
      svgEl('circle', {
        cx: foco.punto[0],
        cy: foco.punto[1],
        r: 0.022,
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
        r: 0.016,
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
  if (!hasBack) return null;
  const row = h('div', { class: 'btn-row view-toggle' });
  row.append(
    h('button', {
      type: 'button',
      class: vista === 'frontal' ? 'btn primary' : 'btn',
      text: 'Frontal',
      onClick: () => onChange('frontal'),
    }),
    h('button', {
      type: 'button',
      class: vista === 'trasera' ? 'btn primary' : 'btn',
      text: 'Trasera',
      onClick: () => onChange('trasera'),
    }),
  );
  return row;
}
