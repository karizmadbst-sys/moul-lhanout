import * as THREE from 'three';

interface BurstSlot {
  active: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  startSize: number;
  endSize: number;
  r: number;
  g: number;
  b: number;
  shape: number; // 0 = soft puff/dust, 1 = 4-point sparkle star, 2 = crisp coin/dot
}

const BURST_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aShape;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;

  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vShape = aShape;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(0.35, -mvPos.z);
    gl_PointSize = clamp(aSize * (280.0 / dist), 1.0, 72.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BURST_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    float mask = 0.0;
    if (vShape < 0.5) {
      // Soft dust / smoke puff
      mask = smoothstep(0.5, 0.05, d);
      mask *= mask;
    } else if (vShape < 1.5) {
      // Crisp golden 4-point sparkle star
      float ax = abs(p.x);
      float ay = abs(p.y);
      float cross = max(
        exp(-ax * 22.0) * smoothstep(0.5, 0.0, ay),
        exp(-ay * 22.0) * smoothstep(0.5, 0.0, ax)
      );
      float core = smoothstep(0.28, 0.0, d);
      mask = clamp(cross * 0.95 + core * 0.9, 0.0, 1.0);
    } else {
      // Crisp glowing coin / dot with subtle rim
      float rim = smoothstep(0.48, 0.34, d);
      float shine = smoothstep(0.32, 0.0, length(p - vec2(-0.1, -0.1)));
      mask = rim * (0.85 + shine * 0.35);
    }

    float outAlpha = mask * vAlpha;
    if (outAlpha <= 0.005) discard;
    gl_FragColor = vec4(vColor, outAlpha);
  }
`;

const MOTE_VERTEX_SHADER = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  varying float vTwinkle;

  void main() {
    vec3 pos = position;
    pos.x += sin(uTime * 0.35 + aPhase) * 0.14;
    pos.y += sin(uTime * 0.24 + aPhase * 1.7) * 0.11;
    pos.z += cos(uTime * 0.29 + aPhase * 0.9) * 0.14;
    vTwinkle = 0.45 + 0.55 * sin(uTime * 1.45 + aPhase * 2.3);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(0.5, -mvPos.z);
    gl_PointSize = clamp(aSize * (190.0 / dist), 1.5, 16.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const MOTE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vTwinkle;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.02, d);
    glow *= glow;
    gl_FragColor = vec4(uColor, glow * vTwinkle * uOpacity);
  }
`;

export class ShopParticleSystem {
  private readonly scene: THREE.Scene;
  private readonly lowEnd: boolean;

  // Fixed-size single-draw-call burst pool
  private readonly maxBurst: number;
  private readonly slots: BurstSlot[] = [];
  private cursor = 0;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly shapes: Float32Array;
  private readonly burstGeo: THREE.BufferGeometry;
  private readonly burstMat: THREE.ShaderMaterial;
  private readonly burstPoints: THREE.Points;
  private activeCount = 0;

  // Ambient floating sunlit dust motes inside the shop
  private readonly moteGeo: THREE.BufferGeometry;
  private readonly moteMat: THREE.ShaderMaterial;
  private readonly motePoints: THREE.Points;
  private readonly moteColor = new THREE.Color('#ffe5a3');

  // Ambient outdoor street dust / sunlit pollen motes
  private readonly streetMoteGeo: THREE.BufferGeometry;
  private readonly streetMoteMat: THREE.ShaderMaterial;
  private readonly streetMotePoints: THREE.Points;
  private readonly streetMoteColor = new THREE.Color('#ffe8b6');

  // Subtle glowing dusk/night motes drifting near street lanterns
  private readonly lanternMoteGeo: THREE.BufferGeometry;
  private readonly lanternMoteMat: THREE.ShaderMaterial;
  private readonly lanternMotePoints: THREE.Points;
  private readonly lanternMoteColor = new THREE.Color('#ffd37a');

  constructor(scene: THREE.Scene, opts: { lowEnd?: boolean } = {}) {
    this.scene = scene;
    this.lowEnd = Boolean(opts.lowEnd);
    this.maxBurst = this.lowEnd ? 120 : 220;

    this.positions = new Float32Array(this.maxBurst * 3);
    this.colors = new Float32Array(this.maxBurst * 3);
    this.sizes = new Float32Array(this.maxBurst);
    this.alphas = new Float32Array(this.maxBurst);
    this.shapes = new Float32Array(this.maxBurst);

    for (let i = 0; i < this.maxBurst; i++) {
      this.slots.push({
        active: false,
        life: 0,
        maxLife: 1,
        px: 0,
        py: -100,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        drag: 1,
        startSize: 0.1,
        endSize: 0.02,
        r: 1,
        g: 1,
        b: 1,
        shape: 0,
      });
      this.positions[i * 3 + 1] = -100;
    }

    this.burstGeo = new THREE.BufferGeometry();
    this.burstGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.burstGeo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.burstGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.burstGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.burstGeo.setAttribute('aShape', new THREE.BufferAttribute(this.shapes, 1));
    // Prevent premature frustum culling for dynamically positioned bursts
    this.burstGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 80);

    this.burstMat = new THREE.ShaderMaterial({
      vertexShader: BURST_VERTEX_SHADER,
      fragmentShader: BURST_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.NormalBlending,
    });

    this.burstPoints = new THREE.Points(this.burstGeo, this.burstMat);
    this.burstPoints.frustumCulled = false;
    this.burstPoints.renderOrder = 6;
    this.burstPoints.visible = false;
    this.scene.add(this.burstPoints);

    // Build ambient floating sunlit dust motes inside the Moroccan grocery shop
    const moteCount = this.lowEnd ? 36 : 72;
    const motePos = new Float32Array(moteCount * 3);
    const motePhase = new Float32Array(moteCount);
    const moteSize = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 6.8;
      motePos[i * 3 + 1] = 0.75 + Math.random() * 2.45;
      motePos[i * 3 + 2] = -3.8 + Math.random() * 10.2;
      motePhase[i] = Math.random() * Math.PI * 2;
      moteSize[i] = 0.08 + Math.random() * 0.14;
    }

    this.moteGeo = new THREE.BufferGeometry();
    this.moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    this.moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
    this.moteGeo.setAttribute('aSize', new THREE.BufferAttribute(moteSize, 1));

    this.moteMat = new THREE.ShaderMaterial({
      vertexShader: MOTE_VERTEX_SHADER,
      fragmentShader: MOTE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: this.moteColor },
        uOpacity: { value: 0.42 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.motePoints = new THREE.Points(this.moteGeo, this.moteMat);
    this.motePoints.renderOrder = 4;
    this.scene.add(this.motePoints);

    // Outdoor street dust / golden-hour pollen motes spanning the Moroccan neighborhood
    const streetCount = this.lowEnd ? 64 : 132;
    const sPos = new Float32Array(streetCount * 3);
    const sPhase = new Float32Array(streetCount);
    const sSize = new Float32Array(streetCount);
    for (let i = 0; i < streetCount; i++) {
      sPos[i * 3] = (Math.random() - 0.5) * 38;
      sPos[i * 3 + 1] = 0.45 + Math.random() * 5.4;
      sPos[i * 3 + 2] = -13.2 + Math.random() * 9.2;
      sPhase[i] = Math.random() * Math.PI * 2;
      sSize[i] = 0.1 + Math.random() * 0.19;
    }
    this.streetMoteGeo = new THREE.BufferGeometry();
    this.streetMoteGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    this.streetMoteGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
    this.streetMoteGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
    this.streetMoteMat = new THREE.ShaderMaterial({
      vertexShader: MOTE_VERTEX_SHADER,
      fragmentShader: MOTE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: this.streetMoteColor },
        uOpacity: { value: 0.36 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.streetMotePoints = new THREE.Points(this.streetMoteGeo, this.streetMoteMat);
    this.streetMotePoints.renderOrder = 4;
    this.scene.add(this.streetMotePoints);

    // Warm golden motes clustering around the 6 street lanterns at dusk/night
    const lampCoords: [number, number][] = [
      [-7.8, -5.05],
      [7.8, -5.05],
      [-4.8, -11.75],
      [4.8, -11.75],
      [-14.5, -11.75],
      [14.5, -11.75],
    ];
    const perLamp = this.lowEnd ? 5 : 9;
    const lampCount = lampCoords.length * perLamp;
    const lPos = new Float32Array(lampCount * 3);
    const lPhase = new Float32Array(lampCount);
    const lSize = new Float32Array(lampCount);
    let li = 0;
    for (const [lx, lz] of lampCoords) {
      for (let j = 0; j < perLamp; j++) {
        const ang = (j / perLamp) * Math.PI * 2 + Math.random() * 0.5;
        const rad = 0.25 + Math.random() * 0.72;
        lPos[li * 3] = lx + Math.cos(ang) * rad;
        lPos[li * 3 + 1] = 3.95 + Math.random() * 0.95;
        lPos[li * 3 + 2] = lz + Math.sin(ang) * rad;
        lPhase[li] = Math.random() * Math.PI * 2;
        lSize[li] = 0.14 + Math.random() * 0.16;
        li++;
      }
    }
    this.lanternMoteGeo = new THREE.BufferGeometry();
    this.lanternMoteGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
    this.lanternMoteGeo.setAttribute('aPhase', new THREE.BufferAttribute(lPhase, 1));
    this.lanternMoteGeo.setAttribute('aSize', new THREE.BufferAttribute(lSize, 1));
    this.lanternMoteMat = new THREE.ShaderMaterial({
      vertexShader: MOTE_VERTEX_SHADER,
      fragmentShader: MOTE_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: this.lanternMoteColor },
        uOpacity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lanternMotePoints = new THREE.Points(this.lanternMoteGeo, this.lanternMoteMat);
    this.lanternMotePoints.renderOrder = 5;
    this.lanternMotePoints.visible = false;
    this.scene.add(this.lanternMotePoints);
  }

  private spawn(
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    gravity: number,
    drag: number,
    maxLife: number,
    startSize: number,
    endSize: number,
    r: number,
    g: number,
    b: number,
    shape: number,
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxBurst;
    if (!slot.active) this.activeCount++;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.px = px;
    slot.py = py;
    slot.pz = pz;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.gravity = gravity;
    slot.drag = drag;
    slot.startSize = startSize;
    slot.endSize = endSize;
    slot.r = r;
    slot.g = g;
    slot.b = b;
    slot.shape = shape;
    this.burstPoints.visible = true;
  }

  emitCashBurst(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 18 : 30;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.45;
      const isCoin = i % 3 === 0;
      const isEmerald = i % 5 === 0;
      this.spawn(
        x + (Math.random() - 0.5) * 0.22,
        y + 0.08 + Math.random() * 0.12,
        z + (Math.random() - 0.5) * 0.22,
        Math.cos(ang) * spd * 0.65,
        1.55 + Math.random() * 1.55,
        Math.sin(ang) * spd * 0.65,
        -3.2,
        0.96,
        0.65 + Math.random() * 0.45,
        isCoin ? 0.18 : 0.24,
        isCoin ? 0.08 : 0.04,
        isEmerald ? 0.22 : 0.98,
        isEmerald ? 0.85 : isCoin ? 0.84 : 0.91,
        isEmerald ? 0.55 : isCoin ? 0.24 : 0.52,
        isCoin ? 2 : 1,
      );
    }
  }

  emitHandoverSparkle(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 10 : 16;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * 0.85;
      const isGold = i % 2 === 0;
      this.spawn(
        x + (Math.random() - 0.5) * 0.18,
        y + 0.06,
        z + (Math.random() - 0.5) * 0.18,
        Math.cos(ang) * spd,
        0.65 + Math.random() * 0.85,
        Math.sin(ang) * spd,
        -1.0,
        0.94,
        0.48 + Math.random() * 0.32,
        0.2,
        0.04,
        isGold ? 0.98 : 0.26,
        isGold ? 0.87 : 0.88,
        isGold ? 0.48 : 0.58,
        1,
      );
    }
  }

  emitPickupPop(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 5 : 8;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.28 + Math.random() * 0.52;
      this.spawn(
        x + (Math.random() - 0.5) * 0.12,
        y,
        z + (Math.random() - 0.5) * 0.12,
        Math.cos(ang) * spd,
        0.35 + Math.random() * 0.45,
        Math.sin(ang) * spd,
        -0.4,
        0.92,
        0.32 + Math.random() * 0.2,
        0.16,
        0.03,
        0.99,
        0.94,
        0.76,
        i % 2 === 0 ? 1 : 0,
      );
    }
  }

  emitRestockDust(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 18 : 28;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const isDust = i % 3 !== 0;
      const spd = isDust ? 0.4 + Math.random() * 1.15 : 0.5 + Math.random() * 1.1;
      this.spawn(
        x + (Math.random() - 0.5) * 0.95,
        y + Math.random() * 0.35,
        z + (Math.random() - 0.5) * 0.95,
        Math.cos(ang) * spd,
        isDust ? 0.45 + Math.random() * 0.95 : 1.15 + Math.random() * 1.15,
        Math.sin(ang) * spd,
        isDust ? -0.35 : -2.2,
        isDust ? 0.92 : 0.96,
        isDust ? 0.75 + Math.random() * 0.45 : 0.55 + Math.random() * 0.35,
        isDust ? 0.42 : 0.2,
        isDust ? 0.72 : 0.04,
        isDust ? 0.87 : 0.99,
        isDust ? 0.76 : 0.86,
        isDust ? 0.58 : 0.45,
        isDust ? 0 : 1,
      );
    }
  }

  emitShutterDust(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 16 : 26;
    for (let i = 0; i < count; i++) {
      const spreadX = (Math.random() - 0.5) * 4.4;
      this.spawn(
        x + spreadX,
        y + 0.05 + Math.random() * 0.14,
        z + (Math.random() - 0.5) * 0.45,
        (Math.random() - 0.5) * 0.65,
        0.25 + Math.random() * 0.55,
        (Math.random() - 0.5) * 0.95,
        -0.18,
        0.93,
        0.7 + Math.random() * 0.55,
        0.34,
        0.78,
        0.84,
        0.77,
        0.65,
        0,
      );
    }
  }

  emitWrongPuff(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 9 : 14;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * 0.85;
      this.spawn(
        x + (Math.random() - 0.5) * 0.18,
        y + 0.06,
        z + (Math.random() - 0.5) * 0.18,
        Math.cos(ang) * spd,
        0.35 + Math.random() * 0.7,
        Math.sin(ang) * spd,
        -0.8,
        0.92,
        0.42 + Math.random() * 0.25,
        0.26,
        0.46,
        0.88,
        0.31,
        0.22,
        i % 3 === 0 ? 2 : 0,
      );
    }
  }

  emitMorningGlow(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 14 : 24;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.3 + Math.random() * 1.4;
      this.spawn(
        x + Math.cos(ang) * rad,
        y - 0.3 + Math.random() * 0.9,
        z + Math.sin(ang) * rad,
        (Math.random() - 0.5) * 0.25,
        0.55 + Math.random() * 0.75,
        (Math.random() - 0.5) * 0.25,
        0.08,
        0.98,
        0.95 + Math.random() * 0.55,
        0.22,
        0.04,
        1.0,
        0.89,
        0.52,
        1,
      );
    }
  }

  emitVanExhaust(x: number, y: number, z: number): void {
    const count = this.lowEnd ? 2 : 3;
    for (let i = 0; i < count; i++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.16,
        y + (Math.random() - 0.5) * 0.08,
        z + (Math.random() - 0.5) * 0.16,
        -0.55 - Math.random() * 0.45,
        0.22 + Math.random() * 0.28,
        (Math.random() - 0.5) * 0.35,
        0.12,
        0.95,
        0.65 + Math.random() * 0.4,
        0.24,
        0.78,
        0.76,
        0.75,
        0.72,
        0,
      );
    }
  }

  update(dt: number, elapsed: number, dayProgress: number, location: 'shop' | 'home'): void {
    // Ambient floating dust motes (shop & outdoor street)
    const showMotes = location === 'shop';
    this.motePoints.visible = showMotes;
    this.streetMotePoints.visible = showMotes;
    const nightBlend = THREE.MathUtils.clamp((dayProgress - 0.48) / 0.24, 0, 1);
    this.lanternMotePoints.visible = showMotes && nightBlend > 0.05;

    if (showMotes) {
      this.moteMat.uniforms.uTime.value = elapsed;
      this.streetMoteMat.uniforms.uTime.value = elapsed * 0.85;
      this.lanternMoteMat.uniforms.uTime.value = elapsed * 1.4;
      if (dayProgress < 0.48) {
        this.moteColor.set('#ffe7a8');
        this.moteMat.uniforms.uOpacity.value = 0.26;
        this.streetMoteColor.set('#ffedc2');
        this.streetMoteMat.uniforms.uOpacity.value = 0.18;
      } else if (dayProgress < 0.72) {
        this.moteColor.set('#ffc17a');
        this.moteMat.uniforms.uOpacity.value = 0.3;
        this.streetMoteColor.set('#ffc078');
        this.streetMoteMat.uniforms.uOpacity.value = 0.24;
      } else {
        this.moteColor.set('#d5e2ff');
        this.moteMat.uniforms.uOpacity.value = 0.18;
        this.streetMoteColor.set('#9cb8ea');
        this.streetMoteMat.uniforms.uOpacity.value = 0.12;
      }
      this.lanternMoteMat.uniforms.uOpacity.value = nightBlend * 0.78;
    }

    if (this.activeCount <= 0) return;

    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const dragPow = Math.pow(0.95, clampedDt * 60);
    let alive = 0;

    for (let i = 0; i < this.maxBurst; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.life += clampedDt;
      if (s.life >= s.maxLife) {
        s.active = false;
        this.positions[i * 3 + 1] = -100;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      alive++;
      const t = s.life / s.maxLife;
      const damp = s.drag < 1 ? Math.pow(s.drag, clampedDt * 60) : dragPow;
      s.vx *= damp;
      s.vy = s.vy * damp + s.gravity * clampedDt;
      s.vz *= damp;
      s.px += s.vx * clampedDt;
      s.py += s.vy * clampedDt;
      s.pz += s.vz * clampedDt;

      this.positions[i * 3] = s.px;
      this.positions[i * 3 + 1] = s.py;
      this.positions[i * 3 + 2] = s.pz;
      this.colors[i * 3] = s.r;
      this.colors[i * 3 + 1] = s.g;
      this.colors[i * 3 + 2] = s.b;
      this.sizes[i] = s.startSize + (s.endSize - s.startSize) * t;
      this.alphas[i] = t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.12) / 0.88);
      this.shapes[i] = s.shape;
    }

    this.activeCount = alive;
    this.burstPoints.visible = alive > 0;
    this.burstGeo.attributes.position.needsUpdate = true;
    this.burstGeo.attributes.color.needsUpdate = true;
    this.burstGeo.attributes.aSize.needsUpdate = true;
    this.burstGeo.attributes.aAlpha.needsUpdate = true;
    this.burstGeo.attributes.aShape.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.burstPoints);
    this.scene.remove(this.motePoints);
    this.scene.remove(this.streetMotePoints);
    this.scene.remove(this.lanternMotePoints);
    this.burstGeo.dispose();
    this.burstMat.dispose();
    this.moteGeo.dispose();
    this.moteMat.dispose();
    this.streetMoteGeo.dispose();
    this.streetMoteMat.dispose();
    this.lanternMoteGeo.dispose();
    this.lanternMoteMat.dispose();
  }
}
