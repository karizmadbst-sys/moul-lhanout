import * as THREE from 'three';
import type { CustomerArch, Product } from './data';

const _texCache = new Map<string, THREE.CanvasTexture>();

function cachedTex(key: string, build: () => THREE.CanvasTexture): THREE.CanvasTexture {
  const existing = _texCache.get(key);
  if (existing) return existing;
  const tex = build();
  tex.userData.shared = true;
  _texCache.set(key, tex);
  return tex;
}

export function disposeCachedTextures(): void {
  for (const tex of _texCache.values()) {
    tex.dispose();
  }
  _texCache.clear();
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTiledTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 2;
  return tex;
}

export function createTerrazzoTexture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ddd0bc';
  ctx.fillRect(0, 0, 512, 512);

  const n = 2;
  const s = 512 / n;
  const bases = ['#d9cbb5', '#e2d6c3', '#d5c7b0', '#dfd2be'];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = bases[(i * 2 + j) % bases.length];
      ctx.fillRect(i * s, j * s, s, s);
    }
  }

  const chips = ['#a98d6c', '#7c6f60', '#c4b092', '#8e6b4d', '#f4ede2', '#5b6366'];
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = chips[Math.floor(Math.random() * chips.length)];
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 1 + Math.random() * 4.5;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + Math.random() * 0.7), Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = '#9c8f7b';
  ctx.lineWidth = 5;
  for (let i = 0; i <= n; i++) {
    const p = i * s;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  return toTiledTexture(c, 5, 5);
}

export function createZellijTexture(): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f3eadb';
  ctx.fillRect(0, 0, 256, 256);

  const n = 2;
  const s = 256 / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const cx = i * s + s / 2;
      const cy = j * s + s / 2;
      ctx.fillStyle = (i + j) % 2 === 0 ? '#f6efe3' : '#ede2d1';
      ctx.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#186b54';
      ctx.fillRect(-30, -30, 60, 60);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#1d568a';
      ctx.fillRect(-30, -30, 60, 60);
      ctx.restore();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#d49a3a';
      ctx.fillRect(-15, -15, 30, 30);
      ctx.fillStyle = '#f6efe3';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#1b6e56';
      const corners: [number, number][] = [
        [0, 0],
        [s, 0],
        [0, s],
        [s, s],
      ];
      for (const [dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(i * s + dx, j * s + dy);
        ctx.arc(i * s + dx, j * s + dy, 14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.strokeStyle = '#c8bba8';
  ctx.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(i * s, 0);
    ctx.lineTo(i * s, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * s);
    ctx.lineTo(256, i * s);
    ctx.stroke();
  }

  return toTiledTexture(c, 5, 1);
}

export function createPlasterTexture(baseColor = '#efe2c9'): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 600; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,250,240,0.14)' : 'rgba(130,98,64,0.06)';
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 6 + Math.random() * 24;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return toTiledTexture(c, 3, 2);
}

export function createWoodTexture(base = '#7c4f2c', grain = '#563318'): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 120; i++) {
    ctx.strokeStyle = i % 3 === 0 ? grain : 'rgba(215, 168, 120, 0.2)';
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    const y = Math.random() * 256;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      256 * 0.3,
      y + Math.random() * 8 - 4,
      256 * 0.7,
      y + Math.random() * 8 - 4,
      256,
      y,
    );
    ctx.stroke();
  }

  return toTiledTexture(c, 2, 1);
}

export function createAwningTexture(): THREE.CanvasTexture {
  return cachedTex('awning', () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    const stripes = 8;
    const sw = 256 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#a82824' : '#f4ebdb';
      ctx.fillRect(i * sw, 0, sw, 256);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    for (let y = 0; y < 256; y += 6) {
      ctx.fillRect(0, y, 256, 1);
    }
    return toTiledTexture(c, 2, 1);
  });
}

export function createShopSignTexture(): THREE.CanvasTexture {
  const c = makeCanvas(1024, 256);
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#13573f');
  grad.addColorStop(1, '#0e3f2d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#e0b857';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 220);

  ctx.strokeStyle = '#f5ead6';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 32, 960, 192);

  ctx.fillStyle = '#f8e6b4';
  ctx.font = 'bold 92px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('حانوت الأمل', 512, 102);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 44px Cairo, sans-serif';
  ctx.fillText('مواد غذائية • كلشي موجود', 512, 184);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCobbleTexture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a89a87';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 6;
  const rh = 512 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw / 2);
    for (let col = -1; col <= cols; col++) {
      const shade = 155 + Math.floor(Math.random() * 35);
      ctx.fillStyle = `rgb(${shade + 12}, ${shade + 2}, ${shade - 14})`;
      ctx.fillRect(col * cw + off + 3, r * rh + 3, cw - 6, rh - 6);
    }
  }
  return toTiledTexture(c, 6, 4);
}

export function createProductLabelTexture(product: Product): THREE.CanvasTexture {
  return cachedTex(`label:${product.id}`, () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = product.color;
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = product.accent;
    ctx.fillRect(0, 28, 256, 26);
    ctx.fillRect(0, 200, 256, 20);

    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.roundRect(24, 72, 208, 112, 16);
    ctx.fill();

    ctx.fillStyle = '#1b1b1b';
    ctx.font = 'bold 42px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(product.shelfLabel, 128, 116);

    ctx.fillStyle = product.color === '#e8f1fa' ? '#1864ab' : product.color;
    ctx.font = 'bold 30px Cairo, sans-serif';
    ctx.fillText(product.arabic, 128, 158);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createBreadTexture(): THREE.CanvasTexture {
  return cachedTex('bread', () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 128);
    grad.addColorStop(0, '#e5b673');
    grad.addColorStop(0.6, '#c98d42');
    grad.addColorStop(1, '#9c6222');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 650; i++) {
      ctx.fillStyle =
        Math.random() > 0.4 ? 'rgba(245,222,179,0.45)' : 'rgba(120,66,18,0.28)';
      ctx.beginPath();
      ctx.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(120,62,15,0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(95, 75);
    ctx.lineTo(160, 105);
    ctx.moveTo(95, 130);
    ctx.lineTo(160, 160);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createPriceTagTexture(product: Product): THREE.CanvasTexture {
  const c = makeCanvas(256, 96);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fffdf7';
  ctx.fillRect(0, 0, 256, 96);

  ctx.strokeStyle = '#1b5e43';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);

  ctx.fillStyle = '#1b5e43';
  ctx.fillRect(4, 4, 152, 88);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(product.shelfLabel, 80, 34);

  ctx.font = '600 24px Cairo, sans-serif';
  ctx.fillStyle = '#f5e2aa';
  ctx.fillText(product.arabic, 80, 68);

  ctx.fillStyle = '#1c1915';
  if (product.isWeighted) {
    ctx.font = 'bold 28px Cairo, sans-serif';
    ctx.fillText(`${product.price} درهم`, 204, 34);
    ctx.fillStyle = '#b84214';
    ctx.font = '700 22px Cairo, sans-serif';
    ctx.fillText('/ كيلو', 204, 68);
  } else {
    ctx.font = 'bold 34px Cairo, sans-serif';
    ctx.fillText(`${product.price} درهم`, 204, 48);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createScaleDialTexture(): THREE.CanvasTexture {
  return cachedTex('scale_dial', () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;
    ctx.fillStyle = '#fdf8ec';
    ctx.fillRect(0, 0, 256, 256);

    ctx.beginPath();
    ctx.arc(cx, cy, 118, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf7';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#1b5e43';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 102, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#c9a252';
    ctx.stroke();

    // Scale tick marks from 0 to 4 kg around the circle
    const maxKg = 4;
    for (let i = 0; i <= maxKg * 4; i++) {
      const kg = i / 4;
      const ang = -Math.PI * 0.5 + (kg / maxKg) * Math.PI * 2;
      const isMajor = i % 4 === 0;
      const isHalf = i % 2 === 0;
      const rOut = 98;
      const rIn = isMajor ? 74 : isHalf ? 82 : 89;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.lineWidth = isMajor ? 5 : isHalf ? 3 : 2;
      ctx.strokeStyle = isMajor ? '#b82a2a' : '#2a2621';
      ctx.stroke();

      if (isMajor && i < maxKg * 4) {
        ctx.fillStyle = '#1b2620';
        ctx.font = 'bold 28px Cairo, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(kg), cx + Math.cos(ang) * 56, cy + Math.sin(ang) * 56);
      }
    }

    ctx.fillStyle = '#1b5e43';
    ctx.font = 'bold 20px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('كيلو', cx, cy + 32);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export interface DigitalScaleDisplay {
  texture: THREE.CanvasTexture;
  update: (weightKg: number, pricePerKg: number) => void;
}

export function createDigitalScaleDisplay(): DigitalScaleDisplay {
  const c = makeCanvas(512, 160);
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;

  let lastKey = '';

  const drawPanel = (
    x: number,
    w: number,
    label: string,
    ghost: string,
    value: string,
    color: string,
    glow: string,
  ): void => {
    const y = 14;
    const h = 132;
    ctx.fillStyle = '#07140d';
    ctx.strokeStyle = '#1f4d35';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    // Top tiny label bar
    ctx.fillStyle = 'rgba(218, 244, 228, 0.78)';
    ctx.font = 'bold 18px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + w / 2, y + 10);

    // Subtle unlit 7-segment ghost
    ctx.font = 'bold 46px "Courier New", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(72, 130, 96, 0.14)';
    ctx.fillText(ghost, x + w - 14, y + 84);

    // Glowing active digits
    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 12;
    ctx.fillStyle = color;
    ctx.fillText(value, x + w - 14, y + 84);
    ctx.restore();
  };

  const update = (weightKg: number, pricePerKg: number): void => {
    const wVal = Math.max(0, Math.min(99.999, weightKg));
    const pVal = Math.max(0, Math.min(999.99, pricePerKg));
    const total = Math.round(wVal * pVal * 100) / 100;
    const key = `${wVal.toFixed(3)}|${pVal.toFixed(0)}|${total.toFixed(2)}`;
    if (key === lastKey) return;
    lastKey = key;

    // Dark bezel background
    ctx.fillStyle = '#0e1714';
    ctx.fillRect(0, 0, 512, 160);

    drawPanel(10, 166, 'الوزن (kg)', '8.888', wVal.toFixed(3), '#53ff9b', 'rgba(83,255,155,0.65)');
    drawPanel(186, 140, 'الثمن / kg', '88.8', pVal.toFixed(1), '#ffd166', 'rgba(255,209,102,0.55)');
    drawPanel(336, 166, 'المجموع (DH)', '888.8', total.toFixed(2), '#fff2a6', 'rgba(255,242,166,0.6)');

    // Tiny green stable LED indicator dot inside weight box
    ctx.fillStyle = '#4dff91';
    ctx.beginPath();
    ctx.arc(26, 30, 5, 0, Math.PI * 2);
    ctx.fill();

    tex.needsUpdate = true;
  };

  update(0, 0);
  return { texture: tex, update };
}

export function createFabricTexture(
  baseColor: string,
  stripeColor: string | null = null,
): THREE.CanvasTexture {
  return cachedTex(`fabric:${baseColor}|${stripeColor ?? ''}`, () => {
    const c = makeCanvas(128, 128);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, 128, 128);

    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 128; i += 4) {
      ctx.fillRect(i, 0, 1, 128);
      ctx.fillRect(0, i, 128, 1);
    }
    if (stripeColor) {
      ctx.fillStyle = stripeColor;
      ctx.fillRect(58, 0, 12, 128);
    }
    return toTiledTexture(c, 1, 1);
  });
}

export function createFaceTexture(arch: CustomerArch): THREE.CanvasTexture {
  return cachedTex(`face:${arch.id}`, () => {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = arch.skinTone;
  ctx.fillRect(0, 0, 256, 256);

  const cheekL = ctx.createRadialGradient(84, 152, 6, 84, 152, 34);
  cheekL.addColorStop(0, 'rgba(195,95,82,0.22)');
  cheekL.addColorStop(1, 'rgba(195,95,82,0)');
  ctx.fillStyle = cheekL;
  ctx.fillRect(48, 118, 72, 72);

  const cheekR = ctx.createRadialGradient(172, 152, 6, 172, 152, 34);
  cheekR.addColorStop(0, 'rgba(195,95,82,0.22)');
  cheekR.addColorStop(1, 'rgba(195,95,82,0)');
  ctx.fillStyle = cheekR;
  ctx.fillRect(136, 118, 72, 72);

  const browColor = arch.ageGroup === 'elder' ? '#7a7570' : '#261a12';
  ctx.strokeStyle = browColor;
  ctx.lineWidth = arch.gender === 'male' ? 8 : 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(64, 98);
  ctx.quadraticCurveTo(88, 86, 110, 96);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(146, 96);
  ctx.quadraticCurveTo(168, 86, 192, 98);
  ctx.stroke();

  for (const ex of [88, 168]) {
    ctx.fillStyle = '#f8f5ef';
    ctx.beginPath();
    ctx.ellipse(ex, 120, 17, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#3c2515';
    ctx.beginPath();
    ctx.arc(ex, 120, 7.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0e0a07';
    ctx.beginPath();
    ctx.arc(ex, 120, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex + 2.5, 117.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#24170f';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(ex, 123, 18, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  }

  if (arch.ageGroup === 'elder') {
    ctx.strokeStyle = 'rgba(95,60,35,0.28)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(92, 68);
    ctx.lineTo(164, 68);
    ctx.moveTo(100, 56);
    ctx.lineTo(156, 56);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(110,70,40,0.22)';
  ctx.beginPath();
  ctx.ellipse(128, 160, 13, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  if (arch.hasBeard) {
    ctx.fillStyle = 'rgba(130, 125, 118, 0.85)';
    ctx.beginPath();
    ctx.ellipse(128, 178, 32, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(128, 224, 58, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = arch.gender === 'female' ? '#a6504b' : '#7a3f34';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(102, 192);
  ctx.quadraticCurveTo(128, 208, 154, 192);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
  });
}

export function createClockTexture(): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#faf3e4';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6f4424';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.fillStyle = '#1b5e43';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const x = 128 + Math.cos(a) * 96;
    const y = 128 + Math.sin(a) * 96;
    ctx.beginPath();
    ctx.arc(x, y, i % 3 === 0 ? 7 : 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#1b1b1b';
  ctx.font = 'bold 20px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('12', 128, 52);
  ctx.fillText('6', 128, 214);
  ctx.fillText('3', 206, 134);
  ctx.fillText('9', 50, 134);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBanknoteTexture(amount: number): THREE.CanvasTexture {
  return cachedTex(`banknote:${amount}`, () => {
    const c = makeCanvas(512, 256);
    const ctx = c.getContext('2d')!;
    const palette: Record<number, { c1: string; c2: string; border: string; stripe: string; ar: string }> = {
      200: { c1: '#1d689e', c2: '#134268', border: '#dfc06a', stripe: 'rgba(130, 200, 250, 0.25)', ar: 'مائتا درهم' },
      100: { c1: '#b9773f', c2: '#7d4a20', border: '#f4dcad', stripe: 'rgba(255, 215, 140, 0.25)', ar: 'مائة درهم' },
      50: { c1: '#358d58', c2: '#1e5434', border: '#dde3b0', stripe: 'rgba(170, 240, 190, 0.24)', ar: 'خمسون درهما' },
      20: { c1: '#954175', c2: '#592346', border: '#f4c9e0', stripe: 'rgba(245, 180, 218, 0.25)', ar: 'عشرون درهما' },
    };
    const p = palette[amount] || palette[50];

    const grad = ctx.createLinearGradient(0, 0, 512, 256);
    grad.addColorStop(0, p.c1);
    grad.addColorStop(1, p.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle light paper watermark band on left side
    ctx.fillStyle = 'rgba(255, 250, 238, 0.14)';
    ctx.fillRect(14, 14, 118, 228);

    // Subtle vertical Moroccan metallic security thread
    ctx.fillStyle = p.stripe;
    ctx.fillRect(156, 0, 14, 256);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(163, 0);
    ctx.lineTo(163, 256);
    ctx.stroke();
    ctx.setLineDash([]);

    // Decorative Moroccan horseshoe arch & geometric rosette motif
    ctx.strokeStyle = 'rgba(255, 248, 228, 0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(388, 128, 66, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(388, 128, 48, 0, Math.PI * 2);
    ctx.stroke();

    // Ornate double border
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 492, 236);
    ctx.strokeStyle = 'rgba(255, 250, 235, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(22, 22, 468, 212);

    // Corner numerals
    ctx.fillStyle = '#fff9ec';
    ctx.font = '900 32px Cairo, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${amount}`, 34, 30);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${amount}`, 478, 226);

    // Main center denomination + Bank Al-Maghrib header
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = p.border;
    ctx.font = '800 30px Cairo, sans-serif';
    ctx.fillText('بنك المغرب', 274, 62);

    ctx.fillStyle = '#fffdf6';
    ctx.font = '900 84px Cairo, sans-serif';
    ctx.fillText(`${amount}`, 274, 134);

    ctx.fillStyle = p.border;
    ctx.font = '700 28px Cairo, sans-serif';
    ctx.fillText(`${p.ar} • DH`, 274, 200);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createCoinTexture(amount: number): THREE.CanvasTexture {
  return cachedTex(`coin:${amount}`, () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;

    if (amount === 10) {
      // Authentic Moroccan 10 DH: GOLD/BRASS outer ring + bright SILVER inner core!
      const outer = ctx.createRadialGradient(cx - 28, cy - 28, 20, cx, cy, 128);
      outer.addColorStop(0, '#f3d67c');
      outer.addColorStop(0.7, '#d4a63a');
      outer.addColorStop(1, '#9d721f');
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(cx, cy, 126, 0, Math.PI * 2);
      ctx.fill();

      // Subtle milled outer rim
      ctx.strokeStyle = '#7e5a16';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 123, 0, Math.PI * 2);
      ctx.stroke();

      // Inner bright cupronickel/silver disc
      const inner = ctx.createRadialGradient(cx - 18, cy - 18, 6, cx, cy, 78);
      inner.addColorStop(0, '#f6f8fa');
      inner.addColorStop(0.72, '#cfd6dc');
      inner.addColorStop(1, '#98a2aa');
      ctx.fillStyle = inner;
      ctx.beginPath();
      ctx.arc(cx, cy, 78, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#7e6935';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 78, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#473612';
      ctx.font = '800 18px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('المملكة المغربية', cx, 32);
      ctx.fillText('دراهم', cx, 224);

      ctx.fillStyle = '#2c333a';
      ctx.font = '900 72px Cairo, sans-serif';
      ctx.fillText('10', cx, cy + 4);
    } else if (amount === 5) {
      // Authentic Moroccan 5 DH: SILVER outer ring + GOLD/BRASS inner core!
      const outer = ctx.createRadialGradient(cx - 26, cy - 26, 18, cx, cy, 128);
      outer.addColorStop(0, '#f2f5f8');
      outer.addColorStop(0.72, '#c5cdd3');
      outer.addColorStop(1, '#8c969e');
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(cx, cy, 126, 0, Math.PI * 2);
      ctx.fill();

      const inner = ctx.createRadialGradient(cx - 16, cy - 16, 6, cx, cy, 74);
      inner.addColorStop(0, '#f6da82');
      inner.addColorStop(0.72, '#d5a83d');
      inner.addColorStop(1, '#9d721f');
      ctx.fillStyle = inner;
      ctx.beginPath();
      ctx.arc(cx, cy, 74, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#7d6832';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 74, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#2c333a';
      ctx.font = '800 18px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('المغرب', cx, 30);
      ctx.fillText('دراهم', cx, 224);

      ctx.fillStyle = '#3f2e0e';
      ctx.font = '900 76px Cairo, sans-serif';
      ctx.fillText('5', cx, cy + 4);
    } else {
      const isHalf = amount < 1;
      const g = ctx.createRadialGradient(cx - 26, cy - 26, 12, cx, cy, 126);
      if (isHalf) {
        g.addColorStop(0, '#efd0a0');
        g.addColorStop(0.68, '#c6935a');
        g.addColorStop(1, '#81562c');
      } else {
        g.addColorStop(0, '#f4f7f9');
        g.addColorStop(0.72, '#c5ccd2');
        g.addColorStop(1, '#808890');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 126, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isHalf ? '#6f4823' : '#6b737a';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, 121, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = isHalf ? '#3a220e' : '#262d33';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 72px Cairo, sans-serif';
      ctx.fillText(isHalf ? '½' : `${amount}`, cx, cy - 10);
      ctx.font = '800 30px Cairo, sans-serif';
      ctx.fillText(isHalf ? 'سنتيم 50' : amount === 1 ? 'درهم' : 'دراهم', cx, cy + 56);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createShutterTexture(): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4e605b';
  ctx.fillRect(0, 0, 256, 256);

  const slatH = 16;
  for (let y = 0; y < 256; y += slatH) {
    const grad = ctx.createLinearGradient(0, y, 0, y + slatH);
    grad.addColorStop(0, '#6a7e78');
    grad.addColorStop(0.28, '#556862');
    grad.addColorStop(0.75, '#43534e');
    grad.addColorStop(1, '#2b3633');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, 256, slatH);

    // Subtle specular rib line
    ctx.fillStyle = 'rgba(220, 236, 230, 0.14)';
    ctx.fillRect(0, y + 2, 256, 2);
  }

  // Faint vertical guide seam lines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  for (const x of [42, 128, 214]) {
    ctx.fillRect(x, 0, 2, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawDoorPlaque(arabic: string, latin: string): THREE.CanvasTexture {
  const c = makeCanvas(512, 160);
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 160);
  grad.addColorStop(0, '#104431');
  grad.addColorStop(1, '#0b2f22');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 160);

  ctx.strokeStyle = '#d4a644';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.strokeStyle = 'rgba(240, 216, 149, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(22, 22, 468, 116);

  ctx.fillStyle = '#f0d895';
  ctx.font = 'bold 54px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(arabic, 256, 66);

  ctx.fillStyle = '#fcf8ef';
  ctx.font = '800 28px Cairo, sans-serif';
  ctx.fillText(latin, 256, 118);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHomeSignTexture(): THREE.CanvasTexture {
  return drawDoorPlaque('الدار', 'غرفة النوم والراحة');
}

export function createShopReturnSignTexture(): THREE.CanvasTexture {
  return drawDoorPlaque('الحانوت', 'رجع للخدمة');
}

export function createBedroomDoorSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  return drawDoorPlaque(title, subtitle);
}

export function createNameplateTexture(name: string, roleLabel: string, color: string): THREE.CanvasTexture {
  const c = makeCanvas(512, 148);
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 148);

  // Rounded dark pill
  ctx.fillStyle = 'rgba(12, 26, 20, 0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(14, 14, 484, 120, 28);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fcf8ef';
  ctx.font = '900 44px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 256, 56);

  ctx.fillStyle = '#f0d895';
  ctx.font = '700 28px Cairo, sans-serif';
  ctx.fillText(roleLabel, 256, 104);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRugTexture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;

  // Rich Moroccan terracotta base
  ctx.fillStyle = '#a64129';
  ctx.fillRect(0, 0, 512, 512);

  // Cream & emerald nested borders
  ctx.strokeStyle = '#f3e5c8';
  ctx.lineWidth = 22;
  ctx.strokeRect(26, 26, 460, 460);

  ctx.strokeStyle = '#154d38';
  ctx.lineWidth = 12;
  ctx.strokeRect(48, 48, 416, 416);

  ctx.strokeStyle = '#d4a644';
  ctx.lineWidth = 6;
  ctx.strokeRect(66, 66, 378, 378);

  // Inner Berber diamond medallions
  const drawDiamond = (cx: number, cy: number, r: number, stroke: string, fill?: string) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 7;
    ctx.stroke();
  };

  drawDiamond(256, 256, 138, '#f3e5c8', '#8d3320');
  drawDiamond(256, 256, 92, '#d4a644', '#164d38');
  drawDiamond(256, 256, 46, '#f3e5c8', '#c85a32');

  // Corner lozenges
  for (const [cx, cy] of [
    [136, 136],
    [376, 136],
    [136, 376],
    [376, 376],
  ]) {
    drawDiamond(cx, cy, 28, '#f3e5c8', '#d4a644');
  }

  // Subtle woven grain
  ctx.fillStyle = 'rgba(255, 245, 225, 0.05)';
  for (let y = 0; y < 512; y += 8) {
    ctx.fillRect(0, y, 512, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNightWindowTexture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#091124');
  grad.addColorStop(0.55, '#132445');
  grad.addColorStop(1, '#233b60');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Twinkling stars
  const stars = [
    [60, 70, 2.5], [130, 48, 2], [210, 95, 3], [295, 58, 2], [385, 82, 2.8],
    [445, 130, 2], [85, 170, 2], [175, 160, 2.2], [260, 145, 1.8], [340, 175, 2.4],
    [420, 48, 1.8], [48, 245, 1.8], [150, 230, 2.2], [310, 220, 2], [460, 235, 2.2],
  ];
  for (const [sx, sy, sr] of stars) {
    ctx.fillStyle = 'rgba(255, 248, 220, 0.92)';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glowing crescent moon
  ctx.save();
  const moonGlow = ctx.createRadialGradient(340, 128, 18, 340, 128, 92);
  moonGlow.addColorStop(0, 'rgba(255, 238, 180, 0.45)');
  moonGlow.addColorStop(1, 'rgba(255, 238, 180, 0)');
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(340, 128, 92, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fff2c2';
  ctx.beginPath();
  ctx.arc(340, 128, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#11203e';
  ctx.beginPath();
  ctx.arc(356, 118, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Distant medina rooftops & minaret silhouette
  ctx.fillStyle = '#0c1528';
  ctx.fillRect(0, 390, 512, 122);
  ctx.fillRect(20, 355, 95, 65);
  ctx.fillRect(130, 372, 110, 50);
  ctx.fillRect(285, 362, 130, 55);
  ctx.fillRect(425, 348, 87, 70);

  // Minaret tower + dome
  ctx.fillRect(176, 260, 44, 135);
  ctx.fillRect(184, 244, 28, 20);
  ctx.beginPath();
  ctx.arc(198, 244, 12, Math.PI, 0);
  ctx.fill();

  // Warm lit distant windows
  ctx.fillStyle = '#f2c166';
  ctx.fillRect(45, 378, 10, 12);
  ctx.fillRect(72, 378, 10, 12);
  ctx.fillRect(320, 382, 12, 12);
  ctx.fillRect(356, 382, 12, 12);
  ctx.fillRect(455, 368, 11, 14);

  // Window wooden mullions
  ctx.strokeStyle = '#3b2416';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.moveTo(0, 270);
  ctx.lineTo(512, 270);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBlanketTexture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#b44d2e';
  ctx.fillRect(0, 0, 512, 512);

  const stripes: [number, number, string][] = [
    [40, 36, '#f2e4c8'],
    [82, 10, '#d4a644'],
    [130, 52, '#164d38'],
    [188, 12, '#f2e4c8'],
    [256, 48, '#f2e4c8'],
    [310, 14, '#d4a644'],
    [360, 44, '#164d38'],
    [420, 32, '#f2e4c8'],
    [458, 10, '#d4a644'],
  ];
  for (const [y, h, col] of stripes) {
    ctx.fillStyle = col;
    ctx.fillRect(0, y, 512, h);
  }

  // Subtle woven diamond motifs along center cream band
  ctx.strokeStyle = '#b44d2e';
  ctx.lineWidth = 4;
  for (let x = 24; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 266);
    ctx.lineTo(x + 14, 280);
    ctx.lineTo(x, 294);
    ctx.lineTo(x - 14, 280);
    ctx.closePath();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMoroccanFacadeTexture(
  baseColor: string,
  plinthColor: string,
  trimColor: string,
  floors = 3,
): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle limewash plaster blotches & aging streaks
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(255,248,232,0.08)' : 'rgba(92,62,38,0.06)';
    const x = Math.random() * 512;
    const y = Math.random() * 440;
    const r = 10 + Math.random() * 36;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle vertical rainwear beneath roof edge
  const topGrad = ctx.createLinearGradient(0, 0, 0, 62);
  topGrad.addColorStop(0, 'rgba(65,45,30,0.22)');
  topGrad.addColorStop(1, 'rgba(65,45,30,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, 512, 62);

  // Horizontal plaster cornice lines between floors
  const floorH = Math.floor(430 / Math.max(1, floors));
  for (let f = 1; f < floors; f++) {
    const y = f * floorH;
    ctx.fillStyle = trimColor;
    ctx.fillRect(0, y - 5, 512, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, y + 5, 512, 5);
  }

  // Ground-floor stone / painted Moroccan wainscoting plinth
  const plinthY = 438;
  ctx.fillStyle = plinthColor;
  ctx.fillRect(0, plinthY, 512, 74);
  ctx.fillStyle = trimColor;
  ctx.fillRect(0, plinthY - 4, 512, 6);

  // Faint plaster stone joint grid along plinth
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 2;
  for (let x = 0; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, plinthY);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, plinthY + 37);
  ctx.lineTo(512, plinthY + 37);
  ctx.stroke();

  // Gentle street dust near ground
  const botGrad = ctx.createLinearGradient(0, 472, 0, 512);
  botGrad.addColorStop(0, 'rgba(55,38,24,0)');
  botGrad.addColorStop(1, 'rgba(55,38,24,0.28)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, 472, 512, 40);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMoroccanDoorTexture(doorColor: string): THREE.CanvasTexture {
  return cachedTex(`door:${doorColor}`, () => {
  const c = makeCanvas(256, 384);
  const ctx = c.getContext('2d')!;

  // Carved sandstone surround
  ctx.fillStyle = '#e5d5bc';
  ctx.fillRect(0, 0, 256, 384);

  // Horseshoe/pointed arch door recess
  ctx.fillStyle = '#3b2416';
  ctx.beginPath();
  ctx.moveTo(22, 384);
  ctx.lineTo(22, 146);
  ctx.quadraticCurveTo(22, 32, 128, 22);
  ctx.quadraticCurveTo(234, 32, 234, 146);
  ctx.lineTo(234, 384);
  ctx.closePath();
  ctx.fill();

  // Painted wooden door panels
  ctx.fillStyle = doorColor;
  ctx.beginPath();
  ctx.moveTo(34, 384);
  ctx.lineTo(34, 150);
  ctx.quadraticCurveTo(34, 48, 128, 38);
  ctx.quadraticCurveTo(222, 48, 222, 150);
  ctx.lineTo(222, 384);
  ctx.closePath();
  ctx.fill();

  // Center double-door seam
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 40);
  ctx.lineTo(128, 384);
  ctx.stroke();

  // Decorative recessed wood panels
  ctx.strokeStyle = 'rgba(255,245,220,0.22)';
  ctx.lineWidth = 3;
  for (const px of [48, 142]) {
    ctx.strokeRect(px, 165, 66, 95);
    ctx.strokeRect(px, 276, 66, 86);
  }

  // Brass door studs (clous marocains)
  ctx.fillStyle = '#d4a644';
  for (let y = 148; y <= 355; y += 34) {
    for (const sx of [52, 82, 110, 146, 174, 204]) {
      ctx.beginPath();
      ctx.arc(sx, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Brass ring knockers
  ctx.strokeStyle = '#e6c266';
  ctx.lineWidth = 4.5;
  for (const kx of [102, 154]) {
    ctx.beginPath();
    ctx.arc(kx, 226, 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
  });
}

export function createCityWindowTexture(): THREE.CanvasTexture {
  return cachedTex('city_window', () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;

    // Dark cool reflective interior glass
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#273a4c');
    grad.addColorStop(0.45, '#192634');
    grad.addColorStop(1, '#101822');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle sky reflection diagonal streak
    ctx.fillStyle = 'rgba(220, 238, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, 40);
    ctx.lineTo(140, 0);
    ctx.lineTo(200, 0);
    ctx.lineTo(0, 110);
    ctx.closePath();
    ctx.fill();

    // Faint sheer curtains inside
    ctx.fillStyle = 'rgba(242, 232, 210, 0.2)';
    ctx.fillRect(10, 10, 46, 236);
    ctx.fillRect(200, 10, 46, 236);

    // Wooden window frame & mullions
    ctx.strokeStyle = '#4e331f';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 242);
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.moveTo(0, 134);
    ctx.lineTo(256, 134);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createCityRoadTexture(): THREE.CanvasTexture {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d')!;

  // Weathered Moroccan urban cobblestone-asphalt blend
  ctx.fillStyle = '#5c5853';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2400; i++) {
    const shade = 72 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgb(${shade + 4}, ${shade + 2}, ${shade - 3})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 3 + Math.random() * 5, 3 + Math.random() * 5);
  }

  // Subtle dusty edges near sidewalks
  const edgeTop = ctx.createLinearGradient(0, 0, 0, 60);
  edgeTop.addColorStop(0, 'rgba(182, 162, 132, 0.35)');
  edgeTop.addColorStop(1, 'rgba(182, 162, 132, 0)');
  ctx.fillStyle = edgeTop;
  ctx.fillRect(0, 0, 512, 60);

  const edgeBot = ctx.createLinearGradient(0, 452, 0, 512);
  edgeBot.addColorStop(0, 'rgba(182, 162, 132, 0)');
  edgeBot.addColorStop(1, 'rgba(182, 162, 132, 0.35)');
  ctx.fillStyle = edgeBot;
  ctx.fillRect(0, 452, 512, 60);

  // Subtle dashed white road centerline
  ctx.fillStyle = 'rgba(240, 232, 212, 0.52)';
  ctx.fillRect(40, 249, 130, 14);
  ctx.fillRect(296, 249, 130, 14);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(8, 1);
  tex.anisotropy = 4;
  return tex;
}

export function createSidewalkTileTexture(): THREE.CanvasTexture {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d3c6b2';
  ctx.fillRect(0, 0, 256, 256);

  const n = 4;
  const s = 256 / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const shade = 200 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${shade + 10}, ${shade}, ${shade - 16})`;
      ctx.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
  }
  ctx.strokeStyle = 'rgba(98, 84, 68, 0.25)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(i * s, 0);
    ctx.lineTo(i * s, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * s);
    ctx.lineTo(256, i * s);
    ctx.stroke();
  }
  return toTiledTexture(c, 16, 1);
}

export function createShopFacadeSignTexture(
  title: string,
  subtitle: string,
  bgColor: string,
  accentColor: string,
): THREE.CanvasTexture {
  const c = makeCanvas(512, 128);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 7;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#fcf6e8';
  ctx.font = 'bold 46px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 48);

  ctx.fillStyle = accentColor;
  ctx.font = '700 26px Cairo, sans-serif';
  ctx.fillText(subtitle, 256, 94);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFruitCartCanopyTexture(): THREE.CanvasTexture {
  return cachedTex('fruit_canopy', () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    const stripes = 8;
    const sw = 256 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1d6e4c' : '#f4ebda';
      ctx.fillRect(i * sw, 0, sw, 256);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    for (let y = 0; y < 256; y += 8) {
      ctx.fillRect(0, y, 256, 2);
    }
    return toTiledTexture(c, 1, 1);
  });
}

export function createCartPriceSignTexture(
  fruitName: string,
  priceText: string,
  accent = '#c43b24',
): THREE.CanvasTexture {
  const c = makeCanvas(256, 160);
  const ctx = c.getContext('2d')!;
  // Kraft cardboard look
  ctx.fillStyle = '#f2deb6';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#6c4926';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 240, 144);

  ctx.fillStyle = '#1e1913';
  ctx.font = '900 44px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fruitName, 128, 52);

  ctx.fillStyle = accent;
  ctx.font = '900 42px Cairo, sans-serif';
  ctx.fillText(priceText, 128, 112);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAlarmFaceTexture(): THREE.CanvasTexture {
  return cachedTex('alarm_clock_face', () => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;

    ctx.fillStyle = '#fdf4df';
    ctx.beginPath();
    ctx.arc(cx, cy, 126, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#c89b3c';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 118, 0, Math.PI * 2);
    ctx.stroke();

    // Minute ticks
    for (let i = 0; i < 60; i++) {
      const ang = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const major = i % 5 === 0;
      const r0 = major ? 92 : 100;
      const r1 = 109;
      ctx.strokeStyle = major ? '#1e1914' : '#6c5a44';
      ctx.lineWidth = major ? 5 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }

    // Crisp vintage numerals 12 / 3 / 6 / 9
    ctx.fillStyle = '#1b1611';
    ctx.font = '900 32px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('12', cx, cy - 66);
    ctx.fillText('3', cx + 68, cy + 2);
    ctx.fillText('6', cx, cy + 68);
    ctx.fillText('9', cx - 68, cy + 2);

    // Subtle red alarm index arrow around 7:30
    ctx.strokeStyle = '#c9382a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx - 42, cy + 44);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createHanoutPlaqueTexture(
  key: string,
  title: string,
  subtitle: string,
  bgColor: string,
  borderColor: string,
  textColor = '#fcf6e8',
): THREE.CanvasTexture {
  return cachedTex(`hanout_plaque:${key}`, () => {
    const c = makeCanvas(512, 192);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 512, 192);

    // Subtle geometric inner corner ornament
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 492, 172);
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 24, 464, 144);

    // Corner diamonds
    ctx.fillStyle = borderColor;
    for (const [dx, dy] of [
      [24, 24],
      [488, 24],
      [24, 168],
      [488, 168],
    ]) {
      ctx.beginPath();
      ctx.moveTo(dx, dy - 8);
      ctx.lineTo(dx + 8, dy);
      ctx.lineTo(dx, dy + 8);
      ctx.lineTo(dx - 8, dy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = textColor;
    ctx.font = '900 46px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 256, subtitle ? 76 : 98);

    if (subtitle) {
      ctx.fillStyle = borderColor;
      ctx.font = '800 28px Cairo, sans-serif';
      ctx.fillText(subtitle, 256, 134);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createSnackPacketTexture(color: string, stripe: string, label: string): THREE.CanvasTexture {
  return cachedTex(`snack_pkt:${color}|${label}`, () => {
    const c = makeCanvas(128, 160);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 160);
    ctx.fillStyle = stripe;
    ctx.fillRect(0, 18, 128, 22);
    ctx.fillRect(0, 126, 128, 14);
    ctx.fillStyle = '#fffdf5';
    ctx.beginPath();
    ctx.arc(64, 82, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.font = '900 20px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 64, 82);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function createMoroccanCalendarTexture(): THREE.CanvasTexture {
  return cachedTex('hanout_calendar', () => {
    const c = makeCanvas(256, 360);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fcf8ef';
    ctx.fillRect(0, 0, 256, 360);

    // Emerald Moroccan top art header
    ctx.fillStyle = '#145c40';
    ctx.fillRect(0, 0, 256, 118);
    ctx.strokeStyle = '#d9b14c';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 240, 102);

    ctx.fillStyle = '#f5d980';
    ctx.font = '900 28px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('يومية الحانوت', 128, 52);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px Cairo, sans-serif';
    ctx.fillText('بالبركة والرزق', 128, 88);

    // Tear-off date sheet
    ctx.fillStyle = '#b92b27';
    ctx.font = '900 92px Georgia, serif';
    ctx.fillText('15', 128, 224);
    ctx.fillStyle = '#1d2d25';
    ctx.font = '800 28px Cairo, sans-serif';
    ctx.fillText('الجمعة مباركة', 128, 294);
    ctx.fillStyle = '#6c5a44';
    ctx.font = '700 18px Cairo, sans-serif';
    ctx.fillText('أوقات الصلاة محترمة', 128, 330);

    ctx.strokeStyle = '#2d241b';
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, 252, 356);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export interface RegisterDisplay {
  texture: THREE.CanvasTexture;
  update: (totalDh: number, paidDh: number, changeDh: number, statusLabel: string) => void;
}

export function createRegisterDisplay(): RegisterDisplay {
  const c = makeCanvas(512, 224);
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;

  let lastKey = '';

  const update = (totalDh: number, paidDh: number, changeDh: number, statusLabel: string): void => {
    const t = Math.max(0, totalDh);
    const p = Math.max(0, paidDh);
    const ch = Math.max(0, changeDh);
    const key = `${t.toFixed(2)}|${p.toFixed(2)}|${ch.toFixed(2)}|${statusLabel}`;
    if (key === lastKey) return;
    lastKey = key;

    // Dark bezel frame
    ctx.fillStyle = '#0c1613';
    ctx.fillRect(0, 0, 512, 224);

    // Top emerald header bar
    ctx.fillStyle = '#145a3d';
    ctx.fillRect(10, 10, 492, 42);
    ctx.fillStyle = '#ffe599';
    ctx.font = '900 22px Cairo, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('مول الحانوت • لا كيس', 488, 32);
    ctx.fillStyle = '#9ef5c1';
    ctx.font = '800 18px Cairo, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(statusLabel, 24, 32);

    // Main total readout panel
    ctx.fillStyle = '#06140d';
    ctx.strokeStyle = '#266b4c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(10, 62, 492, 78, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(200, 238, 214, 0.72)';
    ctx.font = '800 20px Cairo, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('المجموع المطلوب', 486, 100);

    ctx.save();
    ctx.shadowColor = 'rgba(83,255,155,0.6)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#53ff9b';
    ctx.font = 'bold 46px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${t.toFixed(2)} DH`, 24, 102);
    ctx.restore();

    // Bottom split panels: Paid & Change
    const drawMini = (x: number, w: number, label: string, val: string, color: string): void => {
      ctx.fillStyle = '#081811';
      ctx.strokeStyle = '#1d4f38';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, 150, w, 64, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(218, 238, 224, 0.72)';
      ctx.font = '700 16px Cairo, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(label, x + w - 12, 169);
      ctx.fillStyle = color;
      ctx.font = 'bold 28px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(val, x + 12, 192);
    };
    drawMini(10, 240, 'المدفوع', `${p.toFixed(2)} DH`, '#ffd166');
    drawMini(262, 240, 'الصرف', `${ch.toFixed(2)} DH`, '#fff2a6');

    tex.needsUpdate = true;
  };

  update(0, 0, 0, 'مرحباً');
  return { texture: tex, update };
}

export function createReceiptTexture(): THREE.CanvasTexture {
  return cachedTex('pos_receipt_paper', () => {
    const c = makeCanvas(128, 220);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#faf8f2';
    ctx.fillRect(0, 0, 128, 220);
    ctx.fillStyle = '#242926';
    ctx.font = '900 15px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('مول الحانوت', 64, 24);
    ctx.fillStyle = '#5c6661';
    ctx.font = '700 10px monospace';
    ctx.fillText('----------------', 64, 42);
    ctx.textAlign = 'left';
    for (let i = 0; i < 6; i++) {
      const y = 60 + i * 18;
      ctx.fillStyle = '#404a45';
      ctx.fillRect(14, y, 52 - (i % 3) * 8, 6);
      ctx.fillRect(88, y, 26, 6);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#5c6661';
    ctx.fillText('----------------', 64, 174);
    ctx.fillStyle = '#145a3d';
    ctx.font = '900 14px Cairo, sans-serif';
    ctx.fillText('شكراً لكم', 64, 198);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}


