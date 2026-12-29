import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  MONEY,
  MONEY_BY_VALUE,
  SLEEP_DURATION_MS,
  createFullStock,
  formatDH,
  formatWeightBadge,
  roleLabelAr,
  type CoopRoomState,
  type DaySummaryState,
  type DrawerState,
  type GameMode,
  type HUDState,
  type PeerCallState,
  type ScaleState,
  type ToastType,
} from './game/data';
import { Smartphone } from './components/Smartphone';
import { AnalogJoystick } from './components/AnalogJoystick';
import { PaymentIcon, ProductIcon, ScaleIcon } from './components/ProductIcon';
import {
  TouchLayoutEditor,
  loadTouchLayout,
  saveTouchLayout,
  type TouchLayoutMap,
} from './components/TouchLayoutEditor';
import { shopAudio } from './game/audio';
import { MoulLhanoutEngine } from './game/engine';
import {
  CoopNetClient,
  discoverLanServer,
  getServerUrlOverride,
  normalizeRoomCode,
  setServerUrlOverride,
} from './game/net';
import { CoopVoiceChat, type VoiceLinkStatus } from './game/voice';
import titleShopBg from './assets/images/title_shop_bg_1798373612033.jpg';

const INITIAL_HUD: HUDState = {
  cashEarned: 0,
  servedCount: 0,
  missedCount: 0,
  streak: 0,
  dayCount: 1,
  dayPhase: 'morning',
  carried: [],
  queueCount: 0,
  target: null,
  activeCustomer: null,
  location: 'shop',
  shopClosed: false,
  canCloseShop: false,
  isCoop: false,
  myRole: 'cashier',
  canHandleCash: true,
  alarmRinging: false,
  stock: createFullStock(),
  wholesaleSpent: 0,
  delivery: null,
  lowStockCount: 0,
};

const BILLS = MONEY.filter((m) => m.type === 'bill');
const COINS = MONEY.filter((m) => m.type === 'coin');

export default function App() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MoulLhanoutEngine | null>(null);
  const netRef = useRef<CoopNetClient | null>(null);
  const voiceRef = useRef<CoopVoiceChat | null>(null);
  const ensureEngineRef = useRef<() => MoulLhanoutEngine | null>(() => null);
  const disposeEngineRef = useRef<() => void>(() => {});
  const myIdRef = useRef<string | null>(null);
  const roomRef = useRef<CoopRoomState | null>(null);
  const lastPeerIdRef = useRef<string | null>(null);

  const [mode, setMode] = useState<GameMode>('title');
  const [hud, setHud] = useState<HUDState>(INITIAL_HUD);
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [scaleState, setScaleState] = useState<ScaleState | null>(null);
  const [daySummary, setDaySummary] = useState<DaySummaryState | null>(null);
  const [sleepRemainingMs, setSleepRemainingMs] = useState(SLEEP_DURATION_MS);
  const [fadeAlpha, setFadeAlpha] = useState(0);
  const [muted, setMuted] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [isPortraitPhone, setIsPortraitPhone] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [touchLayout, setTouchLayout] = useState<TouchLayoutMap>(() => loadTouchLayout());
  const [layoutEditing, setLayoutEditing] = useState(false);

  // Co-op lobby & voice state
  const [titleTab, setTitleTab] = useState<'solo' | 'coop'>('solo');
  const [playerName, setPlayerName] = useState('مول الحانوت');
  const [joinCode, setJoinCode] = useState('');
  const [coopError, setCoopError] = useState('');
  const [coopLoading, setCoopLoading] = useState<'idle' | 'creating' | 'joining'>('idle');
  const [coopMode, setCoopMode] = useState<'online' | 'offline'>('online');
  const [offlineRole, setOfflineRole] = useState<'idle' | 'host' | 'guest'>('idle');
  const [offlineOfferCode, setOfflineOfferCode] = useState('');
  const [offlineAnswerCode, setOfflineAnswerCode] = useState('');
  const [offlineInputCode, setOfflineInputCode] = useState('');
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineCopied, setOfflineCopied] = useState(false);
  const [offlineInfo, setOfflineInfo] = useState('');
  const [showDirectP2P, setShowDirectP2P] = useState(false);
  const [showOfflineAdvanced, setShowOfflineAdvanced] = useState(false);
  const [showLanSettings, setShowLanSettings] = useState(false);
  const [roomLinkMode, setRoomLinkMode] = useState<'online' | 'lan' | 'p2p'>('online');
  const [lanServerUrl, setLanServerUrl] = useState(() => getServerUrlOverride());
  const [lanSaved, setLanSaved] = useState(false);
  const [coopRoom, setCoopRoom] = useState<CoopRoomState | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(true);
  const [micSpeaking, setMicSpeaking] = useState(false);
  const [micError, setMicError] = useState('');
  const [voiceLink, setVoiceLink] = useState<VoiceLinkStatus>('idle');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [peerCall, setPeerCall] = useState<PeerCallState>({
    status: 'idle',
    peerId: '',
    peerName: '',
    peerPhone: '',
    startedAt: null,
  });
  const [peerCallSecs, setPeerCallSecs] = useState(0);

  const IDLE_CALL: PeerCallState = {
    status: 'idle',
    peerId: '',
    peerName: '',
    peerPhone: '',
    startedAt: null,
  };

  const pushToast = (_message: string, _type: ToastType = 'info') => {
    // Popup notifications disabled per user preference
  };

  useEffect(() => {
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    setIsTouchDevice(touch);

    const checkOrientation = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const coarse =
        touch ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
      setIsPortraitPhone(Boolean(coarse && h > w && w <= 920));
    };

    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };

    checkOrientation();
    syncFullscreen();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);

    // Auto-fill room code when opened from a shared invite link (?room=XXXX)
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = normalizeRoomCode(params.get('room') || '');
      if (fromUrl.length >= 4) {
        setJoinCode(fromUrl);
        setTitleTab('coop');
      }
    } catch {
      // Ignore malformed query string
    }

    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  const requestLandscapeFullscreen = useCallback(async () => {
    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (!document.fullscreenElement) {
        if (typeof el.requestFullscreen === 'function') {
          await el.requestFullscreen();
        } else if (typeof el.webkitRequestFullscreen === 'function') {
          await el.webkitRequestFullscreen();
        }
      }
    } catch {
      // Fullscreen may be blocked in some browsers/iframes
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: 'landscape') => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
      }
    } catch {
      // Orientation lock requires fullscreen/supported mobile browser
    }
    window.setTimeout(() => {
      engineRef.current?.onResize();
    }, 120);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (document.fullscreenElement || doc.webkitFullscreenElement) {
      try {
        if (typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // Ignore
      }
      return;
    }
    await requestLandscapeFullscreen();
  }, [requestLandscapeFullscreen]);

  // Unlock mobile WebRTC audio on any tap/click inside the app
  useEffect(() => {
    const unlock = () => {
      voiceRef.current?.unlockAudio();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  const getIsPolite = (room: CoopRoomState | null, meId: string | null): boolean => {
    if (!room || !meId) return true;
    const peer = room.players.find((p) => p.id !== meId && p.connected);
    if (!peer) return true;
    // Deterministic comparison avoids both sides ever choosing the same role during glare
    return meId < peer.id;
  };

  const syncVoicePeer = (room: CoopRoomState, meId: string) => {
    const peer = room.players.find((p) => p.id !== meId && p.connected) || null;
    if (peer && lastPeerIdRef.current !== peer.id) {
      lastPeerIdRef.current = peer.id;
      void voiceRef.current?.onPeerJoined(getIsPolite(room, meId));
    } else if (!peer && lastPeerIdRef.current !== null) {
      lastPeerIdRef.current = null;
      voiceRef.current?.resetPeer(false);
    }
  };

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through to execCommand fallback for mobile WebViews / iframes
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleToggleMic = async () => {
    const voice = voiceRef.current;
    const room = roomRef.current;
    if (!voice || !room) return;
    const result = await voice.toggleMic(getIsPolite(room, myIdRef.current));
    if (result === 'on') {
      setMicError('');
      pushToast('🎙️ المايك شاعل دابا!', 'good');
    } else if (result === 'off') {
      pushToast('🔇 المايك تسد.', 'info');
    }
    // On 'error', voice.onError already emitted the exact permission/device reason
  };

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    const net = new CoopNetClient({
      onJoined: (joinedId, room, state) => {
        myIdRef.current = joinedId;
        roomRef.current = room;
        setMyId(joinedId);
        setCoopRoom(room);
        setCoopError('');
        setCoopLoading('idle');
        setOfflineRole('idle');
        setOfflineOfferCode('');
        setOfflineAnswerCode('');
        setOfflineInputCode('');
        setOfflineBusy(false);
        setOfflineInfo('');
        setTitleTab('coop');
        const me = room.players.find((p) => p.id === joinedId);
        if (room.started && me) {
          const eng = ensureEngineRef.current();
          eng?.startCoopSession(joinedId, me.role, me.isHost);
          eng?.applyRoomPlayers(room.players);
          eng?.applyServerState(state);
        }
        syncVoicePeer(room, joinedId);
      },
      onRoomUpdate: (room) => {
        const prevStarted = roomRef.current?.started;
        roomRef.current = room;
        setCoopRoom(room);
        const meId = myIdRef.current;
        const me = room.players.find((p) => p.id === meId);
        if (room.started && !prevStarted && me && meId) {
          const eng = ensureEngineRef.current();
          eng?.startCoopSession(meId, me.role, me.isHost);
        }
        if (room.started) {
          engineRef.current?.applyRoomPlayers(room.players);
        }
        if (meId) {
          syncVoicePeer(room, meId);
        }
      },
      onGameState: (state) => {
        engineRef.current?.applyServerState(state);
      },
      onPeerPose: (pose) => {
        engineRef.current?.applyPeerPose(pose);
      },
      onToast: (message, type) => pushToast(message, type),
      onSound: (sound) => engineRef.current?.playRemoteSound(sound),
      onDeliverAck: (ok, accepted) => engineRef.current?.handleDeliverAck(ok, accepted),
      onPickStockAck: (ok, productId) => engineRef.current?.handlePickStockAck(ok, productId),
      onRoomRestarted: () => engineRef.current?.handleRoomRestarted(),
      onDrawerResult: (res) => engineRef.current?.handleDrawerResult(res),
      onRtcSignal: (_fromId, signal) => {
        void voiceRef.current?.handleSignal(signal);
      },
      onCallRinging: (info) => {
        shopAudio.unlock();
        shopAudio.startOutgoingCallRing();
        setPeerCall({
          status: 'outgoing',
          peerId: info.toId,
          peerName: info.toName,
          peerPhone: info.toPhone,
          startedAt: null,
        });
      },
      onCallIncoming: (info) => {
        shopAudio.unlock();
        shopAudio.startIncomingCallRing();
        setPeerCall({
          status: 'incoming',
          peerId: info.fromId,
          peerName: info.fromName,
          peerPhone: info.fromPhone,
          startedAt: null,
        });
        pushToast(`📞 ${info.fromName} كيعيط ليك (${info.fromPhone})!`, 'good');
      },
      onCallAccepted: (info) => {
        shopAudio.stopCallRing();
        shopAudio.playPhoneConnect();
        setPeerCall({
          status: 'active',
          peerId: info.peerId,
          peerName: info.peerName,
          peerPhone: info.peerPhone,
          startedAt: info.startedAt,
        });
        // Activate real WebRTC microphone audio immediately on both ends
        const me = roomRef.current?.players.find((p) => p.id === myIdRef.current);
        const isPolite = !(me?.isHost ?? true);
        void voiceRef.current?.setMuted(false, isPolite);
        pushToast(`📞 تشدّات المكالمة مع ${info.peerName}! هضر دابا.`, 'good');
      },
      onCallDeclined: (reason) => {
        shopAudio.stopCallRing();
        setPeerCall({
          status: 'idle',
          peerId: '',
          peerName: '',
          peerPhone: '',
          startedAt: null,
        });
        pushToast(reason, 'warn');
      },
      onCallEnded: (byName) => {
        shopAudio.stopCallRing();
        setPeerCall({
          status: 'idle',
          peerId: '',
          peerName: '',
          peerPhone: '',
          startedAt: null,
        });
        const me = roomRef.current?.players.find((p) => p.id === myIdRef.current);
        const isPolite = !(me?.isHost ?? true);
        void voiceRef.current?.setMuted(true, isPolite);
        pushToast(byName ? `تقطعت المكالمة (${byName}).` : 'تقطعت المكالمة.', 'info');
      },
      onError: (message, errorCode) => {
        setCoopLoading('idle');
        setOfflineBusy(false);
        setCoopError(message);
        if (errorCode === 'ROOM_NOT_FOUND') {
          roomRef.current = null;
          myIdRef.current = null;
          lastPeerIdRef.current = null;
          setCoopRoom(null);
          setMyId(null);
          voiceRef.current?.resetPeer(false);
        }
        pushToast(message, 'warn');
      },
    });
    netRef.current = net;

    const voice = new CoopVoiceChat({
      onSignal: (signal) => net.sendRtcSignal(signal),
      onStateChange: (isMuted, isSpeaking) => {
        setMicMuted(isMuted);
        setMicSpeaking(isSpeaking);
        net.sendVoiceState(isMuted, isSpeaking);
      },
      onError: (msg) => {
        setMicError(msg);
        pushToast(msg, 'warn');
      },
      onLinkStatus: (status) => {
        setVoiceLink(status);
      },
    });
    voiceRef.current = voice;

    const ensureEngine = (): MoulLhanoutEngine | null => {
      if (engineRef.current) return engineRef.current;
      const engine = new MoulLhanoutEngine(container, {
        onModeChange: (nextMode) => setMode(nextMode),
        onHUDUpdate: (nextHud) => setHud(nextHud),
        onDrawerUpdate: (nextDrawer) => setDrawer(nextDrawer),
        onScaleUpdate: (nextScale) => setScaleState(nextScale),
        onToast: pushToast,
        onMuteChanged: (nextMuted) => setMuted(nextMuted),
        onFadeChange: (alpha) => setFadeAlpha(alpha),
        onDaySummary: (summary) => setDaySummary(summary),
        onToggleMic: () => {
          void handleToggleMic();
        },
      });
      engine.setCoopHooks({
        onSendPose: (pose) => net.sendPose(pose),
        onDeliver: (items) => net.deliverItems(items),
        onSubmitChange: (given) => net.submitChange(given),
        onToggleShutter: () => net.toggleShutter(),
        onSleep: () => net.goToSleep(),
        onStopAlarm: () => net.stopAlarm(),
        onNextDay: () => net.startNextDay(),
        onPickStock: (productId) => net.pickStock(productId),
        onReturnStock: (productId) => net.returnStock(productId),
        onWeighStock: (productId, extraKg) => net.weighStock(productId, extraKg),
        onOrderStock: (items) => net.orderStock(items),
        onDeliveryArrived: () => net.deliveryArrived(),
        onUnloadDelivery: () => net.unloadDelivery(),
        onDeliveryLeft: () => net.deliveryLeft(),
      });
      engineRef.current = engine;
      return engine;
    };

    const disposeEngine = () => {
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      setHud(INITIAL_HUD);
      setDrawer(null);
      setScaleState(null);
      setDaySummary(null);
      setFadeAlpha(0);
    };

    ensureEngineRef.current = ensureEngine;
    disposeEngineRef.current = disposeEngine;

    return () => {
      voice.dispose();
      net.dispose();
      disposeEngine();
      ensureEngineRef.current = () => null;
      disposeEngineRef.current = () => {};
      voiceRef.current = null;
      netRef.current = null;
    };
  }, []);

  // Track 30-second sleeping countdown & blink tab title while the bedside alarm rings
  useEffect(() => {
    const origTitle = document.title;
    let titleBlinkId: number | null = null;
    if (hud.alarmRinging) {
      let toggle = false;
      titleBlinkId = window.setInterval(() => {
        toggle = !toggle;
        document.title = toggle ? '⏰ المكانة كترن! طفيها' : origTitle;
      }, 650);
    }

    if (mode !== 'sleep' || !daySummary) {
      return () => {
        if (titleBlinkId !== null) window.clearInterval(titleBlinkId);
        document.title = origTitle;
      };
    }

    const updateRemaining = () => {
      if (daySummary.sleepWakeAt === null) {
        setSleepRemainingMs(0);
        return;
      }
      const left = Math.max(0, daySummary.sleepWakeAt - Date.now());
      setSleepRemainingMs(left);
      if (left === 0) {
        engineRef.current?.ensureAlarmTriggered();
      }
    };

    updateRemaining();
    const tickId = window.setInterval(updateRemaining, 250);

    return () => {
      window.clearInterval(tickId);
      if (titleBlinkId !== null) window.clearInterval(titleBlinkId);
      document.title = origTitle;
    };
  }, [mode, daySummary, hud.alarmRinging]);

  const activeCustomer = hud.activeCustomer;
  const patiencePct = activeCustomer
    ? Math.max(0, Math.min(100, activeCustomer.patienceRatio * 100))
    : 0;
  const patienceColor =
    patiencePct > 55 ? '#26a66a' : patiencePct > 28 ? '#e39e2d' : '#d9382e';

  const dayIcon =
    hud.dayPhase === 'morning' ? '☀️' : hud.dayPhase === 'golden' ? '🌇' : '🌙';

  const peerPlayer = coopRoom?.players.find((p) => p.id !== myId) || null;
  const mePlayer = coopRoom?.players.find((p) => p.id === myId) || null;

  const handleAnalogMove = useCallback((x: number, y: number) => {
    engineRef.current?.setAnalogMove(x, y);
  }, []);

  const handleCopyCode = async () => {
    if (!coopRoom) return;
    const ok = await copyTextSafe(coopRoom.code);
    if (ok) {
      setCopiedCode(true);
      pushToast(`تم نسخ الكود: ${coopRoom.code}`, 'good');
      window.setTimeout(() => setCopiedCode(false), 1800);
    } else {
      pushToast(`الكود هو: ${coopRoom.code}`, 'info');
    }
  };

  const handleShareInvite = async () => {
    if (!coopRoom) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(coopRoom.code)}`;
    const text = `دخل تلعب معايا مول الحانوت! كود البيت: ${coopRoom.code}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'مول الحانوت', text, url });
        return;
      } catch {
        // User cancelled or share unsupported in iframe; fall back to copying link
      }
    }
    const ok = await copyTextSafe(url);
    if (ok) {
      setCopiedLink(true);
      pushToast('تم نسخ رابط الدعوة! صيفطو لصاحبك فواتساب.', 'good');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } else {
      pushToast(`كود البيت: ${coopRoom.code}`, 'info');
    }
  };

  const handleCreateRoom = () => {
    if (coopLoading !== 'idle') return;
    if (!netRef.current) {
      setCoopError('الاتصال مازال كيتجهز، عاود جرب بعد ثانية.');
      return;
    }
    setCoopError('');
    setRoomLinkMode(lanServerUrl ? 'lan' : 'online');
    setCoopLoading('creating');
    netRef.current.createRoom(playerName);
  };

  const handleJoinSubmit = () => {
    if (coopLoading !== 'idle') return;
    const clean = normalizeRoomCode(joinCode);
    if (clean.length < 4) {
      setCoopError('كتب كود البيت مكون من 4 حروف/أرقام!');
      return;
    }
    if (!netRef.current) {
      setCoopError('الاتصال مازال كيتجهز، عاود جرب بعد ثانية.');
      return;
    }
    setCoopError('');
    setRoomLinkMode(lanServerUrl ? 'lan' : 'online');
    setJoinCode(clean);
    setCoopLoading('joining');
    netRef.current.joinRoom(clean, playerName);
  };

  const resetOfflineUi = () => {
    netRef.current?.cancelOfflineSetup();
    setOfflineRole('idle');
    setOfflineOfferCode('');
    setOfflineAnswerCode('');
    setOfflineInputCode('');
    setOfflineBusy(false);
    setOfflineCopied(false);
    setOfflineInfo('');
    setCoopError('');
  };

  const handleStartOfflineHost = async () => {
    if (offlineBusy || !netRef.current) return;
    setCoopError('');
    setOfflineBusy(true);
    try {
      const code = await netRef.current.startOfflineHost(playerName);
      setOfflineOfferCode(code);
      setOfflineAnswerCode('');
      setOfflineInputCode('');
      setOfflineRole('host');
    } catch (err) {
      setCoopError(err instanceof Error ? err.message : 'ما قدرناش نصاوبو كود الأوفلاين.');
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleAcceptOfflineAnswer = async () => {
    if (offlineBusy || !netRef.current) return;
    const raw = offlineInputCode.trim();
    if (!raw) {
      setCoopError('لصق كود الرد (A2:...) ديال صاحبك!');
      return;
    }
    setCoopError('');
    setOfflineBusy(true);
    try {
      await netRef.current.acceptOfflineAnswer(raw);
    } catch (err) {
      setCoopError(err instanceof Error ? err.message : 'كود الرد غير صحيح.');
      setOfflineBusy(false);
    }
  };

  const handleCreateOfflineAnswer = async () => {
    if (offlineBusy || !netRef.current) return;
    const raw = offlineInputCode.trim();
    if (!raw) {
      setCoopError('لصق كود الدعوة (O2:...) ديال صاحبك!');
      return;
    }
    setCoopError('');
    setOfflineBusy(true);
    try {
      const ans = await netRef.current.joinOfflineOffer(raw, playerName);
      setOfflineAnswerCode(ans);
      setOfflineRole('guest');
      setOfflineInfo('صيفط كود الرد لصاحبك باش يدخلك.');
    } catch (err) {
      setCoopError(err instanceof Error ? err.message : 'كود الدعوة غير صحيح.');
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleCopyOfflineCode = async (text: string) => {
    const ok = await copyTextSafe(text);
    if (ok) {
      setOfflineCopied(true);
      window.setTimeout(() => setOfflineCopied(false), 2000);
    }
  };

  const handleShareOfflineCode = async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'مول الحانوت — كود أوفلاين',
          text,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyOfflineCode(text);
  };

  const handleSaveLanUrl = () => {
    const clean = setServerUrlOverride(lanServerUrl);
    setLanServerUrl(clean);
    setLanSaved(true);
    setCoopError('');
    window.setTimeout(() => setLanSaved(false), 2000);
  };

  const handleOfflineLanCreate = async () => {
    if (coopLoading !== 'idle' || offlineBusy || !netRef.current) return;
    setCoopError('');
    setOfflineInfo('');
    setCoopLoading('creating');
    const found = await discoverLanServer(lanServerUrl);
    if (found) {
      setServerUrlOverride(found);
      setLanServerUrl(found);
      setRoomLinkMode('lan');
      netRef.current.createRoom(playerName);
      return;
    }
    // No separate PC/EXE LAN server detected — if network is available, seamlessly
    // create a real 6-digit room on the app's own server so the player gets a pro lobby immediately.
    if (navigator.onLine !== false) {
      setRoomLinkMode('online');
      netRef.current.createRoom(playerName);
      return;
    }
    // Completely offline with no PC/EXE server — gracefully prepare the compact P2P code.
    setCoopLoading('idle');
    setShowOfflineAdvanced(true);
    setShowDirectP2P(true);
    setOfflineBusy(true);
    try {
      const code = await netRef.current.startOfflineHost(playerName);
      setRoomLinkMode('p2p');
      setOfflineOfferCode(code);
      setOfflineAnswerCode('');
      setOfflineInputCode('');
      setOfflineRole('host');
      setOfflineInfo('بلا نت وبلا سيرفر PC/EXE — استعمل هاد الكود المباشر:');
    } catch (err) {
      setShowLanSettings(true);
      setCoopError(
        err instanceof Error
          ? err.message
          : 'ما لقيناش اتصال! شغل الويفي/Hotspot أو كتب IP:3000 لتحت.',
      );
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleOfflineLanJoin = async () => {
    if (coopLoading !== 'idle' || offlineBusy || !netRef.current) return;
    const rawInput = joinCode.trim();
    if (/(O2|OFF[01]):/i.test(rawInput)) {
      setCoopError('');
      setOfflineInfo('');
      setShowOfflineAdvanced(true);
      setShowDirectP2P(true);
      setOfflineInputCode(rawInput);
      setOfflineBusy(true);
      try {
        const ans = await netRef.current.joinOfflineOffer(rawInput, playerName);
        setRoomLinkMode('p2p');
        setOfflineAnswerCode(ans);
        setOfflineRole('guest');
        setOfflineInfo('تم توليد كود الرد! صيفطو لصاحبك باش يدخلك.');
      } catch (err) {
        setCoopError(err instanceof Error ? err.message : 'كود الدعوة غير صحيح.');
      } finally {
        setOfflineBusy(false);
      }
      return;
    }
    const clean = normalizeRoomCode(rawInput);
    if (clean.length < 6) {
      setCoopError('كتب كود مكون من 6 أرقام (مثال: 482917)!');
      return;
    }
    setCoopError('');
    setOfflineInfo('');
    setJoinCode(clean);
    setCoopLoading('joining');
    const found = await discoverLanServer(lanServerUrl);
    if (found) {
      setServerUrlOverride(found);
      setLanServerUrl(found);
      setRoomLinkMode('lan');
      netRef.current.joinRoom(clean, playerName);
      return;
    }
    if (navigator.onLine !== false) {
      setRoomLinkMode('online');
      netRef.current.joinRoom(clean, playerName);
      return;
    }
    setCoopLoading('idle');
    setShowOfflineAdvanced(true);
    setShowLanSettings(true);
    setOfflineInfo('ما كاينش نت وما لقيناش سيرفر محلي (PC/EXE). كتب IP:3000 لتحت.');
  };

  const handleCopyPhone = async (text: string, label: string) => {
    const ok = await copyTextSafe(text);
    if (ok) {
      pushToast(`تم نسخ ${label}: ${text}`, 'good');
    } else {
      pushToast(`${label}: ${text}`, 'info');
    }
  };

  const handleCallPeer = () => {
    shopAudio.unlock();
    voiceRef.current?.unlockAudio();
    netRef.current?.callInvite();
  };

  const handleAcceptPeerCall = () => {
    shopAudio.unlock();
    shopAudio.stopCallRing();
    voiceRef.current?.unlockAudio();
    const me = roomRef.current?.players.find((p) => p.id === myIdRef.current);
    const isPolite = !(me?.isHost ?? true);
    void voiceRef.current?.setMuted(false, isPolite);
    netRef.current?.callAccept();
  };

  const handleDeclinePeerCall = () => {
    shopAudio.stopCallRing();
    netRef.current?.callDecline();
    setPeerCall(IDLE_CALL);
  };

  const handleEndPeerCall = () => {
    shopAudio.stopCallRing();
    const me = roomRef.current?.players.find((p) => p.id === myIdRef.current);
    const isPolite = !(me?.isHost ?? true);
    void voiceRef.current?.setMuted(true, isPolite);
    netRef.current?.callEnd();
    setPeerCall(IDLE_CALL);
  };

  useEffect(() => {
    if (peerCall.status !== 'active' || !peerCall.startedAt) {
      setPeerCallSecs(0);
      return;
    }
    const tick = () => {
      setPeerCallSecs(Math.max(0, Math.floor((Date.now() - peerCall.startedAt!) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [peerCall.status, peerCall.startedAt]);

  const handleLeaveCoop = () => {
    shopAudio.stopCallRing();
    setPeerCall(IDLE_CALL);
    lastPeerIdRef.current = null;
    voiceRef.current?.resetPeer(false);
    netRef.current?.leaveRoom();
    roomRef.current = null;
    myIdRef.current = null;
    setCoopRoom(null);
    setMyId(null);
    setCoopError('');
    setCoopLoading('idle');
    setOfflineRole('idle');
    setOfflineOfferCode('');
    setOfflineAnswerCode('');
    setOfflineInputCode('');
    setOfflineBusy(false);
    setOfflineInfo('');
    setMicError('');
    setVoiceLink('idle');
    disposeEngineRef.current();
    setMode('title');
  };

  const handleReturnToMenu = () => {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    handleLeaveCoop();
  };

  return (
    <>
      <div id="viewport" ref={viewportRef} />

      {/* Smooth fade-to-black veil for transitions */}
      {fadeAlpha > 0.005 && (
        <div className="fade-veil" style={{ opacity: fadeAlpha }} />
      )}

      {/* Center FPS Crosshair */}
      {mode === 'playing' && (
        <div id="crosshair" className={hud.target ? 'active' : undefined} />
      )}

      {/* Interaction Prompt */}
      {mode === 'playing' && hud.target && (
        <div id="prompt-bar">
          <span className="key-badge">E / كليك</span>
          {hud.target.type === 'counter' ? (
            <strong>
              {activeCustomer?.phase === 'paying'
                ? hud.canHandleCash
                  ? 'خد الفلوس (الصرف)'
                  : 'غير أمين الصندوق مكلف بالصرف'
                : 'عطي للكليان'}
            </strong>
          ) : hud.target.type === 'payment' || hud.target.type === 'register' ? (
            <strong>
              {hud.canHandleCash
                ? 'فتح لا كيس (الصرف)'
                : '🔒 غير أمين الصندوق مكلف بالصرف'}
            </strong>
          ) : hud.target.type === 'shutter' ? (
            <strong>
              {hud.shopClosed ? 'فتح الحانوت (الريدو)' : 'سد الحانوت (الريدو)'}
            </strong>
          ) : hud.target.type === 'home_door' ? (
            <strong>باب الدار • سير تنعس</strong>
          ) : hud.target.type === 'shop_door' ? (
            <strong>رجع للحانوت</strong>
          ) : hud.target.type === 'friend_room_door' ? (
            <strong>🚪 {hud.target.label}</strong>
          ) : hud.target.type === 'alarm_clock' ? (
            <strong>⏰ طفي المكانة</strong>
          ) : hud.target.type === 'bed' ? (
            <strong>نعس • بدا نهار {hud.dayCount + 1}</strong>
          ) : (
            <>
              <strong>خد:</strong> {hud.target.label}
            </>
          )}
        </div>
      )}



      {/* Static non-3D Title / Start & Co-op Lobby Overlay */}
      {mode === 'title' && (
        <section
          id="title-screen"
          className="overlay-screen title-screen-static"
          style={{
            backgroundImage: `radial-gradient(circle at center, rgba(10, 32, 22, 0.34), rgba(6, 16, 12, 0.72)), url(${titleShopBg})`,
          }}
        >
          <div className="title-card">
            <div className="sign-emblem">
              <span className="ar-title">مول الحانوت</span>
              <h1 className="en-title">حانوت الأمل 3D</h1>
            </div>

            {!coopRoom && (
              <div className="mode-tabs">
                <button
                  className={`mode-tab${titleTab === 'solo' ? ' active' : ''}`}
                  onClick={() => {
                    setTitleTab('solo');
                    setCoopError('');
                  }}
                >
                  🧍 لعب بوحدك
                </button>
                <button
                  className={`mode-tab${titleTab === 'coop' ? ' active' : ''}`}
                  onClick={() => {
                    setTitleTab('coop');
                    setCoopError('');
                  }}
                >
                  👥 مع صاحبك + مايك
                </button>
              </div>
            )}

            {titleTab === 'solo' && !coopRoom && (
              <>
                <p className="tagline">
                  سير حانوت مغربي ثلاثي الأبعاد! تمشى وسط الحانوت، جيب للكليان{' '}
                  <em>أتاي، الخبز، دانون، الزيت...</em> ورجع ليهم{' '}
                  <strong>الصرف الصحيح</strong> — وفالليل سد الريدو وسير تنعس فالدار!
                </p>
                <div className="controls-strip">
                  <div>
                    <kbd>WASD</kbd> تمشى
                  </div>
                  <div>
                    <kbd>Shift</kbd> زربة
                  </div>
                  <div>
                    <kbd>الماوس</kbd> شوف
                  </div>
                  <div>
                    <kbd>E</kbd> / <kbd>كليك</kbd> خد / عطي
                  </div>
                  <div>
                    <kbd>Q</kbd> رجع
                  </div>
                  <div>
                    <kbd>C</kbd> لا كيس
                  </div>
                </div>
                <button
                  id="btn-start"
                  className="btn-primary"
                  onClick={() => {
                    if (isTouchDevice) void requestLandscapeFullscreen();
                    ensureEngineRef.current()?.startGame();
                  }}
                >
                  بدا الخدمة • ابدأ
                </button>
              </>
            )}

            {titleTab === 'coop' && !coopRoom && (
              <div className="coop-form">
                <div className="coop-mode-switch" role="tablist">
                  <button
                    type="button"
                    className={`coop-mode-btn${coopMode === 'online' ? ' active' : ''}`}
                    onClick={() => {
                      resetOfflineUi();
                      setCoopMode('online');
                    }}
                  >
                    🌐 أونلاين (بالنت)
                  </button>
                  <button
                    type="button"
                    className={`coop-mode-btn${coopMode === 'offline' ? ' active' : ''}`}
                    onClick={() => {
                      setCoopError('');
                      setCoopMode('offline');
                    }}
                  >
                    📶 أوفلاين (بلا نت / هوتسبوت)
                  </button>
                </div>

                <div>
                  <label className="coop-label">سميتك فالحانوت</label>
                  <input
                    className="coop-input"
                    value={playerName}
                    maxLength={20}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder="مثال: أمين"
                  />
                </div>

                {coopMode === 'online' && (
                  <>
                    {lanServerUrl && (
                      <div className="lan-active-badge">
                        <span>🖥️ السيرفر المحلي: {lanServerUrl}</span>
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => {
                            setServerUrlOverride('');
                            setLanServerUrl('');
                          }}
                        >
                          رجع للأونلاين
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      id="btn-create-room"
                      className="btn-primary"
                      disabled={coopLoading !== 'idle'}
                      onClick={handleCreateRoom}
                    >
                      {coopLoading === 'creating'
                        ? '⏳ جاري إنشاء البيت...'
                        : 'صاوب بيت جديد (جيب صاحبك)'}
                    </button>
                    <div>
                      <label className="coop-label">ولا دخل بالرمز ديال صاحبك</label>
                      <div className="coop-join-row">
                        <input
                          className="coop-input coop-code-input"
                          dir="ltr"
                          inputMode="numeric"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                          enterKeyHint="go"
                          value={joinCode}
                          maxLength={6}
                          onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleJoinSubmit();
                          }}
                          placeholder="482917"
                        />
                        <button
                          type="button"
                          id="btn-join-room"
                          className="btn-secondary"
                          disabled={coopLoading !== 'idle'}
                          onClick={handleJoinSubmit}
                        >
                          {coopLoading === 'joining' ? '⏳...' : 'دخل'}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {coopMode === 'offline' && (
                  <div className="offline-panel">
                    <div className="offline-hint">
                      كود من <strong>6 أرقام</strong> — عطيه لصاحبك ويدخل معاك فأي وقت
                    </div>

                    <button
                      type="button"
                      id="btn-lan-create"
                      className="btn-primary"
                      disabled={coopLoading !== 'idle' || offlineBusy}
                      onClick={() => void handleOfflineLanCreate()}
                    >
                      {coopLoading === 'creating' || offlineBusy
                        ? '⏳ جاري إنشاء البيت...'
                        : '📡 صاوب بيت أوفلاين'}
                    </button>

                    <div>
                      <label className="coop-label">دخل كود صاحبك (6 أرقام)</label>
                      <div className="coop-join-row">
                        <input
                          className="coop-input coop-code-input"
                          dir="ltr"
                          inputMode="numeric"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                          enterKeyHint="go"
                          value={joinCode}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (/(O2|OFF[01]):/i.test(val)) {
                              setJoinCode(val);
                            } else {
                              setJoinCode(normalizeRoomCode(val));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleOfflineLanJoin();
                          }}
                          placeholder="482917"
                        />
                        <button
                          type="button"
                          id="btn-lan-join"
                          className="btn-secondary"
                          disabled={coopLoading !== 'idle' || offlineBusy}
                          onClick={() => void handleOfflineLanJoin()}
                        >
                          {coopLoading === 'joining' || offlineBusy ? '⏳...' : 'دخل'}
                        </button>
                      </div>
                    </div>

                    {offlineInfo && <div className="offline-info">{offlineInfo}</div>}

                    <div className="lan-toggle-wrap">
                      <button
                        type="button"
                        className="btn-link"
                        onClick={() => setShowOfflineAdvanced((v) => !v)}
                      >
                        {showOfflineAdvanced
                          ? 'إخفاء الإعدادات المتقدمة'
                          : '⚙️ إعدادات متقدمة (IP / ربط مباشر)'}
                      </button>
                    </div>

                    {showOfflineAdvanced && (
                      <div className="offline-advanced-box">
                        <div className="lan-toggle-wrap">
                          <button
                            type="button"
                            className="btn-link"
                            onClick={() => setShowLanSettings((v) => !v)}
                          >
                            {showLanSettings
                              ? 'إخفاء IP السيرفر المحلي'
                              : '🖥️ كتب IP السيرفر المحلي (PC/EXE)'}
                          </button>
                          {showLanSettings && (
                            <div className="lan-box">
                              <input
                                className="coop-input"
                                dir="ltr"
                                value={lanServerUrl}
                                onChange={(e) => setLanServerUrl(e.target.value)}
                                placeholder="http://192.168.43.1:3000"
                              />
                              <div className="offline-btn-row">
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={handleSaveLanUrl}
                                >
                                  {lanSaved ? '✓ تحفظ' : 'حفظ IP'}
                                </button>
                                {lanServerUrl && (
                                  <button
                                    type="button"
                                    className="btn-link"
                                    onClick={() => {
                                      setServerUrlOverride('');
                                      setLanServerUrl('');
                                    }}
                                  >
                                    مسح
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="lan-toggle-wrap">
                          <button
                            type="button"
                            className="btn-link"
                            onClick={() => {
                              if (showDirectP2P) resetOfflineUi();
                              setShowDirectP2P((v) => !v);
                            }}
                          >
                            {showDirectP2P
                              ? 'إخفاء الربط المباشر (P2P)'
                              : '📲 ربط مباشر بلا سيرفر وبلا نت (O2/A2)'}
                          </button>
                        </div>

                        {showDirectP2P && (
                          <div className="offline-step-box">
                            {offlineRole === 'idle' && (
                              <>
                                <button
                                  type="button"
                                  id="btn-offline-host"
                                  className="btn-primary"
                                  disabled={offlineBusy}
                                  onClick={() => void handleStartOfflineHost()}
                                >
                                  {offlineBusy ? '⏳ جاري التجهيز...' : '📡 صاوب كود مباشر (O2)'}
                                </button>
                                <div className="coop-join-row">
                                  <input
                                    className="coop-input offline-code-input"
                                    dir="ltr"
                                    value={offlineInputCode}
                                    onChange={(e) => setOfflineInputCode(e.target.value)}
                                    placeholder="لصق كود O2:..."
                                  />
                                  <button
                                    type="button"
                                    id="btn-offline-join"
                                    className="btn-secondary"
                                    disabled={offlineBusy}
                                    onClick={() => void handleCreateOfflineAnswer()}
                                  >
                                    {offlineBusy ? '⏳...' : 'ولّد'}
                                  </button>
                                </div>
                              </>
                            )}

                            {offlineRole === 'host' && (
                              <>
                                <div className="coop-label">1) صيفط هاد الكود لصاحبك:</div>
                                <input
                                  className="coop-input offline-code-input"
                                  dir="ltr"
                                  readOnly
                                  value={offlineOfferCode}
                                />
                                <div className="offline-btn-row">
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => void handleCopyOfflineCode(offlineOfferCode)}
                                  >
                                    {offlineCopied ? '✓ تنسخ' : 'نسخ الكود'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => void handleShareOfflineCode(offlineOfferCode)}
                                  >
                                    🔗 مشاركة
                                  </button>
                                </div>
                                <div className="coop-label" style={{ marginTop: 6 }}>
                                  2) لصق كود الرد ديال صاحبك (A2:):
                                </div>
                                <div className="coop-join-row">
                                  <input
                                    className="coop-input offline-code-input"
                                    dir="ltr"
                                    value={offlineInputCode}
                                    onChange={(e) => setOfflineInputCode(e.target.value)}
                                    placeholder="A2:..."
                                  />
                                  <button
                                    type="button"
                                    id="btn-offline-connect"
                                    className="btn-primary"
                                    disabled={offlineBusy}
                                    onClick={() => void handleAcceptOfflineAnswer()}
                                  >
                                    {offlineBusy ? '⏳...' : 'ربط'}
                                  </button>
                                </div>
                                <button type="button" className="btn-link" onClick={resetOfflineUi}>
                                  رجوع
                                </button>
                              </>
                            )}

                            {offlineRole === 'guest' && (
                              <>
                                <div className="coop-label">صيفط كود الرد لصاحبك:</div>
                                <input
                                  className="coop-input offline-code-input"
                                  dir="ltr"
                                  readOnly
                                  value={offlineAnswerCode}
                                />
                                <div className="offline-btn-row">
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => void handleCopyOfflineCode(offlineAnswerCode)}
                                  >
                                    {offlineCopied ? '✓ تنسخ' : 'نسخ كود الرد'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => void handleShareOfflineCode(offlineAnswerCode)}
                                  >
                                    🔗 مشاركة
                                  </button>
                                </div>
                                <div className="offline-waiting">⏳ كنتسناو صاحبك يقبل الاتصال...</div>
                                <button type="button" className="btn-link" onClick={resetOfflineUi}>
                                  إلغاء
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {coopError && <div className="coop-error">{coopError}</div>}
              </div>
            )}

            {coopRoom && !coopRoom.started && (
              <div className="lobby-box">
                <div className="room-code-bar pro-lobby-code">
                  <div className="room-code-meta">
                    <div className="room-code-header-row">
                      <span className="coop-label">
                        {coopRoom.code === 'LOCAL'
                          ? 'ربط مباشر بين التيليفونين'
                          : 'كود البيت — عطيه لصاحبك'}
                      </span>
                      <span className={`room-net-badge ${coopRoom.code === 'LOCAL' ? 'p2p' : roomLinkMode}`}>
                        {coopRoom.code === 'LOCAL'
                          ? '📶 مباشر P2P'
                          : roomLinkMode === 'lan'
                            ? '📡 محلي LAN'
                            : '🌐 سيرفر'}
                      </span>
                    </div>
                    {coopRoom.code === 'LOCAL' ? (
                      <div className="room-code-val">📶 متصلين</div>
                    ) : (
                      <div className="room-code-digits" dir="ltr" aria-label={coopRoom.code}>
                        {coopRoom.code.split('').map((ch, idx) => (
                          <span key={`${ch}-${idx}`} className="code-digit-box">
                            {ch}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {coopRoom.code !== 'LOCAL' && (
                    <div className="room-share-btns">
                      <button className="btn-secondary" onClick={() => void handleCopyCode()}>
                        {copiedCode ? '✓ تنسخ' : '📋 نسخ'}
                      </button>
                      <button className="btn-secondary" onClick={() => void handleShareInvite()}>
                        {copiedLink ? '✓ الرابط' : '🔗 مشاركة'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="lobby-players">
                  {coopRoom.players.map((p) => (
                    <div
                      key={p.id}
                      className={`lobby-player${p.voiceSpeaking ? ' speaking' : ''}`}
                      style={{ borderRightColor: p.color }}
                    >
                      <span>
                        <strong>{p.name}</strong> {p.id === myId ? '(نتا)' : ''}{' '}
                        {!p.voiceMuted ? '🎙️' : '🔇'}
                      </span>
                      <span className={`role-chip${p.role === 'helper' ? ' helper' : ''}`}>
                        {p.role === 'cashier' ? '💰 أمين الصندوق' : '📦 مساعد السلعة'}
                      </span>
                    </div>
                  ))}
                  {coopRoom.players.length < 2 && (
                    <div className="lobby-player" style={{ opacity: 0.65 }}>
                      <span>كنتسناو صاحبك يدخل بالكود...</span>
                      <span className="role-chip helper">📦 مساعد السلعة</span>
                    </div>
                  )}
                </div>

                <div className="voice-status-row">
                  <span className={`voice-pill ${voiceLink}`}>
                    {voiceLink === 'connected'
                      ? '🟢 الصوت متصل بين التليفونين'
                      : voiceLink === 'connecting'
                        ? '🟡 كنربطو الصوت...'
                        : voiceLink === 'failed'
                          ? '🔴 تعذر ربط الصوت'
                          : '🎙️ المايك جاهز — عطيه الصلاحية'}
                  </span>
                  {voiceLink === 'failed' && peerPlayer && (
                    <button
                      className="btn-link"
                      onClick={() =>
                        void voiceRef.current?.onPeerJoined(getIsPolite(coopRoom, myId))
                      }
                    >
                      عاود الربط
                    </button>
                  )}
                </div>

                {micError && <div className="coop-error mic-error-box">{micError}</div>}

                <div className="lobby-actions">
                  <button
                    className="btn-secondary"
                    onClick={() => netRef.current?.swapRoles()}
                    disabled={coopRoom.players.length < 2}
                  >
                    🔄 بدل الأدوار
                  </button>
                  <button
                    className={`btn-secondary${!micMuted ? ' mic-active-btn' : ''}`}
                    onClick={() => void handleToggleMic()}
                  >
                    {micMuted ? '🔇 شغل المايك' : '🎙️ المايك شاعل'}
                  </button>
                </div>

                <div className="lobby-start-row">
                  <button
                    className="btn-primary"
                    onClick={() => {
                      if (isTouchDevice) void requestLandscapeFullscreen();
                      netRef.current?.startGame();
                    }}
                  >
                    🚀 بدا الخدمة دابا (وصاحبك يدخل فأي وقت)
                  </button>
                  <button className="btn-link" onClick={handleLeaveCoop}>
                    خرج من البيت
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* In-Game Minimal HUD */}
      {mode !== 'title' && (
        <div id="hud">
          <div className="hud-top-left">
            <div className="stat-pill cash">
              <span className="stat-label">فالكيس</span>
              <strong id="hud-cash">{formatDH(hud.cashEarned)}</strong>
            </div>
            <div className="stat-pill">
              <span className="stat-label">الكليان</span>
              <strong id="hud-served">{hud.servedCount}</strong>
            </div>
            <div className="stat-pill">
              <span className="stat-label">متابعين</span>
              <strong id="hud-streak">×{hud.streak}</strong>
            </div>
            <div className="stat-pill day-pill">
              <span id="hud-phase">{dayIcon}</span>{' '}
              <strong id="hud-day">نهار {hud.dayCount}</strong>
            </div>
            <div className="stat-pill queue-pill">
              <span className="stat-label">الصف</span>
              <strong id="hud-queue">{hud.queueCount}</strong>
            </div>
            {hud.isCoop && (
              <>
                <div className={`stat-pill role-pill ${hud.myRole}`}>
                  <strong>
                    {hud.myRole === 'cashier' ? '💰 أمين الصندوق' : '📦 مساعد السلعة'}
                  </strong>
                </div>
                {coopRoom && (
                  <div className="stat-pill peer-pill">
                    <span
                      className={`peer-dot${
                        !peerPlayer?.connected
                          ? ' offline'
                          : peerPlayer.voiceSpeaking
                            ? ' speaking'
                            : ''
                      }`}
                    />
                    <strong>
                      {peerPlayer
                        ? `${peerPlayer.name} ${peerPlayer.voiceMuted ? '🔇' : '🎙️'}`
                        : `الكود: ${coopRoom.code}`}
                    </strong>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="hud-top-right">
            {hud.isCoop && (
              <>
                {coopRoom && coopRoom.code !== 'LOCAL' && coopRoom.players.length < 2 && (
                  <button
                    id="btn-hud-copy-code"
                    className="hud-code-chip"
                    title="كليكي باش تنسخ كود البيت وتعطيه لصاحبك"
                    onClick={() => void handleCopyCode()}
                  >
                    {copiedCode ? '✓ تنسخ' : `كود: ${coopRoom.code}`}
                  </button>
                )}
                <button
                  id="btn-mic"
                  className={`icon-btn ${
                    micMuted ? 'mic-off' : micSpeaking ? 'mic-speaking' : 'mic-on'
                  }`}
                  title={micMuted ? 'شغل المايك (V)' : 'سد المايك (V)'}
                  onClick={() => void handleToggleMic()}
                >
                  {micMuted ? '🔇' : '🎙️'}
                </button>
                <button
                  id="btn-swap-role"
                  className="icon-btn"
                  title="بدل الأدوار (أمين الصندوق / مساعد)"
                  onClick={() => netRef.current?.swapRoles()}
                >
                  🔄
                </button>
              </>
            )}
            <button
              id="btn-phone"
              className={`icon-btn phone-hud-btn${
                hud.delivery?.phase === 'unloading' ? ' has-van' : hud.lowStockCount > 0 ? ' has-low' : ''
              }`}
              title="التيليفون — عيط لمول السلعة (T)"
              onClick={() => engineRef.current?.openPhone()}
            >
              📱
              {(hud.lowStockCount > 0 || hud.delivery?.phase === 'unloading') && (
                <span className="hud-badge-dot">
                  {hud.delivery?.phase === 'unloading' ? '🚚' : hud.lowStockCount}
                </span>
              )}
            </button>
            {isTouchDevice && (
              <button
                id="btn-fullscreen"
                className="icon-btn"
                title={isFullscreen ? 'خرج من ملء الشاشة' : 'ملء الشاشة وأفقي'}
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? '🗗' : '⛶'}
              </button>
            )}
            <button
              id="btn-mute"
              className="icon-btn"
              title={muted ? 'شغل الصوت (M)' : 'سكت الصوت (M)'}
              onClick={() => engineRef.current?.toggleMute()}
            >
              {muted ? '🔕' : '🔊'}
            </button>
            <button
              id="btn-pause"
              className="icon-btn"
              title="توقف (Esc / P)"
              onClick={() => engineRef.current?.setPaused(true)}
            >
              ⏸
            </button>
          </div>

          {/* Night closing / Home guidance banner */}
          {mode === 'playing' && hud.location === 'home' && (
            <div className="closing-banner home">
              <span>🏠</span> الدار • قصد الناموسية باش تنعس وتبدا نهار {hud.dayCount + 1}
            </div>
          )}
          {mode === 'playing' && hud.location === 'shop' && hud.shopClosed && (
            <div className="closing-banner">
              <span>🔒</span> الحانوت مسدود — سير لباب الدار على ليسر باش تنعس
            </div>
          )}
          {mode === 'playing' &&
            hud.location === 'shop' &&
            hud.delivery?.phase === 'unloading' && (
              <div className="closing-banner delivery-ready">
                <span>🚚</span> وصل مول السلعة قدام الباب! قرب للصناديق وكليكي [E] باش تعمر الرفوف
              </div>
            )}
          {mode === 'playing' &&
            hud.location === 'shop' &&
            !hud.shopClosed &&
            !hud.delivery &&
            hud.canCloseShop && (
              <div className="closing-banner ready">
                <span>🌙</span> وصل الليل! سد الريدو (الزر / الباب) باش تسد الحانوت
              </div>
            )}

          {/* Active Customer Icon-Only Order Card */}
          {activeCustomer && (
            <div
              id="order-card"
              className={`order-card${activeCustomer.phase === 'paying' ? ' is-paying' : ''}`}
              aria-label={`طلب ${activeCustomer.name}`}
            >
              <div className="order-head">
                <span id="order-name" className="order-name">
                  {activeCustomer.name}
                </span>
                <span className="order-progress" dir="ltr">
                  {activeCustomer.items.filter((it) => it.delivered).length}/{activeCustomer.items.length}
                </span>
              </div>

              {activeCustomer.phase === 'paying' ? (
                <div id="order-items" className="order-pay-row">
                  <div className="order-pay-tile" title={`عطاك ${formatDH(activeCustomer.paidAmount)}`}>
                    <PaymentIcon size={34} />
                    <strong className="order-pay-amount" dir="ltr">
                      {activeCustomer.paidAmount} DH
                    </strong>
                  </div>
                  <span className="order-pay-arrow" aria-hidden="true">←</span>
                  <div className="order-pay-tile is-total" title={`المجموع ${formatDH(activeCustomer.total)}`}>
                    <span className="order-pay-sum" dir="ltr">{activeCustomer.total}</span>
                  </div>
                </div>
              ) : (
                <div id="order-items" className="order-items-icons">
                  {activeCustomer.items.map((item, idx) => (
                    <div
                      key={`${activeCustomer.id}-${item.id}-${idx}`}
                      className={`order-icon-tile${item.delivered ? ' done' : ''}${item.weightKg ? ' has-weight' : ''}`}
                      title={item.weightKg ? `${item.arabic} — ${item.weightKg} كغ` : item.arabic}
                      aria-label={`${item.arabic}${item.weightKg ? ` ${item.weightKg} كغ` : ''}${item.delivered ? ' (تم التسليم)' : ''}`}
                    >
                      <ProductIcon id={item.id} size={40} className="order-product-svg" />
                      {item.weightKg !== undefined && (
                        <span className="order-weight-badge" dir="ltr">
                          {formatWeightBadge(item.weightKg)}
                        </span>
                      )}
                      {item.delivered && (
                        <span className="order-icon-check" aria-hidden="true">✓</span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="patience-track">
                <div
                  id="order-patience-bar"
                  className="patience-bar"
                  style={{ width: `${patiencePct}%`, background: patienceColor }}
                />
              </div>
            </div>
          )}



          {/* Bottom-right carried items (hidden while inside Home bedroom) */}
          {hud.location === 'shop' && (
            <div className="carried-panel">
              <div className="carried-header">
                <span>
                  فـ يديك (<strong id="carried-count">{hud.carried.length}/3</strong>)
                </span>
                <small>
                  <kbd>Q</kbd> رجع
                </small>
              </div>
              <div id="carried-list" className="carried-list">
                {hud.carried.length === 0 ? (
                  <span className="carried-empty">يديك خاويين</span>
                ) : (
                  hud.carried.map((item, idx) => {
                    const needsScale = Boolean(item.isWeighted && (!item.weightKg || item.weightKg <= 0));
                    return (
                      <span
                        key={`${item.id}-${idx}`}
                        className={`carried-chip${needsScale ? ' needs-scale' : ''}`}
                        style={{ borderColor: needsScale ? '#f2c14e' : item.color }}
                        title={item.arabic}
                        aria-label={item.arabic}
                      >
                        <ProductIcon id={item.id} size={24} className="carried-icon-svg" />
                        <strong className="carried-chip-text">{item.arabic}</strong>
                        {item.isWeighted && (
                          <span className={`carried-weight-badge${needsScale ? ' unweighed' : ''}`} dir="ltr">
                            {formatWeightBadge(item.weightKg)}
                          </span>
                        )}
                      </span>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Touch controls (shown on touch devices only, customizable via Settings) */}
          {isTouchDevice && !layoutEditing && (
            <div id="touch-controls" className="touch-controls-custom">
              <AnalogJoystick
                className="custom-placed"
                onChange={handleAnalogMove}
                style={{
                  left: `${touchLayout.dpad.x}%`,
                  top: `${touchLayout.dpad.y}%`,
                  transform: `translate(-50%, -50%) scale(${touchLayout.dpad.scale})`,
                }}
              />
              <button
                type="button"
                id="touch-phone"
                className="touch-act phone custom-placed"
                style={{
                  left: `${touchLayout.phone.x}%`,
                  top: `${touchLayout.phone.y}%`,
                  transform: `translate(-50%, -50%) scale(${touchLayout.phone.scale})`,
                }}
                onTouchStart={(e) => {
                  e.preventDefault();
                  engineRef.current?.openPhone();
                }}
              >
                📱
              </button>
              {hud.canHandleCash && activeCustomer?.phase === 'paying' && (
                <button
                  type="button"
                  id="touch-cash"
                  className="touch-act cash custom-placed"
                  style={{
                    left: `${touchLayout.cash.x}%`,
                    top: `${touchLayout.cash.y}%`,
                    transform: `translate(-50%, -50%) scale(${touchLayout.cash.scale})`,
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    engineRef.current?.tryOpenDrawer();
                  }}
                >
                  💰
                </button>
              )}
              <button
                type="button"
                id="touch-interact"
                className="touch-act primary custom-placed"
                style={{
                  left: `${touchLayout.interact.x}%`,
                  top: `${touchLayout.interact.y}%`,
                  transform: `translate(-50%, -50%) scale(${touchLayout.interact.scale})`,
                }}
                onTouchStart={(e) => {
                  e.preventDefault();
                  engineRef.current?.interact();
                }}
              >
                E
              </button>
              <button
                type="button"
                id="touch-drop"
                className="touch-act custom-placed"
                style={{
                  left: `${touchLayout.drop.x}%`,
                  top: `${touchLayout.drop.y}%`,
                  transform: `translate(-50%, -50%) scale(${touchLayout.drop.scale})`,
                }}
                onTouchStart={(e) => {
                  e.preventDefault();
                  engineRef.current?.dropLastItem();
                }}
              >
                Q
              </button>
            </div>
          )}
        </div>
      )}

      {/* Cash Drawer (لا كيس / الصرف) Modal */}
      {mode === 'drawer' && drawer && (
        <section id="drawer-modal" className="overlay-screen">
          <div className="drawer-card">
            <div className="drawer-head">
              <div>
                <h2>لا كيس • الصرف</h2>
                <p id="drawer-customer" className="drawer-sub">
                  {drawer.customerArabic}
                </p>
              </div>
              <button
                id="btn-drawer-close"
                className="icon-btn"
                title="سد (Esc)"
                onClick={() => engineRef.current?.closeDrawer()}
              >
                ✕
              </button>
            </div>

            <div className="drawer-summary">
              <div className="sum-box">
                <span>المجموع</span>
                <strong id="drawer-total">{formatDH(drawer.total)}</strong>
              </div>
              <div className="sum-box highlight">
                <span>عطاك</span>
                <strong id="drawer-paid">{formatDH(drawer.paidAmount)}</strong>
              </div>
              <div className="sum-box">
                <span>لي جمعتي</span>
                <strong id="drawer-selected-sum">{formatDH(drawer.selectedTotal)}</strong>
              </div>
            </div>

            <div className="paid-visual-strip">
              <span className="tray-label">
                الفلوس لي حط ليك الكليان فوق الكونتوار:
              </span>
              <div id="drawer-paid-visual" className="paid-visual-items">
                {drawer.paidBreakdown.bills.map((v, idx) => {
                  const meta = MONEY_BY_VALUE[v];
                  return (
                    <span
                      key={`b-${v}-${idx}`}
                      className="mini-bill"
                      data-denom={v}
                      style={{
                        background: meta?.color || '#2c7c4c',
                        borderColor: meta?.accent || '#dce0ab',
                      }}
                    >
                      {v} درهم
                    </span>
                  );
                })}
                {drawer.paidBreakdown.coins.map((v, idx) => {
                  const meta = MONEY_BY_VALUE[v];
                  return (
                    <span
                      key={`c-${v}-${idx}`}
                      className="mini-coin"
                      data-denom={v}
                      style={
                        {
                          '--m-color': meta?.color || '#dfb752',
                          '--m-accent': meta?.accent || '#e2e7eb',
                        } as CSSProperties
                      }
                    >
                      {v === 0.5 ? '50س' : `${v} DH`}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="math-helper">
              <button
                id="btn-toggle-hint"
                className="btn-link"
                onClick={() => engineRef.current?.toggleMathHint()}
              >
                ❓ وري ليا الصرف (عاوني فالحساب)
              </button>
              {drawer.showMathHint && (
                <span className="drawer-hint-row">
                  الصرف الصحيح:{' '}
                  <strong id="drawer-hint-value">{formatDH(drawer.changeDue)}</strong>
                </span>
              )}
            </div>

            {drawer.feedback && (
              <div id="drawer-feedback" className="drawer-feedback">
                {drawer.feedback}
              </div>
            )}

            <div className="selected-tray">
              <div className="tray-label">الصرف لي بغيتي تعطيه:</div>
              <div id="drawer-selected-chips" className="selected-chips">
                {drawer.selectedChange.length === 0 ? (
                  <span className="tray-empty">
                    ختار الفلوس باش ترجع الصرف (ولا 0 درهم إلى بالضبط)
                  </span>
                ) : (
                  drawer.selectedChange.map((val, idx) => (
                    <button
                      key={`sel-${val}-${idx}`}
                      className="selected-money-chip"
                      title="كليكي باش تحيد"
                      onClick={() => engineRef.current?.removeChangeAt(idx)}
                    >
                      {formatDH(val)} ×
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="money-section">
              <div className="money-label">الوراق</div>
              <div id="drawer-bills" className="money-grid bills">
                {BILLS.map((m) => (
                  <button
                    key={m.value}
                    className="money-btn money-bill"
                    data-denom={m.value}
                    style={
                      {
                        '--m-color': m.color,
                        '--m-accent': m.accent,
                      } as CSSProperties
                    }
                    onClick={() => engineRef.current?.addDenomination(m.value, m.type)}
                  >
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="money-section">
              <div className="money-label">الصرف (العملات)</div>
              <div id="drawer-coins" className="money-grid coins">
                {COINS.map((m) => (
                  <button
                    key={m.value}
                    className="money-btn money-coin"
                    data-denom={m.value}
                    style={
                      {
                        '--m-color': m.color,
                        '--m-accent': m.accent,
                      } as CSSProperties
                    }
                    onClick={() => engineRef.current?.addDenomination(m.value, m.type)}
                  >
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="drawer-actions">
              <button
                id="btn-drawer-clear"
                className="btn-secondary"
                onClick={() => engineRef.current?.clearSelectedChange()}
              >
                مسح
              </button>
              <button
                id="btn-drawer-submit"
                className="btn-primary"
                onClick={() => engineRef.current?.submitChange()}
              >
                عطيه الصرف
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Moroccan Commercial Digital Weighing Scale (الميزان الرقمي) Modal */}
      {mode === 'scale' && scaleState && (
        <section id="scale-modal" className="overlay-screen">
          <div className="scale-card is-digital">
            <div className="scale-head">
              <div className="scale-title-wrap">
                <ScaleIcon size={28} />
                <div>
                  <h2>الميزان الرقمي • عبر الديسير</h2>
                  <p className="scale-sub">
                    {scaleState.productArabic} — <strong dir="ltr">{scaleState.pricePerKg} DH / kg</strong>
                  </p>
                </div>
              </div>
              <button
                id="btn-scale-close"
                className="icon-btn"
                title="سد (Esc)"
                onClick={() => engineRef.current?.closeScale()}
              >
                ✕
              </button>
            </div>

            {/* Commercial dark-glass 3-channel digital LED screen */}
            <div className="dscale-screen">
              <div className="dscale-led-cell is-weight">
                <div className="dscale-led-top">
                  <span className="dscale-led-label">الوزن (kg)</span>
                  <span className="dscale-status">
                    <i className={`dscale-dot ${scaleState.currentKg > 0 ? 'is-on' : ''}`} />
                    {scaleState.currentKg > 0 ? 'ثابت' : 'صفر'}
                  </span>
                </div>
                <div className="dscale-digits" dir="ltr">
                  <span className="dscale-ghost" aria-hidden="true">8.888</span>
                  <strong className="dscale-val">{scaleState.currentKg.toFixed(3)}</strong>
                </div>
              </div>

              <div className="dscale-led-cell is-unit">
                <div className="dscale-led-top">
                  <span className="dscale-led-label">ثمن الكيلو (DH)</span>
                </div>
                <div className="dscale-digits" dir="ltr">
                  <span className="dscale-ghost" aria-hidden="true">88.8</span>
                  <strong className="dscale-val">{scaleState.pricePerKg.toFixed(1)}</strong>
                </div>
              </div>

              <div className="dscale-led-cell is-total">
                <div className="dscale-led-top">
                  <span className="dscale-led-label">المجموع (DH)</span>
                </div>
                <div className="dscale-digits" dir="ltr">
                  <span className="dscale-ghost" aria-hidden="true">888.8</span>
                  <strong className="dscale-val">
                    {(Math.round(scaleState.currentKg * scaleState.pricePerKg * 100) / 100).toFixed(2)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="dscale-deck">
              {/* Stainless steel weighing pan with live piled fruits */}
              <div className="scale-pan">
                <div className="scale-pan-fruits">
                  {scaleState.currentKg <= 0 ? (
                    <span className="scale-pan-empty">الميزان خاوي</span>
                  ) : (
                    Array.from({ length: Math.min(10, Math.round(scaleState.currentKg * 2)) }).map((_, i) => (
                      <ProductIcon key={i} id={scaleState.productId} size={32} className="scale-pan-icon" />
                    ))
                  )}
                </div>
                <div className="scale-pan-plate" />
                {scaleState.targetHintKg !== null && (
                  <div className="scale-target-badge">
                    <ProductIcon id={scaleState.productId} size={20} />
                    <span>طلب الكليان:</span>
                    <strong dir="ltr">{scaleState.targetHintKg} kg</strong>
                  </div>
                )}
              </div>

              {/* Tactile digital keypad */}
              <div className="scale-controls-col">
                {scaleState.feedback && (
                  <div className="scale-feedback">{scaleState.feedback}</div>
                )}

                <div className="dscale-presets">
                  {[1, 2, 3].map((kg) => (
                    <button
                      key={kg}
                      type="button"
                      className={`dscale-preset-btn ${scaleState.currentKg === kg ? 'is-active' : ''}`}
                      onClick={() => engineRef.current?.setScaleWeight(kg)}
                    >
                      <span dir="ltr">{kg} kg</span>
                    </button>
                  ))}
                </div>

                <div className="scale-btn-grid">
                  <button
                    type="button"
                    className="scale-step-btn is-add"
                    onClick={() => engineRef.current?.adjustScaleWeight(1)}
                  >
                    +1 kg
                  </button>
                  <button
                    type="button"
                    className="scale-step-btn is-add"
                    onClick={() => engineRef.current?.adjustScaleWeight(0.5)}
                  >
                    +0.5 kg
                  </button>
                  <button
                    type="button"
                    className="scale-step-btn is-sub"
                    disabled={scaleState.currentKg <= 0}
                    onClick={() => engineRef.current?.adjustScaleWeight(-0.5)}
                  >
                    −0.5 kg
                  </button>
                  <button
                    type="button"
                    className="scale-step-btn is-reset"
                    disabled={scaleState.currentKg <= 0}
                    onClick={() => engineRef.current?.resetScaleWeight()}
                  >
                    مسح
                  </button>
                </div>

                <div className="scale-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => engineRef.current?.closeScale()}
                  >
                    رجع
                  </button>
                  <button
                    id="btn-scale-confirm"
                    type="button"
                    className="btn-primary"
                    onClick={() => engineRef.current?.confirmScaleWeight()}
                  >
                    عبر وحط فالميكة
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Smartphone Overlay */}
      {mode === 'phone' && (
        <Smartphone
          hud={hud}
          muted={muted}
          onClose={() => engineRef.current?.closePhone()}
          onOrderStock={(items) =>
            engineRef.current?.orderStock(items) ?? { ok: false, error: 'عاود جرب' }
          }
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPreviewAlarm={() => shopAudio.previewAlarmClock()}
          onUnloadDelivery={() => engineRef.current?.unloadDelivery()}
          onRenderCameraFrame={(canvas, opts) =>
            engineRef.current?.renderCameraViewToCanvas(canvas, opts) ?? false
          }
          onCameraLookDrag={(dx, dy) => engineRef.current?.nudgeLook(dx, dy)}
          onOpenLayoutEditor={() => {
            engineRef.current?.setPaused(true);
            setLayoutEditing(true);
          }}
          myPhone={mePlayer?.phoneNumber}
          peerPlayer={peerPlayer}
          peerCall={peerCall}
          micMuted={micMuted}
          micSpeaking={micSpeaking}
          onCallPeer={handleCallPeer}
          onAcceptPeerCall={handleAcceptPeerCall}
          onDeclinePeerCall={handleDeclinePeerCall}
          onEndPeerCall={handleEndPeerCall}
          onToggleMic={() => void handleToggleMic()}
          onCopyText={(text, label) => void handleCopyPhone(text, label)}
        />
      )}

      {/* Floating incoming / live call banner when Smartphone is closed */}
      {mode !== 'phone' && peerCall.status !== 'idle' && (
        <div className={`live-call-banner ${peerCall.status}`}>
          <div className="live-call-info">
            <span className="live-call-icon" aria-hidden="true">
              {peerCall.status === 'active' ? '🎙️' : '📞'}
            </span>
            <div>
              <strong>
                {peerCall.status === 'incoming'
                  ? `${peerCall.peerName} كيعيط ليك!`
                  : peerCall.status === 'outgoing'
                    ? `كيتصوني لـ ${peerCall.peerName}...`
                    : `${peerCall.peerName} • ${String(Math.floor(peerCallSecs / 60)).padStart(2, '0')}:${String(peerCallSecs % 60).padStart(2, '0')}`}
              </strong>
              {peerCall.peerPhone && (
                <small dir="ltr">{peerCall.peerPhone}</small>
              )}
            </div>
          </div>
          <div className="live-call-actions">
            {peerCall.status === 'incoming' ? (
              <>
                <button
                  type="button"
                  className="live-call-btn answer"
                  onClick={handleAcceptPeerCall}
                >
                  أجب
                </button>
                <button
                  type="button"
                  className="live-call-btn hangup"
                  onClick={handleDeclinePeerCall}
                >
                  قطع
                </button>
              </>
            ) : (
              <>
                {peerCall.status === 'active' && (
                  <button
                    type="button"
                    className={`live-call-btn mute${micMuted ? ' is-muted' : ''}`}
                    onClick={() => void handleToggleMic()}
                    title={micMuted ? 'شعل المايك' : 'سكت المايك'}
                  >
                    {micMuted ? '🔇' : '🎙️'}
                  </button>
                )}
                <button
                  type="button"
                  className="live-call-btn hangup"
                  onClick={handleEndPeerCall}
                >
                  قطع
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {mode === 'paused' && !layoutEditing && (
        <section id="pause-modal" className="overlay-screen">
          <div className="pause-card">
            <h2>موقف • الإعدادات</h2>
            <p className="pause-desc">
              {hud.isCoop && coopRoom
                ? `كود البيت: ${coopRoom.code === 'LOCAL' ? 'أوفلاين P2P' : coopRoom.code} • دورك: ${roleLabelAr(hud.myRole)}`
                : 'الحانوت كيتسناك! رجع تكمل الخدمة فأي وقت.'}
            </p>
            {hud.isCoop && coopRoom && coopRoom.code !== 'LOCAL' && (
              <div className="pause-code-row">
                <button
                  type="button"
                  id="btn-pause-copy-code"
                  className="btn-secondary"
                  onClick={() => void handleCopyCode()}
                >
                  {copiedCode ? '✓ تم نسخ الكود' : `📋 نسخ الكود (${coopRoom.code})`}
                </button>
              </div>
            )}
            <div className="controls-strip compact">
              <div>
                <kbd>WASD</kbd> تمشى
              </div>
              <div>
                <kbd>الماوس</kbd> شوف
              </div>
              <div>
                <kbd>E</kbd> خد / عطي
              </div>
              <div>
                <kbd>Q</kbd> رجع
              </div>
              <div>
                <kbd>C</kbd> لا كيس
              </div>
              <div>
                <kbd>V</kbd> المايك
              </div>
            </div>
            <div className="pause-actions">
              <button
                id="btn-resume"
                className="btn-primary"
                onClick={() => engineRef.current?.resumeFromPause()}
              >
                كمل الخدمة
              </button>
              <button
                id="btn-edit-controls"
                className="btn-secondary"
                onClick={() => setLayoutEditing(true)}
              >
                🎮 تحريك الأزرار
              </button>
              {hud.isCoop && mePlayer && (
                <button
                  className="btn-secondary"
                  onClick={() => netRef.current?.swapRoles()}
                >
                  🔄 بدل الأدوار
                </button>
              )}
              <button
                id="btn-restart"
                className="btn-secondary"
                onClick={() =>
                  hud.isCoop
                    ? netRef.current?.restartGame()
                    : ensureEngineRef.current()?.startGame()
                }
              >
                بدا من جديد
              </button>
              <button
                id="btn-back-to-menu"
                className="btn-secondary"
                onClick={handleReturnToMenu}
              >
                {hud.isCoop ? '🏠 الرجوع للقائمة (الخروج من البيت)' : '🏠 الرجوع إلى القائمة'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Interactive Touch Button Layout Editor */}
      {layoutEditing && (
        <TouchLayoutEditor
          initialLayout={touchLayout}
          onSave={(next) => {
            setTouchLayout(next);
            saveTouchLayout(next);
            setLayoutEditing(false);
            pushToast('تم حفظ مكان الأزرار!', 'good');
          }}
          onCancel={() => {
            setLayoutEditing(false);
            pushToast('تم إلغاء التعديلات', 'info');
          }}
        />
      )}

      {/* Morning wake-up objective hint (non-blocking) */}
      {mode === 'playing' && (hud.alarmRinging || (hud.shopClosed && hud.dayPhase === 'morning')) && (
        <div className={`morning-step-banner ${hud.alarmRinging ? 'urgent' : ''}`}>
          {hud.alarmRinging ? (
            <span>⏰ المكانة كترن! طفيها جنب الناموسية [E]</span>
          ) : hud.location === 'home' ? (
            <span>🚪 حل باب الدار وخرج للحانوت</span>
          ) : (
            <span>🔓 فتح الكاراج (الريدو) باش يجيو الكليان</span>
          )}
        </div>
      )}

      {/* Subtle in-bed sleeping overlay — shows the bedroom & bedside alarm clock without any blocking modal */}
      {mode === 'sleep' && (
        <div className="sleep-inbed-overlay" aria-live="polite">
          <div className="sleep-eyelid top" />
          <div className="sleep-vignette" />
          <div className="sleep-eyelid bottom" />
          <div className="sleep-pill">
            <span className="sleep-pill-icon" aria-hidden="true">😴</span>
            <span>راك ناعس... غادي تفيق بعد</span>
            <strong dir="ltr">{Math.max(1, Math.ceil(sleepRemainingMs / 1000))}s</strong>
          </div>
        </div>
      )}
      {/* Landscape-only guard overlay for phones held in portrait */}
      {isPortraitPhone && (
        <div
          id="rotate-lock-overlay"
          className="rotate-lock-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="قلّب التيليفون بالعرض"
        >
          <div className="rotate-lock-card">
            <div className="rotate-phone-anim" aria-hidden="true">
              <svg viewBox="0 0 88 88" width="84" height="84">
                <rect
                  x="26"
                  y="14"
                  width="36"
                  height="60"
                  rx="7"
                  fill="rgba(16, 48, 36, 0.9)"
                  stroke="#f0d895"
                  strokeWidth="3.5"
                />
                <line x1="38" y1="21" x2="50" y2="21" stroke="#f0d895" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="44" cy="65" r="2.6" fill="#f0d895" />
                <rect x="33" y="28" width="22" height="30" rx="2.5" fill="rgba(240, 216, 149, 0.16)" />
              </svg>
            </div>
            <h2>قلّب التيليفون بالعرض</h2>
            <p>اللعبة كتخدم غير بالوضع الأفقي باش تبان بجودة Full HD وتتحكم مزيان.</p>
            <button
              type="button"
              id="btn-force-landscape"
              className="btn-primary rotate-lock-btn"
              onClick={() => void requestLandscapeFullscreen()}
            >
              دخّل بالعرض (ملء الشاشة)
            </button>
          </div>
        </div>
      )}
    </>
  );
}
