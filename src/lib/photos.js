import { FOTO_BYTES_MAX, FOTO_LADO_MAX } from './contract.js';

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se ha podido leer la foto.'));
    };
    img.src = url;
  });
}

async function bitmapFromFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      try {
        return await createImageBitmap(file);
      } catch {
        /* fallback */
      }
    }
  }
  return loadImage(file);
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('No se ha podido comprimir la foto.'));
        else resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

export async function processPhoto(file) {
  const source = await bitmapFromFile(file);
  const srcW = source.width;
  const srcH = source.height;
  const maxSide = Math.max(srcW, srcH);
  const scale = maxSide > FOTO_LADO_MAX ? FOTO_LADO_MAX / maxSide : 1;
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  if (source.close) source.close();

  let quality = 0.86;
  let blob = await canvasToJpeg(canvas, quality);
  while (blob.size >= FOTO_BYTES_MAX && quality > 0.5) {
    quality -= 0.08;
    blob = await canvasToJpeg(canvas, quality);
  }
  if (blob.size >= FOTO_BYTES_MAX) {
    const shrink = Math.sqrt((FOTO_BYTES_MAX - 1024) / blob.size);
    canvas.width = Math.max(1, Math.round(width * shrink));
    canvas.height = Math.max(1, Math.round(height * shrink));
    const ctx2 = canvas.getContext('2d', { alpha: false });
    ctx2.fillStyle = '#ffffff';
    ctx2.fillRect(0, 0, canvas.width, canvas.height);
    const again = await bitmapFromFile(blob);
    ctx2.drawImage(again, 0, 0, canvas.width, canvas.height);
    if (again.close) again.close();
    blob = await canvasToJpeg(canvas, 0.72);
  }
  return blob;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function makePlaceholderJpeg(label, colors = ['#2f5d50', '#b5452a']) {
  return makeFigureJpeg(label, { back: String(label).toLowerCase().includes('trasera'), colors });
}

export async function makeBottlesJpeg() {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 500;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4efe6';
  ctx.fillRect(0, 0, 800, 500);
  ctx.fillStyle = '#d9cbb6';
  ctx.fillRect(0, 390, 800, 110);
  const bottles = [
    { x: 144, color: '#8c302a', label: 'Rojo' },
    { x: 320, color: '#c4a15a', label: 'Ocre' },
    { x: 496, color: '#2f5490', label: 'Azul' },
    { x: 656, color: '#6f9b6a', label: 'Hoja' },
  ];
  for (const bottle of bottles) {
    ctx.fillStyle = '#2a2c30';
    ctx.fillRect(bottle.x - 22, 118, 44, 36);
    ctx.fillStyle = bottle.color;
    ctx.fillRect(bottle.x - 36, 154, 72, 220);
    ctx.fillStyle = '#fffaf2';
    ctx.fillRect(bottle.x - 28, 230, 56, 54);
    ctx.fillStyle = '#241c16';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bottle.label, bottle.x, 262);
  }
  return canvasToJpeg(canvas, 0.86);
}

export async function makeFigureJpeg(label, { back = false, colors = ['#2f5d50', '#8c302a'] } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  const cape = colors[0] || '#2f5d50';
  const shield = colors[1] || '#8c302a';

  const sky = ctx.createLinearGradient(0, 0, 0, 640);
  sky.addColorStop(0, '#efe6d6');
  sky.addColorStop(1, '#d9cbb6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 480, 640);

  ctx.fillStyle = '#6b5344';
  ctx.fillRect(0, 548, 480, 92);
  ctx.fillStyle = '#5a4638';
  ctx.beginPath();
  ctx.ellipse(240, 552, 118, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = back ? '#24483e' : cape;
  ctx.beginPath();
  ctx.moveTo(168, 210);
  ctx.quadraticCurveTo(150, 340, 176, 500);
  ctx.lineTo(304, 500);
  ctx.quadraticCurveTo(330, 340, 312, 210);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = back ? '#3d4a42' : '#3f6b5c';
  ctx.fillRect(198, 300, 84, 150);
  ctx.fillStyle = '#2c3330';
  ctx.fillRect(206, 448, 28, 78);
  ctx.fillRect(246, 448, 28, 78);

  if (!back) {
    ctx.fillStyle = shield;
    ctx.beginPath();
    ctx.ellipse(142, 318, 38, 78, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c4a15a';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#b7bcc4';
    ctx.fillRect(328, 188, 14, 230);
    ctx.fillStyle = '#8d939c';
    ctx.beginPath();
    ctx.moveTo(322, 188);
    ctx.lineTo(348, 188);
    ctx.lineTo(335, 158);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#6a543c';
    ctx.fillRect(292, 250, 46, 90);
  }

  ctx.fillStyle = '#c49a7a';
  ctx.beginPath();
  ctx.ellipse(240, 168, 42, 48, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8d939c';
  ctx.beginPath();
  ctx.ellipse(240, 142, 50, 34, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(190, 142, 100, 16);

  ctx.fillStyle = 'rgba(31,36,48,0.55)';
  ctx.font = '22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 240, 48);
  return canvasToJpeg(canvas, 0.86);
}
