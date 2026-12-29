import { SCHEMA_VERSION, nowIso } from './contract.js';
import { makePlaceholderJpeg } from './photos.js';

export const DEMO_PINTURAS = [
  { id: 'demo-imp-negra', nombre: 'Negro imprimación', marca: 'Ejemplo', color: '#1a1a1a', tipo: 'imprimacion' },
  { id: 'demo-verde-base', nombre: 'Verde bosque', marca: 'Ejemplo', color: '#2f5d50', tipo: 'acrilica' },
  { id: 'demo-verde-luz', nombre: 'Verde hoja', marca: 'Ejemplo', color: '#6f9b6a', tipo: 'acrilica' },
  { id: 'demo-rojo', nombre: 'Rojo estandarte', marca: 'Ejemplo', color: '#8c302a', tipo: 'acrilica' },
  { id: 'demo-piel', nombre: 'Piel media', marca: 'Ejemplo', color: '#c49a7a', tipo: 'acrilica' },
  { id: 'demo-metal', nombre: 'Acero', marca: 'Ejemplo', color: '#9aa0a8', tipo: 'metalica' },
  { id: 'demo-lavado', nombre: 'Lavado tierra', marca: 'Ejemplo', color: '#5a4030', tipo: 'lavado' },
  { id: 'demo-hueso', nombre: 'Hueso', marca: 'Ejemplo', color: '#e6d3b0', tipo: 'acrilica' },
];

export function demoInventario() {
  return {
    schema_version: SCHEMA_VERSION,
    actualizado: nowIso(),
    pinturas: DEMO_PINTURAS.map((p) => ({ ...p })),
  };
}

export function demoClasificacion() {
  return [
    {
      nombre: 'Verde bosque',
      marca: 'Ejemplo',
      color: '#2f5d50',
      tipo: 'acrilica',
      confianza: 'alta',
    },
    {
      nombre: 'Ocre dudoso',
      marca: 'Ejemplo',
      color: '#c4a15a',
      tipo: 'acrilica',
      confianza: 'media',
      duda: 'La etiqueta se lee mal: podría ser ocre o hueso.',
    },
    {
      nombre: 'Azul lavado',
      marca: 'Ejemplo',
      color: '#2f5490',
      tipo: 'lavado',
      confianza: 'baja',
      duda: 'El tapón tapa el nombre. Confirma el color y el tipo.',
    },
    {
      nombre: 'Verde bosque',
      marca: 'Ejemplo',
      color: '#2f5d50',
      tipo: 'acrilica',
      confianza: 'alta',
      duplicada_de: 'demo-verde-base',
    },
  ];
}

export function demoGuiaRespuesta(solicitudId) {
  return {
    schema_version: SCHEMA_VERSION,
    solicitud_id: solicitudId,
    tipo: 'guia',
    creada: nowIso(),
    estado: 'ok',
    resumen:
      'Guerrero de ejemplo con capa verde, escudo rojo y metal en el arma. Luz de tres cuartos desde la derecha.',
    esquema: {
      explicacion:
        'El verde de la capa manda, el rojo del escudo acompaña y el acero del arma es el acento. Así la figura se lee de lejos.',
      colores: [
        { rol: 'dominante', color: '#2f5d50', nombre: 'Verde bosque', donde: 'Capa y túnica' },
        { rol: 'secundario', color: '#8c302a', nombre: 'Rojo estandarte', donde: 'Escudo' },
        { rol: 'acento', color: '#9aa0a8', nombre: 'Acero', donde: 'Arma y casco' },
      ],
    },
    foco: {
      vista: 'frontal',
      punto: [0.5, 0.3],
      explicacion: 'La cara y el casco son lo primero que se mira.',
    },
    zonas: [
      {
        id: 'zona-capa',
        nombre: 'Capa',
        material: 'tela',
        color: '#2f5d50',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.58, rx: 0.16, ry: 0.22 }],
      },
      {
        id: 'zona-escudo',
        nombre: 'Escudo',
        material: 'armadura',
        color: '#8c302a',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.3, cy: 0.55, rx: 0.09, ry: 0.14 }],
      },
      {
        id: 'zona-cara',
        nombre: 'Cara',
        material: 'piel',
        color: '#c49a7a',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.33, rx: 0.1, ry: 0.1 }],
      },
      {
        id: 'zona-arma',
        nombre: 'Arma',
        material: 'metal',
        color: '#9aa0a8',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.66, cy: 0.52, rx: 0.05, ry: 0.2 }],
      },
      {
        id: 'zona-peana',
        nombre: 'Peana',
        material: 'peana',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.85, rx: 0.26, ry: 0.05 }],
      },
    ],
    mapa_luz: {
      nota: 'Luces a la derecha y arriba; sombras a la izquierda y bajo los volúmenes. Es un mapa aproximado.',
      luces: [{ vista: 'frontal', tipo: 'elipse', cx: 0.62, cy: 0.4, rx: 0.12, ry: 0.16 }],
      sombras: [{ vista: 'frontal', tipo: 'elipse', cx: 0.38, cy: 0.62, rx: 0.12, ry: 0.16 }],
    },
    avisos: [
      {
        falta: 'Un violeta para el forro de la capa',
        alternativa: 'Mezcla Rojo estandarte con un poco de Verde bosque y oscurece con lavado.',
      },
    ],
    pasos: [
      {
        id: 'paso-imprimacion',
        fase: 'imprimacion',
        titulo: 'Imprimar en negro',
        zonas: [],
        pinturas: [{ partes: [{ pintura_id: 'demo-imp-negra', proporcion: 1 }] }],
        donde: 'Toda la miniatura, incluida la peana.',
        como: 'Capas finas y uniformes, sin charcos en los recovecos.',
        para_que: 'Da agarre a las capas siguientes y unifica el color de partida.',
        error_tipico: 'Dejar grumos o zonas brillantes sin cubrir.',
        arreglo: 'Lija con suavidad el grumo y vuelve a imprimar esa zona.',
        cuando_parar: 'Cuando no se vea el plástico y el negro sea mate.',
      },
      {
        id: 'paso-capa-base',
        fase: 'base',
        titulo: 'Base de la capa',
        zonas: ['zona-capa'],
        pinturas: [{ partes: [{ pintura_id: 'demo-verde-base', proporcion: 1 }] }],
        donde: 'Toda la tela de la capa, sin invadir la cara ni el escudo.',
        como: 'Dos capas finas. Deja secar entre una y otra.',
        para_que: 'Cubre el negro y deja un verde sólido para sombrear después.',
        error_tipico: 'Pintar demasiado espeso y tapar los pliegues.',
        arreglo: 'Si aún está húmedo, retira el exceso. Si ya secó, alisa con una capa fina.',
        cuando_parar: 'Cuando el verde cubra sin transparentar el negro.',
      },
      {
        id: 'paso-capa-sombra',
        fase: 'sombras',
        titulo: 'Sombrear la capa',
        zonas: ['zona-capa'],
        resaltar: 'sombras',
        pinturas: [
          {
            partes: [
              { pintura_id: 'demo-verde-base', proporcion: 2 },
              { pintura_id: 'demo-lavado', proporcion: 1 },
            ],
            resultado: '#243f36',
          },
        ],
        donde: 'Pliegues y el lado izquierdo, lejos de la luz.',
        como: 'Pincel poco cargado. Descarga el exceso en un papel.',
        para_que: 'Separa los pliegues y da volumen a la tela.',
        error_tipico: 'Manchar toda la capa y apagar el verde.',
        arreglo: 'Vuelve a pasar el verde base por las zonas que no debían oscurecerse.',
        cuando_parar: 'Cuando los pliegues se lean sin parecer sucios.',
      },
      {
        id: 'paso-capa-luz',
        fase: 'luces',
        titulo: 'Luces de la capa',
        zonas: ['zona-capa'],
        resaltar: 'luces',
        pinturas: [{ partes: [{ pintura_id: 'demo-verde-luz', proporcion: 1 }] }],
        donde: 'Crestas de los pliegues que miran a la luz.',
        como: 'Líneas finas siguiendo el pliegue, no manchas redondas.',
        para_que: 'Marca de dónde viene la luz y da vida al verde.',
        error_tipico: 'Iluminar también el lado en sombra.',
        arreglo: 'Cubre esa luz indebida con el verde base.',
        cuando_parar: 'Cuando las crestas destaquen y el resto siga en tono medio.',
      },
      {
        id: 'paso-forro',
        fase: 'base',
        titulo: 'Forro de la capa',
        zonas: ['zona-capa'],
        pinturas: [
          {
            partes: [],
            resultado: '#6b3a6e',
            nota: 'Hace falta un violeta medio para el forro. No está en tu inventario.',
          },
        ],
        donde: 'El interior visible del forro, junto al borde de la capa.',
        como: 'Cuando tengas el violeta, aplícalo en dos capas finas.',
        para_que: 'El forro distinto hace que la capa se lea como tela con interior.',
        error_tipico: 'Usar el mismo verde y perder el contraste del forro.',
        arreglo: 'Si ya pintaste verde, cubre el forro cuando consigas el violeta.',
        cuando_parar: 'Cuando el violeta cubra el negro y el borde quede limpio.',
      },
      {
        id: 'paso-cara',
        fase: 'tono_medio',
        titulo: 'Cara y piel',
        zonas: ['zona-cara'],
        pinturas: [{ partes: [{ pintura_id: 'demo-piel', proporcion: 1 }] }],
        donde: 'Cara, orejas y manos si se ven.',
        como: 'Capa fina. Evita entrar en el casco.',
        para_que: 'La piel es el punto focal: tiene que verse limpia.',
        error_tipico: 'Dejar el tono demasiado rosa o demasiado oscuro.',
        arreglo: 'Corrige con una capa fina del mismo tono, bien mezclado.',
        cuando_parar: 'Cuando la piel cubra y los rasgos sigan visibles.',
      },
      {
        id: 'paso-metal',
        fase: 'luces',
        titulo: 'Arma y casco metálicos',
        zonas: ['zona-arma'],
        pinturas: [{ partes: [{ pintura_id: 'demo-metal', proporcion: 1 }] }],
        donde: 'Hoja del arma y rebordes del casco.',
        como: 'Pincel casi seco en los filos para un brillo controlado.',
        para_que: 'El metal es el acento: poco, pero nítido.',
        error_tipico: 'Cubrir de plata zonas que deberían ser tela o piel.',
        arreglo: 'Repinta el color de la zona invadida.',
        cuando_parar: 'Cuando el metal se lea y los filos tengan un punto de luz.',
      },
      {
        id: 'paso-peana',
        fase: 'peana',
        titulo: 'Peana sencilla',
        zonas: ['zona-peana'],
        pinturas: [{ partes: [{ pintura_id: 'demo-hueso', proporcion: 1 }] }],
        donde: 'El borde y la superficie de la peana.',
        como: 'Pinta el canto primero y luego la parte de arriba.',
        para_que: 'Una peana limpia termina la figura y no distrae.',
        error_tipico: 'Manchar los pies al pintar el borde.',
        arreglo: 'Retoca los pies con el color que corresponda.',
        cuando_parar: 'Cuando el borde esté cubierto y los pies limpios.',
      },
    ],
  };
}

export async function seedDemoPhotos(saveFoto) {
  const frontal = await makePlaceholderJpeg('Frontal de ejemplo', ['#5c4a3a', '#2f5d50']);
  const trasera = await makePlaceholderJpeg('Trasera de ejemplo', ['#5c4a3a', '#265246']);
  const botes = await makePlaceholderJpeg('Botes de ejemplo', ['#8c302a', '#c4a15a']);
  await saveFoto('fotos/demo-frontal.jpg', frontal);
  await saveFoto('fotos/demo-trasera.jpg', trasera);
  await saveFoto('fotos/demo-botes.jpg', botes);
}

export function demoProyectoListo() {
  const creado = nowIso();
  return {
    schema_version: SCHEMA_VERSION,
    id: 'demo-proyecto-listo',
    nombre: 'Guerrero de ejemplo',
    creado,
    actualizado: creado,
    fotos: { frontal: 'fotos/demo-frontal.jpg', trasera: 'fotos/demo-trasera.jpg' },
    solicitud_actual: 'demo-sol-guia',
    pasos_hechos: [],
  };
}

export function demoSolicitudGuia() {
  return {
    schema_version: SCHEMA_VERSION,
    id: 'demo-sol-guia',
    tipo: 'guia',
    creada: nowIso(),
    inventario: DEMO_PINTURAS.map((p) => ({ ...p })),
    proyecto_id: 'demo-proyecto-listo',
    nombre: 'Guerrero de ejemplo',
    fotos: { frontal: 'fotos/demo-frontal.jpg', trasera: 'fotos/demo-trasera.jpg' },
    esquema: {
      descripcion: 'Capa verde, escudo rojo y arma de acero. Pieza de vitrina, ambientación de bosque.',
      colores: [
        { rol: 'dominante', color: '#2f5d50', donde: 'Capa' },
        { rol: 'secundario', color: '#8c302a', donde: 'Escudo' },
        { rol: 'acento', color: '#9aa0a8', donde: 'Arma' },
      ],
      pide_propuesta: false,
    },
    luz: { azimut: 45, elevacion: 45, atajo: 'tres_cuartos', temperatura: 'neutra' },
    foco: { vista: 'frontal', punto: [0.5, 0.3] },
    notas: 'Pieza de vitrina. Ambientación de bosque húmedo, luz de tarde.',
  };
}
