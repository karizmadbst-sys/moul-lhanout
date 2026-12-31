import * as THREE from 'three';

export interface PbrMapPair {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  displacementMap: THREE.CanvasTexture;
}

const mapCache = new Map<string, PbrMapPair>();

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function makeDataCanvasTexture(
  size: number,
  fill: (ctx: CanvasRenderingContext2D, data: ImageData) => void,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  fill(ctx, img);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  // Linear data texture (NoColorSpace) for accurate PBR normal/roughness evaluation
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalFromHeight(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  return makeDataCanvasTexture(
    size,
    (_ctx, img) => {
      const d = img.data;
      const at = (x: number, y: number) =>
        heights[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx =
            (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) -
            (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
          const dy =
            (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) -
            (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
          let nx = -dx * strength;
          let ny = dy * strength;
          let nz = 1.0;
          const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx *= invLen;
          ny *= invLen;
          nz *= invLen;
          const idx = (y * size + x) * 4;
          d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
          d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
          d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
          d[idx + 3] = 255;
        }
      }
    },
    repeatX,
    repeatY,
  );
}

function buildRoughnessFromField(
  roughness: Float32Array,
  size: number,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  return makeDataCanvasTexture(
    size,
    (_ctx, img) => {
      const d = img.data;
      for (let i = 0; i < size * size; i++) {
        const v = Math.round(Math.max(0, Math.min(1, roughness[i])) * 255);
        const idx = i * 4;
        d[idx] = v;
        d[idx + 1] = v;
        d[idx + 2] = v;
        d[idx + 3] = 255;
      }
    },
    repeatX,
    repeatY,
  );
}

function cloneRepeat(pair: PbrMapPair, rx: number, ry: number): PbrMapPair {
  if (rx === 1 && ry === 1) return pair;
  const n = pair.normalMap.clone();
  n.repeat.set(rx, ry);
  n.needsUpdate = true;
  const r = pair.roughnessMap.clone();
  r.repeat.set(rx, ry);
  r.needsUpdate = true;
  const disp = pair.displacementMap.clone();
  disp.repeat.set(rx, ry);
  disp.needsUpdate = true;
  const key = `__clone_${Math.random()}`;
  const out = { normalMap: n, roughnessMap: r, displacementMap: disp };
  mapCache.set(key, out);
  return out;
}

export function getPbrMaps(
  kind:
    | 'terrazzo'
    | 'zellij'
    | 'plaster'
    | 'wood'
    | 'shutter'
    | 'marble'
    | 'asphalt'
    | 'sidewalk'
    | 'stone'
    | 'bark',
  repeatX = 1,
  repeatY = 1,
): PbrMapPair {
  const cached = mapCache.get(kind);
  if (cached) return cloneRepeat(cached, repeatX, repeatY);

  const size = 128;
  const h = new Float32Array(size * size);
  const r = new Float32Array(size * size);
  let strength = 2.0;

  if (kind === 'terrazzo') {
    strength = 1.8;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        // Subtle 2x2 floor slab joint
        const gx = Math.abs(((u * 2) % 1) - 0.5);
        const gy = Math.abs(((v * 2) % 1) - 0.5);
        const isGrout = gx > 0.482 || gy > 0.482;
        const fine = tileableValueNoise(u * 12, v * 12, 12, 3);
        const chip = tileableValueNoise(u * 24, v * 24, 24, 17) > 0.72 ? 1 : 0;
        const idx = y * size + x;
        if (isGrout) {
          h[idx] = 0.08 + fine * 0.08;
          r[idx] = 0.86;
        } else {
          h[idx] = 0.65 + fine * 0.14 + chip * 0.16;
          r[idx] = chip ? 0.22 : 0.44 + fine * 0.14;
        }
      }
    }
  } else if (kind === 'zellij') {
    strength = 3.2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * 4;
        const v = (y / size) * 4;
        const fu = u - Math.floor(u);
        const fv = v - Math.floor(v);
        const edgeDist = Math.min(fu, 1 - fu, fv, 1 - fv);
        const diag = Math.abs(Math.abs(fu - 0.5) + Math.abs(fv - 0.5) - 0.5);
        const isGrout = edgeDist < 0.045 || diag < 0.032;
        const glazeWave = tileableValueNoise((x / size) * 8, (y / size) * 8, 8, 11);
        const idx = y * size + x;
        if (isGrout) {
          h[idx] = 0.05;
          r[idx] = 0.92;
        } else {
          const bevel = Math.min(1, (edgeDist - 0.045) / 0.12);
          h[idx] = 0.45 + bevel * 0.48 + glazeWave * 0.07;
          r[idx] = 0.12 + glazeWave * 0.11;
        }
      }
    }
  } else if (kind === 'plaster') {
    strength = 1.65;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const n1 = tileableValueNoise(u * 4, v * 4, 4, 21);
        const n2 = tileableValueNoise(u * 10, v * 10, 10, 31);
        const n3 = tileableValueNoise(u * 22, v * 22, 22, 43);
        const idx = y * size + x;
        h[idx] = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
        r[idx] = 0.78 + (1 - n2) * 0.18;
      }
    }
  } else if (kind === 'wood') {
    strength = 2.1;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const warp = tileableValueNoise(u * 3, v * 6, 6, 51) * 0.12;
        const rings = Math.sin((v * 26 + warp * 12) * Math.PI * 2) * 0.5 + 0.5;
        const fiber = tileableValueNoise(u * 28, v * 4, 28, 67);
        const plankEdge = Math.abs(((v * 3) % 1) - 0.5) > 0.475;
        const idx = y * size + x;
        if (plankEdge) {
          h[idx] = 0.1;
          r[idx] = 0.88;
        } else {
          h[idx] = 0.45 + rings * 0.35 + fiber * 0.2;
          r[idx] = 0.46 + (1 - rings) * 0.24 + fiber * 0.08;
        }
      }
    }
  } else if (kind === 'shutter') {
    strength = 3.6;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = y / size;
        const u = x / size;
        const slat = Math.sin(v * 14 * Math.PI * 2) * 0.5 + 0.5;
        const brush = tileableValueNoise(u * 6, v * 40, 40, 77);
        const idx = y * size + x;
        h[idx] = 0.15 + slat * 0.8 + brush * 0.05;
        r[idx] = 0.24 + (1 - slat) * 0.26 + brush * 0.12;
      }
    }
  } else if (kind === 'asphalt') {
    strength = 2.6;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const grain = tileableValueNoise(u * 28, v * 28, 28, 101);
        const macro = tileableValueNoise(u * 6, v * 6, 6, 107);
        const pebble = tileableValueNoise(u * 40, v * 40, 40, 113) > 0.68 ? 1 : 0;
        // Subtle horizontal tire wear tracks slightly smoother than shoulder aggregate
        const wear = Math.pow(Math.sin(v * Math.PI * 2), 2);
        const idx = y * size + x;
        h[idx] = Math.min(1, macro * 0.35 + grain * 0.42 + pebble * 0.26);
        r[idx] = Math.min(0.98, 0.78 + (1 - wear) * 0.08 + (1 - grain) * 0.1 - pebble * 0.08);
      }
    }
  } else if (kind === 'sidewalk') {
    strength = 2.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * 2;
        const v = (y / size) * 2;
        const fu = u - Math.floor(u);
        const fv = v - Math.floor(v);
        const edge = Math.min(fu, 1 - fu, fv, 1 - fv);
        const isGrout = edge < 0.036;
        const grit = tileableValueNoise((x / size) * 18, (y / size) * 18, 18, 127);
        const wear = tileableValueNoise((x / size) * 5, (y / size) * 5, 5, 131);
        const idx = y * size + x;
        if (isGrout) {
          h[idx] = 0.06 + grit * 0.06;
          r[idx] = 0.94;
        } else {
          const bevel = Math.min(1, (edge - 0.036) / 0.08);
          h[idx] = 0.42 + bevel * 0.36 + grit * 0.12 + wear * 0.1;
          r[idx] = 0.68 + (1 - wear) * 0.14 + grit * 0.08;
        }
      }
    }
  } else if (kind === 'stone') {
    strength = 2.2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const n1 = tileableValueNoise(u * 6, v * 6, 6, 137);
        const n2 = tileableValueNoise(u * 16, v * 16, 16, 149);
        const pore = tileableValueNoise(u * 30, v * 30, 30, 151) < 0.18 ? -0.2 : 0;
        const idx = y * size + x;
        h[idx] = Math.max(0.05, Math.min(1, n1 * 0.52 + n2 * 0.38 + 0.1 + pore));
        r[idx] = Math.max(0.62, Math.min(0.96, 0.72 + (1 - n1) * 0.16 + (pore < 0 ? 0.08 : 0)));
      }
    }
  } else if (kind === 'bark') {
    strength = 3.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const warp = tileableValueNoise(u * 6, v * 3, 6, 163) * 0.14;
        const ridges = Math.sin((u * 14 + warp * 8) * Math.PI * 2) * 0.5 + 0.5;
        const rings = Math.sin(v * 20 * Math.PI * 2) * 0.5 + 0.5;
        const rough = tileableValueNoise(u * 18, v * 12, 18, 173);
        const idx = y * size + x;
        h[idx] = ridges * 0.52 + rings * 0.28 + rough * 0.2;
        r[idx] = 0.8 + (1 - ridges) * 0.16;
      }
    }
  } else {
    // marble
    strength = 0.85;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const n = tileableValueNoise(u * 5, v * 5, 5, 89);
        const vein = Math.pow(
          Math.abs(Math.sin((u * 2 + v * 1.5 + n * 1.4) * Math.PI * 2)),
          0.35,
        );
        const idx = y * size + x;
        h[idx] = 0.6 + vein * 0.28;
        r[idx] = 0.11 + (1 - vein) * 0.22;
      }
    }
  }

  const pair: PbrMapPair = {
    normalMap: buildNormalFromHeight(h, size, strength, 1, 1),
    roughnessMap: buildRoughnessFromField(r, size, 1, 1),
    displacementMap: buildRoughnessFromField(h, size, 1, 1),
  };
  mapCache.set(kind, pair);
  return cloneRepeat(pair, repeatX, repeatY);
}

export function disposePbrMaps(): void {
  for (const pair of mapCache.values()) {
    pair.normalMap.dispose();
    pair.roughnessMap.dispose();
    pair.displacementMap.dispose();
  }
  mapCache.clear();
}
