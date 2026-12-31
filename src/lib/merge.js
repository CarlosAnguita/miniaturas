import { documentoInventario, documentoProyecto, nowIso, sanitizeInventario, sanitizeProyecto } from './contract.js';

function byTime(a, b) {
  return String(a || '').localeCompare(String(b || ''));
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

export function mergeInventario(local, remote, { deletedIds = [] } = {}) {
  const loc = sanitizeInventario(local || {});
  const rem = sanitizeInventario(remote || {});
  const deleted = new Set(deletedIds);
  const localMap = pinturasPorId(loc.pinturas);
  const remoteMap = pinturasPorId(rem.pinturas);
  const localNewer = byTime(loc.actualizado, rem.actualizado) >= 0;
  const ids = new Set([...remoteMap.keys(), ...localMap.keys()]);
  const pinturas = [];
  for (const id of ids) {
    if (deleted.has(id)) continue;
    const locP = localMap.get(id);
    const remP = remoteMap.get(id);
    if (locP && remP) pinturas.push(localNewer ? locP : remP);
    else pinturas.push(locP || remP);
  }
  const actualizado = byTime(loc.actualizado, rem.actualizado) >= 0 ? loc.actualizado : rem.actualizado;
  return documentoInventario({
    schema_version: 1,
    actualizado: actualizado || nowIso(),
    pinturas,
  });
}

export function mergeProyecto(local, remote) {
  const loc = sanitizeProyecto(local);
  const rem = sanitizeProyecto(remote);
  if (!loc) return rem;
  if (!rem) return loc;
  const localNewer = byTime(loc.actualizado, rem.actualizado) >= 0;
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
  return byTime(local.actualizado || local.creada, remote.actualizado || remote.creada) >= 0 ? local : remote;
}
