export function normalizeAzimut(azimut) {
  const n = Number(azimut);
  if (!Number.isFinite(n)) return 0;
  return ((Math.round(n) % 360) + 360) % 360;
}

export function azimutEnVista(azimut, vista) {
  const a = normalizeAzimut(azimut);
  if (vista === 'trasera') return (360 - a) % 360;
  return a;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function puntoLuz(azimut, elevacion, vista) {
  const az = (azimutEnVista(azimut, vista) * Math.PI) / 180;
  const el = (clamp(Number(elevacion) || 0, 0, 90) * Math.PI) / 180;
  const x = 0.5 + 0.36 * Math.sin(az) * Math.cos(el);
  const y = 0.52 - 0.34 * Math.sin(el) - 0.10 * Math.cos(az) * Math.cos(el);
  return {
    x: clamp(x, 0.08, 0.92),
    y: clamp(y, 0.08, 0.92),
  };
}

export function coloresTemperatura(temperatura) {
  if (temperatura === 'calida') {
    return { highlight: 'rgba(255, 214, 150, 0.72)', shadow: 'rgba(48, 28, 36, 0.62)', rim: '#ffd7a1' };
  }
  if (temperatura === 'fria') {
    return { highlight: 'rgba(186, 214, 255, 0.72)', shadow: 'rgba(16, 28, 48, 0.64)', rim: '#c5dcff' };
  }
  return { highlight: 'rgba(255, 248, 236, 0.68)', shadow: 'rgba(28, 32, 44, 0.6)', rim: '#fff6e8' };
}

export const ATAJOS = {
  cenital: { azimut: 0, elevacion: 90, atajo: 'cenital' },
  tres_cuartos: { azimut: 45, elevacion: 45, atajo: 'tres_cuartos' },
  lateral: { azimut: 90, elevacion: 20, atajo: 'lateral' },
};

export function overlayStyle(azimut, elevacion, temperatura, vista) {
  const p = puntoLuz(azimut, elevacion, vista);
  const c = coloresTemperatura(temperatura);
  const hx = Math.round(p.x * 1000) / 10;
  const hy = Math.round(p.y * 1000) / 10;
  return {
    background: `radial-gradient(circle at ${hx}% ${hy}%, ${c.highlight} 0%, rgba(255,255,255,0) 42%, ${c.shadow} 100%)`,
  };
}
