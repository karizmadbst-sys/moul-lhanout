import * as THREE from 'three';
import { PRODUCTS_BY_ID, roleLabelAr, type CustomerArch, type PlayerRole } from './data';
import {
  createAlarmFaceTexture,
  createAwningTexture,
  createBlanketTexture,
  createBreadTexture,
  createClockTexture,
  createFaceTexture,
  createFabricTexture,
  createHomeSignTexture,
  createNameplateTexture,
  createNightWindowTexture,
  createPlasterTexture,
  createPriceTagTexture,
  createProductLabelTexture,
  createRugTexture,
  createDigitalScaleDisplay,
  createHanoutPlaqueTexture,
  createMoroccanCalendarTexture,
  createReceiptTexture,
  createBedroomDoorSignTexture,
  createRegisterDisplay,
  createShopReturnSignTexture,
  createShopSignTexture,
  createShutterTexture,
  createSidewalkTileTexture,
  createSnackPacketTexture,
  createTerrazzoTexture,
  createWoodTexture,
  createZellijTexture,
} from './textures';
import { getPbrMaps } from './pbr';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ShelfStockEntry {
  productId: string;
  mesh: THREE.Group;
  hit: THREE.Mesh;
}

export interface ShopWorld {
  group: THREE.Group;
  bounds: ColliderBox;
  colliders: ColliderBox[];
  interactables: THREE.Mesh[];
  deliveredAnchor: THREE.Group;
  paymentBillGroup: THREE.Group;
  paymentRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  paymentHit: THREE.Mesh;
  paymentBaseZ: number;
  clockHandH: THREE.Mesh;
  clockHandM: THREE.Mesh;
  shutterCurtain: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  shutterLip: THREE.Mesh;
  shutterSwitchLight: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  shutterClosedHit: THREE.Mesh;
  shutterTopY: number;
  shutterMaxDrop: number;
  fridgeLight: THREE.PointLight;
  updateScaleDisplay: (weightKg: number, pricePerKg: number) => void;
  updateRegisterDisplay: (totalDh: number, paidDh: number, changeDh: number, statusLabel: string) => void;
  scaleRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  shelfStock: ShelfStockEntry[];
  queueSpots: THREE.Vector3[];
  spawnPoint: THREE.Vector3;
  exitPoint: THREE.Vector3;
}

export interface HomeWorld {
  group: THREE.Group;
  bounds: ColliderBox;
  colliders: ColliderBox[];
  interactables: THREE.Mesh[];
  spawnPoint: THREE.Vector3;
  spawnYaw: number;
  bedSleepPos: THREE.Vector3;
  wakeStandPos: THREE.Vector3;
  wakeYaw: number;
  wakePitch: number;
  lampLight: THREE.PointLight;
  ceilLight: THREE.PointLight;
  alarmClockGroup: THREE.Group;
  alarmBaseY: number;
  alarmHammer: THREE.Group;
  alarmGlowRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  alarmHit: THREE.Mesh;
  alarmHandH: THREE.Mesh;
  alarmHandM: THREE.Mesh;
  originX: number;
}

export type CustomerAnimState = 'walking' | 'angry' | 'happy' | 'impatient' | 'paying' | 'waiting';

export interface CustomerRig {
  root: THREE.Group;
  updateAnimation: (dt: number, elapsed: number, state: CustomerAnimState) => void;
  triggerRequestHand: () => void;
}

const _sharedGeos = new Map<string, THREE.BufferGeometry>();
const _sharedMats = new Map<string, THREE.Material>();

function sharedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  const hit = _sharedGeos.get(key);
  if (hit) return hit as T;
  const g = make();
  g.userData.shared = true;
  _sharedGeos.set(key, g);
  return g;
}

function sharedMat<T extends THREE.Material>(key: string, make: () => T): T {
  const hit = _sharedMats.get(key);
  if (hit) return hit as T;
  const m = make();
  m.userData.shared = true;
  _sharedMats.set(key, m);
  return m;
}

export function disposeSharedModelCaches(): void {
  for (const g of _sharedGeos.values()) g.dispose();
  _sharedGeos.clear();
  for (const m of _sharedMats.values()) m.dispose();
  _sharedMats.clear();
}

interface ColorPart {
  geo: THREE.BufferGeometry;
  color: string;
  matrix: THREE.Matrix4;
}

function mergeColorParts(parts: ColorPart[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    totalVerts += g.getAttribute('position').count;
    nonIndexed.push(g);
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  const col = new THREE.Color();

  let offset = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = nonIndexed[i];
    const p = parts[i];
    const posAttr = g.getAttribute('position');
    const normAttr = g.getAttribute('normal');
    normalMat.getNormalMatrix(p.matrix);
    col.set(p.color);
    for (let k = 0; k < posAttr.count; k++) {
      v.fromBufferAttribute(posAttr, k).applyMatrix4(p.matrix);
      n.fromBufferAttribute(normAttr, k).applyMatrix3(normalMat).normalize();
      const idx = (offset + k) * 3;
      positions[idx] = v.x;
      positions[idx + 1] = v.y;
      positions[idx + 2] = v.z;
      normals[idx] = n.x;
      normals[idx + 1] = n.y;
      normals[idx + 2] = n.z;
      colors[idx] = col.r;
      colors[idx + 1] = col.g;
      colors[idx + 2] = col.b;
    }
    offset += posAttr.count;
    if (g !== p.geo) g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

export function createProductMesh(productId: string, scale = 1): THREE.Group {
  const product = PRODUCTS_BY_ID[productId];
  const group = new THREE.Group();
  group.userData.productId = productId;
  const labelTex = createProductLabelTexture(product);

  if (productId === 'atay' || productId === 'sokkar' || productId === 'qahwa') {
    const w = productId === 'sokkar' ? 0.17 : 0.14;
    const h = productId === 'sokkar' ? 0.25 : 0.21;
    const d = 0.095;
    const faceMat = sharedMat(
      `prod:face:${productId}`,
      () => new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.45, metalness: 0.1 }),
    );
    const sideMat = sharedMat(
      `prod:side:${productId}`,
      () =>
        new THREE.MeshStandardMaterial({
          color: product.color,
          roughness: 0.5,
          metalness: 0.12,
        }),
    );
    const geo = sharedGeo(`prod:box:${productId}`, () => new THREE.BoxGeometry(w, h, d));
    const box = new THREE.Mesh(geo, [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat]);
    box.position.y = h / 2;
    group.add(box);
  } else if (productId === 'hlib') {
    const faceMat = sharedMat(
      'prod:face:hlib',
      () => new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.35 }),
    );
    const sideMat = sharedMat(
      'prod:side:hlib',
      () => new THREE.MeshStandardMaterial({ color: '#edf4fc', roughness: 0.4 }),
    );
    const box = new THREE.Mesh(
      sharedGeo('prod:box:hlib', () => new THREE.BoxGeometry(0.11, 0.23, 0.085)),
      [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat],
    );
    box.position.y = 0.115;
    group.add(box);
    const cap = new THREE.Mesh(
      sharedGeo('prod:cap:hlib', () => new THREE.CylinderGeometry(0.018, 0.018, 0.025, 8)),
      sharedMat('prod:capmat:hlib', () => new THREE.MeshStandardMaterial({ color: '#1864ab', roughness: 0.3 })),
    );
    cap.position.set(0.02, 0.24, 0.01);
    group.add(cap);
  } else if (productId === 'bimo') {
    const faceMat = sharedMat(
      'prod:face:bimo',
      () => new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.35 }),
    );
    const sideMat = sharedMat(
      'prod:side:bimo',
      () => new THREE.MeshStandardMaterial({ color: product.color, roughness: 0.4 }),
    );
    const box = new THREE.Mesh(
      sharedGeo('prod:box:bimo', () => new THREE.BoxGeometry(0.22, 0.085, 0.085)),
      [sideMat, sideMat, faceMat, faceMat, faceMat, faceMat],
    );
    box.position.y = 0.042;
    group.add(box);
  } else if (productId === 'khobz') {
    const breadMat = sharedMat(
      'prod:bread',
      () => new THREE.MeshStandardMaterial({ map: createBreadTexture(), roughness: 0.88 }),
    );
    const base = new THREE.Mesh(
      sharedGeo('prod:khobz:base', () => new THREE.CylinderGeometry(0.145, 0.155, 0.055, 10)),
      breadMat,
    );
    base.position.y = 0.028;
    group.add(base);
    const dome = new THREE.Mesh(
      sharedGeo(
        'prod:khobz:dome',
        () => new THREE.SphereGeometry(0.146, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.38),
      ),
      breadMat,
    );
    dome.scale.set(1, 0.28, 1);
    dome.position.y = 0.042;
    group.add(dome);
  } else if (productId === 'zit') {
    const oilMat = sharedMat(
      'prod:oil',
      () =>
        new THREE.MeshStandardMaterial({
          color: '#df9a18',
          roughness: 0.22,
          metalness: 0.06,
        }),
    );
    const body = new THREE.Mesh(
      sharedGeo('prod:zit:body', () => new THREE.CylinderGeometry(0.068, 0.072, 0.24, 12)),
      oilMat,
    );
    body.position.y = 0.12;
    group.add(body);
    const neck = new THREE.Mesh(
      sharedGeo('prod:zit:neck', () => new THREE.CylinderGeometry(0.028, 0.068, 0.07, 12)),
      oilMat,
    );
    neck.position.y = 0.275;
    group.add(neck);
    const label = new THREE.Mesh(
      sharedGeo('prod:zit:label', () => new THREE.CylinderGeometry(0.0715, 0.0715, 0.1, 12, 1, true)),
      sharedMat('prod:face:zit', () => new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.4 })),
    );
    label.position.y = 0.12;
    group.add(label);
    const cap = new THREE.Mesh(
      sharedGeo('prod:zit:cap', () => new THREE.CylinderGeometry(0.028, 0.028, 0.032, 10)),
      sharedMat('prod:capmat:zit', () => new THREE.MeshStandardMaterial({ color: '#c92a2a', roughness: 0.35 })),
    );
    cap.position.y = 0.322;
    group.add(cap);
  } else if (productId === 'ma') {
    const waterMat = sharedMat(
      'prod:water',
      () =>
        new THREE.MeshStandardMaterial({
          color: '#5ab8ea',
          roughness: 0.16,
          metalness: 0.08,
        }),
    );
    const body = new THREE.Mesh(
      sharedGeo('prod:ma:body', () => new THREE.CylinderGeometry(0.052, 0.056, 0.21, 12)),
      waterMat,
    );
    body.position.y = 0.105;
    group.add(body);
    const neck = new THREE.Mesh(
      sharedGeo('prod:ma:neck', () => new THREE.CylinderGeometry(0.02, 0.052, 0.06, 12)),
      waterMat,
    );
    neck.position.y = 0.24;
    group.add(neck);
    const label = new THREE.Mesh(
      sharedGeo('prod:ma:label', () => new THREE.CylinderGeometry(0.055, 0.055, 0.075, 12, 1, true)),
      sharedMat('prod:face:ma', () => new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.35 })),
    );
    label.position.y = 0.11;
    group.add(label);
    const cap = new THREE.Mesh(
      sharedGeo('prod:ma:cap', () => new THREE.CylinderGeometry(0.022, 0.022, 0.026, 8)),
      sharedMat('prod:capmat:ma', () => new THREE.MeshStandardMaterial({ color: '#145a9e', roughness: 0.3 })),
    );
    cap.position.y = 0.28;
    group.add(cap);
  } else if (productId === 'danone') {
    const cup = new THREE.Mesh(
      sharedGeo('prod:danone:cup', () => new THREE.CylinderGeometry(0.056, 0.044, 0.095, 8)),
      sharedMat('prod:cupmat:danone', () => new THREE.MeshStandardMaterial({ color: '#f7fafc', roughness: 0.28 })),
    );
    cup.position.y = 0.048;
    group.add(cup);
    const label = new THREE.Mesh(
      sharedGeo('prod:danone:label', () => new THREE.CylinderGeometry(0.054, 0.049, 0.045, 8, 1, true)),
      sharedMat('prod:face:danone', () => new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.35 })),
    );
    label.position.y = 0.055;
    group.add(label);
    const lid = new THREE.Mesh(
      sharedGeo('prod:danone:lid', () => new THREE.CylinderGeometry(0.059, 0.059, 0.008, 8)),
      sharedMat(
        'prod:lidmat:danone',
        () => new THREE.MeshStandardMaterial({ color: '#2c77c9', roughness: 0.28, metalness: 0.35 }),
      ),
    );
    lid.position.y = 0.098;
    group.add(lid);
  } else if (productId === 'bid') {
    const mat = sharedMat(
      'prod:bid:vcmat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
    );
    const geo = sharedGeo('prod:bid:merged', () => {
      const trayGeo = new THREE.BoxGeometry(0.24, 0.045, 0.17);
      const eggGeo = new THREE.SphereGeometry(0.032, 7, 5);
      const parts: ColorPart[] = [
        {
          geo: trayGeo,
          color: '#bca07b',
          matrix: new THREE.Matrix4().makeTranslation(0, 0.023, 0),
        },
      ];
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3(0.9, 1.22, 0.9);
      for (let i = -1; i <= 1; i++) {
        for (let j = -0.5; j <= 0.5; j++) {
          parts.push({
            geo: eggGeo,
            color: '#f1dfc6',
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(i * 0.072, 0.062, j * 0.074),
              q,
              s,
            ),
          });
        }
      }
      const merged = mergeColorParts(parts);
      trayGeo.dispose();
      eggGeo.dispose();
      return merged;
    });
    group.add(new THREE.Mesh(geo, mat));
  } else if (productId === 'teffah') {
    const mat = sharedMat(
      'prod:teffah:vcmat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.04 }),
    );
    const geo = sharedGeo('prod:teffah:merged', () => {
      const appleGeo = new THREE.SphereGeometry(0.052, 9, 7);
      const stemGeo = new THREE.CylinderGeometry(0.004, 0.006, 0.032, 5);
      const leafGeo = new THREE.BoxGeometry(0.036, 0.007, 0.02);
      const appleColors = ['#d62828', '#b81d24', '#e85535'];
      const offsets: [number, number, number, number][] = [
        [-0.058, 0.047, 0.032, 0],
        [0.058, 0.047, 0.032, 1],
        [0, 0.047, 0.062, 2],
        [-0.052, 0.047, -0.044, 1],
        [0.052, 0.047, -0.044, 0],
        [-0.024, 0.114, 0.014, 2],
        [0.032, 0.114, -0.01, 0],
      ];
      const parts: ColorPart[] = [];
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const one = new THREE.Vector3(1, 1, 1);
      const appleScale = new THREE.Vector3(1.04, 0.9, 1.04);
      for (const [ax, ay, az, mi] of offsets) {
        parts.push({
          geo: appleGeo,
          color: appleColors[mi],
          matrix: new THREE.Matrix4().compose(new THREE.Vector3(ax, ay, az), q, appleScale),
        });
        e.set(0, 0, (mi - 1) * 0.22);
        parts.push({
          geo: stemGeo,
          color: '#4a2c12',
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(ax, ay + 0.045, az),
            new THREE.Quaternion().setFromEuler(e),
            one,
          ),
        });
      }
      e.set(0.2, 0.4, 0.32);
      parts.push({
        geo: leafGeo,
        color: '#3b8d32',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(-0.002, 0.16, 0.014),
          new THREE.Quaternion().setFromEuler(e),
          one,
        ),
      });
      e.set(-0.18, -0.5, -0.25);
      parts.push({
        geo: leafGeo,
        color: '#3b8d32',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0.052, 0.16, -0.01),
          new THREE.Quaternion().setFromEuler(e),
          one,
        ),
      });
      const merged = mergeColorParts(parts);
      appleGeo.dispose();
      stemGeo.dispose();
      leafGeo.dispose();
      return merged;
    });
    group.add(new THREE.Mesh(geo, mat));
  } else if (productId === 'banane') {
    const mat = sharedMat(
      'prod:banane:vcmat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
    );
    const geo = sharedGeo('prod:banane:merged', () => {
      const bananaGeo = createSolidBananaGeometry();
      const tipGeo = new THREE.SphereGeometry(0.0085, 5, 4);
      const stemCapGeo = new THREE.CylinderGeometry(0.008, 0.011, 0.026, 5);
      const crownGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.135, 6);
      const bananaColors = ['#f4c82e', '#e9bb20', '#dccb2c'];
      const parts: ColorPart[] = [];
      const one = new THREE.Vector3(1, 1, 1);
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();

      // Lush solid Moroccan banana hand (مشط بنان) merged into 1 draw call
      for (let i = 0; i < 6; i++) {
        const f = i - 2.5;
        const isUpper = i >= 3;
        e.set(0.26, f * 0.08, f * 0.05);
        const parentMat = new THREE.Matrix4().compose(
          new THREE.Vector3(
            (isUpper ? i - 4 : i - 1) * 0.036,
            isUpper ? 0.072 : 0.036,
            isUpper ? -0.008 : 0.008,
          ),
          new THREE.Quaternion().setFromEuler(e),
          one,
        );
        parts.push({
          geo: bananaGeo,
          color: bananaColors[i % bananaColors.length],
          matrix: parentMat.clone(),
        });
        const tipLocal = new THREE.Matrix4().makeTranslation(0, -0.012, 0.086);
        parts.push({
          geo: tipGeo,
          color: '#4c3211',
          matrix: new THREE.Matrix4().multiplyMatrices(parentMat, tipLocal),
        });
        const stalkLocal = new THREE.Matrix4().compose(
          new THREE.Vector3(0, 0.006, -0.086),
          q.setFromEuler(new THREE.Euler(0.7, 0, 0)),
          one,
        );
        parts.push({
          geo: stemCapGeo,
          color: '#6b6f2b',
          matrix: new THREE.Matrix4().multiplyMatrices(parentMat, stalkLocal),
        });
      }

      e.set(0, 0, Math.PI / 2);
      parts.push({
        geo: crownGeo,
        color: '#4c3211',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0, 0.082, -0.085),
          new THREE.Quaternion().setFromEuler(e),
          one,
        ),
      });
      const merged = mergeColorParts(parts);
      bananaGeo.dispose();
      tipGeo.dispose();
      stemCapGeo.dispose();
      crownGeo.dispose();
      return merged;
    });
    group.add(new THREE.Mesh(geo, mat));
  } else if (productId === 'limoun') {
    const mat = sharedMat(
      'prod:limoun:vcmat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 }),
    );
    const geo = sharedGeo('prod:limoun:merged', () => {
      const orangeGeo = new THREE.SphereGeometry(0.056, 9, 7);
      const leafGeo = new THREE.BoxGeometry(0.04, 0.008, 0.022);
      const orangeColors = ['#f27c14', '#e5680c', '#fa9420'];
      const offsets: [number, number, number, number][] = [
        [-0.062, 0.052, 0.034, 0],
        [0.062, 0.052, 0.034, 1],
        [0, 0.052, 0.064, 2],
        [-0.056, 0.052, -0.046, 2],
        [0.056, 0.052, -0.046, 0],
        [-0.028, 0.122, 0.012, 1],
        [0.032, 0.122, -0.01, 0],
      ];
      const parts: ColorPart[] = [];
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const one = new THREE.Vector3(1, 1, 1);
      const oScale = new THREE.Vector3(1.03, 0.94, 1.03);
      for (const [ox, oy, oz, mi] of offsets) {
        parts.push({
          geo: orangeGeo,
          color: orangeColors[mi],
          matrix: new THREE.Matrix4().compose(new THREE.Vector3(ox, oy, oz), q, oScale),
        });
      }
      e.set(0.18, 0.42, 0.28);
      parts.push({
        geo: leafGeo,
        color: '#2f7a32',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(-0.004, 0.175, 0.012),
          new THREE.Quaternion().setFromEuler(e),
          one,
        ),
      });
      e.set(-0.14, -0.35, -0.25);
      parts.push({
        geo: leafGeo,
        color: '#2f7a32',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0.054, 0.174, -0.01),
          new THREE.Quaternion().setFromEuler(e),
          one,
        ),
      });
      const merged = mergeColorParts(parts);
      orangeGeo.dispose();
      leafGeo.dispose();
      return merged;
    });
    group.add(new THREE.Mesh(geo, mat));
  } else if (productId === 'inab') {
    const mat = sharedMat(
      'prod:inab:vcmat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.07 }),
    );
    const geo = sharedGeo('prod:inab:merged', () => {
      const grapeGeo = new THREE.SphereGeometry(0.028, 6, 5);
      const leafGeo = new THREE.BoxGeometry(0.062, 0.009, 0.05);
      const twigGeo = new THREE.CylinderGeometry(0.005, 0.007, 0.06, 5);
      const grapeColors = ['#6b2d91', '#4f1e70', '#833cad'];
      const coords: [number, number, number, number][] = [
        // Broad upper shoulder
        [-0.054, 0.128, 0.016, 0], [-0.018, 0.134, 0.036, 2], [0.024, 0.134, 0.032, 1], [0.054, 0.126, 0.012, 0],
        [-0.042, 0.126, -0.028, 1], [0, 0.132, -0.034, 2], [0.042, 0.126, -0.026, 0], [0, 0.138, 0, 1],
        // Full middle layer
        [-0.042, 0.092, 0.022, 2], [-0.004, 0.094, 0.034, 0], [0.034, 0.094, 0.022, 1],
        [-0.028, 0.09, -0.024, 0], [0.018, 0.09, -0.024, 2], [0, 0.095, 0, 1],
        // Lower taper
        [-0.026, 0.058, 0.012, 1], [0.018, 0.058, 0.012, 2], [-0.008, 0.056, -0.018, 0], [0.014, 0.054, -0.012, 1],
        // Tip berries
        [-0.01, 0.028, 0.004, 2], [0.012, 0.028, -0.004, 0],
      ];
      const parts: ColorPart[] = [];
      for (const [gx, gy, gz, mi] of coords) {
        parts.push({
          geo: grapeGeo,
          color: grapeColors[mi],
          matrix: new THREE.Matrix4().makeTranslation(gx, gy, gz),
        });
      }
      const one = new THREE.Vector3(1, 1, 1);
      parts.push({
        geo: twigGeo,
        color: '#5c3c1b',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0, 0.165, -0.008),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.18)),
          one,
        ),
      });
      parts.push({
        geo: leafGeo,
        color: '#4d9b36',
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(0.022, 0.162, 0.008),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0.35, -0.2)),
          one,
        ),
      });
      const merged = mergeColorParts(parts);
      grapeGeo.dispose();
      leafGeo.dispose();
      twigGeo.dispose();
      return merged;
    });
    group.add(new THREE.Mesh(geo, mat));
  }

  group.scale.setScalar(scale);
  return group;
}

export function createSolidBananaGeometry(): THREE.BufferGeometry {
  const segs = 10;
  const radial = 6;
  const p0 = new THREE.Vector3(0, 0, -0.082);
  const p1 = new THREE.Vector3(0, 0.058, 0);
  const p2 = new THREE.Vector3(0, -0.012, 0.086);

  const curvePoint = (t: number, out: THREE.Vector3): THREE.Vector3 => {
    const it = 1 - t;
    out.set(
      it * it * p0.x + 2 * it * t * p1.x + t * t * p2.x,
      it * it * p0.y + 2 * it * t * p1.y + t * t * p2.y,
      it * it * p0.z + 2 * it * t * p1.z + t * t * p2.z,
    );
    return out;
  };
  const curveTangent = (t: number, out: THREE.Vector3): THREE.Vector3 => {
    const it = 1 - t;
    out.set(
      2 * it * (p1.x - p0.x) + 2 * t * (p2.x - p1.x),
      2 * it * (p1.y - p0.y) + 2 * t * (p2.y - p1.y),
      2 * it * (p1.z - p0.z) + 2 * t * (p2.z - p1.z),
    );
    return out.normalize();
  };

  const radiusAt = (t: number): number => {
    if (t <= 0 || t >= 1) return 0;
    const body = Math.sin(Math.pow(t, 0.88) * Math.PI);
    return 0.004 + 0.0195 * Math.pow(body, 0.62);
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3(1, 0, 0);
  const norm = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curvePoint(t, pt);
    curveTangent(t, tan);
    norm.crossVectors(tan, right).normalize();
    const baseR = radiusAt(t);

    for (let j = 0; j <= radial; j++) {
      const u = j / radial;
      const theta = u * Math.PI * 2;
      // Subtle 5-sided ridge contour authentic to real bananas
      const ridge = baseR > 0 ? 1 + 0.06 * Math.cos(theta * 5) : 1;
      const r = baseR * ridge;
      const cx = Math.cos(theta) * r;
      const cy = Math.sin(theta) * r;
      positions.push(
        pt.x + right.x * cx + norm.x * cy,
        pt.y + right.y * cx + norm.y * cy,
        pt.z + right.z * cx + norm.z * cy,
      );
      uvs.push(u, t);
    }
  }

  const row = radial + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = i * row + (j + 1);
      const d = (i + 1) * row + (j + 1);
      // Outward winding verified against T x R frame
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createWeighedBagMesh(productId: string, weightKg: number): THREE.Group {
  const wrap = new THREE.Group();
  const s = Math.min(1.18, 0.85 + weightKg * 0.11);

  // Solid opaque Moroccan kraft-white market bag holding vibrant fruit clearly peeking out the top (no haze/transparency!)
  const bagMat = sharedMat(
    'prod:bag:solid',
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f2ead9',
        roughness: 0.78,
        metalness: 0.02,
      }),
  );
  const bagTrimMat = sharedMat(
    'prod:bag:trim',
    () =>
      new THREE.MeshStandardMaterial({
        color: '#17663b',
        roughness: 0.55,
      }),
  );
  const bagBody = new THREE.Mesh(
    sharedGeo('prod:bag:bodylow', () => new THREE.CylinderGeometry(0.118, 0.092, 0.11, 12)),
    bagMat,
  );
  bagBody.scale.set(s, s, s);
  bagBody.position.y = 0.055 * s;
  wrap.add(bagBody);

  const bagRim = new THREE.Mesh(
    sharedGeo('prod:bag:rimband', () => new THREE.CylinderGeometry(0.121, 0.119, 0.018, 12)),
    bagTrimMat,
  );
  bagRim.scale.set(s, 1, s);
  bagRim.position.y = 0.105 * s;
  wrap.add(bagRim);

  // Solid vibrant fruit resting cleanly above the bag collar
  const fruitScale = Math.min(1.18, 0.76 + weightKg * 0.12);
  const inner = createProductMesh(productId, fruitScale);
  inner.position.y = 0.09 * s;
  wrap.add(inner);

  // Short upright emerald tote handles on sides
  const handleGeo = sharedGeo('prod:bag:handle', () => new THREE.TorusGeometry(0.036, 0.006, 6, 12, Math.PI));
  for (const side of [-1, 1]) {
    const h = new THREE.Mesh(handleGeo, bagTrimMat);
    h.position.set(side * 0.095 * s, 0.108 * s, 0);
    h.rotation.y = Math.PI / 2;
    wrap.add(h);
  }
  return wrap;
}

export function buildShop(scene: THREE.Scene): ShopWorld {
  const shopGroup = new THREE.Group();
  scene.add(shopGroup);
  const colliders: ColliderBox[] = [];
  const interactables: THREE.Mesh[] = [];
  const shelfStock: ShelfStockEntry[] = [];

  function addCollider(cx: number, cz: number, w: number, d: number): void {
    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });
  }

  const roomW = 13.6;
  const roomD = 12.8;
  const roomH = 3.5;
  const frontZ = -3.8; // Keep storefront fixed so street/awning/queue stay 100% aligned
  const backWallZ = frontZ + roomD; // +9.0
  const centerZ = (frontZ + backWallZ) / 2; // +2.6

  const floorTex = createTerrazzoTexture();
  const zellijTex = createZellijTexture();
  const plasterTex = createPlasterTexture('#efe2c9');
  const woodTex = createWoodTexture('#7c4f2c', '#533018');
  const darkWoodTex = createWoodTexture('#59351a', '#3b210e');
  const awningTex = createAwningTexture();
  const signTex = createShopSignTexture();

  const plasterPbr = getPbrMaps('plaster', plasterTex.repeat.x, plasterTex.repeat.y);
  const zellijPbr = getPbrMaps('zellij', zellijTex.repeat.x, zellijTex.repeat.y);
  const woodPbr = getPbrMaps('wood', woodTex.repeat.x, woodTex.repeat.y);
  const darkWoodPbr = getPbrMaps('wood', darkWoodTex.repeat.x, darkWoodTex.repeat.y);
  const floorPbr = getPbrMaps('terrazzo', floorTex.repeat.x, floorTex.repeat.y);
  const marblePbr = getPbrMaps('marble', 2, 1);

  const plasterMat = new THREE.MeshStandardMaterial({
    map: plasterTex,
    normalMap: plasterPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: plasterPbr.roughnessMap,
    displacementMap: plasterPbr.displacementMap,
    displacementScale: 0.011,
    displacementBias: -0.0055,
    roughness: 1.0,
    envMapIntensity: 0.65,
  });
  const zellijMat = new THREE.MeshPhysicalMaterial({
    map: zellijTex,
    normalMap: zellijPbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: zellijPbr.roughnessMap,
    displacementMap: zellijPbr.displacementMap,
    displacementScale: 0.016,
    displacementBias: -0.006,
    roughness: 1.0,
    metalness: 0.06,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.25,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    normalMap: woodPbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: woodPbr.roughnessMap,
    roughness: 1.0,
    envMapIntensity: 0.75,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    map: darkWoodTex,
    normalMap: darkWoodPbr.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: darkWoodPbr.roughnessMap,
    roughness: 1.0,
    envMapIntensity: 0.75,
  });
  const marbleMat = new THREE.MeshPhysicalMaterial({
    color: '#ece6da',
    normalMap: marblePbr.normalMap,
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughnessMap: marblePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.15,
  });

  // Floor (subdivided for true PBR terrazzo slab-joint displacement relief)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(roomW, roomD, 36, 48),
    new THREE.MeshStandardMaterial({
      map: floorTex,
      normalMap: floorPbr.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: floorPbr.roughnessMap,
      displacementMap: floorPbr.displacementMap,
      displacementScale: 0.008,
      displacementBias: -0.004,
      roughness: 1.0,
      envMapIntensity: 0.9,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = centerZ;
  floor.receiveShadow = true;
  shopGroup.add(floor);

  // Ceiling & beams
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(roomW, roomD),
    new THREE.MeshStandardMaterial({ color: '#f4ecdc', roughness: 0.92 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, roomH, centerZ);
  shopGroup.add(ceiling);

  // Ceiling timber beams rendered via 1 single GPU InstancedMesh draw call
  const beamZs: number[] = [];
  for (let z = frontZ + 1.0; z <= backWallZ - 0.8; z += 1.4) beamZs.push(z);
  const beamGeo = new THREE.BoxGeometry(roomW, 0.14, 0.16);
  const beamInst = new THREE.InstancedMesh(beamGeo, darkWoodMat, beamZs.length);
  const beamDummy = new THREE.Object3D();
  for (let i = 0; i < beamZs.length; i++) {
    beamDummy.position.set(0, roomH - 0.07, beamZs[i]);
    beamDummy.updateMatrix();
    beamInst.setMatrixAt(i, beamDummy.matrix);
  }
  beamInst.instanceMatrix.needsUpdate = true;
  beamInst.computeBoundingSphere();
  shopGroup.add(beamInst);

  // Interior walls (left, right, back)
  function addWainscotWall(width: number, x: number, z: number, rotY: number): void {
    const wall = new THREE.Group();
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(width, roomH - 1.15, 28, 16), plasterMat);
    upper.position.y = 1.15 + (roomH - 1.15) / 2;
    upper.receiveShadow = true;
    wall.add(upper);

    const lower = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.15, 40, 12), zellijMat);
    lower.position.y = 1.15 / 2;
    lower.receiveShadow = true;
    wall.add(lower);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, 0.04), darkWoodMat);
    trim.position.set(0, 1.15, 0.02);
    wall.add(trim);

    wall.position.set(x, 0, z);
    wall.rotation.y = rotY;
    shopGroup.add(wall);
  }

  addWainscotWall(roomD, -roomW / 2, centerZ, Math.PI / 2);
  addWainscotWall(roomD, roomW / 2, centerZ, -Math.PI / 2);
  addWainscotWall(roomW, 0, backWallZ, Math.PI);

  // Storefront opening (front wall anchored at z = -3.8)
  const wallThick = 0.28; // spans z in [-3.94, -3.66]
  const openW = 4.0; // (x in [-2.0, 2.0])
  const sideWallW = (roomW - openW) / 2; // 3.3
  const openH = 2.85;

  const frontLeft = new THREE.Mesh(
    new THREE.BoxGeometry(sideWallW, roomH, wallThick),
    plasterMat,
  );
  frontLeft.position.set(-roomW / 2 + sideWallW / 2, roomH / 2, frontZ);
  frontLeft.castShadow = true;
  frontLeft.receiveShadow = true;
  shopGroup.add(frontLeft);

  const frontRight = new THREE.Mesh(
    new THREE.BoxGeometry(sideWallW, roomH, wallThick),
    plasterMat,
  );
  frontRight.position.set(roomW / 2 - sideWallW / 2, roomH / 2, frontZ);
  frontRight.castShadow = true;
  frontRight.receiveShadow = true;
  shopGroup.add(frontRight);

  // Lintel sits cleanly between frontLeft and frontRight (x in [-2.0, 2.0], y in [2.85, 3.5])
  const lintel = new THREE.Mesh(
    new THREE.BoxGeometry(openW, roomH - openH, wallThick),
    plasterMat,
  );
  lintel.position.set(0, openH + (roomH - openH) / 2, frontZ);
  lintel.castShadow = true;
  lintel.receiveShadow = true;
  shopGroup.add(lintel);

  // Door frame (wraps wall edges cleanly with zero coplanar overlap)
  const frameMat = new THREE.MeshStandardMaterial({ color: '#145a41', roughness: 0.45 });
  const frameW = 0.14;
  const frameD = wallThick + 0.06; // 0.34 (z in [-3.97, -3.63])
  const frameInnerHalfX = openW / 2 - frameW; // 1.86

  const frameL = new THREE.Mesh(new THREE.BoxGeometry(frameW, openH, frameD), frameMat);
  frameL.position.set(-(openW / 2 - frameW / 2), openH / 2, frontZ);
  frameL.receiveShadow = true;
  shopGroup.add(frameL);

  const frameR = new THREE.Mesh(new THREE.BoxGeometry(frameW, openH, frameD), frameMat);
  frameR.position.set(openW / 2 - frameW / 2, openH / 2, frontZ);
  frameR.receiveShadow = true;
  shopGroup.add(frameR);

  const frameTopH = 0.08;
  const frameTop = new THREE.Mesh(
    new THREE.BoxGeometry(openW - frameW * 2, frameTopH, frameD),
    frameMat,
  );
  frameTop.position.set(0, openH - frameTopH / 2, frontZ);
  frameTop.receiveShadow = true;
  shopGroup.add(frameTop);

  // Granite threshold strip bridging interior floor and exterior sidewalk cleanly
  const threshold = new THREE.Mesh(
    new THREE.BoxGeometry(frameInnerHalfX * 2, 0.016, frameD),
    new THREE.MeshStandardMaterial({ color: '#b9ae9b', roughness: 0.55 }),
  );
  threshold.position.set(0, 0.008, frontZ);
  threshold.receiveShadow = true;
  shopGroup.add(threshold);

  // Rolled-up metal shutter housing (rideau) nested cleanly inside the door frame under frameTop
  const shutterW = frameInnerHalfX * 2 - 0.02; // 3.70, clears both side frames
  const shutterH = 0.28;
  const shutterTopY = openH - frameTopH; // 2.77
  const shutterY = shutterTopY - shutterH / 2; // 2.63 (y in [2.49, 2.77])
  const shutterPbr = getPbrMaps('shutter', 2, 2);
  const shutterMat = new THREE.MeshStandardMaterial({
    color: '#4c5e5a',
    metalness: 0.78,
    roughness: 0.34,
    envMapIntensity: 1.2,
  });
  const shutter = new THREE.Mesh(
    new THREE.BoxGeometry(shutterW, shutterH, 0.16),
    shutterMat,
  );
  shutter.position.set(0, shutterY, frontZ + 0.04);
  shutter.castShadow = true;
  shopGroup.add(shutter);

  // Animated ribbed curtain that drops smoothly from shutterTopY down to y = 0
  const shutterCurtainTex = createShutterTexture();
  const shutterCurtainMat = new THREE.MeshStandardMaterial({
    map: shutterCurtainTex,
    normalMap: shutterPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: shutterPbr.roughnessMap,
    displacementMap: shutterPbr.displacementMap,
    displacementScale: 0.011,
    displacementBias: -0.0055,
    metalness: 0.72,
    roughness: 1.0,
    envMapIntensity: 1.2,
  });
  const shutterCurtain = new THREE.Mesh(
    new THREE.BoxGeometry(shutterW - 0.02, 1, 0.055, 8, 28, 1),
    shutterCurtainMat,
  );
  shutterCurtain.position.set(0, shutterTopY - 0.02, frontZ + 0.02);
  shutterCurtain.scale.y = 0.04;
  shutterCurtain.visible = false;
  shutterCurtain.castShadow = true;
  shutterCurtain.receiveShadow = true;
  shopGroup.add(shutterCurtain);

  const shutterLip = new THREE.Mesh(
    new THREE.BoxGeometry(shutterW, 0.035, 0.19),
    new THREE.MeshStandardMaterial({ color: '#394945', metalness: 0.65, roughness: 0.38 }),
  );
  shutterLip.position.set(0, shutterY - shutterH / 2 - 0.0175, frontZ + 0.04);
  shopGroup.add(shutterLip);

  // Wall shutter switch box inside frontLeft wall
  const switchBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.28, 0.09),
    new THREE.MeshStandardMaterial({ color: '#2b312f', roughness: 0.48, metalness: 0.35 }),
  );
  switchBox.position.set(-2.22, 1.32, frontZ + wallThick / 2 + 0.045);
  shopGroup.add(switchBox);

  const shutterSwitchLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.12, 0.03),
    new THREE.MeshStandardMaterial({
      color: '#36d47d',
      emissive: '#22a85f',
      emissiveIntensity: 0.9,
      roughness: 0.3,
    }),
  );
  shutterSwitchLight.position.set(-2.22, 1.34, frontZ + wallThick / 2 + 0.095);
  shopGroup.add(shutterSwitchLight);

  const shutterSwitchHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.56, 0.3),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  shutterSwitchHit.position.set(-2.22, 1.32, frontZ + wallThick / 2 + 0.08);
  shutterSwitchHit.userData = {
    interactType: 'shutter',
    label: 'سد / فتح الحانوت (الريدو)',
  };
  shopGroup.add(shutterSwitchHit);
  interactables.push(shutterSwitchHit);

  // Secondary upper-bar hitbox so looking at the shutter bar works effortlessly
  const shutterTopHit = new THREE.Mesh(
    new THREE.BoxGeometry(3.55, 0.42, 0.28),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  shutterTopHit.position.set(0, shutterY, frontZ + 0.05);
  shutterTopHit.userData = {
    interactType: 'shutter',
    label: 'سد / فتح الحانوت (الريدو)',
  };
  shopGroup.add(shutterTopHit);
  interactables.push(shutterTopHit);

  // Curtain hitbox enabled only while the shop is closed so reopening is easy
  const shutterClosedHit = new THREE.Mesh(
    new THREE.BoxGeometry(shutterW - 0.1, 2.35, 0.18),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  shutterClosedHit.position.set(0, 1.25, frontZ + 0.06);
  shutterClosedHit.visible = false;
  shutterClosedHit.userData = {
    interactType: 'shutter',
    label: 'فتح الحانوت (الريدو)',
  };
  shopGroup.add(shutterClosedHit);
  interactables.push(shutterClosedHit);

  // Left-wall carved Moroccan door leading home (Bab D-Dar • الدار)
  // Clear space on left wall is z in [-3.66, -1.05] (between frontLeft and fridge)
  const homeDoorZ = -2.35;
  const homeDoorX = -roomW / 2 + 0.04;
  const homeFrameMat = new THREE.MeshStandardMaterial({ color: '#5b361a', roughness: 0.65 });
  const homeDoorMat = new THREE.MeshStandardMaterial({ color: '#154f39', roughness: 0.55 });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d9b14c',
    metalness: 0.9,
    roughness: 0.22,
    envMapIntensity: 1.45,
  });

  const hdTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 1.12), homeFrameMat);
  hdTop.position.set(homeDoorX + 0.03, 2.18, homeDoorZ);
  shopGroup.add(hdTop);

  const hdLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.18, 0.09), homeFrameMat);
  hdLeft.position.set(homeDoorX + 0.03, 1.09, homeDoorZ - 0.52);
  shopGroup.add(hdLeft);

  const hdRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.18, 0.09), homeFrameMat);
  hdRight.position.set(homeDoorX + 0.03, 1.09, homeDoorZ + 0.52);
  shopGroup.add(hdRight);

  const hdPanel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.13, 0.96), homeDoorMat);
  hdPanel.position.set(homeDoorX + 0.02, 1.065, homeDoorZ);
  hdPanel.receiveShadow = true;
  shopGroup.add(hdPanel);

  // Decorative recessed carved panels
  const panelTrimMat = new THREE.MeshStandardMaterial({ color: '#0f3b2a', roughness: 0.6 });
  for (const py of [0.62, 1.48]) {
    const inset = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.62, 0.64), panelTrimMat);
    inset.position.set(homeDoorX + 0.068, py, homeDoorZ);
    shopGroup.add(inset);
  }

  // Brass doorknob & keyhole plate
  const hdPlate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.05), brassMat);
  hdPlate.position.set(homeDoorX + 0.075, 1.02, homeDoorZ + 0.34);
  shopGroup.add(hdPlate);
  const hdKnob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), brassMat);
  hdKnob.position.set(homeDoorX + 0.11, 1.04, homeDoorZ + 0.34);
  shopGroup.add(hdKnob);

  // Plaque above Bab D-Dar
  const homeSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.28, 0.9),
    new THREE.MeshStandardMaterial({ map: createHomeSignTexture(), roughness: 0.42 }),
  );
  homeSign.position.set(homeDoorX + 0.05, 2.48, homeDoorZ);
  shopGroup.add(homeSign);

  // Cozy warm sconce lantern beside Bab D-Dar
  const sconceGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.04, 0.18, 6),
    new THREE.MeshStandardMaterial({
      color: '#ffdf9e',
      emissive: '#ffb84d',
      emissiveIntensity: 1.2,
    }),
  );
  sconceGlow.position.set(homeDoorX + 0.14, 1.92, homeDoorZ + 0.64);
  shopGroup.add(sconceGlow);

  const homeDoorHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 2.25, 1.06),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  homeDoorHit.position.set(homeDoorX + 0.14, 1.12, homeDoorZ);
  homeDoorHit.userData = {
    interactType: 'home_door',
    label: 'باب الدار (سير تنعس)',
  };
  shopGroup.add(homeDoorHit);
  interactables.push(homeDoorHit);

  // Outdoor sidewalk starts flush outside the front wall (z = -3.94), strictly below interior floor (y = 0)
  const sidewalkD = 1.5;
  const sidewalkH = 0.08;
  const sidewalkFrontZ = frontZ - wallThick / 2; // -3.94
  const sidewalkTopY = -0.01;

  const extSidewalkPbr = getPbrMaps('sidewalk', 5, 1);
  const extSidewalkTex = createSidewalkTileTexture();
  extSidewalkTex.repeat.set(5, 1);
  const sidewalk = new THREE.Mesh(
    new THREE.BoxGeometry(14, sidewalkH, sidewalkD, 24, 1, 6),
    new THREE.MeshStandardMaterial({
      map: extSidewalkTex,
      normalMap: extSidewalkPbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: extSidewalkPbr.roughnessMap,
      displacementMap: extSidewalkPbr.displacementMap,
      displacementScale: 0.02,
      displacementBias: -0.01,
      roughness: 0.9,
    }),
  );
  sidewalk.position.set(0, sidewalkTopY - sidewalkH / 2, sidewalkFrontZ - sidewalkD / 2);
  sidewalk.receiveShadow = true;
  shopGroup.add(sidewalk);

  // Road, realistic Moroccan city buildings, fruit cart, vendor & passersby are built in neighborhood.ts

  // Awning tilts outward and downward toward the street, mounted flush outside the storefront wall
  const awningD = 1.35;
  const awningAngle = -0.28;
  const awningWallY = 2.98;
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.06, awningD),
    new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.78 }),
  );
  awning.position.set(
    0,
    awningWallY - (awningD / 2) * Math.sin(-awningAngle),
    sidewalkFrontZ - (awningD / 2) * Math.cos(awningAngle) - 0.02,
  );
  awning.rotation.x = awningAngle;
  awning.castShadow = true;
  awning.receiveShadow = true;
  shopGroup.add(awning);

  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 1, 0.12),
    new THREE.MeshPhysicalMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: new THREE.Color('#fff0cc'),
      emissiveIntensity: 0.34,
      roughness: 0.28,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    }),
  );
  signBoard.position.set(0, 3.55, frontZ - 0.22);
  signBoard.castShadow = true;
  shopGroup.add(signBoard);

  // Exterior orange crate (resting on sidewalk top y = -0.01)
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 0.48), woodMat);
  crate.position.set(2.55, sidewalkTopY + 0.21, frontZ - 0.55);
  crate.castShadow = true;
  crate.receiveShadow = true;
  shopGroup.add(crate);

  const orangeGeo = new THREE.SphereGeometry(0.068, 7, 6);
  const orangeInstMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.46,
    clearcoat: 0.22,
    clearcoatRoughness: 0.45,
  });
  const extOranges = new THREE.InstancedMesh(orangeGeo, orangeInstMat, 8);
  const extDummy = new THREE.Object3D();
  const extColor = new THREE.Color();
  for (let i = 0; i < 8; i++) {
    extDummy.position.set(
      2.35 + (i % 4) * 0.13,
      sidewalkTopY + 0.47 + (i > 3 ? 0.04 : 0),
      frontZ - 0.65 + Math.floor(i / 4) * 0.18,
    );
    extDummy.rotation.set(i * 0.4, i * 0.8, 0);
    extDummy.scale.setScalar(0.92 + (i % 3) * 0.07);
    extDummy.updateMatrix();
    extOranges.setMatrixAt(i, extDummy.matrix);
    extColor.set('#e67e22').offsetHSL((i % 3 - 1) * 0.015, 0, (i % 2) * 0.03);
    extOranges.setColorAt(i, extColor);
  }
  extOranges.instanceMatrix.needsUpdate = true;
  if (extOranges.instanceColor) extOranges.instanceColor.needsUpdate = true;
  extOranges.computeBoundingSphere();
  extOranges.castShadow = true;
  shopGroup.add(extOranges);

  // Exterior potted plant (resting on sidewalk top y = -0.01)
  const extPotPbr = getPbrMaps('stone', 1, 1);
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.17, 0.36, 10),
    new THREE.MeshStandardMaterial({
      color: '#b55c38',
      roughness: 0.82,
      normalMap: extPotPbr.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: extPotPbr.roughnessMap,
    }),
  );
  pot.position.set(-2.55, sidewalkTopY + 0.18, frontZ - 0.58);
  pot.castShadow = true;
  pot.receiveShadow = true;
  shopGroup.add(pot);

  const leafMat = new THREE.MeshStandardMaterial({ color: '#2e6f3e', roughness: 0.78 });
  for (let i = 0; i < 5; i++) {
    const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 - i * 0.02, 0), leafMat);
    leaf.position.set(
      -2.55 + (i % 2 === 0 ? -0.07 : 0.07),
      sidewalkTopY + 0.53 + i * 0.08,
      frontZ - 0.58 + (i > 2 ? 0.06 : -0.04),
    );
    leaf.castShadow = true;
    shopGroup.add(leaf);
  }

  // Pendant lamp over counter
  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.9, 8),
    new THREE.MeshStandardMaterial({ color: '#1b1b1b' }),
  );
  cord.position.set(-0.2, roomH - 0.45, -1.35);
  shopGroup.add(cord);

  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 0.2, 20, 1, true),
    new THREE.MeshStandardMaterial({
      color: '#c99b42',
      metalness: 0.65,
      roughness: 0.3,
      side: THREE.DoubleSide,
    }),
  );
  shade.position.set(-0.2, roomH - 0.92, -1.35);
  shopGroup.add(shade);

  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 12, 12),
    new THREE.MeshStandardMaterial({
      color: '#fff3d4',
      emissive: '#ffcf70',
      emissiveIntensity: 1.1,
    }),
  );
  bulb.position.set(-0.2, roomH - 0.96, -1.35);
  shopGroup.add(bulb);

  // Back wall clock (raised cleanly above the back-wall fruit stand canopy)
  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 28),
    new THREE.MeshStandardMaterial({ map: createClockTexture(), roughness: 0.4 }),
  );
  clockFace.position.set(0, 2.74, backWallZ - 0.05);
  clockFace.rotation.y = Math.PI;
  shopGroup.add(clockFace);

  const clockHandH = new THREE.Mesh(
    new THREE.BoxGeometry(0.025, 0.16, 0.01),
    new THREE.MeshStandardMaterial({ color: '#1a1a1a' }),
  );
  clockHandH.position.set(0, 2.74, backWallZ - 0.06);
  shopGroup.add(clockHandH);

  const clockHandM = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.24, 0.01),
    new THREE.MeshStandardMaterial({ color: '#9c2424' }),
  );
  clockHandM.position.set(0, 2.74, backWallZ - 0.065);
  shopGroup.add(clockHandM);

  // Main counter (widened to fit the 3D Digital Price-Computing Scale prominently)
  const counterX = -0.15;
  const counterZ = -1.35;
  const counterW = 4.2;
  const counterD = 0.85;
  const counterH = 1.02;

  const counterBody = new THREE.Mesh(
    new THREE.BoxGeometry(counterW, counterH - 0.06, counterD),
    woodMat,
  );
  counterBody.position.set(counterX, (counterH - 0.06) / 2, counterZ);
  counterBody.castShadow = true;
  counterBody.receiveShadow = true;
  shopGroup.add(counterBody);

  const counterFrontTile = new THREE.Mesh(
    new THREE.PlaneGeometry(counterW - 0.16, 0.65),
    zellijMat,
  );
  counterFrontTile.position.set(counterX, 0.5, counterZ - counterD / 2 - 0.008);
  counterFrontTile.rotation.y = Math.PI;
  shopGroup.add(counterFrontTile);

  const counterTop = new THREE.Mesh(
    new THREE.BoxGeometry(counterW + 0.12, 0.08, counterD + 0.12),
    marbleMat,
  );
  counterTop.position.set(counterX, counterH - 0.02, counterZ);
  counterTop.castShadow = true;
  counterTop.receiveShadow = true;
  shopGroup.add(counterTop);

  addCollider(counterX, counterZ, counterW + 0.14, counterD + 0.14);

  // Realistic Moroccan Grocery POS Cash Register (لا كيس واقعية)
  const registerDisplay = createRegisterDisplay();
  const register = new THREE.Group();
  const regMetalMat = new THREE.MeshStandardMaterial({ color: '#242b29', roughness: 0.38, metalness: 0.55 });
  const regShellMat = new THREE.MeshStandardMaterial({ color: '#353e3b', roughness: 0.34, metalness: 0.32 });
  const regTrimMat = new THREE.MeshStandardMaterial({ color: '#145a3d', roughness: 0.38, metalness: 0.22 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#d8e0dc', roughness: 0.2, metalness: 0.88 });

  // Heavy steel cash drawer box
  const regDrawer = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.115, 0.4), regMetalMat);
  regDrawer.position.y = 0.0575;
  regDrawer.castShadow = true;
  regDrawer.receiveShadow = true;
  register.add(regDrawer);

  // Drawer front faceplate seam, brushed steel handle lip, and round chrome key lock facing shopkeeper (+Z)
  const drawerFace = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.092, 0.016), regShellMat);
  drawerFace.position.set(0, 0.057, 0.204);
  register.add(drawerFace);
  const drawerHandle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.014, 0.022), chromeMat);
  drawerHandle.position.set(0, 0.038, 0.214);
  register.add(drawerHandle);
  const keyLock = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.014, 10), chromeMat);
  keyLock.rotation.x = Math.PI / 2;
  keyLock.position.set(-0.18, 0.068, 0.214);
  register.add(keyLock);
  // Subtle metallic key inserted in lock
  const lockKey = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.026), brassMat);
  lockKey.position.set(-0.18, 0.068, 0.228);
  register.add(lockKey);

  // Sloped ergonomic POS keypad console
  const consoleBase = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.29), regShellMat);
  consoleBase.position.set(0, 0.175, -0.02);
  consoleBase.castShadow = true;
  register.add(consoleBase);
  const keypadBed = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.17), regMetalMat);
  keypadBed.position.set(-0.06, 0.225, 0.085);
  keypadBed.rotation.x = 0.34;
  register.add(keypadBed);

  // Tactile raised keypad matrix merged into 1 single draw call
  const kGeo = new THREE.BoxGeometry(0.036, 0.015, 0.026);
  const kParts: ColorPart[] = [];
  const kQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.34, 0, 0));
  const kOne = new THREE.Vector3(1, 1, 1);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      const color =
        c === 4
          ? r === 3
            ? '#27a35e'
            : r === 0
              ? '#cc3b3b'
              : r === 1
                ? '#e6a52c'
                : '#2a72b8'
          : '#eff3f0';
      kParts.push({
        geo: kGeo,
        color,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(-0.145 + c * 0.044, 0.264 - r * 0.012, 0.035 + r * 0.034),
          kQuat,
          kOne,
        ),
      });
    }
  }
  const mergedRegKeys = mergeColorParts(kParts);
  kGeo.dispose();
  register.add(
    new THREE.Mesh(mergedRegKeys, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 })),
  );

  // Thermal receipt printer bay on the right side of the console with printed paper ticket sticking out!
  const printerBay = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.08, 0.16), regMetalMat);
  printerBay.position.set(0.14, 0.23, 0.04);
  register.add(printerBay);
  const receiptSlot = new THREE.Mesh(
    new THREE.BoxGeometry(0.095, 0.01, 0.018),
    new THREE.MeshBasicMaterial({ color: '#050706' }),
  );
  receiptSlot.position.set(0.14, 0.272, 0.02);
  register.add(receiptSlot);
  const receiptPaper = new THREE.Mesh(
    new THREE.PlaneGeometry(0.082, 0.13),
    new THREE.MeshStandardMaterial({
      map: createReceiptTexture(),
      roughness: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  receiptPaper.position.set(0.14, 0.328, 0.038);
  receiptPaper.rotation.x = -0.26;
  register.add(receiptPaper);

  // Angled main backlit POS operator touchscreen facing shopkeeper (+Z)
  const screenStand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.06), chromeMat);
  screenStand.position.set(-0.04, 0.295, -0.09);
  register.add(screenStand);
  const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.185, 0.032), regMetalMat);
  screenFrame.position.set(-0.04, 0.39, -0.08);
  screenFrame.rotation.x = -0.22;
  screenFrame.castShadow = true;
  register.add(screenFrame);
  const screenTrim = new THREE.Mesh(new THREE.BoxGeometry(0.368, 0.014, 0.038), regTrimMat);
  screenTrim.position.set(-0.04, 0.482, -0.1);
  screenTrim.rotation.x = -0.22;
  register.add(screenTrim);
  const posScreenMat = new THREE.MeshBasicMaterial({ map: registerDisplay.texture });
  const operatorScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.145), posScreenMat);
  operatorScreen.position.set(-0.04, 0.39, -0.062);
  operatorScreen.rotation.x = -0.22;
  register.add(operatorScreen);

  // Raised swivel customer display pole facing customers (-Z)
  const custPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.28, 10), chromeMat);
  custPole.position.set(0.16, 0.32, -0.12);
  register.add(custPole);
  const custHead = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.036), regMetalMat);
  custHead.position.set(0.16, 0.46, -0.12);
  register.add(custHead);
  const custScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.072), posScreenMat);
  custScreen.rotation.y = Math.PI;
  custScreen.position.set(0.16, 0.46, -0.139);
  register.add(custScreen);

  // Compact handheld barcode scanner resting neatly in a cradle beside the cash drawer
  const scannerCradle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.08), regMetalMat);
  scannerCradle.position.set(-0.3, 0.015, 0.06);
  register.add(scannerCradle);
  const scannerHandle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.11, 0.032), regMetalMat);
  scannerHandle.position.set(-0.3, 0.075, 0.06);
  scannerHandle.rotation.x = -0.28;
  register.add(scannerHandle);
  const scannerHead = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.08), regShellMat);
  scannerHead.position.set(-0.3, 0.132, 0.082);
  register.add(scannerHead);
  const scannerLaser = new THREE.Mesh(
    new THREE.PlaneGeometry(0.032, 0.018),
    new THREE.MeshBasicMaterial({ color: '#ff3b30' }),
  );
  scannerLaser.position.set(-0.3, 0.132, 0.123);
  register.add(scannerLaser);

  register.position.set(counterX + 1.48, counterH + 0.02, counterZ + 0.02);
  shopGroup.add(register);

  const registerHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.62, 0.58),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  registerHit.position.set(counterX + 1.48, counterH + 0.3, counterZ + 0.02);
  registerHit.userData = { interactType: 'register', label: 'لا كيس (الصرف)' };
  shopGroup.add(registerHit);
  interactables.push(registerHit);

  // Service tray
  const trayGroup = new THREE.Group();
  const trayInner = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.035, 0.55),
    new THREE.MeshStandardMaterial({ color: '#15543e', roughness: 0.35 }),
  );
  trayInner.position.y = 0.018;
  trayInner.receiveShadow = true;
  trayGroup.add(trayInner);

  const trayRim = new THREE.Mesh(
    new THREE.BoxGeometry(1.01, 0.022, 0.61),
    new THREE.MeshStandardMaterial({ color: '#c9a252', metalness: 0.6, roughness: 0.32 }),
  );
  trayRim.position.y = 0.011;
  trayGroup.add(trayRim);

  trayGroup.position.set(counterX - 0.1, counterH + 0.02, counterZ);
  shopGroup.add(trayGroup);

  const counterHit = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.55, 0.78),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  counterHit.position.set(counterX - 0.1, counterH + 0.25, counterZ);
  counterHit.userData = { interactType: 'counter', label: 'عطي للكليان' };
  shopGroup.add(counterHit);
  interactables.push(counterHit);

  const deliveredAnchor = new THREE.Group();
  deliveredAnchor.position.set(counterX - 0.1, counterH + 0.055, counterZ);
  shopGroup.add(deliveredAnchor);

  // Payment bill anchor, glowing ring, and payment hitbox
  const paymentX = counterX + 0.65;
  const paymentY = counterH + 0.045;
  const paymentBaseZ = counterZ + 0.14;

  const paymentBillGroup = new THREE.Group();
  paymentBillGroup.position.set(paymentX, paymentY, paymentBaseZ);
  shopGroup.add(paymentBillGroup);

  const paymentRing = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.23, 28),
    new THREE.MeshBasicMaterial({
      color: '#f0d895',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  paymentRing.rotation.x = -Math.PI / 2;
  paymentRing.position.set(paymentX, counterH + 0.026, paymentBaseZ);
  paymentRing.visible = false;
  shopGroup.add(paymentRing);

  const paymentHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.34, 0.34),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  paymentHit.position.set(paymentX, counterH + 0.15, paymentBaseZ);
  paymentHit.userData = { interactType: 'payment', label: 'خد الفلوس (الصرف)' };
  paymentHit.visible = false;
  shopGroup.add(paymentHit);
  interactables.push(paymentHit);

  // Red ledger notebook (El Karnet)
  const ledger = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.035, 0.34),
    new THREE.MeshStandardMaterial({ color: '#8f2d2d', roughness: 0.78 }),
  );
  ledger.position.set(counterX - 0.9, counterH + 0.038, counterZ + 0.22);
  ledger.rotation.y = 0.18;
  shopGroup.add(ledger);

  // 3D Commercial Digital Price-Computing Scale (الميزان الرقمي) on the left side of the counter
  const scaleX = counterX - 1.54;
  const scaleZ = counterZ + 0.02;
  const scaleGroup = new THREE.Group();
  const scaleBodyMat = new THREE.MeshStandardMaterial({
    color: '#edf2ef',
    roughness: 0.32,
    metalness: 0.08,
  });
  const scaleEmeraldMat = new THREE.MeshStandardMaterial({
    color: '#145a3b',
    roughness: 0.38,
    metalness: 0.2,
  });
  const scaleDarkMat = new THREE.MeshStandardMaterial({
    color: '#1d2622',
    roughness: 0.36,
    metalness: 0.35,
  });
  const scaleSteelMat = new THREE.MeshStandardMaterial({
    color: '#d8e0dc',
    metalness: 0.85,
    roughness: 0.22,
  });

  // Main ABS chassis
  const scaleChassis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.42), scaleBodyMat);
  scaleChassis.position.y = 0.05;
  scaleChassis.castShadow = true;
  scaleChassis.receiveShadow = true;
  scaleGroup.add(scaleChassis);

  // Front emerald accent skirt & keypad console facing the shopkeeper (+Z)
  const keypadSlope = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.085, 0.12), scaleEmeraldMat);
  keypadSlope.position.set(0, 0.068, 0.185);
  keypadSlope.rotation.x = 0.48;
  scaleGroup.add(keypadSlope);

  // Tactile mini keys merged into 1 single draw call
  const keyGeo = new THREE.BoxGeometry(0.036, 0.012, 0.022);
  const skParts: ColorPart[] = [];
  const skQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.48, 0, 0));
  const skOne = new THREE.Vector3(1, 1, 1);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 6; c++) {
      const color =
        c === 5
          ? r === 0
            ? '#c83e3e'
            : '#27a35e'
          : c === 4 && r === 1
            ? '#e6a52c'
            : '#f3f7f4';
      skParts.push({
        geo: keyGeo,
        color,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(-0.14 + c * 0.056, 0.095 - r * 0.017, 0.168 + r * 0.031),
          skQuat,
          skOne,
        ),
      });
    }
  }
  const mergedScaleKeys = mergeColorParts(skParts);
  keyGeo.dispose();
  scaleGroup.add(
    new THREE.Mesh(mergedScaleKeys, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 })),
  );

  // Rubber feet under the flat brushed stainless steel weighing pan (merged into 1 draw call)
  const footGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.025, 6);
  const footParts: ColorPart[] = [];
  for (const fx of [-0.16, 0.16]) {
    for (const fz of [-0.1, 0.08]) {
      footParts.push({
        geo: footGeo,
        color: '#25292d',
        matrix: new THREE.Matrix4().makeTranslation(fx, 0.112, fz),
      });
    }
  }
  const mergedFeet = mergeColorParts(footParts);
  footGeo.dispose();
  scaleGroup.add(new THREE.Mesh(mergedFeet, scaleDarkMat));
  // Wide flat stainless steel weighing pan with raised side edges
  const panDeck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.024, 0.28), scaleSteelMat);
  panDeck.position.set(0, 0.132, -0.01);
  panDeck.castShadow = true;
  panDeck.receiveShadow = true;
  scaleGroup.add(panDeck);

  const panBackGuard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.042, 0.016), scaleSteelMat);
  panBackGuard.position.set(0, 0.162, -0.142);
  scaleGroup.add(panBackGuard);

  // Rear brushed-steel display column
  const scaleCol = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.34, 14), scaleSteelMat);
  scaleCol.position.set(0, 0.25, -0.185);
  scaleCol.castShadow = true;
  scaleGroup.add(scaleCol);

  // Dual-sided digital LED display hood mounted on top of column
  const digitalScaleDisplay = createDigitalScaleDisplay();
  const displayHood = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.165, 0.07), scaleDarkMat);
  displayHood.position.set(0, 0.44, -0.185);
  displayHood.castShadow = true;
  scaleGroup.add(displayHood);

  const displayTrim = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.016, 0.076), scaleEmeraldMat);
  displayTrim.position.set(0, 0.525, -0.185);
  scaleGroup.add(displayTrim);

  const ledScreenMat = new THREE.MeshBasicMaterial({ map: digitalScaleDisplay.texture });
  const frontLedScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.132), ledScreenMat);
  frontLedScreen.position.set(0, 0.44, -0.149);
  scaleGroup.add(frontLedScreen);

  const backLedScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.132), ledScreenMat);
  backLedScreen.rotation.y = Math.PI;
  backLedScreen.position.set(0, 0.44, -0.221);
  scaleGroup.add(backLedScreen);

  scaleGroup.position.set(scaleX, counterH + 0.02, scaleZ);
  shopGroup.add(scaleGroup);

  // Subtle brass pulsing ring under scale (lights up when player holds unweighed fruit)
  const scaleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.35, 32),
    new THREE.MeshBasicMaterial({
      color: '#f2c14e',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  scaleRing.rotation.x = -Math.PI / 2;
  scaleRing.position.set(scaleX, counterH + 0.028, scaleZ);
  scaleRing.visible = false;
  shopGroup.add(scaleRing);

  const scaleHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.7, 0.58),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  scaleHit.position.set(scaleX, counterH + 0.35, scaleZ);
  scaleHit.userData = { interactType: 'scale', label: 'الميزان الرقمي — عبر الديسير' };
  shopGroup.add(scaleHit);
  interactables.push(scaleHit);

  // Helper to register interactive product shelves
  function addProductSection(
    productId: string,
    hitPos: { x: number; y: number; z: number },
    hitSize: { w: number; h: number; d: number },
    rotY = 0,
    rows: {
      pos: { x: number; y: number; z: number };
      count: number;
      step: { x: number; y: number; z: number };
      scale?: number;
    }[] = [],
  ): void {
    const prod = PRODUCTS_BY_ID[productId];
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(hitSize.w, hitSize.h, hitSize.d),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.set(hitPos.x, hitPos.y, hitPos.z);
    hit.rotation.y = rotY;
    hit.userData = {
      interactType: 'product',
      productId,
      label: `${prod.arabic} — ${prod.price} درهم`,
    };
    shopGroup.add(hit);
    interactables.push(hit);

    for (const row of rows) {
      const s = row.scale ?? 1;
      for (let i = 0; i < row.count; i++) {
        const mesh = createProductMesh(productId, s);
        mesh.position.set(
          row.pos.x + row.step.x * i,
          row.pos.y + row.step.y * i,
          row.pos.z + row.step.z * i,
        );
        mesh.rotation.y = rotY;
        shopGroup.add(mesh);
        shelfStock.push({ productId, mesh, hit });
      }
    }
  }

  // Left wall fridge (danone, hlib, ma)
  const fridgeX = -roomW / 2 + 0.52;
  const fridgeZ = 1.2;
  const fridgeD = 0.92;
  const fridgeW = 2.9;
  const fridgeH = 2.38;

  const fridgeShellMat = new THREE.MeshStandardMaterial({
    color: '#e6eaee',
    roughness: 0.35,
    metalness: 0.2,
  });
  const fridgeInnerMat = new THREE.MeshStandardMaterial({
    color: '#e5eff7',
    roughness: 0.48,
    emissive: '#b8dbf2',
    emissiveIntensity: 0.08,
  });

  const fridgeInnerW = fridgeW - 0.2;
  const fridgeTopH = 0.22;
  const fridgeBotH = 0.36;
  const fridgeInnerH = fridgeH - fridgeTopH - fridgeBotH;
  const fridgeFloorGap = 0.008;

  const fridgeSide1 = new THREE.Mesh(
    new THREE.BoxGeometry(fridgeD, fridgeH - fridgeFloorGap, 0.1),
    fridgeShellMat,
  );
  fridgeSide1.position.set(
    fridgeX,
    fridgeFloorGap + (fridgeH - fridgeFloorGap) / 2,
    fridgeZ - fridgeW / 2 + 0.05,
  );
  shopGroup.add(fridgeSide1);

  const fridgeSide2 = fridgeSide1.clone();
  fridgeSide2.position.z = fridgeZ + fridgeW / 2 - 0.05;
  shopGroup.add(fridgeSide2);

  const fridgeTop = new THREE.Mesh(
    new THREE.BoxGeometry(fridgeD, fridgeTopH, fridgeInnerW),
    fridgeShellMat,
  );
  fridgeTop.position.set(fridgeX, fridgeH - fridgeTopH / 2, fridgeZ);
  shopGroup.add(fridgeTop);

  const fridgeBot = new THREE.Mesh(
    new THREE.BoxGeometry(fridgeD, fridgeBotH - fridgeFloorGap, fridgeInnerW),
    fridgeShellMat,
  );
  fridgeBot.position.set(
    fridgeX,
    fridgeFloorGap + (fridgeBotH - fridgeFloorGap) / 2,
    fridgeZ,
  );
  shopGroup.add(fridgeBot);

  const fridgeBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, fridgeInnerH - 0.006, fridgeInnerW - 0.006),
    fridgeInnerMat,
  );
  fridgeBack.position.set(fridgeX - 0.39, fridgeBotH + fridgeInnerH / 2, fridgeZ);
  shopGroup.add(fridgeBack);

  const fridgeHeader = new THREE.Mesh(
    new THREE.BoxGeometry(0.036, 0.19, fridgeInnerW - 0.04),
    new THREE.MeshStandardMaterial({
      color: '#1b64a8',
      emissive: '#1b64a8',
      emissiveIntensity: 0.25,
    }),
  );
  fridgeHeader.position.set(fridgeX + fridgeD / 2 + 0.018, fridgeH - fridgeTopH / 2, fridgeZ);
  shopGroup.add(fridgeHeader);

  const rackMat = new THREE.MeshStandardMaterial({
    color: '#cfd9e2',
    metalness: 0.5,
    roughness: 0.3,
  });
  for (const ry of [0.68, 1.18, 1.68]) {
    const rack = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.03, fridgeInnerW - 0.06),
      rackMat,
    );
    rack.position.set(fridgeX + 0.03, ry, fridgeZ);
    shopGroup.add(rack);
  }

  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(fridgeInnerW - 0.02, fridgeInnerH - 0.02),
    new THREE.MeshStandardMaterial({
      color: '#cceaff',
      transparent: true,
      opacity: 0.05,
      roughness: 0.08,
      metalness: 0.15,
      depthWrite: false,
    }),
  );
  glass.rotation.y = Math.PI / 2;
  glass.position.set(fridgeX + 0.42, fridgeBotH + fridgeInnerH / 2, fridgeZ);
  shopGroup.add(glass);

  const fridgeLight = new THREE.PointLight('#cfeaff', 0.72, 4.2);
  fridgeLight.position.set(fridgeX + 0.25, 1.9, fridgeZ);
  shopGroup.add(fridgeLight);

  addCollider(fridgeX, fridgeZ, fridgeD, fridgeW);

  addProductSection(
    'danone',
    { x: fridgeX + 0.25, y: 1.25, z: fridgeZ - 0.85 },
    { w: 0.8, h: 1.75, d: 0.85 },
    Math.PI / 2,
    [
      { pos: { x: fridgeX + 0.2, y: 1.7, z: fridgeZ - 1.15 }, count: 5, step: { x: 0, y: 0, z: 0.16 }, scale: 1.15 },
      { pos: { x: fridgeX + 0.2, y: 1.2, z: fridgeZ - 1.15 }, count: 5, step: { x: 0, y: 0, z: 0.16 }, scale: 1.15 },
      { pos: { x: fridgeX + 0.2, y: 0.7, z: fridgeZ - 1.15 }, count: 5, step: { x: 0, y: 0, z: 0.16 }, scale: 1.15 },
    ],
  );
  addProductSection(
    'hlib',
    { x: fridgeX + 0.25, y: 1.25, z: fridgeZ },
    { w: 0.8, h: 1.75, d: 0.85 },
    Math.PI / 2,
    [
      { pos: { x: fridgeX + 0.18, y: 1.7, z: fridgeZ - 0.3 }, count: 4, step: { x: 0, y: 0, z: 0.2 }, scale: 1.1 },
      { pos: { x: fridgeX + 0.18, y: 1.2, z: fridgeZ - 0.3 }, count: 4, step: { x: 0, y: 0, z: 0.2 }, scale: 1.1 },
      { pos: { x: fridgeX + 0.18, y: 0.7, z: fridgeZ - 0.3 }, count: 4, step: { x: 0, y: 0, z: 0.2 }, scale: 1.1 },
    ],
  );
  addProductSection(
    'ma',
    { x: fridgeX + 0.25, y: 1.25, z: fridgeZ + 0.85 },
    { w: 0.8, h: 1.75, d: 0.85 },
    Math.PI / 2,
    [
      { pos: { x: fridgeX + 0.18, y: 1.7, z: fridgeZ + 0.55 }, count: 4, step: { x: 0, y: 0, z: 0.2 }, scale: 1.15 },
      { pos: { x: fridgeX + 0.18, y: 1.2, z: fridgeZ + 0.55 }, count: 4, step: { x: 0, y: 0, z: 0.2 }, scale: 1.15 },
      { pos: { x: fridgeX + 0.18, y: 0.7, z: fridgeZ + 0.55 }, count: 4, step: { x: 0, y: 0, z: 0.2 }, scale: 1.15 },
    ],
  );

  for (const [pid, pz] of [
    ['danone', fridgeZ - 0.85],
    ['hlib', fridgeZ],
    ['ma', fridgeZ + 0.85],
  ] as [string, number][]) {
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.17),
      new THREE.MeshBasicMaterial({ map: createPriceTagTexture(PRODUCTS_BY_ID[pid]) }),
    );
    tag.position.set(fridgeX + 0.48, 2.02, pz);
    tag.rotation.y = Math.PI / 2;
    shopGroup.add(tag);
  }

  // Right wall dry goods shelving (atay, qahwa, sokkar, zit)
  const shelfX = roomW / 2 - 0.46;
  const shelfZ = 1.2;
  const shelfLen = 4.6;
  const shelfD = 0.68;

  const shelfBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 2.45, shelfLen),
    darkWoodMat,
  );
  shelfBack.position.set(shelfX + 0.3, 1.225, shelfZ);
  shopGroup.add(shelfBack);

  for (const sy of [0.42, 0.96, 1.48, 2]) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(shelfD, 0.05, shelfLen), woodMat);
    plank.position.set(shelfX, sy, shelfZ);
    plank.receiveShadow = true;
    shopGroup.add(plank);
  }

  for (let i = 0; i <= 4; i++) {
    const dz = shelfZ - shelfLen / 2 + (shelfLen / 4) * i;
    const divider = new THREE.Mesh(new THREE.BoxGeometry(shelfD, 2.45, 0.06), darkWoodMat);
    divider.position.set(shelfX, 1.225, dz);
    shopGroup.add(divider);
  }

  addCollider(shelfX, shelfZ, shelfD + 0.08, shelfLen);

  const drySections = [
    { id: 'atay', cz: shelfZ - 1.72, scale: 1.15, yOff: 0.025, count: 4, step: 0.22 },
    { id: 'qahwa', cz: shelfZ - 0.57, scale: 1.15, yOff: 0.025, count: 4, step: 0.22 },
    { id: 'sokkar', cz: shelfZ + 0.57, scale: 1.08, yOff: 0.025, count: 3, step: 0.28 },
    { id: 'zit', cz: shelfZ + 1.72, scale: 1.12, yOff: 0.025, count: 4, step: 0.22 },
  ];
  for (const sec of drySections) {
    const rows = [0.96, 1.48, 2].map((sy) => ({
      pos: {
        x: shelfX - 0.1,
        y: sy + sec.yOff,
        z: sec.cz - ((sec.count - 1) * sec.step) / 2,
      },
      count: sec.count,
      step: { x: 0, y: 0, z: sec.step },
      scale: sec.scale,
    }));
    addProductSection(
      sec.id,
      { x: shelfX - 0.18, y: 1.45, z: sec.cz },
      { w: 0.72, h: 1.75, d: 1.05 },
      -Math.PI / 2,
      rows,
    );
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52, 0.19),
      new THREE.MeshBasicMaterial({ map: createPriceTagTexture(PRODUCTS_BY_ID[sec.id]) }),
    );
    tag.position.set(shelfX - 0.35, 2.54, sec.cz);
    tag.rotation.y = -Math.PI / 2;
    shopGroup.add(tag);
  }

  // ========================================================================
  // BACK WALL (z = 9.0): Fruit stand FLUSH center, Bread RIGHT (-X), Eggs LEFT (+X)
  // (Viewed from the counter looking +Z toward the back wall: -X is RIGHT, +X is LEFT)
  // ========================================================================
  const backZ = backWallZ - 0.46; // 8.54 — flush against back wall with tiny 2cm clearance

  // Bread stand (طابلة الخبز) on the RIGHT side (-X) flush against the back wall
  const breadX = -3.95;
  const breadW = 1.9;
  const breadD = 0.88;
  const breadStand = new THREE.Mesh(new THREE.BoxGeometry(breadW, 0.84, breadD), woodMat);
  breadStand.position.set(breadX, 0.42, backZ);
  breadStand.castShadow = true;
  breadStand.receiveShadow = true;
  shopGroup.add(breadStand);

  // Decorative warm red/cream Moroccan woven cloth runner draped over front edge
  const clothMat = new THREE.MeshStandardMaterial({ color: '#a82d2d', roughness: 0.9 });
  const breadClothTop = new THREE.Mesh(new THREE.BoxGeometry(breadW - 0.08, 0.016, breadD + 0.04), clothMat);
  breadClothTop.position.set(breadX, 0.848, backZ - 0.01);
  shopGroup.add(breadClothTop);
  const breadClothFront = new THREE.Mesh(new THREE.BoxGeometry(breadW - 0.08, 0.22, 0.018), clothMat);
  breadClothFront.position.set(breadX, 0.74, backZ - breadD / 2 - 0.02);
  shopGroup.add(breadClothFront);

  // Two woven palm wicker baskets (طبقة الخبز)
  const wickerMat = new THREE.MeshStandardMaterial({ color: '#c49658', roughness: 0.88 });
  const wickerRimMat = new THREE.MeshStandardMaterial({ color: '#8f6430', roughness: 0.82 });
  for (const bxOff of [-0.42, 0.42]) {
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.22, 14), wickerMat);
    basket.position.set(breadX + bxOff, 0.96, backZ);
    basket.castShadow = true;
    shopGroup.add(basket);
    const bRim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.024, 6, 16), wickerRimMat);
    bRim.rotation.x = Math.PI / 2;
    bRim.position.set(breadX + bxOff, 1.07, backZ);
    shopGroup.add(bRim);
  }

  addCollider(breadX, backZ, breadW + 0.06, breadD + 0.08);
  addProductSection(
    'khobz',
    { x: breadX, y: 1.15, z: backZ },
    { w: 1.75, h: 0.92, d: 0.95 },
    Math.PI,
    [
      { pos: { x: breadX - 0.56, y: 1.05, z: backZ - 0.08 }, count: 4, step: { x: 0.36, y: 0.02, z: 0 }, scale: 1.2 },
      { pos: { x: breadX - 0.42, y: 1.15, z: backZ + 0.1 }, count: 3, step: { x: 0.38, y: 0.02, z: 0 }, scale: 1.18 },
    ],
  );
  const khobzTag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.25),
    new THREE.MeshBasicMaterial({ map: createPriceTagTexture(PRODUCTS_BY_ID.khobz) }),
  );
  khobzTag.position.set(breadX, 1.66, backWallZ - 0.06);
  khobzTag.rotation.y = Math.PI;
  shopGroup.add(khobzTag);

  const khobzSign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 0.5),
    new THREE.MeshBasicMaterial({
      map: createHanoutPlaqueTexture('khobz_sign', 'الخبز السخون', 'طري يومياً من الفران', '#6b3e1e', '#e5c158'),
    }),
  );
  khobzSign.position.set(breadX, 2.38, backWallZ - 0.06);
  khobzSign.rotation.y = Math.PI;
  shopGroup.add(khobzSign);

  // Egg table (طابلة البيض) on the LEFT side (+X) flush against the back wall
  const eggX = 3.95;
  const eggW = 1.9;
  const eggD = 0.88;
  const eggStand = new THREE.Mesh(new THREE.BoxGeometry(eggW, 0.92, eggD), woodMat);
  eggStand.position.set(eggX, 0.46, backZ);
  eggStand.castShadow = true;
  eggStand.receiveShadow = true;
  shopGroup.add(eggStand);

  // Decorative emerald border strip on egg stand front
  const eggTrim = new THREE.Mesh(
    new THREE.BoxGeometry(eggW - 0.1, 0.1, 0.028),
    new THREE.MeshStandardMaterial({ color: '#17663b', roughness: 0.5 }),
  );
  eggTrim.position.set(eggX, 0.78, backZ - eggD / 2 - 0.015);
  shopGroup.add(eggTrim);

  // Stacked cardboard 30-egg plateau trays on the table front corners (authentic Moroccan hanout!)
  const trayCardMat = new THREE.MeshStandardMaterial({ color: '#9c958b', roughness: 0.92 });
  for (const tx of [-0.66, 0.66]) {
    for (let s = 0; s < 3; s++) {
      const pTray = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.042, 0.32), trayCardMat);
      pTray.position.set(eggX + tx, 0.94 + s * 0.045, backZ + 0.22);
      shopGroup.add(pTray);
    }
  }

  addCollider(eggX, backZ, eggW + 0.06, eggD + 0.08);
  addProductSection(
    'bid',
    { x: eggX, y: 1.12, z: backZ },
    { w: 1.68, h: 0.92, d: 0.9 },
    Math.PI,
    [
      { pos: { x: eggX - 0.48, y: 0.94, z: backZ - 0.14 }, count: 4, step: { x: 0.32, y: 0, z: 0 }, scale: 1.14 },
      { pos: { x: eggX - 0.48, y: 0.94, z: backZ + 0.14 }, count: 4, step: { x: 0.32, y: 0, z: 0 }, scale: 1.14 },
    ],
  );
  const bidTag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.25),
    new THREE.MeshBasicMaterial({ map: createPriceTagTexture(PRODUCTS_BY_ID.bid) }),
  );
  bidTag.position.set(eggX, 1.66, backWallZ - 0.06);
  bidTag.rotation.y = Math.PI;
  shopGroup.add(bidTag);

  const bidSign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 0.5),
    new THREE.MeshBasicMaterial({
      map: createHanoutPlaqueTexture('bid_sign', 'البيض الطري', 'بلدي ورومي • بلاطو ممتاز', '#154f39', '#e5c158'),
    }),
  );
  bidSign.position.set(eggX, 2.38, backWallZ - 0.06);
  bidSign.rotation.y = Math.PI;
  shopGroup.add(bidSign);

  // Classic Moroccan heritage calligraphy & humorous Moul Lhanout credit sign flanking the back wall clock
  const bismillahPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.75, 0.58),
    new THREE.MeshBasicMaterial({
      map: createHanoutPlaqueTexture('bismillah', 'بسم الله توكلنا على الله', 'مرحباً بكم عند مول الحانوت', '#124a34', '#f0cf6b'),
    }),
  );
  bismillahPlaque.position.set(-1.72, 2.74, backWallZ - 0.06);
  bismillahPlaque.rotation.y = Math.PI;
  shopGroup.add(bismillahPlaque);

  const noCreditPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.75, 0.58),
    new THREE.MeshBasicMaterial({
      map: createHanoutPlaqueTexture('no_credit', 'الكريدي ممنوع', 'والكرني غير للحباب 😄', '#8f2924', '#f5e1a4'),
    }),
  );
  noCreditPlaque.position.set(1.72, 2.74, backWallZ - 0.06);
  noCreditPlaque.rotation.y = Math.PI;
  shopGroup.add(noCreditPlaque);

  // Center island (bimo) + hanging snack strip rack on its end!
  const islandX = 0;
  const islandZ = 1.65;
  const islandBody = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.82, 0.82), woodMat);
  islandBody.position.set(islandX, 0.41, islandZ);
  islandBody.receiveShadow = true;
  shopGroup.add(islandBody);

  const islandTop = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, 0.9), marbleMat);
  islandTop.position.set(islandX, 0.84, islandZ);
  islandTop.receiveShadow = true;
  shopGroup.add(islandTop);

  addCollider(islandX, islandZ, 1.62, 0.94);
  addProductSection(
    'bimo',
    { x: islandX, y: 1, z: islandZ },
    { w: 1.55, h: 0.72, d: 0.92 },
    0,
    [
      { pos: { x: islandX - 0.46, y: 0.87, z: islandZ - 0.18 }, count: 4, step: { x: 0.3, y: 0, z: 0 }, scale: 1.18 },
      { pos: { x: islandX - 0.46, y: 0.87, z: islandZ + 0.18 }, count: 4, step: { x: 0.3, y: 0, z: 0 }, scale: 1.18 },
      { pos: { x: islandX - 0.32, y: 0.97, z: islandZ }, count: 3, step: { x: 0.3, y: 0, z: 0 }, scale: 1.18 },
    ],
  );
  const bimoTagFront = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.19),
    new THREE.MeshBasicMaterial({ map: createPriceTagTexture(PRODUCTS_BY_ID.bimo) }),
  );
  bimoTagFront.position.set(islandX, 0.62, islandZ - 0.43);
  bimoTagFront.rotation.y = Math.PI;
  shopGroup.add(bimoTagFront);
  const bimoTagBack = bimoTagFront.clone();
  bimoTagBack.position.z = islandZ + 0.43;
  bimoTagBack.rotation.y = 0;
  shopGroup.add(bimoTagBack);

  // Grand Fresh Moroccan Fruit Stand (صنادق الديسير) — FLUSH against the back wall (z = 9.0)!
  const produceW = 4.8;
  const produceD = 1.06;
  const produceZ = backWallZ - produceD / 2 - 0.01; // 8.46 — snug against back wall, zero z-fighting
  const baseTopY = 0.72;
  const crateMat = new THREE.MeshStandardMaterial({ color: '#9c6b3b', roughness: 0.86 });
  const crateRimMat = new THREE.MeshStandardMaterial({ color: '#6b421f', roughness: 0.78 });
  const crateLinerMat = new THREE.MeshStandardMaterial({ color: '#244732', roughness: 0.92 });
  const crateTrimMat = new THREE.MeshStandardMaterial({ color: '#17663b', roughness: 0.5 });

  // Solid wooden base counter (top surface strictly level at y = 0.72)
  const produceBase = new THREE.Mesh(new THREE.BoxGeometry(produceW, baseTopY, produceD), woodMat);
  produceBase.position.set(0, baseTopY / 2, produceZ);
  produceBase.castShadow = true;
  produceBase.receiveShadow = true;
  shopGroup.add(produceBase);

  // Decorative emerald front apron offset cleanly outward (zero coplanar overlap)
  const produceApron = new THREE.Mesh(
    new THREE.BoxGeometry(produceW - 0.14, 0.12, 0.036),
    crateTrimMat,
  );
  produceApron.position.set(0, 0.58, produceZ - produceD / 2 - 0.022);
  shopGroup.add(produceApron);

  // Subtle brass strip along top front of apron
  const apronBrass = new THREE.Mesh(
    new THREE.BoxGeometry(produceW - 0.12, 0.018, 0.042),
    brassMat,
  );
  apronBrass.position.set(0, 0.648, produceZ - produceD / 2 - 0.022);
  shopGroup.add(apronBrass);

  // Back display riser wall holding the price-per-kg tags cleanly above the heaped fruit
  const backboardZ = produceZ + produceD / 2 - 0.04;
  const backboard = new THREE.Mesh(new THREE.BoxGeometry(produceW, 0.82, 0.08), darkWoodMat);
  backboard.position.set(0, baseTopY + 0.41, backboardZ);
  backboard.castShadow = true;
  backboard.receiveShadow = true;
  shopGroup.add(backboard);

  // Top rail cap over backboard
  const backboardCap = new THREE.Mesh(new THREE.BoxGeometry(produceW + 0.08, 0.05, 0.13), crateTrimMat);
  backboardCap.position.set(0, baseTopY + 0.845, backboardZ);
  shopGroup.add(backboardCap);

  // Authentic Moroccan striped mini-valance canopy over the fruit stand supported by 2 slim timber posts
  for (const px of [-produceW / 2 + 0.08, produceW / 2 - 0.08]) {
    const canopyPost = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.38, 0.06), darkWoodMat);
    canopyPost.position.set(px, baseTopY + 0.69, produceZ + 0.4);
    shopGroup.add(canopyPost);
  }
  const fruitCanopy = new THREE.Mesh(
    new THREE.BoxGeometry(produceW + 0.1, 0.05, 0.92),
    new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.78 }),
  );
  fruitCanopy.position.set(0, baseTopY + 1.28, produceZ + 0.04);
  fruitCanopy.rotation.x = -0.22;
  fruitCanopy.castShadow = true;
  shopGroup.add(fruitCanopy);

  // Braided garlic & red onion bundles hanging beside the produce stand posts (InstancedMesh)
  const garlicMat = new THREE.MeshStandardMaterial({ color: '#f3eee0', roughness: 0.78 });
  const onionMat = new THREE.MeshStandardMaterial({ color: '#9c3d54', roughness: 0.65 });
  const bulbGeo = new THREE.SphereGeometry(0.048, 8, 7);
  const bulbDummy = new THREE.Object3D();
  for (const [bx, mat] of [
    [-produceW / 2 + 0.08, garlicMat],
    [produceW / 2 - 0.08, onionMat],
  ] as [number, THREE.Material][]) {
    const braidInst = new THREE.InstancedMesh(bulbGeo, mat, 6);
    for (let i = 0; i < 6; i++) {
      bulbDummy.position.set((i % 2 === 0 ? -1 : 1) * 0.032, -i * 0.068, -0.02);
      bulbDummy.rotation.set(0, i * 0.5, 0);
      bulbDummy.scale.set(1.05 * (0.94 + (i % 3) * 0.05), 0.88, 1.05 * (0.94 + (i % 3) * 0.05));
      bulbDummy.updateMatrix();
      braidInst.setMatrixAt(i, bulbDummy.matrix);
    }
    braidInst.instanceMatrix.needsUpdate = true;
    braidInst.computeBoundingSphere();
    braidInst.position.set(bx, baseTopY + 1.24, produceZ + 0.36);
    shopGroup.add(braidInst);
  }

  // Fresh Moroccan mint bucket (النعناع) sitting beside the fruit stand right edge
  const mintBucket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.13, 0.3, 12),
    new THREE.MeshStandardMaterial({ color: '#b8c4c2', metalness: 0.65, roughness: 0.35 }),
  );
  mintBucket.position.set(-produceW / 2 - 0.26, 0.15, produceZ + 0.06);
  shopGroup.add(mintBucket);
  const mintMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 });
  const mintInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.075, 0), mintMat, 7);
  const mintColor = new THREE.Color();
  for (let m = 0; m < 7; m++) {
    const ang = (m / 7) * Math.PI * 2;
    bulbDummy.position.set(
      -produceW / 2 - 0.26 + Math.cos(ang) * 0.065,
      0.34 + (m % 2) * 0.04,
      produceZ + 0.06 + Math.sin(ang) * 0.065,
    );
    bulbDummy.rotation.set(m * 0.4, ang, 0);
    bulbDummy.scale.setScalar(0.9 + (m % 3) * 0.12);
    bulbDummy.updateMatrix();
    mintInst.setMatrixAt(m, bulbDummy.matrix);
    mintColor.set('#2b8a42').offsetHSL((m - 3) * 0.01, 0, (m % 2 === 0 ? 1 : -1) * 0.035);
    mintInst.setColorAt(m, mintColor);
  }
  mintInst.instanceMatrix.needsUpdate = true;
  if (mintInst.instanceColor) mintInst.instanceColor.needsUpdate = true;
  mintInst.computeBoundingSphere();
  shopGroup.add(mintInst);

  addCollider(0, produceZ, produceW + 0.12, produceD + 0.14);

  const crateW = 1.06;
  const crateD = 0.86;
  const crateWallT = 0.04;
  const crateDeckH = 0.04;
  const crateDeckTopY = baseTopY + crateDeckH; // 0.76
  const crateInnerZ = produceZ - 0.05; // leaves rear edge cleanly in front of backboard

  const fruitCrates: { id: string; cx: number; fruitScale: number }[] = [
    { id: 'teffah', cx: -1.71, fruitScale: 0.94 },
    { id: 'banane', cx: -0.57, fruitScale: 0.92 },
    { id: 'limoun', cx: 0.57, fruitScale: 0.96 },
    { id: 'inab', cx: 1.71, fruitScale: 1.04 },
  ];

  const postGeo = new THREE.BoxGeometry(0.05, 0.24, 0.05);
  const frontRailGeo = new THREE.BoxGeometry(crateW - 0.02, 0.14, crateWallT);
  const frontCapGeo = new THREE.BoxGeometry(crateW + 0.01, 0.022, crateWallT + 0.014);
  const backRailGeo = new THREE.BoxGeometry(crateW - 0.02, 0.23, crateWallT);
  const sideRailGeo = new THREE.BoxGeometry(crateWallT, 0.18, crateD - crateWallT * 2 - 0.008);
  const deckGeo = new THREE.BoxGeometry(crateW, crateDeckH, crateD);
  const linerGeo = new THREE.PlaneGeometry(crateW - crateWallT * 2 - 0.02, crateD - crateWallT * 2 - 0.02);

  for (const fc of fruitCrates) {
    const deck = new THREE.Mesh(deckGeo, crateMat);
    deck.position.set(fc.cx, baseTopY + crateDeckH / 2, crateInnerZ);
    deck.receiveShadow = true;
    shopGroup.add(deck);

    const liner = new THREE.Mesh(linerGeo, crateLinerMat);
    liner.rotation.x = -Math.PI / 2;
    liner.position.set(fc.cx, crateDeckTopY + 0.006, crateInnerZ);
    liner.receiveShadow = true;
    shopGroup.add(liner);

    const frontZ = crateInnerZ - crateD / 2 + crateWallT / 2;
    const frontLip = new THREE.Mesh(frontRailGeo, crateMat);
    frontLip.position.set(fc.cx, crateDeckTopY + 0.07, frontZ);
    frontLip.castShadow = true;
    shopGroup.add(frontLip);
    const frontCap = new THREE.Mesh(frontCapGeo, crateRimMat);
    frontCap.position.set(fc.cx, crateDeckTopY + 0.151, frontZ);
    shopGroup.add(frontCap);

    const backZ = crateInnerZ + crateD / 2 - crateWallT / 2;
    const backLip = new THREE.Mesh(backRailGeo, crateRimMat);
    backLip.position.set(fc.cx, crateDeckTopY + 0.115, backZ);
    shopGroup.add(backLip);

    const sideL = new THREE.Mesh(sideRailGeo, crateMat);
    sideL.position.set(fc.cx - crateW / 2 + crateWallT / 2, crateDeckTopY + 0.09, crateInnerZ);
    shopGroup.add(sideL);
    const sideR = new THREE.Mesh(sideRailGeo, crateMat);
    sideR.position.set(fc.cx + crateW / 2 - crateWallT / 2, crateDeckTopY + 0.09, crateInnerZ);
    shopGroup.add(sideR);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, crateRimMat);
        post.position.set(
          fc.cx + sx * (crateW / 2 - 0.024),
          crateDeckTopY + 0.1,
          crateInnerZ + sz * (crateD / 2 - 0.024),
        );
        shopGroup.add(post);
      }
    }

    const baseY = crateDeckTopY + 0.008;
    const s = fc.fruitScale;
    const pyramidRows = [
      {
        pos: { x: fc.cx - 0.34, y: baseY, z: crateInnerZ - 0.24 },
        count: 4,
        step: { x: 0.226, y: 0, z: 0 },
        scale: s * 1.0,
      },
      {
        pos: { x: fc.cx - 0.34, y: baseY + 0.02, z: crateInnerZ - 0.02 },
        count: 4,
        step: { x: 0.226, y: 0, z: 0 },
        scale: s * 1.04,
      },
      {
        pos: { x: fc.cx - 0.34, y: baseY + 0.045, z: crateInnerZ + 0.2 },
        count: 4,
        step: { x: 0.226, y: 0, z: 0 },
        scale: s * 1.04,
      },
      {
        pos: { x: fc.cx - 0.23, y: baseY + 0.125, z: crateInnerZ - 0.09 },
        count: 3,
        step: { x: 0.23, y: 0, z: 0 },
        scale: s * 0.96,
      },
      {
        pos: { x: fc.cx - 0.23, y: baseY + 0.155, z: crateInnerZ + 0.13 },
        count: 3,
        step: { x: 0.23, y: 0, z: 0 },
        scale: s * 0.98,
      },
      {
        pos: { x: fc.cx - 0.115, y: baseY + 0.235, z: crateInnerZ + 0.05 },
        count: 2,
        step: { x: 0.23, y: 0, z: 0 },
        scale: s * 0.94,
      },
    ];

    addProductSection(
      fc.id,
      { x: fc.cx, y: baseY + 0.24, z: crateInnerZ },
      { w: crateW - 0.04, h: 0.68, d: crateD + 0.04 },
      Math.PI,
      pyramidRows,
    );

    const tagBackZ = backboardZ - 0.045;
    const tagBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(0.84, 0.32),
      new THREE.MeshBasicMaterial({ map: createPriceTagTexture(PRODUCTS_BY_ID[fc.id]) }),
    );
    tagBoard.position.set(fc.cx, baseTopY + 0.59, tagBackZ - 0.015);
    tagBoard.rotation.y = Math.PI;
    shopGroup.add(tagBoard);
  }

  // ========================================================================
  // AUTHENTIC 100% MOROCCAN MOUL LHANOUT SUPPLIES & HERITAGE PROPS
  // ========================================================================

  // 1) Right-side wall (-X) Olive, Preserved Lemon & Spice Display (الزيتون، الحمص والتوابل)
  const spiceX = -roomW / 2 + 0.48;
  const spiceZ = 5.1;
  const spiceTable = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 2.55), woodMat);
  spiceTable.position.set(spiceX, 0.39, spiceZ);
  spiceTable.castShadow = true;
  spiceTable.receiveShadow = true;
  shopGroup.add(spiceTable);

  const spiceTrim = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.1, 2.48), crateTrimMat);
  spiceTrim.position.set(spiceX + 0.44, 0.68, spiceZ);
  shopGroup.add(spiceTrim);

  addCollider(spiceX, spiceZ, 0.92, 2.62);

  // 6 glazed terracotta bowls overflowing with Moroccan olives, preserved lemons, and spices
  const bowlOuterMat = new THREE.MeshStandardMaterial({ color: '#9c5432', roughness: 0.52 });
  const bowlGeo = new THREE.CylinderGeometry(0.18, 0.12, 0.13, 14);
  const moundGeo = new THREE.SphereGeometry(0.155, 12, 10);
  const spiceColors = [
    '#5e7a2e', // Green olives (الزيتون الأخضر)
    '#30212e', // Black/purple olives (الزيتون الكحل)
    '#e3b92b', // Preserved lemons / turmeric (الحامض مصير / الخرقوم)
    '#b83227', // Red harissa / paprika (الهريسة / التحميرة)
    '#c7922e', // Cumin (الكمون)
    '#d96b27', // Ras el hanout / spiced olives (راس الحانوت)
  ];
  for (let i = 0; i < 6; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = spiceX + (col === 0 ? -0.18 : 0.2);
    const bz = spiceZ - 0.8 + row * 0.8;
    const bowl = new THREE.Mesh(bowlGeo, bowlOuterMat);
    bowl.position.set(bx, 0.845, bz);
    shopGroup.add(bowl);
    const mound = new THREE.Mesh(
      moundGeo,
      new THREE.MeshStandardMaterial({ color: spiceColors[i], roughness: 0.62 }),
    );
    mound.scale.set(1, 0.58, 1);
    mound.position.set(bx, 0.9, bz);
    shopGroup.add(mound);
  }

  const spiceSign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 0.48),
    new THREE.MeshBasicMaterial({
      map: createHanoutPlaqueTexture('spice_sign', 'الزيتون والعطرية', 'حامض مصير • هريسة • كمون', '#6b4222', '#f0cf6b'),
    }),
  );
  spiceSign.position.set(-roomW / 2 + 0.06, 1.85, spiceZ);
  spiceSign.rotation.y = Math.PI / 2;
  shopGroup.add(spiceSign);

  // Open-topped burlap sacks of Semolina, Flour, Lentils & Chickpeas (-X back corner)
  const sackMat = new THREE.MeshStandardMaterial({ color: '#b59264', roughness: 0.95 });
  const grainColors = ['#f0d07a', '#f7f3e8', '#b85c3d', '#d9be8c']; // smida, fors, 3des, hommos
  const sackSpecs: [number, number, number, number][] = [
    [-6.12, 7.12, 0.62, 0],
    [-5.52, 7.36, 0.54, 1],
    [-6.15, 7.92, 0.58, 2],
    [-5.5, 8.15, 0.52, 3],
  ];
  for (const [sx, sz, sh, gi] of sackSpecs) {
    const sack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, sh, 10), sackMat);
    sack.position.set(sx, sh / 2, sz);
    sack.castShadow = true;
    shopGroup.add(sack);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.032, 6, 12), sackMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(sx, sh, sz);
    shopGroup.add(rim);
    const grain = new THREE.Mesh(
      new THREE.SphereGeometry(0.195, 10, 8),
      new THREE.MeshStandardMaterial({ color: grainColors[gi], roughness: 0.92 }),
    );
    grain.scale.set(1, 0.45, 1);
    grain.position.set(sx, sh - 0.01, sz);
    shopGroup.add(grain);
  }
  addCollider(-5.85, 7.62, 1.15, 1.48);

  // 2) Left-side wall (+X) Iconic Moroccan Gas Canisters (البوطة الكاز / Butagaz) + Beverage Crates + 5L Oil
  const botaPallet = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.09, 1.65), darkWoodMat);
  botaPallet.position.set(roomW / 2 - 0.52, 0.045, 5.05);
  botaPallet.receiveShadow = true;
  shopGroup.add(botaPallet);
  addCollider(roomW / 2 - 0.52, 5.05, 0.94, 1.72);

  function addBotaCanister(x: number, z: number, color: string, height: number, radius: number): void {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.42 });
    const brassValveMat = new THREE.MeshStandardMaterial({ color: '#d4a64a', roughness: 0.3, metalness: 0.75 });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height * 0.72, 14), bodyMat);
    cyl.position.y = height * 0.36;
    cyl.castShadow = true;
    g.add(cyl);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), bodyMat);
    dome.scale.set(1, 0.52, 1);
    dome.position.y = height * 0.72;
    g.add(dome);
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, height * 0.16, 12, 1, true),
      bodyMat,
    );
    collar.position.y = height * 0.88;
    g.add(collar);
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.06, 8), brassValveMat);
    valve.position.y = height * 0.88;
    g.add(valve);
    g.position.set(x, 0.09, z);
    shopGroup.add(g);
  }
  addBotaCanister(roomW / 2 - 0.52, 4.5, '#19877a', 0.62, 0.175); // Turquoise 12kg Butagaz
  addBotaCanister(roomW / 2 - 0.52, 4.98, '#c9382b', 0.62, 0.175); // Terracotta-red 12kg Bota
  addBotaCanister(roomW / 2 - 0.52, 5.45, '#1e6bb8', 0.36, 0.125); // Small blue 3kg camping bota

  // Stacked Moroccan plastic beverage crates (الما والمونادا) & 5L Oil Jerrycans
  const crateRedMat = new THREE.MeshStandardMaterial({ color: '#c4322b', roughness: 0.55 });
  const crateBlueMat = new THREE.MeshStandardMaterial({ color: '#1b5fa8', roughness: 0.55 });
  for (const [cz, cMat, bColor] of [
    [6.45, crateRedMat, '#2e9e44'], // Soda bottles
    [7.08, crateBlueMat, '#68b5e8'], // Water bottles
  ] as [number, THREE.Material, string][]) {
    const cx = roomW / 2 - 0.52;
    const baseCrate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.32, 0.44), cMat);
    baseCrate.position.set(cx, 0.16, cz);
    baseCrate.castShadow = true;
    shopGroup.add(baseCrate);
    const bMat = new THREE.MeshStandardMaterial({ color: bColor, roughness: 0.25, metalness: 0.1 });
    for (let bi = -1; bi <= 1; bi++) {
      for (let bj = -0.5; bj <= 0.5; bj++) {
        const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.2, 8), bMat);
        bottle.position.set(cx + bj * 0.16, 0.34, cz + bi * 0.12);
        shopGroup.add(bottle);
      }
    }
  }
  // Two 5L yellow cooking oil jerrycans (بوديزة الزيت) — solid opaque plastic
  const oilJugMat = new THREE.MeshStandardMaterial({ color: '#e5b324', roughness: 0.34 });
  const oilCapMat = new THREE.MeshStandardMaterial({ color: '#c42d27', roughness: 0.4 });
  for (const oz of [7.62, 7.98]) {
    const jug = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 0.22), oilJugMat);
    jug.position.set(roomW / 2 - 0.52, 0.18, oz);
    jug.castShadow = true;
    shopGroup.add(jug);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.045, 8), oilCapMat);
    cap.position.set(roomW / 2 - 0.52, 0.38, oz);
    shopGroup.add(cap);
  }
  addCollider(roomW / 2 - 0.52, 7.18, 0.68, 2.05);

  // Broom (الشطابة) & red bucket tucked neatly in the back-left corner behind the egg table
  const broomHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.38, 6), woodMat);
  broomHandle.position.set(5.85, 0.72, 8.66);
  broomHandle.rotation.z = -0.14;
  shopGroup.add(broomHandle);
  const broomHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.11, 0.09),
    new THREE.MeshStandardMaterial({ color: '#c43a2d', roughness: 0.7 }),
  );
  broomHead.position.set(5.76, 0.06, 8.66);
  shopGroup.add(broomHead);
  const redBucket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.13, 0.32, 12),
    new THREE.MeshStandardMaterial({ color: '#c93428', roughness: 0.45 }),
  );
  redBucket.position.set(5.32, 0.16, 8.58);
  shopGroup.add(redBucket);

  // 3) Shopkeeper's traditional Moroccan Mint Tea Tray (صينية وبراد أتاي) on far-right marble corner beside register
  const teaTrayX = counterX + 1.86;
  const teaTrayZ = counterZ + 0.26;
  const teaSiniya = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.016, 20), brassMat);
  teaSiniya.position.set(teaTrayX, counterH + 0.028, teaTrayZ);
  shopGroup.add(teaSiniya);
  const berradMat = new THREE.MeshStandardMaterial({ color: '#e4e8ec', metalness: 0.9, roughness: 0.18 });
  const berradBody = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 0.12, 12), berradMat);
  berradBody.position.set(teaTrayX - 0.02, counterH + 0.096, teaTrayZ);
  shopGroup.add(berradBody);
  const berradLid = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.065, 12), berradMat);
  berradLid.position.set(teaTrayX - 0.02, counterH + 0.182, teaTrayZ);
  shopGroup.add(berradLid);
  const teaGlassMat = new THREE.MeshStandardMaterial({ color: '#d49c37', roughness: 0.18, metalness: 0.15 });
  for (const [gx, gz] of [
    [0.075, -0.045],
    [0.08, 0.055],
  ]) {
    const gl = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.06, 10), teaGlassMat);
    gl.position.set(teaTrayX + gx, counterH + 0.064, teaTrayZ + gz);
    shopGroup.add(gl);
  }

  // Hanging roll of Moroccan blue/white carrier bags (الميكات) on the side of the counter
  const bagRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 0.24, 12),
    new THREE.MeshStandardMaterial({ color: '#cfe8ff', roughness: 0.5 }),
  );
  bagRoll.rotation.x = Math.PI / 2;
  bagRoll.position.set(counterX - counterW / 2 - 0.06, 0.72, counterZ + 0.15);
  shopGroup.add(bagRoll);

  // 4) Traditional woven Moroccan Kilim/Zarbiya runner rugs (strictly above floor y = 0.008, zero z-fighting)
  const rugTex = createRugTexture();
  const rugMat = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92 });
  const frontRug = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.3), rugMat);
  frontRug.rotation.x = -Math.PI / 2;
  frontRug.position.set(-0.15, 0.009, 0.15);
  frontRug.receiveShadow = true;
  shopGroup.add(frontRug);

  const produceRug = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.25), rugMat);
  produceRug.rotation.x = -Math.PI / 2;
  produceRug.position.set(0, 0.009, 7.12);
  produceRug.receiveShadow = true;
  shopGroup.add(produceRug);

  // 5) Overhead Hanging Moul Lhanout Snack Strips (شيبس وبيمو معلقين) + Woven Qoffa Baskets + Pierced Brass Lanterns
  const snackConfigs: [number, number, string, string, string][] = [
    [-0.95, 1.65, '#d93829', '#ffd166', 'شيبس'],
    [0.95, 1.65, '#1d6db8', '#ffffff', 'بيمو'],
    [2.3, -1.35, '#2b9c4c', '#ffe680', 'كاطو'],
    [-2.45, -1.35, '#e87a1a', '#fff4cc', 'مقرمش'],
  ];
  const pktGeo = new THREE.BoxGeometry(0.18, 0.22, 0.04);
  const stripMat = new THREE.MeshStandardMaterial({ color: '#333b37', roughness: 0.5 });
  for (const [sx, sz, col, str, lbl] of snackConfigs) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.95, 0.018), stripMat);
    strip.position.set(sx, roomH - 0.55, sz);
    shopGroup.add(strip);
    const pMat = new THREE.MeshStandardMaterial({
      map: createSnackPacketTexture(col, str, lbl),
      roughness: 0.42,
    });
    for (let k = 0; k < 3; k++) {
      const pkt = new THREE.Mesh(pktGeo, pMat);
      pkt.position.set(sx, roomH - 0.36 - k * 0.27, sz);
      shopGroup.add(pkt);
    }
  }

  // Hanging woven Moroccan Qoffa baskets above the fridge wall
  for (let qi = 0; qi < 3; qi++) {
    const qz = fridgeZ - 0.95 + qi * 0.95;
    const qoffa = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.13, 0.24, 12), wickerMat);
    qoffa.position.set(-roomW / 2 + 0.28, 2.75, qz);
    qoffa.rotation.z = 0.22;
    shopGroup.add(qoffa);
    const qHandle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.016, 6, 12, Math.PI), wickerRimMat);
    qHandle.position.set(-roomW / 2 + 0.26, 2.86, qz);
    qHandle.rotation.y = Math.PI / 2;
    shopGroup.add(qHandle);
  }

  // Hanging pierced-brass Moroccan lanterns (فانوس تقليدي) casting cozy visual warmth
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffe8a8',
    emissive: '#ffbe4f',
    emissiveIntensity: 1.05,
  });
  for (const [lx, lz] of [
    [-3.4, 4.9],
    [3.4, 4.9],
  ] as [number, number][]) {
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.72, 6), brassMat);
    chain.position.set(lx, roomH - 0.36, lz);
    shopGroup.add(chain);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.2, 6), brassMat);
    cap.position.set(lx, roomH - 0.74, lz);
    shopGroup.add(cap);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.28, 6), lanternGlowMat);
    body.position.set(lx, roomH - 0.96, lz);
    shopGroup.add(body);
    const base = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.14, 6), brassMat);
    base.rotation.x = Math.PI;
    base.position.set(lx, roomH - 1.15, lz);
    shopGroup.add(base);
  }

  // Traditional Moroccan tear-off wall calendar beside the shutter switch (front interior wall)
  const calendar = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.58),
    new THREE.MeshBasicMaterial({ map: createMoroccanCalendarTexture() }),
  );
  calendar.position.set(-2.78, 1.72, frontZ + wallThick / 2 + 0.02);
  shopGroup.add(calendar);

  // Welcome/Thanks plaque facing IN toward the shopkeeper above the front entrance
  const thanksPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.85, 0.5),
    new THREE.MeshBasicMaterial({
      map: createHanoutPlaqueTexture('thanks_sign', 'بالصحة والراحة', 'شكراً على زيارتكم لحانوتنا', '#145a41', '#f0cf6b'),
    }),
  );
  thanksPlaque.position.set(0, 3.16, frontZ + wallThick / 2 + 0.025);
  shopGroup.add(thanksPlaque);

  return {
    group: shopGroup,
    bounds: {
      minX: -roomW / 2 + 0.42,
      maxX: roomW / 2 - 0.42,
      minZ: frontZ + 0.42,
      maxZ: backWallZ - 0.42,
    },
    colliders,
    interactables,
    deliveredAnchor,
    paymentBillGroup,
    paymentRing,
    paymentHit,
    paymentBaseZ,
    clockHandH,
    clockHandM,
    shutterCurtain,
    shutterLip,
    shutterSwitchLight,
    shutterClosedHit,
    shutterTopY,
    shutterMaxDrop: shutterTopY,
    fridgeLight,
    updateScaleDisplay: digitalScaleDisplay.update,
    updateRegisterDisplay: registerDisplay.update,
    scaleRing,
    shelfStock,
    queueSpots: [
      new THREE.Vector3(-0.35, 0, -2.55),
      new THREE.Vector3(-1.35, 0, -3.15),
      new THREE.Vector3(0.65, 0, -3.25),
      new THREE.Vector3(-0.25, 0, -4.45),
    ],
    spawnPoint: new THREE.Vector3(-3.8, 0, -5.8),
    exitPoint: new THREE.Vector3(4.8, 0, -6.2),
  };
}

export function buildHomeRoom(
  scene: THREE.Scene,
  opts?: {
    originX?: number;
    pillowColor?: string;
    otherDoorTitle?: string;
    otherDoorSubtitle?: string;
    otherDoorLabel?: string;
  },
): HomeWorld {
  const originX = opts?.originX ?? 28;
  const pillowColor = opts?.pillowColor ?? '#1b6548';
  const otherDoorTitle = opts?.otherDoorTitle ?? 'بيت صاحبي';
  const otherDoorSubtitle = opts?.otherDoorSubtitle ?? 'دوز للبيت الثاني';
  const otherDoorLabel = opts?.otherDoorLabel ?? 'دخل لبيت صاحبي';
  const roomW = 5.2;
  const roomD = 4.8;
  const roomH = 3.0;
  const halfW = roomW / 2;
  const halfD = roomD / 2;

  const group = new THREE.Group();
  group.position.set(originX, 0, 0);
  scene.add(group);

  const colliders: ColliderBox[] = [];
  const interactables: THREE.Mesh[] = [];

  const addLocalCollider = (cx: number, cz: number, w: number, d: number): void => {
    colliders.push({
      minX: originX + cx - w / 2,
      maxX: originX + cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });
  };

  // Materials
  const floorTex = createTerrazzoTexture();
  floorTex.repeat.set(3, 3);
  const wallTex = createPlasterTexture();
  wallTex.repeat.set(2, 1);
  const woodTex = createWoodTexture('#7c512c', '#5b391b');
  const zellijTex = createZellijTexture();
  zellijTex.repeat.set(4, 1);

  const hFloorPbr = getPbrMaps('terrazzo', 3, 3);
  const hWallPbr = getPbrMaps('plaster', 2, 1);
  const hWoodPbr = getPbrMaps('wood', 1, 1);
  const hZellijPbr = getPbrMaps('zellij', 4, 1);

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    normalMap: hFloorPbr.normalMap,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughnessMap: hFloorPbr.roughnessMap,
    displacementMap: hFloorPbr.displacementMap,
    displacementScale: 0.008,
    displacementBias: -0.004,
    roughness: 1.0,
    envMapIntensity: 0.85,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    normalMap: hWallPbr.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: hWallPbr.roughnessMap,
    displacementMap: hWallPbr.displacementMap,
    displacementScale: 0.008,
    displacementBias: -0.004,
    color: '#efe0c8',
    roughness: 1.0,
    envMapIntensity: 0.65,
  });
  const ceilMat = new THREE.MeshStandardMaterial({ color: '#e6d7be', roughness: 0.92 });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    normalMap: hWoodPbr.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: hWoodPbr.roughnessMap,
    roughness: 1.0,
    envMapIntensity: 0.75,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#4c2f18', roughness: 0.68 });
  const zellijMat = new THREE.MeshPhysicalMaterial({
    map: zellijTex,
    normalMap: hZellijPbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: hZellijPbr.roughnessMap,
    displacementMap: hZellijPbr.displacementMap,
    displacementScale: 0.014,
    displacementBias: -0.004,
    roughness: 1.0,
    metalness: 0.06,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.2,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#dfb54f',
    metalness: 0.9,
    roughness: 0.22,
    envMapIntensity: 1.45,
  });

  // Floor & ceiling
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD, 24, 24), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), ceilMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = roomH;
  group.add(ceiling);

  // Exposed cedar ceiling beams
  for (const bz of [-1.6, 0, 1.6]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.14, 0.16), darkWoodMat);
    beam.position.set(0, roomH - 0.07, bz);
    group.add(beam);
  }

  // Four enclosing walls with subtle zellij wainscoting
  const addWall = (len: number, x: number, z: number, rotY: number): void => {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, roomH, 24, 16), wallMat);
    wall.position.set(x, roomH / 2, z);
    wall.rotation.y = rotY;
    wall.receiveShadow = true;
    group.add(wall);

    const dado = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.78, 32, 10), zellijMat);
    dado.position.set(
      x + Math.sin(rotY) * 0.01,
      0.39,
      z + Math.cos(rotY) * 0.01,
    );
    dado.rotation.y = rotY;
    group.add(dado);
  };
  addWall(roomW, 0, -halfD, 0);
  addWall(roomW, 0, halfD, Math.PI);
  addWall(roomD, -halfW, 0, Math.PI / 2);
  addWall(roomD, halfW, 0, -Math.PI / 2);

  // Moroccan Berber rug (zerbiya) in open floor area clear of bed base
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 1.6),
    new THREE.MeshStandardMaterial({ map: createRugTexture(), roughness: 0.94 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.45, 0.014, 0.72);
  rug.receiveShadow = true;
  group.add(rug);

  // Cozy wooden bed (Namousiya) along the north/far wall
  const bedX = -1.2;
  const bedZ = -1.15;
  const bedW = 1.55;
  const bedL = 2.05;
  const headboardThick = 0.1;
  const footboardThick = 0.08;
  const bedInnerL = bedL - headboardThick - footboardThick;
  const bedInnerCenterZ = bedZ + (headboardThick - footboardThick) / 2;
  const bedFloorGap = 0.005;

  const headboard = new THREE.Mesh(
    new THREE.BoxGeometry(bedW + 0.08, 1.08, headboardThick),
    darkWoodMat,
  );
  headboard.position.set(bedX, bedFloorGap + 0.54, bedZ - bedL / 2 + headboardThick / 2);
  group.add(headboard);

  const footboard = new THREE.Mesh(
    new THREE.BoxGeometry(bedW + 0.06, 0.52, footboardThick),
    darkWoodMat,
  );
  footboard.position.set(bedX, bedFloorGap + 0.26, bedZ + bedL / 2 - footboardThick / 2);
  group.add(footboard);

  const bedFrame = new THREE.Mesh(
    new THREE.BoxGeometry(bedW - 0.02, 0.33, bedInnerL - 0.004),
    woodMat,
  );
  bedFrame.position.set(bedX, bedFloorGap + 0.165, bedInnerCenterZ);
  bedFrame.castShadow = true;
  bedFrame.receiveShadow = true;
  group.add(bedFrame);

  const mattress = new THREE.Mesh(
    new THREE.BoxGeometry(bedW - 0.08, 0.2, bedInnerL - 0.02),
    new THREE.MeshStandardMaterial({ color: '#f5efe4', roughness: 0.88 }),
  );
  mattress.position.set(bedX, 0.438, bedInnerCenterZ);
  group.add(mattress);

  const blanket = new THREE.Mesh(
    new THREE.BoxGeometry(bedW + 0.02, 0.19, 1.2),
    new THREE.MeshStandardMaterial({ map: createBlanketTexture(), roughness: 0.9 }),
  );
  blanket.position.set(bedX, 0.495, bedZ + 0.32);
  blanket.castShadow = true;
  group.add(blanket);

  const pillowMat = new THREE.MeshStandardMaterial({ color: pillowColor, roughness: 0.84 });
  const pillowGoldMat = new THREE.MeshStandardMaterial({ color: '#d4a644', roughness: 0.82 });
  for (const px of [-0.36, 0.36]) {
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.15, 0.34), pillowMat);
    pillow.position.set(bedX + px, 0.642, bedZ - bedL / 2 + 0.33);
    pillow.rotation.x = 0.14;
    group.add(pillow);
  }
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.24), pillowGoldMat);
  cushion.position.set(bedX, 0.645, bedZ - bedL / 2 + 0.56);
  cushion.rotation.x = 0.22;
  group.add(cushion);

  addLocalCollider(bedX, bedZ, bedW + 0.06, bedL + 0.06);

  const bedHit = new THREE.Mesh(
    new THREE.BoxGeometry(bedW + 0.15, 1.05, bedL + 0.15),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  bedHit.position.set(bedX, 0.58, bedZ);
  bedHit.userData = {
    interactType: 'bed',
    label: 'الناموسية (نعس 30 ثانية حتى للصباح)',
  };
  group.add(bedHit);
  interactables.push(bedHit);

  // Nightstand + glowing brass Moroccan fanous lantern + vintage 3D twin-bell alarm clock (المكانة)
  const tableX = 0.05;
  const tableZ = -1.85;
  const nightstand = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.58, 0.54), woodMat);
  nightstand.position.set(tableX, 0.29, tableZ);
  nightstand.castShadow = true;
  group.add(nightstand);
  addLocalCollider(tableX, tableZ, 0.68, 0.58);

  const lanternX = tableX + 0.14;
  const lanternZ = tableZ - 0.09;
  const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.05, 8), brassMat);
  lanternBase.position.set(lanternX, 0.605, lanternZ);
  group.add(lanternBase);
  const lanternGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.075, 0.2, 6),
    new THREE.MeshStandardMaterial({
      color: '#ffdf9a',
      emissive: '#ffaa38',
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );
  lanternGlass.position.set(lanternX, 0.73, lanternZ);
  group.add(lanternGlass);
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.1, 6), brassMat);
  lanternCap.position.set(lanternX, 0.88, lanternZ);
  group.add(lanternCap);

  // 3D vintage twin-bell alarm clock (المكانة) positioned on nightstand right beside the pillow
  const alarmX = tableX - 0.15;
  const alarmZ = tableZ + 0.12;
  const alarmBaseY = 0.58;
  const alarmClockGroup = new THREE.Group();
  alarmClockGroup.position.set(alarmX, alarmBaseY, alarmZ);
  alarmClockGroup.rotation.y = -0.35;

  const enamelRedMat = new THREE.MeshStandardMaterial({
    color: '#a82c24',
    roughness: 0.32,
    metalness: 0.22,
  });
  const darkHandMat = new THREE.MeshBasicMaterial({ color: '#1b1611' });

  // Two brass feet resting flush on nightstand surface
  for (const fx of [-0.055, 0.055]) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.036, 8), brassMat);
    foot.position.set(fx, 0.018, 0.0);
    foot.rotation.z = fx < 0 ? -0.35 : 0.35;
    alarmClockGroup.add(foot);
  }

  // Round drum body
  const bodyMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.056, 22), enamelRedMat);
  bodyMesh.rotation.x = Math.PI / 2;
  bodyMesh.position.y = 0.112;
  alarmClockGroup.add(bodyMesh);

  // Brass bezel ring framing dial
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.009, 8, 24), brassMat);
  bezel.position.set(0, 0.112, 0.028);
  alarmClockGroup.add(bezel);

  // Crisp dial face
  const dialFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.082, 22),
    new THREE.MeshBasicMaterial({ map: createAlarmFaceTexture() }),
  );
  dialFace.position.set(0, 0.112, 0.03);
  alarmClockGroup.add(dialFace);

  // Clock hands pivoted at center of dial
  const handPivotH = new THREE.Group();
  handPivotH.position.set(0, 0.112, 0.033);
  const alarmHandH = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.042, 0.003), darkHandMat);
  alarmHandH.position.y = 0.017;
  handPivotH.add(alarmHandH);
  alarmClockGroup.add(handPivotH);

  const handPivotM = new THREE.Group();
  handPivotM.position.set(0, 0.112, 0.035);
  const alarmHandM = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.06, 0.003), darkHandMat);
  alarmHandM.position.y = 0.026;
  handPivotM.add(alarmHandM);
  alarmClockGroup.add(handPivotM);

  const pinCap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 8), brassMat);
  pinCap.rotation.x = Math.PI / 2;
  pinCap.position.set(0, 0.112, 0.035);
  alarmClockGroup.add(pinCap);

  // Twin brass dome bells perched on top
  for (const bx of [-0.068, 0.068]) {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 6), brassMat);
    stem.position.set(bx * 0.8, 0.195, 0);
    stem.rotation.z = bx < 0 ? 0.52 : -0.52;
    alarmClockGroup.add(stem);

    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      brassMat,
    );
    bell.position.set(bx, 0.21, 0);
    bell.rotation.z = bx < 0 ? 0.52 : -0.52;
    alarmClockGroup.add(bell);
  }

  // Center hammer/clapper that visibly vibrates between the bells while ringing
  const alarmHammer = new THREE.Group();
  alarmHammer.position.set(0, 0.195, 0);
  const hammerRod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.052, 6), brassMat);
  hammerRod.position.y = 0.024;
  alarmHammer.add(hammerRod);
  const hammerBall = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), brassMat);
  hammerBall.position.y = 0.05;
  alarmHammer.add(hammerBall);
  alarmClockGroup.add(alarmHammer);

  // Top stop button
  const stopBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.014, 10), brassMat);
  stopBtn.position.set(0, 0.203, 0);
  alarmClockGroup.add(stopBtn);

  group.add(alarmClockGroup);

  // Warm pulsing halo ring on nightstand while alarm is ringing
  const alarmGlowRing = new THREE.Mesh(
    new THREE.RingGeometry(0.11, 0.19, 28),
    new THREE.MeshBasicMaterial({
      color: '#ffbe4a',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    }),
  );
  alarmGlowRing.rotation.x = -Math.PI / 2;
  alarmGlowRing.position.set(alarmX, alarmBaseY + 0.006, alarmZ);
  alarmGlowRing.visible = false;
  group.add(alarmGlowRing);

  // Generous invisible hitbox for turning off the ringing alarm clock
  const alarmHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.36, 0.36),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  alarmHit.position.set(alarmX, alarmBaseY + 0.14, alarmZ);
  alarmHit.userData = {
    interactType: 'alarm_clock',
    label: 'طفي المكانة',
  };
  group.add(alarmHit);
  interactables.push(alarmHit);

  const lampLight = new THREE.PointLight('#ffbe66', 3.4, 8.5);
  lampLight.position.set(tableX + 0.15, 1.35, tableZ + 0.45);
  lampLight.castShadow = false;
  group.add(lampLight);

  // Subtle warm ceiling fill lantern
  const homeCeilGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 12),
    new THREE.MeshStandardMaterial({
      color: '#ffeed0',
      emissive: '#ffb85c',
      emissiveIntensity: 1.0,
    }),
  );
  homeCeilGlow.position.set(0, roomH - 0.35, 0);
  group.add(homeCeilGlow);
  const homeCeilLight = new THREE.PointLight('#ffdfb0', 1.6, 7.5);
  homeCeilLight.position.set(0, roomH - 0.6, 0.2);
  group.add(homeCeilLight);

  // Starry night window on the east/right side wall
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.38, 1.48), darkWoodMat);
  winFrame.position.set(halfW - 0.04, 1.68, -0.45);
  group.add(winFrame);

  const winPane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.32, 1.22),
    new THREE.MeshBasicMaterial({ map: createNightWindowTexture() }),
  );
  winPane.rotation.y = -Math.PI / 2;
  winPane.position.set(halfW - 0.1, 1.68, -0.45);
  group.add(winPane);

  // Low round Moroccan tea table (tabila) + berrad teapot & two mint tea glasses
  const teaX = 1.45;
  const teaZ = 0.72;
  const tabilaTop = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.4, 0.04, 24), brassMat);
  tabilaTop.position.set(teaX, 0.48, teaZ);
  group.add(tabilaTop);
  const tabilaLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 0.46, 12), darkWoodMat);
  tabilaLeg.position.set(teaX, 0.23, teaZ);
  group.add(tabilaLeg);
  addLocalCollider(teaX, teaZ, 0.88, 0.88);

  const berradBody = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 12), brassMat);
  berradBody.scale.set(1, 1.15, 1);
  berradBody.position.set(teaX - 0.08, 0.59, teaZ - 0.04);
  group.add(berradBody);
  const berradLid = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.09, 10), brassMat);
  berradLid.position.set(teaX - 0.08, 0.72, teaZ - 0.04);
  group.add(berradLid);

  const teaGlassMat = new THREE.MeshStandardMaterial({
    color: '#d4a13d',
    transparent: true,
    opacity: 0.88,
    roughness: 0.18,
  });
  for (const [gx, gz] of [
    [0.14, 0.1],
    [0.05, -0.18],
  ] as [number, number][]) {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.025, 0.08, 12), teaGlassMat);
    glass.position.set(teaX + gx, 0.54, teaZ + gz);
    group.add(glass);
  }

  // Soft floor pouf beside the tea table
  const pouf = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.26, 0.28, 18),
    new THREE.MeshStandardMaterial({ color: '#b44d2e', roughness: 0.88 }),
  );
  pouf.position.set(0.65, 0.14, 1.15);
  group.add(pouf);
  addLocalCollider(0.65, 1.15, 0.58, 0.58);

  // Return door to the shop (Bab L-Hanout • الحانوت) on the south wall
  const shopDoorX = 0.0;
  const shopDoorZ = halfD - 0.04;
  const doorMat = new THREE.MeshStandardMaterial({ color: '#154f39', roughness: 0.55 });
  const sdTop = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 0.14), darkWoodMat);
  sdTop.position.set(shopDoorX, 2.18, shopDoorZ - 0.03);
  group.add(sdTop);
  const sdL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.18, 0.14), darkWoodMat);
  sdL.position.set(shopDoorX - 0.52, 1.09, shopDoorZ - 0.03);
  group.add(sdL);
  const sdR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.18, 0.14), darkWoodMat);
  sdR.position.set(shopDoorX + 0.52, 1.09, shopDoorZ - 0.03);
  group.add(sdR);
  const sdPanel = new THREE.Mesh(new THREE.BoxGeometry(0.96, 2.13, 0.08), doorMat);
  sdPanel.position.set(shopDoorX, 1.065, shopDoorZ - 0.02);
  group.add(sdPanel);
  const sdKnob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), brassMat);
  sdKnob.position.set(shopDoorX - 0.34, 1.04, shopDoorZ - 0.1);
  group.add(sdKnob);

  const returnSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.28, 0.05),
    new THREE.MeshStandardMaterial({ map: createShopReturnSignTexture(), roughness: 0.42 }),
  );
  returnSign.position.set(shopDoorX, 2.48, shopDoorZ - 0.05);
  group.add(returnSign);

  const shopDoorHit = new THREE.Mesh(
    new THREE.BoxGeometry(1.06, 2.25, 0.32),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  shopDoorHit.position.set(shopDoorX, 1.12, shopDoorZ - 0.14);
  shopDoorHit.userData = {
    interactType: 'shop_door',
    label: 'رجع للحانوت',
  };
  group.add(shopDoorHit);
  interactables.push(shopDoorHit);

  // Connecting interior door on the west wall to the second friend's identical bedroom
  const friendDoorX = -halfW + 0.04;
  const friendDoorZ = 0.95;
  const friendDoorMat = new THREE.MeshStandardMaterial({ color: '#5b391b', roughness: 0.58 });
  const fdTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 1.12), darkWoodMat);
  fdTop.position.set(friendDoorX + 0.03, 2.18, friendDoorZ);
  group.add(fdTop);
  const fdLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.18, 0.09), darkWoodMat);
  fdLeft.position.set(friendDoorX + 0.03, 1.09, friendDoorZ - 0.52);
  group.add(fdLeft);
  const fdRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.18, 0.09), darkWoodMat);
  fdRight.position.set(friendDoorX + 0.03, 1.09, friendDoorZ + 0.52);
  group.add(fdRight);
  const fdPanel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.13, 0.96), friendDoorMat);
  fdPanel.position.set(friendDoorX + 0.02, 1.065, friendDoorZ);
  group.add(fdPanel);
  const fdKnob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), brassMat);
  fdKnob.position.set(friendDoorX + 0.1, 1.04, friendDoorZ + 0.34);
  group.add(fdKnob);

  const friendSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.28, 0.96),
    new THREE.MeshStandardMaterial({
      map: createBedroomDoorSignTexture(otherDoorTitle, otherDoorSubtitle),
      roughness: 0.42,
    }),
  );
  friendSign.position.set(friendDoorX + 0.05, 2.48, friendDoorZ);
  group.add(friendSign);

  const friendDoorHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 2.25, 1.06),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  friendDoorHit.position.set(friendDoorX + 0.14, 1.12, friendDoorZ);
  friendDoorHit.userData = {
    interactType: 'friend_room_door',
    label: otherDoorLabel,
  };
  group.add(friendDoorHit);
  interactables.push(friendDoorHit);

  return {
    group,
    originX,
    bounds: {
      minX: originX - halfW + 0.42,
      maxX: originX + halfW - 0.42,
      minZ: -halfD + 0.42,
      maxZ: halfD - 0.42,
    },
    colliders,
    interactables,
    spawnPoint: new THREE.Vector3(originX, 1.62, 1.35),
    spawnYaw: 0.32, // faces gently toward the cozy bed & glowing fanous lantern
    bedSleepPos: new THREE.Vector3(originX + bedX, 0.94, bedZ - bedL / 2 + 0.38),
    wakeStandPos: new THREE.Vector3(originX + 0.02, 1.62, -0.78),
    wakeYaw: 0.12,
    wakePitch: -0.56,
    lampLight,
    ceilLight: homeCeilLight,
    alarmClockGroup,
    alarmBaseY,
    alarmHammer,
    alarmGlowRing,
    alarmHit,
    alarmHandH: handPivotH as unknown as THREE.Mesh,
    alarmHandM: handPivotM as unknown as THREE.Mesh,
  };
}

export function createCustomerRig(arch: CustomerArch): CustomerRig {
  const root = new THREE.Group();
  const bodyRoot = new THREE.Group();
  root.add(bodyRoot);

  // Soft contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 18),
    new THREE.MeshBasicMaterial({
      color: '#1b140c',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  root.add(shadow);

  const skinMat = new THREE.MeshStandardMaterial({ color: arch.skinTone, roughness: 0.62 });
  const primaryTex = createFabricTexture(
    arch.primaryColor,
    arch.outfitStyle === 'djellaba' ? arch.accentColor : null,
  );
  const primaryMat = new THREE.MeshStandardMaterial({ map: primaryTex, roughness: 0.85 });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: arch.secondaryColor,
    roughness: 0.82,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: arch.accentColor,
    roughness: 0.72,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: arch.shoeColor, roughness: 0.5 });

  const hipY = 0.82;
  const legL = new THREE.Group();
  const legR = new THREE.Group();
  legL.position.set(-0.1, hipY, 0);
  legR.position.set(0.1, hipY, 0);
  bodyRoot.add(legL, legR);

  const buildLeg = (pivot: THREE.Group): void => {
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.056, 0.42, 10),
      arch.outfitStyle === 'djellaba' ? primaryMat : secondaryMat,
    );
    thigh.position.y = -0.21;
    pivot.add(thigh);

    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.044, 0.36, 10),
      arch.outfitStyle === 'djellaba' ? skinMat : secondaryMat,
    );
    shin.position.y = -0.58;
    pivot.add(shin);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.08, 0.2), shoeMat);
    shoe.position.set(0, -0.78, 0.045);
    pivot.add(shoe);
  };
  buildLeg(legL);
  buildLeg(legR);

  const torso = new THREE.Group();
  torso.position.set(0, hipY, 0);
  bodyRoot.add(torso);

  if (arch.outfitStyle === 'djellaba') {
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.29, 0.72, 12), primaryMat);
    skirt.position.y = -0.24;
    torso.add(skirt);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.21, 0.56, 12), primaryMat);
    chest.scale.set(1.08, 1, 0.78);
    chest.position.y = 0.28;
    torso.add(chest);

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.34, 8), primaryMat);
    hood.position.set(0, 0.44, -0.17);
    hood.rotation.x = -2.5;
    torso.add(hood);
  } else {
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.18, 10), secondaryMat);
    hips.scale.set(1.08, 1, 0.76);
    hips.position.y = 0.04;
    torso.add(hips);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.165, 0.48, 12), primaryMat);
    chest.scale.set(1.12, 1, 0.76);
    chest.position.y = 0.32;
    torso.add(chest);

    if (arch.outfitStyle === 'smart') {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.28, 0.03), accentMat);
      tie.position.set(0, 0.36, 0.14);
      torso.add(tie);
    } else if (arch.outfitStyle === 'modern') {
      const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.06), accentMat);
      scarf.position.set(0, 0.34, 0.125);
      torso.add(scarf);
    } else if (arch.outfitStyle === 'kid') {
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.182, 0.08, 10), accentMat);
      stripe.scale.set(1.12, 1, 0.76);
      stripe.position.y = 0.32;
      torso.add(stripe);
    }

    if (arch.hasBackpack) {
      const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.36, 0.16),
        new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.78 }),
      );
      pack.position.set(0, 0.34, -0.18);
      torso.add(pack);
    }
  }

  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.position.set(-0.245, 0.51, 0);
  armR.position.set(0.245, 0.51, 0);
  torso.add(armL, armR);

  const buildArm = (pivot: THREE.Group, side: -1 | 1): void => {
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.28, 10), primaryMat);
    upper.position.y = -0.14;
    pivot.add(upper);

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.046, 0.038, 0.26, 10),
      arch.outfitStyle === 'kid' ? skinMat : primaryMat,
    );
    forearm.position.set(0, -0.37, 0.04);
    forearm.rotation.x = -0.22;
    pivot.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 8, 8), skinMat);
    hand.position.set(0, -0.51, 0.075);
    pivot.add(hand);

    if (side === -1 && arch.hasBag) {
      const bag = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.1, 0.24, 10),
        new THREE.MeshStandardMaterial({ color: '#c49658', roughness: 0.9 }),
      );
      bag.position.set(-0.04, -0.66, 0.08);
      pivot.add(bag);
    } else if (side === -1 && arch.hasPurse) {
      const purse = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.17, 0.08),
        new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.45 }),
      );
      purse.position.set(-0.02, -0.6, 0.08);
      pivot.add(purse);
    }
  };
  buildArm(armL, -1);
  buildArm(armR, 1);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.6, 0);
  torso.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.064, 0.1, 10), skinMat);
  neck.position.y = 0.04;
  headPivot.add(neck);

  const headR = arch.ageGroup === 'kid' ? 0.145 : 0.132;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(headR, 16, 14), skinMat);
  skull.scale.set(0.92, 1.08, 0.98);
  skull.position.y = 0.18;
  headPivot.add(skull);

  const faceShell = new THREE.Mesh(
    new THREE.SphereGeometry(
      headR + 0.004,
      20,
      14,
      -Math.PI * 0.34,
      Math.PI * 0.68,
      Math.PI * 0.24,
      Math.PI * 0.56,
    ),
    new THREE.MeshStandardMaterial({ map: createFaceTexture(arch), roughness: 0.58 }),
  );
  faceShell.rotation.y = Math.PI / 2;
  faceShell.scale.set(0.98, 1.08, 0.92);
  faceShell.position.y = 0.18;
  headPivot.add(faceShell);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.052, 8), skinMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.175, headR + 0.012);
  headPivot.add(nose);

  if (arch.headwear !== 'scarf' && arch.headwear !== 'hijab_modern') {
    const earGeo = new THREE.SphereGeometry(0.024, 8, 8);
    const earL = new THREE.Mesh(earGeo, skinMat);
    earL.position.set(-headR * 0.92, 0.18, 0);
    const earR = earL.clone();
    earR.position.x = headR * 0.92;
    headPivot.add(earL, earR);
  }

  if (arch.headwear === 'scarf' || arch.headwear === 'hijab_modern') {
    const wrapMat = new THREE.MeshStandardMaterial({
      color: arch.headwear === 'scarf' ? arch.secondaryColor : arch.accentColor,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const wrapBack = new THREE.Mesh(
      new THREE.SphereGeometry(
        headR * 1.15,
        20,
        14,
        Math.PI * 0.62,
        Math.PI * 1.76,
        0,
        Math.PI * 0.78,
      ),
      wrapMat,
    );
    wrapBack.scale.set(0.98, 1.09, 1.08);
    wrapBack.position.set(0, 0.19, -0.025);
    headPivot.add(wrapBack);

    const wrapTop = new THREE.Mesh(
      new THREE.SphereGeometry(headR * 1.12, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.34),
      wrapMat,
    );
    wrapTop.scale.set(0.98, 1.05, 1.04);
    wrapTop.position.set(0, 0.21, -0.01);
    headPivot.add(wrapTop);

    const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.195, 0.22, 16), wrapMat);
    drape.position.set(0, 0.03, -0.035);
    headPivot.add(drape);
  } else if (arch.headwear === 'taqiyah') {
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(headR * 0.92, headR * 0.96, 0.09, 18),
      new THREE.MeshStandardMaterial({ color: '#f5f0e6', roughness: 0.85 }),
    );
    cap.position.set(0, 0.28, -0.01);
    headPivot.add(cap);
  } else {
    const hairMat = new THREE.MeshStandardMaterial({
      color: arch.hairColor || '#1e1610',
      roughness: 0.82,
    });
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(headR * 1.05, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat,
    );
    hairCap.scale.set(0.96, 1.06, 1.02);
    hairCap.position.set(0, 0.2, -0.01);
    headPivot.add(hairCap);

    if (arch.headwear === 'hair_curly') {
      for (let i = 0; i < 6; i++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), hairMat);
        const a = (i / 6) * Math.PI * 2;
        puff.position.set(Math.cos(a) * 0.075, 0.31, Math.sin(a) * 0.065);
        headPivot.add(puff);
      }
    }
  }

  if (arch.hasGlasses) {
    const rimMat = new THREE.MeshStandardMaterial({
      color: arch.hasSunglasses ? '#121212' : '#4a3828',
      metalness: 0.5,
      roughness: 0.25,
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: arch.hasSunglasses ? '#181c20' : '#d8ecf7',
      transparent: !arch.hasSunglasses,
      opacity: arch.hasSunglasses ? 0.95 : 0.3,
      roughness: 0.1,
    });
    for (const gx of [-0.044, 0.044]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.036, 0.012), lensMat);
      lens.position.set(gx, 0.195, headR + 0.008);
      headPivot.add(lens);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.042, 0.008), rimMat);
      rim.position.set(gx, 0.195, headR + 0.005);
      headPivot.add(rim);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.01), rimMat);
    bridge.position.set(0, 0.198, headR + 0.008);
    headPivot.add(bridge);
  }

  bodyRoot.scale.set(arch.buildScale, arch.heightScale, arch.buildScale);

  // Single smooth hand-raise timer triggered once when asking for products
  const REQUEST_HAND_DURATION = 1.9;
  let requestHandTimer = 0;
  const triggerRequestHand = (): void => {
    requestHandTimer = REQUEST_HAND_DURATION;
  };

  const updateAnimation = (dt: number, elapsed: number, state: CustomerAnimState): void => {
    if (requestHandTimer > 0) {
      requestHandTimer = Math.max(0, requestHandTimer - dt);
    }
    const waveProgress =
      requestHandTimer > 0 ? 1 - requestHandTimer / REQUEST_HAND_DURATION : -1;
    let raiseAmount = 0;
    if (waveProgress >= 0) {
      if (waveProgress < 0.22) {
        raiseAmount = waveProgress / 0.22;
      } else if (waveProgress < 0.72) {
        raiseAmount = 1;
      } else {
        raiseAmount = Math.max(0, (1 - waveProgress) / 0.28);
      }
      // Smoothstep easing for a natural human raise & lower
      raiseAmount = raiseAmount * raiseAmount * (3 - 2 * raiseAmount);
    }

    if (state === 'walking' || state === 'angry') {
      const freq = state === 'angry' ? 11.5 : 8.2;
      const swing = Math.sin(elapsed * freq) * (state === 'angry' ? 0.52 : 0.38);
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      armL.rotation.x = -swing * 0.7;
      armR.rotation.x = swing * 0.7;
      armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0, dt * 6);
      bodyRoot.position.y = Math.abs(Math.sin(elapsed * freq)) * 0.04;
      headPivot.rotation.y = state === 'angry' ? Math.sin(elapsed * 9) * 0.25 : 0;
      headPivot.rotation.x = 0;
    } else if (state === 'happy') {
      legL.rotation.x *= 0.85;
      legR.rotation.x *= 0.85;
      bodyRoot.position.y = Math.abs(Math.sin(elapsed * 7)) * 0.06;
      armR.rotation.x = THREE.MathUtils.lerp(
        armR.rotation.x,
        -1.65 + Math.sin(elapsed * 10) * 0.25,
        dt * 8,
      );
      armL.rotation.x *= 0.85;
      headPivot.rotation.x = Math.sin(elapsed * 8) * 0.14;
      headPivot.rotation.y = 0;
    } else if (state === 'impatient') {
      legL.rotation.x *= 0.85;
      legR.rotation.x = Math.sin(elapsed * 10) * 0.09;
      armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, -0.22, dt * 5);
      // Keep hand down when not actively performing the single request raise
      armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -0.18, dt * 6);
      armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0, dt * 6);
      bodyRoot.position.y = Math.sin(elapsed * 4) * 0.015;
      headPivot.rotation.y = Math.sin(elapsed * 2.8) * 0.22;
      headPivot.rotation.x = -0.04;
    } else if (state === 'paying') {
      legL.rotation.x *= 0.85;
      legR.rotation.x *= 0.85;
      armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -1.05, dt * 7);
      armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, -0.18, dt * 6);
      armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, 0.08, dt * 5);
      bodyRoot.position.y = Math.sin(elapsed * 2.2) * 0.01;
      headPivot.rotation.x = THREE.MathUtils.lerp(headPivot.rotation.x, 0.14, dt * 5);
      headPivot.rotation.y = Math.sin(elapsed * 1.1) * 0.08;
    } else {
      armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0, dt * 6);
      legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, 0, dt * 6);
      legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, 0, dt * 6);
      armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, Math.sin(elapsed * 1.4) * 0.04, dt * 4);
      armR.rotation.x = THREE.MathUtils.lerp(
        armR.rotation.x,
        -Math.sin(elapsed * 1.4) * 0.04,
        dt * 4,
      );
      bodyRoot.position.y = Math.sin(elapsed * 2.1) * 0.012;
      headPivot.rotation.y = Math.sin(elapsed * 1.2) * 0.12;
      headPivot.rotation.x = Math.sin(elapsed * 0.9) * 0.03;
    }

    // Apply single smooth right-hand raise override when asking for products
    if (raiseAmount > 0.001 && state !== 'walking' && state !== 'angry') {
      armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -2.25, raiseAmount);
      armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, -0.22, raiseAmount);
      headPivot.rotation.x = THREE.MathUtils.lerp(headPivot.rotation.x, -0.06, raiseAmount * 0.7);
    }
  };

  return { root, updateAnimation, triggerRequestHand };
}

export interface CoopPlayerAvatar {
  root: THREE.Group;
  setLabel: (name: string, role: PlayerRole, color: string) => void;
  setCarried: (productId: string | null) => void;
  setSpeaking: (speaking: boolean) => void;
  updateAnimation: (dt: number, elapsed: number, moving: boolean, speedScale?: number) => void;
}

export function createCoopPlayerAvatar(
  name: string,
  role: PlayerRole,
  color: string,
): CoopPlayerAvatar {
  const root = new THREE.Group();
  const bodyRoot = new THREE.Group();
  root.add(bodyRoot);

  // Soft contact shadow + speaking glow ring on floor
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 18),
    new THREE.MeshBasicMaterial({
      color: '#18120c',
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  const speakRing = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.44, 24),
    new THREE.MeshBasicMaterial({
      color: '#4de08d',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  speakRing.rotation.x = -Math.PI / 2;
  speakRing.position.y = 0.02;
  root.add(speakRing);

  const skinMat = new THREE.MeshStandardMaterial({ color: '#c89b72', roughness: 0.6 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: '#f2ebdc', roughness: 0.78 });
  const apronMat = new THREE.MeshStandardMaterial({ color, roughness: 0.72 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#273444', roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#2e1d12', roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#1b140e', roughness: 0.85 });

  // Legs
  const hipY = 0.82;
  const legL = new THREE.Group();
  const legR = new THREE.Group();
  legL.position.set(-0.1, hipY, 0);
  legR.position.set(0.1, hipY, 0);
  bodyRoot.add(legL, legR);
  for (const pivot of [legL, legR]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.052, 0.76, 10), pantsMat);
    leg.position.y = -0.38;
    pivot.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.2), shoeMat);
    shoe.position.set(0, -0.78, 0.045);
    pivot.add(shoe);
  }

  // Torso + Moroccan grocer apron
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.58, 14), shirtMat);
  torso.scale.set(1.08, 1, 0.78);
  torso.position.y = hipY + 0.3;
  torso.castShadow = true;
  bodyRoot.add(torso);

  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.62, 0.04), apronMat);
  apron.position.set(0, hipY + 0.12, 0.16);
  bodyRoot.add(apron);

  const apronStrap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.04), apronMat);
  apronStrap.position.set(0, hipY + 0.48, 0.155);
  bodyRoot.add(apronStrap);

  // Arms + carried item anchor in right hand
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.position.set(-0.26, hipY + 0.5, 0);
  armR.position.set(0.26, hipY + 0.5, 0);
  bodyRoot.add(armL, armR);
  for (const pivot of [armL, armR]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.46, 8), shirtMat);
    sleeve.position.y = -0.22;
    pivot.add(sleeve);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), skinMat);
    hand.position.y = -0.47;
    pivot.add(hand);
  }
  const carriedAnchor = new THREE.Group();
  carriedAnchor.position.set(0, -0.45, 0.18);
  armR.add(carriedAnchor);

  // Head + face + cap
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), skinMat);
  head.position.set(0, hipY + 0.78, 0);
  bodyRoot.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.162, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hairMat,
  );
  hair.position.set(0, hipY + 0.81, -0.01);
  bodyRoot.add(hair);

  const eyeMat = new THREE.MeshBasicMaterial({ color: '#1a1410' });
  for (const ex of [-0.055, 0.055]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), eyeMat);
    eye.position.set(ex, hipY + 0.79, 0.145);
    bodyRoot.add(eye);
  }

  // Floating overhead nameplate sprite
  let currentLabelKey = '';
  const spriteMat = new THREE.SpriteMaterial({
    map: createNameplateTexture(name, roleLabelAr(role), color),
    transparent: true,
    depthTest: false,
  });
  const nameplate = new THREE.Sprite(spriteMat);
  nameplate.position.set(0, 2.08, 0);
  nameplate.scale.set(1.15, 0.34, 1);
  root.add(nameplate);

  let currentCarriedId: string | null = null;
  let carriedMesh: THREE.Group | null = null;
  let speaking = false;

  const setLabel = (nextName: string, nextRole: PlayerRole, nextColor: string): void => {
    const key = `${nextName}|${nextRole}|${nextColor}`;
    if (key === currentLabelKey) return;
    currentLabelKey = key;
    if (spriteMat.map) spriteMat.map.dispose();
    spriteMat.map = createNameplateTexture(nextName, roleLabelAr(nextRole), nextColor);
    spriteMat.needsUpdate = true;
    apronMat.color.set(nextColor);
  };

  const setCarried = (productId: string | null): void => {
    if (productId === currentCarriedId) return;
    currentCarriedId = productId;
    if (carriedMesh) {
      carriedAnchor.remove(carriedMesh);
      carriedMesh.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && !m.geometry.userData?.shared) {
          m.geometry.dispose();
        }
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mm) => {
            if (!mm.userData?.shared) mm.dispose();
          });
        }
      });
      carriedMesh = null;
    }
    if (productId && PRODUCTS_BY_ID[productId]) {
      carriedMesh = createProductMesh(productId, 0.95);
      carriedAnchor.add(carriedMesh);
    }
  };

  const setSpeaking = (isSpeaking: boolean): void => {
    speaking = isSpeaking;
  };

  const updateAnimation = (dt: number, elapsed: number, moving: boolean, speedScale = 1): void => {
    if (moving) {
      const rate = 9.0 * Math.max(0.6, Math.min(1.6, speedScale));
      const swing = Math.sin(elapsed * rate) * 0.42;
      legL.rotation.x = swing;
      legR.rotation.x = -swing;
      armL.rotation.x = -swing * 0.65;
      armR.rotation.x = currentCarriedId
        ? THREE.MathUtils.lerp(armR.rotation.x, -0.78, dt * 8)
        : swing * 0.65;
      bodyRoot.position.y = Math.abs(Math.sin(elapsed * rate)) * 0.035;
    } else {
      legL.rotation.x = THREE.MathUtils.lerp(legL.rotation.x, 0, dt * 7);
      legR.rotation.x = THREE.MathUtils.lerp(legR.rotation.x, 0, dt * 7);
      armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, Math.sin(elapsed * 1.5) * 0.04, dt * 5);
      armR.rotation.x = currentCarriedId
        ? THREE.MathUtils.lerp(armR.rotation.x, -0.78, dt * 7)
        : THREE.MathUtils.lerp(armR.rotation.x, -Math.sin(elapsed * 1.5) * 0.04, dt * 5);
      bodyRoot.position.y = Math.sin(elapsed * 2.0) * 0.01;
    }
    const targetOp = speaking ? 0.65 + Math.sin(elapsed * 9) * 0.25 : 0;
    (speakRing.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.lerp(
      (speakRing.material as THREE.MeshBasicMaterial).opacity,
      targetOp,
      dt * 10,
    );
  };

  return { root, setLabel, setCarried, setSpeaking, updateAnimation };
}

