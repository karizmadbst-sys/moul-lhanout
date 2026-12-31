import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Pure JS/erasable TS data mirroring src/game/data.ts so `node server.ts` runs natively on Node 22
const PRODUCT_PRICES: Record<
  string,
  { name: string; price: number; wholesalePrice: number; maxStock: number; isWeighted?: boolean }
> = {
  atay: { name: 'أتاي', price: 12, wholesalePrice: 8, maxStock: 12 },
  khobz: { name: 'الخبز', price: 2, wholesalePrice: 1, maxStock: 7 },
  danone: { name: 'دانون', price: 3, wholesalePrice: 2, maxStock: 15 },
  zit: { name: 'الزيت', price: 18, wholesalePrice: 13, maxStock: 12 },
  hlib: { name: 'الحليب', price: 4, wholesalePrice: 2.5, maxStock: 12 },
  sokkar: { name: 'السكر', price: 6, wholesalePrice: 4, maxStock: 9 },
  bimo: { name: 'بيمو', price: 2, wholesalePrice: 1, maxStock: 11 },
  bid: { name: 'البيض', price: 10, wholesalePrice: 7, maxStock: 8 },
  qahwa: { name: 'القهوة', price: 15, wholesalePrice: 10, maxStock: 12 },
  ma: { name: 'الماء', price: 5, wholesalePrice: 3, maxStock: 12 },
  teffah: { name: 'التفاح', price: 14, wholesalePrice: 9, maxStock: 24, isWeighted: true },
  banane: { name: 'البنان', price: 12, wholesalePrice: 8, maxStock: 24, isWeighted: true },
  limoun: { name: 'الليمون', price: 8, wholesalePrice: 5, maxStock: 28, isWeighted: true },
  inab: { name: 'العنب', price: 16, wholesalePrice: 11, maxStock: 20, isWeighted: true },
};

function decodeCarriedKey(raw: string): { productId: string; weightKg?: number } {
  const parts = String(raw).split(':');
  const productId = parts[0];
  if (parts.length > 1) {
    const w = Number(parts[1]);
    return { productId, weightKg: Number.isFinite(w) ? w : 0 };
  }
  return { productId };
}

function makeFullStock(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, info] of Object.entries(PRODUCT_PRICES)) {
    out[id] = info.maxStock;
  }
  return out;
}

interface RoomDeliveryState {
  phase: 'idle' | 'arriving' | 'unloading' | 'leaving';
  items: Record<string, number>;
  totalCost: number;
  etaSeconds: number;
  orderedAt: number;
  leaveTimer?: number;
}

interface ServerArch {
  id: string;
  name: string;
  gender: 'male' | 'female';
  ageGroup: 'elder' | 'adult' | 'young' | 'kid';
  patience: number;
  payPref: number[];
  prefs: string[];
  enterLines: string[];
  greetings: string[];
  waitingLines: string[];
  impatientLines: string[];
  receivePartialLines: string[];
  payingLines: string[];
  happyLines: string[];
  angryLines: string[];
}

const ARCHETYPES: ServerArch[] = [
  {
    id: 'lalla_fatima',
    name: 'الحاجة فاطمة',
    gender: 'female',
    ageGroup: 'elder',
    patience: 64,
    payPref: [20, 50, 100],
    prefs: ['atay', 'zit', 'khobz', 'sokkar', 'bid', 'hlib', 'teffah', 'limoun', 'inab'],
    enterLines: ['السلام عليكم آ ولدي، كاين شي حد هنا؟', 'صباح الخير آ ولدي، الله يعاونك على الخدمة.'],
    greetings: ['عافاك آ ولدي، عطيني', 'الله يرضي عليك آ ولدي، عطيني'],
    waitingLines: ['راني كنتسنّاك على خاطرك آ ولدي.', 'خود راحتك آ ولدي، ما مزروباش.'],
    impatientLines: ['واش باقي شوية آ ولدي؟ ركابيا عياو عليا.', 'سربي شوية الله يرحم الوالدين آ ولدي.'],
    receivePartialLines: ['إيه مزيان آ ولدي، الله يعاونك.', 'هادا هو، باقي غير لاخر آ ولدي.'],
    payingLines: ['حسبها مزيان آ ولدي.', 'خود حقك الله يرضي عليك.'],
    happyLines: ['الله يرحم الوالدين آ ولدي!', 'بارك الله فيك، الله يسهل عليك.', 'يعطيك الصحة آ ولدي، بالسلامة!'],
    angryLines: ['واش غادي نبقى واقفة هنا حتى للعشية؟', 'خلي عليك آ ولدي، غادي نمشي للحانوت لاخر.'],
  },
  {
    id: 'ba_hassan',
    name: 'عمي حسن',
    gender: 'male',
    ageGroup: 'elder',
    patience: 60,
    payPref: [20, 50, 100],
    prefs: ['sokkar', 'atay', 'khobz', 'qahwa', 'zit', 'limoun', 'inab', 'teffah'],
    enterLines: ['السلام عليكم ورحمة الله آ ولدي.', 'بسم الله، صباح الخير آ ولدي.'],
    greetings: ['عافاك آ ولدي، عطيني', 'الله يرضي عليك آ ولدي، عطيني'],
    waitingLines: ['راني كنتسنّاك آ ولدي، غير بشوية عليك.', 'الله يعاونك آ ولدي، أنا واقف هنا.'],
    impatientLines: ['آ ولدي، طال عليا الوقوف شوية.', 'الله يرضي عليك، وجّد ليا غير بالخفة.'],
    receivePartialLines: ['بارك الله فيك، باقي غير شوية.', 'صافي هادا مزيان آ ولدي.'],
    payingLines: ['تفضل آ ولدي، الله يجعل البركة.', 'ها الصرف ديالك الله يحفظك.'],
    happyLines: ['ربي يخليك آ ولدي، الله يرضي عليك.', 'بصحتك وراحتك، بالسلامة!', 'كلشي هو هاداك، بارك الله فيك.'],
    angryLines: ['بزاف ديال التعطال آ ولدي، بالسلامة.', 'غادي نمشي للحانوت لاخر، الله يعاونك.'],
  },
  {
    id: 'youssef',
    name: 'يوسف',
    gender: 'male',
    ageGroup: 'young',
    patience: 44,
    payPref: [20, 50, 100],
    prefs: ['bimo', 'danone', 'ma', 'hlib', 'khobz', 'qahwa', 'banane', 'teffah'],
    enterLines: ['سلام خويا، هانية ولا والو؟', 'واش آ خويا، كلشي مزيان؟'],
    greetings: ['خويا عافاك، عطيني', 'خويا، عطيني'],
    waitingLines: ['واش آ خويا، باقي شوية؟', 'هانية خويا، غير جمعهم ليا عافاك.'],
    impatientLines: ['آ خويا، غير بالزربة عافاك!', 'راني غادي نتعطل على القراية خويا!'],
    receivePartialLines: ['ناضي خويا، باقي غير لاخر!', 'مزيان، كمّل ليا الله يحفظك.'],
    payingLines: ['شوف ليا الصرف إلا كان عندك خويا.', 'تفضل خويا، خود حقك.'],
    happyLines: ['شكراً خويا، ناضي بزاف!', 'الله يعاونك خويا، تبارك الله عليك!', 'يالله بالسلامة خويا!'],
    angryLines: ['صافي خويا، ما بقاش عندي الوقت!', 'خليت ليك داكشي، بالسلامة.'],
  },
  {
    id: 'salma',
    name: 'سلمى',
    gender: 'female',
    ageGroup: 'adult',
    patience: 48,
    payPref: [50, 100, 20],
    prefs: ['qahwa', 'bid', 'hlib', 'danone', 'ma', 'bimo', 'teffah', 'inab', 'limoun'],
    enterLines: ['السلام عليكم، صباح الخير خويا.', 'سلام خويا، واش كاين؟'],
    greetings: ['عافاك خويا، عطيني', 'عافاك، بغيت'],
    waitingLines: ['راني كنتسنّاك، غير على خاطرك.', 'شوف ليا الطلب ديالي عافاك خويا.'],
    impatientLines: ['عافاك خويا زرب شوية، راني مزروبة.', 'سمح ليا خويا، واش باقي بزاف؟'],
    receivePartialLines: ['شكراً، هادا هو. باقي لاخر.', 'واخا، الله يعطيك الصحة.'],
    payingLines: ['تفضل خويا، الله يعاونك.', 'ها هما الفلوس، شكراً.'],
    happyLines: ['شكراً بزاف خويا!', 'نهارك مبروك، بالسلامة!', 'الله يعاونك خويا!'],
    angryLines: ['سمح ليا، غادي نمشي راني مزروبة.', 'بزاف عليا هاد التسناية، بالسلامة.'],
  },
  {
    id: 'ayoub',
    name: 'أيوب',
    gender: 'male',
    ageGroup: 'kid',
    patience: 48,
    payPref: [10, 20, 50],
    prefs: ['bimo', 'danone', 'ma', 'khobz', 'hlib', 'sokkar', 'banane', 'teffah'],
    enterLines: ['عمي عمي! السلام عليكم!', 'السلام عمي!'],
    greetings: ['عمي عافاك، عطيني', 'عمي، عطيني'],
    waitingLines: ['عمي، أنا كنتسنّاك هنا!', 'واش لقيتيهوم آ عمي؟'],
    impatientLines: ['عمي عافاك، ماما كتسنّى عليا!', 'زرب شوية آ عمي!'],
    receivePartialLines: ['زوين! باقي غير لاخر عمي.', 'شكراً آ عمي!'],
    payingLines: ['ماما عطاتني هادو آ عمي.', 'تفضل عمي!'],
    happyLines: ['شكراً آ عمي! بالسلامة!', 'يا سلام، شكراً بزاف عمي!', 'الله يعاونك عمي!'],
    angryLines: ['أنا غادي نقولها لماما!', 'تعطلتي عليا عمي، أنا مشيت!'],
  },
  {
    id: 'si_karim',
    name: 'سي كريم',
    gender: 'male',
    ageGroup: 'adult',
    patience: 42,
    payPref: [100, 200, 50],
    prefs: ['hlib', 'bid', 'qahwa', 'zit', 'ma', 'atay', 'inab', 'limoun', 'banane'],
    enterLines: ['السلام عليكم خويا، كلشي مزيان؟', 'السلام عليكم.'],
    greetings: ['خويا عافاك، عطيني', 'عافاك، عطيني'],
    waitingLines: ['راني كنتسنّاك خويا، غير على خاطرك.', 'مكاري الطوموبيل قدام الحانوت، غير بشوية.'],
    impatientLines: ['آ خويا، واش باقي مطوّل؟', 'راني واقف فطريق، عافاك زرب شوية.'],
    receivePartialLines: ['مزيان، هادا هو. باقي لاخر.', 'يعطيك الصحة خويا.'],
    payingLines: ['تفضل خويا، خود حقك.', 'بصحتك آ خويا.'],
    happyLines: ['تبارك الله عليك، خدمة مزيانة!', 'يعطيك الصحة خويا، الله يعاونك.', 'نهارك مبروك، بالسلامة!'],
    angryLines: ['ماشي وقت هادشي، راني واقف فطريق!', 'خلي عليك خويا، بالسلامة.'],
  },
  {
    id: 'rashid_mzrob',
    name: 'رشيد',
    gender: 'male',
    ageGroup: 'adult',
    patience: 30,
    payPref: [50, 100, 20],
    prefs: ['qahwa', 'ma', 'bimo', 'khobz', 'hlib', 'danone', 'banane', 'limoun'],
    enterLines: ['سلام خويا، سربي عليا عافاك!', 'آ خويا، واش خدام؟ راني مزروب بزاف!'],
    greetings: ['خويا زرب عطيني', 'عافاك زرب عطيني'],
    waitingLines: ['آ خويا، زرب شوية!', 'يالله آ خويا، واش باقي مطوّل؟'],
    impatientLines: ['واش باقي بزاف؟ راني مزروب!', 'راك عطلتي عليا، غادي نتأخر!', 'آ خويا، زرب شوية الله يرحم الوالدين!'],
    receivePartialLines: ['إيه، يالله زيد لاخر بالزربة!', 'مزيان، فيناهوا الباقي؟'],
    payingLines: ['زرب عليا فالصرف عافاك!', 'تفضل خويا، دغيا عافاك.'],
    happyLines: ['وأخيراً، شكراً خويا!', 'صافي مزيان، بالسلامة!', 'يعطيك الصحة، راني طاير!'],
    angryLines: ['راك عطلتي عليا بزاف! غادي نتأخر، خلي عليك!', 'لا ماشي معقول هاد التعطال، مشيت!'],
  },
];

type PlayerRole = 'cashier' | 'helper';
type PlayerLocation = 'shop' | 'home';
type CustomerPhase = 'entering' | 'waiting' | 'paying' | 'leaving_happy' | 'leaving_angry';

interface RoomPlayer {
  id: string;
  sessionId: string;
  name: string;
  role: PlayerRole;
  isHost: boolean;
  connected: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
  location: PlayerLocation;
  color: string;
  phoneNumber: string;
  ws: WebSocket | null;
  lastSeenAt: number;
  disconnectedAt: number | null;
  eventQueue: unknown[];
  lastPose: Record<string, unknown> | null;
  lastPoseSeq: number;
  lastPoseTs: number;
}

const RECONNECT_GRACE_MS = Math.max(1000, Number(process.env.RECONNECT_GRACE_MS || 45_000));

interface RoomCallState {
  callerId: string;
  calleeId: string;
  status: 'ringing' | 'active';
  startedAt: number | null;
}

interface RoomCustomer {
  id: number;
  archId: string;
  spotIndex: number;
  phase: CustomerPhase;
  items: { productId: string; delivered: boolean; weightKg?: number }[];
  total: number;
  paidAmount: number;
  changeDue: number;
  maxPatience: number;
  patience: number;
  greeting: string;
  enterTimer: number;
  leaveTimer: number;
}

interface Room {
  code: string;
  started: boolean;
  players: RoomPlayer[];
  cashEarned: number;
  servedCount: number;
  missedCount: number;
  streak: number;
  dayCount: number;
  dayProgress: number;
  dayStartCash: number;
  dayServed: number;
  dayMissed: number;
  bestStreak: number;
  shopClosed: boolean;
  sleepOpen: boolean;
  sleepWakeAt: number | null;
  alarmTriggered: boolean;
  nightNotified: boolean;
  customers: RoomCustomer[];
  deliveredOrder: string[];
  stock: Record<string, number>;
  wholesaleSpent: number;
  delivery: RoomDeliveryState | null;
  customerIdSeq: number;
  lastArchId: string | null;
  nextSpawnTimer: number;
  emptyAt: number | null;
  lastTick: number;
  lastStateBroadcast: number;
  activeCall: RoomCallState | null;
}

const rooms = new Map<string, Room>();
const wsMeta = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();

function sanitizeName(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 20);
  return s || 'مول الحانوت';
}

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function sanitizeCode(raw: unknown): string {
  return normalizeDigits(String(raw || ''))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function genCode(): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    const code = String(100000 + crypto.randomInt(900000));
    if (!rooms.has(code)) return code;
  }
  return String(100000 + (Date.now() % 900000));
}

function genMoroccanPhone(existingPhones: string[]): string {
  const taken = new Set(existingPhones.concat('06 61 48 92 15', '06 72 19 34 08', '06 54 80 11 29'));
  const prefixes = ['06 62', '06 63', '06 64', '06 65', '06 66', '06 67', '06 68', '06 69'];
  for (let i = 0; i < 60; i++) {
    const p = prefixes[Math.floor(Math.random() * prefixes.length)];
    const b1 = String(10 + Math.floor(Math.random() * 89));
    const b2 = String(10 + Math.floor(Math.random() * 89));
    const b3 = String(10 + Math.floor(Math.random() * 89));
    const num = `${p} ${b1} ${b2} ${b3}`;
    if (!taken.has(num)) return num;
  }
  return `06 64 ${String(10 + Math.floor(Math.random() * 89))} ${String(10 + Math.floor(Math.random() * 89))} 42`;
}

function endRoomCall(room: Room, byName?: string): void {
  if (!room.activeCall) return;
  room.activeCall = null;
  broadcast(room, { type: 'call:ended', byName });
}

function detachWsFromRoom(ws: WebSocket): void {
  const meta = wsMeta.get(ws);
  if (!meta) return;
  wsMeta.delete(ws);
  const oldRoom = rooms.get(meta.roomCode);
  if (!oldRoom) return;
  const leaving = oldRoom.players.find((p) => p.id === meta.playerId);
  if (!leaving || leaving.ws !== ws) return;
  removePlayerFromRoom(oldRoom, leaving, 'left');
}

function sendToPlayer(player: RoomPlayer, payload: unknown): void {
  if (player.ws && player.ws.readyState === WebSocket.OPEN) {
    try {
      player.ws.send(JSON.stringify(payload));
      return;
    } catch {
      // Fall through to queue if socket broke mid-send
    }
  }
  player.eventQueue.push(payload);
  if (player.eventQueue.length > 80) {
    player.eventQueue.splice(0, player.eventQueue.length - 80);
  }
}

function send(ws: WebSocket | null, payload: unknown): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore broken socket errors
    }
  }
}

function broadcast(room: Room, payload: unknown, exceptPlayerId?: string): void {
  const msg = JSON.stringify(payload);
  for (const p of room.players) {
    if (exceptPlayerId && p.id === exceptPlayerId) continue;
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      try {
        p.ws.send(msg);
        continue;
      } catch {
        // Fall through to queue if connected
      }
    }
    if (p.connected) {
      p.eventQueue.push(payload);
      if (p.eventQueue.length > 80) {
        p.eventQueue.splice(0, p.eventQueue.length - 80);
      }
    }
  }
}

function serializeRoom(room: Room) {
  return {
    code: room.code,
    started: room.started,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      isHost: p.isHost,
      connected: p.connected,
      voiceMuted: p.voiceMuted,
      voiceSpeaking: p.voiceSpeaking,
      location: p.location,
      color: p.color,
      phoneNumber: p.phoneNumber,
    })),
  };
}

function serializeGame(room: Room) {
  return {
    cashEarned: room.cashEarned,
    servedCount: room.servedCount,
    missedCount: room.missedCount,
    streak: room.streak,
    dayCount: room.dayCount,
    dayProgress: room.dayProgress,
    dayStartCash: room.dayStartCash,
    dayServed: room.dayServed,
    dayMissed: room.dayMissed,
    bestStreak: room.bestStreak,
    shopClosed: room.shopClosed,
    sleepOpen: room.sleepOpen,
    sleepWakeAt: room.sleepWakeAt,
    alarmRinging: room.alarmTriggered,
    deliveredOrder: [...room.deliveredOrder],
    stock: { ...room.stock },
    wholesaleSpent: room.wholesaleSpent,
    delivery: room.delivery
      ? {
          phase: room.delivery.phase,
          items: { ...room.delivery.items },
          totalCost: room.delivery.totalCost,
          etaSeconds: Math.round(room.delivery.etaSeconds * 10) / 10,
          orderedAt: room.delivery.orderedAt,
        }
      : null,
    customers: room.customers.map((c) => ({
      id: c.id,
      archId: c.archId,
      spotIndex: c.spotIndex,
      phase: c.phase,
      items: c.items.map((it) => ({
        productId: it.productId,
        delivered: it.delivered,
        ...(it.weightKg !== undefined ? { weightKg: it.weightKg } : {}),
      })),
      total: c.total,
      paidAmount: c.paidAmount,
      changeDue: c.changeDue,
      maxPatience: c.maxPatience,
      patience: Math.round(c.patience * 10) / 10,
      greeting: c.greeting,
    })),
  };
}

function emitRoomState(room: Room): void {
  broadcast(room, { type: 'room:update', room: serializeRoom(room) });
}

function emitGameState(room: Room): void {
  room.lastStateBroadcast = Date.now();
  broadcast(room, { type: 'game:state', state: serializeGame(room) });
}

function emitToast(room: Room, message: string, toastType: 'info' | 'good' | 'warn' = 'info'): void {
  broadcast(room, { type: 'game:toast', message, toastType });
}

function emitSound(room: Room, sound: string): void {
  broadcast(room, { type: 'game:sound', sound });
}

function getQueued(room: Room): RoomCustomer[] {
  return room.customers
    .filter((c) => c.phase === 'entering' || c.phase === 'waiting' || c.phase === 'paying')
    .sort((a, b) => a.spotIndex - b.spotIndex);
}

function getActive(room: Room): RoomCustomer | null {
  return (
    room.customers.find(
      (c) => c.spotIndex === 0 && (c.phase === 'waiting' || c.phase === 'paying'),
    ) || null
  );
}

function reassignQueue(room: Room): void {
  const queued = getQueued(room);
  queued.forEach((c, idx) => {
    c.spotIndex = idx;
  });
}

function spawnCustomer(room: Room): void {
  const queued = getQueued(room);
  if (queued.length >= 4) return;
  const pool = ARCHETYPES.filter((a) => a.id !== room.lastArchId);
  const arch = pool[Math.floor(Math.random() * pool.length)];
  room.lastArchId = arch.id;

  const desiredCount =
    room.servedCount < 3 ? 2 : Math.random() < 0.35 ? 3 : Math.random() < 0.75 ? 2 : 1;
  const itemCount = Math.max(1, Math.min(desiredCount, arch.prefs.length));
  const items: { productId: string; delivered: boolean; weightKg?: number }[] = [...arch.prefs]
    .sort(() => Math.random() - 0.5)
    .slice(0, itemCount)
    .map((productId) => {
      if (PRODUCT_PRICES[productId]?.isWeighted) {
        const weightKg = 1 + Math.floor(Math.random() * 3);
        return { productId, delivered: false, weightKg };
      }
      return { productId, delivered: false };
    });

  const total = items.reduce(
    (s, it) => s + (PRODUCT_PRICES[it.productId]?.price || 5) * (it.weightKg ?? 1),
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

  const newId = room.customerIdSeq++;

  room.customers.push({
    id: newId,
    archId: arch.id,
    spotIndex,
    phase: 'entering',
    items,
    total,
    paidAmount,
    changeDue: Math.round((paidAmount - total) * 100) / 100,
    maxPatience,
    patience: maxPatience,
    greeting,
    enterTimer: 2.2 + spotIndex * 0.4,
    leaveTimer: 0,
  });

  emitSound(room, 'doorbell');
  emitGameState(room);
}

function resetGameData(room: Room, keepCash = false): void {
  if (!keepCash) {
    room.cashEarned = 0;
    room.servedCount = 0;
    room.missedCount = 0;
    room.streak = 0;
    room.dayCount = 1;
    room.dayStartCash = 0;
  } else {
    room.dayCount++;
    room.dayStartCash = room.cashEarned;
  }
  room.dayProgress = 0.1;
  room.dayServed = 0;
  room.dayMissed = 0;
  room.bestStreak = 0;
  room.shopClosed = false;
  room.sleepOpen = false;
  room.sleepWakeAt = null;
  room.alarmTriggered = false;
  room.nightNotified = false;
  room.customers = [];
  room.deliveredOrder = [];
  if (!keepCash) {
    room.stock = makeFullStock();
    room.wholesaleSpent = 0;
    room.delivery = null;
  }
  room.nextSpawnTimer = keepCash ? 2.2 : 0.7;
  if (!keepCash) {
    spawnCustomer(room);
  }
}

function createRoom(hostName: string, sessionId: string, ws: WebSocket | null): Room {
  const code = genCode();
  const now = Date.now();
  const player: RoomPlayer = {
    id: crypto.randomBytes(6).toString('hex'),
    sessionId,
    name: sanitizeName(hostName),
    role: 'cashier',
    isHost: true,
    connected: true,
    voiceMuted: true,
    voiceSpeaking: false,
    location: 'shop',
    color: '#1b6548',
    phoneNumber: genMoroccanPhone([]),
    ws,
    lastSeenAt: now,
    disconnectedAt: null,
    eventQueue: [],
    lastPose: null,
    lastPoseSeq: 0,
    lastPoseTs: 0,
  };
  const room: Room = {
    code,
    started: false,
    players: [player],
    cashEarned: 0,
    servedCount: 0,
    missedCount: 0,
    streak: 0,
    dayCount: 1,
    dayProgress: 0.1,
    dayStartCash: 0,
    dayServed: 0,
    dayMissed: 0,
    bestStreak: 0,
    shopClosed: false,
    sleepOpen: false,
    sleepWakeAt: null,
    alarmTriggered: false,
    nightNotified: false,
    customers: [],
    deliveredOrder: [],
    stock: makeFullStock(),
    wholesaleSpent: 0,
    delivery: null,
    customerIdSeq: 1,
    lastArchId: null,
    nextSpawnTimer: 0.8,
    emptyAt: null,
    lastTick: now,
    lastStateBroadcast: 0,
    activeCall: null,
  };
  rooms.set(code, room);
  if (ws) {
    wsMeta.set(ws, { roomCode: code, playerId: player.id });
  }
  return room;
}

function disconnectPlayer(room: Room, player: RoomPlayer): void {
  if (!player.connected) return;
  player.connected = false;
  player.disconnectedAt = Date.now();
  player.ws = null;
  player.voiceSpeaking = false;
  if (room.activeCall && (room.activeCall.callerId === player.id || room.activeCall.calleeId === player.id)) {
    endRoomCall(room, player.name);
  }
  if (player.role === 'cashier') {
    const other = room.players.find((p) => p.connected && p.id !== player.id);
    if (other) {
      other.role = 'cashier';
      other.isHost = true;
      player.role = 'helper';
      player.isHost = false;
      emitToast(room, `${player.name} تقطع عندو الاتصال — وليتي نتا أمين الصندوق.`, 'warn');
    }
  }
  emitRoomState(room);
}

// Authoritative game loop ticking all active multiplayer rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const dt = Math.min(0.5, Math.max(0.05, (now - room.lastTick) / 1000));
    room.lastTick = now;

    // Expire HTTP-polled players that stopped syncing for >22 seconds (mobile background tolerance)
    for (const p of [...room.players]) {
      if (p.connected && !p.ws && now - p.lastSeenAt > 22_000) {
        disconnectPlayer(room, p);
      }
    }

    // Permanently remove players whose reconnection grace period expired
    for (const p of [...room.players]) {
      if (!p.connected && p.disconnectedAt !== null && now - p.disconnectedAt >= RECONNECT_GRACE_MS) {
        removePlayerFromRoom(room, p, 'timeout');
      }
    }
    if (!rooms.has(code)) continue;

    const anyConnected = room.players.some((p) => p.connected);
    if (!anyConnected) {
      if (room.emptyAt === null) room.emptyAt = now;
      if (now - room.emptyAt > 180_000) {
        rooms.delete(code);
      }
      continue;
    }
    room.emptyAt = null;

    if (!room.started) continue;
    if (room.sleepOpen) {
      if (room.sleepWakeAt !== null && now >= room.sleepWakeAt) {
        // Wake up after 30 seconds into the next morning with shutter STILL closed and alarm ringing
        resetGameData(room, true);
        room.shopClosed = true;
        room.sleepOpen = false;
        room.sleepWakeAt = null;
        room.alarmTriggered = true;
        emitSound(room, 'alarm');
        emitToast(room, '⏰ صباح الخير! المكانة كترن! طفيها [E] وفتح باب الدار والكاراج.', 'warn');
        emitGameState(room);
      }
      continue;
    }

    let dirty = false;

    if (room.dayProgress < 0.95) {
      // 10 real minutes (600s) from morning (0.1) to night (0.72)
      room.dayProgress = Math.min(0.95, room.dayProgress + dt * (0.62 / 600));
    }

    if (room.delivery) {
      if (room.delivery.phase === 'arriving') {
        room.delivery.etaSeconds = Math.max(0, room.delivery.etaSeconds - dt);
        if (room.delivery.etaSeconds <= 0) {
          room.delivery.phase = 'unloading';
          emitSound(room, 'van_horn');
          emitToast(room, '🚚 بييب بييب! وصل مول السلعة قدام الحانوت — فرغ الصناديق [E].', 'good');
          dirty = true;
        }
      } else if (room.delivery.phase === 'leaving') {
        room.delivery.leaveTimer = Math.max(0, (room.delivery.leaveTimer ?? 4.5) - dt);
        if (room.delivery.leaveTimer <= 0) {
          room.delivery = null;
          dirty = true;
        }
      }
    }

    const canSpawn = room.dayProgress < 0.72 && !room.shopClosed;
    if (canSpawn && getQueued(room).length < 4) {
      room.nextSpawnTimer -= dt;
      if (room.nextSpawnTimer <= 0) {
        spawnCustomer(room);
        const baseDelay = Math.max(6.2, 11.2 - room.servedCount * 0.25);
        room.nextSpawnTimer = baseDelay + Math.random() * 2.5;
        dirty = true;
      }
    }

    const queued = getQueued(room);
    if (!room.nightNotified && room.dayProgress >= 0.72 && queued.length === 0) {
      room.nightNotified = true;
      emitToast(room, '🌙 وصل الليل وما بقى حتى كليان! سدو الريدو وسيرو تنعسو فالدار.', 'good');
      dirty = true;
    }

    const toRemove: number[] = [];
    for (const c of room.customers) {
      if (c.phase === 'entering') {
        c.enterTimer -= dt;
        if (c.enterTimer <= 0) {
          c.phase = 'waiting';
          dirty = true;
        }
      } else if (c.phase === 'waiting' || c.phase === 'paying') {
        const decayMult = c.spotIndex === 0 ? 1 : 0.42;
        c.patience = Math.max(0, c.patience - dt * decayMult);
        if (c.patience <= 0) {
          const wasFront = c.spotIndex === 0;
          c.phase = 'leaving_angry';
          c.spotIndex = 99;
          c.leaveTimer = 3.2;
          room.missedCount++;
          room.dayMissed++;
          room.streak = 0;
          const arch = ARCHETYPES.find((a) => a.id === c.archId);
          const angry = arch?.angryLines[Math.floor(Math.random() * arch.angryLines.length)] || 'أنا مشيت!';
          emitSound(room, 'angry');
          emitToast(room, `${arch?.name || 'كليان'}: "${angry}"`, 'warn');
          if (wasFront) {
            room.deliveredOrder = [];
          }
          reassignQueue(room);
          dirty = true;
        }
      } else if (c.phase === 'leaving_happy' || c.phase === 'leaving_angry') {
        c.leaveTimer -= dt;
        if (c.leaveTimer <= 0) {
          toRemove.push(c.id);
          dirty = true;
        }
      }
    }

    if (toRemove.length > 0) {
      room.customers = room.customers.filter((c) => !toRemove.includes(c.id));
    }

    if (dirty || now - room.lastStateBroadcast >= 500) {
      emitGameState(room);
    }
  }
}, 200);

function joinOrReconnectRoom(
  codeRaw: unknown,
  nameRaw: unknown,
  sessionIdRaw: unknown,
  ws: WebSocket | null,
):
  | { ok: true; room: Room; player: RoomPlayer }
  | { ok: false; errorCode: string; message: string } {
  const code = sanitizeCode(codeRaw);
  if (!code || code.length < 4) {
    return {
      ok: false,
      errorCode: 'INVALID_CODE',
      message: 'كتب كود البيت مكون من 4 حروف/أرقام!',
    };
  }
  const sessionId = String(sessionIdRaw || crypto.randomBytes(8).toString('hex')).slice(0, 64);
  const room = rooms.get(code);
  if (!room) {
    return {
      ok: false,
      errorCode: 'ROOM_NOT_FOUND',
      message: 'هاد الكود ما كاينش! تأكد من الكود.',
    };
  }

  const now = Date.now();
  const existing = room.players.find((p) => p.sessionId === sessionId);
  if (existing) {
    const prevWs = existing.ws;
    if (ws) {
      if (prevWs && prevWs !== ws) {
        wsMeta.delete(prevWs);
        try {
          prevWs.close();
        } catch {
          // Ignore already-closing socket
        }
      } else if (wsMeta.get(ws)?.roomCode !== room.code) {
        detachWsFromRoom(ws);
      }
      existing.ws = ws;
      wsMeta.set(ws, { roomCode: room.code, playerId: existing.id });
    }
    existing.connected = true;
    existing.disconnectedAt = null;
    existing.lastSeenAt = now;
    existing.name = sanitizeName(nameRaw || existing.name);
    emitRoomState(room);
    emitToast(room, `رجع ${existing.name} للحانوت!`, 'good');
    return { ok: true, room, player: existing };
  }

  if (room.players.length >= 2) {
    return {
      ok: false,
      errorCode: 'ROOM_FULL',
      message: 'البيت عامر (غير 2 لاعبين)!',
    };
  }

  if (ws) {
    detachWsFromRoom(ws);
  }
  const takenCashier = room.players.some((p) => p.role === 'cashier');
  const guest: RoomPlayer = {
    id: crypto.randomBytes(6).toString('hex'),
    sessionId,
    name: sanitizeName(nameRaw || 'صاحبي'),
    role: takenCashier ? 'helper' : 'cashier',
    isHost: false,
    connected: true,
    voiceMuted: true,
    voiceSpeaking: false,
    location: 'shop',
    color: '#c8722c',
    phoneNumber: genMoroccanPhone(room.players.map((p) => p.phoneNumber)),
    ws,
    lastSeenAt: now,
    disconnectedAt: null,
    eventQueue: [],
    lastPose: null,
    lastPoseSeq: 0,
    lastPoseTs: 0,
  };
  room.players.push(guest);
  if (ws) {
    wsMeta.set(ws, { roomCode: room.code, playerId: guest.id });
  }
  emitRoomState(room);
  emitToast(room, `🎉 دخل ${guest.name} معاك للحانوت!`, 'good');
  return { ok: true, room, player: guest };
}

function removePlayerFromRoom(
  room: Room,
  player: RoomPlayer,
  reason: 'left' | 'timeout' = 'left',
): void {
  const exists = room.players.some((p) => p.id === player.id);
  if (!exists) return;

  if (player.ws) {
    wsMeta.delete(player.ws);
    player.ws = null;
  }
  player.connected = false;
  player.disconnectedAt = null;
  player.voiceSpeaking = false;
  player.lastPose = null;
  player.lastPoseSeq = 0;
  player.lastPoseTs = 0;

  if (room.activeCall && (room.activeCall.callerId === player.id || room.activeCall.calleeId === player.id)) {
    endRoomCall(room, player.name);
  }
  room.players = room.players.filter((p) => p.id !== player.id);
  if (room.players.length > 0) {
    const nextHost = room.players.find((p) => p.connected) || room.players[0];
    if (!room.players.some((p) => p.isHost && p.connected)) {
      for (const p of room.players) {
        p.isHost = p.id === nextHost.id;
      }
    }
    if (!room.players.some((p) => p.role === 'cashier' && p.connected)) {
      for (const p of room.players) {
        p.role = p.id === nextHost.id ? 'cashier' : 'helper';
      }
    }
    broadcast(room, {
      type: 'player:removed',
      playerId: player.id,
      name: player.name,
      reason,
    });
    emitRoomState(room);
    const toastMsg =
      reason === 'timeout'
        ? `${player.name} ما رجعش وخرج من الحانوت.`
        : `${player.name} خرج من الحانوت.`;
    emitToast(room, toastMsg, 'warn');
  } else {
    rooms.delete(room.code);
  }
}

function handleRoomMessage(
  room: Room,
  player: RoomPlayer,
  msg: Record<string, unknown>,
  ws: WebSocket | null,
): void {
  // Ignore messages from departed players or superseded WebSocket connections
  if (!room.players.some((p) => p.id === player.id)) return;
  if (ws && player.ws && player.ws !== ws) return;

  const type = String(msg.type || '');
  if (type === 'room:leave') {
    if (ws) wsMeta.delete(ws);
    removePlayerFromRoom(room, player, 'left');
    return;
  }

  player.lastSeenAt = Date.now();
  player.connected = true;
  player.disconnectedAt = null;

  if (type === 'room:swap_roles') {
    if (room.players.length < 2) {
      sendToPlayer(player, { type: 'game:toast', message: 'خاص يدخل صاحبك باش تبدلو الأدوار.', toastType: 'warn' });
      return;
    }
    for (const p of room.players) {
      p.role = p.role === 'cashier' ? 'helper' : 'cashier';
    }
    const cashier = room.players.find((p) => p.role === 'cashier');
    emitRoomState(room);
    emitToast(room, `🔄 تبدلو الأدوار! دابا ${cashier?.name || ''} هو أمين الصندوق (الصرف).`, 'good');
    return;
  }

  if (type === 'room:start') {
    if (!room.started) {
      room.started = true;
      resetGameData(room, false);
      emitRoomState(room);
      emitGameState(room);
      emitToast(room, '🚀 بسم الله! بداو الخدمة — بجوجكم تجيبو السلعة وأمين الصندوق يرجع الصرف!', 'good');
    }
    return;
  }

  if (type === 'room:restart') {
    resetGameData(room, false);
    broadcast(room, { type: 'room:restarted' });
    emitGameState(room);
    emitToast(room, 'بديتو من جديد!', 'info');
    return;
  }

  if (type === 'player:pose') {
    const safeNum = (val: unknown, fallback: number, min: number, max: number): number => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };
    const rawSeq = Number(msg.seq);
    const seq = Number.isSafeInteger(rawSeq) && rawSeq > 0 ? rawSeq : 0;
    const rawTs = Number(msg.ts);
    const ts = Number.isFinite(rawTs) && rawTs > 0 ? Math.trunc(rawTs) : Date.now();
    // Reject stale out-of-order packets while allowing client reload sequence resets
    if (
      seq > 0 &&
      player.lastPoseSeq > 0 &&
      seq <= player.lastPoseSeq &&
      !(ts > player.lastPoseTs + 1500)
    ) {
      return;
    }
    const loc: PlayerLocation = msg.location === 'home' ? 'home' : 'shop';
    if (player.location !== loc) {
      player.location = loc;
      emitRoomState(room);
    }
    const pose: Record<string, unknown> = {
      playerId: player.id,
      x: safeNum(msg.x, 0, -10, 50),
      y: safeNum(msg.y, 1.62, 0.4, 3),
      z: safeNum(msg.z, 0, -12, 12),
      yaw: safeNum(msg.yaw, 0, -100, 100),
      pitch: safeNum(msg.pitch, 0, -1.6, 1.6),
      location: loc,
      carried: Array.isArray(msg.carried)
        ? msg.carried
            .map(String)
            .filter((raw) => Boolean(PRODUCT_PRICES[decodeCarriedKey(raw).productId]))
            .slice(0, 3)
        : [],
      moving: Boolean(msg.moving),
      ts,
      vx: safeNum(msg.vx, 0, -10, 10),
      vz: safeNum(msg.vz, 0, -10, 10),
      speed: safeNum(msg.speed, 0, 0, 10),
    };
    if (seq > 0) {
      pose.seq = seq;
      player.lastPoseSeq = seq;
    }
    player.lastPoseTs = ts;
    player.lastPose = pose;
    // Push directly only to WebSocket peers; HTTP peers read peer.lastPose on sync
    const poseMsg = JSON.stringify({ type: 'peer:pose', pose });
    for (const p of room.players) {
      if (p.id === player.id) continue;
      if (p.ws && p.ws.readyState === WebSocket.OPEN) {
        try {
          p.ws.send(poseMsg);
        } catch {
          // Ignore broken peer socket
        }
      }
    }
    return;
  }

  if (type === 'voice:state') {
    player.voiceMuted = Boolean(msg.muted);
    player.voiceSpeaking = !player.voiceMuted && Boolean(msg.speaking);
    emitRoomState(room);
    return;
  }

  if (type === 'rtc:signal') {
    broadcast(
      room,
      {
        type: 'rtc:signal',
        fromId: player.id,
        signal: msg.signal,
      },
      player.id,
    );
    return;
  }

  if (type === 'call:invite') {
    const peer = room.players.find((p) => p.id !== player.id && p.connected);
    if (!peer) {
      sendToPlayer(player, {
        type: 'call:declined',
        reason: 'صاحبك ما متصلش دابا باللعبة!',
      });
      return;
    }
    if (room.activeCall) {
      sendToPlayer(player, {
        type: 'call:declined',
        reason: 'الخط مشغول دابا!',
      });
      return;
    }
    room.activeCall = {
      callerId: player.id,
      calleeId: peer.id,
      status: 'ringing',
      startedAt: null,
    };
    sendToPlayer(player, {
      type: 'call:ringing',
      toId: peer.id,
      toName: peer.name,
      toPhone: peer.phoneNumber,
    });
    sendToPlayer(peer, {
      type: 'call:incoming',
      fromId: player.id,
      fromName: player.name,
      fromPhone: player.phoneNumber,
    });
    return;
  }

  if (type === 'call:accept') {
    const call = room.activeCall;
    if (!call || call.calleeId !== player.id || call.status !== 'ringing') return;
    const caller = room.players.find((p) => p.id === call.callerId);
    if (!caller || !caller.connected) {
      endRoomCall(room);
      return;
    }
    call.status = 'active';
    call.startedAt = Date.now();
    sendToPlayer(caller, {
      type: 'call:accepted',
      peerId: player.id,
      peerName: player.name,
      peerPhone: player.phoneNumber,
      startedAt: call.startedAt,
    });
    sendToPlayer(player, {
      type: 'call:accepted',
      peerId: caller.id,
      peerName: caller.name,
      peerPhone: caller.phoneNumber,
      startedAt: call.startedAt,
    });
    return;
  }

  if (type === 'call:decline') {
    const call = room.activeCall;
    if (!call) return;
    if (call.callerId !== player.id && call.calleeId !== player.id) return;
    room.activeCall = null;
    broadcast(room, {
      type: 'call:declined',
      reason: call.calleeId === player.id ? `${player.name} رفض المكالمة.` : 'تقطعت المكالمة.',
    });
    return;
  }

  if (type === 'call:end') {
    if (room.activeCall && (room.activeCall.callerId === player.id || room.activeCall.calleeId === player.id)) {
      endRoomCall(room, player.name);
    }
    return;
  }

  // Authoritative co-op actions
  if (type === 'action:deliver') {
    if (room.sleepOpen) {
      sendToPlayer(player, { type: 'action:deliver_ack', ok: false, accepted: [] });
      return;
    }
    const active = getActive(room);
    if (!active || active.phase !== 'waiting') {
      sendToPlayer(player, { type: 'action:deliver_ack', ok: false, accepted: [] });
      return;
    }
    const incoming = Array.isArray(msg.items)
      ? msg.items.map(String).slice(0, 3)
      : [];
    const accepted: string[] = [];
    for (const rawKey of incoming) {
      const dec = decodeCarriedKey(rawKey);
      const info = PRODUCT_PRICES[dec.productId];
      if (!info) continue;
      if (info.isWeighted && (!dec.weightKg || dec.weightKg <= 0)) continue;
      const slot = active.items.find((it) => {
        if (it.delivered || it.productId !== dec.productId) return false;
        if (info.isWeighted) {
          return Math.abs((dec.weightKg ?? 0) - (it.weightKg ?? 1)) < 0.01;
        }
        return true;
      });
      if (slot) {
        slot.delivered = true;
        accepted.push(rawKey);
        room.deliveredOrder.push(rawKey);
      }
    }
    sendToPlayer(player, { type: 'action:deliver_ack', ok: accepted.length > 0, accepted });

    if (accepted.length > 0) {
      active.patience = Math.min(active.maxPatience, active.patience + accepted.length * 4.5);
      emitSound(room, 'handover');

      if (active.items.every((it) => it.delivered)) {
        active.phase = 'paying';
        emitSound(room, active.paidAmount < 20 ? 'coin' : 'bill');
        const cashier = room.players.find((p) => p.role === 'cashier');
        const cName = cashier ? cashier.name : 'أمين الصندوق';
        const isExact = Math.abs(active.changeDue) < 0.01;
        if (isExact) {
          emitToast(room, `كملتو الطلب! عطى ${active.paidAmount} درهم بالضبط — ${cName} ياخد الفلوس [E] ويمشي ديريكت.`, 'good');
        } else {
          emitToast(room, `كملتو الطلب! عطى ${active.paidAmount} درهم — ${cName} يرجع الصرف ف لا كيس!`, 'good');
        }
      } else {
        emitToast(room, `✅ ${player.name} حط ${accepted.length} حاجة ف الكونتوار!`, 'good');
      }
      emitGameState(room);
    } else {
      sendToPlayer(player, { type: 'game:toast', message: 'هادي ماشي داكشي لي بغا الكليان! ([Q] باش ترجعو)', toastType: 'warn' });
    }
    return;
  }

  if (type === 'action:submit_change') {
    if (player.role !== 'cashier') {
      sendToPlayer(player, {
        type: 'drawer:result',
        ok: false,
        feedback: 'غير أمين الصندوق لي يقدر يرجع الصرف!',
      });
      emitSound(room, 'wrong');
      return;
    }
    const active = getActive(room);
    if (!active || active.phase !== 'paying') {
      sendToPlayer(player, { type: 'drawer:result', ok: true, close: true });
      return;
    }
    const given = Math.round((Number(msg.given) || 0) * 100) / 100;
    const due = active.changeDue;

    if (Math.abs(given - due) < 0.01) {
      room.cashEarned = Math.round((room.cashEarned + active.total) * 100) / 100;
      room.servedCount++;
      room.dayServed++;
      room.streak++;
      if (room.streak > room.bestStreak) room.bestStreak = room.streak;

      const arch = ARCHETYPES.find((a) => a.id === active.archId);
      const happy = arch?.happyLines[Math.floor(Math.random() * arch.happyLines.length)] || 'شكراً!';
      active.phase = 'leaving_happy';
      active.spotIndex = 99;
      active.leaveTimer = 3.6;
      room.deliveredOrder = [];

      emitSound(room, 'register');
      const exactTag = Math.abs(due) < 0.01 ? ' (بالضبط)' : '';
      emitToast(room, `+${active.total} درهم${exactTag} • ${arch?.name || ''}: "${happy}"`, 'good');
      reassignQueue(room);
      sendToPlayer(player, { type: 'drawer:result', ok: true, close: true });
      emitGameState(room);
    } else if (given < due) {
      active.patience = Math.max(4, active.patience - 4);
      emitSound(room, 'wrong');
      sendToPlayer(player, { type: 'drawer:result', ok: false, feedback: 'ناقص الصرف أخويا! زيد شوية.' });
      emitGameState(room);
    } else {
      active.patience = Math.max(4, active.patience - 4);
      emitSound(room, 'wrong');
      sendToPlayer(player, { type: 'drawer:result', ok: false, feedback: 'زدتي بزاف! نقص شوية.' });
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:toggle_shutter') {
    if (room.sleepOpen) return;
    if (!room.shopClosed) {
      if (room.dayProgress < 0.72) {
        emitSound(room, 'wrong');
        sendToPlayer(player, { type: 'game:toast', message: 'مازال النهار! تسنى حتى يوصل الليل 🌙 باش تسد الحانوت.', toastType: 'warn' });
        return;
      }
      if (getQueued(room).length > 0) {
        emitSound(room, 'wrong');
        sendToPlayer(player, { type: 'game:toast', message: 'باقين الكليان فالصف! ساليو معاهم بعدا.', toastType: 'warn' });
        return;
      }
      room.shopClosed = true;
      emitSound(room, 'shutter_close');
      emitToast(room, `🔒 ${player.name} سد الريدو! سيرو لباب الدار على ليسر باش تنعسو.`, 'good');
      emitGameState(room);
    } else {
      if (room.alarmTriggered) {
        emitSound(room, 'wrong');
        sendToPlayer(player, { type: 'game:toast', message: 'طفي المكانة لي جنب الناموسية بعدا!', toastType: 'warn' });
        return;
      }
      room.shopClosed = false;
      room.nextSpawnTimer = 1.8;
      emitSound(room, 'shutter_open');
      emitToast(room, `🔓 ${player.name} فتح الكاراج! دابا غادي يبداو يجيو الكليان.`, 'good');
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:stop_alarm') {
    if (room.alarmTriggered) {
      room.alarmTriggered = false;
      emitSound(room, 'alarm_click');
      emitToast(room, `⏰ ${player.name} طفى المكانة! دابا حلو باب الدار وفتحو الكاراج.`, 'good');
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:sleep') {
    if (room.sleepOpen) return;
    if (room.alarmTriggered) {
      emitSound(room, 'wrong');
      sendToPlayer(player, { type: 'game:toast', message: 'طفي المكانة لي جنب الناموسية بعدا!', toastType: 'warn' });
      return;
    }
    if (!room.shopClosed) {
      sendToPlayer(player, { type: 'game:toast', message: 'سدو الريدو بعدا عاد نعسو!', toastType: 'warn' });
      return;
    }
    room.sleepOpen = true;
    room.sleepWakeAt = Date.now() + 30 * 1000;
    room.alarmTriggered = false;
    emitSound(room, 'sleep');
    emitGameState(room);
    return;
  }

  if (type === 'action:next_day') {
    if (room.sleepOpen && room.sleepWakeAt === null) {
      resetGameData(room, true);
      room.shopClosed = true;
      room.alarmTriggered = false;
      emitSound(room, 'morning');
      emitToast(room, `☀️ صباح الخير! بدا نهار ${room.dayCount} — فتحو الكاراج باش يجيو الكليان!`, 'good');
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:pick_stock') {
    const pid = String(msg.productId || '');
    if (!room.sleepOpen && PRODUCT_PRICES[pid] && (room.stock[pid] ?? 0) > 0) {
      room.stock[pid] = Math.max(0, (room.stock[pid] ?? 0) - 1);
      sendToPlayer(player, { type: 'action:pick_stock_ack', ok: true, productId: pid });
      emitGameState(room);
    } else {
      sendToPlayer(player, { type: 'action:pick_stock_ack', ok: false, productId: pid });
    }
    return;
  }

  if (type === 'action:return_stock') {
    const pid = String(msg.productId || '');
    const info = PRODUCT_PRICES[pid];
    if (!room.sleepOpen && info) {
      room.stock[pid] = Math.min(info.maxStock, (room.stock[pid] ?? 0) + 1);
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:weigh_stock') {
    const pid = String(msg.productId || '');
    const info = PRODUCT_PRICES[pid];
    const delta = Math.max(-4, Math.min(4, Math.trunc(Number(msg.extraKg) || 0)));
    if (!room.sleepOpen && info && info.isWeighted && delta !== 0) {
      room.stock[pid] = Math.min(info.maxStock, Math.max(0, (room.stock[pid] ?? 0) - delta));
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:order_stock') {
    if (room.sleepOpen) return;
    if (room.delivery && room.delivery.phase !== 'idle') {
      sendToPlayer(player, { type: 'game:toast', message: '🚚 مول السلعة ديجا ف الطريق!', toastType: 'warn' });
      return;
    }
    const rawItems = msg.items && typeof msg.items === 'object' ? (msg.items as Record<string, unknown>) : {};
    const cleanItems: Record<string, number> = {};
    let totalCost = 0;
    let totalUnits = 0;
    for (const [pid, qtyRaw] of Object.entries(rawItems)) {
      const info = PRODUCT_PRICES[pid];
      if (!info) continue;
      const roomSpace = Math.max(0, info.maxStock - (room.stock[pid] ?? 0));
      const qty = Math.min(roomSpace, Math.max(0, Math.floor(Number(qtyRaw) || 0)));
      if (qty > 0) {
        cleanItems[pid] = qty;
        totalCost += qty * info.wholesalePrice;
        totalUnits += qty;
      }
    }
    totalCost = Math.round(totalCost * 100) / 100;
    if (totalUnits <= 0) {
      sendToPlayer(player, { type: 'game:toast', message: 'الرفوف عامرين ولا ما ختاريتي والو!', toastType: 'warn' });
      return;
    }
    if (room.cashEarned + 0.001 < totalCost) {
      emitSound(room, 'wrong');
      sendToPlayer(player, {
        type: 'game:toast',
        message: `ما عندكش الفلوس الكافية! خاصك ${totalCost} درهم.`,
        toastType: 'warn',
      });
      return;
    }
    room.cashEarned = Math.round((room.cashEarned - totalCost) * 100) / 100;
    room.wholesaleSpent = Math.round((room.wholesaleSpent + totalCost) * 100) / 100;
    room.delivery = {
      phase: 'arriving',
      items: cleanItems,
      totalCost,
      etaSeconds: 5.5,
      orderedAt: Date.now(),
    };
    emitSound(room, 'phone_connect');
    emitToast(room, `📞 ${player.name} طلب ${totalUnits} سلعة (${totalCost} درهم) — الفارغو ف الطريق!`, 'good');
    emitGameState(room);
    return;
  }

  if (type === 'action:delivery_arrived') {
    if (room.delivery && room.delivery.phase === 'arriving') {
      room.delivery.phase = 'unloading';
      room.delivery.etaSeconds = 0;
      emitSound(room, 'van_horn');
      emitToast(room, '🚚 بييب بييب! وصل مول السلعة قدام الحانوت — فرغ الصناديق [E].', 'good');
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:unload_delivery') {
    if (room.delivery && room.delivery.phase === 'unloading') {
      for (const [pid, qty] of Object.entries(room.delivery.items)) {
        const info = PRODUCT_PRICES[pid];
        if (!info) continue;
        room.stock[pid] = Math.min(info.maxStock, (room.stock[pid] ?? 0) + qty);
      }
      room.delivery.phase = 'leaving';
      room.delivery.leaveTimer = 4.5;
      emitSound(room, 'restock');
      emitToast(room, `📦 ${player.name} فرغ السلعة! الرفوف عمرات دابا.`, 'good');
      emitGameState(room);
    }
    return;
  }

  if (type === 'action:delivery_left') {
    if (room.delivery && room.delivery.phase === 'leaving') {
      room.delivery = null;
      emitGameState(room);
    }
  }
}

async function startServer(): Promise<void> {
  const startedAt = Date.now();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '128kb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (_req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: rooms.size,
      transport: 'ws+http',
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/lan-info', (_req, res) => {
    const nets = os.networkInterfaces();
    const urls: string[] = [];
    for (const entries of Object.values(nets)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family === 'IPv4' && !info.internal) {
          urls.push(`http://${info.address}:${PORT}`);
        }
      }
    }
    res.json({ ok: true, port: PORT, urls });
  });

  app.get('/api/rooms/:code/exists', (req, res) => {
    const code = sanitizeCode(req.params.code);
    res.json({ ok: true, exists: rooms.has(code) });
  });

  // HTTP fallback endpoints backed by the exact same authoritative Room state as /ws
  app.post('/api/rooms', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const sessionId = String(body.sessionId || crypto.randomBytes(8).toString('hex')).slice(0, 64);
    const room = createRoom(String(body.name || ''), sessionId, null);
    const me = room.players[0];
    res.json({
      ok: true,
      playerId: me.id,
      sessionId: me.sessionId,
      room: serializeRoom(room),
      state: serializeGame(room),
    });
  });

  app.post('/api/rooms/:code/join', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = joinOrReconnectRoom(req.params.code, body.name, body.sessionId, null);
    if (!result.ok) {
      res.status(result.errorCode === 'ROOM_NOT_FOUND' ? 404 : 400).json({
        ok: false,
        errorCode: result.errorCode,
        message: result.message,
      });
      return;
    }
    res.json({
      ok: true,
      playerId: result.player.id,
      sessionId: result.player.sessionId,
      room: serializeRoom(result.room),
      state: serializeGame(result.room),
    });
  });

  app.post('/api/rooms/:code/sync', (req, res) => {
    const code = sanitizeCode(req.params.code);
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ ok: false, errorCode: 'ROOM_NOT_FOUND', message: 'هاد الكود ما كاينش! تأكد من الكود.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const sessionId = String(body.sessionId || '').slice(0, 64);
    const player = room.players.find((p) => p.sessionId === sessionId);
    if (!player) {
      res.status(404).json({ ok: false, errorCode: 'ROOM_NOT_FOUND', message: 'اللاعب ما بقاش فالبيت.' });
      return;
    }
    player.lastSeenAt = Date.now();
    if (!player.connected) {
      player.connected = true;
      player.disconnectedAt = null;
      emitRoomState(room);
    }
    if (body.pose && typeof body.pose === 'object') {
      handleRoomMessage(room, player, { type: 'player:pose', ...(body.pose as Record<string, unknown>) }, null);
    }
    const events = player.eventQueue.splice(0, player.eventQueue.length);
    const peer = room.players.find((p) => p.id !== player.id && p.connected);
    res.json({
      ok: true,
      room: serializeRoom(room),
      state: serializeGame(room),
      events,
      peerPose: peer?.lastPose || null,
    });
  });

  app.post('/api/rooms/:code/action', (req, res) => {
    const code = sanitizeCode(req.params.code);
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ ok: false, errorCode: 'ROOM_NOT_FOUND', message: 'هاد الكود ما كاينش! تأكد من الكود.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const sessionId = String(body.sessionId || '').slice(0, 64);
    const player = room.players.find((p) => p.sessionId === sessionId);
    if (!player) {
      res.status(404).json({ ok: false, errorCode: 'ROOM_NOT_FOUND', message: 'اللاعب ما بقاش فالبيت.' });
      return;
    }
    handleRoomMessage(room, player, body, null);
    if (!rooms.has(code)) {
      res.json({ ok: true, left: true, events: [] });
      return;
    }
    const events = player.eventQueue.splice(0, player.eventQueue.length);
    res.json({
      ok: true,
      room: serializeRoom(room),
      state: serializeGame(room),
      events,
    });
  });

  app.post('/api/rooms/:code/leave', (req, res) => {
    const code = sanitizeCode(req.params.code);
    const room = rooms.get(code);
    if (room) {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const sessionId = String(body.sessionId || '').slice(0, 64);
      const player = room.players.find((p) => p.sessionId === sessionId);
      if (player) removePlayerFromRoom(room, player);
    }
    res.json({ ok: true });
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // HMR is disabled in this environment; stub /@vite/client so Vite 8 does not open a dead
    // HMR WebSocket on port 24678 or throw unhandled rejections, while keeping dev CSS injection intact.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = void 0; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends (globalThis.HTMLElement || class {}) {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 64 * 1024,
    perMessageDeflate: false,
  });
  const aliveMap = new WeakMap<WebSocket, boolean>();

  // Heartbeat keeps mobile carrier/NAT and proxy connections alive and prunes dead sockets
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (aliveMap.get(client) === false) {
        client.terminate();
        continue;
      }
      aliveMap.set(client, false);
      try {
        client.ping();
      } catch {
        // Ignore broken socket errors
      }
    }
  }, 20_000);

  wss.on('error', (err) => {
    console.warn('WebSocketServer error:', err.message);
  });

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws: WebSocket) => {
    // Disable Nagle's algorithm so small rapid movement frames flush immediately
    const rawSock = (ws as unknown as { _socket?: { setNoDelay?: (on: boolean) => void } })._socket;
    rawSock?.setNoDelay?.(true);
    aliveMap.set(ws, true);
    ws.on('pong', () => aliveMap.set(ws, true));
    ws.on('error', () => {
      // Ignore client TCP reset / malformed frame errors cleanly
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const type = String(msg.type || '');

      if (type === 'ping') {
        send(ws, { type: 'pong', ts: Date.now() });
        const metaPing = wsMeta.get(ws);
        if (metaPing) {
          const r = rooms.get(metaPing.roomCode);
          const pl = r?.players.find((p) => p.id === metaPing.playerId);
          if (pl) pl.lastSeenAt = Date.now();
        }
        return;
      }

      if (type === 'room:create') {
        detachWsFromRoom(ws);
        const sessionId = String(msg.sessionId || crypto.randomBytes(8).toString('hex')).slice(0, 64);
        const room = createRoom(String(msg.name || ''), sessionId, ws);
        const me = room.players[0];
        send(ws, {
          type: 'room:joined',
          playerId: me.id,
          sessionId: me.sessionId,
          room: serializeRoom(room),
          state: serializeGame(room),
        });
        return;
      }

      if (type === 'room:join') {
        const result = joinOrReconnectRoom(msg.code, msg.name, msg.sessionId, ws);
        if (!result.ok) {
          send(ws, {
            type: 'room:error',
            errorCode: result.errorCode,
            message: result.message,
          });
          return;
        }
        send(ws, {
          type: 'room:joined',
          playerId: result.player.id,
          sessionId: result.player.sessionId,
          room: serializeRoom(result.room),
          state: serializeGame(result.room),
        });
        return;
      }

      const meta = wsMeta.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player) return;

      handleRoomMessage(room, player, msg, ws);
    });

    ws.on('close', () => {
      const meta = wsMeta.get(ws);
      if (!meta) return;
      wsMeta.delete(ws);
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === meta.playerId);
      // Ignore stale socket close if player already reconnected on a newer socket
      if (!player || player.ws !== ws) return;
      disconnectPlayer(room, player);
    });
  });

  server.on('error', (err) => {
    console.error('HTTP server error:', err.message);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Moul Lhanout server listening on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(heartbeat);
    for (const client of wss.clients) {
      try {
        client.close(1001, 'Server restarting');
      } catch {
        // Ignore close errors
      }
    }
    wss.close(() => {
      server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
