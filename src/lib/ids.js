import { ID_RE } from './contract.js';

export function makeId(prefix = 'id') {
  const clean = String(prefix).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 12) || 'id';
  const rand = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36);
  let id = `${clean}-${time}-${rand}`.replace(/-+/g, '-').slice(0, 64);
  if (!ID_RE.test(id)) id = `id-${time}-${rand}`.slice(0, 64);
  return id;
}

export function fotoPath(id) {
  return `fotos/${id}.jpg`;
}
