import { useEffect, useMemo, useRef, useState } from 'react';
import { shopAudio } from '../game/audio';
import {
  PRODUCTS,
  PRODUCTS_BY_ID,
  SUPPLIER_CONTACT,
  formatDH,
  roleLabelAr,
  type DeliveryOrderState,
  type HUDState,
  type PeerCallState,
  type RoomPlayerView,
} from '../game/data';
import { ProductIcon } from './ProductIcon';

type PhoneApp =
  | 'home'
  | 'phone'
  | 'shop'
  | 'camera'
  | 'track'
  | 'ledger'
  | 'messages'
  | 'settings';

type CamFilter = 'none' | 'warm' | 'bw';

interface SavedPhoto {
  id: number;
  dataUrl: string;
  time: string;
}

const PHOTOS_KEY = 'moul_lhanout_photos_v1';

const CAM_FILTER_CSS: Record<CamFilter, string> = {
  none: 'none',
  warm: 'sepia(0.28) saturate(1.22) contrast(1.06)',
  bw: 'grayscale(1) contrast(1.14)',
};

function loadSavedPhotos(): SavedPhoto[] {
  try {
    const raw = localStorage.getItem(PHOTOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

interface SmartphoneProps {
  hud: HUDState;
  muted: boolean;
  onClose: () => void;
  onOrderStock: (items: Record<string, number>) => { ok: boolean; error?: string };
  onToggleMute: () => void;
  onPreviewAlarm: () => void;
  onUnloadDelivery: () => void;
  onRenderCameraFrame: (
    canvas: HTMLCanvasElement,
    opts: { zoom: number; flip: boolean; filter: string },
  ) => boolean;
  onCameraLookDrag: (dx: number, dy: number) => void;
  onOpenLayoutEditor?: () => void;
  myPhone?: string;
  peerPlayer?: RoomPlayerView | null;
  peerCall?: PeerCallState;
  micMuted?: boolean;
  micSpeaking?: boolean;
  onCallPeer?: () => void;
  onAcceptPeerCall?: () => void;
  onDeclinePeerCall?: () => void;
  onEndPeerCall?: () => void;
  onToggleMic?: () => void;
  onCopyText?: (text: string, label: string) => void;
}

function PhoneIconSvg({ kind }: { kind: Exclude<PhoneApp, 'home'> }) {
  switch (kind) {
    case 'phone':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
      );
    case 'shop':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case 'camera':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
      );
    case 'track':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
          <path d="M15 18H9" />
          <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
          <circle cx="17" cy="18" r="2" />
          <circle cx="7" cy="18" r="2" />
        </svg>
      );
    case 'ledger':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" x2="18" y1="20" y2="10" />
          <line x1="12" x2="12" y1="20" y2="4" />
          <line x1="6" x2="6" y1="20" y2="14" />
        </svg>
      );
    case 'messages':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <path d="M8 10h.01M12 10h.01M16 10h.01" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
}

function ProductGlyph({ id, color, accent }: { id: string; color: string; accent: string }) {
  return (
    <span
      className="phone-prod-glyph"
      style={{ background: '#fffaf0', borderColor: color, boxShadow: `inset 0 0 0 1px ${accent}` }}
    >
      <ProductIcon id={id} size={26} />
    </span>
  );
}

const DAY_CLOCK_MAP: Record<HUDState['dayPhase'], string> = {
  morning: '08:45',
  golden: '16:20',
  evening: '20:15',
};

function deliveryPhaseLabel(delivery: DeliveryOrderState | null): string {
  if (!delivery || delivery.phase === 'idle') return 'ما كاين حتى طلبية دابا';
  if (delivery.phase === 'arriving') return 'الفارغو ف الطريق لعندك';
  if (delivery.phase === 'unloading') return 'وصل قدام الحانوت! فرغ الصناديق';
  return 'بالصحة! الفارغو راجع';
}

export function Smartphone({
  hud,
  muted,
  onClose,
  onOrderStock,
  onToggleMute,
  onPreviewAlarm,
  onUnloadDelivery,
  onRenderCameraFrame,
  onCameraLookDrag,
  onOpenLayoutEditor,
  myPhone,
  peerPlayer,
  peerCall,
  micMuted = true,
  micSpeaking = false,
  onCallPeer,
  onAcceptPeerCall,
  onDeclinePeerCall,
  onEndPeerCall,
  onToggleMic,
  onCopyText,
}: SmartphoneProps) {
  const [app, setApp] = useState<PhoneApp>('home');
  const [phoneTab, setPhoneTab] = useState<'contacts' | 'keypad'>('contacts');
  const [dialed, setDialed] = useState('');
  const [callState, setCallState] = useState<'idle' | 'ringing' | 'connected'>('idle');
  const [callSecs, setCallSecs] = useState(0);
  const [peerCallSecs, setPeerCallSecs] = useState(0);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [orderError, setOrderError] = useState('');

  useEffect(() => {
    if (peerCall && peerCall.status !== 'idle') {
      setApp('phone');
    }
    if (peerCall?.status !== 'active' || !peerCall.startedAt) {
      setPeerCallSecs(0);
      return;
    }
    const update = () => {
      setPeerCallSecs(Math.max(0, Math.floor((Date.now() - peerCall.startedAt!) / 1000)));
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [peerCall?.status, peerCall?.startedAt]);

  // Camera app state
  const [camZoom, setCamZoom] = useState<1 | 1.5 | 2>(1);
  const [camFlip, setCamFlip] = useState(false);
  const [camFilter, setCamFilter] = useState<CamFilter>('none');
  const [camGrid, setCamGrid] = useState(false);
  const [camFlash, setCamFlash] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [selectedPhotoId, setSelectedPhotoId] = useState<number | null>(null);
  const [photos, setPhotos] = useState<SavedPhoto[]>(() => loadSavedPhotos());
  const camCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const camDragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  const callTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);

  const stopCallTimers = () => {
    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    if (connectTimerRef.current !== null) {
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopCallTimers();
  }, []);

  // Keep camera viewfinder live at ~18 fps while Camera app is open
  useEffect(() => {
    if (app !== 'camera' || galleryOpen) return;
    let cancelled = false;
    let lastDraw = 0;
    let rafId = 0;
    const drawLoop = (now: number) => {
      if (cancelled) return;
      if (now - lastDraw >= 55) {
        lastDraw = now;
        if (camCanvasRef.current) {
          onRenderCameraFrame(camCanvasRef.current, {
            zoom: camZoom,
            flip: camFlip,
            filter: CAM_FILTER_CSS[camFilter],
          });
        }
      }
      rafId = requestAnimationFrame(drawLoop);
    };
    rafId = requestAnimationFrame(drawLoop);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [app, galleryOpen, camZoom, camFlip, camFilter, onRenderCameraFrame]);

  const persistPhotos = (next: SavedPhoto[]) => {
    setPhotos(next);
    try {
      localStorage.setItem(PHOTOS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const takePhoto = () => {
    const canvas = camCanvasRef.current;
    if (!canvas) return;
    onRenderCameraFrame(canvas, {
      zoom: camZoom,
      flip: camFlip,
      filter: CAM_FILTER_CSS[camFilter],
    });
    shopAudio.unlock();
    shopAudio.playCameraShutter();
    setCamFlash(true);
    window.setTimeout(() => setCamFlash(false), 180);
    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      const entry: SavedPhoto = {
        id: Date.now(),
        dataUrl,
        time: DAY_CLOCK_MAP[hud.dayPhase],
      };
      persistPhotos([entry, ...photos].slice(0, 8));
    } catch {
      // Ignore canvas export failures
    }
  };

  const openApp = (next: PhoneApp) => {
    shopAudio.playPhoneTap();
    setOrderError('');
    setGalleryOpen(false);
    setSelectedPhotoId(null);
    setApp(next);
  };

  const startSupplierCall = () => {
    shopAudio.unlock();
    shopAudio.playPhoneRing();
    setCallState('ringing');
    setCallSecs(0);
    stopCallTimers();
    connectTimerRef.current = window.setTimeout(() => {
      shopAudio.playPhoneConnect();
      setCallState('connected');
      callTimerRef.current = window.setInterval(() => {
        setCallSecs((s) => s + 1);
      }, 1000);
    }, 1850);
  };

  const endCall = () => {
    stopCallTimers();
    shopAudio.playPhoneTap();
    setCallState('idle');
    setCallSecs(0);
  };

  const handleDialSubmit = () => {
    const clean = dialed.replace(/\D/g, '');
    const peerClean = (peerPlayer?.phoneNumber || '').replace(/\D/g, '');
    if (peerClean && (clean === peerClean || (clean.length >= 6 && peerClean.endsWith(clean)))) {
      if (onCallPeer) {
        onCallPeer();
        setDialed('');
      }
      return;
    }
    if (clean === '0661489215' || clean.endsWith('489215')) {
      startSupplierCall();
    } else if (clean.length > 0) {
      shopAudio.playWrongItem();
      setDialed('');
    }
  };

  const adjustCart = (productId: string, delta: number) => {
    const prod = PRODUCTS_BY_ID[productId];
    if (!prod) return;
    const currentStock = hud.stock[productId] ?? 0;
    const maxBuy = Math.max(0, prod.maxStock - currentStock);
    setOrderError('');
    shopAudio.playPhoneTap();
    setCart((prev) => {
      const next = Math.max(0, Math.min(maxBuy, (prev[productId] ?? 0) + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const fillMissing = () => {
    shopAudio.playPhoneTap();
    setOrderError('');
    const next: Record<string, number> = {};
    for (const prod of PRODUCTS) {
      const missing = Math.max(0, prod.maxStock - (hud.stock[prod.id] ?? 0));
      if (missing > 0) next[prod.id] = missing;
    }
    setCart(next);
  };

  const cartSummary = useMemo(() => {
    let units = 0;
    let cost = 0;
    let sellValue = 0;
    for (const [pid, qty] of Object.entries(cart)) {
      const p = PRODUCTS_BY_ID[pid];
      if (!p || qty <= 0) continue;
      units += qty;
      cost += qty * p.wholesalePrice;
      sellValue += qty * p.price;
    }
    cost = Math.round(cost * 100) / 100;
    sellValue = Math.round(sellValue * 100) / 100;
    return {
      units,
      cost,
      expectedProfit: Math.round((sellValue - cost) * 100) / 100,
    };
  }, [cart]);

  const submitOrder = () => {
    const res = onOrderStock(cart);
    if (!res.ok) {
      setOrderError(res.error || 'وقع مشكل فالطلبية.');
      return;
    }
    setCart({});
    setOrderError('');
    endCall();
    setApp('track');
  };

  const lowProducts = PRODUCTS.filter((p) => (hud.stock[p.id] ?? 0) <= 3);
  const netProfit = Math.round((hud.cashEarned + hud.wholesaleSpent - hud.wholesaleSpent) * 100) / 100;

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const messages = useMemo(() => {
    const list: { id: string; sender: string; time: string; body: string; urgent?: boolean }[] = [];
    if (hud.delivery?.phase === 'unloading') {
      list.push({
        id: 'arrived',
        sender: SUPPLIER_CONTACT.shortName,
        time: 'دابا',
        body: 'وصلت بالفارغو قدام الباب! قرب للصناديق وكليكي [E] باش تعمر الرفوف.',
        urgent: true,
      });
    } else if (hud.delivery?.phase === 'arriving') {
      list.push({
        id: 'otw',
        sender: SUPPLIER_CONTACT.shortName,
        time: 'دابا',
        body: `الطريق عامرة شوية، ها أنا واصل بالفارغو فـ ${Math.ceil(hud.delivery.etaSeconds)} ثانية.`,
      });
    }
    if (lowProducts.length > 0) {
      list.push({
        id: 'low',
        sender: 'تنبيه الرفوف',
        time: DAY_CLOCK_MAP[hud.dayPhase],
        body: `السلعة قريبة تسالي: ${lowProducts.map((p) => p.arabic).join('، ')}. عيط على ${SUPPLIER_CONTACT.phone}.`,
        urgent: true,
      });
    }
    list.push({
      id: 'welcome',
      sender: SUPPLIER_CONTACT.shortName,
      time: '08:00',
      body: `السلام أخويا! وقتما خاصاتك السلعة بثمن الجملة صوني عليا فـ ${SUPPLIER_CONTACT.phone} نجيبها ليك حتى لباب الحانوت بالفارغو.`,
    });
    return list;
  }, [hud.dayPhase, hud.delivery, lowProducts]);

  const apps: {
    id: Exclude<PhoneApp, 'home'>;
    label: string;
    bg: string;
    badge?: number;
    pulse?: boolean;
  }[] = [
    {
      id: 'phone',
      label: 'الهاتف',
      bg: 'linear-gradient(145deg, #25d366, #128c45)',
    },
    {
      id: 'shop',
      label: 'السلعة',
      bg: 'linear-gradient(145deg, #f59e0b, #b45309)',
      badge: hud.lowStockCount > 0 ? hud.lowStockCount : undefined,
    },
    {
      id: 'camera',
      label: 'الكاميرا',
      bg: 'linear-gradient(145deg, #334155, #0f172a)',
    },
    {
      id: 'track',
      label: 'الفارغو',
      bg: 'linear-gradient(145deg, #3b82f6, #1d4ed8)',
      pulse: Boolean(hud.delivery && hud.delivery.phase !== 'idle'),
    },
    {
      id: 'ledger',
      label: 'الحسابات',
      bg: 'linear-gradient(145deg, #eab308, #a16207)',
    },
    {
      id: 'messages',
      label: 'الرسائل',
      bg: 'linear-gradient(145deg, #14b8a6, #0f766e)',
      badge: lowProducts.length > 0 || hud.delivery?.phase === 'unloading' ? 1 : undefined,
    },
    {
      id: 'settings',
      label: 'إعدادات',
      bg: 'linear-gradient(145deg, #64748b, #334155)',
    },
  ];

  const trackStep =
    !hud.delivery || hud.delivery.phase === 'idle'
      ? 0
      : hud.delivery.phase === 'arriving'
        ? 1
        : hud.delivery.phase === 'unloading'
          ? 2
          : 3;

  return (
    <section
      id="smartphone-overlay"
      className="phone-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          endCall();
          onClose();
        }
      }}
    >
      <div className="phone-shell" role="dialog" aria-label="هاتف مول الحانوت">
        {/* Top hardware bezel & dynamic island with front camera lens */}
        <div className="phone-notch" aria-hidden="true">
          <span className="phone-speaker" />
          <span className="phone-front-lens" />
        </div>

        {/* Status Bar */}
        <div className="phone-status-bar">
          <span className="phone-time">{DAY_CLOCK_MAP[hud.dayPhase]}</span>
          <div className="phone-status-icons">
            <span className="phone-signal">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className="phone-5g">4G</span>
            <span className="phone-battery">
              <b />
            </span>
          </div>
        </div>

        {/* Screen Content */}
        <div className={`phone-screen ${app === 'home' ? 'is-home' : ''}`}>
          {/* HOME SCREEN */}
          {app === 'home' && (
            <div className="phone-home">
              <div className="phone-widget">
                <div className="phone-widget-top">
                  <span>نهار {hud.dayCount}</span>
                  <strong>{formatDH(hud.cashEarned)}</strong>
                </div>
                <div className="phone-widget-sub">
                  {hud.delivery?.phase === 'unloading'
                    ? '🚚 الفارغو واقف قدام الباب!'
                    : hud.delivery?.phase === 'arriving'
                      ? `🚚 جاي فـ ${Math.ceil(hud.delivery.etaSeconds)} ثانية`
                      : hud.lowStockCount > 0
                        ? `⚠️ ${hud.lowStockCount} سلعة قريبة تسالي`
                        : '✅ جميع الرفوف عامرين'}
                </div>
              </div>

              <div className="phone-app-grid">
                {apps.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="phone-app-tile"
                    onClick={() => openApp(item.id)}
                  >
                    <span
                      className={`phone-app-icon${item.pulse ? ' is-pulsing' : ''}`}
                      style={{ background: item.bg }}
                    >
                      <PhoneIconSvg kind={item.id} />
                      {item.badge !== undefined && (
                        <em className="phone-app-badge">{item.badge}</em>
                      )}
                      {item.pulse && <em className="phone-live-dot" />}
                    </span>
                    <span className="phone-app-label">{item.label}</span>
                  </button>
                ))}
              </div>

              {/* Bottom dock */}
              <div className="phone-dock">
                {(['phone', 'shop', 'camera', 'track'] as const).map((id) => {
                  const meta = apps.find((a) => a.id === id)!;
                  return (
                    <button
                      key={`dock-${id}`}
                      type="button"
                      className="phone-dock-btn"
                      style={{ background: meta.bg }}
                      onClick={() => openApp(id)}
                      aria-label={meta.label}
                    >
                      <PhoneIconSvg kind={id} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* APP HEADER (non-home, non-camera) */}
          {app !== 'home' && app !== 'camera' && callState === 'idle' && (
            <div className="phone-app-header">
              <button
                type="button"
                className="phone-back-btn"
                onClick={() => openApp('home')}
              >
                ‹
              </button>
              <strong>{apps.find((a) => a.id === app)?.label}</strong>
              <span className="phone-header-bal">{formatDH(hud.cashEarned)}</span>
            </div>
          )}

          {/* PHONE / CONTACTS / DIALER APP */}
          {app === 'phone' && (
            <div className="phone-app-body">
              {peerCall && peerCall.status !== 'idle' ? (
                <div className="phone-call-screen">
                  <div
                    className={`call-avatar peer${
                      peerCall.status === 'outgoing' || peerCall.status === 'incoming'
                        ? ' ringing'
                        : peerPlayer?.voiceSpeaking || micSpeaking
                          ? ' speaking'
                          : ''
                    }`}
                  >
                    {(peerCall.peerName || 'ص').charAt(0)}
                  </div>
                  <h3>{peerCall.peerName}</h3>
                  <div className="call-number" dir="ltr">
                    {peerCall.peerPhone || peerPlayer?.phoneNumber || ''}
                  </div>
                  <div className="call-status">
                    {peerCall.status === 'outgoing'
                      ? 'كيتصوني لصاحبك...'
                      : peerCall.status === 'incoming'
                        ? 'مكالمة واردة من صاحبك!'
                        : `صوت مباشر • ${formatTimer(peerCallSecs)}`}
                  </div>

                  {peerCall.status === 'active' && (
                    <div className="peer-call-voice-bar">
                      <span className={`voice-dot${!micMuted ? ' live' : ''}`}>
                        {micMuted ? '🔇 المايك مسدود' : micSpeaking ? '🎙️ كتهضر دابا...' : '🎙️ المايك شغال'}
                      </span>
                      <span className={`voice-dot${peerPlayer?.voiceSpeaking ? ' live' : ''}`}>
                        {peerPlayer?.voiceSpeaking ? `🔊 ${peerCall.peerName} كيهضر` : `👂 كتسمع ${peerCall.peerName}`}
                      </span>
                    </div>
                  )}

                  <div className="peer-call-controls">
                    {peerCall.status === 'incoming' ? (
                      <>
                        <button
                          type="button"
                          className="call-answer-btn"
                          onClick={onAcceptPeerCall}
                          aria-label="جاوب على المكالمة"
                        >
                          <PhoneIconSvg kind="phone" />
                        </button>
                        <button
                          type="button"
                          className="call-hangup-btn"
                          onClick={onDeclinePeerCall}
                          aria-label="قطع المكالمة"
                        >
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
                          </svg>
                        </button>
                      </>
                    ) : (
                      <>
                        {peerCall.status === 'active' && onToggleMic && (
                          <button
                            type="button"
                            className={`call-mute-btn${micMuted ? ' muted' : ''}`}
                            onClick={onToggleMic}
                            aria-label={micMuted ? 'شعل المايك' : 'سكت المايك'}
                          >
                            {micMuted ? '🔇' : '🎙️'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="call-hangup-btn"
                          onClick={onEndPeerCall}
                          aria-label="قطع المكالمة"
                        >
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
                          </svg>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : callState !== 'idle' ? (
                <div className="phone-call-screen">
                  <div className={`call-avatar${callState === 'ringing' ? ' ringing' : ''}`}>
                    م
                  </div>
                  <h3>{SUPPLIER_CONTACT.name}</h3>
                  <div className="call-number" dir="ltr">
                    {SUPPLIER_CONTACT.phone}
                  </div>
                  <div className="call-status">
                    {callState === 'ringing'
                      ? 'كيتصوني...'
                      : `مكالمة شغالة • ${formatTimer(callSecs)}`}
                  </div>

                  {callState === 'connected' && (
                    <div className="call-bubble">
                      <p>{SUPPLIER_CONTACT.greeting}</p>
                      <button
                        type="button"
                        className="phone-primary-btn"
                        onClick={() => {
                          endCall();
                          setApp('shop');
                        }}
                      >
                        📦 ختار السلعة بثمن الجملة
                      </button>
                    </div>
                  )}

                  <button type="button" className="call-hangup-btn" onClick={endCall}>
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
                    </svg>
                  </button>
                </div>
              ) : (
                <>
                  <div className="phone-tabs">
                    <button
                      type="button"
                      className={phoneTab === 'contacts' ? 'active' : ''}
                      onClick={() => {
                        shopAudio.playPhoneTap();
                        setPhoneTab('contacts');
                      }}
                    >
                      جهات الاتصال
                    </button>
                    <button
                      type="button"
                      className={phoneTab === 'keypad' ? 'active' : ''}
                      onClick={() => {
                        shopAudio.playPhoneTap();
                        setPhoneTab('keypad');
                      }}
                    >
                      لوحة الأرقام
                    </button>
                  </div>

                  {phoneTab === 'contacts' ? (
                    <div className="phone-contacts">
                      {myPhone && (
                        <div className="my-phone-card">
                          <div>
                            <small>نمرتي فالحانوت</small>
                            <strong dir="ltr">{myPhone}</strong>
                          </div>
                          <button
                            type="button"
                            className="contact-copy-btn"
                            onClick={() => onCopyText?.(myPhone, 'نمرتك')}
                          >
                            نسخ
                          </button>
                        </div>
                      )}

                      {peerPlayer && (
                        <div className="contact-card peer-featured">
                          <div className="contact-avatar peer">
                            {(peerPlayer.name || 'ص').charAt(0)}
                          </div>
                          <div className="contact-info">
                            <strong>{peerPlayer.name}</strong>
                            <small>
                              صاحبك • {roleLabelAr(peerPlayer.role)}{' '}
                              {peerPlayer.connected ? '🟢' : '⚫'}
                            </small>
                            <span className="contact-num" dir="ltr">
                              {peerPlayer.phoneNumber || '—'}
                            </span>
                          </div>
                          <div className="contact-actions-col">
                            <button
                              type="button"
                              className="contact-call-btn peer"
                              disabled={!peerPlayer.connected || !onCallPeer}
                              onClick={onCallPeer}
                              aria-label={`عيط لـ ${peerPlayer.name}`}
                            >
                              <PhoneIconSvg kind="phone" />
                            </button>
                            {peerPlayer.phoneNumber && (
                              <button
                                type="button"
                                className="contact-copy-mini"
                                onClick={() => onCopyText?.(peerPlayer.phoneNumber!, `نمرة ${peerPlayer.name}`)}
                              >
                                نسخ
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="contact-card featured">
                        <div className="contact-avatar supplier">م</div>
                        <div className="contact-info">
                          <strong>{SUPPLIER_CONTACT.name}</strong>
                          <small>{SUPPLIER_CONTACT.role}</small>
                          <span className="contact-num" dir="ltr">
                            {SUPPLIER_CONTACT.phone}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="contact-call-btn"
                          onClick={startSupplierCall}
                          aria-label="اتصل بمول السلعة"
                        >
                          <PhoneIconSvg kind="phone" />
                        </button>
                      </div>

                      <div className="contact-card">
                        <div className="contact-avatar fruit">ف</div>
                        <div className="contact-info">
                          <strong>مول الفواكه (الحاج علي)</strong>
                          <small>كروسة الديسير قدام الحانوت</small>
                          <span className="contact-num" dir="ltr">
                            06 72 19 34 08
                          </span>
                        </div>
                      </div>

                      <div className="contact-card">
                        <div className="contact-avatar neighbor">ج</div>
                        <div className="contact-info">
                          <strong>الحاجة فاطمة</strong>
                          <small>جارة الحومة</small>
                          <span className="contact-num" dir="ltr">
                            06 54 80 11 29
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="phone-dialer">
                      <div className="dial-display" dir="ltr">
                        {dialed || peerPlayer?.phoneNumber || '06 61 48 92 15'}
                      </div>
                      <div className="dial-pad">
                        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((k) => (
                          <button
                            key={k}
                            type="button"
                            className="dial-key"
                            onClick={() => {
                              shopAudio.playPhoneTap();
                              setDialed((prev) => (prev.length < 10 ? prev + k : prev));
                            }}
                          >
                            {k}
                          </button>
                        ))}
                      </div>
                      <div className="dial-actions">
                        <button
                          type="button"
                          className="dial-fill-btn"
                          onClick={() => setDialed('0661489215')}
                        >
                          مول السلعة
                        </button>
                        {peerPlayer?.phoneNumber && (
                          <button
                            type="button"
                            className="dial-fill-btn peer"
                            onClick={() => setDialed(peerPlayer.phoneNumber!.replace(/\D/g, ''))}
                          >
                            صاحبي
                          </button>
                        )}
                        <button type="button" className="dial-call-btn" onClick={handleDialSubmit}>
                          <PhoneIconSvg kind="phone" />
                        </button>
                        <button
                          type="button"
                          className="dial-del-btn"
                          onClick={() => setDialed((prev) => prev.slice(0, -1))}
                        >
                          ⌫
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* WHOLESALE ORDER APP */}
          {app === 'shop' && (
            <div className="phone-app-body with-footer">
              <div className="shop-toolbar">
                <span className="shop-wholesale-note">
                  ثمن الجملة <strong>أقل</strong> من ثمن البيع
                </span>
                <button type="button" className="shop-fill-btn" onClick={fillMissing}>
                  عمر الناقص
                </button>
              </div>

              {orderError && <div className="phone-error">{orderError}</div>}

              <div className="shop-list">
                {PRODUCTS.map((p) => {
                  const qty = hud.stock[p.id] ?? 0;
                  const missing = Math.max(0, p.maxStock - qty);
                  const chosen = cart[p.id] ?? 0;
                  const pct = Math.round((qty / p.maxStock) * 100);
                  const profit = Math.round((p.price - p.wholesalePrice) * 100) / 100;
                  return (
                    <div key={p.id} className={`shop-row${qty <= 3 ? ' is-low' : ''}`}>
                      <ProductGlyph id={p.id} color={p.color} accent={p.accent} />
                      <div className="shop-row-info">
                        <div className="shop-row-title">
                          <strong>{p.arabic}</strong>
                          <em className={`stock-chip${qty === 0 ? ' empty' : qty <= 3 ? ' low' : ''}`}>
                            {qty}/{p.maxStock}
                          </em>
                        </div>
                        <div className="shop-row-prices">
                          <span className="buy-p">جملة: {p.wholesalePrice} DH{p.isWeighted ? '/كغ' : ''}</span>
                          <span className="sell-p">بيع: {p.price} DH{p.isWeighted ? '/كغ' : ''}</span>
                          <span className="profit-p">+{profit}</span>
                        </div>
                        <div className="shop-stock-bar">
                          <i
                            style={{
                              width: `${pct}%`,
                              background: qty === 0 ? '#ef4444' : qty <= 3 ? '#f59e0b' : '#22c55e',
                            }}
                          />
                        </div>
                      </div>
                      <div className="shop-qty-ctrl">
                        <button
                          type="button"
                          disabled={chosen <= 0}
                          onClick={() => adjustCart(p.id, -1)}
                        >
                          −
                        </button>
                        <span>{chosen}</span>
                        <button
                          type="button"
                          disabled={chosen >= missing}
                          onClick={() => adjustCart(p.id, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="shop-checkout">
                <div className="shop-checkout-meta">
                  <span>
                    المجموع: <strong>{formatDH(cartSummary.cost)}</strong>
                  </span>
                  <small>
                    {cartSummary.units} وحدة • ربح متوقع +{formatDH(cartSummary.expectedProfit)}
                  </small>
                </div>
                <button
                  type="button"
                  className="phone-primary-btn"
                  disabled={cartSummary.units === 0 || Boolean(hud.delivery && hud.delivery.phase !== 'idle')}
                  onClick={submitOrder}
                >
                  {hud.delivery && hud.delivery.phase !== 'idle'
                    ? 'الفارغو ف الطريق'
                    : 'صيفط الفارغو'}
                </button>
              </div>
            </div>
          )}

          {/* DELIVERY TRACKER APP */}
          {app === 'track' && (
            <div className="phone-app-body">
              <div className="track-card">
                <div className="track-van-badge">
                  <PhoneIconSvg kind="track" />
                </div>
                <h3>{deliveryPhaseLabel(hud.delivery)}</h3>
                <p>
                  {hud.delivery?.phase === 'arriving'
                    ? `يوصل ف حوالي ${Math.max(1, Math.ceil(hud.delivery.etaSeconds))} ثانية`
                    : hud.delivery?.phase === 'unloading'
                      ? 'الصناديق محطوطة قدام الباب!'
                      : `نمرة السائق: ${SUPPLIER_CONTACT.phone}`}
                </p>

                <div className="track-steps">
                  {['طلبية', 'ف الطريق', 'قدام الباب', 'تم التفريغ'].map((label, idx) => (
                    <div
                      key={label}
                      className={`track-step${trackStep >= idx && hud.delivery ? ' active' : ''}`}
                    >
                      <span className="ts-dot" />
                      <small>{label}</small>
                    </div>
                  ))}
                </div>
              </div>

              {hud.delivery && (
                <div className="track-items-card">
                  <strong>الصناديق المطلوبة ({formatDH(hud.delivery.totalCost)}):</strong>
                  <div className="track-items-list">
                    {Object.entries(hud.delivery.items).map(([pid, qty]) => {
                      const p = PRODUCTS_BY_ID[pid];
                      if (!p) return null;
                      return (
                        <div key={pid} className="track-item-row">
                          <span>{p.arabic}</span>
                          <strong>× {qty}</strong>
                        </div>
                      );
                    })}
                  </div>
                  {hud.delivery.phase === 'unloading' && (
                    <button
                      type="button"
                      className="phone-primary-btn"
                      onClick={() => {
                        onUnloadDelivery();
                        onClose();
                      }}
                    >
                      📦 فرغ الصناديق دابا فالرفوف
                    </button>
                  )}
                </div>
              )}

              {!hud.delivery && (
                <button
                  type="button"
                  className="phone-primary-btn"
                  onClick={() => openApp('shop')}
                >
                  📦 طلب سلعة جديدة
                </button>
              )}
            </div>
          )}

          {/* LEDGER / ACCOUNTS APP */}
          {app === 'ledger' && (
            <div className="phone-app-body">
              <div className="ledger-grid">
                <div className="ledger-box green">
                  <small>الرصيد ف لا كيس</small>
                  <strong>{formatDH(netProfit)}</strong>
                </div>
                <div className="ledger-box amber">
                  <small>مصاريف الجملة</small>
                  <strong>{formatDH(hud.wholesaleSpent)}</strong>
                </div>
                <div className="ledger-box blue">
                  <small>الكليان لي تخدمو</small>
                  <strong>{hud.servedCount}</strong>
                </div>
                <div className="ledger-box red">
                  <small>سلعة ناقصة</small>
                  <strong>{hud.lowStockCount}</strong>
                </div>
              </div>

              <div className="ledger-stock-card">
                <strong>حالة الرفوف</strong>
                {PRODUCTS.map((p) => {
                  const qty = hud.stock[p.id] ?? 0;
                  const pct = Math.round((qty / p.maxStock) * 100);
                  return (
                    <div key={p.id} className="ledger-stock-row">
                      <span>{p.arabic}</span>
                      <div className="shop-stock-bar">
                        <i
                          style={{
                            width: `${pct}%`,
                            background: qty === 0 ? '#ef4444' : qty <= 3 ? '#f59e0b' : '#22c55e',
                          }}
                        />
                      </div>
                      <small>
                        {qty}/{p.maxStock}
                      </small>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MESSAGES APP */}
          {app === 'messages' && (
            <div className="phone-app-body">
              <div className="msg-list">
                {messages.map((m) => (
                  <div key={m.id} className={`msg-card${m.urgent ? ' urgent' : ''}`}>
                    <div className="msg-head">
                      <strong>{m.sender}</strong>
                      <small>{m.time}</small>
                    </div>
                    <p>{m.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CAMERA & GALLERY APP */}
          {app === 'camera' && (
            <div className="phone-cam-app">
              {galleryOpen ? (
                <div className="phone-gallery">
                  <div className="cam-gal-head">
                    <button
                      type="button"
                      className="cam-pill-btn"
                      onClick={() => {
                        shopAudio.playPhoneTap();
                        if (selectedPhotoId !== null) {
                          setSelectedPhotoId(null);
                        } else {
                          setGalleryOpen(false);
                        }
                      }}
                    >
                      ‹ رجوع
                    </button>
                    <strong>الصور ({photos.length})</strong>
                    <span />
                  </div>

                  {selectedPhotoId !== null ? (
                    (() => {
                      const active = photos.find((p) => p.id === selectedPhotoId);
                      if (!active) return null;
                      return (
                        <div className="cam-photo-view">
                          <img src={active.dataUrl} alt="صورة من الحانوت" />
                          <div className="cam-photo-actions">
                            <a
                              href={active.dataUrl}
                              download={`moul-lhanout-${active.id}.jpg`}
                              className="cam-action-btn save"
                            >
                              تحميل
                            </a>
                            <button
                              type="button"
                              className="cam-action-btn del"
                              onClick={() => {
                                shopAudio.playPhoneTap();
                                const next = photos.filter((p) => p.id !== active.id);
                                persistPhotos(next);
                                setSelectedPhotoId(null);
                              }}
                            >
                              مسح
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : photos.length === 0 ? (
                    <div className="cam-gal-empty">مازال ما صورتي حتى صورة!</div>
                  ) : (
                    <div className="cam-gal-grid">
                      {photos.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="cam-gal-thumb"
                          onClick={() => {
                            shopAudio.playPhoneTap();
                            setSelectedPhotoId(p.id);
                          }}
                        >
                          <img src={p.dataUrl} alt={`صورة ${p.time}`} />
                          <span>{p.time}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="cam-top-bar">
                    <button
                      type="button"
                      className="cam-pill-btn"
                      onClick={() => openApp('home')}
                    >
                      ‹
                    </button>
                    <div className="cam-filter-pills">
                      {(
                        [
                          ['none', 'عادي'],
                          ['warm', 'دافئ'],
                          ['bw', 'أبيض/أسود'],
                        ] as [CamFilter, string][]
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={camFilter === key ? 'active' : ''}
                          onClick={() => {
                            shopAudio.playPhoneTap();
                            setCamFilter(key);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className={`cam-pill-btn${camGrid ? ' active' : ''}`}
                      onClick={() => {
                        shopAudio.playPhoneTap();
                        setCamGrid((g) => !g);
                      }}
                      title="الشبكة"
                    >
                      #
                    </button>
                  </div>

                  <div
                    className="cam-viewfinder"
                    onPointerDown={(e) => {
                      camDragRef.current = { active: true, x: e.clientX, y: e.clientY };
                      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      if (!camDragRef.current.active) return;
                      const dx = e.clientX - camDragRef.current.x;
                      const dy = e.clientY - camDragRef.current.y;
                      camDragRef.current.x = e.clientX;
                      camDragRef.current.y = e.clientY;
                      onCameraLookDrag(camFlip ? -dx : dx, dy);
                    }}
                    onPointerUp={() => {
                      camDragRef.current.active = false;
                    }}
                    onPointerCancel={() => {
                      camDragRef.current.active = false;
                    }}
                  >
                    <canvas ref={camCanvasRef} width={360} height={480} />
                    {camGrid && (
                      <div className="cam-grid-lines" aria-hidden="true">
                        <i />
                        <i />
                        <b />
                        <b />
                      </div>
                    )}
                    <div className="cam-zoom-pills">
                      {([1, 1.5, 2] as const).map((z) => (
                        <button
                          key={z}
                          type="button"
                          className={camZoom === z ? 'active' : ''}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            shopAudio.playPhoneTap();
                            setCamZoom(z);
                          }}
                        >
                          {z}×
                        </button>
                      ))}
                    </div>
                    {camFlash && <div className="cam-flash" />}
                    <span className="cam-hint-pill">جرّ باش تدور الكاميرا</span>
                  </div>

                  <div className="cam-bottom-bar">
                    <button
                      type="button"
                      className="cam-thumb-btn"
                      onClick={() => {
                        shopAudio.playPhoneTap();
                        setGalleryOpen(true);
                      }}
                      title="الصور"
                    >
                      {photos[0] ? (
                        <img src={photos[0].dataUrl} alt="آخر صورة" />
                      ) : (
                        <span>🖼️</span>
                      )}
                    </button>

                    <button
                      type="button"
                      className="cam-shutter-btn"
                      onClick={takePhoto}
                      aria-label="صور"
                    >
                      <span />
                    </button>

                    <button
                      type="button"
                      className={`cam-flip-btn${camFlip ? ' active' : ''}`}
                      onClick={() => {
                        shopAudio.playPhoneTap();
                        setCamFlip((f) => !f);
                      }}
                      aria-label="قلب الكاميرا"
                      title={camFlip ? 'الكاميرا الخلفية' : 'قلب الكاميرا'}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                        <path d="M3 3v5h5" />
                        <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                        <path d="M16 16h5v5" />
                      </svg>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* SETTINGS APP */}
          {app === 'settings' && (
            <div className="phone-app-body">
              <div className="settings-list">
                <button type="button" className="settings-row" onClick={onToggleMute}>
                  <span>🔊 صوت اللعبة</span>
                  <strong>{muted ? 'مسكت' : 'شغال'}</strong>
                </button>
                <button type="button" className="settings-row" onClick={onPreviewAlarm}>
                  <span>⏰ جرب رنة المكانة</span>
                  <strong>تشغيل</strong>
                </button>
                {onOpenLayoutEditor && (
                  <button
                    type="button"
                    className="settings-row"
                    onClick={onOpenLayoutEditor}
                  >
                    <span>🎮 تحريك الأزرار</span>
                    <strong>تعديل</strong>
                  </button>
                )}
                <div className="settings-row info">
                  <span>📞 رقم الموزع</span>
                  <strong dir="ltr">{SUPPLIER_CONTACT.phone}</strong>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Home Bar */}
        <button
          type="button"
          className="phone-home-bar"
          title={app === 'home' ? 'سد التيليفون' : 'رجع للواجهة'}
          onClick={() => {
            if (callState !== 'idle') {
              endCall();
            } else if (galleryOpen) {
              if (selectedPhotoId !== null) setSelectedPhotoId(null);
              else setGalleryOpen(false);
            } else if (app !== 'home') {
              openApp('home');
            } else {
              onClose();
            }
          }}
        >
          <span />
        </button>
      </div>
    </section>
  );
}
