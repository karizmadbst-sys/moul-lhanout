import * as THREE from 'three';
import { createCustomerRig, type CustomerRig } from './models';
import type { CustomerArch, DeliveryPhase } from './data';
import { getPbrMaps } from './pbr';

const DRIVER_ARCH: CustomerArch = {
  id: 'supplier_driver',
  name: 'السي مصطفى',
  arabic: 'مول السلعة',
  role: 'موزع الجملة',
  personalityType: 'adult_man',
  gender: 'male',
  ageGroup: 'adult',
  heightScale: 1.04,
  buildScale: 1.06,
  skinTone: '#c29064',
  outfitStyle: 'casual',
  primaryColor: '#1d4f8a',
  secondaryColor: '#253140',
  accentColor: '#f0b842',
  shoeColor: '#241c16',
  headwear: 'hair_short',
  hairColor: '#1b1410',
  hasBeard: true,
  patience: 99,
  payPref: [50],
  prefs: ['atay'],
  enterLines: ['السلام خويا، ها هي السلعة ديالك!'],
  greetings: ['السلام خويا، ها هي السلعة ديالك!'],
  waitingLines: [],
  impatientLines: [],
  receivePartialLines: [],
  payingLines: [],
  waitingChangeLines: [],
  happyLines: ['بالصحة والربح!'],
  angryLines: [''],
};

function makeVanSideTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Clean white commercial panel van paint
  ctx.fillStyle = '#f3f6f8';
  ctx.fillRect(0, 0, 512, 256);

  // Moroccan royal blue & amber lower stripe
  ctx.fillStyle = '#1b5a96';
  ctx.fillRect(0, 168, 512, 46);
  ctx.fillStyle = '#e2a838';
  ctx.fillRect(0, 214, 512, 16);
  ctx.fillStyle = '#163f69';
  ctx.fillRect(0, 230, 512, 26);

  // Moroccan emblem diamond accent
  ctx.fillStyle = '#1b5a96';
  ctx.beginPath();
  ctx.arc(438, 86, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e2a838';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#fffdf5';
  ctx.font = '900 28px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('📦', 438, 88);

  // Bold Arabic branding
  ctx.fillStyle = '#163f69';
  ctx.font = '900 50px Cairo, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('مول السلعة', 378, 72);

  ctx.fillStyle = '#2d7a47';
  ctx.font = '800 24px Cairo, sans-serif';
  ctx.fillText('توزيع الجملة للمحلات', 378, 122);

  ctx.fillStyle = '#fffdf5';
  ctx.font = '900 28px Cairo, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('06 61 48 92 15', 256, 192);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCrateMesh(w = 0.42, h = 0.3, d = 0.36): THREE.Group {
  const g = new THREE.Group();
  const woodPbr = getPbrMaps('wood', 1, 1);
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({
      color: '#c4975e',
      roughness: 0.88,
      normalMap: woodPbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: woodPbr.roughnessMap,
    }),
  );
  box.position.y = h / 2;
  box.castShadow = true;
  box.receiveShadow = true;
  g.add(box);

  // Tape strip on top and sides
  const tape = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.008, h * 0.25, 0.07),
    new THREE.MeshStandardMaterial({ color: '#e6d3ad', roughness: 0.55 }),
  );
  tape.position.y = h * 0.88;
  g.add(tape);

  // Red fragile stamp label
  const lbl = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.08, 0.006),
    new THREE.MeshStandardMaterial({ color: '#b83c2a', roughness: 0.65 }),
  );
  lbl.position.set(w * 0.22, h * 0.52, d / 2 + 0.003);
  g.add(lbl);

  return g;
}

export interface DeliveryVanController {
  group: THREE.Group;
  crateStack: THREE.Group;
  crateHit: THREE.Mesh;
  getExhaustWorldPos: (out: THREE.Vector3) => boolean;
  update: (
    dt: number,
    elapsed: number,
    phase: DeliveryPhase,
    onArrived?: () => void,
    onLeft?: () => void,
  ) => void;
  reset: () => void;
  dispose: () => void;
}

export function buildDeliveryVan(scene: THREE.Scene): DeliveryVanController {
  const roadY = -0.09;
  const parkX = 0.85;
  const laneZ = -8.65;
  const startX = -28;
  const exitX = 28;

  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // ---- BIG MOROCCAN COMMERCIAL DELIVERY VAN ("FOURGON") ----
  const van = new THREE.Group();
  van.position.set(startX, roadY, laneZ);
  group.add(van);

  const whiteMat = new THREE.MeshPhysicalMaterial({
    color: '#f2f5f7',
    roughness: 0.28,
    metalness: 0.14,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.2,
  });
  const blueMat = new THREE.MeshPhysicalMaterial({
    color: '#1b5a96',
    roughness: 0.3,
    metalness: 0.18,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.2,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: '#232a32',
    roughness: 0.56,
    metalness: 0.62,
    envMapIntensity: 1.0,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#2e516b',
    roughness: 0.08,
    metalness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.5,
  });
  const tirePbr = getPbrMaps('asphalt', 2, 2);
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#1c1d20',
    roughness: 0.9,
    metalness: 0.02,
    normalMap: tirePbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tirePbr.roughnessMap,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#d2dae0',
    roughness: 0.18,
    metalness: 0.92,
    envMapIntensity: 1.4,
  });
  const sideTex = makeVanSideTexture();
  const sideMat = new THREE.MeshPhysicalMaterial({
    map: sideTex,
    roughness: 0.32,
    metalness: 0.1,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.1,
  });
  const blinkMat = new THREE.MeshStandardMaterial({
    color: '#ff9d1a',
    emissive: '#ff8a00',
    emissiveIntensity: 0,
    roughness: 0.25,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fff6d8',
    emissive: '#ffe4a0',
    emissiveIntensity: 0.95,
    roughness: 0.18,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: '#b82520',
    emissive: '#ff2b1f',
    emissiveIntensity: 0.8,
    roughness: 0.24,
  });

  // Main cargo box (faces +X)
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(3.85, 2.08, 2.02), whiteMat);
  cargo.position.set(-0.62, 1.48, 0);
  cargo.castShadow = true;
  cargo.receiveShadow = true;
  van.add(cargo);

  // Branded side panels facing shop (+Z) and opposite side (-Z)
  const sidePanelGeo = new THREE.PlaneGeometry(3.72, 1.88);
  const panelFront = new THREE.Mesh(sidePanelGeo, sideMat);
  panelFront.position.set(-0.62, 1.48, 1.018);
  van.add(panelFront);

  const panelBack = new THREE.Mesh(sidePanelGeo, sideMat);
  panelBack.position.set(-0.62, 1.48, -1.018);
  panelBack.rotation.y = Math.PI;
  van.add(panelBack);

  // Blue roof trim & wind deflector above cab
  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(3.88, 0.12, 2.06), blueMat);
  roofTrim.position.set(-0.62, 2.52, 0);
  van.add(roofTrim);

  const deflector = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 1.84), whiteMat);
  deflector.position.set(1.48, 2.26, 0);
  deflector.rotation.z = -0.45;
  van.add(deflector);

  // Driver Cab
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.56, 1.96), whiteMat);
  cab.position.set(1.98, 1.22, 0);
  cab.castShadow = true;
  van.add(cab);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 1.92), whiteMat);
  hood.position.set(2.86, 0.84, 0);
  hood.rotation.z = -0.14;
  cab.updateMatrix();
  van.add(hood);

  // Lower cab blue accent & bumper
  const cabStripe = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.24, 2.0), blueMat);
  cabStripe.position.set(1.98, 0.62, 0);
  van.add(cabStripe);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 2.04), darkMetal);
  frontBumper.position.set(3.18, 0.46, 0);
  van.add(frontBumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 2.04), darkMetal);
  rearBumper.position.set(-2.6, 0.46, 0);
  van.add(rearBumper);

  // Grille & lights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 1.1), darkMetal);
  grille.position.set(3.2, 0.78, 0);
  van.add(grille);

  for (const side of [-1, 1] as const) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.34), headMat);
    head.position.set(3.19, 0.82, side * 0.72);
    van.add(head);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.22), tailMat);
    tail.position.set(-2.55, 0.94, side * 0.84);
    van.add(tail);

    const fBlink = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.16), blinkMat);
    fBlink.position.set(3.18, 0.64, side * 0.88);
    van.add(fBlink);

    const rBlink = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.18), blinkMat);
    rBlink.position.set(-2.56, 1.22, side * 0.84);
    van.add(rBlink);

    // Side cab windows
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.6, 0.05), glassMat);
    sideWin.position.set(2.02, 1.54, side * 0.975);
    van.add(sideWin);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.16), darkMetal);
    mirror.position.set(2.42, 1.44, side * 1.12);
    van.add(mirror);
  }

  // Windshield
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.66, 1.72), glassMat);
  windshield.position.set(2.74, 1.56, 0);
  windshield.rotation.z = 0.2;
  van.add(windshield);

  // Rear doors (swung slightly open when unloading)
  const rearDoorL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.88, 0.92), whiteMat);
  rearDoorL.position.set(-2.56, 1.48, -0.48);
  van.add(rearDoorL);

  const rearDoorR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.88, 0.92), whiteMat);
  rearDoorR.position.set(-2.56, 1.48, 0.48);
  van.add(rearDoorR);

  // 4 rotating wheels resting cleanly on roadY = 0 in local van space
  const wheels: THREE.Group[] = [];
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12);
  wheelGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.3, 10);
  rimGeo.rotateX(Math.PI / 2);

  for (const [wx, wz] of [
    [-1.45, 0.92],
    [-1.45, -0.92],
    [2.12, 0.92],
    [2.12, -0.92],
  ] as [number, number][]) {
    const wg = new THREE.Group();
    wg.position.set(wx, 0.42, wz);
    wg.add(new THREE.Mesh(wheelGeo, tireMat));
    wg.add(new THREE.Mesh(rimGeo, rimMat));
    van.add(wg);
    wheels.push(wg);
  }

  // ---- DELIVERY DRIVER (مول السلعة) ----
  const driver: CustomerRig = createCustomerRig(DRIVER_ARCH);
  driver.root.visible = false;
  driver.root.position.set(parkX + 0.5, roadY, laneZ + 1.55);
  group.add(driver.root);

  const heldCrate = makeCrateMesh(0.38, 0.26, 0.32);
  heldCrate.position.set(0, 0.98, 0.36);
  driver.root.add(heldCrate);

  // ---- DROPPED CRATE STACK RIGHT AT THE SHOP ENTRANCE (within easy [E] reach!) ----
  const crateStack = new THREE.Group();
  crateStack.visible = false;
  crateStack.position.set(0.65, 0, -3.28);
  const c1 = makeCrateMesh(0.44, 0.32, 0.36);
  c1.position.set(0, 0, 0);
  c1.rotation.y = 0.08;
  crateStack.add(c1);

  const c2 = makeCrateMesh(0.4, 0.28, 0.34);
  c2.position.set(0.48, 0, 0.08);
  c2.rotation.y = -0.18;
  crateStack.add(c2);

  const c3 = makeCrateMesh(0.38, 0.26, 0.32);
  c3.position.set(0.08, 0.32, 0.02);
  c3.rotation.y = -0.12;
  crateStack.add(c3);

  // Glowing pulsing ring around the delivery crate stack
  const crateRing = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.68, 28),
    new THREE.MeshBasicMaterial({
      color: '#f2c14e',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    }),
  );
  crateRing.rotation.x = -Math.PI / 2;
  crateRing.position.set(0.2, 0.02, 0.04);
  crateStack.add(crateRing);
  scene.add(crateStack);

  // Invisible wide interactable hitbox for unloading crates
  const crateHit = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 1.3, 1.25),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  crateHit.position.set(0.82, 0.62, -3.25);
  crateHit.visible = false;
  crateHit.userData = {
    interactType: 'delivery',
    label: 'فرغ السلعة فالرفوف',
  };
  scene.add(crateHit);

  // Runtime state
  let currentPhase: DeliveryPhase = 'idle';
  let driverStage: 'to_door' | 'waiting' | 'to_van' = 'to_door';
  let arrivedFired = false;
  let leftFired = false;
  let vanSpeed = 0;

  const reset = (): void => {
    currentPhase = 'idle';
    driverStage = 'to_door';
    arrivedFired = false;
    leftFired = false;
    vanSpeed = 0;
    van.position.set(startX, roadY, laneZ);
    driver.root.visible = false;
    heldCrate.visible = true;
    crateStack.visible = false;
    crateHit.visible = false;
    group.visible = false;
    blinkMat.emissiveIntensity = 0;
    rearDoorL.rotation.y = 0;
    rearDoorR.rotation.y = 0;
  };

  const update = (
    dt: number,
    elapsed: number,
    phase: DeliveryPhase,
    onArrived?: () => void,
    onLeft?: () => void,
  ): void => {
    if (phase !== currentPhase) {
      currentPhase = phase;
      if (phase === 'idle') {
        reset();
        return;
      }
      if (phase === 'arriving') {
        group.visible = true;
        van.position.set(startX, roadY, laneZ);
        driver.root.visible = false;
        heldCrate.visible = true;
        crateStack.visible = false;
        crateHit.visible = false;
        driverStage = 'to_door';
        arrivedFired = false;
        leftFired = false;
        vanSpeed = 10.5;
      } else if (phase === 'unloading') {
        group.visible = true;
        van.position.set(parkX, roadY, laneZ);
        vanSpeed = 0;
        if (!crateStack.visible && driverStage !== 'to_van') {
          driver.root.visible = true;
          driver.root.position.set(parkX + 0.35, roadY, laneZ + 1.45);
          heldCrate.visible = true;
          driverStage = 'to_door';
        }
      } else if (phase === 'leaving') {
        crateStack.visible = false;
        crateHit.visible = false;
        heldCrate.visible = false;
        driverStage = 'to_van';
      }
    }

    if (phase === 'idle') return;

    // Gentle hazard blinker when stopped / slowing
    const hazardOn = phase === 'unloading' || (phase === 'arriving' && van.position.x > -7);
    blinkMat.emissiveIntensity = hazardOn && Math.floor(elapsed * 3.5) % 2 === 0 ? 2.1 : 0;

    if (phase === 'arriving') {
      const dist = parkX - van.position.x;
      if (dist > 0.08) {
        vanSpeed = THREE.MathUtils.clamp(dist * 1.45, 1.35, 10.5);
        van.position.x += Math.min(dist, vanSpeed * dt);
        for (const w of wheels) w.rotation.z -= (vanSpeed / 0.42) * dt;
      } else {
        van.position.x = parkX;
        vanSpeed = 0;
        if (!arrivedFired) {
          arrivedFired = true;
          onArrived?.();
        }
      }
    } else if (phase === 'unloading') {
      // Gently swing cargo doors open & bounce ring
      rearDoorL.rotation.y = THREE.MathUtils.lerp(rearDoorL.rotation.y, 1.65, dt * 4);
      rearDoorR.rotation.y = THREE.MathUtils.lerp(rearDoorR.rotation.y, -1.65, dt * 4);

      if (driverStage === 'to_door') {
        const targetZ = -4.1;
        const targetX = 0.65;
        const dz = targetZ - driver.root.position.z;
        const dx = targetX - driver.root.position.x;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.14) {
          driver.root.position.set(targetX, 0, targetZ);
          driver.root.rotation.y = 0;
          heldCrate.visible = false;
          crateStack.visible = true;
          crateHit.visible = true;
          driverStage = 'waiting';
        } else {
          const step = Math.min(dist, 1.85 * dt);
          driver.root.position.x += (dx / dist) * step;
          driver.root.position.z += (dz / dist) * step;
          driver.root.position.y = driver.root.position.z > -5.44 ? 0 : roadY;
          driver.root.rotation.y = Math.atan2(dx, dz);
          driver.updateAnimation(dt, elapsed, 'walking');
        }
      } else {
        driver.root.rotation.y = Math.sin(elapsed * 0.8) * 0.18;
        driver.updateAnimation(dt, elapsed, 'waiting');
        const pulse = 0.94 + Math.sin(elapsed * 5.2) * 0.08;
        crateRing.scale.set(pulse, pulse, 1);
      }
    } else if (phase === 'leaving') {
      rearDoorL.rotation.y = THREE.MathUtils.lerp(rearDoorL.rotation.y, 0, dt * 5);
      rearDoorR.rotation.y = THREE.MathUtils.lerp(rearDoorR.rotation.y, 0, dt * 5);

      if (driver.root.visible) {
        const targetZ = laneZ + 1.45;
        const targetX = parkX + 0.35;
        const dz = targetZ - driver.root.position.z;
        const dx = targetX - driver.root.position.x;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.18) {
          driver.root.visible = false;
        } else {
          const step = Math.min(dist, 2.35 * dt);
          driver.root.position.x += (dx / dist) * step;
          driver.root.position.z += (dz / dist) * step;
          driver.root.position.y = driver.root.position.z > -5.44 ? 0 : roadY;
          driver.root.rotation.y = Math.atan2(dx, dz);
          driver.updateAnimation(dt, elapsed, 'walking');
        }
      } else {
        vanSpeed = Math.min(11.5, vanSpeed + 5.8 * dt);
        van.position.x += vanSpeed * dt;
        for (const w of wheels) w.rotation.z -= (vanSpeed / 0.42) * dt;
        if (van.position.x > exitX) {
          if (!leftFired) {
            leftFired = true;
            onLeft?.();
          }
          reset();
        }
      }
    }
  };

  const getExhaustWorldPos = (out: THREE.Vector3): boolean => {
    if (!group.visible || (currentPhase !== 'arriving' && currentPhase !== 'leaving')) return false;
    out.set(van.position.x - 2.65, roadY + 0.36, van.position.z + 0.65);
    return true;
  };

  const dispose = (): void => {
    sideTex.dispose();
    scene.remove(group);
    scene.remove(crateStack);
    scene.remove(crateHit);
  };

  return { group, crateStack, crateHit, getExhaustWorldPos, update, reset, dispose };
}
