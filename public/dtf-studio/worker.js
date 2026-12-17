'use strict';

const DPI = 300;
const MAX_PNG_DIMENSION = 0x7fffffff;
let source = null;
let sourceId = 0;
let proxy = null;
let background = null;
let backgroundMask = null;
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const rgb = hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      sourceId = data.id;
      const bitmap = await createImageBitmap(data.file);
      if (data.id !== sourceId) return bitmap.close();
      if (!bitmap.width || !bitmap.height) {
        bitmap.close();
        throw new Error('The browser could not decode this artwork.');
      }
      source?.close();
      source = bitmap;
      proxy = sourceProxy(bitmap);
      background = findBackground(proxy);
      backgroundMask = null;
      self.postMessage({ type: 'loaded', id: data.id, width: bitmap.width, height: bitmap.height, background });
      return;
    }
    if (!source || data.sourceId !== sourceId) throw new Error('Open artwork first.');
    if (![data.width, data.height].every(size => Number.isInteger(size) && size >= 1 && size <= MAX_PNG_DIMENSION)) {
      throw new Error('These dimensions exceed the PNG format range.');
    }
    if (data.type === 'preview') {
      const canvas = renderPreview(data);
      const comparison = data.comparison ? renderPreview({ ...data, ...data.comparison }).transferToImageBitmap() : null;
      const bitmap = canvas.transferToImageBitmap();
      self.postMessage({ type: 'preview', id: data.id, sourceId, bounds: data.bounds, bitmap, comparison },
        comparison ? [bitmap, comparison] : [bitmap]);
    } else {
      const blob = await renderPng(data);
      self.postMessage({ type: 'output', id: data.id, blob });
    }
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id, operation: data.type, message: error.message || 'Unable to process the artwork.' });
  }
};

function sourceProxy(image) {
  const scale = Math.min(1, 720 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

function findBackground({ width, height, data }) {
  const bins = new Map();
  let samples = 0;
  function collect(x, y) {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 240) return;
    samples++;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const bin = bins.get(key) || [0, 0, 0, 0];
    bin[0]++;
    for (let c = 0; c < 3; c++) bin[c + 1] += data[i + c];
    bins.set(key, bin);
  }
  for (let x = 0; x < width; x++) {
    collect(x, 0);
    collect(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    collect(0, y);
    collect(width - 1, y);
  }
  let best = [0];
  for (const bin of bins.values()) if (bin[0] > best[0]) best = bin;
  if (samples < 12 || best[0] / samples < 0.32 || samples < (width + height) * 0.6) return null;
  return '#' + best.slice(1).map(value => Math.round(value / best[0]).toString(16).padStart(2, '0')).join('');
}

function getBackgroundMask(tolerance, includeInterior) {
  if (!background) return null;
  if (backgroundMask?.tolerance === tolerance && backgroundMask.includeInterior === includeInterior) return backgroundMask.mask;
  const { width, height, data } = proxy;
  const [red, green, blue] = rgb(background);
  const mask = new Uint8Array(width * height);
  const eligible = i => {
    const p = i * 4;
    return data[p + 3] <= 8 || Math.max(Math.abs(data[p] - red), Math.abs(data[p + 1] - green), Math.abs(data[p + 2] - blue)) <= tolerance;
  };
  if (includeInterior) {
    for (let i = 0; i < mask.length; i++) if (eligible(i)) mask[i] = 1;
  } else {
    const queue = new Uint32Array(mask.length);
    let next = 0;
    function seed(i) {
      if (!mask[i] && eligible(i)) {
        mask[i] = 1;
        queue[next++] = i;
      }
    }
    for (let x = 0; x < width; x++) {
      seed(x);
      seed((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      seed(y * width);
      seed(y * width + width - 1);
    }
    for (let i = 0; i < next; i++) {
      const p = queue[i], x = p % width;
      if (x) seed(p - 1);
      if (x < width - 1) seed(p + 1);
      if (p >= width) seed(p - width);
      if (p < mask.length - width) seed(p + width);
    }
  }
  backgroundMask = { tolerance, includeInterior, mask };
  return mask;
}

function distanceFrom(coverage, width, height, radius, solid) {
  const distance = new Uint8Array(coverage.length);
  for (let i = 0; i < distance.length; i++) {
    const isSeed = solid ? coverage[i] >= 0.995 : coverage[i] <= 0;
    distance[i] = isSeed ? 0 : radius + 1;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (x) distance[i] = Math.min(distance[i], distance[i - 1] + 1);
    if (y) {
      distance[i] = Math.min(distance[i], distance[i - width] + 1);
      if (x) distance[i] = Math.min(distance[i], distance[i - width - 1] + 1);
      if (x + 1 < width) distance[i] = Math.min(distance[i], distance[i - width + 1] + 1);
    }
  }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x;
    if (x + 1 < width) distance[i] = Math.min(distance[i], distance[i + 1] + 1);
    if (y + 1 < height) {
      distance[i] = Math.min(distance[i], distance[i + width] + 1);
      if (x) distance[i] = Math.min(distance[i], distance[i + width - 1] + 1);
      if (x + 1 < width) distance[i] = Math.min(distance[i], distance[i + width + 1] + 1);
    }
  }
  return distance;
}

const cell = value => value - Math.floor(value) - 0.5;
const alternate = (x, y) => (Math.floor(x) + Math.floor(y)) & 1;
const decorativeScores = {
  ring: (u, v) => Math.abs(Math.hypot(cell(u), cell(v)) - 0.31),
  cross: (u, v) => {
    const x = Math.abs(cell(u)), y = Math.abs(cell(v));
    return Math.min(x, y) + 0.32 * Math.max(x, y);
  },
  dash: (u, v) => Math.max(0.65 * Math.abs(cell(u)), 1.5 * Math.abs(cell(v))),
  checker: (u, v) => 0.42 * alternate(u, v) + 0.7 * Math.max(Math.abs(cell(u)), Math.abs(cell(v))),
  brick: (u, v) => Math.max(0.8 * Math.abs(cell(u + (Math.floor(v) & 1) * 0.5)), 1.4 * Math.abs(cell(v))),
  honey: (u, v) => {
    const row = Math.floor(v + 0.5);
    const distance = r => Math.hypot(cell(u - (r & 1) * 0.5 + 0.5), (v - r) * 0.866);
    return Math.min(distance(row), distance(row + (v < row ? -1 : 1)));
  },
  weave: (u, v) => {
    const x = Math.abs(cell(u)), y = Math.abs(cell(v));
    return alternate(u, v) ? Math.max(x * 1.65, y * 0.72) : Math.max(y * 1.65, x * 0.72);
  },
  chevron: (u, v) => Math.abs(cell(v + Math.abs(cell(u)) * 0.85)),
  scallop: (u, v) => Math.abs(Math.hypot(cell(u), cell(v) + 0.45) - 0.57),
  basket: (u, v) => alternate(u, v) ? Math.abs(cell(u * 3)) : Math.abs(cell(v * 3)),
  pinwheel: (u, v) => {
    const x = cell(u), y = cell(v), radius = Math.hypot(x, y);
    return radius + 0.2 * (1 + Math.cos(4 * Math.atan2(y, x) + radius * 9));
  },
  grain: (u, v) => {
    const key = Math.imul(Math.floor(u * 4) & 7, 0x9e3779b1) ^ Math.imul(Math.floor(v * 4) & 7, 0x85ebca6b);
    const mixed = Math.imul(key ^ (key >>> 15), 0xc2b2ae35) >>> 0;
    return mixed / 0x100000000 + 0.2 * Math.hypot(cell(u * 4), cell(v * 4));
  },
  star: (u, v) => {
    const x = Math.abs(cell(u)), y = Math.abs(cell(v));
    return Math.max(x, y) + 1.6 * Math.min(x, y);
  },
};
const decorativeScreens = new Map();

function decorativeScreen(shape) {
  if (decorativeScreens.has(shape)) return decorativeScreens.get(shape);
  const score = decorativeScores[shape];
  const histogram = new Uint32Array(1024);
  // Rank each repeating motif by its occupied area so a tone maps to ink coverage.
  const bin = (u, v) => Math.min(1023, Math.floor(score(u, v) * 512));
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    histogram[bin((x + 0.5) / 64, (y + 0.5) / 64)]++;
  }
  const ranks = new Float32Array(histogram.length);
  let area = 0;
  for (let i = 0; i < ranks.length; i++) {
    ranks[i] = (area + histogram[i] / 2) / (128 * 128);
    area += histogram[i];
  }
  const screen = (u, v) => ranks[bin(u, v)];
  decorativeScreens.set(shape, screen);
  return screen;
}

function spotFunction(shape, clustered) {
  if (Object.hasOwn(decorativeScores, shape)) return decorativeScreen(shape);
  if (clustered && ['round', 'ellipse', 'square'].includes(shape)) {
    return (u, v) => {
      const x = cell(u), y = cell(v);
      const ellipse = shape === 'ellipse';
      if (shape === 'square') return 0.5 - 0.25 * (Math.cos(x * 2 * Math.PI) + Math.cos(y * 2 * Math.PI));
      return clamp(1 - Math.cos(x * Math.PI * (ellipse ? 1.45 : 1)) * Math.cos(y * Math.PI * (ellipse ? 0.7 : 1)));
    };
  }
  if (shape === 'line') return (u, v) => Math.abs(cell(v)) * 2;
  if (shape === 'waveLine') return (u, v) => Math.abs(cell(v + Math.sin(u * Math.PI) * 0.23)) * 2;
  if (shape === 'square') return (u, v) => Math.pow(2 * Math.max(Math.abs(cell(u)), Math.abs(cell(v))), 2);
  if (shape === 'diamond') return (u, v) => {
    const d = Math.abs(cell(u)) + Math.abs(cell(v));
    return d <= 0.5 ? 2 * d * d : 1 - 2 * Math.pow(1 - d, 2);
  };
  const rank = (x, y) => {
    const r = x * x + y * y;
    if (r <= 0.25) return Math.PI * r;
    const segment = r * Math.acos(0.5 / Math.sqrt(r)) - 0.5 * Math.sqrt(r - 0.25);
    return Math.PI * r - 4 * segment;
  };
  if (shape === 'perforated') return (u, v) => 1 - rank(cell(u), cell(v));
  if (shape === 'waveDot') return (u, v) => rank(cell(u + Math.sin(v * Math.PI) * 0.27), cell(v + Math.sin(u * Math.PI) * 0.13));
  if (shape === 'ellipse') return (u, v) => {
    const x = Math.abs(cell(u)) * 1.30, y = Math.abs(cell(v)) / 1.30;
    return clamp(Math.PI * (x * x + y * y));
  };
  return (u, v) => rank(cell(u), cell(v));
}

function levelTable(settings) {
  const black = settings['level-black'] ?? 0;
  const white = settings['level-white'] ?? 255;
  const gamma = settings['level-gamma'] ?? 1;
  if (!Number.isInteger(black) || !Number.isInteger(white) || black < 0 || white > 255 || black >= white ||
      !Number.isFinite(gamma) || gamma < 0.2 || gamma > 3) throw new Error('Check the input levels.');
  if (black === 0 && white === 255 && gamma === 1) return null;
  return Uint8Array.from({ length: 256 }, (_, value) =>
    Math.round(255 * Math.pow(clamp((value - black) / (white - black)), 1 / gamma)));
}

function preserveResampledEdges(smooth, nearest) {
  for (let i = 0; i < smooth.length; i += 4) {
    const a = smooth[i + 3], b = nearest[i + 3];
    if (a === b && smooth[i] === nearest[i] && smooth[i + 1] === nearest[i + 1] && smooth[i + 2] === nearest[i + 2]) continue;
    const difference = Math.max(Math.abs(a - b),
      Math.abs(smooth[i] * a - nearest[i] * b) / 255,
      Math.abs(smooth[i + 1] * a - nearest[i + 1] * b) / 255,
      Math.abs(smooth[i + 2] * a - nearest[i + 2] * b) / 255);
    // Favor the source pixel where interpolation softened a hard edge. Blend in premultiplied color to protect transparency.
    const weight = clamp((difference - 8) / 28);
    if (!weight) continue;
    const nearestAlpha = b * weight;
    const alpha = a * (1 - weight) + nearestAlpha;
    const colorWeight = alpha > 0 ? nearestAlpha / alpha : 0;
    for (let c = 0; c < 3; c++) smooth[i + c] += (nearest[i + c] - smooth[i + c]) * colorWeight;
    smooth[i + 3] = alpha;
  }
}

function* renderStrips({ type, width, height, bounds, scale, settings, strokes, sharpEdges }, outW, outH) {
  const strip = new OffscreenCanvas(outW, 1);
  const ctx = strip.getContext('2d', { willReadFrequently: true });
  const brushCanvas = strokes.length ? new OffscreenCanvas(outW, 1) : null;
  const brushContext = brushCanvas?.getContext('2d', { willReadFrequently: true });
  if (!ctx || (brushCanvas && !brushContext)) throw new Error('The browser could not render a row at this width.');
  const blackInk = settings['ink-mode'] === 'black';
  const levels = levelTable(settings);
  const [red, green, blue] = rgb(settings.knockout);
  const deleted = settings.deleted.map(rgb);
  const tolerance = settings.tolerance * 2.55;
  const mask = settings.removeBackground ? getBackgroundMask(tolerance, settings.removeInterior) : null;
  const detected = mask ? rgb(background) : null;
  // Reserve solid coverage for colors far from the garment at the default reach.
  const fade = Math.max(0.002, settings.reach * 0.009);
  const minimumDot = settings.minimumDot / 100;
  const weight = settings.dotWeight / 100;
  const restore = blackInk ? 0 : settings.restore / 100;
  const keep = Math.round(settings.keep * scale);
  const shrink = Math.round(settings.shrink * scale);
  const halo = Math.max(keep, shrink) + 1;
  const period = DPI / settings.lpi;
  const angle = settings.angle * Math.PI / 180;
  const sin = Math.sin(angle) / period, cos = Math.cos(angle) / period;
  const threshold = spotFunction(settings.pattern, settings.clustered);
  const brushPaths = strokes.map(stroke => {
    const path = new Path2D();
    const [x, y] = stroke.points[0];
    path.moveTo(x * width, y * height);
    for (const [px, py] of stroke.points) path.lineTo(px * width, py * height);
    return { path, x: x * width, y: y * height, diameter: stroke.size * DPI,
      dot: stroke.points.length === 1, color: stroke.mode === 'solid' ? '#ff0000' : '#0000ff' };
  });
  let visibleInk = false;
  const preserveEdges = sharpEdges && width * scale >= source.width && height * scale >= source.height;

  // Shorter strips keep temporary buffers small as output width increases.
  const rowsPerStrip = Math.max(1, Math.min(96, Math.floor(1_000_000 / outW)));
  for (let top = 0; top < outH; top += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, outH - top);
    const stripH = rows + halo * 2;
    strip.height = stripH;
    ctx.resetTransform();
    ctx.clearRect(0, 0, outW, stripH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale - top + halo);
    ctx.drawImage(source, 0, 0, width, height);
    const image = ctx.getImageData(0, 0, outW, stripH);
    const pixels = image.data;
    if (preserveEdges) {
      ctx.save();
      ctx.resetTransform();
      ctx.clearRect(0, 0, outW, stripH);
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0, width, height);
      preserveResampledEdges(pixels, ctx.getImageData(0, 0, outW, stripH).data);
    }
    const coverage = new Float32Array(outW * stripH);
    let brushMask;
    if (brushContext) {
      brushCanvas.height = stripH;
      brushContext.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale - top + halo);
      brushContext.lineCap = 'round';
      brushContext.lineJoin = 'round';
      for (const brush of brushPaths) {
        brushContext.fillStyle = brushContext.strokeStyle = brush.color;
        if (brush.dot) {
          brushContext.beginPath();
          brushContext.arc(brush.x, brush.y, brush.diameter / 2, 0, Math.PI * 2);
          brushContext.fill();
        } else {
          brushContext.lineWidth = brush.diameter;
          brushContext.stroke(brush.path);
        }
      }
      brushMask = brushContext.getImageData(0, 0, outW, stripH).data;
    }
    for (let y = 0; y < stripH; y++) {
      const py = bounds.y + (top + y - halo + 0.5) / scale;
      const my = clamp(Math.floor(py / height * proxy.height), 0, proxy.height - 1) * proxy.width;
      for (let x = 0; x < outW; x++) {
        const p = y * outW + x, i = p * 4, a = pixels[i + 3] / 255;
        if (!a || (settings.alpha === 'cut' && a < 0.5)) continue;
        if (brushMask && brushMask[i + 3] >= 128) {
          if (brushMask[i] > brushMask[i + 2] && a >= 0.5) {
            coverage[p] = 1;
            if (blackInk) pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
          }
          continue;
        }
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        if (deleted.some(([dr, dg, db]) => Math.max(Math.abs(r - dr), Math.abs(g - dg), Math.abs(b - db)) <= tolerance)) continue;
        const px = bounds.x + (x + 0.5) / scale;
        const mx = clamp(Math.floor(px / width * proxy.width), 0, proxy.width - 1);
        if (mask && mask[my + mx] && Math.max(Math.abs(r - detected[0]), Math.abs(g - detected[1]), Math.abs(b - detected[2])) <= tolerance) continue;
        const rr = levels ? levels[r] : r, gg = levels ? levels[g] : g, bb = levels ? levels[b] : b;
        const distance = blackInk ? 1 - (0.2126 * rr + 0.7152 * gg + 0.0722 * bb) / 255
          : Math.max(Math.abs(rr - red), Math.abs(gg - green), Math.abs(bb - blue)) / 255;
        const tone = clamp(distance / fade);
        const alpha = settings.alpha === 'cut' ? 1 : a;
        const density = tone * tone * (3 - 2 * tone) * alpha;
        coverage[p] = clamp(density + weight * density * (1 - density) * 4);
        pixels[i] = blackInk ? 0 : rr;
        pixels[i + 1] = blackInk ? 0 : gg;
        pixels[i + 2] = blackInk ? 0 : bb;
      }
    }

    const outerDistance = shrink ? distanceFrom(coverage, outW, stripH, shrink, false) : null;
    const innerDistance = keep ? distanceFrom(coverage, outW, stripH, keep, true) : null;
    for (let y = halo; y < rows + halo; y++) {
      const py = bounds.y + (top + y - halo + 0.5) / scale;
      for (let x = 0; x < outW; x++) {
        const p = y * outW + x, i = p * 4, density = coverage[p];
        const px = bounds.x + (x + 0.5) / scale;
        if (density === 1 && brushMask && brushMask[i + 3] >= 128 && brushMask[i] > brushMask[i + 2]) {
          pixels[i + 3] = 255;
          visibleInk = true;
          continue;
        }
        if (!density || (outerDistance && outerDistance[p] <= shrink)) {
          pixels[i + 3] = 0;
          continue;
        }
        const edgeSupport = innerDistance && innerDistance[p] <= keep && density >= 0.12;
        const solid = density >= 1 - minimumDot || edgeSupport;
        if (!solid && (density < minimumDot || density <= threshold(px * cos + py * sin, py * cos - px * sin))) {
          pixels[i + 3] = 0;
          continue;
        }
        if (restore && density < 0.995) {
          const base = Math.max(0.15, density);
          const mix = (value, shirt) => value + (clamp((value - (1 - base) * shirt) / base, 0, 255) - value) * restore;
          pixels[i] = mix(pixels[i], red);
          pixels[i + 1] = mix(pixels[i + 1], green);
          pixels[i + 2] = mix(pixels[i + 2], blue);
        }
        pixels[i + 3] = 255;
        visibleInk = true;
      }
    }
    yield { image, top, halo, rows };
  }
  if (type === 'output' && !visibleInk && scale === 1 && bounds.w === width && bounds.h === height) {
    throw new Error('No artwork remains. Reduce the fade or cleanup settings.');
  }
}

function renderPreview(data) {
  const width = Math.max(1, Math.round(data.bounds.w * data.scale));
  const height = Math.max(1, Math.round(data.bounds.h * data.scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser could not allocate the preview canvas.');
  for (const { image, top, halo, rows } of renderStrips(data, width, height)) {
    context.putImageData(image, 0, top - halo, 0, halo, width, rows);
  }
  return canvas;
}

const pngCrcTable = Uint32Array.from({ length: 256 }, (_, crc) => {
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

function pngChunk(type, bytes = new Uint8Array()) {
  const chunk = new Uint8Array(bytes.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, bytes.length);
  chunk.set(Array.from(type, letter => letter.charCodeAt(0)), 4);
  chunk.set(bytes, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < chunk.length - 4; i++) crc = (crc >>> 8) ^ pngCrcTable[(crc ^ chunk[i]) & 255];
  view.setUint32(chunk.length - 4, crc ^ 0xffffffff);
  return chunk;
}

function pngScanlines({ image, halo, rows }) {
  const rowBytes = image.width * 4;
  const result = new Uint8Array(rows * (rowBytes + 1));
  const pixels = image.data;
  let dest = 0;
  for (let y = halo; y < halo + rows; y++) {
    result[dest++] = 1; // PNG Sub filter: subtract the previous pixel in this row.
    let red = 0, green = 0, blue = 0, alpha = 0;
    for (let i = y * rowBytes, end = i + rowBytes; i < end; i += 4) {
      const a = pixels[i + 3];
      const r = a ? pixels[i] : 0, g = a ? pixels[i + 1] : 0, b = a ? pixels[i + 2] : 0;
      result[dest++] = r - red;
      result[dest++] = g - green;
      result[dest++] = b - blue;
      result[dest++] = a - alpha;
      red = r; green = g; blue = b; alpha = a;
    }
  }
  return result;
}

async function renderPng(data) {
  const { width, height } = data;
  const header = new Uint8Array(13);
  const dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, width);
  dimensions.setUint32(4, height);
  header.set([8, 6], 8); // 8-bit RGBA.
  const density = new Uint8Array(9);
  const resolution = new DataView(density.buffer);
  resolution.setUint32(0, Math.round(DPI / 0.0254));
  resolution.setUint32(4, Math.round(DPI / 0.0254));
  density[8] = 1;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), pngChunk('IHDR', header), pngChunk('pHYs', density)];
  const strips = renderStrips(data, width, height);
  const scanlines = new ReadableStream({
    pull(controller) {
      const strip = strips.next();
      if (strip.done) controller.close();
      else controller.enqueue(pngScanlines(strip.value));
    }
  });
  for await (const bytes of scanlines.pipeThrough(new CompressionStream('deflate'))) parts.push(pngChunk('IDAT', bytes));
  parts.push(pngChunk('IEND'));
  return new Blob(parts, { type: 'image/png' });
}
