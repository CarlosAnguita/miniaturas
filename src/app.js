import { h, clear } from './lib/dom.js';
import {
  ETIQUETAS_FASE,
  ETIQUETAS_GAMA,
  ETIQUETAS_MATERIAL,
  ETIQUETAS_ROL,
  ETIQUETAS_TIPO,
  GAMAS,
  TIPOS_PINTURA,
  zonasConAjustes,
  possibleDuplicate,
  SCHEMA_VERSION,
  nowIso,
} from './lib/contract.js';
import {
  agruparPinturasPaleta,
  inventarioCambioDesdePaleta,
} from './lib/paleta.js';
import { TOKEN_HELP_URL } from './lib/github.js';
import { makeId, fotoPath } from './lib/ids.js';
import { ATAJOS } from './lib/light.js';
import { processPhoto } from './lib/photos.js';
import {
  connectWithToken,
  disconnect,
  ensureFoto,
  enterDemo,
  fotoUrl,
  hasPending,
  isWaitTooLong,
  waitTooLongMs,
  pendingSolicitudes,
  pendingPinturasClasificaciones,
  pendingPaletaSolicitudes,
  pullPaleta,
  resolvePinturasSolicitud,
  saveInventarioLocal,
  saveProyectoLocal,
  scheduleSync,
  flushSync,
  retryPendingFotos,
  discardPendingEnvio,
  submitEnvio,
  startPolling,
  state,
  subscribe,
  uploadSolicitud,
} from './lib/store.js';
import { closeCamera, openCamera } from './ui/camera.js';
import { photoStage, viewToggle } from './ui/photo.js';

const ui = {
  route: parseRoute(),
  error: '',
  busy: '',
  vista: 'frontal',
  zoom: false,
  guideIndex: 0,
  showIndex: false,
  wake: null,
  wakeMsg: '',
  draft: null,
  review: null,
  connectToken: '',
  editingPaint: null,
  paletaSeccion: 'pinturas',
  paletaNotas: '',
  paletaGruposCerrados: {},
  zoneEdit: null,
  revisionText: '',
  waitTimer: null,
  copyTimer: null,
  copiedSolId: '',
  copiedUntil: 0,
  mapaCapa: 'zonas',
};

function parseRoute() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const parts = hash.split('/').filter(Boolean);
  return { name: parts[0] || 'inicio', id: parts[1] || '', extra: parts[2] || '' };
}

function go(path) {
  location.hash = path;
}

function proyectoEstado(p) {
  if (p.archivado) return 'Archivado';
  const sol = p.solicitud_actual ? state.solicitudes[p.solicitud_actual] : null;
  const resp = p.solicitud_actual ? state.respuestas[p.solicitud_actual] : null;
  if (sol && !resp) return 'Pincelín trabajando';
  if (resp?.estado === 'error') return 'Error de Pincelín';
  if (resp?.estado === 'ok' && resp.tipo === 'guia') {
    const total = resp.pasos?.length || 0;
    const hechos = (p.pasos_hechos || []).filter((id) => resp.pasos.some((s) => s.id === id)).length;
    if (total && hechos >= total) return 'Terminado';
    if (hechos > 0) return `En curso · ${hechos}/${total}`;
    return 'Guía lista';
  }
  return 'Borrador';
}

function currentGuia(proyecto) {
  const resp = proyecto?.solicitud_actual ? state.respuestas[proyecto.solicitud_actual] : null;
  if (resp?.estado === 'ok' && resp.tipo === 'guia') return resp;
  return null;
}

function paintById(id, inventario = state.inventario.pinturas) {
  return inventario.find((p) => p.id === id) || null;
}

async function loadProjectPhotos(proyecto) {
  if (!proyecto) return;
  await ensureFoto(proyecto.fotos.frontal);
  if (proyecto.fotos.trasera) await ensureFoto(proyecto.fotos.trasera);
}

function header(title, subtitle) {
  return h(
    'div',
    { class: 'topbar' },
    h('div', { class: 'brand' }, h('strong', { text: title }), subtitle ? h('span', { text: subtitle }) : null),
    h('div', { class: 'status-dot', text: syncLabel() }),
  );
}

function syncLabel() {
  if (state.demo) return 'Demo';
  if (!navigator.onLine) return 'Sin conexión';
  if (state.syncStatus === 'syncing' || state.syncStatus === 'pending') return 'Guardando…';
  if (state.syncStatus === 'error') return 'Error al sincronizar';
  return 'Sincronizado';
}

function banners({ hidePending = false } = {}) {
  const nodes = [];
  if (state.demo) {
    nodes.push(
      h('div', {
        class: 'banner demo',
        dataset: { testid: 'demo-banner' },
        text: 'Demo: datos de ejemplo, sin token.',
      }),
    );
  }
  if (ui.error) nodes.push(h('div', { class: 'banner error', text: ui.error }));
  if (state.syncError) nodes.push(h('div', { class: 'banner error', text: state.syncError }));
  if (ui.busy) nodes.push(h('div', { class: 'banner', text: ui.busy }));
  if (!hidePending && state.pendingFotos > 0) {
    const n = state.pendingFotos;
    const blocked = state.pendingEnvios.find((item) => item.blocked && item.lastError);
    nodes.push(
      h(
        'div',
        { class: 'banner pending-fotos', dataset: { testid: 'fotos-pendientes' } },
        h('span', {
          dataset: { testid: 'envio-motivo' },
          text: blocked
            ? blocked.lastError
            : 'Pendiente de enviar: se enviará solo cuando vuelva la conexión',
        }),
        h('span', {
          class: 'muted',
          text: n === 1 ? '1 envío en cola.' : `${n} envíos en cola.`,
        }),
        h('button', {
          class: 'btn',
          type: 'button',
          dataset: { testid: 'reintentar-fotos' },
          text: 'Reintentar',
          onClick: async () => {
            ui.busy = 'Reintentando el envío…';
            try {
              await retryPendingFotos();
            } catch (err) {
              ui.error = err.message;
            }
            ui.busy = '';
            render();
          },
        }),
        h('button', {
          class: 'btn danger',
          type: 'button',
          dataset: { testid: 'descartar-envio' },
          text: 'Descartar',
          onClick: async () => {
            const first = state.pendingEnvios[0];
            if (!first) return;
            const ok = window.confirm('¿Descartar este envío pendiente? No se subirá a Pincelín.');
            if (!ok) return;
            await discardPendingEnvio(first.id);
            render();
          },
        }),
      ),
    );
  }
  if (hasPending()) {
    nodes.push(
      h('div', {
        class: 'banner',
        text: 'Pincelín está trabajando. Puede tardar unos minutos. Puedes cerrar la app y retomar después.',
      }),
    );
  }
  return nodes;
}

function navBar() {
  if (!state.token && !state.demo) return null;
  const name = ui.route.name;
  const item = (label, path, active) => h('button', {
    class: `nav-btn${active ? ' active' : ''}`,
    type: 'button',
    text: label,
    'aria-current': active ? 'page' : null,
    onClick: () => go(path),
  });
  return h(
    'nav',
    { class: 'nav' },
    item('Inicio', '/', name === 'inicio' || name === ''),
    item('Inventario', '/inventario', name === 'inventario' || name === 'revision'),
    item('Paleta', '/paleta', name === 'paleta'),
    item('Nuevo proyecto', '/nuevo', name === 'nuevo'),
  );
}

function renderConnect(root) {
  root.append(
    header('Miniaturas', 'Pinta con las pinturas que ya tienes'),
    h(
      'section',
      { class: 'card stack' },
      h('h1', { text: 'Conectar este dispositivo' }),
      h('p', {
        text: 'La app guarda tus fotos y proyectos en tu repositorio privado de GitHub. Pincelín, un asistente externo, clasifica las pinturas y escribe las guías. Suele tardar unos minutos.',
      }),
      h('h2', { text: 'Cómo crear el token' }),
      h('p', {
        text: 'Crea un token fine-grained con permiso Contents de lectura y escritura solo sobre CarlosAnguita/miniaturas-data. El token se queda únicamente en este dispositivo.',
      }),
      h(
        'ol',
        { class: 'stack' },
        h('li', { text: 'Abre la página de tokens de GitHub.' }),
        h('li', { text: 'Ponle un nombre, por ejemplo Miniaturas, y una caducidad.' }),
        h('li', { text: 'En Repository access elige Only select repositories y marca miniaturas-data.' }),
        h('li', { text: 'En Permissions → Contents elige Read and write. No hace falta ningún otro permiso.' }),
        h('li', { text: 'Genera el token y pégalo aquí.' }),
      ),
      h('a', {
        class: 'btn forest',
        href: TOKEN_HELP_URL,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: 'Crear token en GitHub',
      }),
      h(
        'label',
        { class: 'field' },
        'Token de GitHub',
        h('input', {
          type: 'password',
          autocomplete: 'off',
          dataset: { testid: 'token-input' },
          value: ui.connectToken,
          onInput: (e) => {
            ui.connectToken = e.target.value;
          },
        }),
      ),
      h('button', {
        class: 'btn primary block',
        type: 'button',
        dataset: { testid: 'connect-btn' },
        text: 'Validar y conectar',
        onClick: async () => {
          ui.error = '';
          ui.busy = 'Comprobando el token…';
          render();
          try {
            await connectWithToken(ui.connectToken);
            ui.connectToken = '';
            ui.busy = '';
            go('/');
          } catch (err) {
            ui.busy = '';
            ui.error = err.message;
            render();
          }
        },
      }),
      h('button', {
        class: 'btn block',
        type: 'button',
        dataset: { testid: 'demo-btn' },
        text: 'Probar con datos de ejemplo',
        onClick: async () => {
          ui.busy = 'Cargando el ejemplo…';
          render();
          await enterDemo();
          ui.busy = '';
          go('/');
        },
      }),
    ),
  );
}

async function renderHome(root) {
  const proyectos = Object.values(state.proyectos).sort((a, b) => String(b.actualizado).localeCompare(String(a.actualizado)));
  const activos = proyectos.filter((p) => !p.archivado);
  const archivados = proyectos.filter((p) => p.archivado);
  await Promise.all(activos.map(loadProjectPhotos));

  const list = h('div', { class: 'project-list', dataset: { testid: 'project-list' } });
  if (!activos.length) {
    list.append(h('p', { class: 'muted', text: 'Aún no hay proyectos. Crea uno o abre el inventario.' }));
  }
  for (const p of activos) {
    const url = fotoUrl(p.fotos.frontal);
    list.append(
      h(
        'button',
        {
          class: 'project-item',
          type: 'button',
          dataset: { testid: `proyecto-${p.id}` },
          onClick: () => openProject(p),
        },
        url ? h('img', { class: 'thumb', src: url, alt: '' }) : h('div', { class: 'thumb' }),
        h('div', { class: 'stack' }, h('strong', { text: p.nombre }), h('span', { class: 'muted', text: proyectoEstado(p) })),
      ),
    );
  }

  root.append(
    header('Inicio', `${state.inventario.pinturas.length} pinturas en el inventario`),
    ...banners(),
    h(
      'section',
      { class: 'card' },
      h('h1', { text: 'Tus proyectos' }),
      list,
    ),
  );

  if (archivados.length) {
    const arch = h('section', { class: 'card' }, h('h2', { text: 'Archivados' }));
    for (const p of archivados) {
      arch.append(
        h(
          'div',
          { class: 'row' },
          h('span', { text: p.nombre }),
          h('button', {
            class: 'btn',
            type: 'button',
            text: 'Sacar del archivo',
            onClick: () => {
              const next = { ...p };
              delete next.archivado;
              saveProyectoLocal(next);
            },
          }),
        ),
      );
    }
    root.append(arch);
  }

  root.append(
    h(
      'section',
      { class: 'card' },
      h('button', {
        class: 'btn ghost',
        type: 'button',
        text: state.demo ? 'Salir del modo demo' : 'Desconectar este dispositivo',
        onClick: async () => {
          await disconnect();
          go('/');
        },
      }),
    ),
  );
}

function openProject(p) {
  const resp = p.solicitud_actual ? state.respuestas[p.solicitud_actual] : null;
  const sol = p.solicitud_actual ? state.solicitudes[p.solicitud_actual] : null;
  if (sol && !resp) go(`/espera/${sol.id}`);
  else if (resp?.estado === 'error') go(`/espera/${sol.id}`);
  else if (resp?.tipo === 'guia' && resp.estado === 'ok') go(`/resultado/${p.id}`);
  else go(`/resultado/${p.id}`);
}

function fechaCorta(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('es-ES');
}

function seccionPinturasPendientes() {
  const items = pendingPinturasClasificaciones();
  if (!items.length) return null;
  const section = h(
    'section',
    { class: 'card stack', dataset: { testid: 'pinturas-pendientes' } },
    h('h2', { text: 'Clasificaciones de pinturas' }),
  );
  for (const item of items) {
    const card = h('div', {
      class: 'stack pintura-pendiente',
      dataset: { testid: `pintura-${item.estado}`, solId: item.id },
    });
    if (item.estado === 'espera') {
      const cuando = fechaCorta(item.creada);
      const fotos = item.fotos === 1 ? '1 foto' : `${item.fotos} fotos`;
      card.append(
        h('strong', { text: 'Esperando respuesta' }),
        h('p', { class: 'muted', text: [cuando, fotos].filter(Boolean).join(' · ') }),
        h('button', {
          class: 'btn',
          type: 'button',
          dataset: { testid: 'abrir-espera-pinturas' },
          text: 'Ver espera',
          onClick: () => go(`/espera/${item.id}`),
        }),
      );
    } else if (item.estado === 'revisar') {
      const n = item.pinturas;
      card.append(
        h('strong', { text: 'Lista para revisar' }),
        h('p', {
          class: 'muted',
          text: n === 1 ? 'Pincelín detectó 1 pintura.' : `Pincelín detectó ${n} pinturas.`,
        }),
        h('button', {
          class: 'btn primary',
          type: 'button',
          dataset: { testid: 'revisar-pinturas' },
          text: 'Revisar y guardar',
          onClick: () => go(`/revision/${item.id}`),
        }),
      );
    } else {
      card.append(
        h('strong', { text: 'Con error' }),
        h('p', { class: 'muted', text: item.mensaje || 'Pincelín no ha podido clasificar estas fotos.' }),
        h('div', { class: 'btn-row' },
          h('button', {
            class: 'btn',
            type: 'button',
            dataset: { testid: 'abrir-error-pinturas' },
            text: 'Ver error',
            onClick: () => go(`/espera/${item.id}`),
          }),
          h('button', {
            class: 'btn danger',
            type: 'button',
            dataset: { testid: 'descartar-clasificacion' },
            text: 'Descartar',
            onClick: () => {
              const ok = window.confirm('¿Ocultar esta clasificación con error?');
              if (!ok) return;
              resolvePinturasSolicitud(item.id);
            },
          }),
        ),
      );
    }
    section.append(card);
  }
  return section;
}

async function renderInventario(root) {
  const list = h('div', { class: 'paint-list', dataset: { testid: 'paint-list' } });
  for (const p of state.inventario.pinturas) {
    list.append(
      h(
        'div',
        { class: 'paint-item' },
        h('div', { class: 'swatch', style: { background: p.color } }),
        h('div', { class: 'stack' },
          h('strong', { text: p.nombre }),
          h('span', { class: 'muted', text: `${p.marca || 'Sin marca'} · ${ETIQUETAS_TIPO[p.tipo] || p.tipo}` }),
        ),
        h('button', { class: 'btn', type: 'button', text: 'Editar', onClick: () => { ui.editingPaint = { ...p }; render(); } }),
        h('button', {
          class: 'btn danger',
          type: 'button',
          text: 'Borrar',
          onClick: () => {
            saveInventarioLocal(
              state.inventario.pinturas.filter((x) => x.id !== p.id),
              [p.id],
            );
          },
        }),
      ),
    );
  }

  const pendientes = seccionPinturasPendientes();
  root.append(
    header('Inventario', 'Las pinturas que ya tienes'),
    ...banners(),
    ...(pendientes ? [pendientes] : []),
    h(
      'section',
      { class: 'card stack' },
      h('h1', { text: 'Tus pinturas' }),
      h('p', { text: 'Lo más cómodo es fotografiar los botes. También puedes añadir una pintura a mano.' }),
      h('button', {
        class: 'btn primary block',
        type: 'button',
        dataset: { testid: 'foto-botes' },
        text: 'Añadir con fotos de los botes',
        onClick: () => go('/inventario/fotos'),
      }),
      h('button', {
        class: 'btn block',
        type: 'button',
        dataset: { testid: 'add-paint-manual' },
        text: 'Añadir una pintura a mano',
        onClick: () => {
          ui.editingPaint = { id: '', nombre: '', marca: '', color: '#2f5d50', tipo: 'acrilica', gama: '', notas: '' };
          render();
        },
      }),
    ),
    h('section', { class: 'card' }, list),
  );

  if (ui.editingPaint) root.append(paintEditor());
}

function paintEditor() {
  const p = ui.editingPaint;
  return h(
    'section',
    { class: 'card stack', dataset: { testid: 'paint-editor' } },
    h('h2', { text: p.id ? 'Editar pintura' : 'Nueva pintura' }),
    field('Nombre', p.nombre, (v) => { p.nombre = v; }),
    field('Marca', p.marca || '', (v) => { p.marca = v; }),
    h('label', { class: 'field' }, 'Color', h('input', {
      type: 'color',
      value: p.color || '#2f5d50',
      onInput: (e) => { p.color = e.target.value; },
    })),
    h('label', { class: 'field' }, 'Tipo', tipoSelect(p.tipo, (v) => { p.tipo = v; })),
    h('label', { class: 'field' }, 'Gama', gamaSelect(p.gama || '', (v) => { p.gama = v; })),
    field('Notas', p.notas || '', (v) => { p.notas = v; }),
    h('div', { class: 'btn-row' },
      h('button', {
        class: 'btn primary',
        type: 'button',
        text: 'Guardar',
        onClick: () => {
          const pinturas = [...state.inventario.pinturas];
          const id = p.id || makeId('pintura');
          const prev = pinturas.find((x) => x.id === id) || {};
          const item = {
            ...prev,
            id,
            nombre: (p.nombre || '').trim() || 'Pintura sin nombre',
            color: p.color,
            tipo: p.tipo || 'acrilica',
          };
          if (p.marca?.trim()) item.marca = p.marca.trim();
          else delete item.marca;
          if (p.gama) item.gama = p.gama;
          else delete item.gama;
          if (p.notas?.trim()) item.notas = p.notas.trim();
          else delete item.notas;
          const idx = pinturas.findIndex((x) => x.id === item.id);
          if (idx >= 0) pinturas[idx] = item;
          else pinturas.push(item);
          saveInventarioLocal(pinturas);
          ui.editingPaint = null;
          render();
        },
      }),
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onClick: () => { ui.editingPaint = null; render(); } }),
    ),
  );
}

function field(label, value, onChange) {
  return h('label', { class: 'field' }, label, h('input', {
    type: 'text',
    value: value || '',
    onInput: (e) => onChange(e.target.value),
  }));
}

function tipoSelect(value, onChange) {
  const sel = h('select', { onChange: (e) => onChange(e.target.value) });
  for (const t of TIPOS_PINTURA) sel.append(h('option', { value: t, text: ETIQUETAS_TIPO[t] }));
  sel.value = value || 'acrilica';
  return sel;
}

function gamaSelect(value, onChange, testid = 'gama-select') {
  const sel = h('select', {
    dataset: { testid },
    onChange: (e) => onChange(e.target.value),
  });
  sel.append(h('option', { value: '', text: 'Sin clasificar' }));
  for (const g of GAMAS) sel.append(h('option', { value: g, text: ETIQUETAS_GAMA[g] }));
  sel.value = value || '';
  return sel;
}

function blobAsFile(blob, name) {
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

function photoTips(kind = 'figura') {
  const items = [
    h('li', { text: 'Luz difusa neutra: ventana sin sol directo o lámpara blanca.' }),
    h('li', { text: 'Fondo liso claro o gris.' }),
    h('li', { text: 'Sin flash.' }),
  ];
  if (kind !== 'pinturas') {
    items.push(h('li', { text: 'Cámara a la altura de la figura y paralela.' }));
  }
  return h(
    'details',
    { class: 'photo-tips', dataset: { testid: 'foto-consejos' } },
    h('summary', { text: 'Consejos para la foto' }),
    h('ul', {}, ...items),
  );
}

function photoPicker({
  label,
  galleryTestId,
  cameraTestId,
  fallbackTestId,
  multiple = false,
  kind,
  referenceUrl = '',
  disabled = false,
  onFiles,
}) {
  const gallery = h('input', {
    type: 'file',
    accept: 'image/*',
    multiple: multiple ? true : null,
    class: 'visually-hidden',
    dataset: { testid: galleryTestId },
    onChange: async (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      if (files.length) await onFiles(files);
    },
  });
  const fallback = h('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'environment',
    class: 'visually-hidden',
    dataset: { testid: fallbackTestId },
    onChange: async (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      if (files.length) await onFiles(files);
    },
  });
  return h(
    'div',
    { class: 'photo-picker stack' },
    label ? h('p', { class: 'picker-label', text: label }) : null,
    h(
      'div',
      { class: 'btn-row' },
      h('button', {
        class: 'btn',
        type: 'button',
        dataset: { testid: `${galleryTestId}-galeria` },
        disabled,
        text: 'Galería',
        onClick: () => gallery.click(),
      }),
      h('button', {
        class: 'btn primary',
        type: 'button',
        dataset: { testid: cameraTestId },
        disabled,
        text: 'Hacer foto',
        onClick: async () => {
          await openCamera({
            kind,
            referenceUrl,
            fallbackInput: fallback,
            onUse: async (blob) => {
              await onFiles([blobAsFile(blob, `camara-${kind}.jpg`)]);
            },
          });
        },
      }),
    ),
    gallery,
    fallback,
  );
}

function renderFotosBotes(root) {
  if (!ui.draft || ui.draft.kind !== 'botes') {
    ui.draft = { kind: 'botes', files: [], notas: '', prepared: null };
  }
  const d = ui.draft;
  root.append(
    header('Fotos de los botes', 'Etiquetas legibles y luz neutra'),
    ...banners(),
    h(
      'section',
      { class: 'card stack' },
      h('h1', { text: 'Antes de fotografiar' }),
      h('p', { text: 'Coloca los botes de forma que se lean las etiquetas. Usa luz neutra, sin reflejos fuertes ni sombras de color.' }),
      h('p', { class: 'help', text: 'Puedes subir o hacer de 1 a 6 fotos.' }),
      photoTips('pinturas'),
      photoPicker({
        galleryTestId: 'botes-input',
        cameraTestId: 'botes-camara',
        fallbackTestId: 'botes-captura',
        multiple: true,
        kind: 'pinturas',
        disabled: d.files.length >= 6,
        onFiles: async (files) => {
          d.files = [...d.files, ...files].slice(0, 6);
          d.prepared = null;
          render();
        },
      }),
      botesThumbs(d),
      h('p', { text: d.files.length ? `${d.files.length} foto(s) listas.` : 'Ninguna foto todavía.' }),
      h('label', { class: 'field' }, 'Notas para Pincelín (opcional)', h('textarea', {
        value: d.notas,
        onInput: (e) => { d.notas = e.target.value; },
      })),
      h('button', {
        class: 'btn primary block',
        type: 'button',
        dataset: { testid: 'enviar-pinturas' },
        disabled: d.files.length < 1,
        text: 'Enviar a Pincelín',
        onClick: () => enviarPinturas(),
      }),
      h('button', { class: 'btn block', type: 'button', text: 'Volver', onClick: () => go('/inventario') }),
    ),
  );
}

function botesThumbs(d) {
  if (!d.files.length) return null;
  if (!d.previewUrls) d.previewUrls = [];
  while (d.previewUrls.length > d.files.length) {
    URL.revokeObjectURL(d.previewUrls.pop());
  }
  const row = h('div', { class: 'botes-thumbs', dataset: { testid: 'botes-miniaturas' } });
  d.files.forEach((file, index) => {
    if (!d.previewUrls[index]) d.previewUrls[index] = URL.createObjectURL(file);
    row.append(
      h(
        'div',
        { class: 'bote-thumb' },
        h('img', { src: d.previewUrls[index], alt: `Foto ${index + 1} de los botes` }),
        h('button', {
          class: 'btn',
          type: 'button',
          dataset: { testid: `quitar-bote-${index}` },
          text: 'Quitar',
          onClick: () => {
            URL.revokeObjectURL(d.previewUrls[index]);
            d.files.splice(index, 1);
            d.previewUrls.splice(index, 1);
            d.prepared = null;
            render();
          },
        }),
      ),
    );
  });
  return row;
}

async function enviarPinturas() {
  ui.error = '';
  ui.busy = 'Preparando el envío…';
  render();
  try {
    if (!ui.draft.prepared) {
      const prepared = [];
      for (const file of ui.draft.files.slice(0, 6)) {
        const blob = await processPhoto(file);
        prepared.push({ path: fotoPath(makeId('foto')), blob });
      }
      ui.draft.prepared = prepared;
    }
    if (!ui.draft.solId) ui.draft.solId = makeId('sol');
    const fotos = ui.draft.prepared.map((item) => item.path);
    const sol = {
      schema_version: SCHEMA_VERSION,
      id: ui.draft.solId,
      tipo: 'pinturas',
      creada: ui.draft.creada || nowIso(),
      inventario: state.inventario.pinturas,
      fotos,
    };
    ui.draft.creada = sol.creada;
    if (ui.draft.notas.trim()) sol.notas = ui.draft.notas.trim();
    const result = await submitEnvio({
      id: sol.id,
      fotos: ui.draft.prepared,
      proyecto: null,
      solicitud: sol,
    });
    ui.busy = '';
    ui.draft = null;
    go(`/espera/${sol.id}`);
  } catch (err) {
    ui.busy = '';
    ui.error = err.message;
    render();
  }
}

function pendingNotice(pending) {
  return pending.blocked && pending.lastError
    ? pending.lastError
    : 'Pendiente de enviar: se enviará solo cuando vuelva la conexión';
}

function pendingActions() {
  return [
    h('button', {
      class: 'btn',
      type: 'button',
      dataset: { testid: 'reintentar-fotos' },
      text: 'Reintentar',
      onClick: async () => {
        ui.busy = 'Reintentando el envío…';
        try {
          await retryPendingFotos();
        } catch (err) {
          ui.error = err.message;
        }
        ui.busy = '';
        render();
      },
    }),
    h('button', {
      class: 'btn danger',
      type: 'button',
      dataset: { testid: 'descartar-envio' },
      text: 'Descartar',
      onClick: async () => {
        const first = state.pendingEnvios[0];
        if (!first) return;
        const ok = window.confirm('¿Descartar este envío pendiente? No se subirá a Pincelín.');
        if (!ok) return;
        await discardPendingEnvio(first.id);
        render();
      },
    }),
  ];
}

async function renderEspera(root, id) {
  const sol = state.solicitudes[id];
  const resp = state.respuestas[id];
  const pending = !sol ? state.pendingEnvios.find((item) => item.id === id) : null;
  startPolling();
  root.append(
    header('Pincelín', pending ? 'Aún no se ha enviado' : 'Puede tardar unos minutos'),
    ...banners({ hidePending: Boolean(pending) }),
  );
  if (!sol) {
    root.append(
      h(
        'section',
        { class: 'card stack', dataset: { testid: pending ? 'espera-pendiente' : undefined } },
        h('p', {
          dataset: pending ? { testid: 'envio-motivo' } : undefined,
          text: pending ? pendingNotice(pending) : 'No se encuentra esa solicitud.',
        }),
        ...(pending ? pendingActions() : []),
      ),
    );
    return;
  }
  if (!resp) {
    const card = h(
      'section',
      { class: 'card stack', dataset: { testid: 'espera' } },
      h('h1', { text: 'Pincelín está trabajando' }),
      h('p', { text: 'Puede tardar unos minutos. Puedes cerrar la app: al volver, seguirá esperando y consultará solo mientras la tengas abierta.' }),
      h('p', { class: 'muted', text: `Solicitud enviada: ${new Date(sol.creada).toLocaleString('es-ES')}` }),
    );
    if (isWaitTooLong(sol)) {
      const copiado = ui.copiedSolId === sol.id && Date.now() < ui.copiedUntil;
      card.append(
        h('p', {
          text: 'La solicitud ya está guardada en el repositorio. No hace falta repetir las fotos. El retraso puede deberse a una cola temporal de GitHub Actions.',
        }),
        h(
          'div',
          { class: 'row sol-id-row' },
          h('code', { class: 'sol-id', dataset: { testid: 'id-solicitud' }, text: sol.id }),
          h('button', {
            class: 'btn',
            type: 'button',
            dataset: { testid: 'copiar-id-solicitud' },
            text: copiado ? 'ID copiado' : 'Copiar ID',
            onClick: () => copiarIdSolicitud(sol.id),
          }),
        ),
        h('button', {
          class: 'btn primary',
          type: 'button',
          dataset: { testid: 'reenviar' },
          text: 'Reenviar como nueva solicitud',
          onClick: () => reenviar(sol),
        }),
      );
    } else {
      const falta = Math.max(200, waitTooLongMs() - (Date.now() - Date.parse(sol.creada)));
      clearTimeout(ui.waitTimer);
      ui.waitTimer = setTimeout(() => render(), falta);
    }
    root.append(card);
    return;
  }
  if (resp.estado === 'error') {
    root.append(
      h(
        'section',
        { class: 'card stack', dataset: { testid: 'error-pincelin' } },
        h('h1', { text: 'Pincelín no ha podido terminar' }),
        h('p', { text: resp.mensaje }),
        h('button', { class: 'btn primary', type: 'button', text: 'Reenviar como nueva solicitud', onClick: () => reenviar(sol) }),
        h('button', { class: 'btn', type: 'button', text: 'Volver al inicio', onClick: () => go('/') }),
      ),
    );
    return;
  }
  if (resp.tipo === 'pinturas') {
    go(`/revision/${id}`);
    return;
  }
  if (resp.tipo === 'paleta' && resp.estado === 'ok') {
    try {
      await pullPaleta();
    } catch (err) {
      ui.error = err.message;
    }
    go('/paleta');
    return;
  }
  if (sol.proyecto_id) go(`/resultado/${sol.proyecto_id}`);
}

function copyWithTextarea(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  document.body.append(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, area.value.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fallback below */
    }
  }
  return copyWithTextarea(text);
}

async function copiarIdSolicitud(id) {
  const ok = await copyText(id);
  if (!ok) return;
  ui.copiedSolId = id;
  ui.copiedUntil = Date.now() + 2500;
  clearTimeout(ui.copyTimer);
  ui.copyTimer = setTimeout(() => {
    ui.copiedSolId = '';
    ui.copiedUntil = 0;
    render();
  }, 2500);
  render();
}

async function reenviar(sol) {
  const copy = { ...sol, id: makeId('sol'), creada: nowIso() };
  if (copy.tipo === 'guia' && copy.proyecto_id && state.proyectos[copy.proyecto_id]) {
    const p = { ...state.proyectos[copy.proyecto_id], solicitud_actual: copy.id };
    saveProyectoLocal(p);
  }
  await uploadSolicitud(copy);
  go(`/espera/${copy.id}`);
}

function renderRevision(root, id) {
  const resp = state.respuestas[id];
  if (!resp || resp.tipo !== 'pinturas' || resp.estado !== 'ok') {
    go(`/espera/${id}`);
    return;
  }
  if (!ui.review || ui.review.id !== id) {
    ui.review = {
      id,
      items: (resp.pinturas || []).map((p, i) => ({
        key: `r${i}`,
        keep: !possibleDuplicate(p, state.inventario.pinturas),
        nombre: p.nombre || '',
        marca: p.marca || '',
        color: p.color,
        tipo: p.tipo,
        gama: p.gama || '',
        confianza: p.confianza,
        duda: p.duda || '',
        duplicada_de: p.duplicada_de || '',
        foto: p.foto || '',
        punto: p.punto || null,
      })),
    };
  }
  const orden = { baja: 0, media: 1, alta: 2 };
  ui.review.items.sort((a, b) => (orden[a.confianza] ?? 9) - (orden[b.confianza] ?? 9));
  const box = h('section', { class: 'card stack', dataset: { testid: 'revision-pinturas' } },
    h('h1', { text: 'Revisa la clasificación' }),
    h('p', { text: 'Las dudosas van primero. Toca una fila para corregirla, e indica si se incluye o se descarta.' }),
  );
  for (const item of ui.review.items) {
    const dup = possibleDuplicate(item, state.inventario.pinturas);
    const card = h('div', {
      class: `review-card ${item.confianza} ${dup ? 'dup' : ''}`,
      dataset: { testid: `rev-${item.key}` },
    });
    card.append(
      h('div', { class: 'review-row' },
        h('div', { class: 'swatch', dataset: { testid: `rev-muestra-${item.key}` }, style: { background: item.color } }),
        item.foto && item.punto ? h('canvas', {
          class: 'foto-recorte',
          dataset: { testid: `rev-recorte-${item.key}`, foto: item.foto, x: String(item.punto[0]), y: String(item.punto[1]) },
        }) : null,
        h('div', { class: 'stack' },
          h('strong', { text: item.nombre || 'Sin nombre' }),
          h('span', { class: 'muted', text: [ETIQUETAS_TIPO[item.tipo] || item.tipo, item.gama ? ETIQUETAS_GAMA[item.gama] : '']
            .filter(Boolean).join(' · ') }),
        ),
        h('span', {
          class: `badge ${item.confianza === 'alta' ? 'ok' : item.confianza === 'media' ? 'warn' : 'bad'}`,
          text: `Confianza ${item.confianza}`,
        }),
      ),
    );
    if (item.confianza !== 'alta') {
      card.append(h('p', { class: 'help', text: item.duda || 'Pincelín no está seguro de esta pintura. Revísala con calma.' }));
    }
    if (dup) {
      card.append(h('p', { class: 'banner error', text: `Posible duplicado de «${dup.nombre}».` }));
    }
    card.append(
      h('div', { class: 'btn-row' },
        h('button', {
          class: item.keep ? 'btn primary keep-toggle' : 'btn keep-toggle',
          type: 'button',
          dataset: { testid: `rev-keep-${item.key}` },
          text: item.keep ? 'Incluida' : 'Descartada',
          onClick: () => { item.keep = !item.keep; render(); },
        }),
        h('button', {
          class: 'btn keep-toggle',
          type: 'button',
          dataset: { testid: `rev-editar-${item.key}` },
          text: 'Editar',
          onClick: () => { item.open = !item.open; render(); },
        }),
      ),
    );
    if (item.open) {
      card.append(
        h('div', { class: 'review-edit' },
          field('Nombre', item.nombre, (v) => { item.nombre = v; }),
          field('Marca', item.marca, (v) => { item.marca = v; }),
          h('label', { class: 'field' }, 'Color', h('input', { type: 'color', value: item.color, onInput: (e) => { item.color = e.target.value; } })),
          h('label', { class: 'field' }, 'Tipo', tipoSelect(item.tipo, (v) => { item.tipo = v; })),
          h('label', { class: 'field' }, 'Gama', gamaSelect(item.gama || '', (v) => { item.gama = v; }, `rev-gama-${item.key}`)),
        ),
      );
    }
    box.append(card);
  }
  box.append(
    h('button', {
      class: 'btn primary block',
      type: 'button',
      dataset: { testid: 'guardar-revision' },
      text: 'Guardar las pinturas confirmadas',
      onClick: () => {
        const pinturas = [...state.inventario.pinturas];
        for (const item of ui.review.items) {
          if (!item.keep) continue;
          const nuevo = {
            id: makeId('pintura'),
            nombre: item.nombre.trim() || 'Pintura sin nombre',
            color: item.color,
            tipo: item.tipo,
          };
          if (item.marca.trim()) nuevo.marca = item.marca.trim();
          if (item.gama) nuevo.gama = item.gama;
          pinturas.push(nuevo);
        }
        saveInventarioLocal(pinturas);
        resolvePinturasSolicitud(id);
        ui.review = null;
        go('/inventario');
      },
    }),
    h('button', {
      class: 'btn block',
      type: 'button',
      dataset: { testid: 'descartar-revision' },
      text: 'Descartar esta clasificación',
      onClick: () => {
        const ok = window.confirm('¿Descartar esta clasificación? No se añadirán estas pinturas.');
        if (!ok) return;
        resolvePinturasSolicitud(id);
        ui.review = null;
        go('/inventario');
      },
    }),
  );
  root.append(header('Clasificación', 'Confirma antes de guardar'), ...banners(), box);
  queueMicrotask(() => pintarRecortes());
}

async function pintarRecortes() {
  const nodes = document.querySelectorAll('canvas.foto-recorte');
  for (const canvas of nodes) {
    const url = await ensureFoto(canvas.dataset.foto);
    if (!url) continue;
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {});
    if (!img.width) continue;
    const size = 56;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const cx = Number(canvas.dataset.x) * img.width;
    const cy = Number(canvas.dataset.y) * img.height;
    const side = Math.min(img.width, img.height) * 0.28;
    ctx.drawImage(img, cx - side / 2, cy - side / 2, side, side, 0, 0, size, size);
  }
}

function muestraPintura(id, inventario = state.inventario.pinturas) {
  const pintura = paintById(id, inventario);
  if (!pintura) {
    return h(
      'div',
      { class: 'muestra-pintura missing', dataset: { testid: `paleta-falta-${id}` } },
      h('div', { class: 'swatch missing' }),
      h('div', { class: 'stack' },
        h('strong', { text: 'Ya no está en el inventario' }),
        h('span', { class: 'muted', text: id }),
      ),
    );
  }
  return h(
    'div',
    { class: 'muestra-pintura' },
    h('div', { class: 'swatch', style: { background: pintura.color } }),
    h('div', { class: 'stack' },
      h('strong', { text: pintura.nombre }),
      h('span', { class: 'muted', text: pintura.marca || 'Sin marca' }),
    ),
  );
}

function paletaChips() {
  const items = [
    ['pinturas', 'Pinturas'],
    ['rampas', 'Rampas'],
    ['valoracion', 'Valoración'],
    ['ideas', 'Ideas de esquemas'],
  ];
  return h(
    'div',
    { class: 'paleta-chips', dataset: { testid: 'paleta-chips' } },
    items.map(([id, label]) => h('button', {
      class: `chip${ui.paletaSeccion === id ? ' selected' : ''}`,
      type: 'button',
      dataset: { testid: `paleta-chip-${id}` },
      text: label,
      onClick: () => { ui.paletaSeccion = id; render(); },
    })),
  );
}

function seccionPedirPaleta() {
  const pendientes = pendingPaletaSolicitudes();
  const box = h('section', { class: 'card stack', dataset: { testid: 'paleta-pedir' } });
  if (pendientes.length) {
    const actual = pendientes[0];
    box.append(
      h('p', {
        dataset: { testid: 'paleta-pendiente' },
        text: 'Hay una solicitud de paleta pendiente. Pincelín está trabajando.',
      }),
      h('button', {
        class: 'btn',
        type: 'button',
        dataset: { testid: 'paleta-ver-espera' },
        text: 'Ver espera',
        onClick: () => go(`/espera/${actual.id}`),
      }),
    );
  }
  box.append(
    h('label', { class: 'field' }, 'Nota para Pincelín (opcional)', h('textarea', {
      dataset: { testid: 'paleta-notas' },
      value: ui.paletaNotas,
      onInput: (e) => { ui.paletaNotas = e.target.value; },
    })),
    h('button', {
      class: 'btn primary block',
      type: 'button',
      dataset: { testid: 'pedir-paleta' },
      disabled: pendientes.length > 0,
      text: 'Pedir actualización a Pincelín',
      onClick: () => pedirPaleta(),
    }),
  );
  return box;
}

async function pedirPaleta() {
  ui.error = '';
  ui.busy = 'Preparando la solicitud…';
  render();
  try {
    const sol = {
      schema_version: SCHEMA_VERSION,
      id: makeId('sol'),
      tipo: 'paleta',
      creada: nowIso(),
      inventario: state.inventario.pinturas,
    };
    if (ui.paletaNotas.trim()) sol.notas = ui.paletaNotas.trim();
    await submitEnvio({
      id: sol.id,
      fotos: [],
      proyecto: null,
      solicitud: sol,
    });
    ui.paletaNotas = '';
    ui.busy = '';
    go(`/espera/${sol.id}`);
  } catch (err) {
    ui.busy = '';
    ui.error = err.message;
    render();
  }
}

function renderPaletaPinturas() {
  const grupos = agruparPinturasPaleta(state.inventario.pinturas);
  const wrap = h('div', { class: 'stack', dataset: { testid: 'paleta-pinturas' } });
  if (!grupos.length) {
    wrap.append(h('p', { class: 'muted', text: 'Aún no hay pinturas en el inventario.' }));
    return wrap;
  }
  for (const grupo of grupos) {
    const gama = grupo.gama;
    const clave = gama || 'sin';
    const titulo = ETIQUETAS_GAMA[gama] || 'Sin clasificar';
    const abierto = !ui.paletaGruposCerrados[clave];
    const section = h('details', {
      class: 'card paleta-grupo',
      dataset: { testid: `paleta-grupo-${clave}` },
      open: abierto,
      onToggle: (e) => {
        ui.paletaGruposCerrados[clave] = !e.target.open;
      },
    });
    section.append(
      h('summary', { class: 'paleta-grupo-cabeza' },
        h('h2', { text: titulo }),
        h('span', { class: 'badge', dataset: { testid: `paleta-contador-${clave}` }, text: String(grupo.pinturas.length) }),
      ),
    );
    const grid = h('div', { class: 'paleta-grid' });
    for (const p of grupo.pinturas) {
      grid.append(
        h(
          'button',
          {
            class: 'paleta-celda',
            type: 'button',
            dataset: { testid: `paleta-pintura-${p.id}` },
            onClick: () => { ui.editingPaint = { ...p, gama: p.gama || '' }; render(); },
          },
          h('div', { class: 'swatch', style: { background: p.color } }),
          h('div', { class: 'stack' },
            h('strong', { text: p.nombre }),
            h('span', { class: 'muted', text: p.marca || 'Sin marca' }),
            p.tipo === 'metalica' ? h('span', { class: 'badge', dataset: { testid: 'etiqueta-metalica' }, text: 'Metálica' }) : null,
          ),
        ),
      );
    }
    section.append(grid);
    wrap.append(section);
  }
  return wrap;
}

function renderPaletaRampas() {
  const wrap = h('div', { class: 'stack', dataset: { testid: 'paleta-rampas' } });
  const rampas = state.paleta?.rampas || [];
  if (!rampas.length) {
    wrap.append(h('p', { class: 'muted', text: 'Pincelín aún no ha propuesto rampas.' }));
    return wrap;
  }
  for (const rampa of rampas) {
    const card = h('section', { class: 'card stack', dataset: { testid: `rampa-${rampa.id}` } },
      h('h2', { text: rampa.nombre }),
    );
    const tira = h('div', { class: 'rampa-tira' });
    for (const id of rampa.pasos) {
      const pintura = paintById(id);
      tira.append(
        h(
          'div',
          { class: `rampa-paso${pintura ? '' : ' missing'}`, dataset: { testid: pintura ? `rampa-paso-${id}` : `paleta-falta-${id}` } },
          h('div', { class: `swatch${pintura ? '' : ' missing'}`, style: pintura ? { background: pintura.color } : {} }),
          h('span', { text: pintura ? pintura.nombre : 'Ya no está en el inventario' }),
        ),
      );
    }
    card.append(tira);
    if (rampa.sombra) {
      card.append(
        h('p', { class: 'muted', text: 'Lavado de sombra' }),
        muestraPintura(rampa.sombra),
      );
    }
    if (rampa.nota) card.append(h('p', { text: rampa.nota }));
    wrap.append(card);
  }
  return wrap;
}

function renderPaletaValoracion() {
  const paleta = state.paleta;
  const wrap = h('div', { class: 'stack', dataset: { testid: 'paleta-valoracion' } });
  if (!paleta) return wrap;
  const texto = h('section', { class: 'card stack' }, h('h2', { text: 'Valoración' }));
  for (const parrafo of String(paleta.valoracion || '').split(/\n\n+/).filter(Boolean)) {
    texto.append(h('p', { text: parrafo }));
  }
  wrap.append(texto);
  if (paleta.fortalezas?.length) {
    const forts = h('section', { class: 'card stack' }, h('h2', { text: 'Fortalezas' }));
    for (const f of paleta.fortalezas) forts.append(h('p', { text: f }));
    wrap.append(forts);
  }
  if (paleta.carencias?.length) {
    const cars = h('section', { class: 'card stack' }, h('h2', { text: 'Carencias' }));
    for (const c of paleta.carencias) {
      cars.append(
        h('div', { class: 'stack carencia' },
          h('strong', { text: c.falta }),
          h('p', { text: c.por_que }),
          c.sugerencia ? h('p', { class: 'muted', text: c.sugerencia }) : null,
        ),
      );
    }
    wrap.append(cars);
  }
  return wrap;
}

function renderPaletaIdeas() {
  const wrap = h('div', { class: 'stack', dataset: { testid: 'paleta-ideas' } });
  const ideas = state.paleta?.ideas || [];
  if (!ideas.length) {
    wrap.append(h('p', { class: 'muted', text: 'Pincelín aún no ha propuesto ideas de esquemas.' }));
    return wrap;
  }
  for (const idea of ideas) {
    const card = h('section', { class: 'card stack', dataset: { testid: `idea-${idea.id}` } },
      h('h2', { text: idea.nombre }),
      h('p', { text: idea.descripcion }),
    );
    for (const color of idea.colores) {
      card.append(
        h('div', { class: 'idea-color' },
          h('span', { class: 'badge', text: ETIQUETAS_ROL[color.rol] || color.rol }),
          muestraPintura(color.pintura_id),
          color.explicacion ? h('p', { class: 'muted', text: color.explicacion }) : null,
        ),
      );
    }
    wrap.append(card);
  }
  return wrap;
}

async function renderPaleta(root) {
  const paleta = state.paleta;
  root.append(
    header('Paleta', 'Tus pinturas y la valoración de Pincelín'),
    ...banners(),
  );
  if (inventarioCambioDesdePaleta(state.inventario, paleta)) {
    root.append(h('div', {
      class: 'banner aviso-paleta',
      dataset: { testid: 'aviso-inventario-cambiado' },
      text: 'Tu inventario ha cambiado desde la última valoración',
    }));
  }
  if (!paleta) {
    root.append(
      paletaChips(),
      h(
        'section',
        { class: 'card stack', dataset: { testid: 'paleta-vacia' } },
        h('h1', { text: 'Aún no hay paleta' }),
        h('p', { text: 'Pincelín generará la valoración, las rampas y las ideas de esquemas a partir de tu inventario.' }),
      ),
      seccionPedirPaleta(),
    );
    if (ui.paletaSeccion === 'pinturas') root.append(renderPaletaPinturas());
    if (ui.editingPaint) root.append(paintEditor());
    return;
  }
  root.append(paletaChips());
  if (ui.paletaSeccion === 'pinturas') root.append(renderPaletaPinturas());
  else if (ui.paletaSeccion === 'rampas') root.append(renderPaletaRampas());
  else if (ui.paletaSeccion === 'valoracion') root.append(renderPaletaValoracion());
  else root.append(renderPaletaIdeas());
  root.append(seccionPedirPaleta());
  if (ui.editingPaint) root.append(paintEditor());
}

function emptyProjectDraft() {
  return {
    kind: 'proyecto',
    nombre: '',
    frontal: null,
    trasera: null,
    descripcion: '',
    colores: [],
    pide_propuesta: false,
    foco: null,
    marcas: [],
    notas: '',
    luz: { azimut: 45, elevacion: 45, atajo: 'tres_cuartos', temperatura: 'neutra' },
    step: 1,
    vista: 'frontal',
    marcaTexto: '',
    colorDraft: { rol: 'dominante', color: '#2f5d50', donde: '', from: 'selector' },
  };
}

function persistDraft() {
  if (!ui.draft || ui.draft.kind !== 'proyecto') return;
  const { frontal, trasera, frontalUrl, traseraUrl, ...rest } = ui.draft;
  try { sessionStorage.setItem('miniaturas.draft', JSON.stringify(rest)); } catch { /* ignore */ }
}

function restoreDraftText() {
  if (ui.draft?.kind === 'proyecto') return;
  try {
    const raw = sessionStorage.getItem('miniaturas.draft');
    if (!raw) return;
    const saved = JSON.parse(raw);
    ui.draft = { ...emptyProjectDraft(), ...saved, frontal: ui.draft?.frontal || null, trasera: ui.draft?.trasera || null, frontalUrl: ui.draft?.frontalUrl, traseraUrl: ui.draft?.traseraUrl };
  } catch { /* ignore */ }
}

async function renderNuevo(root) {
  restoreDraftText();
  if (!ui.draft || ui.draft.kind !== 'proyecto') ui.draft = emptyProjectDraft();
  const d = ui.draft;
  if (!d.step) d.step = 1;
  persistDraft();
  root.append(header('Nuevo proyecto', `Paso ${d.step} de 4`), ...banners());
  root.append(h('div', { class: 'stepper', dataset: { testid: 'proyecto-pasos' } },
    h('span', { class: d.step === 1 ? 'on' : '', text: 'Fotos' }),
    h('span', { class: d.step === 2 ? 'on' : '', text: 'Esquema' }),
    h('span', { class: d.step === 3 ? 'on' : '', text: 'Luz' }),
    h('span', { class: d.step === 4 ? 'on' : '', text: 'Notas' }),
  ));

  const fotos = h('section', { class: 'card stack' },
    h('h1', { text: '1. Nombre y fotos' }),
    h('label', { class: 'field' }, 'Nombre del proyecto', h('input', {
    type: 'text',
    dataset: { testid: 'nombre-proyecto' },
    value: d.nombre,
    onInput: (e) => { d.nombre = e.target.value; },
  })),
    h('p', { text: 'Haz una foto frontal con luz neutra. La trasera es opcional, pero ayuda a Pincelín.' }),
    photoTips(),
    photoPicker({
      label: 'Foto frontal (obligatoria)',
      galleryTestId: 'foto-frontal',
      cameraTestId: 'foto-frontal-camara',
      fallbackTestId: 'foto-frontal-captura',
      kind: 'frontal',
      onFiles: async (files) => {
        const file = files[0];
        if (!file) return;
        d.frontal = await processPhoto(file);
        if (d.frontalUrl) URL.revokeObjectURL(d.frontalUrl);
        d.frontalUrl = URL.createObjectURL(d.frontal);
        d.frontalPath = '';
        render();
      },
    }),
    d.frontalUrl ? photoStage({
      url: d.frontalUrl,
      vista: 'frontal',
      foco: d.foco,
      marcas: d.marcas,
      onTap: (punto) => onProjectPhotoTap(d, 'frontal', punto),
      editableHint: 'Toca la foto para marcar el punto focal o una nota.',
    }) : null,
    photoPicker({
      label: 'Foto trasera (opcional)',
      galleryTestId: 'foto-trasera',
      cameraTestId: 'foto-trasera-camara',
      fallbackTestId: 'foto-trasera-captura',
      kind: 'trasera',
      referenceUrl: d.frontalUrl || '',
      onFiles: async (files) => {
        const file = files[0];
        if (!file) return;
        d.trasera = await processPhoto(file);
        if (d.traseraUrl) URL.revokeObjectURL(d.traseraUrl);
        d.traseraUrl = URL.createObjectURL(d.trasera);
        d.traseraPath = '';
        render();
      },
    }),
    d.traseraUrl ? photoStage({
      url: d.traseraUrl,
      vista: 'trasera',
      foco: d.foco,
      marcas: d.marcas,
      onTap: (punto) => onProjectPhotoTap(d, 'trasera', punto),
    }) : null,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', type: 'button', text: 'Siguiente toque: punto focal', onClick: () => { d.tapMode = 'foco'; render(); } }),
      h('button', { class: 'btn', type: 'button', text: 'Siguiente toque: nota anclada', onClick: () => { d.tapMode = 'marca'; render(); } }),
    ),
    h('p', { class: 'help', text: d.tapMode === 'marca' ? 'Escribe la nota y toca la foto donde va.' : 'Toca la foto para colocar el punto focal.' }),
    d.tapMode === 'marca' ? field('Texto de la nota', d.marcaTexto, (v) => { d.marcaTexto = v; }) : null,
    d.foco ? h('p', { text: `Punto focal en la vista ${d.foco.vista}.` }) : null,
    ...d.marcas.map((m, i) => h('div', { class: 'row' },
      h('span', { text: `${m.texto} (${m.vista})` }),
      h('button', { class: 'btn', type: 'button', text: 'Quitar', onClick: () => { d.marcas.splice(i, 1); render(); } }),
    )),
  );

  const esquema = h('section', { class: 'card stack' },
    h('h1', { text: '2. Esquema de color' }),
    h('label', { class: 'field' }, 'Descríbelo con texto (opcional)', h('textarea', {
      dataset: { testid: 'esquema-texto' },
      value: d.descripcion,
      onInput: (e) => { d.descripcion = e.target.value; },
    })),
    h('button', {
      class: d.pide_propuesta ? 'btn primary' : 'btn',
      type: 'button',
      dataset: { testid: 'pide-propuesta' },
      text: d.pide_propuesta ? 'Pincelín propondrá el esquema' : 'Pedir a Pincelín que proponga el esquema',
      onClick: () => { d.pide_propuesta = !d.pide_propuesta; render(); },
    }),
    h('p', { class: 'help', text: 'O elige colores de tu inventario o del selector, con una nota de dónde va cada uno.' }),
    h('div', { class: 'row' },
      ...state.inventario.pinturas.map((p) => h('button', {
        class: 'swatch-btn',
        type: 'button',
        title: p.nombre,
        style: { background: p.color },
        onClick: () => {
          d.colores.push({ rol: d.colorDraft.rol, color: p.color, donde: d.colorDraft.donde });
          render();
        },
      })),
    ),
    h('label', { class: 'field' }, 'Rol', (() => {
      const sel = h('select', { onChange: (e) => { d.colorDraft.rol = e.target.value; } });
      for (const r of ['dominante', 'secundario', 'acento', 'otro']) sel.append(h('option', { value: r, text: ETIQUETAS_ROL[r] }));
      sel.value = d.colorDraft.rol;
      return sel;
    })()),
    h('label', { class: 'field' }, 'Selector de color', h('input', {
      type: 'color', value: d.colorDraft.color, onInput: (e) => { d.colorDraft.color = e.target.value; },
    })),
    field('Dónde va (opcional)', d.colorDraft.donde, (v) => { d.colorDraft.donde = v; }),
    h('button', {
      class: 'btn',
      type: 'button',
      text: 'Añadir este color',
      onClick: () => {
        d.colores.push({ rol: d.colorDraft.rol, color: d.colorDraft.color, donde: d.colorDraft.donde });
        render();
      },
    }),
    ...d.colores.map((c, i) => h('div', { class: 'row' },
      h('div', { class: 'swatch', style: { background: c.color } }),
      h('span', { text: `${ETIQUETAS_ROL[c.rol]} ${c.donde ? `· ${c.donde}` : ''}` }),
      h('button', { class: 'btn', type: 'button', text: 'Quitar', onClick: () => { d.colores.splice(i, 1); render(); } }),
    )),
  );

  if (d.step === 1) root.append(fotos);
  if (d.step === 2) root.append(esquema);
  if (d.step === 3) root.append(renderLuzCard(d));
  if (d.step === 4) root.append(notasGuiaCard(d));
  root.append(h('section', { class: 'card stack' },
    h('div', { class: 'btn-row' },
      d.step > 1 ? h('button', { class: 'btn', type: 'button', dataset: { testid: 'paso-proyecto-atras' }, text: 'Atrás', onClick: () => { d.step -= 1; persistDraft(); render(); } }) : null,
      d.step < 4 ? h('button', {
        class: 'btn primary',
        type: 'button',
        dataset: { testid: 'paso-proyecto-siguiente' },
        disabled: d.step === 1 && (!d.nombre.trim() || !d.frontal),
        text: 'Continuar',
        onClick: () => { d.step += 1; persistDraft(); render(); },
      }) : h('button', {
        class: 'btn primary',
        type: 'button',
        dataset: { testid: 'enviar-guia' },
        disabled: !d.nombre.trim() || !d.frontal,
        text: 'Enviar a Pincelín',
        onClick: () => enviarGuia(),
      }),
    ),
  ));
}

function onProjectPhotoTap(d, vista, punto) {
  if (d.tapMode === 'marca') {
    const texto = (d.marcaTexto || '').trim();
    if (!texto) {
      ui.error = 'Escribe el texto de la nota antes de tocar la foto.';
      render();
      return;
    }
    d.marcas.push({ vista, punto, texto });
  } else {
    d.foco = { vista, punto };
  }
  ui.error = '';
  render();
}

function notasGuiaCard(d) {
  return h('section', { class: 'card stack', dataset: { testid: 'notas-guia' } },
    h('h1', { text: '4. Notas para Pincelín' }),
    h('label', { class: 'field' }, 'Notas de la solicitud', h('textarea', {
      dataset: { testid: 'notas-guia-input' },
      value: d.notas,
      onInput: (e) => { d.notas = e.target.value; },
    })),
    h('p', {
      class: 'help',
      dataset: { testid: 'notas-guia-ayuda' },
      text: 'Di si es tropa o pieza de vitrina y qué ambientación buscas.',
    }),
  );
}

function renderLuzCard(d) {
  const vista = d.vista || 'frontal';
  const url = vista === 'trasera' ? d.traseraUrl : d.frontalUrl;
  const card = h('section', { class: 'card stack', dataset: { testid: 'luz-card' } },
    h('h1', { text: '3. Luz' }),
    h('p', { text: 'Elige de dónde viene la luz. La previsualización es aproximada y sirve para orientar luces y sombras.' }),
    h('div', { class: 'luz-layout' },
      h('div', { class: 'stack' },
        h('div', { class: 'luz-foto' },
          viewToggle(vista, Boolean(d.traseraUrl), (v) => { d.vista = v; render(); }),
          url ? photoStage({ url, vista, luz: d.luz, foco: d.foco, marcas: d.marcas, mode: 'luz' }) : h('p', { class: 'muted', text: 'Añade la foto frontal para ver la luz.' }),
        ),
        h('p', { class: 'banner', dataset: { testid: 'luz-aprox' }, text: 'Previsualización aproximada. El punto dorado marca de dónde viene la luz.' }),
      ),
      h('div', { class: 'luz-controls' },
        h('p', { class: 'help', text: 'Vista desde arriba. Toca la dirección de la luz. La altura se ajusta solo con la elevación.' }),
        h('div', { class: 'luz-brujula', dataset: { testid: 'luz-brujula' } },
          h('div'), dirBtn('Frente', 0, d), h('div'),
          dirBtn('Frente izq.', 315, d), h('div', { class: 'luz-figura', text: 'Figura' }), dirBtn('Frente der.', 45, d),
          dirBtn('Izquierda', 270, d), h('div'), dirBtn('Derecha', 90, d),
          dirBtn('Detrás izq.', 225, d), h('div'), dirBtn('Detrás der.', 135, d),
          h('div'), dirBtn('Detrás', 180, d), h('div'),
        ),
        h('label', { class: 'field' }, `Elevación: ${d.luz.elevacion}°`, h('input', {
          type: 'range', min: '0', max: '90', value: String(d.luz.elevacion),
          onInput: (e) => { d.luz.elevacion = Number(e.target.value); delete d.luz.atajo; persistDraft(); render(); },
        })),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', type: 'button', text: 'Menos elevación', onClick: () => { d.luz.elevacion = Math.max(0, d.luz.elevacion - 10); delete d.luz.atajo; persistDraft(); render(); } }),
          h('button', { class: 'btn', type: 'button', text: 'Más elevación', onClick: () => { d.luz.elevacion = Math.min(90, d.luz.elevacion + 10); delete d.luz.atajo; persistDraft(); render(); } }),
        ),
        h('div', { class: 'btn-row' },
          tempBtn('Cálida', 'calida', d),
          tempBtn('Neutra', 'neutra', d),
          tempBtn('Fría', 'fria', d),
        ),
      ),
    ),
  );
  return card;
}

function dirBtn(label, azimut, d) {
  const activo = d.luz.azimut === azimut;
  return h('button', {
    class: activo ? 'btn selected' : 'btn',
    type: 'button',
    dataset: { testid: `luz-dir-${azimut}` },
    text: label,
    onClick: () => {
      d.luz.azimut = azimut;
      delete d.luz.atajo;
      persistDraft();
      render();
    },
  });
}

function tempBtn(label, value, d) {
  return h('button', {
    class: d.luz.temperatura === value ? 'btn primary' : 'btn',
    type: 'button',
    text: label,
    onClick: () => { d.luz.temperatura = value; render(); },
  });
}

async function enviarGuia() {
  const d = ui.draft;
  ui.error = '';
  ui.busy = 'Subiendo las fotos y la solicitud…';
  render();
  try {
    if (!d.proyectoId) d.proyectoId = makeId('proy');
    const proyectoId = d.proyectoId;
    if (!d.frontalPath) d.frontalPath = fotoPath(makeId('foto'));
    const frontalPath = d.frontalPath;
    const fotos = { frontal: frontalPath };
    const fotosEnvio = [{ path: frontalPath, blob: d.frontal }];
    if (d.trasera) {
      if (!d.traseraPath) d.traseraPath = fotoPath(makeId('foto'));
      const traseraPath = d.traseraPath;
      fotos.trasera = traseraPath;
      fotosEnvio.push({ path: traseraPath, blob: d.trasera });
    }
    if (!d.solId) d.solId = makeId('sol');
    const solId = d.solId;
    const esquema = {
      colores: d.colores.map((c) => {
        const item = { rol: c.rol, color: c.color };
        if (c.donde?.trim()) item.donde = c.donde.trim();
        return item;
      }),
      pide_propuesta: Boolean(d.pide_propuesta),
    };
    if (d.descripcion.trim()) esquema.descripcion = d.descripcion.trim();
    const sol = {
      schema_version: SCHEMA_VERSION,
      id: solId,
      tipo: 'guia',
      creada: nowIso(),
      inventario: state.inventario.pinturas,
      proyecto_id: proyectoId,
      nombre: d.nombre.trim(),
      fotos,
      esquema,
      luz: { ...d.luz },
    };
    if (d.foco) sol.foco = d.foco;
    if (d.marcas.length) sol.marcas = d.marcas;
    if (d.notas.trim()) sol.notas = d.notas.trim();
    const proyecto = {
      schema_version: SCHEMA_VERSION,
      id: proyectoId,
      nombre: d.nombre.trim(),
      creado: nowIso(),
      actualizado: nowIso(),
      fotos,
      solicitud_actual: solId,
      pasos_hechos: [],
    };
    const result = await submitEnvio({
      id: solId,
      fotos: fotosEnvio,
      proyecto,
      solicitud: sol,
    });
    ui.busy = '';
    ui.draft = null;
    try { sessionStorage.removeItem('miniaturas.draft'); } catch { /* ignore */ }
    go(`/espera/${solId}`);
  } catch (err) {
    ui.busy = '';
    ui.error = err.message;
    render();
  }
}

async function renderResultado(root, id) {
  const proyecto = state.proyectos[id];
  if (!proyecto) {
    root.append(header('Proyecto'), h('p', { text: 'No se encuentra el proyecto.' }));
    return;
  }
  await loadProjectPhotos(proyecto);
  const sol = proyecto.solicitud_actual ? state.solicitudes[proyecto.solicitud_actual] : null;
  const resp = proyecto.solicitud_actual ? state.respuestas[proyecto.solicitud_actual] : null;
  if (sol && !resp) {
    go(`/espera/${sol.id}`);
    return;
  }
  if (resp?.estado === 'error') {
    go(`/espera/${sol.id}`);
    return;
  }
  const guia = currentGuia(proyecto);
  if (!guia) {
    root.append(header(proyecto.nombre), ...banners(), h('p', { text: 'Todavía no hay guía para este proyecto.' }));
    return;
  }
  const zonas = zonasConAjustes(guia.zonas, proyecto.ajustes_zonas);
  const vista = ui.vista;
  const url = fotoUrl(vista === 'trasera' && proyecto.fotos.trasera ? proyecto.fotos.trasera : proyecto.fotos.frontal);
  const vistaReal = vista === 'trasera' && proyecto.fotos.trasera ? 'trasera' : 'frontal';

  root.append(
    header(proyecto.nombre, 'Resultado de Pincelín'),
    ...banners(),
    h('div', { class: 'split' },
    h('section', { class: 'card stack' },
      h('h2', { text: 'Fotos, zonas, foco y mapa de luz' }),
      h('button', {
        class: 'btn forest block',
        type: 'button',
        dataset: { testid: 'abrir-guia' },
        text: 'Abrir la guía paso a paso',
        onClick: () => { ui.guideIndex = 0; go(`/guia/${proyecto.id}`); },
      }),
      h('div', { class: 'btn-row' },
        h('button', {
          class: (ui.mapaCapa || 'zonas') === 'zonas' ? 'btn primary' : 'btn',
          type: 'button',
          dataset: { testid: 'capa-zonas' },
          text: 'Zonas',
          onClick: () => { ui.mapaCapa = 'zonas'; render(); },
        }),
        h('button', {
          class: ui.mapaCapa === 'luz' ? 'btn primary' : 'btn',
          type: 'button',
          dataset: { testid: 'capa-luz' },
          text: 'Luz',
          onClick: () => { ui.mapaCapa = 'luz'; render(); },
        }),
      ),
      ui.mapaCapa === 'luz' ? h('div', { class: 'leyenda', dataset: { testid: 'leyenda-luz' } },
        h('span', { class: 'leyenda-luz', text: 'Luces' }),
        h('span', { class: 'leyenda-sombra', text: 'Sombras' }),
      ) : h('p', { class: 'help', text: 'Contorno de las zonas.' }),
      viewToggle(vistaReal, Boolean(proyecto.fotos.trasera), (v) => { ui.vista = v; render(); }),
      photoStage({
        url,
        vista: vistaReal,
        zonas,
        foco: guia.foco,
        luces: guia.mapa_luz.luces,
        sombras: guia.mapa_luz.sombras,
        mode: 'result',
        capa: ui.mapaCapa || 'zonas',
        onTap: ui.zoneEdit ? (punto) => applyZoneTap(proyecto, guia, punto, vistaReal) : null,
        editableHint: ui.zoneEdit ? 'Toca para colocar el punto o el centro seleccionado.' : '',
      }),
      h('p', { class: 'help', text: guia.mapa_luz.nota }),
      guia.foco ? h('p', { text: guia.foco.explicacion }) : null,
      h('button', { class: 'btn', type: 'button', text: 'Ampliar foto', onClick: () => { ui.zoom = true; render(); } }),
    ),
    h('section', { class: 'card stack', dataset: { testid: 'resultado' } },
      h('h1', { text: 'Resumen' }),
      h('p', { text: guia.resumen }),
      h('h2', { text: 'Esquema' }),
      h('p', { text: guia.esquema.explicacion }),
      ...guia.esquema.colores.map((c) => h('div', { class: 'row' },
        h('div', { class: 'swatch', style: { background: c.color } }),
        h('span', { text: `${ETIQUETAS_ROL[c.rol]} · ${c.nombre}${c.donde ? ` · ${c.donde}` : ''}` }),
      )),
      guia.avisos.length ? h('h2', { text: 'Pinturas que faltan' }) : null,
      ...guia.avisos.map((a) => h('div', { class: 'banner error' },
        h('strong', { text: a.falta }),
        h('p', { text: a.alternativa ? `Alternativa: ${a.alternativa}` : 'Sin alternativa indicada.' }),
      )),
    ),
    ),
    renderZonasEditor(proyecto, guia, zonas),
    h('section', { class: 'card stack' },
      h('h2', { text: 'Pedir una revisión' }),
      h('label', { class: 'field' }, 'Qué quieres cambiar', h('textarea', {
        dataset: { testid: 'revision-texto' },
        value: ui.revisionText,
        onInput: (e) => { ui.revisionText = e.target.value; },
      })),
      h('button', {
        class: 'btn primary',
        type: 'button',
        dataset: { testid: 'pedir-revision' },
        text: 'Enviar revisión a Pincelín',
        onClick: () => pedirRevision(proyecto, guia, zonas),
      }),
      h('button', {
        class: 'btn',
        type: 'button',
        text: proyecto.archivado ? 'Desarchivar' : 'Archivar proyecto',
        onClick: () => {
          const next = { ...proyecto, archivado: !proyecto.archivado };
          if (!next.archivado) delete next.archivado;
          saveProyectoLocal(next);
          go('/');
        },
      }),
    ),
  );

  if (ui.zoom) {
    root.append(h('div', { class: 'zoom-layer', onClick: () => { ui.zoom = false; render(); } },
      photoStage({ url, vista: vistaReal, zonas, foco: guia.foco, luces: guia.mapa_luz.luces, sombras: guia.mapa_luz.sombras }),
      h('button', { class: 'btn primary', type: 'button', text: 'Cerrar', onClick: () => { ui.zoom = false; render(); } }),
    ));
  }
}

function renderZonasEditor(proyecto, guia, zonas) {
  const card = h('section', { class: 'card stack', dataset: { testid: 'zonas-editor' } },
    h('h2', { text: 'Zonas' }),
    h('p', { class: 'help', text: 'Puedes renombrar una zona y retocar su forma con toques y botones, sin arrastrar.' }),
  );
  for (const zona of zonas) {
    const row = h('div', { class: 'card stack' },
      h('label', { class: 'field' }, 'Nombre', h('input', {
        type: 'text',
        value: zona.nombre,
        dataset: { testid: `zona-nombre-${zona.id}` },
        onChange: (e) => renameZona(proyecto, zona, e.target.value),
      })),
      h('p', { class: 'muted', text: ETIQUETAS_MATERIAL[zona.material] || zona.material }),
      h('button', {
        class: ui.zoneEdit?.zonaId === zona.id ? 'btn primary' : 'btn',
        type: 'button',
        dataset: { testid: `zona-retocar-${zona.id}` },
        text: 'Retocar forma',
        onClick: () => {
          ui.zoneEdit = { zonaId: zona.id, mode: 'centro' };
          render();
        },
      }),
    );
    if (ui.zoneEdit?.zonaId === zona.id) {
      row.append(
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', type: 'button', text: 'Tocar para mover centro', onClick: () => { ui.zoneEdit.mode = 'centro'; } }),
          h('button', { class: 'btn', type: 'button', dataset: { testid: 'zona-mas-ancha' }, text: 'Más ancha', onClick: () => nudgeZona(proyecto, zona, { rx: 0.02 }) }),
          h('button', { class: 'btn', type: 'button', text: 'Más estrecha', onClick: () => nudgeZona(proyecto, zona, { rx: -0.02 }) }),
          h('button', { class: 'btn', type: 'button', text: 'Más alta', onClick: () => nudgeZona(proyecto, zona, { ry: 0.02 }) }),
          h('button', { class: 'btn', type: 'button', text: 'Más baja', onClick: () => nudgeZona(proyecto, zona, { ry: -0.02 }) }),
        ),
      );
    }
    card.append(row);
  }
  return card;
}

function renameZona(proyecto, zona, nombre) {
  const ajustes = { ...(proyecto.ajustes_zonas || {}) };
  ajustes[zona.id] = { ...(ajustes[zona.id] || {}), nombre: nombre.trim() || zona.nombre, formas: ajustes[zona.id]?.formas || zona.formas };
  saveProyectoLocal({ ...proyecto, ajustes_zonas: ajustes });
}

function nudgeZona(proyecto, zona, delta) {
  const formas = (zona.formas || []).map((f) => {
    if (f.tipo !== 'elipse') return f;
    return {
      ...f,
      rx: Math.min(0.5, Math.max(0.03, f.rx + (delta.rx || 0))),
      ry: Math.min(0.5, Math.max(0.03, f.ry + (delta.ry || 0))),
    };
  });
  const ajustes = { ...(proyecto.ajustes_zonas || {}) };
  ajustes[zona.id] = { ...(ajustes[zona.id] || {}), nombre: zona.nombre, formas };
  saveProyectoLocal({ ...proyecto, ajustes_zonas: ajustes });
}

function applyZoneTap(proyecto, guia, punto, vista) {
  if (!ui.zoneEdit) return;
  const zonas = zonasConAjustes(guia.zonas, proyecto.ajustes_zonas);
  const zona = zonas.find((z) => z.id === ui.zoneEdit.zonaId);
  if (!zona) return;
  const formas = (zona.formas || []).map((f) => {
    if (f.vista !== vista) return f;
    if (f.tipo === 'elipse') return { ...f, cx: punto[0], cy: punto[1] };
    return f;
  });
  const ajustes = { ...(proyecto.ajustes_zonas || {}) };
  ajustes[zona.id] = { ...(ajustes[zona.id] || {}), nombre: zona.nombre, formas };
  saveProyectoLocal({ ...proyecto, ajustes_zonas: ajustes });
}

async function pedirRevision(proyecto, guia, zonas) {
  const cambios = (ui.revisionText || '').trim();
  if (!cambios) {
    ui.error = 'Escribe qué quieres cambiar.';
    render();
    return;
  }
  const prev = state.solicitudes[proyecto.solicitud_actual];
  const sol = {
    ...(prev || {}),
    schema_version: SCHEMA_VERSION,
    id: makeId('sol'),
    tipo: 'guia',
    creada: nowIso(),
    inventario: state.inventario.pinturas,
    proyecto_id: proyecto.id,
    nombre: proyecto.nombre,
    fotos: proyecto.fotos,
    esquema: prev?.esquema || { colores: [], pide_propuesta: true },
    luz: prev?.luz || { azimut: 45, elevacion: 45, temperatura: 'neutra' },
    revision_de: proyecto.solicitud_actual,
    cambios,
    zonas_corregidas: zonas,
  };
  if (prev?.foco) sol.foco = prev.foco;
  if (prev?.marcas) sol.marcas = prev.marcas;
  if (prev?.notas) sol.notas = prev.notas;
  saveProyectoLocal({ ...proyecto, solicitud_actual: sol.id });
  await uploadSolicitud(sol);
  ui.revisionText = '';
  go(`/espera/${sol.id}`);
}

async function renderGuia(root, id) {
  const proyecto = state.proyectos[id];
  const guia = currentGuia(proyecto);
  if (!proyecto || !guia) {
    root.append(header('Guía'), h('p', { text: 'No hay guía descargada para este proyecto.' }));
    return;
  }
  await loadProjectPhotos(proyecto);
  await requestWake();
  const pasos = guia.pasos;
  if (ui.guideIndex >= pasos.length) ui.guideIndex = pasos.length - 1;
  if (ui.guideIndex < 0) ui.guideIndex = 0;
  const paso = pasos[ui.guideIndex];
  const zonas = zonasConAjustes(guia.zonas, proyecto.ajustes_zonas);
  const vista = ui.vista === 'trasera' && proyecto.fotos.trasera ? 'trasera' : 'frontal';
  const url = fotoUrl(vista === 'trasera' ? proyecto.fotos.trasera : proyecto.fotos.frontal);
  const hecho = (proyecto.pasos_hechos || []).includes(paso.id);

  root.append(
    header(proyecto.nombre, `Paso ${ui.guideIndex + 1} de ${pasos.length}`),
    ...banners(),
    h('section', { class: 'guia-shell', dataset: { testid: 'guia-paso' } },
      h('div', { class: 'guia-cabeza' },
        h('span', { class: 'badge fase', text: ETIQUETAS_FASE[paso.fase] || paso.fase }),
        h('h1', { text: paso.titulo }),
      ),
      h('div', { class: 'split guia-cuerpo' },
        h('div', { class: 'card stack' },
          viewToggle(vista, Boolean(proyecto.fotos.trasera), (v) => { ui.vista = v; render(); }),
          photoStage({
            url,
            vista,
            zonas,
            highlightZonas: paso.zonas,
            luces: guia.mapa_luz.luces,
            sombras: guia.mapa_luz.sombras,
            resaltar: paso.resaltar || null,
            foco: guia.foco,
            mode: 'guide',
          }),
          h('button', { class: 'btn', type: 'button', text: 'Ampliar foto', onClick: () => { ui.zoom = true; render(); } }),
        ),
        h('div', { class: 'card stack' },
          h('h2', { text: 'Pinturas' }),
          ...renderPasoPinturas(paso, state.solicitudes[proyecto.solicitud_actual]?.inventario || state.inventario.pinturas),
          infoBlock('Dónde', paso.donde),
          infoBlock('Cómo', paso.como),
          infoBlock('Para qué', paso.para_que),
          infoBlock('Error típico', paso.error_tipico),
          infoBlock('Arreglo', paso.arreglo),
          infoBlock('Cuándo parar', paso.cuando_parar),
          ui.wakeMsg && !ui.wakeMsg.startsWith('No ') && !ui.wakeMsg.startsWith('Este ')
            ? h('p', { class: 'help', text: ui.wakeMsg })
            : null,
          h('button', { class: 'btn block', type: 'button', dataset: { testid: 'indice-pasos' }, text: 'Índice de pasos', onClick: () => { ui.showIndex = !ui.showIndex; render(); } }),
          h('button', { class: 'btn block', type: 'button', text: 'Volver al resultado', onClick: () => go(`/resultado/${proyecto.id}`) }),
        ),
      ),
      h('div', { class: 'guide-dock' },
        h('button', { class: 'btn', type: 'button', dataset: { testid: 'paso-anterior' }, text: 'Anterior', disabled: ui.guideIndex === 0, onClick: () => { ui.guideIndex -= 1; render(); } }),
        h('button', {
          class: hecho ? 'btn forest' : 'btn primary',
          type: 'button',
          dataset: { testid: 'marcar-hecho' },
          text: hecho ? 'Hecho' : 'Marcar hecho',
          onClick: () => {
            const set = new Set(proyecto.pasos_hechos || []);
            if (set.has(paso.id)) set.delete(paso.id);
            else set.add(paso.id);
            saveProyectoLocal({ ...proyecto, pasos_hechos: [...set] });
          },
        }),
        h('button', { class: 'btn', type: 'button', dataset: { testid: 'paso-siguiente' }, text: 'Siguiente', disabled: ui.guideIndex >= pasos.length - 1, onClick: () => { ui.guideIndex += 1; render(); } }),
      ),
    ),
  );

  if (ui.showIndex) {
    const idx = h('section', { class: 'card step-index' }, h('h2', { text: 'Índice' }));
    pasos.forEach((p, i) => {
      const done = (proyecto.pasos_hechos || []).includes(p.id);
      idx.append(h('button', {
        class: 'step-item',
        type: 'button',
        text: `${i + 1}. ${p.titulo}${done ? ' · hecho' : ''}`,
        onClick: () => { ui.guideIndex = i; ui.showIndex = false; render(); },
      }));
    });
    root.append(idx);
  }

  if (ui.zoom) {
    root.append(h('div', { class: 'zoom-layer' },
      photoStage({
        url, vista, zonas, highlightZonas: paso.zonas, dimOthers: true,
        luces: guia.mapa_luz.luces, sombras: guia.mapa_luz.sombras, resaltar: paso.resaltar || null,
      }),
      h('button', { class: 'btn primary', type: 'button', text: 'Cerrar', onClick: () => { ui.zoom = false; render(); } }),
    ));
  }
}

function renderPasoPinturas(paso, inventario) {
  if (!paso.pinturas.length) {
    return [h('p', { class: 'muted', text: 'Este paso no usa una pintura concreta de tu inventario.' })];
  }
  return paso.pinturas.map((mix) => {
    if (!mix.partes.length) {
      return h('div', { class: 'mix missing', dataset: { testid: 'pintura-faltante' } },
        h('div', { class: 'swatch', style: { background: mix.resultado } }),
        h('div', { class: 'stack' },
          h('span', { class: 'badge miss', text: 'Pintura que falta' }),
          h('strong', { text: `Color objetivo ${mix.resultado}` }),
          h('span', { text: mix.nota }),
        ),
      );
    }
    const mezcla = mix.partes.length > 1;
    const ratio = mezcla ? mix.partes.map((parte) => String(parte.proporcion)).join(' : ') : '';
    const parts = mix.partes.map((parte) => {
      const p = paintById(parte.pintura_id, inventario);
      return h('div', { class: 'row' },
        h('div', { class: 'swatch', style: { background: p?.color || '#ccc' } }),
        h('span', { text: p?.nombre || parte.pintura_id }),
      );
    });
    return h('div', { class: 'mix' },
      mix.resultado ? h('div', { class: 'swatch', style: { background: mix.resultado } }) : null,
      h('div', { class: 'stack' },
        ...parts,
        mezcla ? h('strong', { text: `Mezcla ${ratio}` }) : null,
        mix.nota ? h('span', { class: 'muted', text: mix.nota }) : null,
      ),
    );
  });
}

function infoBlock(title, text) {
  return h('div', { class: 'info-block' }, h('h3', { text: title }), h('p', { text: text || '—' }));
}

async function requestWake() {
  if (!('wakeLock' in navigator)) {
    ui.wakeMsg = 'Este navegador no permite mantener la pantalla encendida.';
    return;
  }
  try {
    ui.wake = await navigator.wakeLock.request('screen');
    ui.wakeMsg = 'Pantalla encendida mientras pintas.';
  } catch {
    ui.wakeMsg = 'No se ha podido mantener la pantalla encendida.';
  }
}

async function releaseWake() {
  try { await ui.wake?.release(); } catch { /* ignore */ }
  ui.wake = null;
}

let rootEl = null;
let rendering = false;
let queued = false;

export async function render() {
  if (!rootEl) return;
  if (rendering) {
    queued = true;
    return;
  }
  rendering = true;
  try {
    ui.route = parseRoute();
    clear(rootEl);
    const shell = h('div', { class: 'app-shell' });
    rootEl.append(shell);
    const connected = Boolean(state.token || state.demo);
    if (!connected) {
      renderConnect(shell);
    } else if (ui.route.name === 'inventario' && ui.route.id === 'fotos') {
      renderFotosBotes(shell);
    } else if (ui.route.name === 'inventario') {
      await renderInventario(shell);
    } else if (ui.route.name === 'paleta') {
      await renderPaleta(shell);
    } else if (ui.route.name === 'nuevo') {
      await renderNuevo(shell);
    } else if (ui.route.name === 'espera') {
      await renderEspera(shell, ui.route.id);
    } else if (ui.route.name === 'revision') {
      renderRevision(shell, ui.route.id);
    } else if (ui.route.name === 'resultado') {
      await renderResultado(shell, ui.route.id);
    } else if (ui.route.name === 'guia') {
      await renderGuia(shell, ui.route.id);
    } else {
      await renderHome(shell);
    }
    const nav = navBar();
    if (nav && ui.route.name !== 'guia') rootEl.append(nav);
    if (ui.route.name !== 'guia') releaseWake();
  } finally {
    rendering = false;
    if (queued) {
      queued = false;
      render();
    }
  }
}

export function startApp(root) {
  rootEl = root;
  window.addEventListener('hashchange', () => {
    closeCamera();
    ui.error = '';
    ui.editingPaint = null;
    render();
  });
  subscribe(() => {
    const active = document.activeElement;
    const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
    if (typing && ui.route.name !== 'espera') return;
    render();
  });
  window.addEventListener('online', () => {
    scheduleSync();
    retryPendingFotos().catch(() => {});
    render();
  });
  window.addEventListener('offline', () => render());
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden && ui.route.name === 'guia') await requestWake();
  });
  render();
}
