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
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d8d0c4';
  ctx.fillRect(0, 0, 480, 640);
  ctx.fillStyle = '#5c4a3a';
  ctx.fillRect(0, 530, 480, 110);
  ctx.fillStyle = colors[0];
  ctx.beginPath();
  ctx.ellipse(240, 545, 120, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors[1];
  ctx.fillRect(175, 250, 130, 250);
  ctx.beginPath();
  ctx.arc(240, 210, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4efe6';
  ctx.font = '28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 240, 80);
  return canvasToJpeg(canvas, 0.82);
}
