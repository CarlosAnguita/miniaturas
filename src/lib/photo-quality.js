/** Lado largo al que se escala la imagen antes de medir nitidez y luz. */
export const ANALISIS_LADO = 1000;

/** Luminancia media (0–255) por debajo de la cual la foto se considera muy oscura. */
export const LUMINANCIA_OSCURA = 42;

/**
 * Umbral conservador de nitidez por bloques en la zona central.
 * Una figura nítida sobre fondo liso puede tener varianza global baja;
 * se usan los bloques más nítidos del centro, calibrado a ~1000 px.
 */
export const LAPLACIANO_VAR_MIN = 55;

export function toGrayscale(data, width, height) {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
  }
  return gray;
}

export function meanLuminance(data, width, height) {
  const n = width * height;
  if (!n) return 0;
  let sum = 0;
  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    sum += 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
  }
  return sum / n;
}

export function laplacianVariance(gray, width, height) {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const v = -4 * gray[i] + gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width];
      sum += v;
      sumSq += v * v;
      n += 1;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

function blockVariance(gray, width, x0, y0, x1, y1) {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  const left = Math.max(1, x0);
  const top = Math.max(1, y0);
  const right = Math.min(width - 2, x1);
  const height = gray.length / width;
  const bottom = Math.min(height - 2, y1);
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const i = y * width + x;
      const v = -4 * gray[i] + gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width];
      sum += v;
      sumSq += v * v;
      n += 1;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** Nitidez de la zona central: media de los bloques más nítidos. */
export function sharpnessScore(gray, width, height) {
  const x0 = Math.floor(width * 0.18);
  const x1 = Math.ceil(width * 0.82);
  const y0 = Math.floor(height * 0.12);
  const y1 = Math.ceil(height * 0.88);
  const cols = 4;
  const rows = 6;
  const bw = Math.max(8, Math.floor((x1 - x0) / cols));
  const bh = Math.max(8, Math.floor((y1 - y0) / rows));
  const scores = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const bx0 = x0 + col * bw;
      const by0 = y0 + row * bh;
      scores.push(blockVariance(gray, width, bx0, by0, bx0 + bw, by0 + bh));
    }
  }
  scores.sort((a, b) => b - a);
  const top = scores.slice(0, Math.max(3, Math.ceil(scores.length * 0.25)));
  if (!top.length) return laplacianVariance(gray, width, height);
  return top.reduce((a, b) => a + b, 0) / top.length;
}

export function analyzeImageData(imageData) {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  const luminance = meanLuminance(data, width, height);
  const gray = toGrayscale(data, width, height);
  const variance = sharpnessScore(gray, width, height);
  const dark = luminance < LUMINANCIA_OSCURA;
  const blurry = variance < LAPLACIANO_VAR_MIN;
  const warnings = [];
  if (dark) warnings.push('La foto está muy oscura. Prueba con más luz, sin flash.');
  if (blurry) warnings.push('La foto parece borrosa. Sujeta el móvil y espera a que enfoque.');
  return { dark, blurry, luminance, variance, warnings };
}

function scaleSize(srcW, srcH, longSide = ANALISIS_LADO) {
  const maxSide = Math.max(srcW, srcH);
  const scale = maxSide > longSide ? longSide / maxSide : 1;
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export async function analyzePhotoBlob(blob) {
  const bitmap = typeof createImageBitmap === 'function'
    ? await createImageBitmap(blob)
    : await loadHtmlImage(blob);
  const { width, height } = scaleSize(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  ctx.drawImage(bitmap, 0, 0, width, height);
  if (bitmap.close) bitmap.close();
  return analyzeImageData(ctx.getImageData(0, 0, width, height));
}

function loadHtmlImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se ha podido analizar la foto.'));
    };
    img.src = url;
  });
}
