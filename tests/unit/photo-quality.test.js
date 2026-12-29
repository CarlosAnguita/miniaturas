import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALISIS_LADO,
  LAPLACIANO_VAR_MIN,
  LUMINANCIA_OSCURA,
  analyzeImageData,
  laplacianVariance,
  meanLuminance,
  toGrayscale,
} from '../../src/lib/photo-quality.js';

function makeImage(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

function checker(size = 8) {
  return (x, y) => {
    const on = (Math.floor(x / size) + Math.floor(y / size)) % 2 === 0;
    const v = on ? 230 : 30;
    return [v, v, v];
  };
}

test('el análisis se calibra sobre un lado largo de unos 1000 px', () => {
  assert.equal(ANALISIS_LADO, 1000);
});

test('una imagen muy oscura se detecta por luminancia media baja', () => {
  const img = makeImage(64, 64, () => [18, 16, 14]);
  const lum = meanLuminance(img.data, img.width, img.height);
  assert.ok(lum < LUMINANCIA_OSCURA, `luminancia ${lum}`);
  const result = analyzeImageData(img);
  assert.equal(result.dark, true);
  assert.ok(result.warnings.some((w) => /oscura/i.test(w)));
});

test('una imagen bien iluminada no se marca como oscura', () => {
  const img = makeImage(64, 64, checker(8));
  const result = analyzeImageData(img);
  assert.equal(result.dark, false);
  assert.ok(result.luminance > LUMINANCIA_OSCURA);
});

test('un damero nítido tiene varianza del Laplaciano alta', () => {
  const img = makeImage(80, 80, checker(4));
  const gray = toGrayscale(img.data, img.width, img.height);
  const variance = laplacianVariance(gray, img.width, img.height);
  assert.ok(variance > LAPLACIANO_VAR_MIN, `varianza nítida ${variance}`);
  const result = analyzeImageData(img);
  assert.equal(result.blurry, false);
});

test('una figura nítida sobre fondo liso no se marca borrosa', () => {
  const img = makeImage(240, 320, (x, y) => {
    const inFigure = x > 90 && x < 150 && y > 40 && y < 280;
    if (!inFigure) return [214, 206, 190];
    const edge = x === 91 || x === 149 || y === 41 || y === 279 || (y > 70 && y < 78);
    return edge ? [30, 28, 24] : [70, 96, 82];
  });
  const result = analyzeImageData(img);
  assert.equal(result.blurry, false, `nitidez ${result.variance}`);
});

test('la misma figura desenfocada sí se marca borrosa', () => {
  const sharp = makeImage(240, 320, (x, y) => {
    const inFigure = x > 90 && x < 150 && y > 40 && y < 280;
    if (!inFigure) return [214, 206, 190];
    const edge = x === 91 || x === 149 || y === 41 || y === 279;
    return edge ? [30, 28, 24] : [70, 96, 82];
  });
  const blur = makeImage(240, 320, (x, y) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let dy = -6; dy <= 6; dy += 1) {
      for (let dx = -6; dx <= 6; dx += 1) {
        const xx = Math.min(239, Math.max(0, x + dx));
        const yy = Math.min(319, Math.max(0, y + dy));
        const i = (yy * 240 + xx) * 4;
        r += sharp.data[i];
        g += sharp.data[i + 1];
        b += sharp.data[i + 2];
        n += 1;
      }
    }
    return [r / n, g / n, b / n];
  });
  const result = analyzeImageData(blur);
  assert.equal(result.blurry, true, `nitidez ${result.variance}`);
});

test('una imagen lisa o muy suave se detecta como borrosa', () => {
  const img = makeImage(80, 80, (x) => {
    const v = 120 + Math.round(8 * Math.sin(x / 18));
    return [v, v, v];
  });
  const gray = toGrayscale(img.data, img.width, img.height);
  const variance = laplacianVariance(gray, img.width, img.height);
  assert.ok(variance < LAPLACIANO_VAR_MIN, `varianza borrosa ${variance}`);
  const result = analyzeImageData(img);
  assert.equal(result.blurry, true);
  assert.ok(result.warnings.some((w) => /borrosa/i.test(w)));
});

test('el aviso de calidad no impide usar la foto: solo informa', () => {
  const img = makeImage(48, 48, () => [12, 12, 12]);
  const result = analyzeImageData(img);
  assert.equal(result.dark, true);
  assert.equal(result.blurry, true);
  assert.equal(result.warnings.length, 2);
});
