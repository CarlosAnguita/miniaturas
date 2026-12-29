import { demoClasificacion, demoGuiaRespuesta } from '../../src/lib/demo.js';

function shaOf(text) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return `sha-${h.toString(16)}`;
}

export function createGitHubMock() {
  const files = new Map();

  function list(prefix) {
    const items = [];
    const seen = new Set();
    for (const path of files.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const name = rest.split('/')[0];
      if (!name || seen.has(name)) continue;
      seen.add(name);
      items.push({
        name,
        path: `${prefix}${name}`.replace(/\/$/, ''),
        type: rest.includes('/') ? 'dir' : 'file',
        sha: files.get(path)?.sha || 'dir',
      });
    }
    return items;
  }

  async function fulfillJson(route, status, body) {
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  }

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
      return;
    }
    const headers = req.headers();
    if (headers['cache-control'] || headers.pragma) {
      await fulfillJson(route, 400, { message: 'No envíes Cache-Control ni Pragma' });
      return;
    }

    if (url.pathname === '/repos/CarlosAnguita/miniaturas-data') {
      await fulfillJson(route, 200, { full_name: 'CarlosAnguita/miniaturas-data', private: true });
      return;
    }

    const prefix = '/repos/CarlosAnguita/miniaturas-data/contents';
    if (!url.pathname.startsWith(prefix)) {
      await fulfillJson(route, 404, { message: 'Not Found' });
      return;
    }
    const path = decodeURIComponent(url.pathname.slice(prefix.length).replace(/^\//, ''));

    if (method === 'GET') {
      if (!path) {
        await fulfillJson(route, 200, list(''));
        return;
      }
      if (path === 'proyectos' || path === 'solicitudes' || path === 'respuestas' || path === 'fotos') {
        await fulfillJson(route, 200, list(`${path}/`));
        return;
      }
      const file = files.get(path);
      if (!file) {
        await fulfillJson(route, 404, { message: 'Not Found' });
        return;
      }
      const accept = headers.accept || '';
      if (accept.includes('raw')) {
        await route.fulfill({ status: 200, body: file.bytes, contentType: 'application/octet-stream' });
        return;
      }
      await fulfillJson(route, 200, {
        sha: file.sha,
        encoding: 'base64',
        content: Buffer.from(file.bytes).toString('base64'),
        path,
      });
      return;
    }

    if (method === 'PUT') {
      const body = req.postDataJSON();
      const bytes = Buffer.from(body.content, 'base64');
      const current = files.get(path);
      if (current && body.sha && body.sha !== current.sha) {
        await fulfillJson(route, 409, { message: 'sha mismatch' });
        return;
      }
      if (current && !body.sha && (path.startsWith('fotos/') || path.startsWith('solicitudes/'))) {
        await fulfillJson(route, 422, { message: 'already exists' });
        return;
      }
      if (current && !body.sha) {
        await fulfillJson(route, 422, { message: 'sha required' });
        return;
      }
      const sha = shaOf(bytes.toString('base64'));
      files.set(path, { bytes, sha });

      if (path.startsWith('solicitudes/') && path.endsWith('.json')) {
        const sol = JSON.parse(bytes.toString('utf8'));
        setTimeout(() => {
          let resp;
          if (sol.tipo === 'pinturas') {
            resp = {
              schema_version: 1,
              solicitud_id: sol.id,
              tipo: 'pinturas',
              creada: new Date().toISOString(),
              estado: 'ok',
              pinturas: demoClasificacion(),
            };
          } else {
            resp = demoGuiaRespuesta(sol.id);
          }
          const raw = Buffer.from(`${JSON.stringify(resp, null, 2)}\n`);
          files.set(`respuestas/${sol.id}.json`, { bytes: raw, sha: shaOf(raw.toString('base64')) });
        }, 400);
      }

      await fulfillJson(route, 200, { content: { sha, path } });
      return;
    }

    await fulfillJson(route, 405, { message: 'method' });
  }

  return { files, handle };
}
