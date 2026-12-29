/** Lado largo al que se escala la imagen antes de medir nitidez y luz. */
export const ANALISIS_LADO = 1000;

/** Luminancia media (0–255) por debajo de la cual la foto se considera muy oscura. */
export const LUMINANCIA_OSCURA = 42;

/**
 * Varianza del Laplaciano por debajo de la cual la foto se considera borrosa.
 * Calibrado sobre el lado largo de ~1000 px: una foto nítida de miniatura
 * suele superar varios cientos; un desenfoque fuerte queda por debajo.
 */
export const LAPLACIANO_VAR_MIN = 90;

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

export function analyzeImageData(imageData) {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  const luminance = meanLuminance(data, width, height);
  const gray = toGrayscale(data, width, height);
  const variance = laplacianVariance(gray, width, height);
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
