import { possibleDuplicate } from './contract.js';

export function pinturasYaEnInventario(pinturas, inventario) {
  const list = Array.isArray(pinturas) ? pinturas : [];
  if (!list.length) return false;
  return list.every((pintura) => possibleDuplicate(pintura, inventario || []));
}

export function clasificacionesPinturasPendientes({
  solicitudes = {},
  respuestas = {},
  inventario = [],
  resolvedIds = [],
  pendingEnvios = [],
} = {}) {
  const resolved = new Set(resolvedIds);
  const items = [];
  const seen = new Set();

  for (const pending of pendingEnvios) {
    if (pending?.tipo !== 'pinturas' || !pending.id || resolved.has(pending.id)) continue;
    if (solicitudes[pending.id]) continue;
    seen.add(pending.id);
    items.push({
      id: pending.id,
      estado: 'espera',
      creada: pending.createdAt ? new Date(pending.createdAt).toISOString() : '',
      fotos: Number(pending.fotos) || 0,
      pinturas: 0,
      mensaje: '',
    });
  }

  const sols = Object.values(solicitudes)
    .filter((sol) => sol?.tipo === 'pinturas')
    .sort((a, b) => String(b.creada || '').localeCompare(String(a.creada || '')));

  for (const sol of sols) {
    if (!sol?.id || resolved.has(sol.id) || seen.has(sol.id)) continue;
    const resp = respuestas[sol.id];
    const fotos = Array.isArray(sol.fotos) ? sol.fotos.length : 0;
    if (!resp) {
      items.push({
        id: sol.id,
        estado: 'espera',
        creada: sol.creada || '',
        fotos,
        pinturas: 0,
        mensaje: '',
      });
      continue;
    }
    if (resp.estado === 'error') {
      items.push({
        id: sol.id,
        estado: 'error',
        creada: sol.creada || '',
        fotos,
        pinturas: 0,
        mensaje: resp.mensaje || '',
      });
      continue;
    }
    if (resp.tipo !== 'pinturas') continue;
    const pinturas = Array.isArray(resp.pinturas) ? resp.pinturas : [];
    if (pinturasYaEnInventario(pinturas, inventario)) continue;
    items.push({
      id: sol.id,
      estado: 'revisar',
      creada: sol.creada || '',
      fotos,
      pinturas: pinturas.length,
      mensaje: '',
    });
  }

  return items;
}
