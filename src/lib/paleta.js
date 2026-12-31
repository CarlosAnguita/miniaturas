import {
  GAMAS,
  ROLES,
  SCHEMA_VERSION,
  asText,
  fechaOrNow,
  gamaDeducida,
  isFecha,
  isId,
} from './contract.js';

export const ORDEN_GAMAS = [...GAMAS, ''];
export const ORDEN_FAMILIAS = [
  'neutros',
  'marrones',
  'amarillos',
  'naranjas',
  'rojos',
  'rosas',
  'morados',
  'azules',
  'verdes',
];

export const ETIQUETAS_FAMILIA = {
  neutros: 'Neutros',
  marrones: 'Marrones y pieles',
  amarillos: 'Amarillos',
  naranjas: 'Naranjas',
  rojos: 'Rojos',
  rosas: 'Rosas',
  morados: 'Morados',
  azules: 'Azules',
  verdes: 'Verdes',
};

export function hexAHsl(hex) {
  const raw = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return { h: 0, s: 0, l: 0 };
  const r = parseInt(raw.slice(0, 2), 16) / 255;
  const g = parseInt(raw.slice(2, 4), 16) / 255;
  const b = parseInt(raw.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

export function familiaTono(color) {
  const { h, s, l } = hexAHsl(color);
  if (s < 0.12) return 'neutros';
  const hue = ((h % 360) + 360) % 360;
  if (hue >= 10 && hue < 50 && (l < 0.45 || s < 0.45)) return 'marrones';
  if (hue >= 345 || hue < 10) return 'rojos';
  if (hue >= 10 && hue < 40) return 'naranjas';
  if (hue >= 40 && hue < 70) return 'amarillos';
  if (hue >= 70 && hue < 170) return 'verdes';
  if (hue >= 170 && hue < 255) return 'azules';
  if (hue >= 255 && hue < 290) return 'morados';
  return 'rosas';
}

function compararPinturasPaleta(a, b) {
  const fa = ORDEN_FAMILIAS.indexOf(familiaTono(a.color));
  const fb = ORDEN_FAMILIAS.indexOf(familiaTono(b.color));
  if (fa !== fb) return fa - fb;
  const la = hexAHsl(a.color).l;
  const lb = hexAHsl(b.color).l;
  if (la !== lb) return la - lb;
  return String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
}

export function agruparPinturasPaleta(pinturas) {
  const grupos = new Map(ORDEN_GAMAS.map((gama) => [gama, []]));
  for (const pintura of pinturas || []) {
    const gama = gamaDeducida(pintura);
    if (!grupos.has(gama)) grupos.set(gama, []);
    grupos.get(gama).push(pintura);
  }
  return ORDEN_GAMAS
    .map((gama) => ({
      gama,
      pinturas: (grupos.get(gama) || []).slice().sort(compararPinturasPaleta),
    }))
    .filter((grupo) => grupo.pinturas.length);
}

export function ordenarPinturasPaleta(pinturas) {
  return agruparPinturasPaleta(pinturas).flatMap((grupo) => grupo.pinturas);
}

function sanitizeRampa(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
  const pasos = Array.isArray(raw.pasos) ? raw.pasos.filter(isId) : [];
  if (pasos.length < 2) return null;
  const rampa = {
    id: raw.id,
    nombre: asText(raw.nombre, 'Rampa').trim() || 'Rampa',
    pasos,
  };
  if (isId(raw.sombra)) rampa.sombra = raw.sombra;
  if (typeof raw.nota === 'string' && raw.nota.trim()) rampa.nota = raw.nota.trim();
  return rampa;
}

function sanitizeIdea(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
  const colores = Array.isArray(raw.colores)
    ? raw.colores
        .map((c) => {
          if (!c || typeof c !== 'object' || !isId(c.pintura_id)) return null;
          return {
            rol: ROLES.includes(c.rol) ? c.rol : 'otro',
            pintura_id: c.pintura_id,
            explicacion: asText(c.explicacion).trim(),
          };
        })
        .filter(Boolean)
    : [];
  if (!colores.length) return null;
  return {
    id: raw.id,
    nombre: asText(raw.nombre, 'Idea').trim() || 'Idea',
    descripcion: asText(raw.descripcion).trim(),
    colores,
  };
}

export function sanitizePaleta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const paleta = {
    schema_version: SCHEMA_VERSION,
    actualizado: fechaOrNow(raw.actualizado),
    inventario_actualizado: isFecha(raw.inventario_actualizado)
      ? raw.inventario_actualizado
      : fechaOrNow(raw.inventario_actualizado),
    valoracion: asText(raw.valoracion),
    fortalezas: Array.isArray(raw.fortalezas)
      ? raw.fortalezas.map((f) => asText(f).trim()).filter(Boolean)
      : [],
    carencias: Array.isArray(raw.carencias)
      ? raw.carencias
          .map((c) => {
            if (!c || typeof c !== 'object') return null;
            const falta = asText(c.falta).trim();
            const por_que = asText(c.por_que).trim();
            if (!falta || !por_que) return null;
            const item = { falta, por_que };
            if (typeof c.sugerencia === 'string' && c.sugerencia.trim()) {
              item.sugerencia = c.sugerencia.trim();
            }
            return item;
          })
          .filter(Boolean)
      : [],
    rampas: Array.isArray(raw.rampas) ? raw.rampas.map(sanitizeRampa).filter(Boolean) : [],
    ideas: Array.isArray(raw.ideas) ? raw.ideas.map(sanitizeIdea).filter(Boolean) : [],
  };
  if (isId(raw.solicitud_id)) paleta.solicitud_id = raw.solicitud_id;
  return paleta;
}

export function inventarioCambioDesdePaleta(inventario, paleta) {
  if (!paleta?.inventario_actualizado || !inventario?.actualizado) return false;
  const inv = Date.parse(inventario.actualizado);
  const pal = Date.parse(paleta.inventario_actualizado);
  if (!Number.isFinite(inv) || !Number.isFinite(pal)) return false;
  return inv > pal;
}
