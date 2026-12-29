export const GITHUB_API = 'https://api.github.com';
export const DATA_OWNER = 'CarlosAnguita';
export const DATA_REPO = 'miniaturas-data';
export const DATA_FULL = `${DATA_OWNER}/${DATA_REPO}`;
export const TOKEN_HELP_URL = 'https://github.com/settings/personal-access-tokens/new';

export class GitHubError extends Error {
  constructor(message, { status = 0, code = 'github' } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.code = code;
  }
}

export function githubHeaders(token, extra = {}) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

export function encodeBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeBase64(text) {
  const clean = String(text || '').replace(/\s/g, '');
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function encodeJsonBase64(obj) {
  const json = `${JSON.stringify(obj, null, 2)}\n`;
  return encodeBase64(new TextEncoder().encode(json));
}

export function decodeJsonBytes(bytes) {
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text);
}

function contentsUrl(path = '') {
  const clean = String(path || '').replace(/^\/+/, '');
  return clean
    ? `${GITHUB_API}/repos/${DATA_FULL}/contents/${clean}`
    : `${GITHUB_API}/repos/${DATA_FULL}/contents`;
}

async function parseError(res) {
  let detail = '';
  try {
    const data = await res.json();
    detail = data?.message || '';
  } catch {
    detail = '';
  }
  if (res.status === 401) {
    return new GitHubError('El token no es válido o ha caducado. Crea uno nuevo y pégalo otra vez.', {
      status: 401,
      code: 'auth',
    });
  }
  if (res.status === 403) {
    const rate = /rate limit/i.test(detail);
    return new GitHubError(
      rate
        ? 'GitHub ha limitado las consultas. Espera un minuto y vuelve a intentarlo.'
        : 'El token no tiene permiso para este repositorio. Debe poder leer y escribir Contents solo en miniaturas-data.',
      { status: 403, code: rate ? 'rate' : 'forbidden' },
    );
  }
  if (res.status === 404) {
    return new GitHubError(
      'No se encuentra el repositorio privado miniaturas-data, o el token no puede verlo. Revisa el nombre del repo y el permiso Contents.',
      { status: 404, code: 'missing' },
    );
  }
  if (res.status === 409 || res.status === 422) {
    return new GitHubError('Hay un conflicto al guardar. Se reintentará fusionando los cambios.', {
      status: res.status,
      code: 'conflict',
    });
  }
  return new GitHubError(detail || `GitHub respondió con el código ${res.status}.`, {
    status: res.status,
    code: 'http',
  });
}

export async function githubFetch(token, url, options = {}) {
  const { headers: extraHeaders, ...rest } = options;
  let res;
  try {
    res = await fetch(url, {
      ...rest,
      cache: 'no-store',
      headers: githubHeaders(token, extraHeaders),
    });
  } catch {
    throw new GitHubError('No hay conexión con GitHub. Comprueba la red e inténtalo de nuevo.', {
      status: 0,
      code: 'network',
    });
  }
  return res;
}

export async function validateToken(token) {
  const trimmed = String(token || '').trim();
  if (!trimmed) {
    throw new GitHubError('Pega el token para conectar este dispositivo.', { code: 'empty' });
  }
  const repoRes = await githubFetch(trimmed, `${GITHUB_API}/repos/${DATA_FULL}`);
  if (!repoRes.ok) throw await parseError(repoRes);
  const repo = await repoRes.json();
  if (repo.full_name && repo.full_name !== DATA_FULL) {
    throw new GitHubError('El token no apunta al repositorio miniaturas-data.', { code: 'wrong-repo' });
  }
  const contentsRes = await githubFetch(trimmed, contentsUrl(''));
  if (contentsRes.status === 404) {
    return { ok: true, empty: true, private: Boolean(repo.private) };
  }
  if (!contentsRes.ok) throw await parseError(contentsRes);
  return { ok: true, empty: false, private: Boolean(repo.private) };
}

export async function getContents(token, path) {
  const res = await githubFetch(token, contentsUrl(path));
  if (res.status === 404) return null;
  if (!res.ok) throw await parseError(res);
  return res.json();
}

export async function getJsonFile(token, path) {
  const data = await getContents(token, path);
  if (!data) return null;
  if (Array.isArray(data)) {
    throw new GitHubError(`Se esperaba un archivo en ${path}.`, { code: 'not-file' });
  }
  let bytes;
  if (data.content) bytes = decodeBase64(data.content);
  else {
    const raw = await githubFetch(token, contentsUrl(path), {
      headers: { Accept: 'application/vnd.github.raw' },
    });
    if (!raw.ok) throw await parseError(raw);
    bytes = new Uint8Array(await raw.arrayBuffer());
  }
  return { sha: data.sha, json: decodeJsonBytes(bytes), path };
}

export async function getBinaryFile(token, path) {
  const res = await githubFetch(token, contentsUrl(path), {
    headers: { Accept: 'application/vnd.github.raw' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await parseError(res);
  const buf = new Uint8Array(await res.arrayBuffer());
  return { bytes: buf, path };
}

export async function listDir(token, path) {
  const data = await getContents(token, path);
  if (!data) return [];
  if (!Array.isArray(data)) return [];
  return data.filter((item) => item && item.name !== '.gitkeep');
}

export async function putFile(token, path, { contentBase64, sha, message }) {
  const body = {
    message: message || `Actualiza ${path}`,
    content: contentBase64,
    branch: 'main',
  };
  if (sha) body.sha = sha;
  const res = await githubFetch(token, contentsUrl(path), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await parseError(res);
  return res.json();
}

export async function writeJsonWithRetry(token, path, buildNext, { message, retries = 4 } = {}) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    const current = await getJsonFile(token, path);
    const next = await buildNext(current?.json || null);
    try {
      const result = await putFile(token, path, {
        contentBase64: encodeJsonBase64(next),
        sha: current?.sha,
        message: message || `Actualiza ${path}`,
      });
      return { json: next, sha: result?.content?.sha || current?.sha };
    } catch (err) {
      lastError = err;
      if (err.code !== 'conflict') throw err;
    }
  }
  throw lastError;
}

export async function writeImmutable(token, path, contentBase64, message) {
  const current = await getContents(token, path);
  if (current && !Array.isArray(current)) {
    return { existed: true, sha: current.sha };
  }
  try {
    const result = await putFile(token, path, { contentBase64, message });
    return { existed: false, sha: result?.content?.sha };
  } catch (err) {
    if (err.code === 'conflict') {
      const again = await getContents(token, path);
      if (again) return { existed: true, sha: again.sha };
    }
    throw err;
  }
}
