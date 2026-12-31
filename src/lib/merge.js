import { documentoInventario, documentoProyecto, nowIso, sanitizeInventario, sanitizeProyecto } from './contract.js';

export function compareFechas(a, b) {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  const na = Number.isFinite(ta) ? ta : 0;
  const nb = Number.isFinite(tb) ? tb : 0;
  return na - nb;
}

function fechaMasReciente(a, b) {
  return compareFechas(a, b) >= 0 ? a : b;
}

function pinturasPorId(pinturas) {
  const map = new Map();
  for (const p of pinturas || []) {
    if (p?.id) map.set(p.id, p);
  }
  return map;
}

export function inventariosMismasPinturas(a, b) {
  const left = documentoInventario(a || {});
  const right = documentoInventario(b || {});
  const norm = (inv) => JSON.stringify(
    [...inv.pinturas].sort((x, y) => String(x.id).localeCompare(String(y.id))),
  );
  return norm(left) === norm(right);
}

export function mergeInventario(local, remote, { deletedIds = [], dirtyIds = [] } = {}) {
  const loc = sanitizeInventario(local || {});
  const rem = sanitizeInventario(remote || {});
  const deleted = new Set(deletedIds);
  const dirty = new Set(dirtyIds);
  const localMap = pinturasPorId(loc.pinturas);
  const remoteMap = pinturasPorId(rem.pinturas);
  const pinturas = [];
  const seen = new Set();

  for (const [id, remP] of remoteMap) {
    if (deleted.has(id)) continue;
    if (dirty.has(id) && localMap.has(id)) pinturas.push(localMap.get(id));
    else pinturas.push(remP);
    seen.add(id);
  }
  for (const [id, locP] of localMap) {
    if (seen.has(id) || deleted.has(id)) continue;
    if (dirty.has(id)) pinturas.push(locP);
  }

  return documentoInventario({
    schema_version: 1,
    actualizado: fechaMasReciente(loc.actualizado, rem.actualizado) || nowIso(),
    pinturas,
  });
}

export function mergeProyecto(local, remote) {
  const loc = sanitizeProyecto(local);
  const rem = sanitizeProyecto(remote);
  if (!loc) return rem;
  if (!rem) return loc;
  const localNewer = compareFechas(loc.actualizado, rem.actualizado) >= 0;
  const newer = localNewer ? loc : rem;
  const older = localNewer ? rem : loc;
  const pasos = [...new Set([...(older.pasos_hechos || []), ...(newer.pasos_hechos || [])])];
  const merged = {
    ...older,
    ...newer,
    pasos_hechos: pasos,
    fotos: { ...older.fotos, ...newer.fotos },
  };
  if (older.ajustes_zonas || newer.ajustes_zonas) {
    merged.ajustes_zonas = { ...(older.ajustes_zonas || {}), ...(newer.ajustes_zonas || {}) };
  }
  if (typeof newer.archivado === 'boolean') merged.archivado = newer.archivado;
  else if (typeof older.archivado === 'boolean') merged.archivado = older.archivado;
  return documentoProyecto(merged) || merged;
}

export function mergeJsonByActualizado(local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  return compareFechas(local.actualizado || local.creada, remote.actualizado || remote.creada) >= 0 ? local : remote;
}
