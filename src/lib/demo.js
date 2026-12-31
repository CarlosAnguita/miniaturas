import { SCHEMA_VERSION, nowIso } from './contract.js';
import { makeBottlesJpeg, makeFigureJpeg } from './photos.js';

export const DEMO_PINTURAS = [
  { id: 'demo-imp-negra', nombre: 'Negro imprimación', marca: 'Ejemplo', color: '#1a1a1a', tipo: 'imprimacion', gama: 'imprimacion' },
  { id: 'demo-verde-base', nombre: 'Verde bosque', marca: 'Ejemplo', color: '#2f5d50', tipo: 'acrilica', gama: 'base' },
  { id: 'demo-verde-luz', nombre: 'Verde hoja', marca: 'Ejemplo', color: '#6f9b6a', tipo: 'acrilica', gama: 'layer' },
  { id: 'demo-rojo', nombre: 'Rojo estandarte', marca: 'Ejemplo', color: '#8c302a', tipo: 'acrilica', gama: 'base' },
  { id: 'demo-piel', nombre: 'Piel media', marca: 'Ejemplo', color: '#c49a7a', tipo: 'acrilica', gama: 'base' },
  { id: 'demo-metal', nombre: 'Acero', marca: 'Ejemplo', color: '#9aa0a8', tipo: 'metalica', gama: 'general' },
  { id: 'demo-lavado', nombre: 'Lavado tierra', marca: 'Ejemplo', color: '#5a4030', tipo: 'lavado', gama: 'shade' },
  { id: 'demo-hueso', nombre: 'Hueso', marca: 'Ejemplo', color: '#e6d3b0', tipo: 'acrilica', gama: 'layer' },
  { id: 'demo-marron', nombre: 'Marrón tierra', marca: 'Ejemplo', color: '#6b4a32', tipo: 'acrilica', gama: 'base' },
];

export function demoInventario() {
  return {
    schema_version: SCHEMA_VERSION,
    actualizado: nowIso(),
    pinturas: DEMO_PINTURAS.map((p) => ({ ...p })),
  };
}

export function demoClasificacion(foto = 'fotos/demo-botes.jpg') {
  return [
    {
      nombre: 'Rojo estandarte',
      marca: 'Ejemplo',
      color: '#8c302a',
      tipo: 'acrilica',
      gama: 'base',
      confianza: 'alta',
      foto,
      punto: [0.18, 0.58],
      duplicada_de: 'demo-rojo',
    },
    {
      nombre: 'Ocre de etiqueta',
      marca: 'Ejemplo',
      color: '#c4a15a',
      tipo: 'acrilica',
      gama: 'layer',
      confianza: 'media',
      duda: 'La etiqueta se lee mal: podría ser ocre o hueso.',
      foto,
      punto: [0.40, 0.56],
    },
    {
      nombre: 'Azul lavado',
      marca: 'Ejemplo',
      color: '#2f5490',
      tipo: 'lavado',
      gama: 'shade',
      confianza: 'baja',
      duda: 'El tapón tapa el nombre. Confirma el color y el tipo.',
      foto,
      punto: [0.62, 0.57],
    },
    {
      nombre: 'Verde hoja',
      marca: 'Ejemplo',
      color: '#6f9b6a',
      tipo: 'acrilica',
      gama: 'layer',
      confianza: 'alta',
      foto,
      punto: [0.82, 0.58],
    },
  ];
}

export function demoPaleta({ inventarioActualizado, solicitudId } = {}) {
  const actualizado = nowIso();
  const paleta = {
    schema_version: SCHEMA_VERSION,
    actualizado,
    inventario_actualizado: inventarioActualizado || actualizado,
    valoracion:
      'Tienes una base útil para una figura de práctica: verdes de capa, un rojo de acento, piel, metal y un lavado tierra.\n\nFaltan luces cálidas y un tono intermedio de rojo. El metal se sostiene, pero no hay un dorado propio.',
    fortalezas: [
      'Hay una rampa verde usable: Verde bosque y Verde hoja.',
      'La piel media y el hueso permiten luces de cara.',
      'El lavado tierra sirve para sombras de tela, piel y metal.',
    ],
    carencias: [
      {
        falta: 'Un rojo más claro para luces del escudo',
        por_que: 'Rojo estandarte solo cubre la base; las luces quedarían planas.',
        sugerencia: 'Añade un rojo anaranjado de layer o mezcla Rojo estandarte con Hueso.',
      },
      {
        falta: 'Un dorado',
        por_que: 'El borde del escudo pide un metal cálido distinto del Acero.',
        sugerencia: 'Si no lo compras, usa Acero y encima un velo de lavado tierra.',
      },
    ],
    rampas: [
      {
        id: 'rampa-verde-capa',
        nombre: 'Capa verde',
        pasos: ['demo-verde-base', 'demo-verde-luz'],
        sombra: 'demo-lavado',
        nota: 'Sombra con lavado tierra en los pliegues; luz con Verde hoja.',
      },
      {
        id: 'rampa-piel',
        nombre: 'Piel',
        pasos: ['demo-piel', 'demo-hueso'],
        sombra: 'demo-lavado',
        nota: 'Base de Piel media y luces mezclando Hueso.',
      },
      {
        id: 'rampa-tierra',
        nombre: 'Tierra y peana',
        pasos: ['demo-marron', 'demo-hueso'],
        sombra: 'demo-lavado',
        nota: 'Marrón tierra en la peana; Hueso solo en el canto iluminado.',
      },
    ],
    ideas: [
      {
        id: 'idea-bosque',
        nombre: 'Explorador del bosque',
        descripcion: 'Capa verde dominante, escudo rojo y metal frío en arma y casco. La cara queda como foco.',
        colores: [
          { rol: 'dominante', pintura_id: 'demo-verde-base', explicacion: 'La capa ocupa la mayor superficie y unifica la figura.' },
          { rol: 'secundario', pintura_id: 'demo-rojo', explicacion: 'El rojo se limita al escudo para no competir con la cara.' },
          { rol: 'acento', pintura_id: 'demo-metal', explicacion: 'Acero en arma, casco y un borde discreto.' },
          { rol: 'otro', pintura_id: 'demo-piel', explicacion: 'Piel media en cara y manos, con luces de Hueso.' },
        ],
      },
      {
        id: 'idea-tierra',
        nombre: 'Guardia de camino',
        descripcion: 'Marrón y hueso como base terrosa, verde solo en un detalle de tela y metal en el equipo.',
        colores: [
          { rol: 'dominante', pintura_id: 'demo-marron', explicacion: 'El marrón tierra cubre correajes y peana.' },
          { rol: 'secundario', pintura_id: 'demo-hueso', explicacion: 'Hueso en tela interior y luces cálidas.' },
          { rol: 'acento', pintura_id: 'demo-verde-luz', explicacion: 'Un toque de Verde hoja en un pañuelo o vaina.' },
        ],
      },
    ],
  };
  if (solicitudId) paleta.solicitud_id = solicitudId;
  return paleta;
}

export function demoGuiaRespuesta(solicitudId) {
  return {
    schema_version: SCHEMA_VERSION,
    solicitud_id: solicitudId,
    tipo: 'guia',
    creada: nowIso(),
    estado: 'ok',
    resumen:
      'Figura de práctica con capa verde, escudo rojo y metal en arma y casco. Luz cálida de tres cuartos desde la derecha.',
    esquema: {
      explicacion:
        'El rojo y el verde son complementarios. El rojo se limita al escudo para no competir con la cara, que es el foco. El verde de la capa manda y el metal queda en arma, casco y borde.',
      colores: [
        { rol: 'dominante', color: '#2f5d50', nombre: 'Verde bosque', donde: 'Capa' },
        { rol: 'secundario', color: '#8c302a', nombre: 'Rojo estandarte', donde: 'Escudo' },
        { rol: 'acento', color: '#c4a15a', nombre: 'Dorado', donde: 'Borde del escudo' },
      ],
    },
    foco: {
      vista: 'frontal',
      punto: [0.5, 0.26],
      explicacion: 'La cara es lo primero que se mira; el rojo del escudo no debe robarle atención.',
    },
    zonas: [
      {
        id: 'zona-capa',
        nombre: 'Capa',
        material: 'tela',
        color: '#2f5d50',
        formas: [
          { vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.52, rx: 0.16, ry: 0.22 },
          { vista: 'trasera', tipo: 'elipse', cx: 0.5, cy: 0.52, rx: 0.16, ry: 0.22 },
        ],
      },
      {
        id: 'zona-escudo',
        nombre: 'Escudo',
        material: 'armadura',
        color: '#8c302a',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.30, cy: 0.50, rx: 0.09, ry: 0.13 }],
      },
      {
        id: 'zona-cara',
        nombre: 'Cara',
        material: 'piel',
        color: '#c49a7a',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.26, rx: 0.1, ry: 0.09 }],
      },
      {
        id: 'zona-casco',
        nombre: 'Casco',
        material: 'metal',
        color: '#9aa0a8',
        formas: [
          { vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.20, rx: 0.11, ry: 0.06 },
          { vista: 'trasera', tipo: 'elipse', cx: 0.5, cy: 0.20, rx: 0.11, ry: 0.06 },
        ],
      },
      {
        id: 'zona-arma',
        nombre: 'Arma',
        material: 'metal',
        color: '#9aa0a8',
        formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.70, cy: 0.48, rx: 0.045, ry: 0.2 }],
      },
      {
        id: 'zona-peana',
        nombre: 'Peana',
        material: 'peana',
        formas: [
          { vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.86, rx: 0.24, ry: 0.045 },
          { vista: 'trasera', tipo: 'elipse', cx: 0.5, cy: 0.86, rx: 0.24, ry: 0.045 },
        ],
      },
    ],
    mapa_luz: {
      nota: 'Luz cálida de tres cuartos desde la derecha. En la trasera, izquierda y derecha se invierten.',
      luces: [
        { vista: 'frontal', tipo: 'elipse', cx: 0.54, cy: 0.25, rx: 0.06, ry: 0.05 },
        { vista: 'frontal', tipo: 'elipse', cx: 0.58, cy: 0.40, rx: 0.05, ry: 0.05 },
        { vista: 'trasera', tipo: 'elipse', cx: 0.42, cy: 0.28, rx: 0.06, ry: 0.05 },
      ],
      sombras: [
        { vista: 'frontal', tipo: 'elipse', cx: 0.40, cy: 0.56, rx: 0.08, ry: 0.1 },
        { vista: 'trasera', tipo: 'elipse', cx: 0.60, cy: 0.56, rx: 0.08, ry: 0.1 },
      ],
    },
    avisos: [
      {
        falta: 'Un dorado para el borde del escudo',
        alternativa: 'Usa Acero y, encima, un lavado tierra muy diluido para calentar el metal.',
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
        como: 'Si es en spray, agita bien y aplica pasadas cortas a unos 20–30 cm, en un sitio ventilado. Si es a pincel, capas finas sin charcos.',
        para_que: 'Da agarre a las capas siguientes y unifica el color de partida.',
        error_tipico: 'Dejar zonas brillantes sin cubrir o charcos en los recovecos.',
        arreglo: 'Cuando seque, vuelve a imprimar solo la zona que haya quedado descubierta.',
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
        error_tipico: 'Cargar demasiado el pincel y dejar un charco mientras la pintura sigue húmeda.',
        arreglo: 'Con la pintura aún húmeda, retira el exceso con el pincel casi seco.',
        cuando_parar: 'Cuando el verde cubra sin transparentar el negro.',
      },
      {
        id: 'paso-escudo-base',
        fase: 'base',
        titulo: 'Base del escudo',
        zonas: ['zona-escudo'],
        pinturas: [{ partes: [{ pintura_id: 'demo-rojo', proporcion: 1 }] }],
        donde: 'Solo el escudo, sin pasar al brazo ni a la capa.',
        como: 'Dos capas finas de Rojo estandarte.',
        para_que: 'El rojo queda limitado al escudo y no compite con la cara.',
        error_tipico: 'Manchar la capa o el brazo con el rojo.',
        arreglo: 'Si aún está húmedo, limpia el exceso. Si ya cubrió, repinta el verde o la piel.',
        cuando_parar: 'Cuando el rojo sea opaco y el borde del escudo siga limpio.',
      },
      {
        id: 'paso-cara-base',
        fase: 'base',
        titulo: 'Base de la cara',
        zonas: ['zona-cara'],
        pinturas: [{ partes: [{ pintura_id: 'demo-piel', proporcion: 1 }] }],
        donde: 'Cara y orejas, sin entrar en el casco.',
        como: 'Una o dos capas finas de Piel media.',
        para_que: 'Deja la piel cubierta y con los rasgos visibles antes de sombrear.',
        error_tipico: 'Cubrir con una capa gruesa y tapar los rasgos.',
        arreglo: 'Si aún está húmeda, retira el exceso. Si ya tapó un rasgo, recupéralo con una línea fina de lavado cuando toque el foco.',
        cuando_parar: 'Cuando la piel cubra y ojos, nariz y boca sigan leyéndose.',
      },
      {
        id: 'paso-metal-base',
        fase: 'base',
        titulo: 'Base de arma y casco',
        zonas: ['zona-arma', 'zona-casco'],
        pinturas: [
          { partes: [{ pintura_id: 'demo-metal', proporcion: 1 }] },
          {
            partes: [{ pintura_id: 'demo-lavado', proporcion: 1 }],
            nota: 'Después de la base de Acero, un lavado tierra muy diluido en los recovecos.',
          },
        ],
        donde: 'Hoja del arma y casco, sin invadir la cara ni la capa.',
        como: 'Primero Acero en capa fina. Cuando seque, un lavado tierra en juntas y recovecos.',
        para_que: 'El metal queda asentado antes del pincel seco de los filos.',
        error_tipico: 'Dejar el lavado encharcado sobre toda la hoja.',
        arreglo: 'Si aún está húmedo, retira el exceso de las zonas que deben quedar claras.',
        cuando_parar: 'Cuando el metal cubra y el lavado solo oscurezca los huecos.',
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
              { pintura_id: 'demo-verde-base', proporcion: 1 },
              { pintura_id: 'demo-lavado', proporcion: 4 },
            ],
            resultado: '#3d4a32',
            nota: 'También puedes usar solo el lavado, sin mezclar.',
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
        pinturas: [
          {
            partes: [
              { pintura_id: 'demo-verde-base', proporcion: 1 },
              { pintura_id: 'demo-verde-luz', proporcion: 1 },
            ],
            resultado: '#4f7c5d',
          },
        ],
        donde: 'Crestas de los pliegues que miran a la luz.',
        como: 'Líneas finas con la mezcla 1:1, no manchas redondas.',
        para_que: 'Suaviza el salto entre el verde base y la luz.',
        error_tipico: 'Iluminar también el lado en sombra.',
        arreglo: 'Cubre esa luz indebida con el verde base.',
        cuando_parar: 'Cuando las crestas destaquen y el resto siga en tono medio.',
      },
      {
        id: 'paso-cara-foco',
        fase: 'foco',
        titulo: 'Foco de la cara',
        zonas: ['zona-cara'],
        resaltar: 'luces',
        pinturas: [
          { partes: [{ pintura_id: 'demo-lavado', proporcion: 1 }], nota: 'Lavado en los recovecos de ojos, nariz y boca.' },
          {
            partes: [
              { pintura_id: 'demo-piel', proporcion: 1 },
              { pintura_id: 'demo-hueso', proporcion: 1 },
            ],
            resultado: '#d5b695',
            nota: 'Luces de la frente, pómulos y nariz.',
          },
        ],
        donde: 'Recovecos de la cara y los puntos que miran a la luz.',
        como: 'Primero el lavado en las sombras pequeñas. Luego la mezcla de Piel media y Hueso en las luces.',
        para_que: 'La cara es el foco: tiene que leerse antes que el escudo.',
        error_tipico: 'Tapar los rasgos con una luz demasiado ancha.',
        arreglo: 'Recupera el rasgo con una línea fina de lavado.',
        cuando_parar: 'Cuando la cara se lea y el resto de la figura quede en segundo plano.',
      },
      {
        id: 'paso-metal-seco',
        fase: 'luces',
        titulo: 'Filos a pincel seco',
        zonas: ['zona-arma', 'zona-casco'],
        resaltar: 'luces',
        pinturas: [{ partes: [{ pintura_id: 'demo-metal', proporcion: 1 }] }],
        donde: 'Filos del arma y rebordes del casco.',
        como: 'Pincel casi seco, un trazo por arista, después de la base y el lavado.',
        para_que: 'Marca el metal sin cubrir el lavado de los recovecos.',
        error_tipico: 'Pasar el pincel seco por zonas de tela o piel.',
        arreglo: 'Repinta el color de la zona invadida.',
        cuando_parar: 'Cuando cada filo tenga una línea estrecha y el resto del metal siga en tono base.',
      },
      {
        id: 'paso-borde-escudo',
        fase: 'luces',
        titulo: 'Borde dorado del escudo',
        zonas: ['zona-escudo'],
        pinturas: [
          {
            partes: [],
            resultado: '#c4a15a',
            nota: 'Hace falta un dorado para el borde. Si no lo tienes, usa Acero y encima un lavado tierra muy diluido.',
          },
        ],
        donde: 'Solo el canto del escudo.',
        como: 'Una línea fina siguiendo el borde, sin entrar en el rojo.',
        para_que: 'Separa el escudo de la capa y cierra la silueta.',
        error_tipico: 'Pintar un borde grueso que se come el rojo.',
        arreglo: 'Recupera el rojo junto al borde y repite una línea más fina.',
        cuando_parar: 'Cuando el canto se lea continuo y el rojo siga limpio.',
      },
      {
        id: 'paso-peana',
        fase: 'peana',
        titulo: 'Peana en tono tierra',
        zonas: ['zona-peana'],
        pinturas: [{ partes: [{ pintura_id: 'demo-marron', proporcion: 1 }] }],
        donde: 'La superficie de la peana, sin manchar los pies.',
        como: 'Capa fina de Marrón tierra, un tono apagado.',
        para_que: 'Una peana discreta termina la figura y no distrae de la cara.',
        error_tipico: 'Usar un color vivo que compita con el escudo.',
        arreglo: 'Cubre el tono vivo con el marrón tierra.',
        cuando_parar: 'Cuando la superficie esté cubierta y los pies sigan limpios.',
      },
      {
        id: 'paso-peana-canto',
        fase: 'peana',
        titulo: 'Canto oscuro de la peana',
        zonas: ['zona-peana'],
        pinturas: [{ partes: [{ pintura_id: 'demo-imp-negra', proporcion: 1 }] }],
        donde: 'Solo el canto de la peana.',
        como: 'Pinta el borde al final, con la figura ya terminada.',
        para_que: 'El canto oscuro cierra la peana y la separa de la mesa.',
        error_tipico: 'Manchar los pies al pintar el borde.',
        arreglo: 'Retoca los pies con el color que corresponda.',
        cuando_parar: 'Cuando el canto esté cubierto y los pies limpios.',
      },
    ],
  };
}

export async function seedDemoPhotos(saveFoto) {
  const frontal = await makeFigureJpeg('Frontal de ejemplo', { back: false });
  const trasera = await makeFigureJpeg('Trasera de ejemplo', { back: true });
  const botes = await makeBottlesJpeg();
  await saveFoto('fotos/demo-frontal.jpg', frontal);
  await saveFoto('fotos/demo-trasera.jpg', trasera);
  await saveFoto('fotos/demo-botes.jpg', botes);
}

export function demoProyectoListo() {
  const creado = nowIso();
  return {
    schema_version: SCHEMA_VERSION,
    id: 'demo-proyecto-listo',
    nombre: 'Figura de práctica',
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
    nombre: 'Figura de práctica',
    fotos: { frontal: 'fotos/demo-frontal.jpg', trasera: 'fotos/demo-trasera.jpg' },
    esquema: {
      descripcion: 'Figura de práctica. Capa verde, escudo rojo y metal en arma y casco.',
      colores: [
        { rol: 'dominante', color: '#2f5d50', donde: 'Capa' },
        { rol: 'secundario', color: '#8c302a', donde: 'Escudo' },
        { rol: 'acento', color: '#c4a15a', donde: 'Borde del escudo' },
      ],
      pide_propuesta: false,
    },
    luz: { azimut: 45, elevacion: 45, atajo: 'tres_cuartos', temperatura: 'calida' },
    foco: { vista: 'frontal', punto: [0.5, 0.26] },
    notas: 'Figura de práctica, no pieza de vitrina. Luz cálida de tarde.',
  };
}
