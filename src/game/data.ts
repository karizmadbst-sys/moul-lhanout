export type GameMode = 'title' | 'playing' | 'drawer' | 'scale' | 'phone' | 'paused' | 'sleep';
export type DayPhase = 'morning' | 'golden' | 'evening';
export type ToastType = 'info' | 'good' | 'warn';
export type InteractType =
  | 'product'
  | 'counter'
  | 'scale'
  | 'register'
  | 'payment'
  | 'shutter'
  | 'home_door'
  | 'shop_door'
  | 'bed'
  | 'alarm_clock'
  | 'friend_room_door'
  | 'delivery';
export type PlayerLocation = 'shop' | 'home';
export type PlayerRole = 'cashier' | 'helper';
export type CustomerPhase =
  | 'entering'
  | 'waiting'
  | 'paying'
  | 'leaving_happy'
  | 'leaving_angry';

export interface Product {
  id: string;
  name: string;
  arabic: string;
  price: number;
  wholesalePrice: number;
  maxStock: number;
  category: 'dry' | 'bread' | 'fridge' | 'island' | 'back' | 'fruit';
  color: string;
  accent: string;
  shelfLabel: string;
  shortHint: string;
  isWeighted?: boolean;
}

export interface CarriedItem {
  productId: string;
  /** For weighted fruit: 0 means unweighed (must weigh on scale), 1/2/3/etc means weighed kg. */
  weightKg?: number;
}

export function encodeCarriedKey(item: CarriedItem): string {
  if (item.weightKg !== undefined) {
    return `${item.productId}:${item.weightKg}`;
  }
  return item.productId;
}

export function decodeCarriedKey(raw: string): CarriedItem {
  const parts = String(raw).split(':');
  const productId = parts[0];
  if (parts.length > 1) {
    const w = Number(parts[1]);
    return { productId, weightKg: Number.isFinite(w) ? w : 0 };
  }
  return { productId };
}

export function formatWeightBadge(kg?: number): string {
  if (kg === undefined || kg <= 0) return '⚖';
  const rounded = Math.round(kg * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}kg`;
}

export type DeliveryPhase = 'idle' | 'arriving' | 'unloading' | 'leaving';

export interface DeliveryOrderState {
  phase: DeliveryPhase;
  items: Record<string, number>;
  totalCost: number;
  etaSeconds: number;
  orderedAt: number;
}

export interface PhoneMessage {
  id: string;
  sender: string;
  text: string;
  time: string;
  unread?: boolean;
}

export const SUPPLIER_CONTACT = {
  name: 'مول السلعة (السي مصطفى)',
  shortName: 'مول السلعة',
  phone: '06 61 48 92 15',
  role: 'موزع الجملة • فارغو',
  greeting: 'الو السلام خويا مول الحانوت! شنو خاصك من السلعة نجيبو ليك دابا؟',
};

export interface Denomination {
  value: number;
  label: string;
  type: 'bill' | 'coin';
  color: string;
  accent: string;
}

export type CustomerPersonalityType =
  | 'elder_male'
  | 'elder_female'
  | 'adult_woman'
  | 'young_boy'
  | 'young_man'
  | 'adult_man'
  | 'impatient';

export interface CustomerArch {
  id: string;
  name: string;
  arabic: string;
  role: string;
  personalityType: CustomerPersonalityType;
  gender: 'male' | 'female';
  ageGroup: 'elder' | 'adult' | 'young' | 'kid';
  heightScale: number;
  buildScale: number;
  skinTone: string;
  outfitStyle: 'djellaba' | 'casual' | 'modern' | 'kid' | 'smart';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  shoeColor: string;
  headwear: 'scarf' | 'taqiyah' | 'hair_short' | 'hijab_modern' | 'hair_curly' | 'hair_neat';
  hairColor?: string;
  hasBag?: boolean;
  hasBackpack?: boolean;
  hasPurse?: boolean;
  hasGlasses?: boolean;
  hasSunglasses?: boolean;
  hasBeard?: boolean;
  patience: number;
  payPref: number[];
  prefs: string[];
  enterLines: string[];
  greetings: string[];
  waitingLines: string[];
  impatientLines: string[];
  receivePartialLines: string[];
  payingLines: string[];
  waitingChangeLines: string[];
  happyLines: string[];
  angryLines: string[];
}

export interface OrderItemView extends Product {
  delivered: boolean;
  weightKg?: number;
}

export interface ActiveCustomerView {
  id: number;
  archId: string;
  name: string;
  arabic: string;
  role: string;
  phase: CustomerPhase;
  greeting: string;
  total: number;
  paidAmount: number;
  patienceRatio: number;
  items: OrderItemView[];
}

export interface TargetView {
  type: InteractType;
  label: string;
  productId: string | null;
}

export interface RoomPlayerView {
  id: string;
  name: string;
  role: PlayerRole;
  isHost: boolean;
  connected: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
  location: PlayerLocation;
  color: string;
  phoneNumber?: string;
}

export interface PeerCallState {
  status: 'idle' | 'outgoing' | 'incoming' | 'active';
  peerId: string;
  peerName: string;
  peerPhone: string;
  startedAt: number | null;
}

export interface CoopRoomState {
  code: string;
  started: boolean;
  players: RoomPlayerView[];
}

export interface PlayerPosePayload {
  playerId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  location: PlayerLocation;
  carried: string[];
  moving: boolean;
  seq?: number;
  ts?: number;
  vx?: number;
  vz?: number;
  speed?: number;
}

export interface SyncCustomerSnapshot {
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
}

export const SLEEP_DURATION_MS = 30 * 1000;

export interface SyncGameState {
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
  alarmRinging: boolean;
  customers: SyncCustomerSnapshot[];
  deliveredOrder: string[];
  stock: Record<string, number>;
  wholesaleSpent: number;
  delivery: DeliveryOrderState | null;
}

export interface HUDState {
  cashEarned: number;
  servedCount: number;
  missedCount: number;
  streak: number;
  dayCount: number;
  dayPhase: DayPhase;
  carried: (Product & { weightKg?: number })[];
  queueCount: number;
  target: TargetView | null;
  activeCustomer: ActiveCustomerView | null;
  location: PlayerLocation;
  shopClosed: boolean;
  canCloseShop: boolean;
  isCoop: boolean;
  myRole: PlayerRole;
  canHandleCash: boolean;
  alarmRinging: boolean;
  stock: Record<string, number>;
  wholesaleSpent: number;
  delivery: DeliveryOrderState | null;
  lowStockCount: number;
}

export interface DaySummaryState {
  dayCount: number;
  dayRevenue: number;
  dayServed: number;
  dayMissed: number;
  totalCash: number;
  bestStreak: number;
  sleepWakeAt: number | null;
  alarmRinging: boolean;
}

export interface CashBreakdown {
  bills: number[];
  coins: number[];
}

export interface DrawerState {
  customerName: string;
  customerArabic: string;
  total: number;
  paidAmount: number;
  paidBreakdown: CashBreakdown;
  changeDue: number;
  selectedChange: number[];
  selectedTotal: number;
  feedback: string;
  showMathHint: boolean;
}

export interface ScaleState {
  productId: string;
  productArabic: string;
  pricePerKg: number;
  currentKg: number;
  maxKg: number;
  targetHintKg: number | null;
  feedback: string;
}

export function formatDH(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const num = Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(2);
  return `${num} درهم`;
}

export function roleLabelAr(role: PlayerRole): string {
  return role === 'cashier' ? 'أمين الصندوق' : 'مساعد السلعة';
}

export const PRODUCTS: Product[] = [
  {
    id: 'atay',
    name: 'أتاي',
    arabic: 'أتاي',
    price: 12,
    wholesalePrice: 8,
    maxStock: 12,
    category: 'dry',
    color: '#1b6b3a',
    accent: '#d9b44a',
    shelfLabel: 'أتاي',
    shortHint: 'أتاي (الشاي)',
  },
  {
    id: 'khobz',
    name: 'الخبز',
    arabic: 'الخبز',
    price: 2,
    wholesalePrice: 1,
    maxStock: 7,
    category: 'bread',
    color: '#d49a52',
    accent: '#f0cfa0',
    shelfLabel: 'الخبز',
    shortHint: 'الخبز',
  },
  {
    id: 'danone',
    name: 'دانون',
    arabic: 'دانون',
    price: 3,
    wholesalePrice: 2,
    maxStock: 15,
    category: 'fridge',
    color: '#2c77c9',
    accent: '#ffffff',
    shelfLabel: 'دانون',
    shortHint: 'دانون',
  },
  {
    id: 'zit',
    name: 'الزيت',
    arabic: 'الزيت',
    price: 18,
    wholesalePrice: 13,
    maxStock: 12,
    category: 'dry',
    color: '#d89b1c',
    accent: '#c92a2a',
    shelfLabel: 'الزيت',
    shortHint: 'الزيت',
  },
  {
    id: 'hlib',
    name: 'الحليب',
    arabic: 'الحليب',
    price: 4,
    wholesalePrice: 2.5,
    maxStock: 12,
    category: 'fridge',
    color: '#e8f1fa',
    accent: '#1864ab',
    shelfLabel: 'الحليب',
    shortHint: 'الحليب',
  },
  {
    id: 'sokkar',
    name: 'السكر',
    arabic: 'السكر',
    price: 6,
    wholesalePrice: 4,
    maxStock: 9,
    category: 'dry',
    color: '#225ea8',
    accent: '#edf4ff',
    shelfLabel: 'السكر',
    shortHint: 'السكر',
  },
  {
    id: 'bimo',
    name: 'بيمو',
    arabic: 'بيمو',
    price: 2,
    wholesalePrice: 1,
    maxStock: 11,
    category: 'island',
    color: '#d95f24',
    accent: '#f5d08a',
    shelfLabel: 'بيمو',
    shortHint: 'بيمو',
  },
  {
    id: 'bid',
    name: 'البيض',
    arabic: 'البيض',
    price: 10,
    wholesalePrice: 7,
    maxStock: 8,
    category: 'back',
    color: '#c9a982',
    accent: '#f4e4ce',
    shelfLabel: 'البيض',
    shortHint: 'البيض',
  },
  {
    id: 'qahwa',
    name: 'القهوة',
    arabic: 'القهوة',
    price: 15,
    wholesalePrice: 10,
    maxStock: 12,
    category: 'dry',
    color: '#4a2b1d',
    accent: '#e0b857',
    shelfLabel: 'القهوة',
    shortHint: 'القهوة',
  },
  {
    id: 'ma',
    name: 'الماء',
    arabic: 'الماء',
    price: 5,
    wholesalePrice: 3,
    maxStock: 12,
    category: 'fridge',
    color: '#5ec0e8',
    accent: '#145a9e',
    shelfLabel: 'الماء',
    shortHint: 'الماء',
  },
  {
    id: 'teffah',
    name: 'التفاح',
    arabic: 'التفاح',
    price: 14,
    wholesalePrice: 9,
    maxStock: 24,
    category: 'fruit',
    color: '#d63636',
    accent: '#52a343',
    shelfLabel: 'التفاح',
    shortHint: 'التفاح (بالكيلو)',
    isWeighted: true,
  },
  {
    id: 'banane',
    name: 'البنان',
    arabic: 'البنان',
    price: 12,
    wholesalePrice: 8,
    maxStock: 24,
    category: 'fruit',
    color: '#f0c42a',
    accent: '#7a5418',
    shelfLabel: 'البنان',
    shortHint: 'البنان (بالكيلو)',
    isWeighted: true,
  },
  {
    id: 'limoun',
    name: 'الليمون',
    arabic: 'الليمون',
    price: 8,
    wholesalePrice: 5,
    maxStock: 28,
    category: 'fruit',
    color: '#f07c19',
    accent: '#3b873e',
    shelfLabel: 'الليمون',
    shortHint: 'الليمون (بالكيلو)',
    isWeighted: true,
  },
  {
    id: 'inab',
    name: 'العنب',
    arabic: 'العنب',
    price: 16,
    wholesalePrice: 11,
    maxStock: 20,
    category: 'fruit',
    color: '#6e348a',
    accent: '#67ab4b',
    shelfLabel: 'العنب',
    shortHint: 'العنب (بالكيلو)',
    isWeighted: true,
  },
];

export const PRODUCTS_BY_ID: Record<string, Product> = Object.fromEntries(
  PRODUCTS.map((p) => [p.id, p]),
);

export function createFullStock(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of PRODUCTS) {
    out[p.id] = p.maxStock;
  }
  return out;
}

export const MONEY: Denomination[] = [
  { value: 200, label: '200 درهم', type: 'bill', color: '#1c5f94', accent: '#d9b65c' },
  { value: 100, label: '100 درهم', type: 'bill', color: '#a86832', accent: '#f0d7a2' },
  { value: 50, label: '50 درهم', type: 'bill', color: '#2c7c4c', accent: '#dce0ab' },
  { value: 20, label: '20 درهم', type: 'bill', color: '#7f3867', accent: '#efc4dc' },
  { value: 10, label: '10 دراهم', type: 'coin', color: '#dfb752', accent: '#e2e7eb' },
  { value: 5, label: '5 دراهم', type: 'coin', color: '#dce2e6', accent: '#e0b84f' },
  { value: 2, label: '2 دراهم', type: 'coin', color: '#d6dce0', accent: '#8f98a0' },
  { value: 1, label: '1 درهم', type: 'coin', color: '#c7ced3', accent: '#7d868e' },
  { value: 0.5, label: '50 سنتيم', type: 'coin', color: '#cf9f68', accent: '#8c6134' },
];

export const MONEY_BY_VALUE: Record<number, Denomination> = Object.fromEntries(
  MONEY.map((m) => [m.value, m]),
);

export const CUSTOMER_ARCHETYPES: CustomerArch[] = [
  {
    id: 'lalla_fatima',
    name: 'الحاجة فاطمة',
    arabic: 'الحاجة فاطمة',
    role: 'جارة الحومة',
    personalityType: 'elder_female',
    gender: 'female',
    ageGroup: 'elder',
    heightScale: 0.94,
    buildScale: 1.08,
    skinTone: '#c89b72',
    outfitStyle: 'djellaba',
    primaryColor: '#5c3b63',
    secondaryColor: '#e8d8c3',
    accentColor: '#c9a252',
    shoeColor: '#3b2416',
    headwear: 'scarf',
    hasBag: true,
    hasGlasses: false,
    hasBeard: false,
    patience: 64,
    payPref: [20, 50, 100],
    prefs: ['atay', 'zit', 'khobz', 'sokkar', 'bid', 'hlib', 'teffah', 'limoun', 'inab'],
    enterLines: ['السلام عليكم آ ولدي، كاين شي حد هنا؟', 'صباح الخير آ ولدي، الله يعاونك على الخدمة.'],
    greetings: [
      'عافاك آ ولدي، عطيني',
      'الله يرضي عليك آ ولدي، عطيني',
    ],
    waitingLines: ['راني كنتسنّاك على خاطرك آ ولدي.', 'خود راحتك آ ولدي، ما مزروباش.'],
    impatientLines: ['واش باقي شوية آ ولدي؟ ركابيا عياو عليا.', 'سربي شوية الله يرحم الوالدين آ ولدي.'],
    receivePartialLines: ['إيه مزيان آ ولدي، الله يعاونك.', 'هادا هو، باقي غير لاخر آ ولدي.'],
    payingLines: ['حسبها مزيان آ ولدي.', 'خود حقك الله يرضي عليك.'],
    waitingChangeLines: ['آ ولدي ما تنساش الصرف الله يرضي عليك.', 'باقي ليا الصرف آ ولدي.'],
    happyLines: ['الله يرحم الوالدين آ ولدي!', 'بارك الله فيك، الله يسهل عليك.', 'يعطيك الصحة آ ولدي، بالسلامة!'],
    angryLines: [
      'واش غادي نبقى واقفة هنا حتى للعشية؟',
      'خلي عليك آ ولدي، غادي نمشي للحانوت لاخر.',
    ],
  },
  {
    id: 'ba_hassan',
    name: 'عمي حسن',
    arabic: 'عمي حسن',
    role: 'متقاعد',
    personalityType: 'elder_male',
    gender: 'male',
    ageGroup: 'elder',
    heightScale: 0.98,
    buildScale: 1.04,
    skinTone: '#bd8f64',
    outfitStyle: 'djellaba',
    primaryColor: '#c8bba1',
    secondaryColor: '#8d7d63',
    accentColor: '#6f5c41',
    shoeColor: '#5c3b20',
    headwear: 'taqiyah',
    hasBag: false,
    hasGlasses: true,
    hasBeard: true,
    patience: 60,
    payPref: [20, 50, 100],
    prefs: ['sokkar', 'atay', 'khobz', 'qahwa', 'zit', 'limoun', 'inab', 'teffah'],
    enterLines: ['السلام عليكم ورحمة الله آ ولدي.', 'بسم الله، صباح الخير آ ولدي.'],
    greetings: [
      'عافاك آ ولدي، عطيني',
      'الله يرضي عليك آ ولدي، عطيني',
    ],
    waitingLines: ['راني كنتسنّاك آ ولدي، غير بشوية عليك.', 'الله يعاونك آ ولدي، أنا واقف هنا.'],
    impatientLines: ['آ ولدي، طال عليا الوقوف شوية.', 'الله يرضي عليك، وجّد ليا غير بالخفة.'],
    receivePartialLines: ['بارك الله فيك، باقي غير شوية.', 'صافي هادا مزيان آ ولدي.'],
    payingLines: ['تفضل آ ولدي، الله يجعل البركة.', 'ها الصرف ديالك الله يحفظك.'],
    waitingChangeLines: ['آ ولدي، رجّع ليا الصرف الله يرضي عليك.', 'راني كنتسنّى الصرف ديالي آ ولدي.'],
    happyLines: ['ربي يخليك آ ولدي، الله يرضي عليك.', 'بصحتك وراحتك، بالسلامة!', 'كلشي هو هاداك، بارك الله فيك.'],
    angryLines: ['بزاف ديال التعطال آ ولدي، بالسلامة.', 'غادي نمشي للحانوت لاخر، الله يعاونك.'],
  },
  {
    id: 'youssef',
    name: 'يوسف',
    arabic: 'يوسف',
    role: 'طالب',
    personalityType: 'young_man',
    gender: 'male',
    ageGroup: 'young',
    heightScale: 1.04,
    buildScale: 0.97,
    skinTone: '#c99c74',
    outfitStyle: 'casual',
    primaryColor: '#2e5c4a',
    secondaryColor: '#2c3d55',
    accentColor: '#d9d9d9',
    shoeColor: '#2a2a2e',
    headwear: 'hair_short',
    hairColor: '#1c1510',
    hasBackpack: true,
    hasGlasses: false,
    hasBeard: false,
    patience: 44,
    payPref: [20, 50, 100],
    prefs: ['bimo', 'danone', 'ma', 'hlib', 'khobz', 'qahwa', 'banane', 'teffah'],
    enterLines: ['سلام خويا، هانية ولا والو؟', 'واش آ خويا، كلشي مزيان؟'],
    greetings: [
      'خويا عافاك، عطيني',
      'خويا، عطيني',
    ],
    waitingLines: ['واش آ خويا، باقي شوية؟', 'هانية خويا، غير جمعهم ليا عافاك.'],
    impatientLines: ['آ خويا، غير بالزربة عافاك!', 'راني غادي نتعطل على القراية خويا!'],
    receivePartialLines: ['ناضي خويا، باقي غير لاخر!', 'مزيان، كمّل ليا الله يحفظك.'],
    payingLines: ['شوف ليا الصرف إلا كان عندك خويا.', 'تفضل خويا، خود حقك.'],
    waitingChangeLines: ['خويا، الصرف عافاك باش نمشي!', 'باقي ليا الصرف آ خويا.'],
    happyLines: ['شكراً خويا، ناضي بزاف!', 'الله يعاونك خويا، تبارك الله عليك!', 'يالله بالسلامة خويا!'],
    angryLines: ['صافي خويا، ما بقاش عندي الوقت!', 'خليت ليك داكشي، بالسلامة.'],
  },
  {
    id: 'salma',
    name: 'سلمى',
    arabic: 'سلمى',
    role: 'موظفة',
    personalityType: 'adult_woman',
    gender: 'female',
    ageGroup: 'adult',
    heightScale: 0.96,
    buildScale: 0.92,
    skinTone: '#d4ab87',
    outfitStyle: 'modern',
    primaryColor: '#b87654',
    secondaryColor: '#2f3d4c',
    accentColor: '#f0e2d0',
    shoeColor: '#3f2c22',
    headwear: 'hijab_modern',
    hasPurse: true,
    hasGlasses: false,
    hasBeard: false,
    patience: 48,
    payPref: [50, 100, 20],
    prefs: ['qahwa', 'bid', 'hlib', 'danone', 'ma', 'bimo', 'teffah', 'inab', 'limoun'],
    enterLines: ['السلام عليكم، صباح الخير خويا.', 'سلام خويا، واش كاين؟'],
    greetings: [
      'عافاك خويا، عطيني',
      'عافاك، بغيت',
    ],
    waitingLines: ['راني كنتسنّاك، غير على خاطرك.', 'شوف ليا الطلب ديالي عافاك خويا.'],
    impatientLines: ['عافاك خويا زرب شوية، راني مزروبة.', 'سمح ليا خويا، واش باقي بزاف؟'],
    receivePartialLines: ['شكراً، هادا هو. باقي لاخر.', 'واخا، الله يعطيك الصحة.'],
    payingLines: ['تفضل خويا، الله يعاونك.', 'ها هما الفلوس، شكراً.'],
    waitingChangeLines: ['عافاك خويا، الصرف ديالي.', 'باقي ليا الصرف، الله يخليك.'],
    happyLines: ['شكراً بزاف خويا!', 'نهارك مبروك، بالسلامة!', 'الله يعاونك خويا!'],
    angryLines: ['سمح ليا، غادي نمشي راني مزروبة.', 'بزاف عليا هاد التسناية، بالسلامة.'],
  },
  {
    id: 'ayoub',
    name: 'أيوب',
    arabic: 'أيوب',
    role: 'دري صغير',
    personalityType: 'young_boy',
    gender: 'male',
    ageGroup: 'kid',
    heightScale: 0.72,
    buildScale: 0.85,
    skinTone: '#d2a278',
    outfitStyle: 'kid',
    primaryColor: '#2979b9',
    secondaryColor: '#3f4752',
    accentColor: '#f2c14e',
    shoeColor: '#c93a2b',
    headwear: 'hair_curly',
    hairColor: '#1f160e',
    hasGlasses: false,
    hasBeard: false,
    patience: 48,
    payPref: [10, 20, 50],
    prefs: ['bimo', 'danone', 'ma', 'khobz', 'hlib', 'sokkar', 'banane', 'teffah'],
    enterLines: ['عمي عمي! السلام عليكم!', 'السلام عمي!'],
    greetings: [
      'عمي عافاك، عطيني',
      'عمي، عطيني',
    ],
    waitingLines: ['عمي، أنا كنتسنّاك هنا!', 'واش لقيتيهوم آ عمي؟'],
    impatientLines: ['عمي عافاك، ماما كتسنّى عليا!', 'زرب شوية آ عمي!'],
    receivePartialLines: ['زوين! باقي غير لاخر عمي.', 'شكراً آ عمي!'],
    payingLines: ['ماما عطاتني هادو آ عمي.', 'تفضل عمي!'],
    waitingChangeLines: ['عمي، عطيني الصرف باش نديه لماما!', 'باقي ليا الصرف عمي!'],
    happyLines: ['شكراً آ عمي! بالسلامة!', 'يا سلام، شكراً بزاف عمي!', 'الله يعاونك عمي!'],
    angryLines: ['أنا غادي نقولها لماما!', 'تعطلتي عليا عمي، أنا مشيت!'],
  },
  {
    id: 'si_karim',
    name: 'سي كريم',
    arabic: 'سي كريم',
    role: 'مول الطوموبيل',
    personalityType: 'adult_man',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.06,
    buildScale: 1.06,
    skinTone: '#c5966b',
    outfitStyle: 'smart',
    primaryColor: '#e4e8ec',
    secondaryColor: '#2c323b',
    accentColor: '#8c2d2d',
    shoeColor: '#1e1b18',
    headwear: 'hair_neat',
    hairColor: '#241c17',
    hasGlasses: true,
    hasSunglasses: true,
    hasBeard: false,
    patience: 42,
    payPref: [100, 200, 50],
    prefs: ['hlib', 'bid', 'qahwa', 'zit', 'ma', 'atay', 'inab', 'limoun', 'banane'],
    enterLines: ['السلام عليكم خويا، كلشي مزيان؟', 'السلام عليكم.'],
    greetings: [
      'خويا عافاك، عطيني',
      'عافاك، عطيني',
    ],
    waitingLines: ['راني كنتسنّاك خويا، غير على خاطرك.', 'مكاري الطوموبيل قدام الحانوت، غير بشوية.'],
    impatientLines: ['آ خويا، واش باقي مطوّل؟', 'راني واقف فطريق، عافاك زرب شوية.'],
    receivePartialLines: ['مزيان، هادا هو. باقي لاخر.', 'يعطيك الصحة خويا.'],
    payingLines: ['تفضل خويا، خود حقك.', 'بصحتك آ خويا.'],
    waitingChangeLines: ['خويا الصرف عافاك، غادي نتحرك.', 'باقي الصرف ديالي آ خويا.'],
    happyLines: ['تبارك الله عليك، خدمة مزيانة!', 'يعطيك الصحة خويا، الله يعاونك.', 'نهارك مبروك، بالسلامة!'],
    angryLines: ['ماشي وقت هادشي، راني واقف فطريق!', 'خلي عليك خويا، بالسلامة.'],
  },
  {
    id: 'rashid_mzrob',
    name: 'رشيد',
    arabic: 'رشيد',
    role: 'زبون مزروب',
    personalityType: 'impatient',
    gender: 'male',
    ageGroup: 'adult',
    heightScale: 1.02,
    buildScale: 0.99,
    skinTone: '#b9885f',
    outfitStyle: 'casual',
    primaryColor: '#7a2525',
    secondaryColor: '#23272f',
    accentColor: '#f2b84b',
    shoeColor: '#1b1a1d',
    headwear: 'hair_short',
    hairColor: '#17120e',
    hasSunglasses: true,
    hasBeard: true,
    patience: 30,
    payPref: [50, 100, 20],
    prefs: ['qahwa', 'ma', 'bimo', 'khobz', 'hlib', 'danone', 'banane', 'limoun'],
    enterLines: ['سلام خويا، سربي عليا عافاك!', 'آ خويا، واش خدام؟ راني مزروب بزاف!'],
    greetings: [
      'خويا زرب عطيني',
      'عافاك زرب عطيني',
    ],
    waitingLines: ['آ خويا، زرب شوية!', 'يالله آ خويا، واش باقي مطوّل؟'],
    impatientLines: [
      'واش باقي بزاف؟ راني مزروب!',
      'راك عطلتي عليا، غادي نتأخر!',
      'آ خويا، زرب شوية الله يرحم الوالدين!',
    ],
    receivePartialLines: ['إيه، يالله زيد لاخر بالزربة!', 'مزيان، فيناهوا الباقي؟'],
    payingLines: ['زرب عليا فالصرف عافاك!', 'تفضل خويا، دغيا عافاك.'],
    waitingChangeLines: ['واش باقي بزاف فالصرف؟ راني مزروب!', 'راك عطلتي عليا، عطيني الصرف!'],
    happyLines: ['وأخيراً، شكراً خويا!', 'صافي مزيان، بالسلامة!', 'يعطيك الصحة، راني طاير!'],
    angryLines: ['راك عطلتي عليا بزاف! غادي نتأخر، خلي عليك!', 'لا ماشي معقول هاد التعطال، مشيت!'],
  },
];

export const CUSTOMER_ARCHETYPES_BY_ID: Record<string, CustomerArch> = Object.fromEntries(
  CUSTOMER_ARCHETYPES.map((a) => [a.id, a]),
);
