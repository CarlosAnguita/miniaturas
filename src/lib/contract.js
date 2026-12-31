export const SCHEMA_VERSION = 1;
export const ID_RE = /^[a-z0-9-]{3,64}$/;
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const TIPOS_PINTURA = ['acrilica', 'lavado', 'contrast', 'metalica', 'imprimacion', 'otra'];
export const GAMAS = ['base', 'layer', 'shade', 'contrast', 'tecnica', 'general', 'imprimacion', 'barniz'];
export const TIPOS_SOLICITUD = ['pinturas', 'guia', 'paleta'];
export const ROLES = ['dominante', 'secundario', 'acento', 'otro'];
export const CONFIANZAS = ['alta', 'media', 'baja'];
export const MATERIALES = ['armadura', 'tela', 'piel', 'metal', 'cuero', 'peana', 'otro'];
export const FASES = ['imprimacion', 'base', 'sombras', 'tono_medio', 'luces', 'perfilado', 'foco', 'peana', 'otro'];
export const VISTAS = ['frontal', 'trasera'];
export const TEMPERATURAS = ['calida', 'neutra', 'fria'];
export const ATAJOS_LUZ = ['cenital', 'tres_cuartos', 'lateral'];
export const FOTO_LADO_MAX = 1600;
export const FOTO_BYTES_MAX = 900 * 1024;
export const FECHA_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
export const FOTO_RE = /^fotos\/[a-z0-9-]{3,64}\.jpg$/;

export const ETIQUETAS_TIPO = {
  acrilica: 'Acrílica',
  lavado: 'Lavado',
  contrast: 'Contrast',
  metalica: 'Metálica',
  imprimacion: 'Imprimación',
  otra: 'Otra',
};

export const ETIQUETAS_GAMA = {
  base: 'Base',
  layer: 'Layer',
  shade: 'Shade',
  contrast: 'Contrast',
  tecnica: 'Técnica',
  general: 'General',
  imprimacion: 'Imprimación',
  barniz: 'Barniz',
  '': 'Sin clasificar',
};

const CAMPOS_PINTURA = new Set(['id', 'nombre', 'marca', 'color', 'tipo', 'gama', 'notas']);
const CLAVES_PELIGROSAS = new Set(['__proto__', 'constructor', 'prototype']);

export const ETIQUETAS_FASE = {
  imprimacion: 'Imprimación',
  base: 'Base',
  sombras: 'Sombras',
  tono_medio: 'Tono medio',
  luces: 'Luces',
  perfilado: 'Perfilado',
  foco: 'Foco',
  peana: 'Peana',
  otro: 'Otro',
};

export const ETIQUETAS_ROL = {
  dominante: 'Dominante',
  secundario: 'Secundario',
  acento: 'Acento',
  otro: 'Otro',
};

export const ETIQUETAS_MATERIAL = {
  armadura: 'Armadura',
  tela: 'Tela',
  piel: 'Piel',
  metal: 'Metal',
  cuero: 'Cuero',
  peana: 'Peana',
  otro: 'Otro',
};

export function nowIso() {
  return new Date().toISOString();
}

export function isFecha(value) {
  return typeof value === 'string' && FECHA_RE.test(value);
}

export function isFotoPath(value) {
  return typeof value === 'string' && FOTO_RE.test(value);
}

export function fechaOrNow(value) {
  return isFecha(value) ? value : nowIso();
}

export function isId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

export function isColor(value) {
  return typeof value === 'string' && COLOR_RE.test(value);
}

export function normalizeColor(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (COLOR_RE.test(v)) return v;
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`;
  return null;
}

export function clamp01(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.min(1, Math.max(0, x));
}

export function asText(value, fallback = '') {
  if (value == null) return fallback;
  return String(value);
}

function pickEnum(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

export function sanitizePunto(punto) {
  if (!Array.isArray(punto) || punto.length < 2) return null;
  return [clamp01(punto[0]), clamp01(punto[1])];
}

export function sanitizeForma(forma) {
  if (!forma || typeof forma !== 'object') return null;
  const vista = pickEnum(forma.vista, VISTAS, null);
  if (!vista) return null;
  if (forma.tipo === 'elipse') {
    return {
      vista,
      tipo: 'elipse',
      cx: clamp01(forma.cx),
      cy: clamp01(forma.cy),
      rx: Math.max(0.01, clamp01(forma.rx) || 0.08),
      ry: Math.max(0.01, clamp01(forma.ry) || 0.08),
    };
  }
  if (forma.tipo === 'poligono' && Array.isArray(forma.puntos)) {
    const puntos = forma.puntos.map(sanitizePunto).filter(Boolean);
    if (puntos.length < 3) return null;
    return { vista, tipo: 'poligono', puntos };
  }
  return null;
}

export function gamaValida(value) {
  return GAMAS.includes(value) ? value : '';
}

export function gamaDeducida(pintura) {
  const stored = gamaValida(pintura?.gama);
  if (stored) return stored;
  if (pintura?.tipo === 'lavado') return 'shade';
  if (pintura?.tipo === 'contrast') return 'contrast';
  if (pintura?.tipo === 'imprimacion') return 'imprimacion';
  return '';
}

function copiarCamposDesconocidos(raw, dest) {
  if (!raw || typeof raw !== 'object') return dest;
  for (const [clave, valor] of Object.entries(raw)) {
    if (CAMPOS_PINTURA.has(clave) || CLAVES_PELIGROSAS.has(clave)) continue;
    dest[clave] = valor;
  }
  return dest;
}

export function sanitizePintura(raw, { requireId = true } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const color = normalizeColor(raw.color);
  const tipo = pickEnum(raw.tipo, TIPOS_PINTURA, 'otra');
  const nombre = asText(raw.nombre).trim();
  if (!color) return null;
  const pintura = {
    id: isId(raw.id) ? raw.id : null,
    nombre: nombre || 'Pintura sin nombre',
    color,
    tipo,
  };
  if (requireId && !pintura.id) return null;
  if (typeof raw.marca === 'string' && raw.marca.trim()) pintura.marca = raw.marca.trim();
  const gama = gamaValida(raw.gama);
  if (gama) pintura.gama = gama;
  if (typeof raw.notas === 'string' && raw.notas.trim()) pintura.notas = raw.notas.trim();
  return copiarCamposDesconocidos(raw, pintura);
}

export function sanitizeInventario(raw) {
  const pinturas = Array.isArray(raw?.pinturas)
    ? raw.pinturas.map((p) => sanitizePintura(p)).filter(Boolean)
    : [];
  return {
    schema_version: SCHEMA_VERSION,
    actualizado: fechaOrNow(raw?.actualizado),
    pinturas,
  };
}

export function emptyInventario() {
  return { schema_version: SCHEMA_VERSION, actualizado: nowIso(), pinturas: [] };
}

export function sanitizeZona(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
  const formas = Array.isArray(raw.formas) ? raw.formas.map(sanitizeForma).filter(Boolean) : [];
  const zona = {
    id: raw.id,
    nombre: asText(raw.nombre, 'Zona').trim() || 'Zona',
    material: pickEnum(raw.material, MATERIALES, 'otro'),
    formas,
  };
  const color = normalizeColor(raw.color);
  if (color) zona.color = color;
  return zona;
}

export function sanitizePasoPintura(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const partesIn = Array.isArray(raw.partes) ? raw.partes : [];
  const partes = [];
  for (const parte of partesIn) {
    if (!parte || typeof parte !== 'object') continue;
    if (!isId(parte.pintura_id)) continue;
    const proporcion = Number(parte.proporcion);
    partes.push({
      pintura_id: parte.pintura_id,
      proporcion: Number.isFinite(proporcion) && proporcion > 0 ? proporcion : 1,
    });
  }
  const resultado = normalizeColor(raw.resultado);
  const nota = typeof raw.nota === 'string' ? raw.nota.trim() : '';
  if (partes.length === 0) {
    if (!resultado || !nota) return null;
    return { partes: [], resultado, nota, falta: true };
  }
  if (partes.length > 2) partes.length = 2;
  const out = { partes, falta: false };
  if (resultado) out.resultado = resultado;
  if (nota) out.nota = nota;
  return out;
}

export function sanitizePaso(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
  const pinturas = Array.isArray(raw.pinturas)
    ? raw.pinturas.map(sanitizePasoPintura).filter(Boolean)
    : [];
  const paso = {
    id: raw.id,
    fase: pickEnum(raw.fase, FASES, 'otro'),
    titulo: asText(raw.titulo, 'Paso').trim() || 'Paso',
    zonas: Array.isArray(raw.zonas) ? raw.zonas.filter(isId) : [],
    pinturas,
    donde: asText(raw.donde),
    como: asText(raw.como),
    para_que: asText(raw.para_que),
    error_tipico: asText(raw.error_tipico),
    arreglo: asText(raw.arreglo),
    cuando_parar: asText(raw.cuando_parar),
  };
  if (raw.resaltar === 'luces' || raw.resaltar === 'sombras') paso.resaltar = raw.resaltar;
  return paso;
}

export function sanitizeProyecto(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
  const frontal = isFotoPath(raw.fotos?.frontal) ? raw.fotos.frontal : '';
  if (!frontal) return null;
  const proyecto = {
    schema_version: SCHEMA_VERSION,
    id: raw.id,
    nombre: asText(raw.nombre, 'Proyecto').trim() || 'Proyecto',
    creado: fechaOrNow(raw.creado),
    actualizado: fechaOrNow(raw.actualizado),
    fotos: { frontal },
    pasos_hechos: Array.isArray(raw.pasos_hechos) ? raw.pasos_hechos.filter(isId) : [],
  };
  if (isFotoPath(raw.fotos?.trasera) && raw.fotos.trasera !== frontal) {
    proyecto.fotos.trasera = raw.fotos.trasera;
  }
  if (isId(raw.solicitud_actual)) proyecto.solicitud_actual = raw.solicitud_actual;
  if (raw.ajustes_zonas && typeof raw.ajustes_zonas === 'object') {
    const ajustes = {};
    for (const [zid, adj] of Object.entries(raw.ajustes_zonas)) {
      if (!isId(zid) || !adj || typeof adj !== 'object') continue;
      const item = {};
      if (typeof adj.nombre === 'string' && adj.nombre.trim()) item.nombre = adj.nombre.trim();
      if (Array.isArray(adj.formas)) {
        const formas = adj.formas.map(sanitizeForma).filter(Boolean);
        if (formas.length) item.formas = formas;
      }
      if (item.nombre || item.formas) ajustes[zid] = item;
    }
    if (Object.keys(ajustes).length) proyecto.ajustes_zonas = ajustes;
  }
  if (raw.archivado === true) proyecto.archivado = true;
  else if (raw.archivado === false) proyecto.archivado = false;
  return proyecto;
}

export function sanitizeLuz(raw) {
  const azimut = Number(raw?.azimut);
  const elevacion = Number(raw?.elevacion);
  const luz = {
    azimut: Number.isFinite(azimut) ? ((Math.round(azimut) % 360) + 360) % 360 : 45,
    elevacion: Number.isFinite(elevacion) ? Math.min(90, Math.max(0, Math.round(elevacion))) : 45,
    temperatura: pickEnum(raw?.temperatura, TEMPERATURAS, 'neutra'),
  };
  if (ATAJOS_LUZ.includes(raw?.atajo)) luz.atajo = raw.atajo;
  return luz;
}

export function sanitizeSolicitud(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.id)) return null;
  if (!TIPOS_SOLICITUD.includes(raw.tipo)) return null;
  const inventario = Array.isArray(raw.inventario)
    ? raw.inventario.map((p) => sanitizePintura(p)).filter(Boolean)
    : [];
  const base = {
    schema_version: SCHEMA_VERSION,
    id: raw.id,
    tipo: raw.tipo,
    creada: fechaOrNow(raw.creada),
    inventario,
  };
  if (raw.tipo === 'paleta') {
    const sol = { ...base };
    if (typeof raw.notas === 'string' && raw.notas.trim()) sol.notas = raw.notas.trim();
    return sol;
  }
  if (raw.tipo === 'pinturas') {
    const fotos = Array.isArray(raw.fotos) ? raw.fotos.filter(isFotoPath) : [];
    if (fotos.length < 1) return null;
    const sol = { ...base, fotos: fotos.slice(0, 6) };
    if (typeof raw.notas === 'string' && raw.notas.trim()) sol.notas = raw.notas.trim();
    return sol;
  }
  if (!isId(raw.proyecto_id) || !isFotoPath(raw.fotos?.frontal)) return null;
  const colores = Array.isArray(raw.esquema?.colores)
    ? raw.esquema.colores
        .map((c) => {
          const color = normalizeColor(c?.color);
          if (!color) return null;
          const item = { rol: pickEnum(c.rol, ROLES, 'otro'), color };
          if (typeof c.donde === 'string' && c.donde.trim()) item.donde = c.donde.trim();
          return item;
        })
        .filter(Boolean)
    : [];
  const sol = {
    ...base,
    proyecto_id: raw.proyecto_id,
    nombre: asText(raw.nombre, 'Proyecto'),
    fotos: { frontal: raw.fotos.frontal },
    esquema: {
      colores,
      pide_propuesta: Boolean(raw.esquema?.pide_propuesta),
    },
    luz: sanitizeLuz(raw.luz),
  };
  if (isFotoPath(raw.fotos.trasera) && raw.fotos.trasera !== raw.fotos.frontal) {
    sol.fotos.trasera = raw.fotos.trasera;
  }
  if (typeof raw.esquema?.descripcion === 'string' && raw.esquema.descripcion.trim()) {
    sol.esquema.descripcion = raw.esquema.descripcion.trim();
  }
  if (raw.foco && VISTAS.includes(raw.foco.vista)) {
    const punto = sanitizePunto(raw.foco.punto);
    if (punto) sol.foco = { vista: raw.foco.vista, punto };
  }
  if (Array.isArray(raw.marcas)) {
    const marcas = raw.marcas
      .map((m) => {
        if (!m || !VISTAS.includes(m.vista)) return null;
        const punto = sanitizePunto(m.punto);
        const texto = asText(m.texto).trim();
        if (!punto || !texto) return null;
        return { vista: m.vista, punto, texto };
      })
      .filter(Boolean);
    if (marcas.length) sol.marcas = marcas;
  }
  if (typeof raw.notas === 'string' && raw.notas.trim()) sol.notas = raw.notas.trim();
  if (isId(raw.revision_de)) sol.revision_de = raw.revision_de;
  if (typeof raw.cambios === 'string' && raw.cambios.trim()) sol.cambios = raw.cambios.trim();
  if (Array.isArray(raw.zonas_corregidas)) {
    const zonas = raw.zonas_corregidas.map(sanitizeZona).filter(Boolean);
    if (zonas.length) sol.zonas_corregidas = zonas;
  }
  return sol;
}

export function sanitizeRespuestaPinturas(raw) {
  const pinturas = Array.isArray(raw?.pinturas)
    ? raw.pinturas
        .map((p) => {
          const color = normalizeColor(p?.color);
          if (!color) return null;
          const item = {
            color,
            tipo: pickEnum(p.tipo, TIPOS_PINTURA, 'otra'),
            confianza: pickEnum(p.confianza, CONFIANZAS, 'media'),
          };
          if (typeof p.nombre === 'string' && p.nombre.trim()) item.nombre = p.nombre.trim();
          if (typeof p.marca === 'string' && p.marca.trim()) item.marca = p.marca.trim();
          const gama = gamaValida(p.gama);
          if (gama) item.gama = gama;
          if (typeof p.duda === 'string' && p.duda.trim()) item.duda = p.duda.trim();
          if (isFotoPath(p.foto)) item.foto = p.foto;
          const punto = sanitizePunto(p.punto);
          if (punto && item.foto) item.punto = punto;
          if (isId(p.duplicada_de)) item.duplicada_de = p.duplicada_de;
          return item;
        })
        .filter(Boolean)
    : [];
  return pinturas;
}

export function sanitizeRespuestaGuia(raw) {
  const zonas = Array.isArray(raw?.zonas) ? raw.zonas.map(sanitizeZona).filter(Boolean) : [];
  const pasos = Array.isArray(raw?.pasos) ? raw.pasos.map(sanitizePaso).filter(Boolean) : [];
  const colores = Array.isArray(raw?.esquema?.colores)
    ? raw.esquema.colores
        .map((c) => {
          const color = normalizeColor(c?.color);
          if (!color) return null;
          const item = {
            rol: pickEnum(c.rol, ROLES, 'otro'),
            color,
            nombre: asText(c.nombre, 'Color'),
          };
          if (typeof c.donde === 'string' && c.donde.trim()) item.donde = c.donde.trim();
          return item;
        })
        .filter(Boolean)
    : [];
  const luces = Array.isArray(raw?.mapa_luz?.luces) ? raw.mapa_luz.luces.map(sanitizeForma).filter(Boolean) : [];
  const sombras = Array.isArray(raw?.mapa_luz?.sombras)
    ? raw.mapa_luz.sombras.map(sanitizeForma).filter(Boolean)
    : [];
  const avisos = Array.isArray(raw?.avisos)
    ? raw.avisos
        .map((a) => {
          if (!a || typeof a !== 'object') return null;
          const falta = asText(a.falta).trim();
          const alternativa = asText(a.alternativa).trim();
          if (!falta) return null;
          return { falta, alternativa };
        })
        .filter(Boolean)
    : [];
  const guia = {
    resumen: asText(raw?.resumen),
    esquema: {
      explicacion: asText(raw?.esquema?.explicacion),
      colores,
    },
    zonas,
    mapa_luz: {
      nota: asText(raw?.mapa_luz?.nota, 'Mapa de luz aproximado.'),
      luces,
      sombras,
    },
    avisos,
    pasos,
  };
  if (raw?.foco && VISTAS.includes(raw.foco.vista)) {
    const punto = sanitizePunto(raw.foco.punto);
    if (punto) {
      guia.foco = {
        vista: raw.foco.vista,
        punto,
        explicacion: asText(raw.foco.explicacion),
      };
    }
  }
  return guia;
}

export function sanitizeRespuesta(raw) {
  if (!raw || typeof raw !== 'object' || !isId(raw.solicitud_id)) return null;
  if (!TIPOS_SOLICITUD.includes(raw.tipo)) return null;
  const estado = raw.estado === 'error' ? 'error' : raw.estado === 'ok' ? 'ok' : null;
  if (!estado) return null;
  const base = {
    schema_version: SCHEMA_VERSION,
    solicitud_id: raw.solicitud_id,
    tipo: raw.tipo,
    creada: fechaOrNow(raw.creada),
    estado,
  };
  if (estado === 'error') {
    const mensaje = asText(raw.mensaje).trim();
    if (!mensaje) return null;
    return { ...base, mensaje };
  }
  if (raw.tipo === 'pinturas') {
    return { ...base, pinturas: sanitizeRespuestaPinturas(raw) };
  }
  if (raw.tipo === 'paleta') {
    const out = { ...base };
    if (typeof raw.mensaje === 'string' && raw.mensaje.trim()) out.mensaje = raw.mensaje.trim();
    return out;
  }
  const guia = sanitizeRespuestaGuia(raw);
  if (!guia.pasos.length) return null;
  return { ...base, ...guia };
}

export function zonasConAjustes(zonas, ajustes) {
  return (zonas || []).map((zona) => {
    const adj = ajustes?.[zona.id];
    if (!adj) return zona;
    return {
      ...zona,
      nombre: adj.nombre || zona.nombre,
      formas: adj.formas || zona.formas,
    };
  });
}

export function documentoPintura(raw) {
  const p = sanitizePintura(raw);
  if (!p) return null;
  const out = { id: p.id, nombre: p.nombre, color: p.color, tipo: p.tipo };
  if (p.marca) out.marca = p.marca;
  if (p.gama) out.gama = p.gama;
  if (p.notas) out.notas = p.notas;
  return copiarCamposDesconocidos(p, out);
}

export function documentoInventario(raw) {
  const inv = sanitizeInventario(raw || {});
  return {
    schema_version: SCHEMA_VERSION,
    actualizado: fechaOrNow(inv.actualizado),
    pinturas: inv.pinturas.map(documentoPintura).filter(Boolean),
  };
}

export function documentoProyecto(raw) {
  const p = sanitizeProyecto(raw);
  if (!p) return null;
  const out = {
    schema_version: SCHEMA_VERSION,
    id: p.id,
    nombre: p.nombre,
    creado: fechaOrNow(p.creado),
    actualizado: fechaOrNow(p.actualizado),
    fotos: { frontal: p.fotos.frontal },
    pasos_hechos: p.pasos_hechos,
  };
  if (p.fotos.trasera) out.fotos.trasera = p.fotos.trasera;
  if (p.solicitud_actual) out.solicitud_actual = p.solicitud_actual;
  if (p.ajustes_zonas) out.ajustes_zonas = p.ajustes_zonas;
  if (typeof p.archivado === 'boolean') out.archivado = p.archivado;
  return out;
}

export function documentoSolicitud(raw) {
  return sanitizeSolicitud(raw);
}

export function buildInventarioFile(pinturas) {
  return documentoInventario({
    schema_version: SCHEMA_VERSION,
    actualizado: nowIso(),
    pinturas,
  });
}

export function possibleDuplicate(candidate, inventario) {
  const nombre = asText(candidate.nombre).trim().toLowerCase();
  const marca = asText(candidate.marca).trim().toLowerCase();
  const color = normalizeColor(candidate.color);
  const found = (inventario || []).find((p) => {
    if (candidate.duplicada_de && p.id === candidate.duplicada_de) return true;
    const sameName = nombre && p.nombre.trim().toLowerCase() === nombre;
    const sameBrand = !marca || !p.marca || p.marca.trim().toLowerCase() === marca;
    const sameColor = color && p.color === color;
    return (sameName && sameBrand) || (sameName && sameColor);
  });
  if (found) return found;
  if (candidate.duplicada_de) {
    return { id: candidate.duplicada_de, nombre: candidate.nombre || 'una pintura del inventario' };
  }
  return null;
}
