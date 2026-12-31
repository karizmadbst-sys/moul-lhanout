import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { shopAudio } from './audio';
import {
  CUSTOMER_ARCHETYPES,
  CUSTOMER_ARCHETYPES_BY_ID,
  MONEY,
  PRODUCTS_BY_ID,
  SLEEP_DURATION_MS,
  createFullStock,
  decodeCarriedKey,
  encodeCarriedKey,
  formatDH,
  type CarriedItem,
  type CashBreakdown,
  type CustomerArch,
  type CustomerPhase,
  type DaySummaryState,
  type DeliveryOrderState,
  type DrawerState,
  type GameMode,
  type HUDState,
  type InteractType,
  type PlayerLocation,
  type PlayerPosePayload,
  type PlayerRole,
  type RoomPlayerView,
  type ScaleState,
  type SyncGameState,
  type TargetView,
  type ToastType,
} from './data';
import {
  buildHomeRoom,
  buildShop,
  createCoopPlayerAvatar,
  createCustomerRig,
  createProductMesh,
  createWeighedBagMesh,
  disposeSharedModelCaches,
  type CoopPlayerAvatar,
  type CustomerRig,
  type HomeWorld,
  type ShopWorld,
} from './models';
import { buildDeliveryVan, type DeliveryVanController } from './deliveryVan';
import { buildNeighborhood, type NeighborhoodController } from './neighborhood';
import { ShopParticleSystem } from './particles';
import { disposePbrMaps } from './pbr';
import { createBanknoteTexture, createCoinTexture, disposeCachedTextures } from './textures';

interface CustomerEntity {
  id: number;
  arch: CustomerArch;
  rig: CustomerRig;
  spotIndex: number;
  phase: CustomerPhase;
  items: { productId: string; delivered: boolean; weightKg?: number }[];
  total: number;
  paidAmount: number;
  changeDue: number;
  maxPatience: number;
  patience: number;
  greeting: string;
  arrivedOnce: boolean;
  handRaisedOnce: boolean;
}

export interface CoopEngineHooks {
  onSendPose: (pose: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    location: PlayerLocation;
    carried: string[];
    moving: boolean;
    vx?: number;
    vz?: number;
    speed?: number;
  }) => void;
  onDeliver: (items: string[]) => void;
  onSubmitChange: (given: number) => void;
  onToggleShutter: () => void;
  onSleep: () => void;
  onStopAlarm: () => void;
  onNextDay: () => void;
  onPickStock: (productId: string) => void;
  onReturnStock: (productId: string) => void;
  onWeighStock: (productId: string, extraKg: number) => void;
  onOrderStock: (items: Record<string, number>) => void;
  onDeliveryArrived: () => void;
  onUnloadDelivery: () => void;
  onDeliveryLeft: () => void;
}

export interface EngineCallbacks {
  onModeChange?: (mode: GameMode) => void;
  onHUDUpdate?: (state: HUDState) => void;
  onDrawerUpdate?: (state: DrawerState) => void;
  onScaleUpdate?: (state: ScaleState | null) => void;
  onToast?: (message: string, type?: ToastType) => void;
  onMuteChanged?: (muted: boolean) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onFadeChange?: (alpha: number) => void;
  onDaySummary?: (summary: DaySummaryState | null) => void;
  onToggleMic?: () => void;
}

interface TargetUserData {
  interactType: InteractType;
  label: string;
  productId?: string;
}

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const info = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
      if (/swiftshader|llvmpipe|software|mesa offscreen/.test(info)) {
        return true;
      }
    }
  } catch {
    // Ignore extension errors
  }
  return false;
}

function detectLowEndDevice(renderer: THREE.WebGLRenderer, isSoftwareGl: boolean): boolean {
  if (isSoftwareGl) return true;
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4) {
      return true;
    }
    if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4) {
      return true;
    }
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const info = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
      if (
        /intel.*hd|intel\(r\) uhd 6|mali-g5|mali-t|mali-4|adreno.*(3|4|5)\d\d|powervr|geforce (gt|mx|6|7|8)\d\d/.test(
          info,
        )
      ) {
        return true;
      }
    }
  } catch {
    // Ignore capability probe errors
  }
  return false;
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of materials) {
        if (mat.userData?.shared) continue;
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map && !std.map.userData?.shared) std.map.dispose();
        mat.dispose();
      }
    }
  });
}

export class MoulLhanoutEngine {
  private container: HTMLElement;
  private cb: EngineCallbacks;

  public mode: GameMode = 'title';
  private elapsed = 0;
  private lastFrameTime = performance.now();
  private rafId = 0;
  private disposed = false;
  private isSoftwareGl = false;

  private cashEarned = 0;
  private servedCount = 0;
  private missedCount = 0;
  private streak = 0;
  private dayCount = 1;
  private dayProgress = 0.1;

  private location: PlayerLocation = 'shop';
  private shopClosed = false;
  private shutterProgress = 0;
  private shutterTarget = 0;
  private dayStartCash = 0;
  private dayServed = 0;
  private dayMissed = 0;
  private bestStreak = 0;
  private nightNotified = false;
  private sleepWakeAt: number | null = null;
  private alarmRinging = false;
  private alarmTimeoutId: number | null = null;
  private lastSleepAlarmRinging = false;
  private savedShopPos = new THREE.Vector3(-5.2, 1.62, -2.35);
  private savedShopYaw = -Math.PI / 2;
  private transition: { phase: 'idle' | 'out' | 'in'; alpha: number; onMid: (() => void) | null } = {
    phase: 'idle',
    alpha: 0,
    onMid: null,
  };

  private playerPos = new THREE.Vector3(-0.3, 1.62, -0.15);
  private yaw = 0;
  private pitch = -0.06;
  private bobTime = 0;
  private stepAccum = 0;

  private carried: CarriedItem[] = [];
  private scaleTargetIndex: number | null = null;
  private scaleCurrentKg = 0;
  private scaleFeedback = '';
  private stock: Record<string, number> = createFullStock();
  private wholesaleSpent = 0;
  private delivery: DeliveryOrderState | null = null;
  private shelfMeshesByProduct: Record<string, THREE.Group[]> = {};
  private handAnchor = new THREE.Group();
  private handItemMesh: THREE.Group | null = null;

  private keys: Record<string, boolean> = {};
  private analogMove = { x: 0, y: 0 };
  private isDraggingLook = false;
  private lastMouse = { x: 0, y: 0 };
  private dragMoved = 0;
  private pointerLocked = false;
  private lookTouchId: number | null = null;
  private lastTouch = { x: 0, y: 0 };
  private touchMoved = 0;
  private touchStartTime = 0;

  private raycaster = new THREE.Raycaster();
  private centerNDC = new THREE.Vector2(0, 0);
  private currentTarget: TargetUserData | null = null;

  private customers: CustomerEntity[] = [];
  private nextSpawnTimer = 1.6;
  private customerIdSeq = 1;
  private lastArchetypeId: string | null = null;

  private selectedChange: number[] = [];
  private drawerFeedback = '';
  private showMathHint = false;

  private paymentActive = false;
  private paymentSlide = 0;
  private paymentCustomerId: number | null = null;

  // Co-op multiplayer state
  private coopHooks: CoopEngineHooks | null = null;
  private isCoop = false;
  private myPlayerId: string | null = null;
  private isHostPlayer = true;
  private myRole: PlayerRole = 'cashier';
  private cashierName = '';
  private poseEmitAccum = 0;
  private wasMovingLastFrame = false;
  private lastPlayerVx = 0;
  private lastPlayerVz = 0;
  private lastPlayerSpeed = 0;
  private lastSentPoseX = 0;
  private lastSentPoseZ = 0;
  private lastSentPoseYaw = 0;
  private lastSentPoseVx = 0;
  private lastSentPoseVz = 0;
  private lastSentPoseLoc: PlayerLocation = 'shop';
  private lastSentPoseMoving = false;
  private lastSentPoseCarriedKey = '';
  private lastSentPoseAt = 0;
  private lastDeliveredKey = '';
  private lastSleepOpen = false;
  private pendingStockPicks: Record<string, number> = {};
  private peerAvatar: CoopPlayerAvatar | null = null;
  private peerPlayerId: string | null = null;
  private peerTargetPos = new THREE.Vector3(0.45, 0, -0.2);
  private peerPredictedPos = new THREE.Vector3(0.45, 0, -0.2);
  private peerVel = new THREE.Vector3();
  private peerTargetYaw = 0;
  private peerLocation: PlayerLocation = 'shop';
  private peerMoving = false;
  private peerSpeed = 0;
  private peerVisible = false;
  private peerHasPose = false;
  private peerLastSeq = 0;
  private peerLastTs = 0;
  private peerLastRecvMs = 0;
  private peerLastCarriedTop: string | null = null;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private shopLamp: THREE.PointLight;
  private produceLamp: THREE.PointLight;
  private shop: ShopWorld;
  private home: HomeWorld | null = null;
  private home2: HomeWorld | null = null;
  private activeHomeRoom: 1 | 2 = 1;
  private neighborhood: NeighborhoodController;
  private deliveryVan: DeliveryVanController;
  private particles: ShopParticleSystem;
  private readonly _particlePos = new THREE.Vector3();
  private streetVisible = true;
  private lastShutterH = -1;
  private hudEmitAccum = 0;
  private raycastAccum = 0;
  private dayCycleAccum = 0;
  private shadowFrameCount = 0;
  private vanExhaustAccum = 0;
  private isTouchDevice = false;
  private isLowEndDevice = false;
  private autoQualityDropped = false;
  private slowFrameAccum = 0;
  private slowFrameCount = 0;

  // Scratch math objects to avoid per-frame allocations
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _move = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _rayTargets: THREE.Object3D[] = [];

  private cleanupListeners: (() => void)[] = [];

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.cb = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#d8e6f2');
    this.scene.fog = null;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(66, w / h, 0.08, 88);
    this.scene.add(this.camera);

    this.handAnchor.position.set(0.32, -0.28, -0.52);
    this.camera.add(this.handAnchor);

    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.isTouchDevice = isTouch;

    const navInfo = navigator as Navigator & { deviceMemory?: number };
    const likelyLowEnd =
      (typeof navInfo.deviceMemory === 'number' && navInfo.deviceMemory <= 4) ||
      (typeof navInfo.hardwareConcurrency === 'number' && navInfo.hardwareConcurrency <= 4);

    // Create renderer tuned for true Full HD on modern phones/PCs & smooth FPS on weak devices
    this.renderer = new THREE.WebGLRenderer({
      antialias: !likelyLowEnd,
      powerPreference: 'high-performance',
    });
    this.isSoftwareGl = detectSoftwareWebGL(this.renderer);
    this.isLowEndDevice = detectLowEndDevice(this.renderer, this.isSoftwareGl);
    this.renderer.setPixelRatio(this.computeFullHdPixelRatio(w, h));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && !this.isLowEndDevice;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.isLowEndDevice ? 0.96 : 0.92;
    container.appendChild(this.renderer.domElement);

    // Subtle studio procedural IBL so PBR metals, glaze & marble reflect cleanly without washing out plaster/floors
    if (!this.isSoftwareGl) {
      try {
        this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGenerator.fromScene(envScene, 0.04);
        envScene.dispose();
        this.scene.environment = this.envRT.texture;
        if ('environmentIntensity' in this.scene) {
          (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity =
            this.isTouchDevice || this.isLowEndDevice ? 0.14 : 0.18;
        }
      } catch {
        // Fallback cleanly to direct lighting only
      }
    }

    const useLightMode = this.isLowEndDevice || this.isTouchDevice;
    this.hemiLight = new THREE.HemisphereLight('#fff4e0', '#6d5239', useLightMode ? 0.68 : 0.58);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffdfb0', 1.3);
    this.sunLight.position.set(4.5, 9.2, -9.8);
    this.sunLight.target.position.set(0, 0, -4.2);
    this.scene.add(this.sunLight.target);
    this.sunLight.castShadow = !this.isSoftwareGl && !this.isLowEndDevice;
    const shadowSize = this.isLowEndDevice ? 512 : this.isTouchDevice ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 36;
    const d = 12.8;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 3.2;
    this.scene.add(this.sunLight);

    this.shopLamp = new THREE.PointLight('#ffd28c', useLightMode ? 1.5 : 1.35, 18);
    this.shopLamp.position.set(-0.1, 2.75, 2.2);
    this.shopLamp.castShadow = false;
    this.scene.add(this.shopLamp);

    this.produceLamp = new THREE.PointLight('#ffe4b5', 1.05, 11);
    this.produceLamp.position.set(0, 2.55, 7.85);
    this.produceLamp.castShadow = false;
    this.produceLamp.visible = !useLightMode;
    this.scene.add(this.produceLamp);

    this.shop = buildShop(this.scene);
    this.shelfMeshesByProduct = {};
    for (const entry of this.shop.shelfStock) {
      if (!this.shelfMeshesByProduct[entry.productId]) {
        this.shelfMeshesByProduct[entry.productId] = [];
      }
      this.shelfMeshesByProduct[entry.productId].push(entry.mesh);
    }
    this.neighborhood = buildNeighborhood(this.scene);
    this.deliveryVan = buildDeliveryVan(this.scene);
    this.particles = new ShopParticleSystem(this.scene, { lowEnd: this.isLowEndDevice });

    this.bindEvents();
    this.updateCameraTransform(false);
    this.updateShutterVisual(0);
    this.syncShelfStockVisuals();
    this.syncActiveArea();
    this.scheduleNextFrame();
  }

  private getMyDefaultHomeRoom(): 1 | 2 {
    return this.isCoop && !this.isHostPlayer ? 2 : 1;
  }

  private getActiveHome(): HomeWorld | null {
    return this.activeHomeRoom === 2 ? this.home2 : this.home;
  }

  private ensureHomeLoaded(room?: 1 | 2): HomeWorld {
    const target: 1 | 2 = room ?? this.activeHomeRoom;
    this.activeHomeRoom = target;
    if (target === 2) {
      if (!this.home2) {
        this.home2 = buildHomeRoom(this.scene, {
          originX: 40,
          pillowColor: '#c8722c',
          otherDoorTitle: 'بيت مول الحانوت',
          otherDoorSubtitle: 'دوز للبيت الأول',
          otherDoorLabel: 'دخل لبيت مول الحانوت',
        });
      }
      return this.home2;
    }
    if (!this.home) {
      this.home = buildHomeRoom(this.scene, {
        originX: 28,
        pillowColor: '#1b6548',
        otherDoorTitle: 'بيت صاحبي',
        otherDoorSubtitle: 'دوز للبيت الثاني',
        otherDoorLabel: 'دخل لبيت صاحبي',
      });
    }
    return this.home;
  }

  private syncActiveArea(): void {
    const active = this.getActiveHome();
    const inHome = this.location === 'home' && active !== null;

    const useLightMode = this.isLowEndDevice || this.isTouchDevice || this.autoQualityDropped;
    this.shop.group.visible = !inHome;
    this.shopLamp.visible = !inHome;
    this.produceLamp.visible = !inHome && !useLightMode;
    this.sunLight.visible = !inHome;
    this.shop.fridgeLight.visible = !inHome && !useLightMode;

    for (let i = 0; i < this.customers.length; i++) {
      this.customers[i].rig.root.visible = !inHome;
    }

    if (this.home) {
      const show1 = inHome && this.activeHomeRoom === 1;
      this.home.group.visible = show1;
      this.home.lampLight.visible = show1;
      this.home.ceilLight.visible = show1;
    }
    if (this.home2) {
      const show2 = inHome && this.activeHomeRoom === 2;
      this.home2.group.visible = show2;
      this.home2.lampLight.visible = show2;
      this.home2.ceilLight.visible = show2;
    }

    const showStreet = !inHome && !(this.shopClosed && this.shutterProgress >= 0.99);
    this.streetVisible = showStreet;
    this.neighborhood.group.visible = showStreet;
    this.deliveryVan.group.visible = showStreet && this.delivery !== null;
    this.deliveryVan.crateStack.visible =
      !inHome && this.delivery !== null && this.delivery.phase === 'unloading' && this.deliveryVan.crateHit.visible;
    if (!showStreet || useLightMode) {
      for (let i = 0; i < this.neighborhood.streetLights.length; i++) {
        this.neighborhood.streetLights[i].visible = false;
      }
    }

    if (!inHome && this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.dayCycleAccum = 999;
    this.updateDayCycle(0);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.rafId = requestAnimationFrame(() => {
        setTimeout(() => {
          if (!this.disposed) this.tick();
        }, 0);
      });
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private addListener<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    handler: (ev: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  private addListener<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    handler: (ev: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  private addListener<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (ev: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  private addListener(
    target: EventTarget,
    type: string,
    handler: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.cleanupListeners.push(() => target.removeEventListener(type, handler, options));
  }

  private bindEvents(): void {
    const onResize = () => this.onResize();
    this.addListener(window, 'resize', onResize);

    const onBlur = () => {
      this.keys = {};
      this.isDraggingLook = false;
    };
    this.addListener(window, 'blur', onBlur);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.repeat && (e.code === 'KeyE' || e.code === 'KeyQ' || e.code === 'KeyC' || e.code === 'KeyV')) return;
      this.keys[e.code] = true;

      if (this.mode === 'playing') {
        if (e.code === 'KeyE' || e.code === 'Space') {
          e.preventDefault();
          this.interact();
        } else if (e.code === 'KeyQ' || e.code === 'KeyR') {
          this.dropLastItem();
        } else if (e.code === 'KeyC') {
          this.tryOpenDrawer();
        } else if (e.code === 'KeyT' || e.code === 'Tab') {
          e.preventDefault();
          this.togglePhone();
        } else if (e.code === 'KeyM') {
          this.toggleMute();
        } else if (e.code === 'KeyV') {
          this.cb.onToggleMic?.();
        } else if (e.code === 'Escape' || e.code === 'KeyP') {
          if (!this.pointerLocked) {
            this.setPaused(true);
          }
        }
      } else if (this.mode === 'phone') {
        if (e.code === 'Escape' || e.code === 'KeyT' || e.code === 'Tab') {
          e.preventDefault();
          this.closePhone();
        }
      } else if (this.mode === 'drawer') {
        if (e.code === 'Escape') {
          this.closeDrawer();
        } else if (e.code === 'Enter') {
          this.submitChange();
        } else if (e.code === 'Backspace') {
          this.undoLastChange();
        }
      } else if (this.mode === 'scale') {
        if (e.code === 'Escape') {
          this.closeScale();
        } else if (e.code === 'Enter') {
          this.confirmScaleWeight();
        } else if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'ArrowUp') {
          this.adjustScaleWeight(0.5);
        } else if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'ArrowDown') {
          this.adjustScaleWeight(-0.5);
        } else if (e.code === 'Backspace') {
          this.resetScaleWeight();
        }
      } else if (this.mode === 'paused') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          this.setPaused(false);
        }
      }
    };
    this.addListener(window, 'keydown', onKeyDown);

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys[e.code] = false;
    };
    this.addListener(window, 'keyup', onKeyUp);

    const canvas = this.renderer.domElement;

    const onMouseDown = (e: MouseEvent) => {
      if (this.mode !== 'playing') return;
      shopAudio.unlock();
      if (e.button === 0) {
        this.isDraggingLook = true;
        this.lastMouse = { x: e.clientX, y: e.clientY };
        this.dragMoved = 0;
        if (!this.pointerLocked && canvas.requestPointerLock) {
          try {
            const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
            p?.catch?.(() => {});
          } catch {
            // Pointer lock may be blocked in sandboxed iframe — drag look stays active
          }
        }
      } else if (e.button === 2) {
        this.dropLastItem();
      }
    };
    this.addListener(canvas, 'mousedown', onMouseDown);

    const onMouseUp = () => {
      if (this.mode === 'playing' && this.isDraggingLook && this.dragMoved < 6) {
        this.interact();
      }
      this.isDraggingLook = false;
    };
    this.addListener(window, 'mouseup', onMouseUp);

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    this.addListener(canvas, 'contextmenu', onContextMenu);

    const onMouseMove = (e: MouseEvent) => {
      if (this.mode !== 'playing') return;
      const sens = 0.0024;
      if (this.pointerLocked) {
        this.yaw -= e.movementX * sens;
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens, -0.78, 0.72);
      } else if (this.isDraggingLook) {
        const dx = e.clientX - this.lastMouse.x;
        const dy = e.clientY - this.lastMouse.y;
        this.lastMouse = { x: e.clientX, y: e.clientY };
        this.dragMoved += Math.abs(dx) + Math.abs(dy);
        this.yaw -= dx * 0.0042;
        this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0038, -0.78, 0.72);
      }
    };
    this.addListener(window, 'mousemove', onMouseMove);

    const onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === canvas;
      this.cb.onPointerLockChange?.(this.pointerLocked);
    };
    this.addListener(document, 'pointerlockchange', onPointerLockChange);

    // Multi-touch camera look & tap-to-interact for mobile phones
    const onTouchStart = (e: TouchEvent) => {
      if (this.mode !== 'playing') return;
      shopAudio.unlock();
      if (this.lookTouchId !== null) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      this.lookTouchId = touch.identifier;
      this.lastTouch = { x: touch.clientX, y: touch.clientY };
      this.touchMoved = 0;
      this.touchStartTime = performance.now();
    };
    this.addListener(canvas, 'touchstart', onTouchStart, { passive: true });

    const onTouchMove = (e: TouchEvent) => {
      if (this.mode !== 'playing' || this.lookTouchId === null) return;
      let match: Touch | null = null;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          match = e.changedTouches[i];
          break;
        }
      }
      if (!match) return;
      if (e.cancelable) e.preventDefault();
      const dx = match.clientX - this.lastTouch.x;
      const dy = match.clientY - this.lastTouch.y;
      this.lastTouch = { x: match.clientX, y: match.clientY };
      this.touchMoved += Math.abs(dx) + Math.abs(dy);
      this.yaw -= dx * 0.0056;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0046, -0.78, 0.72);
    };
    this.addListener(canvas, 'touchmove', onTouchMove, { passive: false });

    const endTouchLook = (e: TouchEvent) => {
      if (this.lookTouchId === null) return;
      let ended = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          ended = true;
          break;
        }
      }
      if (!ended) return;
      const duration = performance.now() - this.touchStartTime;
      if (this.mode === 'playing' && this.touchMoved < 12 && duration < 320) {
        this.updateTargetRaycast();
        this.interact();
      }
      this.lookTouchId = null;
    };
    this.addListener(canvas, 'touchend', endTouchLook, { passive: true });
    this.addListener(canvas, 'touchcancel', endTouchLook, { passive: true });
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      this.renderer.shadowMap.needsUpdate = true;
      this.onResize();
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    this.cleanupListeners.push(() => {
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
    });

    const onOrientationChange = () => {
      window.setTimeout(() => this.onResize(), 80);
      window.setTimeout(() => this.onResize(), 280);
    };
    this.addListener(window, 'orientationchange', onOrientationChange);
    if (window.visualViewport) {
      const vv = window.visualViewport;
      const onVvResize = () => this.onResize();
      vv.addEventListener('resize', onVvResize);
      this.cleanupListeners.push(() => vv.removeEventListener('resize', onVvResize));
    }
  }

  private computeFullHdPixelRatio(_cssW: number, _cssH: number): number {
    if (this.isSoftwareGl || this.autoQualityDropped) return 1;
    const nativeDpr = Math.max(1, window.devicePixelRatio || 1);
    const cap = this.isLowEndDevice ? 1.5 : 2.0;
    return Math.round(Math.min(nativeDpr, cap) * 100) / 100;
  }

  onResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const dpr = this.computeFullHdPixelRatio(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
  }

  startGame(): void {
    shopAudio.unlock();
    this.mode = 'playing';
    this.playerPos.set(-0.3, 1.62, -0.15);
    this.yaw = 0;
    this.pitch = -0.06;
    this.carried = [];
    this.refreshHandMesh();
    this.clearDeliveredTray();
    this.clearPaymentBill();

    for (const c of this.customers) {
      this.scene.remove(c.rig.root);
      disposeObject3D(c.rig.root);
    }
    this.customers = [];

    this.cashEarned = 0;
    this.servedCount = 0;
    this.missedCount = 0;
    this.streak = 0;
    this.dayCount = 1;
    this.dayProgress = 0.1;
    this.stock = createFullStock();
    this.wholesaleSpent = 0;
    this.delivery = null;
    this.deliveryVan.reset();
    this.syncShelfStockVisuals();

    this.location = 'shop';
    this.shopClosed = false;
    this.shutterProgress = 0;
    this.shutterTarget = 0;
    this.updateShutterVisual(0);
    this.dayStartCash = 0;
    this.dayServed = 0;
    this.dayMissed = 0;
    this.bestStreak = 0;
    this.nightNotified = false;
    this.transition = { phase: 'idle', alpha: 0, onMid: null };
    this.cb.onFadeChange?.(0);
    this.cb.onDaySummary?.(null);

    this.isCoop = false;
    this.myRole = 'cashier';
    this.clearPeerAvatar();
    this.nextSpawnTimer = 0.6;
    this.syncActiveArea();
    this.spawnCustomer();

    this.cb.onModeChange?.(this.mode);
    this.emitHUD();
  }

  setCoopHooks(hooks: CoopEngineHooks | null): void {
    this.coopHooks = hooks;
  }

  private resetLocalPoseEmitState(): void {
    this.poseEmitAccum = 0;
    this.wasMovingLastFrame = false;
    this.lastPlayerVx = 0;
    this.lastPlayerVz = 0;
    this.lastPlayerSpeed = 0;
    this.lastSentPoseX = 0;
    this.lastSentPoseZ = 0;
    this.lastSentPoseYaw = 0;
    this.lastSentPoseVx = 0;
    this.lastSentPoseVz = 0;
    this.lastSentPoseLoc = 'shop';
    this.lastSentPoseMoving = false;
    this.lastSentPoseCarriedKey = '';
    this.lastSentPoseAt = 0;
  }

  startCoopSession(myId: string, myRole: PlayerRole, isHost: boolean): void {
    shopAudio.unlock();
    this.isCoop = true;
    this.myPlayerId = myId;
    this.isHostPlayer = isHost;
    this.activeHomeRoom = isHost ? 1 : 2;
    this.myRole = myRole;
    this.resetLocalPoseEmitState();
    this.mode = 'playing';
    this.location = 'shop';
    this.playerPos.set(isHost ? -0.35 : 0.65, 1.62, -0.15);
    this.savedShopPos.copy(this.playerPos);
    this.savedShopYaw = 0;
    this.yaw = 0;
    this.pitch = -0.06;
    this.carried = [];
    this.pendingStockPicks = {};
    this.paymentCustomerId = null;
    this.refreshHandMesh();
    this.clearDeliveredTray();
    this.clearPaymentBill();
    this.clearSleepAlarm();
    this.deliveryVan.reset();
    this.lastDeliveredKey = '';
    this.lastSleepOpen = false;
    this.transition = { phase: 'idle', alpha: 0, onMid: null };
    this.cb.onFadeChange?.(0);
    this.cb.onDaySummary?.(null);
    this.updateCameraTransform(false);
    this.syncActiveArea();
    this.cb.onModeChange?.(this.mode);
    this.emitHUD();
  }

  leaveCoopToTitle(): void {
    this.isCoop = false;
    this.myPlayerId = null;
    this.isHostPlayer = true;
    this.activeHomeRoom = 1;
    this.myRole = 'cashier';
    this.pendingStockPicks = {};
    this.paymentCustomerId = null;
    this.resetLocalPoseEmitState();
    this.clearPeerAvatar();
    this.mode = 'title';
    this.location = 'shop';
    this.shopClosed = false;
    this.shutterProgress = 0;
    this.shutterTarget = 0;
    this.updateShutterVisual(0);
    this.delivery = null;
    this.deliveryVan.reset();
    this.stock = createFullStock();
    this.syncShelfStockVisuals();
    this.clearSleepAlarm();
    this.syncActiveArea();
    this.cb.onFadeChange?.(0);
    this.cb.onDaySummary?.(null);
    this.cb.onModeChange?.(this.mode);
    this.emitHUD();
  }

  private clearPeerAvatar(): void {
    if (this.peerAvatar) {
      this.scene.remove(this.peerAvatar.root);
      disposeObject3D(this.peerAvatar.root);
      this.peerAvatar = null;
    }
    this.peerPlayerId = null;
    this.peerVisible = false;
    this.peerHasPose = false;
    this.peerMoving = false;
    this.peerSpeed = 0;
    this.peerVel.set(0, 0, 0);
    this.peerLastSeq = 0;
    this.peerLastTs = 0;
    this.peerLastRecvMs = 0;
    this.peerLastCarriedTop = null;
    this.peerLocation = 'shop';
    this.peerTargetPos.set(0, 0, -1.6);
    this.peerPredictedPos.set(0, 0, -1.6);
  }

  removePeerPlayer(playerId?: string): void {
    if (!playerId || this.peerPlayerId === playerId) {
      this.clearPeerAvatar();
      this.emitHUD();
    }
  }

  applyRoomPlayers(players: RoomPlayerView[]): void {
    const me = players.find((p) => p.id === this.myPlayerId);
    if (me) {
      this.myRole = me.role;
      if (this.myRole !== 'cashier' && this.mode === 'drawer') {
        this.closeDrawer();
      }
    }
    const cashier = players.find((p) => p.role === 'cashier');
    this.cashierName = cashier ? cashier.name : '';

    const peer = players.find((p) => p.id !== this.myPlayerId && p.connected);
    if (peer) {
      if (this.peerPlayerId !== peer.id) {
        this.clearPeerAvatar();
      }
      this.peerPlayerId = peer.id;
      if (!this.peerAvatar) {
        this.peerAvatar = createCoopPlayerAvatar(peer.name, peer.role, peer.color);
        this.peerAvatar.root.position.copy(this.peerTargetPos);
        this.scene.add(this.peerAvatar.root);
      } else {
        this.peerAvatar.setLabel(peer.name, peer.role, peer.color);
      }
      this.peerAvatar.setSpeaking(peer.voiceSpeaking);
      this.peerVisible = true;
    } else if (this.peerAvatar || this.peerPlayerId !== null) {
      this.clearPeerAvatar();
    }
    this.emitHUD();
  }

  applyPeerPose(pose: PlayerPosePayload): void {
    if (pose.playerId === this.myPlayerId) return;
    if (!this.peerPlayerId || pose.playerId !== this.peerPlayerId) return;

    const seq = typeof pose.seq === 'number' && Number.isFinite(pose.seq) ? pose.seq : 0;
    const ts = typeof pose.ts === 'number' && Number.isFinite(pose.ts) ? pose.ts : 0;
    // Ignore stale out-of-order pose packets while allowing client reload sequence resets
    if (seq > 0 && this.peerLastSeq > 0 && seq <= this.peerLastSeq && !(ts > this.peerLastTs + 1500)) {
      return;
    }
    if (seq > 0) this.peerLastSeq = seq;
    if (ts > 0) this.peerLastTs = ts;

    const prevLoc = this.peerLocation;
    const prevPosX = this.peerTargetPos.x;
    const prevPosZ = this.peerTargetPos.z;
    const roomChanged = this.peerHasPose && prevLoc !== pose.location;
    const distFromTarget = Math.hypot(pose.x - prevPosX, pose.z - prevPosZ);
    const shouldSnap = !this.peerHasPose || roomChanged || distFromTarget > 3.5;

    this.peerTargetPos.set(pose.x, 0, pose.z);
    this.peerTargetYaw = pose.yaw + Math.PI;
    this.peerLocation = pose.location;
    this.peerMoving = Boolean(pose.moving);

    const hasVel =
      typeof pose.vx === 'number' &&
      Number.isFinite(pose.vx) &&
      typeof pose.vz === 'number' &&
      Number.isFinite(pose.vz);
    if (hasVel && pose.moving) {
      const vx = Math.max(-6, Math.min(6, pose.vx!));
      const vz = Math.max(-6, Math.min(6, pose.vz!));
      this.peerVel.set(vx, 0, vz);
      this.peerSpeed =
        typeof pose.speed === 'number' && Number.isFinite(pose.speed)
          ? Math.max(0, Math.min(6, pose.speed))
          : Math.hypot(vx, vz);
    } else if (pose.moving && this.peerHasPose && !roomChanged && this.peerLastRecvMs > 0) {
      // Infer velocity for legacy senders that omit vx/vz
      const dtSec = Math.max(0.03, Math.min(0.4, (performance.now() - this.peerLastRecvMs) / 1000));
      const ivx = Math.max(-6, Math.min(6, (pose.x - prevPosX) / dtSec));
      const ivz = Math.max(-6, Math.min(6, (pose.z - prevPosZ) / dtSec));
      this.peerVel.set(ivx, 0, ivz);
      this.peerSpeed = Math.hypot(ivx, ivz);
    } else {
      this.peerVel.set(0, 0, 0);
      this.peerSpeed = 0;
    }

    this.peerLastRecvMs = performance.now();
    this.peerHasPose = true;

    if (this.peerAvatar) {
      if (shouldSnap) {
        this.peerAvatar.root.position.set(pose.x, 0, pose.z);
        this.peerAvatar.root.rotation.y = this.peerTargetYaw;
      }
      const topRaw = pose.carried.length > 0 ? pose.carried[pose.carried.length - 1] : null;
      const top = topRaw ? decodeCarriedKey(topRaw).productId : null;
      if (top !== this.peerLastCarriedTop) {
        this.peerLastCarriedTop = top;
        this.peerAvatar.setCarried(top);
      }
    }
  }

  private emitLocalPoseIfNeeded(dt: number, forceStop = false): void {
    if (!this.isCoop || !this.coopHooks) return;
    this.poseEmitAccum += dt;
    const now = performance.now();
    const x = Math.round(this.playerPos.x * 1000) / 1000;
    const y = Math.round(this.playerPos.y * 100) / 100;
    const z = Math.round(this.playerPos.z * 1000) / 1000;
    const yaw = Math.round(this.yaw * 1000) / 1000;
    const pitch = Math.round(this.pitch * 1000) / 1000;
    const moving = forceStop ? false : this.wasMovingLastFrame;
    const vx = moving ? Math.round(this.lastPlayerVx * 100) / 100 : 0;
    const vz = moving ? Math.round(this.lastPlayerVz * 100) / 100 : 0;
    const speed = moving ? Math.round(this.lastPlayerSpeed * 100) / 100 : 0;
    const carried = this.carried.map(encodeCarriedKey);
    const carriedKey = carried.join(',');

    const firstSend = this.lastSentPoseAt === 0;
    const stateTransition =
      forceStop ||
      firstSend ||
      moving !== this.lastSentPoseMoving ||
      this.location !== this.lastSentPoseLoc ||
      carriedKey !== this.lastSentPoseCarriedKey;

    let sharpTurn = false;
    if (moving && this.lastSentPoseMoving && this.poseEmitAccum >= 0.03) {
      const prevLen = Math.hypot(this.lastSentPoseVx, this.lastSentPoseVz);
      const curLen = Math.hypot(vx, vz);
      if (prevLen > 0.2 && curLen > 0.2) {
        const dot = (this.lastSentPoseVx * vx + this.lastSentPoseVz * vz) / (prevLen * curLen);
        if (dot < 0.72) sharpTurn = true;
      }
    }

    const posDelta = Math.hypot(x - this.lastSentPoseX, z - this.lastSentPoseZ);
    let yawDelta = Math.abs(yaw - this.lastSentPoseYaw);
    while (yawDelta > Math.PI) yawDelta = Math.abs(yawDelta - Math.PI * 2);
    const changed = posDelta > 0.008 || yawDelta > 0.015;
    const heartbeatDue = now - this.lastSentPoseAt >= 1250;

    if (!stateTransition && !sharpTurn) {
      if (this.poseEmitAccum < 0.05) return;
      if (!changed && !heartbeatDue) return;
    }

    this.poseEmitAccum = 0;
    this.lastSentPoseX = x;
    this.lastSentPoseZ = z;
    this.lastSentPoseYaw = yaw;
    this.lastSentPoseVx = vx;
    this.lastSentPoseVz = vz;
    this.lastSentPoseLoc = this.location;
    this.lastSentPoseMoving = moving;
    this.lastSentPoseCarriedKey = carriedKey;
    this.lastSentPoseAt = now;

    this.coopHooks.onSendPose({
      x,
      y,
      z,
      yaw,
      pitch,
      location: this.location,
      carried,
      moving,
      vx,
      vz,
      speed,
    });
  }

  applyServerState(state: SyncGameState): void {
    if (!this.isCoop) return;
    this.cashEarned = state.cashEarned;
    this.servedCount = state.servedCount;
    this.missedCount = state.missedCount;
    this.streak = state.streak;
    this.dayCount = state.dayCount;
    this.dayProgress = state.dayProgress;
    this.dayStartCash = state.dayStartCash;
    this.dayServed = state.dayServed;
    this.dayMissed = state.dayMissed;
    this.bestStreak = state.bestStreak;
    if (state.stock) {
      const nextStock: Record<string, number> = {};
      for (const [pid, qty] of Object.entries(state.stock)) {
        const pending = this.pendingStockPicks[pid] ?? 0;
        nextStock[pid] = Math.max(0, qty - pending);
      }
      this.stock = nextStock;
      this.syncShelfStockVisuals();
    }
    this.wholesaleSpent = state.wholesaleSpent ?? 0;
    this.delivery = state.delivery
      ? { ...state.delivery, items: { ...state.delivery.items } }
      : null;

    if (this.shopClosed !== state.shopClosed) {
      this.shopClosed = state.shopClosed;
      this.shutterTarget = state.shopClosed ? 1 : 0;
    }

    // Reconcile customers idempotently by ID
    const liveIds = new Set(state.customers.map((c) => c.id));
    for (let i = this.customers.length - 1; i >= 0; i--) {
      if (!liveIds.has(this.customers[i].id)) {
        this.scene.remove(this.customers[i].rig.root);
        disposeObject3D(this.customers[i].rig.root);
        this.customers.splice(i, 1);
      }
    }

    for (const sc of state.customers) {
      let existing = this.customers.find((c) => c.id === sc.id);
      if (!existing) {
        const arch = CUSTOMER_ARCHETYPES_BY_ID[sc.archId] || CUSTOMER_ARCHETYPES[0];
        const rig = createCustomerRig(arch);
        if (sc.phase === 'waiting' || sc.phase === 'paying') {
          const spot =
            this.shop.queueSpots[Math.min(sc.spotIndex, this.shop.queueSpots.length - 1)];
          rig.root.position.copy(spot);
        } else {
          rig.root.position.copy(this.shop.spawnPoint);
        }
        rig.root.visible = this.location === 'shop';
        this.scene.add(rig.root);
        existing = {
          id: sc.id,
          arch,
          rig,
          spotIndex: sc.spotIndex,
          phase: sc.phase,
          items: sc.items.map((it) => ({ ...it })),
          total: sc.total,
          paidAmount: sc.paidAmount,
          changeDue: sc.changeDue,
          maxPatience: sc.maxPatience,
          patience: sc.patience,
          greeting: sc.greeting,
          arrivedOnce: sc.phase !== 'entering',
          handRaisedOnce: sc.phase !== 'entering',
        };
        this.customers.push(existing);
      } else {
        existing.spotIndex = sc.spotIndex;
        existing.phase = sc.phase;
        existing.items = sc.items.map((it) => ({ ...it }));
        existing.patience = sc.patience;
        existing.maxPatience = sc.maxPatience;
        existing.total = sc.total;
        existing.paidAmount = sc.paidAmount;
        existing.changeDue = sc.changeDue;
      }
    }

    // Sync delivered tray items cleanly
    const trayKey = state.deliveredOrder.join(',');
    if (trayKey !== this.lastDeliveredKey) {
      this.lastDeliveredKey = trayKey;
      this.clearDeliveredTray();
      state.deliveredOrder.forEach((rawKey, idx) => {
        const decoded = decodeCarriedKey(rawKey);
        if (PRODUCTS_BY_ID[decoded.productId]) {
          this.addDeliveredMeshToTray(decoded.productId, idx, decoded.weightKg);
        }
      });
    }

    // Sync payment bill visibility on counter
    const active = this.getActiveCustomer();
    if (active && active.phase === 'paying') {
      if (!this.paymentActive || this.paymentCustomerId !== active.id) {
        this.paymentCustomerId = active.id;
        this.showPaymentBill(active.paidAmount, Math.abs(active.changeDue) < 0.01);
      }
    } else if (this.paymentActive) {
      this.paymentCustomerId = null;
      this.clearPaymentBill();
      if (this.mode === 'drawer') {
        this.closeDrawer();
      }
    }

    // Sync 30-second in-bed sleep, morning alarm clock & garage state across both players
    if (state.sleepOpen && !this.lastSleepOpen) {
      this.lastSleepOpen = true;
      this.sleepWakeAt = state.sleepWakeAt;
      this.alarmRinging = state.alarmRinging;
      this.lastSleepAlarmRinging = state.alarmRinging;
      if (document.pointerLockElement) document.exitPointerLock?.();
      const home = this.ensureHomeLoaded(this.getMyDefaultHomeRoom());
      this.location = 'home';
      this.playerPos.copy(home.bedSleepPos);
      this.yaw = -1.52;
      this.pitch = -0.14;
      this.mode = 'sleep';
      this.currentTarget = null;
      this.syncActiveArea();
      this.updateCameraTransform(false);
      this.cb.onFadeChange?.(0);
      this.cb.onModeChange?.(this.mode);
      this.emitDaySummary();
    } else if (state.sleepOpen && this.lastSleepOpen) {
      const wakeChanged = this.sleepWakeAt !== state.sleepWakeAt;
      this.sleepWakeAt = state.sleepWakeAt;
      if (wakeChanged) this.emitDaySummary();
    } else if (!state.sleepOpen && this.lastSleepOpen) {
      // Waking up after 30s into next morning: stay in each player's own bedroom beside their ringing alarm clock
      this.lastSleepOpen = false;
      if (this.alarmTimeoutId !== null) {
        window.clearTimeout(this.alarmTimeoutId);
        this.alarmTimeoutId = null;
      }
      this.sleepWakeAt = null;
      this.alarmRinging = state.alarmRinging;
      this.lastSleepAlarmRinging = state.alarmRinging;
      const home = this.ensureHomeLoaded(this.getMyDefaultHomeRoom());
      this.location = 'home';
      this.playerPos.copy(home.wakeStandPos);
      this.yaw = home.wakeYaw;
      this.pitch = home.wakePitch;
      this.carried = [];
      this.pendingStockPicks = {};
      this.refreshHandMesh();
      this.shutterProgress = state.shopClosed ? 1 : 0;
      this.shutterTarget = state.shopClosed ? 1 : 0;
      this.updateShutterVisual(0);
      this.syncActiveArea();
      this.updateCameraTransform(false);
      this.cb.onDaySummary?.(null);
      this.mode = 'playing';
      this.cb.onModeChange?.(this.mode);
      this.transition = { phase: 'in', alpha: 0.75, onMid: null };
      this.cb.onFadeChange?.(0.75);
      if (state.alarmRinging && !shopAudio.isAlarmRinging()) {
        shopAudio.startAlarmClock();
      }
    } else if (state.alarmRinging !== this.lastSleepAlarmRinging) {
      this.alarmRinging = state.alarmRinging;
      this.lastSleepAlarmRinging = state.alarmRinging;
      if (state.alarmRinging && !shopAudio.isAlarmRinging()) {
        shopAudio.startAlarmClock();
      } else if (!state.alarmRinging && shopAudio.isAlarmRinging()) {
        shopAudio.stopAlarmClock();
      }
    }

    if (this.mode === 'drawer') {
      this.emitDrawerState();
    }
    this.emitHUD();
  }

  handleDeliverAck(ok: boolean, accepted: string[]): void {
    if (!ok || accepted.length === 0) return;
    for (const rawKey of accepted) {
      const dec = decodeCarriedKey(rawKey);
      const idx = this.carried.findIndex(
        (c) =>
          c.productId === dec.productId &&
          (dec.weightKg === undefined || Math.abs((c.weightKg ?? 0) - dec.weightKg) < 0.01),
      );
      if (idx !== -1) this.carried.splice(idx, 1);
    }
    this.refreshHandMesh();
    this.emitHUD();
  }

  handlePickStockAck(ok: boolean, productId: string): void {
    if (this.pendingStockPicks[productId] && this.pendingStockPicks[productId] > 0) {
      this.pendingStockPicks[productId]--;
      if (this.pendingStockPicks[productId] <= 0) {
        delete this.pendingStockPicks[productId];
      }
    }
    if (!ok && productId) {
      for (let i = this.carried.length - 1; i >= 0; i--) {
        if (this.carried[i].productId === productId) {
          this.carried.splice(i, 1);
          this.refreshHandMesh();
          break;
        }
      }
      const prod = PRODUCTS_BY_ID[productId];
      shopAudio.playWrongItem();
      if (prod) {
        this.cb.onToast?.(`سالات ${prod.arabic}! صاحبك خدا آخر وحدة.`, 'warn');
      }
      this.emitHUD();
    }
  }

  handleRoomRestarted(): void {
    this.clearSleepAlarm();
    this.carried = [];
    this.pendingStockPicks = {};
    this.paymentCustomerId = null;
    this.lastDeliveredKey = '';
    this.lastSleepOpen = false;
    this.refreshHandMesh();
    this.clearDeliveredTray();
    this.clearPaymentBill();
    this.delivery = null;
    this.deliveryVan.reset();
    this.shopClosed = false;
    this.shutterProgress = 0;
    this.shutterTarget = 0;
    this.updateShutterVisual(0);
    this.location = 'shop';
    this.playerPos.set(this.isHostPlayer ? -0.35 : 0.65, 1.62, -0.15);
    this.savedShopPos.copy(this.playerPos);
    this.savedShopYaw = 0;
    this.yaw = 0;
    this.pitch = -0.06;
    this.currentTarget = null;
    this.mode = 'playing';
    this.transition = { phase: 'idle', alpha: 0, onMid: null };
    this.cb.onFadeChange?.(0);
    this.cb.onDaySummary?.(null);
    this.syncActiveArea();
    this.updateCameraTransform(false);
    this.cb.onModeChange?.(this.mode);
    this.emitHUD();
  }

  handleDrawerResult(res: { ok: boolean; close?: boolean; feedback?: string }): void {
    if (res.close) {
      this.closeDrawer();
      return;
    }
    if (!res.ok && res.feedback) {
      this.drawerFeedback = res.feedback;
      this.emitDrawerState();
    }
  }

  private emitShopParticleAt(
    kind: 'cash' | 'handover' | 'restock' | 'shutter' | 'wrong' | 'morning',
  ): void {
    if (kind === 'cash') {
      this.shop.paymentBillGroup.getWorldPosition(this._particlePos);
      this.particles.emitCashBurst(this._particlePos.x, this._particlePos.y + 0.06, this._particlePos.z);
    } else if (kind === 'handover') {
      this.shop.deliveredAnchor.getWorldPosition(this._particlePos);
      this.particles.emitHandoverSparkle(this._particlePos.x, this._particlePos.y + 0.08, this._particlePos.z);
    } else if (kind === 'restock') {
      this.deliveryVan.crateStack.getWorldPosition(this._particlePos);
      this.particles.emitRestockDust(this._particlePos.x, this._particlePos.y + 0.45, this._particlePos.z);
    } else if (kind === 'shutter') {
      this.shop.shutterLip.getWorldPosition(this._particlePos);
      this.particles.emitShutterDust(this._particlePos.x, 0.08, this._particlePos.z);
    } else if (kind === 'wrong') {
      this.shop.paymentBillGroup.getWorldPosition(this._particlePos);
      this.particles.emitWrongPuff(this._particlePos.x, this._particlePos.y + 0.14, this._particlePos.z);
    } else if (kind === 'morning') {
      const home = this.getActiveHome();
      const target = this.location === 'home' && home ? home.bedSleepPos : this.playerPos;
      this.particles.emitMorningGlow(target.x, target.y + 0.3, target.z);
    }
  }

  playRemoteSound(sound: string): void {
    if (sound === 'doorbell') shopAudio.playDoorBell();
    else if (sound === 'handover') {
      shopAudio.playHandoverOk();
      if (this.location === 'shop') this.emitShopParticleAt('handover');
    } else if (sound === 'bill') shopAudio.playBill();
    else if (sound === 'coin') shopAudio.playCoin();
    else if (sound === 'register') {
      shopAudio.playCashRegister();
      if (this.location === 'shop') this.emitShopParticleAt('cash');
    } else if (sound === 'wrong') {
      shopAudio.playWrongItem();
      if (this.location === 'shop') this.emitShopParticleAt('wrong');
    } else if (sound === 'angry') shopAudio.playAngryLeave();
    else if (sound === 'shutter_close') {
      shopAudio.playShutterClose();
      if (this.location === 'shop') this.emitShopParticleAt('shutter');
    } else if (sound === 'shutter_open') {
      shopAudio.playShutterOpen();
      if (this.location === 'shop') this.emitShopParticleAt('shutter');
    } else if (sound === 'sleep') shopAudio.playSleepLullaby();
    else if (sound === 'alarm') {
      this.alarmRinging = true;
      this.lastSleepAlarmRinging = true;
      shopAudio.startAlarmClock();
      this.emitHUD();
    } else if (sound === 'alarm_click') {
      shopAudio.stopAlarmClock();
      shopAudio.playAlarmButtonClick();
      shopAudio.playMorningChime();
      this.alarmRinging = false;
      this.lastSleepAlarmRinging = false;
      this.emitShopParticleAt('morning');
      this.emitHUD();
    } else if (sound === 'morning') {
      this.clearSleepAlarm();
      shopAudio.playMorningChime();
      this.emitShopParticleAt('morning');
    } else if (sound === 'phone_connect') {
      shopAudio.playPhoneConnect();
    } else if (sound === 'van_horn') {
      shopAudio.playVanHorn();
    } else if (sound === 'restock') {
      shopAudio.playRestockCrates();
      if (this.location === 'shop') this.emitShopParticleAt('restock');
    }
  }

  setPaused(paused: boolean): void {
    this.mode = paused ? 'paused' : 'playing';
    if (paused && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.cb.onModeChange?.(this.mode);
  }

  resumeFromPause(): void {
    this.setPaused(false);
  }

  toggleMute(): boolean {
    shopAudio.unlock();
    const muted = shopAudio.toggleMute();
    this.cb.onMuteChanged?.(muted);
    return muted;
  }

  setVirtualKey(code: string, down: boolean): void {
    this.keys[code] = down;
  }

  setAnalogMove(x: number, y: number): void {
    this.analogMove.x = Math.max(-1, Math.min(1, x));
    this.analogMove.y = Math.max(-1, Math.min(1, y));
  }

  nudgeLook(dx: number, dy: number): void {
    this.yaw -= dx * 0.005;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.004, -0.78, 0.72);
  }

  private pickArchetype(): CustomerArch {
    const pool = CUSTOMER_ARCHETYPES.filter((a) => a.id !== this.lastArchetypeId);
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.lastArchetypeId = chosen.id;
    return chosen;
  }

  private spawnCustomer(): void {
    const queued = this.getQueuedCustomers();
    if (queued.length >= this.shop.queueSpots.length) return;

    const arch = this.pickArchetype();
    const rig = createCustomerRig(arch);
    rig.root.position.copy(this.shop.spawnPoint);
    rig.root.visible = this.location === 'shop';
    this.scene.add(rig.root);

    const desiredCount =
      this.servedCount < 3 ? 2 : Math.random() < 0.35 ? 3 : Math.random() < 0.75 ? 2 : 1;
    const itemCount = Math.max(1, Math.min(desiredCount, arch.prefs.length));
    const items: { productId: string; delivered: boolean; weightKg?: number }[] = [...arch.prefs]
      .sort(() => Math.random() - 0.5)
      .slice(0, itemCount)
      .map((productId) => {
        const prod = PRODUCTS_BY_ID[productId];
        if (prod?.isWeighted) {
          const choices = [1, 2, 3];
          const weightKg = choices[Math.floor(Math.random() * choices.length)];
          return { productId, delivered: false, weightKg };
        }
        return { productId, delivered: false };
      });

    const total = items.reduce(
      (sum, it) => sum + PRODUCTS_BY_ID[it.productId].price * (it.weightKg ?? 1),
      0,
    );
    const candidates = arch.payPref.filter((v) => v >= total);
    let paidAmount =
      candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : Math.ceil(total / 10) * 10;
    if (paidAmount < total) paidAmount = Math.ceil(total / 20) * 20;
    if (total <= 10 && Math.random() < 0.28) paidAmount = total;
    if (paidAmount === total && Math.random() < 0.42) {
      paidAmount = total < 20 ? 20 : total < 50 ? 50 : total < 100 ? 100 : 200;
    }

    const greeting = arch.greetings[Math.floor(Math.random() * arch.greetings.length)];
    const spotIndex = queued.length;
    const maxPatience = arch.patience + (spotIndex > 0 ? 18 : 0);

    const raiseHandOnEntry = spotIndex === 0 && this.location === 'shop';
    const customer: CustomerEntity = {
      id: this.customerIdSeq++,
      arch,
      rig,
      spotIndex,
      phase: 'entering',
      items,
      total,
      paidAmount,
      changeDue: Math.round((paidAmount - total) * 100) / 100,
      maxPatience,
      patience: maxPatience,
      greeting,
      arrivedOnce: false,
      handRaisedOnce: raiseHandOnEntry,
    };

    this.customers.push(customer);
    shopAudio.playDoorBell();
    if (raiseHandOnEntry) {
      rig.triggerRequestHand();
    }
  }

  private getQueuedCustomers(): CustomerEntity[] {
    return this.customers
      .filter((c) => c.phase === 'entering' || c.phase === 'waiting' || c.phase === 'paying')
      .sort((a, b) => a.spotIndex - b.spotIndex);
  }

  private getActiveCustomer(): CustomerEntity | null {
    return (
      this.customers.find(
        (c) => c.spotIndex === 0 && (c.phase === 'waiting' || c.phase === 'paying'),
      ) || null
    );
  }

  private reassignQueueSpots(): void {
    const queued = this.getQueuedCustomers();
    queued.forEach((c, idx) => {
      const wasFront = c.spotIndex === 0;
      c.spotIndex = idx;
      if (!this.isCoop && idx === 0 && !wasFront && this.location === 'shop' && !c.handRaisedOnce) {
        c.handRaisedOnce = true;
        c.rig.triggerRequestHand();
      }
    });
  }

  private updateCustomers(dt: number): void {
    if (!this.isCoop) {
      const canSpawn = this.dayProgress < 0.72 && !this.shopClosed;
      if (canSpawn && this.getQueuedCustomers().length < 4) {
        this.nextSpawnTimer -= dt;
        if (this.nextSpawnTimer <= 0) {
          this.spawnCustomer();
          const baseDelay = Math.max(6.2, 11.2 - this.servedCount * 0.25);
          this.nextSpawnTimer = baseDelay + Math.random() * 2.5;
        }
      }
    }

    const toRemove: CustomerEntity[] = [];

    for (const c of this.customers) {
      const pos = c.rig.root.position;
      if (c.phase === 'entering' || c.phase === 'waiting' || c.phase === 'paying') {
        const spot = this.shop.queueSpots[Math.min(c.spotIndex, this.shop.queueSpots.length - 1)];
        const needsDoorway = spot.z > -3.95 && pos.z < -4.05 && Math.abs(pos.x) > 1.35;
        if (needsDoorway) {
          this._move.set(THREE.MathUtils.clamp(spot.x, -1.0, 1.0), 0, -3.95);
          this._dir.copy(this._move).sub(pos).normalize();
          pos.addScaledVector(this._dir, 1.95 * dt);
          const targetRot = Math.atan2(this._dir.x, this._dir.z);
          c.rig.root.rotation.y = this.lerpAngle(c.rig.root.rotation.y, targetRot, dt * 8);
          c.rig.updateAnimation(dt, this.elapsed, 'walking');
          continue;
        }
        const dist = pos.distanceTo(spot);
        if (dist > 0.08) {
          this._dir.copy(spot).sub(pos).normalize();
          pos.addScaledVector(this._dir, Math.min(dist, 1.95 * dt));
          const targetRot = Math.atan2(this._dir.x, this._dir.z);
          c.rig.root.rotation.y = this.lerpAngle(c.rig.root.rotation.y, targetRot, dt * 8);
          c.rig.updateAnimation(dt, this.elapsed, 'walking');
        } else {
          if (!this.isCoop && c.phase === 'entering') {
            c.phase = 'waiting';
            c.arrivedOnce = true;
            if (c.spotIndex === 0 && !c.handRaisedOnce && this.location === 'shop') {
              c.handRaisedOnce = true;
              c.rig.triggerRequestHand();
            }
          }
          const faceRot = Math.atan2(this.playerPos.x - pos.x, this.playerPos.z - pos.z);
          c.rig.root.rotation.y = this.lerpAngle(c.rig.root.rotation.y, faceRot, dt * 5);

          if (!this.isCoop) {
            const decayMult = c.spotIndex === 0 ? 1 : 0.42;
            c.patience = Math.max(0, c.patience - dt * decayMult);
          }
          const ratio = c.patience / c.maxPatience;
          if (!this.isCoop && c.spotIndex === 0 && c.phase === 'waiting' && this.location === 'shop' && !c.handRaisedOnce) {
            c.handRaisedOnce = true;
            c.rig.triggerRequestHand();
          }
          c.rig.updateAnimation(
            dt,
            this.elapsed,
            c.phase === 'paying' ? 'paying' : ratio < 0.35 ? 'impatient' : 'waiting',
          );
          if (!this.isCoop && c.patience <= 0) {
            this.customerLeaveAngry(c);
          }
        }
      } else if (c.phase === 'leaving_happy' || c.phase === 'leaving_angry') {
        const exit = this.shop.exitPoint;
        const speed = c.phase === 'leaving_angry' ? 2.8 : 2.1;
        // Route leaving customers straight out through the doorway before walking down the street
        const needsExitDoor = pos.z > -4.25 && Math.abs(pos.x) <= 1.9;
        const target = needsExitDoor
          ? this._move.set(THREE.MathUtils.clamp(pos.x, -0.9, 0.9), 0, -4.55)
          : exit;
        const dist = pos.distanceTo(exit);
        if (dist > 0.22) {
          this._dir.copy(target).sub(pos).normalize();
          pos.addScaledVector(this._dir, speed * dt);
          const targetRot = Math.atan2(this._dir.x, this._dir.z);
          c.rig.root.rotation.y = this.lerpAngle(c.rig.root.rotation.y, targetRot, dt * 8);
          c.rig.updateAnimation(
            dt,
            this.elapsed,
            c.phase === 'leaving_angry' ? 'angry' : 'happy',
          );
        } else {
          toRemove.push(c);
        }
      }
    }

    if (toRemove.length > 0) {
      for (const c of toRemove) {
        this.scene.remove(c.rig.root);
        disposeObject3D(c.rig.root);
      }
      this.customers = this.customers.filter((c) => !toRemove.includes(c));
    }
  }

  private customerLeaveAngry(c: CustomerEntity): void {
    c.phase = 'leaving_angry';
    const wasFront = c.spotIndex === 0;
    c.spotIndex = 99;
    this.missedCount++;
    this.dayMissed++;
    this.streak = 0;
    const line = c.arch.angryLines[Math.floor(Math.random() * c.arch.angryLines.length)];
    shopAudio.playAngryLeave();
    this.cb.onToast?.(`${c.arch.name}: "${line}"`, 'warn');
    if (wasFront) {
      this.clearDeliveredTray();
      this.clearPaymentBill();
      if (this.mode === 'drawer') {
        this.closeDrawer();
      }
    }
    this.reassignQueueSpots();
    this.emitHUD();
  }

  private updateTargetRaycast(): void {
    if (this.transition.phase !== 'idle') {
      this.currentTarget = null;
      return;
    }
    this.raycaster.setFromCamera(this.centerNDC, this.camera);
    let activeTargets: THREE.Object3D[];
    const activeHome = this.getActiveHome();
    if (this.location === 'home' && activeHome) {
      this._rayTargets.length = 0;
      const items = activeHome.interactables;
      for (let i = 0; i < items.length; i++) {
        const obj = items[i];
        if (obj === activeHome.alarmHit && !this.alarmRinging) continue;
        this._rayTargets.push(obj);
      }
      activeTargets = this._rayTargets;
    } else {
      this._rayTargets.length = 0;
      const items = this.shop.interactables;
      for (let i = 0; i < items.length; i++) {
        const obj = items[i];
        if (obj === this.shop.paymentHit && !this.paymentActive) continue;
        if (obj === this.shop.shutterClosedHit && !this.shopClosed) continue;
        this._rayTargets.push(obj);
      }
      if (this.deliveryVan.crateHit.visible) {
        this._rayTargets.push(this.deliveryVan.crateHit);
      }
      activeTargets = this._rayTargets;
    }
    const hits = this.raycaster.intersectObjects(activeTargets, false);
    if (hits.length > 0 && hits[0].distance < 4.2) {
      const hitData = hits[0].object.userData as TargetUserData;
      if (hitData.interactType === 'register' || hitData.interactType === 'payment') {
        const active = this.getActiveCustomer();
        if (active && active.phase === 'paying' && Math.abs(active.changeDue) < 0.01) {
          this.currentTarget = {
            ...hitData,
            label: 'خد الفلوس (بالضبط)',
          };
        } else {
          this.currentTarget = hitData;
        }
      } else if (hitData.interactType === 'scale') {
        const hasFruit = this.carried.some((c) => PRODUCTS_BY_ID[c.productId]?.isWeighted);
        this.currentTarget = {
          ...hitData,
          label: hasFruit ? 'الميزان — عبر الديسير' : 'الميزان (جيب الديسير الأول)',
        };
      } else if (hitData.interactType === 'product' && hitData.productId) {
        const prod = PRODUCTS_BY_ID[hitData.productId];
        const qty = this.stock[hitData.productId] ?? 0;
        const unitLabel = prod.isWeighted ? 'درهم/كغ' : 'درهم';
        this.currentTarget = {
          ...hitData,
          label:
            qty <= 0
              ? `${prod.arabic} — سالا! عيط لمول السلعة [T]`
              : `${prod.arabic} — ${prod.price} ${unitLabel} (${qty}/${prod.maxStock})`,
        };
      } else {
        this.currentTarget = hitData;
      }
    } else {
      this.currentTarget = null;
    }
  }

  interact(): void {
    if (this.mode !== 'playing' || !this.currentTarget || this.transition.phase !== 'idle') return;
    const { interactType, productId } = this.currentTarget;

    if (interactType === 'product' && productId) {
      const prod = PRODUCTS_BY_ID[productId];
      const available = this.stock[productId] ?? 0;
      if (available <= 0) {
        shopAudio.playWrongItem();
        this.cb.onToast?.(`سالات ${prod.arabic}! جبد التيليفون [T] وعيط لمول السلعة.`, 'warn');
        return;
      }
      if (this.carried.length >= 3) {
        this.cb.onToast?.('يديك عامرين! (3/3) حطهم فالكونتوار.', 'warn');
        shopAudio.playWrongItem();
        return;
      }
      this.carried.push(prod.isWeighted ? { productId, weightKg: 0 } : { productId });
      this.stock[productId] = Math.max(0, available - 1);
      if (this.isCoop && this.coopHooks) {
        this.pendingStockPicks[productId] = (this.pendingStockPicks[productId] ?? 0) + 1;
        this.coopHooks.onPickStock(productId);
      }
      this.syncShelfStockVisuals();
      shopAudio.playPickup();
      this.camera.getWorldDirection(this._particlePos);
      this.particles.emitPickupPop(
        this.playerPos.x + this._particlePos.x * 0.9,
        this.playerPos.y + this._particlePos.y * 0.9,
        this.playerPos.z + this._particlePos.z * 0.9,
      );
      this.refreshHandMesh();
      if (this.stock[productId] === 0) {
        this.cb.onToast?.(`⚠️ خديتي آخر ${prod.arabic}! عيط لمول السلعة [T] باش يعمر الرف.`, 'warn');
      } else if (prod.isWeighted) {
        this.cb.onToast?.(`خديتي ${prod.arabic} — حطو فوق الميزان باش تعبرو!`, 'info');
      } else if (this.stock[productId] <= 2) {
        this.cb.onToast?.(`خديتي ${prod.arabic} (بقى غير ${this.stock[productId]} فالرف!)`, 'info');
      } else {
        this.cb.onToast?.(`خديتي ${prod.arabic}`, 'info');
      }
      this.emitHUD();
    } else if (interactType === 'scale') {
      this.openScale();
    } else if (interactType === 'counter') {
      this.tryDeliverToCounter();
    } else if (interactType === 'register' || interactType === 'payment') {
      this.tryOpenDrawer();
    } else if (interactType === 'delivery') {
      this.unloadDelivery();
    } else if (interactType === 'shutter') {
      this.toggleShutter();
    } else if (interactType === 'home_door') {
      this.tryEnterHome();
    } else if (interactType === 'shop_door') {
      this.returnToShop();
    } else if (interactType === 'bed') {
      this.goToSleep();
    } else if (interactType === 'alarm_clock') {
      this.stopAlarmClock();
    } else if (interactType === 'friend_room_door') {
      this.switchBedroom();
    }
  }

  private isNightReadyToClose(): boolean {
    return this.dayProgress >= 0.72 && this.getQueuedCustomers().length === 0;
  }

  private toggleShutter(): void {
    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onToggleShutter();
      return;
    }
    if (!this.shopClosed) {
      if (this.dayProgress < 0.72) {
        shopAudio.playWrongItem();
        this.cb.onToast?.('مازال النهار! تسنى حتى يوصل الليل 🌙 باش تسد الحانوت.', 'warn');
        return;
      }
      if (this.getQueuedCustomers().length > 0) {
        shopAudio.playWrongItem();
        this.cb.onToast?.('باقين الكليان فالصف! سالي معاهم بعدا.', 'warn');
        return;
      }
      this.shopClosed = true;
      this.shutterTarget = 1;
      shopAudio.playShutterClose();
      this.emitShopParticleAt('shutter');
      this.cb.onToast?.('سديتي الريدو! سير لباب الدار على ليسر باش تنعس.', 'good');
      this.emitHUD();
    } else {
      if (this.alarmRinging) {
        shopAudio.playWrongItem();
        this.cb.onToast?.('طفي المكانة لي جنب الناموسية بعدا!', 'warn');
        return;
      }
      this.shopClosed = false;
      this.shutterTarget = 0;
      this.nextSpawnTimer = 1.8;
      shopAudio.playShutterOpen();
      this.emitShopParticleAt('shutter');
      this.cb.onToast?.('🔓 فتحتي الكاراج! دابا غادي يبداو يجيو الكليان.', 'good');
      this.emitHUD();
    }
  }

  private tryEnterHome(): void {
    if (!this.shopClosed) {
      shopAudio.playWrongItem();
      if (this.dayProgress < 0.72) {
        this.cb.onToast?.('مازال الخدمة! تسنى حتى يوصل الليل 🌙.', 'warn');
      } else {
        this.cb.onToast?.('سد الحانوت بعدا (الريدو) عاد سير تنعس فالدار!', 'warn');
      }
      return;
    }
    this.savedShopPos.copy(this.playerPos);
    this.savedShopYaw = this.yaw;
    shopAudio.playDoorWood();
    this.startTransition(() => {
      const targetRoom = this.getMyDefaultHomeRoom();
      const home = this.ensureHomeLoaded(targetRoom);
      this.location = 'home';
      this.playerPos.copy(home.spawnPoint);
      this.yaw = home.spawnYaw;
      this.pitch = -0.05;
      this.currentTarget = null;
      this.syncActiveArea();
      this.updateCameraTransform(false);
      this.emitHUD();
      this.cb.onToast?.(
        targetRoom === 2
          ? 'مرحبا بك فبيتك الثاني! قصد الناموسية باش تنعس.'
          : 'مرحبا بك فالدار! قصد الناموسية باش تنعس.',
        'info',
      );
    });
  }

  private switchBedroom(): void {
    shopAudio.playDoorWood();
    this.startTransition(() => {
      const nextRoom: 1 | 2 = this.activeHomeRoom === 1 ? 2 : 1;
      const home = this.ensureHomeLoaded(nextRoom);
      this.location = 'home';
      // Spawn cleanly inside the bedroom facing inward from the connecting west door
      this.playerPos.set(home.originX - 1.55, 1.62, 0.95);
      this.yaw = -Math.PI / 2;
      this.pitch = -0.04;
      this.currentTarget = null;
      this.syncActiveArea();
      this.updateCameraTransform(false);
      this.emitHUD();
    });
  }

  private returnToShop(): void {
    if (this.alarmRinging) {
      shopAudio.playWrongItem();
      this.cb.onToast?.('⏰ طفي المكانة لي جنب الناموسية بعدا عاد خرج للحانوت!', 'warn');
      return;
    }
    shopAudio.playDoorWood();
    this.startTransition(() => {
      this.location = 'shop';
      this.playerPos.copy(this.savedShopPos);
      this.yaw = this.savedShopYaw;
      this.pitch = -0.06;
      this.currentTarget = null;
      this.syncActiveArea();
      this.updateCameraTransform(false);
      if (this.shopClosed && this.dayProgress < 0.48) {
        this.cb.onToast?.('خرجتي للحانوت! فتح الكاراج (الريدو) باش يجيو الكليان.', 'info');
      }
      this.emitHUD();
    });
  }

  private emitDaySummary(): void {
    this.cb.onDaySummary?.({
      dayCount: this.dayCount,
      dayRevenue: Math.round((this.cashEarned - this.dayStartCash) * 100) / 100,
      dayServed: this.dayServed,
      dayMissed: this.dayMissed,
      totalCash: this.cashEarned,
      bestStreak: this.bestStreak,
      sleepWakeAt: this.sleepWakeAt,
      alarmRinging: this.alarmRinging,
    });
  }

  private clearSleepAlarm(): void {
    if (this.alarmTimeoutId !== null) {
      window.clearTimeout(this.alarmTimeoutId);
      this.alarmTimeoutId = null;
    }
    this.sleepWakeAt = null;
    this.alarmRinging = false;
    this.lastSleepAlarmRinging = false;
    shopAudio.stopAlarmClock();
  }

  stopAlarmClock(): void {
    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onStopAlarm();
      return;
    }
    if (!this.alarmRinging) return;
    shopAudio.stopAlarmClock();
    shopAudio.playAlarmButtonClick();
    shopAudio.playMorningChime();
    this.alarmRinging = false;
    this.lastSleepAlarmRinging = false;
    this.currentTarget = null;
    this.cb.onToast?.('طفيتي المكانة! دابا حل باب الدار وخرج تفتح الكاراج.', 'good');
    this.emitHUD();
  }

  ensureAlarmTriggered(): void {
    if (this.isCoop) return;
    if (this.mode !== 'sleep') return;
    if (this.sleepWakeAt === null || Date.now() < this.sleepWakeAt) return;
    if (this.alarmTimeoutId !== null) {
      window.clearTimeout(this.alarmTimeoutId);
      this.alarmTimeoutId = null;
    }

    // Advance cleanly to next morning while keeping the garage/shutter CLOSED until player opens it
    this.dayCount++;
    this.dayProgress = 0.1;
    this.dayStartCash = this.cashEarned;
    this.dayServed = 0;
    this.dayMissed = 0;
    this.bestStreak = 0;
    this.nightNotified = false;
    this.shopClosed = true;
    this.shutterProgress = 1;
    this.shutterTarget = 1;
    this.updateShutterVisual(0);

    for (const c of this.customers) {
      this.scene.remove(c.rig.root);
      disposeObject3D(c.rig.root);
    }
    this.customers = [];
    this.carried = [];
    this.refreshHandMesh();
    this.clearDeliveredTray();
    this.clearPaymentBill();

    this.sleepWakeAt = null;
    this.alarmRinging = true;
    this.lastSleepAlarmRinging = true;

    const home = this.ensureHomeLoaded(this.getMyDefaultHomeRoom());
    this.location = 'home';
    this.playerPos.copy(home.wakeStandPos);
    this.yaw = home.wakeYaw;
    this.pitch = home.wakePitch;
    this.currentTarget = null;
    this.syncActiveArea();
    this.updateCameraTransform(false);

    this.mode = 'playing';
    this.cb.onDaySummary?.(null);
    this.cb.onModeChange?.(this.mode);
    this.transition = { phase: 'in', alpha: 0.72, onMid: null };
    this.cb.onFadeChange?.(0.72);
    shopAudio.startAlarmClock();
    this.cb.onToast?.('⏰ صباح الخير! المكانة كترن! طفيها [E] وخرج تفتح الكاراج.', 'warn');
    this.emitHUD();
  }

  previewAlarmRing(): void {
    shopAudio.previewAlarmClock();
  }

  stopAlarmRing(): void {
    shopAudio.stopAlarmClock();
  }

  private goToSleep(): void {
    if (this.mode !== 'playing' || this.transition.phase !== 'idle') return;
    if (this.alarmRinging) {
      shopAudio.playWrongItem();
      this.cb.onToast?.('طفي المكانة لي جنب الناموسية بعدا!', 'warn');
      return;
    }
    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onSleep();
      return;
    }
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    shopAudio.playSleepLullaby();
    this.keys = {};
    this.transition.phase = 'out';
    this.transition.alpha = 0;
    this.transition.onMid = () => {
      this.clearSleepAlarm();
      const home = this.ensureHomeLoaded(this.getMyDefaultHomeRoom());
      this.location = 'home';
      this.playerPos.copy(home.bedSleepPos);
      this.yaw = -1.52;
      this.pitch = -0.14;
      this.syncActiveArea();
      this.updateCameraTransform(false);
      this.sleepWakeAt = Date.now() + SLEEP_DURATION_MS;
      this.alarmTimeoutId = window.setTimeout(() => {
        this.alarmTimeoutId = null;
        this.ensureAlarmTriggered();
      }, SLEEP_DURATION_MS);
      this.mode = 'sleep';
      this.currentTarget = null;
      this.cb.onModeChange?.(this.mode);
      this.emitDaySummary();
      this.cb.onToast?.('😴 راك ناعس... المكانة غادي تفيقك بعد 30 ثانية.', 'info');
    };
  }

  startNextDay(): void {
    this.clearSleepAlarm();
    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onNextDay();
      return;
    }
    shopAudio.unlock();
    shopAudio.playMorningChime();

    this.dayCount++;
    this.dayProgress = 0.1;
    this.dayStartCash = this.cashEarned;
    this.dayServed = 0;
    this.dayMissed = 0;
    this.bestStreak = 0;
    this.nightNotified = false;
    this.shopClosed = false;
    this.shutterTarget = 0;
    this.shutterProgress = 0.88;
    this.updateShutterVisual(this.shutterProgress);

    for (const c of this.customers) {
      this.scene.remove(c.rig.root);
      disposeObject3D(c.rig.root);
    }
    this.customers = [];
    this.carried = [];
    this.refreshHandMesh();
    this.clearDeliveredTray();
    this.clearPaymentBill();

    this.location = 'shop';
    this.playerPos.set(-0.3, 1.62, -0.15);
    this.yaw = 0;
    this.pitch = -0.06;
    this.nextSpawnTimer = 2.0;
    this.currentTarget = null;
    this.syncActiveArea();
    this.updateCameraTransform(false);

    this.mode = 'playing';
    this.cb.onDaySummary?.(null);
    this.cb.onModeChange?.(this.mode);

    this.transition.phase = 'in';
    this.transition.alpha = 1;
    this.transition.onMid = null;
    this.cb.onFadeChange?.(1);
    this.cb.onToast?.(`☀️ صباح الخير! بدا نهار ${this.dayCount} — الحانوت كيتفتح!`, 'good');
    this.emitHUD();
  }

  private startTransition(onMid: () => void): void {
    if (this.transition.phase !== 'idle') return;
    this.keys = {};
    this.transition.phase = 'out';
    this.transition.alpha = 0;
    this.transition.onMid = onMid;
  }

  private updateTransition(dt: number): void {
    if (this.transition.phase === 'idle') return;
    const speed = 2.6;
    if (this.transition.phase === 'out') {
      this.transition.alpha = Math.min(1, this.transition.alpha + dt * speed);
      this.cb.onFadeChange?.(this.transition.alpha);
      if (this.transition.alpha >= 1) {
        const cb = this.transition.onMid;
        this.transition.onMid = null;
        if (cb) cb();
        // Always fade smoothly back in (including onto the in-bed sleeping POV)
        this.transition.phase = 'in';
      }
    } else if (this.transition.phase === 'in') {
      this.transition.alpha = Math.max(0, this.transition.alpha - dt * speed);
      this.cb.onFadeChange?.(this.transition.alpha);
      if (this.transition.alpha <= 0) {
        this.transition.phase = 'idle';
      }
    }
  }

  private updateShutterVisual(dt: number): void {
    if (dt > 0 && Math.abs(this.shutterProgress - this.shutterTarget) > 0.0005) {
      const rate = 1.15 * dt;
      if (this.shutterProgress < this.shutterTarget) {
        this.shutterProgress = Math.min(this.shutterTarget, this.shutterProgress + rate);
      } else {
        this.shutterProgress = Math.max(this.shutterTarget, this.shutterProgress - rate);
      }
    }

    const p = this.shutterProgress;
    const maxDrop = this.shop.shutterMaxDrop;
    const curtainH = p * maxDrop;

    if (curtainH < 0.04) {
      this.shop.shutterCurtain.visible = false;
      this.shop.shutterLip.position.y = this.shop.shutterTopY - 0.28 - 0.0175;
    } else {
      this.shop.shutterCurtain.visible = true;
      this.shop.shutterCurtain.scale.y = curtainH;
      this.shop.shutterCurtain.position.y = this.shop.shutterTopY - curtainH / 2;
      const mat = this.shop.shutterCurtain.material;
      if (mat.map && Math.abs(curtainH - this.lastShutterH) > 0.005) {
        this.lastShutterH = curtainH;
        mat.map.repeat.set(3, Math.max(0.25, curtainH * 0.92));
        if (!this.isSoftwareGl) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }
      this.shop.shutterLip.position.y = Math.min(
        this.shop.shutterTopY - 0.28 - 0.0175,
        Math.max(0.0175, this.shop.shutterTopY - curtainH - 0.0175),
      );
    }

    const shouldShowStreet =
      this.location === 'shop' && !(this.shopClosed && this.shutterProgress >= 0.99);
    if (shouldShowStreet !== this.streetVisible) {
      this.syncActiveArea();
    }

    // Update switch LED: pulsing amber/red when ready to close at night, red when closed, green when open
    const ledMat = this.shop.shutterSwitchLight.material;
    if (this.shopClosed) {
      ledMat.color.set('#ff5a43');
      ledMat.emissive.set('#c92d18');
      ledMat.emissiveIntensity = 1.1;
    } else if (this.isNightReadyToClose()) {
      const pulse = 0.75 + Math.sin(this.elapsed * 5.2) * 0.45;
      ledMat.color.set('#f5be4f');
      ledMat.emissive.set('#e88a1e');
      ledMat.emissiveIntensity = pulse;
    } else {
      ledMat.color.set('#36d47d');
      ledMat.emissive.set('#22a85f');
      ledMat.emissiveIntensity = 0.85;
    }

    this.shop.shutterClosedHit.visible = this.shopClosed;
  }

  dropLastItem(): void {
    if (this.carried.length === 0) return;
    const dropped = this.carried.pop()!;
    const prod = PRODUCTS_BY_ID[dropped.productId];
    const restoreUnits = prod.isWeighted ? Math.max(1, Math.ceil(dropped.weightKg || 1)) : 1;
    this.stock[dropped.productId] = Math.min(
      prod.maxStock,
      (this.stock[dropped.productId] ?? 0) + restoreUnits,
    );
    if (this.isCoop && this.coopHooks) {
      for (let i = 0; i < restoreUnits; i++) {
        this.coopHooks.onReturnStock(dropped.productId);
      }
    }
    this.syncShelfStockVisuals();
    shopAudio.playDropBack();
    this.refreshHandMesh();
    this.cb.onToast?.(`رجعتي ${prod.arabic} لبلاصتو`, 'info');
    this.emitHUD();
  }

  private syncShelfStockVisuals(): void {
    for (const [productId, meshes] of Object.entries(this.shelfMeshesByProduct)) {
      const qty = Math.max(0, Math.min(meshes.length, this.stock[productId] ?? meshes.length));
      // Hide items starting from the front/top so depletion looks clearly visible immediately
      for (let i = 0; i < meshes.length; i++) {
        meshes[i].visible = i < qty;
      }
    }
  }

  private getLowStockCount(): number {
    let count = 0;
    for (const [pid, qty] of Object.entries(this.stock)) {
      if (qty <= 3 && PRODUCTS_BY_ID[pid]) count++;
    }
    return count;
  }

  openPhone(): void {
    if (this.mode !== 'playing' && this.mode !== 'phone') return;
    this.mode = 'phone';
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    shopAudio.playPhoneTap();
    this.cb.onModeChange?.(this.mode);
    this.emitHUD();
  }

  closePhone(): void {
    if (this.mode === 'phone') {
      this.mode = 'playing';
      shopAudio.playPhoneTap();
      this.cb.onModeChange?.(this.mode);
      this.emitHUD();
    }
  }

  togglePhone(): void {
    if (this.mode === 'phone') {
      this.closePhone();
    } else if (this.mode === 'playing') {
      this.openPhone();
    }
  }

  renderCameraViewToCanvas(
    target: HTMLCanvasElement,
    opts: { zoom?: number; flip?: boolean; filter?: string } = {},
  ): boolean {
    if (this.disposed) return false;
    const ctx = target.getContext('2d');
    if (!ctx) return false;

    const zoom = Math.max(1, Math.min(3, opts.zoom ?? 1));
    const flip = Boolean(opts.flip);
    const savedFov = this.camera.fov;
    const savedRotY = this.camera.rotation.y;
    const savedPos = this.camera.position.clone();
    const savedQuat = this.camera.quaternion.clone();

    if (flip) {
      // Look 180° opposite direction cleanly for front/reverse shot without moving player state
      this.camera.rotation.y = savedRotY + Math.PI;
    }
    this.camera.fov = savedFov / zoom;
    this.camera.updateProjectionMatrix();

    // Render fresh frame synchronously so pixels are valid even with preserveDrawingBuffer: false
    this.renderer.render(this.scene, this.camera);

    const src = this.renderer.domElement;
    const sw = src.width;
    const sh = src.height;
    const tw = target.width;
    const th = target.height;
    if (sw <= 0 || sh <= 0 || tw <= 0 || th <= 0) {
      this.camera.fov = savedFov;
      this.camera.position.copy(savedPos);
      this.camera.quaternion.copy(savedQuat);
      this.camera.updateProjectionMatrix();
      return false;
    }

    // Center-crop source to match portrait smartphone viewfinder aspect ratio
    const srcAspect = sw / sh;
    const dstAspect = tw / th;
    let sx = 0;
    let sy = 0;
    let cropW = sw;
    let cropH = sh;
    if (srcAspect > dstAspect) {
      cropW = sh * dstAspect;
      sx = (sw - cropW) / 2;
    } else {
      cropH = sw / dstAspect;
      sy = (sh - cropH) / 2;
    }

    ctx.save();
    ctx.filter = opts.filter || 'none';
    if (flip) {
      ctx.translate(tw, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(src, sx, sy, cropW, cropH, 0, 0, tw, th);
    ctx.restore();

    // Restore player camera immediately
    this.camera.fov = savedFov;
    this.camera.position.copy(savedPos);
    this.camera.quaternion.copy(savedQuat);
    this.camera.updateProjectionMatrix();
    return true;
  }

  orderStock(items: Record<string, number>): { ok: boolean; error?: string } {
    if (this.delivery && this.delivery.phase !== 'idle') {
      return { ok: false, error: 'مول السلعة ديجا ف الطريق!' };
    }
    const cleanItems: Record<string, number> = {};
    let totalCost = 0;
    let totalUnits = 0;
    for (const [pid, rawQty] of Object.entries(items)) {
      const prod = PRODUCTS_BY_ID[pid];
      if (!prod) continue;
      const space = Math.max(0, prod.maxStock - (this.stock[pid] ?? 0));
      const qty = Math.min(space, Math.max(0, Math.floor(rawQty)));
      if (qty > 0) {
        cleanItems[pid] = qty;
        totalCost += qty * prod.wholesalePrice;
        totalUnits += qty;
      }
    }
    totalCost = Math.round(totalCost * 100) / 100;
    if (totalUnits <= 0) {
      return { ok: false, error: 'الرفوف عامرين ولا ما ختاريتي حتى حاجة!' };
    }
    if (this.cashEarned + 0.001 < totalCost) {
      shopAudio.playWrongItem();
      return { ok: false, error: `ما عندكش الفلوس الكافية! خاصك ${formatDH(totalCost)}.` };
    }

    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onOrderStock(cleanItems);
      return { ok: true };
    }

    this.cashEarned = Math.round((this.cashEarned - totalCost) * 100) / 100;
    this.wholesaleSpent = Math.round((this.wholesaleSpent + totalCost) * 100) / 100;
    this.delivery = {
      phase: 'arriving',
      items: cleanItems,
      totalCost,
      etaSeconds: 5.5,
      orderedAt: Date.now(),
    };
    shopAudio.playPhoneConnect();
    this.cb.onToast?.(
      `📞 مول السلعة: واجد خويا! ها الفارغو جايك بـ ${totalUnits} سلعة (${formatDH(totalCost)}).`,
      'good',
    );
    this.emitHUD();
    return { ok: true };
  }

  unloadDelivery(): void {
    if (!this.delivery || this.delivery.phase !== 'unloading') return;
    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onUnloadDelivery();
      return;
    }
    let totalUnits = 0;
    for (const [pid, qty] of Object.entries(this.delivery.items)) {
      const prod = PRODUCTS_BY_ID[pid];
      if (!prod) continue;
      this.stock[pid] = Math.min(prod.maxStock, (this.stock[pid] ?? 0) + qty);
      totalUnits += qty;
    }
    this.syncShelfStockVisuals();
    this.delivery = { ...this.delivery, phase: 'leaving' };
    shopAudio.playRestockCrates();
    this.emitShopParticleAt('restock');
    this.cb.onToast?.(`📦 فرغتي ${totalUnits} سلعة! الرفوف عمرات دابا بالربح إن شاء الله.`, 'good');
    this.emitHUD();
  }

  private tryDeliverToCounter(): void {
    const active = this.getActiveCustomer();
    if (!active) {
      this.cb.onToast?.('مازال ما وصل حتى كليان للكونتوار.', 'info');
      return;
    }
    if (active.phase === 'paying') {
      this.tryOpenDrawer();
      return;
    }
    if (this.carried.length === 0) {
      this.cb.onToast?.('سير جيب داكشي لي بغا الكليان من الرف!', 'info');
      return;
    }

    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onDeliver(this.carried.map(encodeCarriedKey));
      return;
    }

    let deliveredCount = 0;
    let unweighedFruit = false;
    let wrongWeightKg: number | null = null;
    for (let i = this.carried.length - 1; i >= 0; i--) {
      const carriedItem = this.carried[i];
      const prod = PRODUCTS_BY_ID[carriedItem.productId];
      if (prod?.isWeighted && (!carriedItem.weightKg || carriedItem.weightKg <= 0)) {
        unweighedFruit = true;
        continue;
      }
      const slot = active.items.find((it) => {
        if (it.delivered || it.productId !== carriedItem.productId) return false;
        if (prod?.isWeighted) {
          return Math.abs((carriedItem.weightKg ?? 0) - (it.weightKg ?? 1)) < 0.01;
        }
        return true;
      });
      if (slot) {
        slot.delivered = true;
        this.carried.splice(i, 1);
        deliveredCount++;
        const placedIdx = active.items.filter((it) => it.delivered).length - 1;
        this.addDeliveredMeshToTray(carriedItem.productId, placedIdx, carriedItem.weightKg);
      } else if (prod?.isWeighted) {
        const needed = active.items.find(
          (it) => !it.delivered && it.productId === carriedItem.productId,
        );
        if (needed?.weightKg) wrongWeightKg = needed.weightKg;
      }
    }

    if (deliveredCount > 0) {
      shopAudio.playHandoverOk();
      this.emitShopParticleAt('handover');
      this.refreshHandMesh();
      active.patience = Math.min(active.maxPatience, active.patience + deliveredCount * 4.5);

      if (active.items.every((it) => it.delivered)) {
        active.phase = 'paying';
        const isExact = Math.abs(active.changeDue) < 0.01;
        this.showPaymentBill(active.paidAmount, isExact);
        const breakdown = this.decomposeCash(active.paidAmount);
        if (breakdown.bills.length === 0) {
          shopAudio.playCoin();
        } else {
          shopAudio.playBill();
        }
        if (isExact) {
          this.cb.onToast?.(
            `عطاك ${formatDH(active.paidAmount)} بالضبط! كليكي [E] باش تاخد الفلوس ويمشي.`,
            'good',
          );
        } else {
          this.cb.onToast?.(
            `عطاك ${formatDH(active.paidAmount)}! رجع ليه الصرف ف لا كيس [E / C].`,
            'good',
          );
        }
      } else {
        this.cb.onToast?.(`مزيان! (${deliveredCount} ✅) باقي خاصو شوية.`, 'good');
      }
    } else if (unweighedFruit) {
      shopAudio.playWrongItem();
      this.cb.onToast?.('خصك تعبر الديسير فالميزان الأول!', 'warn');
    } else if (wrongWeightKg !== null) {
      shopAudio.playWrongItem();
      this.cb.onToast?.(`ماشي نفس الوزن! الكليان بغا ${wrongWeightKg} كغ.`, 'warn');
    } else {
      shopAudio.playWrongItem();
      this.cb.onToast?.('هادي ماشي داكشي لي بغا الكليان! ([Q] باش ترجعو)', 'warn');
    }
    this.emitHUD();
  }

  private refreshHandMesh(): void {
    if (this.handItemMesh) {
      this.handAnchor.remove(this.handItemMesh);
      disposeObject3D(this.handItemMesh);
      this.handItemMesh = null;
    }
    if (this.carried.length > 0) {
      const top = this.carried[this.carried.length - 1];
      const prod = PRODUCTS_BY_ID[top.productId];
      if (prod?.isWeighted && top.weightKg && top.weightKg > 0) {
        this.handItemMesh = createWeighedBagMesh(top.productId, top.weightKg);
      } else {
        this.handItemMesh = createProductMesh(top.productId, 1.05);
      }
      this.handItemMesh.rotation.y = 0.35;
      this.handAnchor.add(this.handItemMesh);
    }
  }

  private addDeliveredMeshToTray(productId: string, index: number, weightKg?: number): void {
    const prod = PRODUCTS_BY_ID[productId];
    const mesh =
      prod?.isWeighted && weightKg && weightKg > 0
        ? createWeighedBagMesh(productId, weightKg)
        : createProductMesh(productId, 0.92);
    const xs = [-0.28, 0, 0.28];
    mesh.position.set(xs[index % 3], 0, index > 2 ? 0.14 : 0);
    this.shop.deliveredAnchor.add(mesh);
  }

  private clearDeliveredTray(): void {
    while (this.shop.deliveredAnchor.children.length > 0) {
      const child = this.shop.deliveredAnchor.children[0];
      this.shop.deliveredAnchor.remove(child);
      disposeObject3D(child);
    }
  }

  private showPaymentBill(amount: number, isExact = false): void {
    this.clearPaymentBill();
    const { bills, coins } = this.decomposeCash(amount);

    const group = this.shop.paymentBillGroup;
    const totalCount = bills.length + coins.length;
    let cursorX = 0;

    // Lay out authentic Moroccan banknotes slightly fanned so each note is legible
    const billWidths = bills.map((v) => (v >= 200 ? 0.3 : v >= 100 ? 0.285 : v >= 50 ? 0.275 : 0.26));
    const billStep = bills.length > 2 ? 0.12 : 0.18;
    const coinRadii = coins.map((v) =>
      v >= 10 ? 0.056 : v >= 5 ? 0.05 : v >= 2 ? 0.045 : v >= 1 ? 0.042 : 0.039,
    );
    const coinsWidth = coinRadii.reduce((s, r) => s + r * 2 + 0.022, 0);
    const billsWidth = bills.length > 0 ? billWidths[0] + (bills.length - 1) * billStep : 0;
    const gapBetween = bills.length > 0 && coins.length > 0 ? 0.06 : 0;
    const totalWidth = billsWidth + gapBetween + coinsWidth;

    cursorX = -totalWidth / 2;

    bills.forEach((v, idx) => {
      const w = billWidths[idx];
      const d = w * 0.52;
      const tex = createBanknoteTexture(v);
      const edgeHex =
        v >= 200 ? 0x1c5f94 : v >= 100 ? 0xa86832 : v >= 50 ? 0x2c7c4c : 0x7f3867;
      const edgeMat = new THREE.MeshStandardMaterial({ color: edgeHex, roughness: 0.72 });
      const topMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.05 });
      const bill = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.005, d),
        [edgeMat, edgeMat, topMat, edgeMat, edgeMat, edgeMat],
      );
      const centerOffset = cursorX + w / 2 + idx * billStep;
      bill.position.set(centerOffset, idx * 0.0055, (idx % 2 === 0 ? -0.01 : 0.015));
      bill.rotation.y = -0.14 + idx * 0.08;
      group.add(bill);
    });

    if (bills.length > 0) {
      cursorX += billsWidth + gapBetween;
    }

    // Lay out authentic 3D Moroccan coins (10 DH gold outer + silver core, 5 DH inverse)
    coins.forEach((v, idx) => {
      const r = coinRadii[idx];
      const h = 0.009;
      const rimHex = v >= 10 ? 0xcfa032 : v >= 1 ? 0xb7c0c7 : 0xb07f48;
      const rimMat = new THREE.MeshStandardMaterial({
        color: rimHex,
        metalness: 0.78,
        roughness: 0.28,
      });
      const faceMat = new THREE.MeshStandardMaterial({
        map: createCoinTexture(v),
        metalness: 0.65,
        roughness: 0.26,
      });
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, h, 14),
        [rimMat, faceMat, faceMat],
      );
      const cx = cursorX + r;
      const rowZ = totalCount > 4 ? (idx % 2 === 0 ? -0.045 : 0.055) : idx % 2 === 0 ? 0.01 : -0.02;
      coin.position.set(cx, h / 2, rowZ);
      coin.rotation.y = -Math.PI / 2 + (idx * 0.22 - 0.15);
      group.add(coin);
      cursorX += r * 2 + 0.022;
    });

    group.position.z = this.shop.paymentBaseZ - 0.28;
    this.paymentActive = true;
    this.paymentSlide = 1;
    this.shop.paymentRing.visible = true;
    this.shop.paymentHit.visible = true;
    this.shop.paymentHit.userData.label = isExact
      ? 'خد الفلوس (بالضبط)'
      : 'رجع الصرف (لا كيس)';
  }

  private clearPaymentBill(): void {
    while (this.shop.paymentBillGroup.children.length > 0) {
      const child = this.shop.paymentBillGroup.children[0];
      this.shop.paymentBillGroup.remove(child);
      disposeObject3D(child);
    }
    this.paymentActive = false;
    this.paymentSlide = 0;
    this.shop.paymentBillGroup.position.z = this.shop.paymentBaseZ;
    this.shop.paymentRing.visible = false;
    this.shop.paymentHit.visible = false;
  }

  private decomposeCash(amount: number): CashBreakdown {
    let remaining = Math.round(amount * 100);
    const bills: number[] = [];
    const coins: number[] = [];
    for (const denom of MONEY) {
      const cents = Math.round(denom.value * 100);
      while (remaining >= cents) {
        remaining -= cents;
        if (denom.type === 'bill') {
          bills.push(denom.value);
        } else {
          coins.push(denom.value);
        }
      }
    }
    return { bills, coins };
  }

  tryOpenDrawer(): void {
    if (this.isCoop && this.myRole !== 'cashier') {
      shopAudio.playWrongItem();
      const who = this.cashierName || 'صاحبك';
      this.cb.onToast?.(`🔒 غير أمين الصندوق (${who}) لي مكلف بالصرف!`, 'warn');
      return;
    }
    const active = this.getActiveCustomer();
    if (!active) {
      this.cb.onToast?.('ما كاين حتى كليان دابا فالكونتوار.', 'info');
      return;
    }
    if (active.phase !== 'paying') {
      this.cb.onToast?.('بعدا عطيه كلشي لي طلب عاد خد الصرف!', 'warn');
      return;
    }

    // Exact payment: take money directly and send customer on their way without opening the drawer
    if (Math.abs(active.changeDue) < 0.01) {
      if (this.isCoop && this.coopHooks) {
        this.coopHooks.onSubmitChange(0);
        return;
      }
      shopAudio.playCashRegister();
      this.emitShopParticleAt('cash');
      this.cashEarned = Math.round((this.cashEarned + active.total) * 100) / 100;
      this.servedCount++;
      this.dayServed++;
      this.streak++;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;

      const happyLine =
        active.arch.happyLines[Math.floor(Math.random() * active.arch.happyLines.length)];
      this.cb.onToast?.(
        `+${formatDH(active.total)} (بالضبط) • ${active.arch.name}: "${happyLine}"`,
        'good',
      );

      active.phase = 'leaving_happy';
      active.spotIndex = 99;
      this.clearDeliveredTray();
      this.clearPaymentBill();
      this.reassignQueueSpots();
      this.emitHUD();
      return;
    }

    this.selectedChange = [];
    this.drawerFeedback = '';
    this.mode = 'drawer';
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    shopAudio.playOpenDrawer();
    this.cb.onModeChange?.(this.mode);
    this.emitDrawerState();
  }

  closeDrawer(): void {
    if (this.mode === 'drawer') {
      this.mode = 'playing';
      this.cb.onModeChange?.(this.mode);
    }
  }

  openScale(): void {
    // Prefer an unweighed fruit; fall back to the most recently carried weighted fruit for re-weighing
    let idx = this.carried.findIndex(
      (c) => PRODUCTS_BY_ID[c.productId]?.isWeighted && (!c.weightKg || c.weightKg <= 0),
    );
    if (idx === -1) {
      for (let i = this.carried.length - 1; i >= 0; i--) {
        if (PRODUCTS_BY_ID[this.carried[i].productId]?.isWeighted) {
          idx = i;
          break;
        }
      }
    }
    if (idx === -1) {
      shopAudio.playWrongItem();
      this.cb.onToast?.('جيب الديسير من الصنادق الأول وحطو فوق الميزان!', 'warn');
      return;
    }
    const item = this.carried[idx];
    this.scaleTargetIndex = idx;
    this.scaleCurrentKg = item.weightKg && item.weightKg > 0 ? item.weightKg : 0;
    this.scaleFeedback = '';
    this.mode = 'scale';
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    shopAudio.playScaleTick(this.scaleCurrentKg);
    this.cb.onModeChange?.(this.mode);
    this.emitScaleState();
  }

  closeScale(): void {
    if (this.mode === 'scale') {
      this.scaleTargetIndex = null;
      this.scaleFeedback = '';
      this.mode = 'playing';
      this.cb.onScaleUpdate?.(null);
      this.cb.onModeChange?.(this.mode);
    }
  }

  adjustScaleWeight(deltaKg: number): void {
    if (this.mode !== 'scale' || this.scaleTargetIndex === null) return;
    const item = this.carried[this.scaleTargetIndex];
    if (!item) return;
    const next = Math.round(Math.min(4, Math.max(0, this.scaleCurrentKg + deltaKg)) * 2) / 2;
    this.scaleCurrentKg = next;
    this.scaleFeedback = '';
    shopAudio.playScaleTick(next);
    this.emitScaleState();
  }

  setScaleWeight(targetKg: number): void {
    if (this.mode !== 'scale' || this.scaleTargetIndex === null) return;
    const item = this.carried[this.scaleTargetIndex];
    if (!item) return;
    const next = Math.round(Math.min(4, Math.max(0, targetKg)) * 2) / 2;
    this.scaleCurrentKg = next;
    this.scaleFeedback = '';
    shopAudio.playScaleTick(next);
    this.emitScaleState();
  }

  resetScaleWeight(): void {
    if (this.mode !== 'scale') return;
    this.scaleCurrentKg = 0;
    this.scaleFeedback = '';
    shopAudio.playDropBack();
    this.emitScaleState();
  }

  confirmScaleWeight(): void {
    if (this.mode !== 'scale' || this.scaleTargetIndex === null) return;
    const item = this.carried[this.scaleTargetIndex];
    if (!item) {
      this.closeScale();
      return;
    }
    if (this.scaleCurrentKg < 0.5) {
      shopAudio.playWrongItem();
      this.scaleFeedback = 'حط شوية ديسير فوق الميزان الأول!';
      this.emitScaleState();
      return;
    }
    const prod = PRODUCTS_BY_ID[item.productId];
    const prevExtra = item.weightKg && item.weightKg > 1 ? Math.ceil(item.weightKg) - 1 : 0;
    const neededExtra = Math.max(0, Math.ceil(this.scaleCurrentKg) - 1);
    const deltaStock = neededExtra - prevExtra;
    const available = this.stock[item.productId] ?? 0;

    if (deltaStock > 0 && available < deltaStock) {
      shopAudio.playWrongItem();
      this.scaleFeedback = `ما بقاش عندك بزاف! بقى غير ${available + prevExtra + 1} كغ فالرف.`;
      this.emitScaleState();
      return;
    }

    this.stock[item.productId] = Math.min(prod.maxStock, Math.max(0, available - deltaStock));
    if (this.isCoop && this.coopHooks && deltaStock !== 0) {
      this.coopHooks.onWeighStock(item.productId, deltaStock);
    }
    item.weightKg = this.scaleCurrentKg;
    this.syncShelfStockVisuals();
    this.refreshHandMesh();
    shopAudio.playScaleBeep();
    this.closeScale();
    this.emitHUD();
  }

  private emitScaleState(): void {
    if (this.scaleTargetIndex === null) {
      this.cb.onScaleUpdate?.(null);
      return;
    }
    const item = this.carried[this.scaleTargetIndex];
    if (!item) {
      this.cb.onScaleUpdate?.(null);
      return;
    }
    const prod = PRODUCTS_BY_ID[item.productId];
    const active = this.getActiveCustomer();
    const orderMatch = active?.items.find(
      (it) => !it.delivered && it.productId === item.productId && it.weightKg,
    );
    this.cb.onScaleUpdate?.({
      productId: prod.id,
      productArabic: prod.arabic,
      pricePerKg: prod.price,
      currentKg: this.scaleCurrentKg,
      maxKg: 4,
      targetHintKg: orderMatch?.weightKg ?? null,
      feedback: this.scaleFeedback,
    });
  }

  addDenomination(value: number, type: 'bill' | 'coin'): void {
    this.selectedChange.push(value);
    this.drawerFeedback = '';
    if (type === 'bill') {
      shopAudio.playBill();
    } else {
      shopAudio.playCoin();
    }
    this.emitDrawerState();
  }

  removeChangeAt(index: number): void {
    this.selectedChange.splice(index, 1);
    this.drawerFeedback = '';
    this.emitDrawerState();
  }

  undoLastChange(): void {
    if (this.selectedChange.length > 0) {
      this.selectedChange.pop();
      this.emitDrawerState();
    }
  }

  clearSelectedChange(): void {
    this.selectedChange = [];
    this.drawerFeedback = '';
    this.emitDrawerState();
  }

  toggleMathHint(): void {
    this.showMathHint = !this.showMathHint;
    this.emitDrawerState();
  }

  submitChange(): void {
    const active = this.getActiveCustomer();
    if (!active || active.phase !== 'paying') {
      this.closeDrawer();
      return;
    }
    const given = Math.round(this.selectedChange.reduce((s, v) => s + v, 0) * 100) / 100;

    if (this.isCoop && this.coopHooks) {
      this.coopHooks.onSubmitChange(given);
      return;
    }

    const due = active.changeDue;

    if (Math.abs(given - due) < 0.01) {
      shopAudio.playCashRegister();
      this.emitShopParticleAt('cash');
      this.cashEarned = Math.round((this.cashEarned + active.total) * 100) / 100;
      this.servedCount++;
      this.dayServed++;
      this.streak++;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;

      const happyLine =
        active.arch.happyLines[Math.floor(Math.random() * active.arch.happyLines.length)];
      this.cb.onToast?.(`+${formatDH(active.total)} • ${active.arch.name}: "${happyLine}"`, 'good');

      active.phase = 'leaving_happy';
      active.spotIndex = 99;
      this.clearDeliveredTray();
      this.clearPaymentBill();
      this.reassignQueueSpots();

      this.closeDrawer();
      this.emitHUD();
    } else if (given < due) {
      shopAudio.playWrongItem();
      active.patience = Math.max(4, active.patience - 4);
      this.drawerFeedback = 'ناقص الصرف أخويا! زيد شوية.';
      this.emitDrawerState();
    } else {
      shopAudio.playWrongItem();
      active.patience = Math.max(4, active.patience - 4);
      this.drawerFeedback = 'زدتي بزاف! نقص شوية.';
      this.emitDrawerState();
    }
  }

  private emitDrawerState(): void {
    const active = this.getActiveCustomer();
    if (!active) return;
    const selectedTotal = Math.round(this.selectedChange.reduce((s, v) => s + v, 0) * 100) / 100;
    this.cb.onDrawerUpdate?.({
      customerName: active.arch.name,
      customerArabic: active.arch.arabic,
      total: active.total,
      paidAmount: active.paidAmount,
      paidBreakdown: this.decomposeCash(active.paidAmount),
      changeDue: active.changeDue,
      selectedChange: [...this.selectedChange],
      selectedTotal,
      feedback: this.drawerFeedback,
      showMathHint: this.showMathHint,
    });
  }

  private updatePlayer(dt: number): void {
    this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this._move.set(0, 0, 0);

    let inputX = 0;
    let inputY = 0;
    if (this.keys.KeyW || this.keys.ArrowUp) inputY += 1;
    if (this.keys.KeyS || this.keys.ArrowDown) inputY -= 1;
    if (this.keys.KeyD || this.keys.ArrowRight) inputX += 1;
    if (this.keys.KeyA || this.keys.ArrowLeft) inputX -= 1;

    inputX += this.analogMove.x;
    inputY += this.analogMove.y;

    const rawMag = Math.hypot(inputX, inputY);
    const isMoving = rawMag > 0.02;
    const mag = Math.min(1, rawMag);
    const baseSpeed = this.keys.ShiftLeft || this.keys.ShiftRight ? 4.3 : 3.05;
    const speed = baseSpeed * mag;

    const prevX = this.playerPos.x;
    const prevZ = this.playerPos.z;
    if (isMoving) {
      const nx = inputX / rawMag;
      const ny = inputY / rawMag;
      this._move.addScaledVector(this._fwd, ny).addScaledVector(this._right, nx);
      this._move.multiplyScalar(speed * dt);
      const nextX = this.playerPos.x + this._move.x;
      const nextZ = this.playerPos.z + this._move.z;
      const radius = 0.34;
      if (!this.collides(nextX, this.playerPos.z, radius)) this.playerPos.x = nextX;
      if (!this.collides(this.playerPos.x, nextZ, radius)) this.playerPos.z = nextZ;

      this.bobTime += dt * (speed > 3.5 ? 12.5 : 9.2);
      this.stepAccum += dt * speed;
      if (this.stepAccum >= 1.35) {
        this.stepAccum = 0;
        shopAudio.playFootstep();
      }
    } else {
      this.bobTime += dt * 1.5;
    }

    const safeDt = Math.max(dt, 1e-4);
    this.lastPlayerVx = (this.playerPos.x - prevX) / safeDt;
    this.lastPlayerVz = (this.playerPos.z - prevZ) / safeDt;
    this.lastPlayerSpeed = Math.hypot(this.lastPlayerVx, this.lastPlayerVz);

    if (this.handItemMesh) {
      this.handAnchor.position.y = -0.28 + Math.sin(this.bobTime * 2) * (isMoving ? 0.015 : 0.004);
      this.handAnchor.position.x = 0.32 + Math.cos(this.bobTime) * (isMoving ? 0.014 : 0.003);
    }

    this.wasMovingLastFrame = isMoving && this.lastPlayerSpeed > 0.05;
    this.updateCameraTransform(isMoving);
  }

  private collides(x: number, z: number, r: number): boolean {
    const activeHome = this.getActiveHome();
    const world = this.location === 'home' && activeHome ? activeHome : this.shop;
    const b = world.bounds;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return true;
    for (const c of world.colliders) {
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true;
    }
    return false;
  }

  private updateCameraTransform(isMoving = false): void {
    const bob = isMoving ? Math.sin(this.bobTime * 2) * 0.032 : Math.sin(this.bobTime) * 0.006;
    this.camera.position.set(this.playerPos.x, this.playerPos.y + bob, this.playerPos.z);
    this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this._euler);
  }

  private updateDayCycle(dt: number): void {
    if (!this.isCoop && this.dayProgress < 0.95) {
      // 10 real minutes (600s) from morning (0.1) to night (0.72)
      this.dayProgress = Math.min(0.95, this.dayProgress + dt * (0.62 / 600));
    }

    this.shop.clockHandM.rotation.z = -this.elapsed * 0.08;
    this.shop.clockHandH.rotation.z = -this.dayProgress * Math.PI * 2;

    if (
      !this.isCoop &&
      !this.nightNotified &&
      this.dayProgress >= 0.72 &&
      this.getQueuedCustomers().length === 0
    ) {
      this.nightNotified = true;
      this.cb.onToast?.(
        '🌙 وصل الليل وما بقى حتى كليان! سد الريدو وسير تنعس فالدار.',
        'good',
      );
    }

    this.dayCycleAccum += dt;
    if (this.dayCycleAccum < 0.25 && this.mode !== 'sleep') {
      return;
    }
    this.dayCycleAccum = 0;

    const activeHome = this.getActiveHome();
    if (this.location === 'home' && activeHome) {
      if (this.mode === 'sleep' && this.sleepWakeAt !== null) {
        const sleepRatio = THREE.MathUtils.clamp(
          1 - (this.sleepWakeAt - Date.now()) / SLEEP_DURATION_MS,
          0,
          1,
        );
        const bg = this.scene.background as THREE.Color;
        bg.set('#0a1120').lerp(new THREE.Color('#6b5a4e'), sleepRatio * sleepRatio);
        if (this.scene.fog) this.scene.fog.color.copy(bg);
        this.hemiLight.intensity = 0.14 + sleepRatio * 0.42;
        this.sunLight.intensity = 0.05 + sleepRatio * 0.35;
        activeHome.lampLight.intensity = 1.6 - sleepRatio * 0.4 + Math.sin(this.elapsed * 1.4) * 0.12;
        activeHome.ceilLight.intensity = 0.25 + sleepRatio * 1.45;
      } else if (this.dayProgress < 0.48) {
        // Fresh morning daylight inside bedroom after waking up
        (this.scene.background as THREE.Color).set('#927f6a');
        if (this.scene.fog) this.scene.fog.color.set('#927f6a');
        this.hemiLight.intensity = 0.62;
        this.sunLight.intensity = 0.45;
        activeHome.lampLight.intensity = 1.1;
        activeHome.ceilLight.intensity = 2.1;
      } else {
        (this.scene.background as THREE.Color).set('#0d1626');
        if (this.scene.fog) this.scene.fog.color.set('#0d1626');
        this.hemiLight.intensity = 0.28;
        this.sunLight.intensity = 0.15;
        activeHome.lampLight.intensity = 3.2 + Math.sin(this.elapsed * 2.4) * 0.22;
        activeHome.ceilLight.intensity = 1.6;
      }
      return;
    }

    const lightBoost = this.isLowEndDevice || this.isTouchDevice || this.autoQualityDropped ? 0.1 : 0;
    // Sync lighting smoothly with HUD dayPhase thresholds (<0.48 morning, <0.72 golden, >=0.72 night)
    if (this.dayProgress < 0.48) {
      const t = this.dayProgress / 0.48;
      this.sunLight.intensity = 1.2 + Math.sin(t * Math.PI) * 0.25;
      this.sunLight.color.set('#ffe4ba');
      this.hemiLight.intensity = 0.56 + lightBoost;
      (this.scene.background as THREE.Color).set('#b7d5ee');
      this.shopLamp.intensity = 1.15 + lightBoost;
    } else if (this.dayProgress < 0.72) {
      this.sunLight.intensity = 0.92;
      this.sunLight.color.set('#ffad66');
      this.hemiLight.intensity = 0.48 + lightBoost;
      (this.scene.background as THREE.Color).set('#d99a6c');
      this.shopLamp.intensity = 1.9 + lightBoost * 1.2;
    } else {
      this.sunLight.intensity = 0.36;
      this.sunLight.color.set('#7a94c4');
      this.hemiLight.intensity = 0.42 + lightBoost;
      (this.scene.background as THREE.Color).set('#1e293d');
      this.shopLamp.intensity = 2.8 + lightBoost * 1.5;
    }
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * Math.min(1, t);
  }

  private emitHUD(): void {
    const active = this.getActiveCustomer();
    const queueCount = this.getQueuedCustomers().length;
    const target: TargetView | null = this.currentTarget
      ? {
          type: this.currentTarget.interactType,
          label: this.currentTarget.label,
          productId: this.currentTarget.productId || null,
        }
      : null;

    this.cb.onHUDUpdate?.({
      cashEarned: this.cashEarned,
      servedCount: this.servedCount,
      missedCount: this.missedCount,
      streak: this.streak,
      dayCount: this.dayCount,
      dayPhase:
        this.dayProgress < 0.48
          ? 'morning'
          : this.dayProgress < 0.72
            ? 'golden'
            : 'evening',
      carried: this.carried.map((c) => ({
        ...PRODUCTS_BY_ID[c.productId],
        ...(c.weightKg !== undefined ? { weightKg: c.weightKg } : {}),
      })),
      queueCount,
      target,
      location: this.location,
      shopClosed: this.shopClosed,
      canCloseShop: this.isNightReadyToClose(),
      isCoop: this.isCoop,
      myRole: this.myRole,
      canHandleCash: !this.isCoop || this.myRole === 'cashier',
      alarmRinging: this.alarmRinging,
      stock: { ...this.stock },
      wholesaleSpent: this.wholesaleSpent,
      delivery: this.delivery ? { ...this.delivery, items: { ...this.delivery.items } } : null,
      lowStockCount: this.getLowStockCount(),
      activeCustomer: active
        ? {
            id: active.id,
            archId: active.arch.id,
            name: active.arch.name,
            arabic: active.arch.arabic,
            role: active.arch.role,
            phase: active.phase,
            greeting: active.greeting,
            total: active.total,
            paidAmount: active.paidAmount,
            patienceRatio: active.patience / active.maxPatience,
            items: active.items.map((it) => ({
              ...PRODUCTS_BY_ID[it.productId],
              delivered: it.delivered,
              ...(it.weightKg !== undefined ? { weightKg: it.weightKg } : {}),
            })),
          }
        : null,
    });
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);
    this.elapsed += dt;

    // Skip heavy world simulation & rendering completely while idle on title or paused
    if (this.mode === 'title' || this.mode === 'paused') {
      this.scheduleNextFrame();
      return;
    }

    this.updateTransition(dt);
    this.updateShutterVisual(dt);
    if (
      this.neighborhood.group.visible &&
      (this.mode === 'playing' || this.mode === 'drawer' || this.mode === 'scale' || this.mode === 'phone')
    ) {
      this.neighborhood.update(dt, this.elapsed, this.dayProgress);
    }

    if (this.delivery && (this.mode === 'playing' || this.mode === 'drawer' || this.mode === 'scale' || this.mode === 'phone')) {
      if (this.delivery.phase === 'arriving' && this.delivery.etaSeconds > 0) {
        this.delivery.etaSeconds = Math.max(0, this.delivery.etaSeconds - dt);
      }
      this.deliveryVan.update(
        dt,
        this.elapsed,
        this.delivery.phase,
        () => {
          if (this.isCoop && this.coopHooks) {
            this.coopHooks.onDeliveryArrived();
          } else if (this.delivery && this.delivery.phase === 'arriving') {
            this.delivery = { ...this.delivery, phase: 'unloading', etaSeconds: 0 };
            shopAudio.playVanHorn();
            this.cb.onToast?.(
              '🚚 بييب بييب! وصل مول السلعة قدام الباب — قرب للصناديق وكليكي [E] باش تعمر الرفوف.',
              'good',
            );
            this.emitHUD();
          }
        },
        () => {
          if (this.isCoop && this.coopHooks) {
            this.coopHooks.onDeliveryLeft();
          } else {
            this.delivery = null;
            this.emitHUD();
          }
        },
      );
      if (!this.streetVisible) {
        this.deliveryVan.group.visible = false;
      } else {
        this.vanExhaustAccum += dt;
        if (this.vanExhaustAccum >= 0.14) {
          this.vanExhaustAccum = 0;
          if (this.deliveryVan.getExhaustWorldPos(this._particlePos)) {
            this.particles.emitVanExhaust(
              this._particlePos.x,
              this._particlePos.y,
              this._particlePos.z,
            );
          }
        }
      }
      if (this.location === 'home') {
        this.deliveryVan.crateStack.visible = false;
      }
    } else if (this.deliveryVan.group.visible && !this.delivery) {
      this.deliveryVan.reset();
    }

    if (this.mode === 'playing') {
      if (this.transition.phase === 'idle') {
        this.updatePlayer(dt);
      }
      this.updateCustomers(dt);
      this.raycastAccum += dt;
      if (this.raycastAccum >= 0.065) {
        this.raycastAccum = 0;
        this.updateTargetRaycast();
      }
      this.updateDayCycle(dt);

      this.emitLocalPoseIfNeeded(dt);
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.1) {
        this.hudEmitAccum = 0;
        this.emitHUD();
      }
    } else if (this.mode === 'drawer' || this.mode === 'scale') {
      if (this.lastSentPoseMoving) {
        this.emitLocalPoseIfNeeded(dt, true);
      }
      this.updateDayCycle(dt);
      const active = this.getActiveCustomer();
      if (active) {
        active.rig.updateAnimation(
          dt,
          this.elapsed,
          active.patience / active.maxPatience < 0.35 ? 'impatient' : 'waiting',
        );
        if (!this.isCoop) {
          active.patience = Math.max(0, active.patience - dt * 0.38);
          if (active.patience <= 0) {
            this.customerLeaveAngry(active);
          }
        }
      }
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.1) {
        this.hudEmitAccum = 0;
        this.emitHUD();
      }
    } else if (this.mode === 'sleep') {
      if (this.lastSentPoseMoving) {
        this.emitLocalPoseIfNeeded(dt, true);
      }
      const sleepHome = this.getActiveHome();
      if (sleepHome) {
        // Gentle breathing POV lying on the pillow beside the nightstand & alarm clock
        this.updateDayCycle(dt);
        const breathe = Math.sin(this.elapsed * 1.15);
        this.camera.position.set(
          sleepHome.bedSleepPos.x,
          sleepHome.bedSleepPos.y + breathe * 0.014,
          sleepHome.bedSleepPos.z,
        );
        this._euler.set(-0.14 + breathe * 0.018, -1.52 + Math.sin(this.elapsed * 0.35) * 0.04, 0, 'YXZ');
        this.camera.quaternion.setFromEuler(this._euler);
        if (this.sleepWakeAt !== null) {
          const sleepRatio = THREE.MathUtils.clamp(
            1 - (this.sleepWakeAt - Date.now()) / SLEEP_DURATION_MS,
            0,
            1,
          );
          // Race clock hands smoothly from midnight to 07:30 during the 30-second sleep
          sleepHome.alarmHandH.rotation.z = -sleepRatio * Math.PI * 2 * (7.5 / 12);
          sleepHome.alarmHandM.rotation.z = -sleepRatio * Math.PI * 2 * 7.5;
        }
        if (!this.isCoop && this.sleepWakeAt !== null && Date.now() >= this.sleepWakeAt) {
          this.ensureAlarmTriggered();
        }
      }
    }

    // Smoothly predict & interpolate teammate avatar in co-op (frame-rate independent)
    if (this.peerAvatar && this.peerVisible && this.peerHasPose) {
      const ageSec = Math.max(0, (performance.now() - this.peerLastRecvMs) / 1000);
      // Dead-reckoning horizon up to 180ms with smooth decay so dropped packets never drift through walls
      const leadSec = this.peerMoving
        ? Math.min(0.18, ageSec) * (ageSec > 0.18 ? Math.max(0, 1 - (ageSec - 0.18) / 0.25) : 1)
        : 0;
      this.peerPredictedPos.set(
        this.peerTargetPos.x + this.peerVel.x * leadSec,
        0,
        this.peerTargetPos.z + this.peerVel.z * leadSec,
      );
      const sameRoom =
        this.peerLocation === this.location &&
        (this.location !== 'home' || Math.abs(this.peerPredictedPos.x - this.playerPos.x) < 6);
      this.peerAvatar.root.visible = sameRoom;
      if (sameRoom) {
        const posAlpha = 1 - Math.exp(-16 * dt);
        const rotAlpha = 1 - Math.exp(-18 * dt);
        this.peerAvatar.root.position.lerp(this.peerPredictedPos, posAlpha);
        this.peerAvatar.root.rotation.y = this.lerpAngle(
          this.peerAvatar.root.rotation.y,
          this.peerTargetYaw,
          rotAlpha,
        );
        const animMoving = this.peerMoving && ageSec < 0.55;
        const speedScale = animMoving ? Math.max(0.75, Math.min(1.5, this.peerSpeed / 3.05)) : 1;
        this.peerAvatar.updateAnimation(dt, this.elapsed, animMoving, speedScale);
      }
    }

    // Animate 3D bedside alarm clock shaking, hammer clattering & pulsing glow while ringing
    const alarmHome = this.getActiveHome();
    if (this.location === 'home' && alarmHome) {
      const h = alarmHome;
      if (this.alarmRinging) {
        const shake = Math.sin(this.elapsed * 58);
        h.alarmClockGroup.rotation.z = shake * 0.1;
        h.alarmClockGroup.position.y = h.alarmBaseY + Math.abs(shake) * 0.014;
        h.alarmHammer.rotation.z = Math.sin(this.elapsed * 86) * 0.56;
        h.alarmGlowRing.visible = true;
        const pulse = 0.55 + Math.sin(this.elapsed * 8.5) * 0.35;
        h.alarmGlowRing.material.opacity = pulse;
        const sc = 0.96 + Math.sin(this.elapsed * 8.5) * 0.12;
        h.alarmGlowRing.scale.set(sc, sc, 1);
      } else {
        h.alarmClockGroup.rotation.z = 0;
        h.alarmClockGroup.position.y = h.alarmBaseY;
        h.alarmHammer.rotation.z = 0;
        h.alarmGlowRing.visible = false;
      }
    }

    if (this.paymentActive && this.location === 'shop') {
      if (this.paymentSlide > 0) {
        this.paymentSlide = Math.max(0, this.paymentSlide - dt * 2.6);
        this.shop.paymentBillGroup.position.z =
          this.shop.paymentBaseZ - this.paymentSlide * 0.28;
      }
      const opacity = 0.42 + Math.sin(this.elapsed * 4.2) * 0.28;
      this.shop.paymentRing.material.opacity = opacity;
      const scale = 0.96 + Math.sin(this.elapsed * 4.2) * 0.05;
      this.shop.paymentRing.scale.set(scale, scale, 1);
    }

    // Highlight the 3D Market Scale with a gentle pulsing brass ring whenever player holds unweighed fruit
    const needsWeighing =
      this.location === 'shop' &&
      this.carried.some((c) => PRODUCTS_BY_ID[c.productId]?.isWeighted && (!c.weightKg || c.weightKg <= 0));
    this.shop.scaleRing.visible = needsWeighing;
    if (needsWeighing) {
      this.shop.scaleRing.material.opacity = 0.45 + Math.sin(this.elapsed * 5.0) * 0.35;
      const ss = 0.96 + Math.sin(this.elapsed * 5.0) * 0.06;
      this.shop.scaleRing.scale.set(ss, ss, 1);
    }
    // Drive the live 3D Digital Scale LED screen readout
    if (this.mode === 'scale' && this.scaleTargetIndex !== null) {
      const carriedItem = this.carried[this.scaleTargetIndex];
      const unitPrice = carriedItem ? (PRODUCTS_BY_ID[carriedItem.productId]?.price ?? 0) : 0;
      this.shop.updateScaleDisplay(this.scaleCurrentKg, unitPrice);
    } else {
      const activeFruit = this.carried.find((c) => PRODUCTS_BY_ID[c.productId]?.isWeighted);
      if (activeFruit) {
        this.shop.updateScaleDisplay(
          activeFruit.weightKg ?? 0,
          PRODUCTS_BY_ID[activeFruit.productId]?.price ?? 0,
        );
      } else {
        this.shop.updateScaleDisplay(0, 0);
      }
    }

    // Drive the live 3D POS Cash Register screen (لا كيس) with real customer order totals
    const activeCust = this.location === 'shop' ? this.getActiveCustomer() : null;
    if (activeCust) {
      if (activeCust.phase === 'paying') {
        const isExact = Math.abs(activeCust.changeDue) < 0.01;
        this.shop.updateRegisterDisplay(
          activeCust.total,
          activeCust.paidAmount,
          activeCust.changeDue,
          isExact ? 'بالضبط' : 'عطيه الصرف',
        );
      } else {
        this.shop.updateRegisterDisplay(activeCust.total, 0, 0, 'كيتسنى');
      }
    } else {
      this.shop.updateRegisterDisplay(0, 0, 0, 'مرحباً');
    }

    if (this.transition.alpha < 0.999) {
      // One-way FPS auto-scaler: drop resolution & shadows once if device stays below ~22 FPS
      if (!this.autoQualityDropped && !this.isSoftwareGl && rawDt > 0.045 && rawDt < 0.5) {
        this.slowFrameAccum += rawDt;
        this.slowFrameCount++;
        if (this.slowFrameAccum >= 3.0 && this.slowFrameCount >= 40) {
          this.autoQualityDropped = true;
          this.renderer.setPixelRatio(1);
          this.renderer.shadowMap.enabled = false;
          this.sunLight.castShadow = false;
          this.produceLamp.visible = false;
          this.shop.fridgeLight.visible = false;
          for (let i = 0; i < this.neighborhood.streetLights.length; i++) {
            this.neighborhood.streetLights[i].visible = false;
          }
          this.dayCycleAccum = 999;
        }
      } else if (rawDt < 0.032) {
        this.slowFrameAccum = Math.max(0, this.slowFrameAccum - rawDt * 0.5);
        this.slowFrameCount = Math.max(0, this.slowFrameCount - 1);
      }

      if (
        this.renderer.shadowMap.enabled &&
        !this.isLowEndDevice &&
        !this.isSoftwareGl &&
        this.location === 'shop'
      ) {
        this.shadowFrameCount++;
        if (this.shadowFrameCount >= (this.isTouchDevice ? 60 : 35)) {
          this.shadowFrameCount = 0;
          this.renderer.shadowMap.needsUpdate = true;
        }
      }
      this.particles.update(dt, this.elapsed, this.dayProgress, this.location);
      this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextFrame();
  }

  dispose(): void {
    this.disposed = true;
    this.clearSleepAlarm();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }

    this.clearDeliveredTray();
    this.clearPaymentBill();
    this.refreshHandMesh();
    this.deliveryVan.dispose();
    this.particles.dispose();
    disposeObject3D(this.scene);
    disposeSharedModelCaches();
    disposeCachedTextures();
    disposePbrMaps();

    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    if (this.pmremGenerator) {
      this.pmremGenerator.dispose();
      this.pmremGenerator = null;
    }

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
