import * as THREE from 'three';
import { CUSTOMER_ARCHETYPES, type CustomerArch } from './data';
import { createCustomerRig, createSolidBananaGeometry, type CustomerRig } from './models';
import {
  createAwningTexture,
  createCartPriceSignTexture,
  createCityRoadTexture,
  createCityWindowTexture,
  createFruitCartCanopyTexture,
  createMoroccanDoorTexture,
  createMoroccanFacadeTexture,
  createShopFacadeSignTexture,
  createSidewalkTileTexture,
  createWoodTexture,
} from './textures';
import { getPbrMaps } from './pbr';

interface OutdoorInstanceEntry {
  matrix: THREE.Matrix4;
  color?: THREE.Color;
}

interface OutdoorInstanceCollector {
  pickets: THREE.Matrix4[];
  balconyFlowers: THREE.Matrix4[];
  winSills: THREE.Matrix4[];
  winLintels: THREE.Matrix4[];
  winShutters: OutdoorInstanceEntry[];
  lampPlinths: THREE.Matrix4[];
  lampShafts: THREE.Matrix4[];
  lampCaps: THREE.Matrix4[];
  lampLanterns: THREE.Matrix4[];
}

const _instDummy = new THREE.Object3D();

export interface NeighborhoodController {
  group: THREE.Group;
  streetLights: THREE.PointLight[];
  update: (dt: number, elapsed: number, dayProgress: number) => void;
}

interface PedestrianAgent {
  rig: CustomerRig;
  direction: 1 | -1;
  speed: number;
  baseZ: number;
  minX: number;
  maxX: number;
  phaseOffset: number;
}

interface CartShopperPoolEntry {
  rig: CustomerRig;
}

type CartShopperState = 'arriving' | 'browsing' | 'paying' | 'leaving' | 'away';

interface CartShopperSlot {
  poolIndex: number;
  lastPoolIndex: number;
  state: CartShopperState;
  timer: number;
  spotX: number;
  spotZ: number;
  walkZ: number;
  groundY: number;
  baseYaw: number;
  moveDir: 1 | -1;
  speed: number;
  phaseOffset: number;
}

interface CartShopperSystem {
  pool: CartShopperPoolEntry[];
  slots: CartShopperSlot[];
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

interface BuildingSpec {
  x: number;
  zFront: number;
  width: number;
  depth: number;
  height: number;
  floors: number;
  baseColor: string;
  plinthColor: string;
  trimColor: string;
  doorColor: string;
  shutterColor: string;
  facing: 1 | -1; // 1 faces +Z (toward shop), -1 faces -Z (toward street)
  shopSign?: {
    title: string;
    subtitle: string;
    bg: string;
    accent: string;
    awningColor?: 'red' | 'green';
  };
  hasLaundry?: boolean;
  hasMinaretGap?: boolean;
}

function addCastIronBalcony(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  width: number,
  ironMat: THREE.MeshStandardMaterial,
  slabMat: THREE.MeshStandardMaterial,
  potMat: THREE.MeshStandardMaterial,
  plantMat: THREE.MeshStandardMaterial,
  facing: 1 | -1,
  worldOffsetX: number,
  worldOffsetZ: number,
  collector: OutdoorInstanceCollector,
): void {
  const bGroup = new THREE.Group();
  const depth = 0.68;

  const slab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.13, depth), slabMat);
  slab.position.set(0, 0, (depth / 2) * facing);
  slab.castShadow = true;
  slab.receiveShadow = true;
  bGroup.add(slab);

  // Front top rail & bottom rail
  const railH = 0.92;
  const frontZ = depth * facing;
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.05, 0.05), ironMat);
  topRail.position.set(0, railH, frontZ);
  bGroup.add(topRail);

  const midRail = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.03, 0.03), ironMat);
  midRail.position.set(0, railH * 0.5, frontZ);
  bGroup.add(midRail);

  // Side rails
  for (const sx of [-width / 2, width / 2]) {
    const sideTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, depth), ironMat);
    sideTop.position.set(sx, railH, (depth / 2) * facing);
    bGroup.add(sideTop);
    const cornerPost = new THREE.Mesh(new THREE.BoxGeometry(0.055, railH, 0.055), ironMat);
    cornerPost.position.set(sx, railH / 2, frontZ);
    bGroup.add(cornerPost);
  }

  // Vertical iron pickets collected into a single GPU InstancedMesh
  const count = Math.max(5, Math.floor(width / 0.22));
  for (let i = 1; i < count; i++) {
    const px = -width / 2 + (width / count) * i;
    _instDummy.position.set(worldOffsetX + x + px, y + railH / 2, worldOffsetZ + z + frontZ);
    _instDummy.rotation.set(0, 0, 0);
    _instDummy.scale.set(1, 1, 1);
    _instDummy.updateMatrix();
    collector.pickets.push(_instDummy.matrix.clone());
  }

  // Small terracotta flower pot on balcony corner
  const potX = width * 0.28;
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.22, 10), potMat);
  pot.position.set(potX, 0.17, (depth * 0.55) * facing);
  bGroup.add(pot);
  const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), plantMat);
  bush.position.set(potX, 0.36, (depth * 0.55) * facing);
  bGroup.add(bush);
  for (let i = 0; i < 3; i++) {
    _instDummy.position.set(
      worldOffsetX + x + potX + (i - 1) * 0.08,
      y + 0.42 + (i % 2) * 0.06,
      worldOffsetZ + z + (depth * 0.55) * facing + 0.08 * facing,
    );
    _instDummy.rotation.set(0, i * 0.9, 0);
    _instDummy.scale.setScalar(0.9 + (i % 2) * 0.2);
    _instDummy.updateMatrix();
    collector.balconyFlowers.push(_instDummy.matrix.clone());
  }

  bGroup.position.set(x, y, z);
  parent.add(bGroup);
}

const _dishMetalMat = new THREE.MeshStandardMaterial({
  color: '#d8dde2',
  roughness: 0.42,
  metalness: 0.35,
});
const _dishDarkMat = new THREE.MeshStandardMaterial({
  color: '#4e555c',
  roughness: 0.55,
  metalness: 0.5,
});
const _acBoxMat = new THREE.MeshStandardMaterial({
  color: '#e3e1da',
  roughness: 0.55,
  metalness: 0.18,
});
const _acFanMat = new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.65 });
const _acGrilleMat = new THREE.MeshStandardMaterial({ color: '#70767b', roughness: 0.6 });
const _capMat = new THREE.MeshStandardMaterial({ color: '#a84f32', roughness: 0.72 });
const _roofMat = new THREE.MeshStandardMaterial({ color: '#c8b89f', roughness: 0.95 });
const _pipeMat = new THREE.MeshStandardMaterial({
  color: '#5c6063',
  metalness: 0.35,
  roughness: 0.55,
});
const _tankMat = new THREE.MeshStandardMaterial({ color: '#2b6f9e', roughness: 0.45 });
const _rollBoxMat = new THREE.MeshStandardMaterial({
  color: '#55615e',
  metalness: 0.5,
  roughness: 0.45,
});
const _dishPoleGeo = new THREE.CylinderGeometry(0.03, 0.035, 0.72, 6);
const _dishBowlGeo = new THREE.SphereGeometry(0.42, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
const _dishArmGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.36, 5);
const _acBoxGeo = new THREE.BoxGeometry(0.68, 0.46, 0.32);
const _acFanGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.04, 10);
const _acGrilleGeo = new THREE.BoxGeometry(0.18, 0.32, 0.03);

function addSatelliteDish(parent: THREE.Group, x: number, y: number, z: number): void {
  const dishGroup = new THREE.Group();
  const pole = new THREE.Mesh(_dishPoleGeo, _dishDarkMat);
  pole.position.y = 0.36;
  dishGroup.add(pole);

  _dishMetalMat.side = THREE.DoubleSide;
  const bowl = new THREE.Mesh(_dishBowlGeo, _dishMetalMat);
  bowl.position.set(0, 0.72, 0);
  bowl.rotation.x = Math.PI * 0.36;
  bowl.rotation.z = -0.35;
  dishGroup.add(bowl);

  const arm = new THREE.Mesh(_dishArmGeo, _dishDarkMat);
  arm.position.set(0.08, 0.78, 0.16);
  arm.rotation.x = 1.1;
  dishGroup.add(arm);

  dishGroup.position.set(x, y, z);
  parent.add(dishGroup);
}

function addAcUnit(parent: THREE.Group, x: number, y: number, z: number, facing: 1 | -1): void {
  const ac = new THREE.Group();
  const box = new THREE.Mesh(_acBoxGeo, _acBoxMat);
  ac.add(box);
  const fan = new THREE.Mesh(_acFanGeo, _acFanMat);
  fan.rotation.x = Math.PI / 2;
  fan.position.set(-0.1, 0, 0.16 * facing);
  ac.add(fan);
  const grille = new THREE.Mesh(_acGrilleGeo, _acGrilleMat);
  grille.position.set(0.2, 0, 0.165 * facing);
  ac.add(grille);
  ac.position.set(x, y, z);
  parent.add(ac);
}

function buildMoroccanBuilding(
  scene: THREE.Object3D,
  spec: BuildingSpec,
  shared: {
    winTex: THREE.CanvasTexture;
    litWinMat: THREE.MeshPhysicalMaterial;
    unlitWinMat: THREE.MeshPhysicalMaterial;
    recessMat: THREE.MeshStandardMaterial;
    laundryMats: THREE.MeshStandardMaterial[];
    ironMat: THREE.MeshStandardMaterial;
    slabMat: THREE.MeshStandardMaterial;
    potMat: THREE.MeshStandardMaterial;
    plantMat: THREE.MeshStandardMaterial;
    flowerMat: THREE.MeshStandardMaterial;
    plasterPbr: ReturnType<typeof getPbrMaps>;
    woodPbr: ReturnType<typeof getPbrMaps>;
    shutterPbr: ReturnType<typeof getPbrMaps>;
    redAwningTex: THREE.CanvasTexture;
    greenAwningTex: THREE.CanvasTexture;
    nightWindowMats: THREE.MeshStandardMaterial[];
    laundryItems: THREE.Mesh[];
    collector: OutdoorInstanceCollector;
  },
): void {
  const group = new THREE.Group();
  const { width, depth, height, floors, facing } = spec;
  const wallTex = createMoroccanFacadeTexture(
    spec.baseColor,
    spec.plinthColor,
    spec.trimColor,
    floors,
  );
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    normalMap: shared.plasterPbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: shared.plasterPbr.roughnessMap,
    displacementMap: shared.plasterPbr.displacementMap,
    displacementScale: 0.032,
    displacementBias: -0.016,
    roughness: 0.9,
  });
  const sideMat = new THREE.MeshStandardMaterial({
    color: spec.baseColor,
    normalMap: shared.plasterPbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: shared.plasterPbr.roughnessMap,
    displacementMap: shared.plasterPbr.displacementMap,
    displacementScale: 0.032,
    displacementBias: -0.016,
    roughness: 0.92,
  });

  // Main building volume anchored at street sidewalk top (y = -0.01) with subdivided geometry for plaster displacement
  const baseY = -0.01;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth, 8, 10, 4),
    [sideMat, sideMat, _roofMat, _roofMat, facing === 1 ? wallMat : sideMat, facing === -1 ? wallMat : sideMat],
  );
  body.position.set(0, baseY + height / 2, (-depth / 2) * facing);
  body.receiveShadow = true;
  group.add(body);

  // Projecting roof cornice + parapet wall (capped to building width so adjacent walls never overlap or clip)
  const cornice = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.22, depth + 0.18),
    shared.slabMat,
  );
  cornice.position.set(0, baseY + height + 0.05, (-depth / 2) * facing + 0.06 * facing);
  group.add(cornice);

  const parapetH = 0.65;
  const frontParapet = new THREE.Mesh(
    new THREE.BoxGeometry(width, parapetH, 0.22, 6, 2, 1),
    wallMat,
  );
  frontParapet.position.set(0, baseY + height + 0.16 + parapetH / 2, -0.1 * facing);
  group.add(frontParapet);

  // Decorative tile coping cap on parapet
  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.09, 0.28),
    _capMat,
  );
  cap.position.set(0, baseY + height + 0.16 + parapetH + 0.04, -0.1 * facing);
  group.add(cap);

  // Rooftop details: satellite dish, water tank, stairwell block
  const stair = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.28, 1.85, 2.2),
    sideMat,
  );
  stair.position.set(width * 0.24, baseY + height + 0.92, (-depth * 0.52) * facing);
  group.add(stair);

  const tank = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.48, 1.05, 8),
    _tankMat,
  );
  tank.position.set(-width * 0.28, baseY + height + 0.68, (-depth * 0.35) * facing);
  group.add(tank);

  addSatelliteDish(group, -width * 0.12, baseY + height + 0.18, -0.55 * facing);
  addSatelliteDish(group, width * 0.18, baseY + height + 1.85, (-depth * 0.45) * facing);

  const faceZ = 0.01 * facing;

  // Ground-floor arched residential door (wood PBR)
  const doorW = 1.38;
  const doorH = 2.48;
  const doorX = spec.shopSign ? -width * 0.3 : 0;
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(doorW, doorH, 0.12),
    new THREE.MeshStandardMaterial({
      map: createMoroccanDoorTexture(spec.doorColor),
      normalMap: shared.woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: shared.woodPbr.roughnessMap,
      roughness: 0.66,
    }),
  );
  door.position.set(doorX, baseY + doorH / 2, faceZ + 0.05 * facing);
  door.receiveShadow = true;
  group.add(door);

  // Small stone step at doorway
  const step = new THREE.Mesh(
    new THREE.BoxGeometry(doorW + 0.35, 0.14, 0.42),
    shared.slabMat,
  );
  step.position.set(doorX, baseY + 0.07, faceZ + 0.18 * facing);
  step.receiveShadow = true;
  group.add(step);

  // Potted bougainvillea beside the residential door
  const pX = doorX + (spec.shopSign ? -0.95 : 1.15);
  const dPot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.34, 10), shared.potMat);
  dPot.position.set(pX, baseY + 0.17, faceZ + 0.28 * facing);
  group.add(dPot);
  const dBush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), shared.plantMat);
  dBush.position.set(pX, baseY + 0.54, faceZ + 0.28 * facing);
  group.add(dBush);
  const dFlower = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), shared.flowerMat);
  dFlower.position.set(pX + 0.08, baseY + 0.68, faceZ + 0.36 * facing);
  group.add(dFlower);

  // Optional ground-floor neighboring Moroccan storefront (bakery/café/barber)
  if (spec.shopSign) {
    const sfX = width * 0.16;
    const sfW = width * 0.5;
    const sfH = 2.65;
    const frameMat = new THREE.MeshStandardMaterial({ color: spec.shopSign.bg, roughness: 0.48 });
    const sfBack = new THREE.Mesh(new THREE.BoxGeometry(sfW, sfH, 0.08), shared.recessMat);
    sfBack.position.set(sfX, baseY + sfH / 2, faceZ + 0.03 * facing);
    group.add(sfBack);

    // Side frame pillars
    for (const sx of [-sfW / 2, sfW / 2]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.14, sfH, 0.14), frameMat);
      pil.position.set(sfX + sx, baseY + sfH / 2, faceZ + 0.06 * facing);
      group.add(pil);
    }

    // Half-rolled metal shutter lip
    const rollBox = new THREE.Mesh(
      new THREE.BoxGeometry(sfW, 0.28, 0.18),
      new THREE.MeshStandardMaterial({
        color: '#55615e',
        metalness: 0.58,
        roughness: 0.42,
        normalMap: shared.shutterPbr.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: shared.shutterPbr.roughnessMap,
      }),
    );
    rollBox.position.set(sfX, baseY + sfH - 0.14, faceZ + 0.08 * facing);
    group.add(rollBox);

    // Arabic shop sign board with subtle glossy clearcoat & warm dusk glow
    const signTex = createShopFacadeSignTexture(
      spec.shopSign.title,
      spec.shopSign.subtitle,
      spec.shopSign.bg,
      spec.shopSign.accent,
    );
    const signMat = new THREE.MeshPhysicalMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: new THREE.Color('#ffdfa0'),
      emissiveIntensity: 0.22,
      roughness: 0.34,
      clearcoat: 0.58,
      clearcoatRoughness: 0.22,
    });
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(sfW + 0.16, 0.72, 0.12),
      signMat,
    );
    sign.position.set(sfX, baseY + sfH + 0.4, faceZ + 0.12 * facing);
    shared.nightWindowMats.push(signMat);
    group.add(sign);

    // Sloped cloth awning
    const awnTex =
      spec.shopSign.awningColor === 'green' ? shared.greenAwningTex : shared.redAwningTex;
    const awn = new THREE.Mesh(
      new THREE.BoxGeometry(sfW + 0.24, 0.05, 1.05),
      new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.78 }),
    );
    awn.position.set(sfX, baseY + sfH - 0.12, faceZ + 0.52 * facing);
    awn.rotation.x = 0.26 * facing;
    awn.castShadow = true;
    group.add(awn);
  }

  // Upper-floor windows, wooden louver shutters, balconies, AC units
  const groundFloorH = 3.55;
  const upperH = Math.max(2.6, (height - groundFloorH) / Math.max(1, floors - 1));
  const cols = width >= 9 ? 3 : 2;
  const colSpacing = width / (cols + 0.55);

  for (let f = 1; f < floors; f++) {
    const floorBaseY = baseY + groundFloorH + (f - 1) * upperH;
    const winY = floorBaseY + upperH * 0.5;
    const hasBalconyHere = f === 1 || (f === 2 && width >= 8.5);

    for (let col = 0; col < cols; col++) {
      const wx = -((cols - 1) * colSpacing) / 2 + col * colSpacing;
      const wW = 1.08;
      const wH = f === 1 && col === Math.floor(cols / 2) && hasBalconyHere ? 1.85 : 1.28;
      const adjustedY =
        wH > 1.5 ? floorBaseY + wH / 2 + 0.06 : winY;

      // Shared emissive window materials (2 materials instead of ~60!)
      const isLitAtNight = ((f * 7 + col * 13 + Math.round(spec.x)) & 3) !== 0;
      const winPane = new THREE.Mesh(
        new THREE.BoxGeometry(wW, wH, 0.09),
        isLitAtNight ? shared.litWinMat : shared.unlitWinMat,
      );
      winPane.position.set(wx, adjustedY, faceZ + 0.04 * facing);
      group.add(winPane);

      // Stone sill + header lintel collected into GPU InstancedMeshes
      _instDummy.position.set(
        spec.x + wx,
        adjustedY - wH / 2 - 0.03,
        spec.zFront + faceZ + 0.1 * facing,
      );
      _instDummy.rotation.set(0, 0, 0);
      _instDummy.scale.set(1, 1, 1);
      _instDummy.updateMatrix();
      shared.collector.winSills.push(_instDummy.matrix.clone());

      _instDummy.position.set(
        spec.x + wx,
        adjustedY + wH / 2 + 0.04,
        spec.zFront + faceZ + 0.07 * facing,
      );
      _instDummy.updateMatrix();
      shared.collector.winLintels.push(_instDummy.matrix.clone());

      // Open louvered wooden shutters flanking window (collected into 1 GPU InstancedMesh with per-instance color!)
      const shutterColor = new THREE.Color(spec.shutterColor);
      for (const side of [-1, 1] as const) {
        _instDummy.position.set(
          spec.x + wx + side * (wW / 2 + 0.18),
          adjustedY,
          spec.zFront + faceZ + 0.075 * facing,
        );
        _instDummy.rotation.set(0, side * -0.18 * facing, 0);
        _instDummy.scale.set(1, wH / 1.28, 1);
        _instDummy.updateMatrix();
        shared.collector.winShutters.push({
          matrix: _instDummy.matrix.clone(),
          color: shutterColor,
        });
      }

      // Balcony on center column of lower upper floors
      if (hasBalconyHere && col === Math.floor(cols / 2)) {
        addCastIronBalcony(
          group,
          wx,
          floorBaseY + 0.02,
          faceZ,
          wW + 1.05,
          shared.ironMat,
          shared.slabMat,
          shared.potMat,
          shared.plantMat,
          facing,
          spec.x,
          spec.zFront,
          shared.collector,
        );

        // Optional hanging laundry line on upper balcony
        if (spec.hasLaundry && f === 2) {
          const line = new THREE.Mesh(
            new THREE.BoxGeometry(wW + 0.9, 0.015, 0.015),
            shared.ironMat,
          );
          line.position.set(wx, floorBaseY + 1.38, faceZ + 0.62 * facing);
          group.add(line);
          for (let li = 0; li < 4; li++) {
            const cloth = new THREE.Mesh(
              new THREE.PlaneGeometry(0.28, 0.44 - (li % 2) * 0.08),
              shared.laundryMats[(li + f) % shared.laundryMats.length],
            );
            cloth.position.set(
              wx - 0.56 + li * 0.37,
              floorBaseY + 1.15,
              faceZ + 0.63 * facing,
            );
            cloth.userData.phase = li * 1.1 + spec.x;
            group.add(cloth);
            shared.laundryItems.push(cloth);
          }
        }
      }
    }

    // Add AC compressor unit on alternating floors
    if (f === 1 && width >= 8) {
      addAcUnit(group, width * 0.36, floorBaseY + 0.72, faceZ + 0.16 * facing, facing);
    }
  }

  // Vertical exterior rainwater drainpipe on building outer edge (away from shop walls)
  const pipeSide = spec.facing === -1 && spec.x < 0 ? -1 : 1;
  const pipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, height, 6),
    _pipeMat,
  );
  pipe.position.set(pipeSide * (width / 2 - 0.16), baseY + height / 2, faceZ + 0.06 * facing);
  group.add(pipe);

  // Subtle horizontal stone string-course above ground floor (flush with building width to avoid seam z-fighting)
  const band = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.14, 0.12),
    shared.slabMat,
  );
  band.position.set(0, baseY + groundFloorH - 0.05, faceZ + 0.06 * facing);
  group.add(band);

  group.position.set(spec.x, 0, spec.zFront);
  scene.add(group);
}

function buildStreetLamp(
  scene: THREE.Object3D,
  x: number,
  z: number,
  collector: OutdoorInstanceCollector,
): THREE.PointLight | null {
  const baseY = -0.01;

  _instDummy.rotation.set(0, 0, 0);
  _instDummy.scale.set(1, 1, 1);

  _instDummy.position.set(x, baseY + 0.275, z);
  _instDummy.updateMatrix();
  collector.lampPlinths.push(_instDummy.matrix.clone());

  _instDummy.position.set(x, baseY + 2.45, z);
  _instDummy.updateMatrix();
  collector.lampShafts.push(_instDummy.matrix.clone());

  _instDummy.position.set(x, baseY + 4.72, z);
  _instDummy.updateMatrix();
  collector.lampCaps.push(_instDummy.matrix.clone());

  _instDummy.position.set(x, baseY + 4.46, z);
  _instDummy.updateMatrix();
  collector.lampLanterns.push(_instDummy.matrix.clone());

  // Subtle real warm illumination only on central street lamps on stronger non-touch GPUs
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : null;
  const isTouch =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  const isWeak =
    nav !== null &&
    ((typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4) ||
      (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4));
  if (!isTouch && !isWeak && Math.abs(x) < 5.1) {
    const pt = new THREE.PointLight('#ffca7a', 0, 11);
    pt.position.set(x, baseY + 4.35, z);
    pt.visible = false;
    scene.add(pt);
    return pt;
  }
  return null;
}

function buildCityTree(
  scene: THREE.Object3D,
  x: number,
  z: number,
  type: 'orange' | 'palm',
  swayList: THREE.Object3D[],
): void {
  const g = new THREE.Group();
  const baseY = -0.01;
  const stonePbr = getPbrMaps('stone', 1, 1);
  const barkPbr = getPbrMaps('bark', 1, 2);
  const planterMat = new THREE.MeshStandardMaterial({
    color: '#b9aa94',
    normalMap: stonePbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: stonePbr.roughnessMap,
    roughness: 0.9,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: '#593d28',
    roughnessMap: barkPbr.roughnessMap,
    roughness: 0.96,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#6b4a2e',
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: barkPbr.roughnessMap,
    displacementMap: barkPbr.displacementMap,
    displacementScale: 0.022,
    displacementBias: -0.011,
    roughness: 0.92,
  });

  // Square sandstone sidewalk tree bed
  const planter = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 1.1), planterMat);
  planter.position.y = baseY + 0.14;
  planter.castShadow = true;
  planter.receiveShadow = true;
  g.add(planter);

  const soil = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.92), soilMat);
  soil.position.y = baseY + 0.28;
  soil.receiveShadow = true;
  g.add(soil);

  if (type === 'orange') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 1.9, 10, 6), trunkMat);
    trunk.position.y = baseY + 1.15;
    trunk.castShadow = true;
    g.add(trunk);

    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(0, baseY + 2.25, 0);
    const leafColors = ['#2d6b39', '#387d43', '#275c31'];
    const leafMats = leafColors.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
    const puffOffsets: [number, number, number, number][] = [
      [0, 0.35, 0, 0.78],
      [-0.48, 0.05, 0.24, 0.56],
      [0.46, 0.1, -0.22, 0.58],
      [0.12, 0.12, 0.45, 0.52],
      [-0.18, 0.08, -0.44, 0.5],
    ];
    puffOffsets.forEach(([px, py, pz, r], idx) => {
      const puff = new THREE.Mesh(
        new THREE.DodecahedronGeometry(r, 0),
        leafMats[idx % leafMats.length],
      );
      puff.position.set(px, py, pz);
      puff.castShadow = true;
      canopyGroup.add(puff);
    });

    // Little Moroccan bitter oranges nestled in the crown (1 InstancedMesh)
    const orgMat = new THREE.MeshPhysicalMaterial({
      color: '#e67e22',
      roughness: 0.44,
      clearcoat: 0.22,
      clearcoatRoughness: 0.4,
    });
    const orgGeo = new THREE.SphereGeometry(0.06, 6, 6);
    const orgInst = new THREE.InstancedMesh(orgGeo, orgMat, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      _instDummy.position.set(Math.cos(a) * 0.62, 0.1 + (i % 3) * 0.16, Math.sin(a) * 0.62);
      _instDummy.rotation.set(0, 0, 0);
      _instDummy.scale.setScalar(0.92 + (i % 2) * 0.14);
      _instDummy.updateMatrix();
      orgInst.setMatrixAt(i, _instDummy.matrix);
    }
    orgInst.instanceMatrix.needsUpdate = true;
    orgInst.computeBoundingSphere();
    canopyGroup.add(orgInst);
    g.add(canopyGroup);
    swayList.push(canopyGroup);
  } else {
    // Tall Moroccan palm silhouette with displaced bark trunk
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 4.6, 10, 10), trunkMat);
    trunk.position.y = baseY + 2.4;
    trunk.rotation.z = 0.04;
    trunk.castShadow = true;
    g.add(trunk);

    const crown = new THREE.Group();
    crown.position.set(-0.08, baseY + 4.72, 0);
    const frondMat = new THREE.MeshStandardMaterial({
      color: '#346e3b',
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 8; i++) {
      const frond = new THREE.Group();
      frond.rotation.y = (i / 8) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 1.9), frondMat);
      blade.position.set(0, 0.1, 0.92);
      blade.rotation.x = 0.36;
      blade.castShadow = true;
      frond.add(blade);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.9), frondMat);
      tip.position.set(0, -0.45, 2.02);
      tip.rotation.x = 0.85;
      tip.castShadow = true;
      frond.add(tip);
      crown.add(frond);
    }
    g.add(crown);
    swayList.push(crown);
  }

  g.position.set(x, 0, z);
  scene.add(g);
}

function buildParkedScooter(
  scene: THREE.Object3D,
  x: number,
  z: number,
  rotY: number,
  nightLampMats: THREE.MeshStandardMaterial[],
): void {
  const g = new THREE.Group();
  const baseY = -0.09; // parked right beside curb on road edge
  const tirePbr = getPbrMaps('asphalt', 1, 1);
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#1c1d1f',
    roughness: 0.88,
    normalMap: tirePbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tirePbr.roughnessMap,
  });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#c8d0d6', metalness: 0.88, roughness: 0.22 });
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: '#b83c2a',
    roughness: 0.24,
    metalness: 0.28,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.3,
  });
  const seatMat = new THREE.MeshStandardMaterial({ color: '#2b241f', roughness: 0.78 });

  for (const wz of [-0.52, 0.52]) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.06, 6, 12), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.position.set(0, baseY + 0.3, wz);
    tire.castShadow = true;
    g.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 10), rimMat);
    rim.rotation.z = Math.PI / 2;
    rim.position.set(0, baseY + 0.3, wz);
    g.add(rim);
  }

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.96), bodyMat);
  chassis.position.set(0, baseY + 0.54, 0);
  chassis.castShadow = true;
  g.add(chassis);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.52), seatMat);
  seat.position.set(0, baseY + 0.72, -0.18);
  seat.castShadow = true;
  g.add(seat);

  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.54, 0.12), bodyMat);
  shield.position.set(0, baseY + 0.78, 0.42);
  shield.rotation.x = -0.22;
  shield.castShadow = true;
  g.add(shield);

  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.56, 8), rimMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, baseY + 1.04, 0.38);
  g.add(bar);

  const scooterLampMat = new THREE.MeshStandardMaterial({
    color: '#fff2cc',
    emissive: '#ffdf8c',
    emissiveIntensity: 0.4,
  });
  nightLampMats.push(scooterLampMat);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 10), scooterLampMat);
  lamp.position.set(0, baseY + 0.98, 0.48);
  g.add(lamp);

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  scene.add(g);
}

function buildDistantMinaretAndSkyline(
  scene: THREE.Object3D,
  nightLampMats: THREE.MeshStandardMaterial[],
): void {
  const skyStonePbr = getPbrMaps('stone', 2, 3);
  const zellijPbr = getPbrMaps('zellij', 2, 1);
  const skyMatA = new THREE.MeshStandardMaterial({ color: '#d7b590', roughness: 0.96, roughnessMap: skyStonePbr.roughnessMap });
  const skyMatB = new THREE.MeshStandardMaterial({ color: '#cbb39b', roughness: 0.96, roughnessMap: skyStonePbr.roughnessMap });
  const skyMatC = new THREE.MeshStandardMaterial({ color: '#e2ceb2', roughness: 0.96, roughnessMap: skyStonePbr.roughnessMap });

  const silhouettes: [number, number, number, number, number][] = [
    [-28, -26, 9, 15, 7],
    [-18, -28, 10, 17.5, 8],
    [-8, -27, 8, 16, 7],
    [10, -28, 11, 18, 8],
    [21, -26, 9, 14.5, 7],
    [30, -25, 8, 16.5, 7],
  ];
  silhouettes.forEach(([x, z, w, h, d], idx) => {
    const mat = idx % 3 === 0 ? skyMatA : idx % 3 === 1 ? skyMatB : skyMatC;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    b.position.set(x, h / 2 - 0.1, z);
    scene.add(b);
  });

  // Classic square Moroccan mosque minaret visible down the street gap
  const minaret = new THREE.Group();
  const minColor = new THREE.MeshStandardMaterial({
    color: '#d9ab7c',
    normalMap: skyStonePbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: skyStonePbr.roughnessMap,
    roughness: 0.92,
  });
  const tileBandMat = new THREE.MeshPhysicalMaterial({
    color: '#1b6b54',
    normalMap: zellijPbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: zellijPbr.roughnessMap,
    roughness: 0.28,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#e0b857',
    metalness: 0.85,
    roughness: 0.2,
    envMapIntensity: 1.4,
  });

  const tower = new THREE.Mesh(new THREE.BoxGeometry(3.4, 21.5, 3.4), minColor);
  tower.position.y = 10.75;
  minaret.add(tower);

  const zellijBand = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.9, 3.52), tileBandMat);
  zellijBand.position.y = 20.1;
  minaret.add(zellijBand);

  const merlonCap = new THREE.Mesh(new THREE.BoxGeometry(3.75, 0.42, 3.75), minColor);
  merlonCap.position.y = 21.6;
  minaret.add(merlonCap);

  const lantern = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.7, 1.75), minColor);
  lantern.position.y = 23.1;
  minaret.add(lantern);

  // Warm glowing minaret balcony ring at dusk/night for bloom accent
  const minaretBeaconMat = new THREE.MeshStandardMaterial({
    color: '#ffe4a6',
    emissive: '#ffb84d',
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  nightLampMats.push(minaretBeaconMat);
  const beaconBand = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.46, 1.86), minaretBeaconMat);
  beaconBand.position.y = 23.6;
  minaret.add(beaconBand);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), tileBandMat);
  dome.position.y = 24.5;
  minaret.add(dome);

  // Golden jamour spheres atop the minaret
  for (const [dy, dr] of [
    [25.6, 0.24],
    [26.05, 0.16],
    [26.4, 0.1],
  ] as [number, number][]) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(dr, 10, 10), goldMat);
    s.position.y = dy;
    minaret.add(s);
  }

  minaret.position.set(1.2, -0.1, -30.5);
  scene.add(minaret);
}

function buildFruitCartAndVendor(
  scene: THREE.Object3D,
  x: number,
  z: number,
): { vendor: CustomerRig; shopperSystem: CartShopperSystem } {
  const cart = new THREE.Group();
  const groundY = -0.01; // rests flush on opposite sidewalk curb

  const woodTex = createWoodTexture('#82502a', '#533018');
  const cartWoodPbr = getPbrMaps('wood', 2, 1);
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    normalMap: cartWoodPbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: cartWoodPbr.roughnessMap,
    roughness: 0.76,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: '#4c2c16',
    normalMap: cartWoodPbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: cartWoodPbr.roughnessMap,
    roughness: 0.8,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: '#3c4340',
    metalness: 0.68,
    roughness: 0.34,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#dfb350',
    metalness: 0.82,
    roughness: 0.22,
    envMapIntensity: 1.3,
  });

  // Cart flatbed deck (2.25m wide x 1.0m deep)
  const deckY = groundY + 0.84;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.12, 1.0), woodMat);
  deck.position.set(0, deckY, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  cart.add(deck);

  // Slatted wooden side panels around the cart bed
  const skirtFront = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.26, 0.06), darkWoodMat);
  skirtFront.position.set(0, deckY - 0.1, 0.48);
  cart.add(skirtFront);
  const skirtBack = skirtFront.clone();
  skirtBack.position.z = -0.48;
  cart.add(skirtBack);

  // Raised wooden rim rail for crates
  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(2.29, 0.08, 0.05), woodMat);
  frontLip.position.set(0, deckY + 0.1, 0.48);
  cart.add(frontLip);
  const backLip = frontLip.clone();
  backLip.position.z = -0.48;
  cart.add(backLip);

  // Two large spoked wooden/iron cart wheels on the left/right edges (spokes instanced per wheel!)
  const wheelR = 0.42;
  const spokeGeo = new THREE.CylinderGeometry(0.018, 0.018, wheelR * 2, 6);
  for (const wx of [-1.18, 1.18]) {
    const wGroup = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelR, 0.045, 6, 12), darkWoodMat);
    rim.rotation.y = Math.PI / 2;
    rim.castShadow = true;
    wGroup.add(rim);
    const ironBand = new THREE.Mesh(new THREE.TorusGeometry(wheelR + 0.032, 0.015, 5, 12), metalMat);
    ironBand.rotation.y = Math.PI / 2;
    wGroup.add(ironBand);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 12), metalMat);
    hub.rotation.z = Math.PI / 2;
    wGroup.add(hub);
    const spokeInst = new THREE.InstancedMesh(spokeGeo, darkWoodMat, 8);
    for (let s = 0; s < 8; s++) {
      _instDummy.position.set(0, 0, 0);
      _instDummy.rotation.set((s / 8) * Math.PI, 0, 0);
      _instDummy.scale.set(1, 1, 1);
      _instDummy.updateMatrix();
      spokeInst.setMatrixAt(s, _instDummy.matrix);
    }
    spokeInst.instanceMatrix.needsUpdate = true;
    spokeInst.computeBoundingSphere();
    wGroup.add(spokeInst);
    wGroup.position.set(wx, groundY + wheelR + 0.02, 0);
    cart.add(wGroup);
  }

  // Axle beam connecting the two wheels
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.48, 8), metalMat);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(0, groundY + wheelR + 0.02, 0);
  cart.add(axle);

  // Support legs resting flush on sidewalk + wooden push handles
  for (const lx of [-0.95, 0.95]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, deckY - groundY - 0.04, 0.08), darkWoodMat);
    leg.position.set(lx, groundY + (deckY - groundY) / 2, 0.36);
    cart.add(leg);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.56, 8), darkWoodMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(lx * 1.45, deckY + 0.02, -0.22);
    cart.add(handle);
  }

  // Lower storage shelf with extra wooden crates
  const lowerShelf = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.68), darkWoodMat);
  lowerShelf.position.set(0, groundY + 0.32, 0.08);
  cart.add(lowerShelf);
  for (const cx of [-0.55, 0.52]) {
    const spareCrate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.42), woodMat);
    spareCrate.position.set(cx, groundY + 0.46, 0.08);
    cart.add(spareCrate);
  }

  // 6 tilted fruit crates filled with colorful fresh Moroccan fruits (disir!)
  const crateDefs: {
    cx: number;
    cz: number;
    kind: 'oranges' | 'apples_red' | 'bananas' | 'watermelon' | 'pomegranate' | 'pears';
    label: string;
    price: string;
    accent: string;
  }[] = [
    { cx: -0.72, cz: 0.14, kind: 'oranges', label: 'الليمون', price: '5 درهم', accent: '#c95b12' },
    { cx: 0, cz: 0.14, kind: 'apples_red', label: 'التفاح', price: '12 درهم', accent: '#a82624' },
    { cx: 0.72, cz: 0.14, kind: 'bananas', label: 'البنان', price: '10 درهم', accent: '#9e7810' },
    { cx: -0.72, cz: -0.24, kind: 'watermelon', label: 'الدلاح', price: '4 درهم', accent: '#1d6b38' },
    { cx: 0, cz: -0.24, kind: 'pomegranate', label: 'الرمان', price: '9 درهم', accent: '#8c2238' },
    { cx: 0.72, cz: -0.24, kind: 'pears', label: 'البوعويد', price: '14 درهم', accent: '#5a7820' },
  ];

  const crateMat = new THREE.MeshStandardMaterial({ color: '#9c7143', roughness: 0.85 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: '#ed7d1f', roughness: 0.52 });
  const appleMat = new THREE.MeshStandardMaterial({ color: '#c42b29', roughness: 0.34 });
  const appleGreenMat = new THREE.MeshStandardMaterial({ color: '#78b032', roughness: 0.36 });
  const bananaMat = new THREE.MeshStandardMaterial({ color: '#f0ca3a', roughness: 0.48 });
  const melonMat = new THREE.MeshStandardMaterial({ color: '#215c34', roughness: 0.45 });
  const melonFleshMat = new THREE.MeshStandardMaterial({ color: '#d93d4c', roughness: 0.58 });
  const pomMat = new THREE.MeshStandardMaterial({ color: '#9c243b', roughness: 0.46 });
  const pearMat = new THREE.MeshStandardMaterial({ color: '#9fb840', roughness: 0.42 });

  for (const cd of crateDefs) {
    const cg = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.18, 0.36), crateMat);
    cg.add(box);

    if (cd.kind === 'oranges' || cd.kind === 'apples_red' || cd.kind === 'pomegranate') {
      const baseColorHex =
        cd.kind === 'oranges'
          ? orangeMat.color.getHex()
          : cd.kind === 'pomegranate'
            ? pomMat.color.getHex()
            : appleMat.color.getHex();
      const geo = new THREE.SphereGeometry(0.068, 6, 5);
      const instMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42 });
      const inst = new THREE.InstancedMesh(geo, instMat, 12);
      const dummy = new THREE.Object3D();
      const tmpColor = new THREE.Color();
      for (let i = 0; i < 12; i++) {
        const col = i % 4;
        const row = Math.floor(i / 4);
        const layer = row === 2 ? 1 : 0;
        dummy.position.set(
          -0.2 + col * 0.132,
          0.11 + layer * 0.055,
          -0.08 + (row % 2) * 0.13,
        );
        dummy.rotation.set(i * 0.3, i * 0.7, 0);
        dummy.scale.setScalar(0.92 + ((i * 37) % 17) * 0.01);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmpColor.setHex(
          cd.kind === 'apples_red' && i % 4 === 3 ? appleGreenMat.color.getHex() : baseColorHex,
        );
        tmpColor.offsetHSL(0, 0, ((i % 5) - 2) * 0.018);
        inst.setColorAt(i, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      cg.add(inst);
    } else if (cd.kind === 'pears') {
      const geo = new THREE.ConeGeometry(0.06, 0.14, 6);
      const inst = new THREE.InstancedMesh(geo, pearMat, 10);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 10; i++) {
        dummy.position.set(-0.22 + (i % 5) * 0.11, 0.13 + (i >= 5 ? 0.04 : 0), i >= 5 ? -0.06 : 0.07);
        dummy.rotation.set(0, i * 0.4, (i % 2 === 0 ? 1 : -1) * 0.28);
        dummy.scale.setScalar(0.92 + (i % 3) * 0.07);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      cg.add(inst);
    } else if (cd.kind === 'bananas') {
      const solidBanGeo = createSolidBananaGeometry();
      const inst = new THREE.InstancedMesh(solidBanGeo, bananaMat, 6);
      const dummy = new THREE.Object3D();
      for (let b = 0; b < 6; b++) {
        dummy.position.set(-0.2 + b * 0.08, 0.145 + (b % 2) * 0.02, (b % 2) * 0.06 - 0.03);
        dummy.rotation.set(0.22, (b % 2 === 0 ? 1 : -1) * 0.18, (b - 2.5) * 0.08);
        dummy.scale.setScalar(1.18);
        dummy.updateMatrix();
        inst.setMatrixAt(b, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      cg.add(inst);
    } else if (cd.kind === 'watermelon') {
      const m1 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), melonMat);
      m1.scale.set(1.22, 0.9, 0.92);
      m1.position.set(-0.14, 0.16, 0);
      cg.add(m1);
      // Cut watermelon half showing juicy red inside!
      const halfShell = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2),
        melonMat,
      );
      halfShell.rotation.x = Math.PI;
      halfShell.position.set(0.16, 0.19, 0.02);
      cg.add(halfShell);
      const flesh = new THREE.Mesh(new THREE.CircleGeometry(0.135, 8), melonFleshMat);
      flesh.rotation.x = -Math.PI / 2;
      flesh.position.set(0.16, 0.195, 0.02);
      cg.add(flesh);
    }

    // Tilt front crates gently toward the shop so fruit pops visually from the counter
    cg.position.set(cd.cx, deckY + (cd.cz < 0 ? 0.2 : 0.14), cd.cz);
    cg.rotation.x = cd.cz > 0 ? 0.24 : 0.14;
    cart.add(cg);

    // Small cardboard price signs along front edge of cart
    if (cd.cz > 0) {
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(0.38, 0.24),
        new THREE.MeshBasicMaterial({
          map: createCartPriceSignTexture(cd.label, cd.price, cd.accent),
          side: THREE.DoubleSide,
        }),
      );
      sign.position.set(cd.cx, deckY + 0.08, 0.56);
      sign.rotation.x = -0.22;
      cart.add(sign);
    }
  }

  // Four slim poles + green/cream striped canopy umbrella shading the fruit cart
  const canopyY = groundY + 2.48;
  for (const [px, pz] of [
    [-1.08, -0.44],
    [1.08, -0.44],
    [-1.08, 0.44],
    [1.08, 0.44],
  ] as [number, number][]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, canopyY - deckY, 8), metalMat);
    pole.position.set(px, deckY + (canopyY - deckY) / 2, pz);
    cart.add(pole);
  }

  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.06, 1.48),
    new THREE.MeshStandardMaterial({ map: createFruitCartCanopyTexture(), roughness: 0.78 }),
  );
  canopy.position.set(0, canopyY, 0.08);
  canopy.rotation.x = 0.14;
  canopy.castShadow = true;
  cart.add(canopy);

  // Scalloped front valance banner under canopy edge
  const valance = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.22, 0.03),
    new THREE.MeshStandardMaterial({ color: '#1d6e4c', roughness: 0.8 }),
  );
  valance.position.set(0, canopyY - 0.19, 0.8);
  cart.add(valance);

  // Hanging Moroccan balance scale (الميزان) on front-right pole
  const scaleHook = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 6), brassMat);
  scaleHook.position.set(0.95, canopyY - 0.32, 0.45);
  cart.add(scaleHook);
  const scaleBeam = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.025), brassMat);
  scaleBeam.position.set(0.95, canopyY - 0.48, 0.45);
  cart.add(scaleBeam);
  for (const sx of [-0.14, 0.14]) {
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.03, 12), brassMat);
    pan.position.set(0.95 + sx, canopyY - 0.68, 0.45);
    cart.add(pan);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 5), metalMat);
    chain.position.set(0.95 + sx, canopyY - 0.58, 0.45);
    cart.add(chain);
  }

  // Hanging plastic produce bag roll on side handle
  const bagRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.07, 0.34, 10),
    new THREE.MeshStandardMaterial({ color: '#eaf1f5', roughness: 0.45, transparent: true, opacity: 0.86 }),
  );
  bagRoll.position.set(-1.14, deckY - 0.12, 0.46);
  cart.add(bagRoll);

  cart.position.set(x, 0, z);
  cart.rotation.y = -0.06;
  scene.add(cart);

  // Fruit Vendor (مول الديسير) standing behind the cart facing the shop
  const vendorArch: CustomerArch = {
    id: 'moul_disir',
    name: 'مول الديسير',
    arabic: 'مول الديسير',
    role: 'بائع الفواكه',
    personalityType: 'adult_man',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.0,
    buildScale: 1.05,
    skinTone: '#bd8f64',
    outfitStyle: 'casual',
    primaryColor: '#1d6e4c',
    secondaryColor: '#2c3d55',
    accentColor: '#e8d8b0',
    shoeColor: '#3b2416',
    headwear: 'taqiyah',
    hasBeard: true,
    patience: 60,
    payPref: [20],
    prefs: [],
    enterLines: [],
    greetings: [],
    waitingLines: [],
    impatientLines: [],
    receivePartialLines: [],
    payingLines: [],
    waitingChangeLines: [],
    happyLines: [],
    angryLines: [],
  };
  const vendor = createCustomerRig(vendorArch);
  vendor.root.position.set(x + 0.08, groundY, z - 0.82);
  vendor.root.rotation.y = 0.08; // faces +Z toward street & shoppers
  scene.add(vendor.root);

  // Rotating pool of diverse Moroccan neighborhood shoppers visiting the fruit cart
  const extraNeighbors: CustomerArch[] = [
    {
      id: 'khadija_nb',
      name: 'خديجة',
      arabic: 'خديجة',
      role: 'جارة',
      personalityType: 'adult_woman',
      gender: 'female',
      ageGroup: 'adult',
      heightScale: 0.94,
      buildScale: 1.0,
      skinTone: '#c89b72',
      outfitStyle: 'djellaba',
      primaryColor: '#7a2f4a',
      secondaryColor: '#562036',
      accentColor: '#f1d9a6',
      shoeColor: '#3a2217',
      headwear: 'hijab_modern',
      hasBag: true,
      hasGlasses: false,
      hasBeard: false,
      patience: 60,
      payPref: [20],
      prefs: [],
      enterLines: [],
      greetings: [],
      waitingLines: [],
      impatientLines: [],
      receivePartialLines: [],
      payingLines: [],
      waitingChangeLines: [],
      happyLines: [],
      angryLines: [],
    },
    {
      id: 'rachid_nb',
      name: 'مصطفى',
      arabic: 'مصطفى',
      role: 'جار',
      personalityType: 'adult_man',
      gender: 'male',
      ageGroup: 'adult',
      heightScale: 1.02,
      buildScale: 1.02,
      skinTone: '#bc8d62',
      outfitStyle: 'casual',
      primaryColor: '#3d5e7a',
      secondaryColor: '#2d333b',
      accentColor: '#e2e6ea',
      shoeColor: '#2a221c',
      headwear: 'hair_short',
      hairColor: '#1a1410',
      hasGlasses: false,
      hasBeard: true,
      patience: 60,
      payPref: [50],
      prefs: [],
      enterLines: [],
      greetings: [],
      waitingLines: [],
      impatientLines: [],
      receivePartialLines: [],
      payingLines: [],
      waitingChangeLines: [],
      happyLines: [],
      angryLines: [],
    },
    {
      id: 'naima_nb',
      name: 'نعيمة',
      arabic: 'نعيمة',
      role: 'جارة',
      personalityType: 'elder_female',
      gender: 'female',
      ageGroup: 'elder',
      heightScale: 0.93,
      buildScale: 1.06,
      skinTone: '#c4966c',
      outfitStyle: 'djellaba',
      primaryColor: '#256b64',
      secondaryColor: '#1b4f4a',
      accentColor: '#f4e3be',
      shoeColor: '#4a2e1b',
      headwear: 'hijab_modern',
      hasBag: true,
      hasGlasses: true,
      hasBeard: false,
      patience: 60,
      payPref: [20],
      prefs: [],
      enterLines: [],
      greetings: [],
      waitingLines: [],
      impatientLines: [],
      receivePartialLines: [],
      payingLines: [],
      waitingChangeLines: [],
      happyLines: [],
      angryLines: [],
    },
  ];
  const shopperArchetypes: CustomerArch[] = [...CUSTOMER_ARCHETYPES, ...extraNeighbors];
  const pool: CartShopperPoolEntry[] = shopperArchetypes.map((arch) => {
    const rig = createCustomerRig(arch);
    rig.root.visible = false;
    scene.add(rig.root);
    return { rig };
  });

  // Two active spots right in front of the fruit cart on road edge (feet flush on asphalt)
  const shopperRoadY = -0.09;
  const slots: CartShopperSlot[] = [
    {
      poolIndex: 0, // الحاجة فاطمة
      lastPoolIndex: 0,
      state: 'browsing',
      timer: 4.2,
      spotX: x - 0.58,
      spotZ: -10.92,
      walkZ: -10.18,
      groundY: shopperRoadY,
      baseYaw: Math.PI - 0.28,
      moveDir: 1,
      speed: 1.12,
      phaseOffset: 0.4,
    },
    {
      poolIndex: 6, // خديجة
      lastPoolIndex: 6,
      state: 'browsing',
      timer: 7.4,
      spotX: x + 0.68,
      spotZ: -10.96,
      walkZ: -9.95,
      groundY: shopperRoadY,
      baseYaw: Math.PI + 0.32,
      moveDir: -1,
      speed: 1.26,
      phaseOffset: 2.1,
    },
  ];

  // Place initial two shoppers visibly at the fruit cart
  for (const sl of slots) {
    const rig = pool[sl.poolIndex].rig;
    rig.root.visible = true;
    rig.root.position.set(sl.spotX, sl.groundY, sl.spotZ);
    rig.root.rotation.y = sl.baseYaw;
  }

  return { vendor, shopperSystem: { pool, slots } };
}

export function buildNeighborhood(scene: THREE.Scene): NeighborhoodController {
  const nbGroup = new THREE.Group();
  scene.add(nbGroup);
  const sidewalkTopY = -0.01;
  const sidewalkH = 0.08;
  const roadY = sidewalkTopY - sidewalkH; // -0.09
  const litWinMat = new THREE.MeshPhysicalMaterial({
    map: createCityWindowTexture(),
    roughness: 0.16,
    metalness: 0.25,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.35,
    emissive: '#ffb95e',
    emissiveIntensity: 0,
  });
  const unlitWinMat = new THREE.MeshPhysicalMaterial({
    map: litWinMat.map,
    roughness: 0.18,
    metalness: 0.25,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.35,
  });
  const recessMat = new THREE.MeshStandardMaterial({
    color: '#1b1d1c',
    emissive: '#ffb85a',
    emissiveIntensity: 0.14,
    roughness: 0.35,
  });
  const laundryMats = ['#f4efe6', '#d85a4a', '#2e7bb5', '#f2cf68'].map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        side: THREE.DoubleSide,
        roughness: 0.9,
      }),
  );
  const nightWindowMats: THREE.MeshStandardMaterial[] = [litWinMat, recessMat];
  const lampGlassMat = new THREE.MeshStandardMaterial({
    color: '#fff4d4',
    emissive: '#ffb84d',
    emissiveIntensity: 0.24,
    roughness: 0.18,
  });
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: '#1f2523',
    metalness: 0.68,
    roughness: 0.34,
    envMapIntensity: 1.2,
  });
  const nightLampMats: THREE.MeshStandardMaterial[] = [lampGlassMat];
  const streetLights: THREE.PointLight[] = [];
  const laundryItems: THREE.Mesh[] = [];
  const swayList: THREE.Object3D[] = [];

  const sidewalkPbr = getPbrMaps('sidewalk', 16, 1);
  const asphaltPbr = getPbrMaps('asphalt', 12, 2);
  const stonePbr = getPbrMaps('stone', 2, 1);
  const plasterPbr = getPbrMaps('plaster', 2, 2);
  const woodPbr = getPbrMaps('wood', 1, 2);
  const shutterPbr = getPbrMaps('shutter', 1, 1);
  const groundStonePbr = getPbrMaps('stone', 14, 10);

  const collector: OutdoorInstanceCollector = {
    pickets: [],
    balconyFlowers: [],
    winSills: [],
    winLintels: [],
    winShutters: [],
    lampPlinths: [],
    lampShafts: [],
    lampCaps: [],
    lampLanterns: [],
  };

  const sidewalkTex = createSidewalkTileTexture();
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    normalMap: sidewalkPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: sidewalkPbr.roughnessMap,
    displacementMap: sidewalkPbr.displacementMap,
    displacementScale: 0.02,
    displacementBias: -0.01,
    roughness: 0.9,
  });
  const roadTex = createCityRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: asphaltPbr.roughnessMap,
    displacementMap: asphaltPbr.displacementMap,
    displacementScale: 0.032,
    displacementBias: -0.016,
    roughness: 0.94,
  });
  const curbRedMat = new THREE.MeshStandardMaterial({ color: '#b83c2a', roughness: 0.82 });
  const curbWhiteMat = new THREE.MeshStandardMaterial({ color: '#ede7da', roughness: 0.82 });

  // Extend ground plane underneath everything so zero void is ever visible
  const groundFill = new THREE.Mesh(
    new THREE.PlaneGeometry(96, 62),
    new THREE.MeshStandardMaterial({
      color: '#bfb29d',
      roughnessMap: groundStonePbr.roughnessMap,
      roughness: 0.96,
    }),
  );
  groundFill.rotation.x = -Math.PI / 2;
  groundFill.position.set(0, roadY - 0.028, -16);
  nbGroup.add(groundFill);

  // Extended sidewalks flanking our shop (skipping center x in [-7, 7] where models.ts already built the shop sidewalk)
  for (const [sx, sw] of [
    [-22.5, 31],
    [22.5, 31],
  ] as [number, number][]) {
    const ext = new THREE.Mesh(new THREE.BoxGeometry(sw, sidewalkH, 1.5, 24, 1, 4), sidewalkMat);
    ext.position.set(sx, sidewalkTopY - sidewalkH / 2, -4.69);
    ext.receiveShadow = true;
    nbGroup.add(ext);
  }

  // Painted Moroccan red-and-white curb blocks along both sidewalks (1 single GPU InstancedMesh draw call!)
  const curbGeo = new THREE.BoxGeometry(1.18, 0.09, 0.14);
  const curbInstMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    normalMap: stonePbr.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: stonePbr.roughnessMap,
    roughness: 0.86,
  });
  const curbXs: number[] = [];
  for (let cx = -24; cx <= 24; cx += 1.2) curbXs.push(cx);
  const curbInst = new THREE.InstancedMesh(curbGeo, curbInstMat, curbXs.length * 2);
  const curbDummy = new THREE.Object3D();
  const curbColor = new THREE.Color();
  let curbIdx = 0;
  for (const cz of [-5.44, -11.4]) {
    for (const cx of curbXs) {
      const isRed = Math.round(cx / 1.2) % 2 === 0;
      curbDummy.position.set(cx, roadY + 0.045, cz);
      curbDummy.rotation.set(0, 0, 0);
      curbDummy.scale.set(1, 1, 1);
      curbDummy.updateMatrix();
      curbInst.setMatrixAt(curbIdx, curbDummy.matrix);
      curbColor.set(isRed ? curbRedMat.color : curbWhiteMat.color);
      curbInst.setColorAt(curbIdx, curbColor);
      curbIdx++;
    }
  }
  curbInst.instanceMatrix.needsUpdate = true;
  if (curbInst.instanceColor) curbInst.instanceColor.needsUpdate = true;
  curbInst.computeBoundingSphere();
  curbInst.receiveShadow = true;
  nbGroup.add(curbInst);

  // Main city asphalt/cobble road (z in [-11.4, -5.44]) subdivided for PBR displacement
  const road = new THREE.Mesh(new THREE.PlaneGeometry(76, 6.0, 56, 12), roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, roadY + 0.004, -8.42);
  road.receiveShadow = true;
  nbGroup.add(road);

  // Crosswalk stripes merged into a single GPU InstancedMesh (lifted above displaced asphalt max +0.016)
  const stripeMat = new THREE.MeshStandardMaterial({
    color: '#ece5d4',
    roughnessMap: stonePbr.roughnessMap,
    roughness: 0.9,
  });
  const stripeZs: number[] = [];
  for (let sz = -6.0; sz >= -10.8; sz -= 0.82) stripeZs.push(sz);
  const stripeInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(2.1, 0.42),
    stripeMat,
    stripeZs.length,
  );
  const stripeDummy = new THREE.Object3D();
  for (let i = 0; i < stripeZs.length; i++) {
    stripeDummy.position.set(6.4, roadY + 0.022, stripeZs[i]);
    stripeDummy.rotation.set(-Math.PI / 2, 0, 0);
    stripeDummy.scale.set(1, 1, 1);
    stripeDummy.updateMatrix();
    stripeInst.setMatrixAt(i, stripeDummy.matrix);
  }
  stripeInst.instanceMatrix.needsUpdate = true;
  stripeInst.computeBoundingSphere();
  stripeInst.receiveShadow = true;
  nbGroup.add(stripeInst);

  // Opposite sidewalk across the street (z in [-13.4, -11.4]) subdivided for sidewalk slab displacement
  const oppSidewalk = new THREE.Mesh(new THREE.BoxGeometry(76, sidewalkH, 2.0, 48, 1, 6), sidewalkMat);
  oppSidewalk.position.set(0, sidewalkTopY - sidewalkH / 2, -12.4);
  oppSidewalk.receiveShadow = true;
  nbGroup.add(oppSidewalk);

  const shared = {
    winTex: litWinMat.map as THREE.CanvasTexture,
    litWinMat,
    unlitWinMat,
    recessMat,
    laundryMats,
    ironMat: new THREE.MeshStandardMaterial({
      color: '#222629',
      metalness: 0.72,
      roughness: 0.36,
      envMapIntensity: 1.2,
    }),
    slabMat: new THREE.MeshStandardMaterial({
      color: '#dfd2be',
      normalMap: stonePbr.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: stonePbr.roughnessMap,
      roughness: 0.86,
    }),
    potMat: new THREE.MeshStandardMaterial({
      color: '#b55c38',
      normalMap: stonePbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: stonePbr.roughnessMap,
      roughness: 0.84,
    }),
    plantMat: new THREE.MeshStandardMaterial({ color: '#2e6f3e', roughness: 0.82 }),
    flowerMat: new THREE.MeshStandardMaterial({ color: '#c43e6d', roughness: 0.72 }),
    plasterPbr,
    woodPbr,
    shutterPbr,
    redAwningTex: createAwningTexture(),
    greenAwningTex: createFruitCartCanopyTexture(),
    nightWindowMats,
    laundryItems,
    collector,
  };

  // Row of realistic Moroccan city apartment buildings & houses directly across from the shop (zFront = -13.4, facing +Z)
  const oppositeBuildings: BuildingSpec[] = [
    {
      x: -21.5,
      zFront: -13.4,
      width: 9.0,
      depth: 7.0,
      height: 11.2,
      floors: 3,
      baseColor: '#d98d62',
      plinthColor: '#a65d3a',
      trimColor: '#f2e4ce',
      doorColor: '#1d5b44',
      shutterColor: '#1e5b46',
      facing: 1,
    },
    {
      x: -12.6,
      zFront: -13.4,
      width: 8.8,
      depth: 7.0,
      height: 9.8,
      floors: 3,
      baseColor: '#efe2cb',
      plinthColor: '#c9b594',
      trimColor: '#d7c3a3',
      doorColor: '#1c4f7a',
      shutterColor: '#1f5a87',
      facing: 1,
      shopSign: {
        title: 'مخبزة النور',
        subtitle: 'خبز سخون • حلويات',
        bg: '#8a3a22',
        accent: '#f0d895',
        awningColor: 'red',
      },
      hasLaundry: true,
    },
    {
      x: -4.2,
      zFront: -13.4,
      width: 8.0,
      depth: 7.0,
      height: 12.0,
      floors: 4,
      baseColor: '#e2b67d',
      plinthColor: '#b58650',
      trimColor: '#f5ead6',
      doorColor: '#6d3c23',
      shutterColor: '#25614a',
      facing: 1,
      hasLaundry: true,
    },
    {
      x: 3.9,
      zFront: -13.4,
      width: 8.2,
      depth: 7.0,
      height: 10.4,
      floors: 3,
      baseColor: '#d89b86',
      plinthColor: '#a86956',
      trimColor: '#f5ead8',
      doorColor: '#1d6150',
      shutterColor: '#1b506e',
      facing: 1,
      shopSign: {
        title: 'مقهى الأطلس',
        subtitle: 'أتاي بالنعناع • قهوة',
        bg: '#144d38',
        accent: '#f0d895',
        awningColor: 'green',
      },
    },
    {
      x: 12.3,
      zFront: -13.4,
      width: 8.6,
      depth: 7.0,
      height: 12.6,
      floors: 4,
      baseColor: '#cbd2bf',
      plinthColor: '#8d9981',
      trimColor: '#f2ecdf',
      doorColor: '#2a4f78',
      shutterColor: '#4c3828',
      facing: 1,
      shopSign: {
        title: 'حلاق العصرية',
        subtitle: 'حلاقة الرجال والأطفال',
        bg: '#1f3e5c',
        accent: '#e8d094',
        awningColor: 'red',
      },
      hasLaundry: true,
    },
    {
      x: 21.3,
      zFront: -13.4,
      width: 9.4,
      depth: 7.0,
      height: 10.2,
      floors: 3,
      baseColor: '#e0b08a',
      plinthColor: '#b07b55',
      trimColor: '#f4e7d2',
      doorColor: '#783a24',
      shutterColor: '#215743',
      facing: 1,
    },
  ];
  for (const b of oppositeBuildings) {
    buildMoroccanBuilding(nbGroup, b, shared);
  }

  // Flanking city buildings positioned cleanly outside expanded shop walls (x = ±6.8) with clearance so zero z-fighting or wall clipping occurs,
  // and well clear of HomeRoom (x in [25.4, 30.6]).
  const flankingBuildings: BuildingSpec[] = [
    {
      x: -11.98,
      zFront: -3.94,
      width: 9.6,
      depth: 4.0,
      height: 9.6,
      floors: 3,
      baseColor: '#e3c398',
      plinthColor: '#b59268',
      trimColor: '#f5ead6',
      doorColor: '#1f5a75',
      shutterColor: '#1e5b46',
      facing: -1,
    },
    {
      x: -22.06,
      zFront: -3.94,
      width: 10.0,
      depth: 4.0,
      height: 11.4,
      floors: 3,
      baseColor: '#d99573',
      plinthColor: '#a46144',
      trimColor: '#f4e6d0',
      doorColor: '#5c331d',
      shutterColor: '#244b6d',
      facing: -1,
    },
    {
      x: 11.98,
      zFront: -3.94,
      width: 9.6,
      depth: 4.0,
      height: 10.8,
      floors: 3,
      baseColor: '#d9ccb2',
      plinthColor: '#ab9c80',
      trimColor: '#f5eee0',
      doorColor: '#1b5a44',
      shutterColor: '#264d73',
      facing: -1,
    },
    {
      x: 20.76,
      zFront: -3.94,
      width: 7.4,
      depth: 4.0,
      height: 9.2,
      floors: 3,
      baseColor: '#dfad86',
      plinthColor: '#ad7a56',
      trimColor: '#f5e8d2',
      doorColor: '#693420',
      shutterColor: '#1c5a46',
      facing: -1,
    },
  ];
  for (const b of flankingBuildings) {
    buildMoroccanBuilding(nbGroup, b, shared);
  }

  // Exterior-only plaster seam pilasters joining the expanded shop front corners (±6.8) to the flanking buildings (±7.18)
  // Placed strictly in front of z = -3.94 so they never touch the shop interior walls or front wall face.
  const pilasterMat = new THREE.MeshStandardMaterial({
    color: '#e6d7be',
    normalMap: plasterPbr.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: plasterPbr.roughnessMap,
    displacementMap: plasterPbr.displacementMap,
    displacementScale: 0.018,
    displacementBias: -0.009,
    roughness: 0.9,
  });
  for (const side of [-1, 1] as const) {
    const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.38, 3.55, 0.09, 2, 8, 1), pilasterMat);
    pilaster.position.set(side * 6.99, 1.765, -3.995);
    pilaster.receiveShadow = true;
    nbGroup.add(pilaster);
  }

  // Distant Moroccan city skyline & mosque minaret
  buildDistantMinaretAndSkyline(nbGroup, nightLampMats);

  // Ornate street lamps along both sidewalks (collected into 4 single GPU InstancedMesh draw calls!)
  for (const [lx, lz] of [
    [-7.8, -5.05],
    [7.8, -5.05],
    [-4.8, -11.75],
    [4.8, -11.75],
    [-14.5, -11.75],
    [14.5, -11.75],
  ] as [number, number][]) {
    const pt = buildStreetLamp(nbGroup, lx, lz, collector);
    if (pt) streetLights.push(pt);
  }

  // Flush collected outdoor architectural & street-lamp geometry into GPU InstancedMeshes
  const flushMatrices = (
    matrices: THREE.Matrix4[],
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = false,
    receiveShadow = false,
  ) => {
    if (matrices.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    nbGroup.add(inst);
  };

  flushMatrices(collector.pickets, new THREE.BoxGeometry(0.025, 0.92, 0.025), shared.ironMat, false, false);
  flushMatrices(collector.balconyFlowers, new THREE.SphereGeometry(0.045, 7, 7), shared.flowerMat, false, false);
  flushMatrices(collector.winSills, new THREE.BoxGeometry(1.34, 0.09, 0.22), shared.slabMat, false, true);
  flushMatrices(collector.winLintels, new THREE.BoxGeometry(1.28, 0.1, 0.14), shared.slabMat, false, true);

  if (collector.winShutters.length > 0) {
    const shutterInstMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      normalMap: shutterPbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: shutterPbr.roughnessMap,
      roughness: 0.65,
    });
    const shutterInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.32, 1.28, 0.045),
      shutterInstMat,
      collector.winShutters.length,
    );
    for (let i = 0; i < collector.winShutters.length; i++) {
      const entry = collector.winShutters[i];
      shutterInst.setMatrixAt(i, entry.matrix);
      if (entry.color) shutterInst.setColorAt(i, entry.color);
    }
    shutterInst.instanceMatrix.needsUpdate = true;
    if (shutterInst.instanceColor) shutterInst.instanceColor.needsUpdate = true;
    shutterInst.computeBoundingSphere();
    shutterInst.receiveShadow = true;
    nbGroup.add(shutterInst);
  }

  flushMatrices(collector.lampPlinths, new THREE.CylinderGeometry(0.14, 0.2, 0.55, 8), lampPoleMat, true, true);
  flushMatrices(collector.lampShafts, new THREE.CylinderGeometry(0.055, 0.09, 3.85, 8), lampPoleMat, true, false);
  flushMatrices(collector.lampCaps, new THREE.ConeGeometry(0.24, 0.18, 6), lampPoleMat, true, false);
  flushMatrices(collector.lampLanterns, new THREE.CylinderGeometry(0.18, 0.12, 0.38, 6), lampGlassMat, false, false);

  // Sidewalk bitter-orange & palm trees
  buildCityTree(nbGroup, -7.8, -12.35, 'orange', swayList);
  buildCityTree(nbGroup, 8.2, -12.35, 'palm', swayList);
  buildCityTree(nbGroup, -13.0, -4.65, 'palm', swayList);
  buildCityTree(nbGroup, 12.9, -4.65, 'orange', swayList);

  // Parked Moroccan red delivery scooter across near the bakery
  buildParkedScooter(nbGroup, -5.8, -10.95, 1.48, nightLampMats);

  // Hero Focal Prop: Fruit Cart (كروسة ديسير) with vendor & rotating neighborhood shoppers!
  const { vendor, shopperSystem } = buildFruitCartAndVendor(nbGroup, 0.25, -12.02);

  // Passing city pedestrians walking in front of the shop & along the opposite sidewalk!
  const pedDefs: {
    arch: CustomerArch;
    direction: 1 | -1;
    speed: number;
    baseZ: number;
    startX: number;
    phase: number;
  }[] = [
    // Right in front of the shop entrance (clearly visible from inside the shop!)
    { arch: CUSTOMER_ARCHETYPES[1], direction: 1, speed: 1.05, baseZ: -6.1, startX: -7.5, phase: 0.2 },
    { arch: CUSTOMER_ARCHETYPES[2], direction: -1, speed: 1.42, baseZ: -6.85, startX: 6.5, phase: 1.7 },
    { arch: CUSTOMER_ARCHETYPES[4], direction: 1, speed: 1.55, baseZ: -6.35, startX: -14.0, phase: 3.1 },
    { arch: CUSTOMER_ARCHETYPES[5], direction: -1, speed: 1.24, baseZ: -7.15, startX: 15.5, phase: 4.5 },
    // Opposite sidewalk past the houses and fruit cart (leaves lane clear for delivery van)
    { arch: CUSTOMER_ARCHETYPES[2], direction: 1, speed: 1.08, baseZ: -10.4, startX: -11.5, phase: 2.3 },
    { arch: CUSTOMER_ARCHETYPES[3], direction: -1, speed: 0.92, baseZ: -12.95, startX: 12.0, phase: 5.0 },
  ];

  const pedestrians: PedestrianAgent[] = pedDefs.map((pd) => {
    const rig = createCustomerRig(pd.arch);
    const pedY = pd.baseZ > -11.4 && pd.baseZ < -5.44 ? roadY : sidewalkTopY;
    rig.root.position.set(pd.startX, pedY, pd.baseZ);
    rig.root.rotation.y = pd.direction === 1 ? Math.PI / 2 : -Math.PI / 2;
    nbGroup.add(rig.root);
    return {
      rig,
      direction: pd.direction,
      speed: pd.speed,
      baseZ: pd.baseZ,
      minX: -20.5,
      maxX: 20.5,
      phaseOffset: pd.phase,
    };
  });

  let lastNightBlend = -1;

  const pickNextCartShopper = (slot: CartShopperSlot): number => {
    const busy = new Set(
      shopperSystem.slots
        .filter((s) => s !== slot && s.state !== 'away')
        .map((s) => s.poolIndex),
    );
    const candidates: number[] = [];
    for (let i = 0; i < shopperSystem.pool.length; i++) {
      if (i !== slot.lastPoolIndex && !busy.has(i)) {
        candidates.push(i);
      }
    }
    if (candidates.length === 0) {
      return (slot.lastPoolIndex + 1) % shopperSystem.pool.length;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  };

  const update = (dt: number, elapsed: number, dayProgress: number): void => {
    // 1. Passing city pedestrians walking smoothly both directions
    for (const p of pedestrians) {
      const pos = p.rig.root.position;
      pos.x += p.direction * p.speed * dt;
      const targetYaw = p.direction === 1 ? Math.PI / 2 : -Math.PI / 2;
      p.rig.root.rotation.y = lerpAngle(p.rig.root.rotation.y, targetYaw, dt * 8);
      p.rig.updateAnimation(dt, elapsed + p.phaseOffset, 'walking');

      if (p.direction === 1 && pos.x > p.maxX) {
        pos.x = p.minX;
      } else if (p.direction === -1 && pos.x < p.minX) {
        pos.x = p.maxX;
      }
    }

    // 2. Fruit vendor & rotating fruit-cart shoppers (people come, buy, leave, and new people arrive!)
    let vendorTargetYaw = Math.sin(elapsed * 0.55) * 0.28;
    let vendorBusy = false;

    for (const sl of shopperSystem.slots) {
      const rig = shopperSystem.pool[sl.poolIndex].rig;
      const pos = rig.root.position;

      if (sl.state === 'away') {
        sl.timer -= dt;
        if (sl.timer <= 0) {
          sl.poolIndex = pickNextCartShopper(sl);
          sl.lastPoolIndex = sl.poolIndex;
          const nextRig = shopperSystem.pool[sl.poolIndex].rig;
          sl.moveDir = Math.random() < 0.5 ? 1 : -1;
          sl.speed = 1.0 + Math.random() * 0.45;
          const spawnX = sl.moveDir === 1 ? -13.8 : 13.8;
          nextRig.root.position.set(spawnX, sl.groundY, sl.walkZ);
          nextRig.root.rotation.y = sl.moveDir === 1 ? Math.PI / 2 : -Math.PI / 2;
          nextRig.root.visible = true;
          sl.state = 'arriving';
        }
        continue;
      }

      if (sl.state === 'arriving') {
        const dx = sl.spotX - pos.x;
        const approachingSpot = Math.abs(dx) < 1.8;
        const targetZ = approachingSpot ? sl.spotZ : sl.walkZ;
        const dz = targetZ - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.1) {
          pos.set(sl.spotX, sl.groundY, sl.spotZ);
          sl.state = 'browsing';
          sl.timer = 4.6 + Math.random() * 4.2;
        } else {
          const step = Math.min(dist, sl.speed * dt);
          const vx = dx / dist;
          const vz = dz / dist;
          pos.x += vx * step;
          pos.z += vz * step;
          const walkYaw = Math.atan2(vx, vz);
          rig.root.rotation.y = lerpAngle(rig.root.rotation.y, walkYaw, dt * 7);
          rig.updateAnimation(dt, elapsed + sl.phaseOffset, 'walking');
        }
      } else if (sl.state === 'browsing') {
        sl.timer -= dt;
        const targetYaw = sl.baseYaw + Math.sin(elapsed * 0.7 + sl.phaseOffset) * 0.12;
        rig.root.rotation.y = lerpAngle(rig.root.rotation.y, targetYaw, dt * 5);
        rig.updateAnimation(dt, elapsed + sl.phaseOffset, 'waiting');
        if (!vendorBusy) {
          vendorTargetYaw = sl.spotX < 0.25 ? -0.26 : 0.34;
        }
        if (sl.timer <= 0) {
          sl.state = 'paying';
          sl.timer = 2.4 + Math.random() * 1.4;
        }
      } else if (sl.state === 'paying') {
        sl.timer -= dt;
        rig.root.rotation.y = lerpAngle(rig.root.rotation.y, sl.baseYaw, dt * 6);
        rig.updateAnimation(dt, elapsed + sl.phaseOffset, 'paying');
        vendorBusy = true;
        vendorTargetYaw = sl.spotX < 0.25 ? -0.34 : 0.38;
        if (sl.timer <= 0) {
          sl.state = 'leaving';
          sl.moveDir = Math.random() < 0.5 ? 1 : -1;
          sl.speed = 1.02 + Math.random() * 0.42;
        }
      } else if (sl.state === 'leaving') {
        const dz = sl.walkZ - pos.z;
        const vx = sl.moveDir;
        const vz = Math.abs(dz) > 0.05 ? Math.sign(dz) * 0.65 : 0;
        const norm = Math.hypot(vx, vz);
        pos.x += (vx / norm) * sl.speed * dt;
        pos.z += (vz / norm) * sl.speed * dt;
        if (Math.abs(sl.walkZ - pos.z) < 0.05) pos.z = sl.walkZ;
        const walkYaw = Math.atan2(vx / norm, vz / norm);
        rig.root.rotation.y = lerpAngle(rig.root.rotation.y, walkYaw, dt * 7);
        rig.updateAnimation(dt, elapsed + sl.phaseOffset, 'happy');
        if (Math.abs(pos.x) > 14.2) {
          rig.root.visible = false;
          sl.state = 'away';
          sl.timer = 0.8 + Math.random() * 2.2;
        }
      }
    }

    vendor.updateAnimation(
      dt,
      elapsed,
      vendorBusy ? 'paying' : Math.sin(elapsed * 0.85) > 0.35 ? 'happy' : 'waiting',
    );
    vendor.root.rotation.y = lerpAngle(vendor.root.rotation.y, vendorTargetYaw, dt * 4.5);

    // 3. Gentle city breeze on laundry & tree crowns
    for (const cloth of laundryItems) {
      cloth.rotation.x = Math.sin(elapsed * 2.2 + (cloth.userData.phase as number)) * 0.12;
    }
    swayList.forEach((crown, idx) => {
      crown.rotation.z = Math.sin(elapsed * 1.1 + idx * 1.7) * 0.035;
    });

    // 4. Automatic warm apartment window lights, storefronts, minaret & street lanterns
    const nightBlend = THREE.MathUtils.clamp((dayProgress - 0.5) / 0.24, 0, 1);
    if (Math.abs(nightBlend - lastNightBlend) > 0.006) {
      lastNightBlend = nightBlend;
      litWinMat.emissiveIntensity = nightBlend * 0.92;
      recessMat.emissiveIntensity = 0.12 + nightBlend * 0.72;
      for (let i = 2; i < nightWindowMats.length; i++) {
        nightWindowMats[i].emissiveIntensity = 0.14 + nightBlend * 0.58;
      }
      const lampGlow = 0.2 + nightBlend * 1.85;
      for (const mat of nightLampMats) {
        mat.emissiveIntensity = lampGlow;
      }
      const lightIntensity = nightBlend * 4.2;
      const lightsOn = lightIntensity > 0.02;
      for (const pt of streetLights) {
        pt.visible = lightsOn;
        pt.intensity = lightIntensity;
      }
    }
  };

  return { group: nbGroup, streetLights, update };
}
