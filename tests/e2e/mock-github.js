import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoGuiaRespuesta } from '../../src/lib/demo.js';

const ejemplos = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/contrato/ejemplos');

function shaOf(text) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return `sha-${h.toString(16)}`;
}

function putText(files, filePath, text) {
  const bytes = Buffer.from(text);
  files.set(filePath, { bytes, sha: shaOf(bytes.toString('base64')) });
}

export function createGitHubMock(options = {}) {
  const files = new Map();
  const state = {
    hold: Boolean(options.hold),
    errorNext: Boolean(options.errorNext),
    rateLimitOnce: Boolean(options.rateLimitOnce),
    conflictOnce: Boolean(options.conflictOnce),
    authFail: Boolean(options.authFail),
    writes: [],
  };

  putText(files, 'proyectos/.gitkeep', '');
  putText(files, 'solicitudes/.gitkeep', '');
  putText(files, 'respuestas/.gitkeep', '');
  putText(files, 'fotos/.gitkeep', '');
  if (options.seedInventario !== false) {
    putText(files, 'inventario.json', readFileSync(path.join(ejemplos, 'inventario.json'), 'utf8'));
  }
  if (options.seedPaleta) {
    const paleta = options.paleta || JSON.parse(readFileSync(path.join(ejemplos, 'paleta.json'), 'utf8'));
    putText(files, 'paleta.json', `${JSON.stringify(paleta, null, 2)}\n`);
  }
  if (options.inventario) {
    putText(files, 'inventario.json', `${JSON.stringify(options.inventario, null, 2)}\n`);
  }

  function list(prefix) {
    const items = [];
    const seen = new Set();
    for (const filePath of files.keys()) {
      if (!filePath.startsWith(prefix)) continue;
      const rest = filePath.slice(prefix.length);
      const name = rest.split('/')[0];
      if (!name || seen.has(name)) continue;
      seen.add(name);
      items.push({
        name,
        path: `${prefix}${name}`.replace(/\/$/, ''),
        type: rest.includes('/') ? 'dir' : 'file',
        sha: files.get(filePath)?.sha || 'dir',
      });
    }
    return items;
  }

  async function fulfillJson(route, status, body, extra = {}) {
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
      headers: { 'Access-Control-Allow-Origin': '*', ...extra },
    });
  }

  function release(sol) {
    let resp;
    if (state.errorNext) {
      state.errorNext = false;
      resp = {
        schema_version: 1,
        solicitud_id: sol.id,
        tipo: sol.tipo,
        creada: new Date().toISOString(),
        estado: 'error',
        mensaje: 'Las fotos están tan oscuras que no se distinguen las zonas.',
      };
    } else if (sol.tipo === 'paleta') {
      const paleta = {
        schema_version: 1,
        actualizado: new Date().toISOString(),
        inventario_actualizado: new Date().toISOString(),
        solicitud_id: sol.id,
        valoracion: 'Paleta de prueba generada por el mock.\n\nSirve para comprobar la recarga.',
        fortalezas: ['Hay pinturas suficientes para una prueba.'],
        carencias: [{ falta: 'Un color de luces', por_que: 'La prueba necesita una carencia.' }],
        rampas: [{
          id: 'rampa-mock',
          nombre: 'Rampa mock',
          pasos: (sol.inventario || []).slice(0, 2).map((p) => p.id).filter(Boolean),
          nota: 'Rampa generada en la prueba.',
        }].filter((r) => r.pasos.length >= 2),
        ideas: [{
          id: 'idea-mock',
          nombre: 'Idea mock',
          descripcion: 'Idea de prueba.',
          colores: [{
            rol: 'dominante',
            pintura_id: (sol.inventario || [])[0]?.id || 'rojo-base-01',
            explicacion: 'Color de prueba.',
          }],
        }],
      };
      if (paleta.rampas[0] && (sol.inventario || [])[0]) paleta.rampas[0].sombra = sol.inventario[0].id;
      putText(files, 'paleta.json', `${JSON.stringify(paleta, null, 2)}\n`);
      resp = {
        schema_version: 1,
        solicitud_id: sol.id,
        tipo: 'paleta',
        creada: new Date().toISOString(),
        estado: 'ok',
        mensaje: 'Paleta actualizada.',
      };
    } else if (sol.tipo === 'pinturas') {
      const dup = (sol.inventario || []).find((p) => p.id === 'rojo-base-01');
      resp = {
        schema_version: 1,
        solicitud_id: sol.id,
        tipo: 'pinturas',
        creada: new Date().toISOString(),
        estado: 'ok',
        pinturas: [
          {
            nombre: 'Rojo forja',
            marca: 'Taller Norte',
            color: '#8b1e1e',
            tipo: 'acrilica',
            gama: 'base',
            confianza: 'alta',
            foto: sol.fotos[0],
            punto: [0.31, 0.54],
            ...(dup ? { duplicada_de: 'rojo-base-01' } : {}),
          },
          {
            nombre: 'Verde musgo',
            marca: 'Taller Norte',
            color: '#4f6b32',
            tipo: 'acrilica',
            confianza: 'media',
            duda: 'La etiqueta está girada; el tono podría ser más oliva.',
            foto: sol.fotos[0],
            punto: [0.62, 0.48],
          },
          {
            nombre: 'Azul lavado',
            color: '#2f5490',
            tipo: 'lavado',
            confianza: 'baja',
            duda: 'El tapón tapa el nombre.',
          },
        ],
      };
    } else if (sol.revision_de) {
      resp = JSON.parse(readFileSync(path.join(ejemplos, 'respuesta-guia-revision.json'), 'utf8'));
      resp.solicitud_id = sol.id;
      resp.creada = new Date().toISOString();
      const inv = new Set((sol.inventario || []).map((p) => p.id));
      if (!inv.has('piel-media-01')) {
        const fallback = sol.inventario?.[0]?.id;
        if (fallback) resp.pasos[0].pinturas[0].partes[0].pintura_id = fallback;
      }
    } else {
      resp = demoGuiaRespuesta(sol.id);
      const inv = new Set((sol.inventario || []).map((p) => p.id));
      const fallback = sol.inventario?.[0]?.id;
      for (const paso of resp.pasos) {
        for (const uso of paso.pinturas) {
          for (const parte of uso.partes) {
            if (!inv.has(parte.pintura_id) && fallback) parte.pintura_id = fallback;
          }
        }
      }
      if (!sol.fotos?.trasera) {
        for (const zona of resp.zonas) zona.formas = zona.formas.filter((f) => f.vista === 'frontal');
        resp.mapa_luz.luces = resp.mapa_luz.luces.filter((f) => f.vista === 'frontal');
        resp.mapa_luz.sombras = resp.mapa_luz.sombras.filter((f) => f.vista === 'frontal');
      }
    }
    const raw = Buffer.from(`${JSON.stringify(resp, null, 2)}\n`);
    files.set(`respuestas/${sol.id}.json`, { bytes: raw, sha: shaOf(raw.toString('base64')) });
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
    if (state.rateLimitOnce) {
      state.rateLimitOnce = false;
      await fulfillJson(route, 403, { message: 'API rate limit exceeded' });
      return;
    }
    if (state.authFail && method !== 'GET') {
      await fulfillJson(route, 401, { message: 'Bad credentials' });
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
    const filePath = decodeURIComponent(url.pathname.slice(prefix.length).replace(/^\//, ''));

    if (method === 'GET') {
      if (!filePath) {
        await fulfillJson(route, 200, list(''));
        return;
      }
      if (['proyectos', 'solicitudes', 'respuestas', 'fotos'].includes(filePath)) {
        await fulfillJson(route, 200, list(`${filePath}/`));
        return;
      }
      const file = files.get(filePath);
      if (!file) {
        await fulfillJson(route, 404, { message: 'Not Found' });
        return;
      }
      const accept = headers.accept || '';
      if (accept.includes('raw') || filePath.startsWith('fotos/')) {
        if (accept.includes('raw')) {
          await route.fulfill({
            status: 200,
            body: file.bytes,
            contentType: filePath.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream',
          });
          return;
        }
      }
      await fulfillJson(route, 200, {
        sha: file.sha,
        encoding: 'base64',
        content: Buffer.from(file.bytes).toString('base64'),
        path: filePath,
      });
      return;
    }

    if (method === 'PUT') {
      const body = req.postDataJSON();
      const bytes = Buffer.from(body.content, 'base64');
      const current = files.get(filePath);
      if (state.conflictOnce && current) {
        state.conflictOnce = false;
        await fulfillJson(route, 409, { message: 'sha mismatch' });
        return;
      }
      if (current && body.sha && body.sha !== current.sha) {
        await fulfillJson(route, 409, { message: 'sha mismatch' });
        return;
      }
      if (current && !body.sha && (filePath.startsWith('fotos/') || filePath.startsWith('solicitudes/'))) {
        await fulfillJson(route, 422, { message: 'already exists' });
        return;
      }
      if (current && !body.sha) {
        await fulfillJson(route, 422, { message: 'sha required' });
        return;
      }
      const sha = shaOf(bytes.toString('base64'));
      files.set(filePath, { bytes, sha });
      state.writes.push(filePath);

      if (filePath.startsWith('solicitudes/') && filePath.endsWith('.json') && !state.hold) {
        const sol = JSON.parse(bytes.toString('utf8'));
        setTimeout(() => release(sol), 350);
      }

      await fulfillJson(route, 200, { content: { sha, path: filePath } });
      return;
    }

    await fulfillJson(route, 405, { message: 'method' });
  }

  return {
    files,
    state,
    handle,
    releaseAll() {
      for (const [filePath, file] of files) {
        if (!filePath.startsWith('solicitudes/') || !filePath.endsWith('.json')) continue;
        const sol = JSON.parse(file.bytes.toString('utf8'));
        if (!files.has(`respuestas/${sol.id}.json`)) release(sol);
      }
    },
  };
}
