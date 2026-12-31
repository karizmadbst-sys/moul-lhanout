import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  CoopRoomState,
  PlayerLocation,
  PlayerPosePayload,
  SyncGameState,
  ToastType,
} from './data';
import { OfflineP2PGuest, OfflineP2PHost } from './offlineHost';

export interface NetCallbacks {
  onJoined?: (playerId: string, room: CoopRoomState, state: SyncGameState) => void;
  onRoomUpdate?: (room: CoopRoomState) => void;
  onGameState?: (state: SyncGameState) => void;
  onPeerPose?: (pose: PlayerPosePayload) => void;
  onPlayerRemoved?: (playerId: string, reason?: string) => void;
  onToast?: (message: string, type: ToastType) => void;
  onSound?: (sound: string) => void;
  onDeliverAck?: (ok: boolean, accepted: string[]) => void;
  onPickStockAck?: (ok: boolean, productId: string) => void;
  onRoomRestarted?: () => void;
  onDrawerResult?: (res: { ok: boolean; close?: boolean; feedback?: string }) => void;
  onRtcSignal?: (fromId: string, signal: unknown) => void;
  onCallRinging?: (info: { toId: string; toName: string; toPhone: string }) => void;
  onCallIncoming?: (info: { fromId: string; fromName: string; fromPhone: string }) => void;
  onCallAccepted?: (info: { peerId: string; peerName: string; peerPhone: string; startedAt: number }) => void;
  onCallDeclined?: (reason: string) => void;
  onCallEnded?: (byName?: string) => void;
  onError?: (message: string, errorCode?: string) => void;
  onConnectionChange?: (connected: boolean) => void;
}

const SESSION_KEY = 'moul_lhanout_session_id';
const SERVER_URL_KEY = 'moul_lhanout_server_url'; // LAN server key
const WS_CONNECT_TIMEOUT_MS = 6000;
const WS_ROOM_ACK_TIMEOUT_MS = 4500;
const WS_PING_INTERVAL_MS = 15_000;
const HTTP_TIMEOUT_MS = 7500;
const HTTP_POLL_MS = 100;
const RELAY_POSE_MIN_INTERVAL_MS = 150;
const RELAY_MAX_PAYLOAD_CHARS = 15_500;

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

export function getServerUrlOverride(): string {
  try {
    return normalizeServerUrl(localStorage.getItem(SERVER_URL_KEY) || '');
  } catch {
    return '';
  }
}

export function setServerUrlOverride(raw: string): string {
  const clean = normalizeServerUrl(raw);
  try {
    if (clean) {
      localStorage.setItem(SERVER_URL_KEY, clean);
    } else {
      localStorage.removeItem(SERVER_URL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  return clean;
}

export function isLocalOriginUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
      /^10\./.test(h)
    );
  } catch {
    return false;
  }
}

export async function discoverLanServer(extraUrl?: string): Promise<string | null> {
  const candidates = new Set<string>();
  const extra = normalizeServerUrl(extraUrl || '');
  if (extra) candidates.add(extra);
  const saved = getServerUrlOverride();
  if (saved) candidates.add(saved);
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    const host = window.location.hostname;
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^10\./.test(host)
    ) {
      candidates.add(window.location.origin);
    }
  }
  // Common phone & PC Hotspot gateways
  candidates.add('http://192.168.43.1:3000'); // Android Hotspot
  candidates.add('http://172.20.10.1:3000'); // iPhone Hotspot
  candidates.add('http://192.168.137.1:3000'); // Windows Mobile Hotspot
  candidates.add('http://192.168.1.1:3000'); // Home router host

  const probe = async (base: string): Promise<string> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 900);
    try {
      const res = await fetch(`${base}/api/health`, { signal: controller.signal });
      if (!res.ok) throw new Error('not ok');
      const data = (await res.json()) as { ok?: boolean };
      if (!data.ok) throw new Error('bad health');
      return base;
    } finally {
      window.clearTimeout(timer);
    }
  };

  try {
    return await Promise.any([...candidates].map((c) => probe(c)));
  } catch {
    return null;
  }
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function getSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export class CoopNetClient {
  private ws: WebSocket | null = null;
  private cb: NetCallbacks;
  private sessionId = getSessionId();
  private playerId: string | null = null;
  private roomCode: string | null = null;
  private playerName = 'مول الحانوت';
  private closedByUser = false;
  private reconnectTimer: number | null = null;
  private connectTimeoutId: number | null = null;
  private roomAckTimeoutId: number | null = null;
  private pendingRoomFallback: (() => void) | null = null;
  private pollTimerId: number | null = null;
  private pollInFlight = false;
  private pendingOnOpen: (() => void)[] = [];
  private pendingOnFail: (() => void)[] = [];
  private isAutoRejoining = false;
  private transport: 'none' | 'ws' | 'http' | 'p2p_host' | 'p2p_guest' = 'none';
  private preferHttp = false;
  private lastHttpPose: Record<string, unknown> | null = null;
  private requestEpoch = 0;
  private offlineHost: OfflineP2PHost | null = null;
  private offlineGuest: OfflineP2PGuest | null = null;
  private activeServerOverride = '';
  private signalUnsub: Unsubscribe | null = null;
  private signalRoomCode: string | null = null;
  private signalClosed = false;
  private wsPingTimer: number | null = null;
  private relayUnsub: Unsubscribe | null = null;
  private relayRoomCode: string | null = null;
  private relayRole: 'h' | 'g' | null = null;
  private relaySeq = 0;
  private relaySeenSeq = 0;
  private relayLastPoseAt = 0;
  private relayPendingPose: Record<string, unknown> | null = null;
  private relayPoseTimer: number | null = null;
  private relayActive = false;
  private poseSeq = 0;
  private wsUpgradeTimer: number | null = null;
  private wsUpgradeAttempt = 0;
  private serverProbeCache: { url: string; ok: boolean; at: number } | null = null;
  private cleanupNetListeners: (() => void) | null = null;

  constructor(callbacks: NetCallbacks) {
    this.cb = callbacks;
    if (typeof window !== 'undefined') {
      const handleResume = () => {
        if (this.closedByUser || !this.roomCode) return;
        if (this.transport === 'ws' || this.transport === 'http') {
          this.preferHttp = false;
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            this.ensureSocket();
          }
        }
      };
      const handleVisibility = () => {
        if (!document.hidden) handleResume();
      };
      window.addEventListener('online', handleResume);
      document.addEventListener('visibilitychange', handleVisibility);
      this.cleanupNetListeners = () => {
        window.removeEventListener('online', handleResume);
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    }
  }

  get myId(): string | null {
    return this.playerId;
  }

  get isConnected(): boolean {
    if ((this.transport === 'p2p_host' || this.transport === 'p2p_guest') && this.roomCode) {
      return true;
    }
    if (this.transport === 'http' && this.roomCode) return true;
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  get isOfflineMode(): boolean {
    return this.transport === 'p2p_host' || this.transport === 'p2p_guest';
  }

  useServerUrl(raw: string): void {
    const clean = normalizeServerUrl(raw);
    if (clean !== this.activeServerOverride) {
      this.activeServerOverride = clean;
      this.preferHttp = false;
      if (this.ws) {
        const prev = this.ws;
        this.ws = null;
        try {
          prev.close();
        } catch {
          // Ignore close error
        }
      }
    }
  }

  private serverBaseUrl(): string {
    if (this.activeServerOverride) return this.activeServerOverride;
    const raw = String(import.meta.env.VITE_SERVER_URL || '').trim().replace(/\/+$/, '');
    if (raw && /^https?:\/\//i.test(raw)) {
      return raw;
    }
    if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
      return window.location.origin;
    }
    return '';
  }

  private wsUrl(): string {
    const base = this.serverBaseUrl();
    if (!base) throw new Error('No server URL available');
    const url = new URL(base);
    const proto = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${url.host}/ws`;
  }

  private apiUrl(path: string): string {
    return `${this.serverBaseUrl()}${path}`;
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeoutId !== null) {
      window.clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
  }

  private clearRoomAckTimeout(): void {
    if (this.roomAckTimeoutId !== null) {
      window.clearTimeout(this.roomAckTimeoutId);
      this.roomAckTimeoutId = null;
    }
    this.pendingRoomFallback = null;
  }

  private async fetchJsonWithTimeout(
    url: string,
    options: RequestInit,
    timeoutMs = HTTP_TIMEOUT_MS,
  ): Promise<{ res: Response; data: Record<string, unknown> }> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      const data = (await res.json()) as Record<string, unknown>;
      return { res, data };
    } finally {
      window.clearTimeout(timer);
    }
  }

  private stopWsUpgrade(): void {
    if (this.wsUpgradeTimer !== null) {
      window.clearTimeout(this.wsUpgradeTimer);
      this.wsUpgradeTimer = null;
    }
  }

  private scheduleWsUpgrade(): void {
    if (this.closedByUser || !this.roomCode || this.transport !== 'http') return;
    if (this.wsUpgradeTimer !== null) return;
    const delays = [3500, 7000, 15_000];
    const delay = delays[Math.min(this.wsUpgradeAttempt, delays.length - 1)];
    this.wsUpgradeAttempt++;
    this.wsUpgradeTimer = window.setTimeout(() => {
      this.wsUpgradeTimer = null;
      if (this.closedByUser || !this.roomCode || this.transport !== 'http') return;
      if (document.hidden) {
        this.scheduleWsUpgrade();
        return;
      }
      this.preferHttp = false;
      this.ensureSocket();
    }, delay);
  }

  private stopHttpPolling(): void {
    if (this.pollTimerId !== null) {
      window.clearTimeout(this.pollTimerId);
      this.pollTimerId = null;
    }
    this.pollInFlight = false;
  }

  private startHttpPolling(): void {
    this.stopHttpPolling();
    this.scheduleWsUpgrade();
    const tick = async () => {
      if (this.closedByUser || this.transport !== 'http' || !this.roomCode) return;
      if (this.pollInFlight) {
        this.pollTimerId = window.setTimeout(() => void tick(), HTTP_POLL_MS);
        return;
      }
      this.pollInFlight = true;
      const code = this.roomCode;
      const epoch = this.requestEpoch;
      const poseToSend = this.lastHttpPose;
      this.lastHttpPose = null;
      try {
        const res = await fetch(this.apiUrl(`/api/rooms/${encodeURIComponent(code)}/sync`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: this.sessionId,
            ...(poseToSend ? { pose: poseToSend } : {}),
          }),
        });
        if (epoch !== this.requestEpoch || this.closedByUser || this.transport !== 'http') return;
        const data = (await res.json()) as Record<string, unknown>;
        if (!res.ok || !data.ok) {
          if (data.errorCode === 'ROOM_NOT_FOUND') {
            this.stopHttpPolling();
            this.roomCode = null;
            this.playerId = null;
            this.transport = 'none';
            this.cb.onConnectionChange?.(false);
            this.cb.onError?.(
              String(data.message || 'هاد الكود ما كاينش! تأكد من الكود.'),
              'ROOM_NOT_FOUND',
            );
            return;
          }
        } else {
          if (Array.isArray(data.events)) {
            for (const ev of data.events) {
              if (ev && typeof ev === 'object') {
                this.dispatchMessage(ev as Record<string, unknown>);
              }
            }
          }
          if (data.room) {
            this.cb.onRoomUpdate?.(data.room as CoopRoomState);
          }
          if (data.state) {
            this.cb.onGameState?.(data.state as SyncGameState);
          }
          if (data.peerPose && typeof data.peerPose === 'object') {
            this.cb.onPeerPose?.(data.peerPose as PlayerPosePayload);
          }
          this.cb.onConnectionChange?.(true);
        }
      } catch {
        this.cb.onConnectionChange?.(false);
      } finally {
        this.pollInFlight = false;
        if (!this.closedByUser && this.transport === 'http' && this.roomCode) {
          const delay = document.hidden ? 600 : HTTP_POLL_MS;
          this.pollTimerId = window.setTimeout(() => void tick(), delay);
        }
      }
    };
    this.pollTimerId = window.setTimeout(() => void tick(), HTTP_POLL_MS);
  }

  private stopWsPing(): void {
    if (this.wsPingTimer !== null) {
      window.clearInterval(this.wsPingTimer);
      this.wsPingTimer = null;
    }
  }

  private startWsPing(): void {
    this.stopWsPing();
    this.wsPingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // onclose handles reconnect
        }
      }
    }, WS_PING_INTERVAL_MS);
  }

  private clearRelayPoseTimer(): void {
    if (this.relayPoseTimer !== null) {
      window.clearTimeout(this.relayPoseTimer);
      this.relayPoseTimer = null;
    }
    this.relayPendingPose = null;
  }

  private stopCloudRelay(): void {
    this.clearRelayPoseTimer();
    const unsub = this.relayUnsub;
    this.relayUnsub = null;
    this.relayActive = false;
    this.relayRoomCode = null;
    this.relayRole = null;
    this.relaySeq = 0;
    this.relaySeenSeq = 0;
    this.relayLastPoseAt = 0;
    if (unsub) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe error
      }
    }
  }

  private activateCloudRelay(
    code: string,
    role: 'h' | 'g',
    onMessage: (msg: Record<string, unknown>) => void,
  ): void {
    if (this.closedByUser || (this.relayActive && this.relayRoomCode === code && this.relayRole === role)) {
      return;
    }
    this.stopCloudRelay();
    this.relayActive = true;
    this.relayRoomCode = code;
    this.relayRole = role;
    const otherRole: 'h' | 'g' = role === 'h' ? 'g' : 'h';
    const relayPath = `rooms/${code}/relay`;

    try {
      const q = query(
        collection(db, 'rooms', code, 'relay'),
        where('createdAt', '>=', new Date(0)),
        orderBy('createdAt', 'desc'),
        limit(40),
      );
      this.relayUnsub = onSnapshot(
        q,
        (snap) => {
          if (this.closedByUser || !this.relayActive || this.relayRoomCode !== code) return;
          const fresh: { seq: number; payload: string }[] = [];
          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            const data = change.doc.data() as { from?: unknown; seq?: unknown; payload?: unknown };
            if (data.from !== otherRole) continue;
            const seq = Number(data.seq);
            if (!Number.isInteger(seq) || seq <= this.relaySeenSeq) continue;
            if (typeof data.payload !== 'string') continue;
            fresh.push({ seq, payload: data.payload });
          }
          fresh.sort((a, b) => a.seq - b.seq);
          let latestPoseItem: { seq: number; parsed: Record<string, unknown> } | null = null;
          const ordered: { seq: number; parsed: Record<string, unknown>; isPose: boolean }[] = [];
          for (const item of fresh) {
            this.relaySeenSeq = Math.max(this.relaySeenSeq, item.seq);
            try {
              const parsed = JSON.parse(item.payload) as Record<string, unknown>;
              const isPose = parsed.type === 'player:pose' || parsed.type === 'peer:pose';
              if (isPose) {
                latestPoseItem = { seq: item.seq, parsed };
              }
              ordered.push({ seq: item.seq, parsed, isPose });
            } catch {
              // Ignore malformed relay message
            }
          }
          // Skip stale intermediate poses within the same snapshot batch
          for (const entry of ordered) {
            if (entry.isPose && latestPoseItem && entry.seq !== latestPoseItem.seq) {
              continue;
            }
            onMessage(entry.parsed);
          }
        },
        (err) => {
          if (this.closedByUser || !this.relayActive) return;
          // Room may have been closed by peer on exit
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.includes('permission-denied')) {
            console.warn('Relay listener warning:', msg);
          }
        },
      );
    } catch {
      this.relayActive = false;
      handleFirestoreError(new Error('Failed to start cloud relay'), OperationType.LIST, relayPath);
    }

    this.cb.onConnectionChange?.(true);
  }

  private writeCloudRelayDoc(
    payload: Record<string, unknown>,
    code: string,
    role: 'h' | 'g',
    explicitSeq?: number,
  ): void {
    let serialized: string;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return;
    }
    if (serialized.length < 2 || serialized.length > RELAY_MAX_PAYLOAD_CHARS) return;

    const seq = explicitSeq ?? ++this.relaySeq;
    if (seq > 1_000_000) return;
    const msgId = `${role}_${seq}`;
    void setDoc(doc(db, 'rooms', code, 'relay', msgId), {
      from: role,
      seq,
      payload: serialized,
      createdAt: serverTimestamp(),
    }).catch(() => {
      // Room may have closed or device briefly lost signal
    });
  }

  private sendCloudRelay(
    payload: Record<string, unknown>,
    opts?: { allowWhenClosing?: boolean; code?: string; role?: 'h' | 'g'; seq?: number },
  ): void {
    const code = opts?.code ?? this.relayRoomCode;
    const role = opts?.role ?? this.relayRole;
    if (!code || !role) return;
    if (!opts?.allowWhenClosing && (!this.relayActive || this.closedByUser)) return;

    const type = String(payload.type || '');
    const isPose = type === 'player:pose' || type === 'peer:pose';
    if (isPose && !opts?.allowWhenClosing) {
      const now = Date.now();
      const elapsed = now - this.relayLastPoseAt;
      if (elapsed < RELAY_POSE_MIN_INTERVAL_MS) {
        // Coalesce latest pose and flush on trailing edge so stop/turn poses are never dropped
        this.relayPendingPose = payload;
        if (this.relayPoseTimer === null) {
          const waitMs = Math.max(16, RELAY_POSE_MIN_INTERVAL_MS - elapsed);
          this.relayPoseTimer = window.setTimeout(() => {
            this.relayPoseTimer = null;
            const pending = this.relayPendingPose;
            this.relayPendingPose = null;
            if (!pending || !this.relayActive || this.closedByUser || !this.relayRoomCode || !this.relayRole) {
              return;
            }
            this.relayLastPoseAt = Date.now();
            this.writeCloudRelayDoc(pending, this.relayRoomCode, this.relayRole);
          }, waitMs);
        }
        return;
      }
      this.clearRelayPoseTimer();
      this.relayLastPoseAt = now;
    }

    this.writeCloudRelayDoc(payload, code, role, opts?.seq);
  }

  private dispatchMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type || '');
    if (type === 'pong') return;
    if (type === 'room:joined') {
      this.clearRoomAckTimeout();
      this.isAutoRejoining = false;
      this.playerId = String(msg.playerId || '');
      const room = msg.room as CoopRoomState;
      const state = msg.state as SyncGameState;
      this.roomCode = room.code;
      this.cb.onJoined?.(this.playerId, room, state);
    } else if (type === 'room:update') {
      this.cb.onRoomUpdate?.(msg.room as CoopRoomState);
    } else if (type === 'room:error') {
      this.clearRoomAckTimeout();
      const errorCode = msg.errorCode ? String(msg.errorCode) : undefined;
      if (this.isAutoRejoining || errorCode === 'ROOM_NOT_FOUND') {
        this.isAutoRejoining = false;
        this.roomCode = null;
        this.playerId = null;
        this.transport = 'none';
        this.stopHttpPolling();
      }
      this.cb.onError?.(String(msg.message || 'وقع مشكل فالاتصال'), errorCode);
    } else if (type === 'game:state') {
      this.cb.onGameState?.(msg.state as SyncGameState);
    } else if (type === 'peer:pose') {
      this.cb.onPeerPose?.(msg.pose as PlayerPosePayload);
    } else if (type === 'player:removed') {
      const removedId = String(msg.playerId || '');
      if (removedId) {
        this.cb.onPlayerRemoved?.(removedId, msg.reason ? String(msg.reason) : 'left');
      }
    } else if (type === 'room:leave') {
      const leavingId = msg.playerId ? String(msg.playerId) : '';
      if (leavingId) {
        this.cb.onPlayerRemoved?.(leavingId, 'left');
      }
      this.cb.onToast?.('المضيف خرج من البيت.', 'warn');
      this.cb.onConnectionChange?.(false);
    } else if (type === 'game:toast') {
      this.cb.onToast?.(
        String(msg.message || ''),
        (msg.toastType as ToastType) || 'info',
      );
    } else if (type === 'game:sound') {
      this.cb.onSound?.(String(msg.sound || ''));
    } else if (type === 'action:deliver_ack') {
      this.cb.onDeliverAck?.(
        Boolean(msg.ok),
        Array.isArray(msg.accepted) ? msg.accepted.map(String) : [],
      );
    } else if (type === 'action:pick_stock_ack') {
      this.cb.onPickStockAck?.(Boolean(msg.ok), String(msg.productId || ''));
    } else if (type === 'room:restarted') {
      this.cb.onRoomRestarted?.();
    } else if (type === 'drawer:result') {
      this.cb.onDrawerResult?.({
        ok: Boolean(msg.ok),
        close: Boolean(msg.close),
        feedback: msg.feedback ? String(msg.feedback) : undefined,
      });
    } else if (type === 'rtc:signal') {
      this.cb.onRtcSignal?.(String(msg.fromId || ''), msg.signal);
    } else if (type === 'call:ringing') {
      this.cb.onCallRinging?.({
        toId: String(msg.toId || ''),
        toName: String(msg.toName || 'صاحبي'),
        toPhone: String(msg.toPhone || ''),
      });
    } else if (type === 'call:incoming') {
      this.cb.onCallIncoming?.({
        fromId: String(msg.fromId || ''),
        fromName: String(msg.fromName || 'صاحبي'),
        fromPhone: String(msg.fromPhone || ''),
      });
    } else if (type === 'call:accepted') {
      this.cb.onCallAccepted?.({
        peerId: String(msg.peerId || ''),
        peerName: String(msg.peerName || 'صاحبي'),
        peerPhone: String(msg.peerPhone || ''),
        startedAt: Number(msg.startedAt) || Date.now(),
      });
    } else if (type === 'call:declined') {
      this.cb.onCallDeclined?.(String(msg.reason || 'تقطعت المكالمة.'));
    } else if (type === 'call:ended') {
      this.cb.onCallEnded?.(msg.byName ? String(msg.byName) : undefined);
    }
  }

  private failPendingSocket(): void {
    this.clearConnectTimeout();
    this.pendingOnOpen = [];
    const failQueue = [...this.pendingOnFail];
    this.pendingOnFail = [];
    for (const fn of failQueue) fn();
  }

  private ensureSocket(onOpen?: () => void, onFail?: () => void): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.transport = 'ws';
      onOpen?.();
      return;
    }
    if (onOpen) this.pendingOnOpen.push(onOpen);
    if (onFail) this.pendingOnFail.push(onFail);
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }

    this.closedByUser = false;
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.wsUrl());
    } catch {
      this.preferHttp = true;
      this.failPendingSocket();
      return;
    }
    this.ws = socket;

    this.clearConnectTimeout();
    this.connectTimeoutId = window.setTimeout(() => {
      if (this.ws === socket && socket.readyState === WebSocket.CONNECTING) {
        this.ws = null;
        this.preferHttp = true;
        try {
          socket.close();
        } catch {
          // Ignore close error on timed-out socket
        }
        this.failPendingSocket();
      }
    }, WS_CONNECT_TIMEOUT_MS);

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.clearConnectTimeout();
      this.stopHttpPolling();
      this.stopWsUpgrade();
      this.wsUpgradeAttempt = 0;
      this.startWsPing();
      this.transport = 'ws';
      this.preferHttp = false;
      this.pendingOnFail = [];
      this.cb.onConnectionChange?.(true);
      const queue = [...this.pendingOnOpen];
      this.pendingOnOpen = [];
      for (const fn of queue) fn();
      // Auto-rejoin room if reconnecting after a dropped mobile connection
      if (this.roomCode && queue.length === 0) {
        this.isAutoRejoining = true;
        this.sendRaw({
          type: 'room:join',
          code: this.roomCode,
          name: this.playerName,
          sessionId: this.sessionId,
        });
      }
    };

    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.dispatchMessage(msg);
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.clearConnectTimeout();
      this.stopWsPing();
      this.ws = null;
      const hadPending = this.pendingOnFail.length > 0;
      if (hadPending) {
        this.preferHttp = true;
        this.failPendingSocket();
        return;
      }
      if (this.pendingRoomFallback) {
        const fallback = this.pendingRoomFallback;
        this.clearRoomAckTimeout();
        this.preferHttp = true;
        fallback();
        return;
      }
      this.cb.onConnectionChange?.(false);
      if (!this.closedByUser && this.roomCode) {
        // Immediately switch to HTTP polling if WS drops so active play never freezes
        if (this.transport === 'ws') {
          this.transport = 'http';
          this.startHttpPolling();
        } else if (this.transport === 'http') {
          this.scheduleWsUpgrade();
        }
        if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (!this.closedByUser && this.roomCode && !this.preferHttp) {
            this.ensureSocket();
          }
        }, 2000);
      }
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      // onclose fires right after, or timeout triggers HTTP fallback cleanly
    };
  }

  private async httpCreateRoom(name: string, epoch: number): Promise<void> {
    this.clearRoomAckTimeout();
    this.stopHttpPolling();
    try {
      const { res, data } = await this.fetchJsonWithTimeout(this.apiUrl('/api/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          sessionId: this.sessionId,
        }),
      });
      if (epoch !== this.requestEpoch) return;
      if (!res.ok || !data.ok || !data.room) {
        this.cb.onError?.(
          String(data.message || 'ما قدرناش نصاوبو البيت. عاود جرب.'),
          String(data.errorCode || 'CREATE_FAILED'),
        );
        return;
      }
      this.transport = 'http';
      this.closedByUser = false;
      this.isAutoRejoining = false;
      this.playerId = String(data.playerId || '');
      const room = data.room as CoopRoomState;
      const state = data.state as SyncGameState;
      this.roomCode = room.code;
      this.cb.onConnectionChange?.(true);
      this.cb.onJoined?.(this.playerId, room, state);
      this.startHttpPolling();
    } catch {
      if (epoch !== this.requestEpoch) return;
      this.cb.onError?.('ما قدرناش نتصلو بالسيرفر. تأكد من الإنترنت وعاود جرب.', 'CONNECT_ERROR');
    }
  }

  private async httpJoinRoom(code: string, name: string, epoch: number): Promise<void> {
    this.clearRoomAckTimeout();
    this.stopHttpPolling();
    try {
      const { res, data } = await this.fetchJsonWithTimeout(
        this.apiUrl(`/api/rooms/${encodeURIComponent(code)}/join`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            sessionId: this.sessionId,
          }),
        },
      );
      if (epoch !== this.requestEpoch) return;
      if (!res.ok || !data.ok || !data.room) {
        this.cb.onError?.(
          String(data.message || 'هاد الكود ما كاينش! تأكد من الكود.'),
          String(data.errorCode || 'JOIN_FAILED'),
        );
        return;
      }
      this.transport = 'http';
      this.closedByUser = false;
      this.isAutoRejoining = false;
      this.playerId = String(data.playerId || '');
      const room = data.room as CoopRoomState;
      const state = data.state as SyncGameState;
      this.roomCode = room.code;
      this.cb.onConnectionChange?.(true);
      this.cb.onJoined?.(this.playerId, room, state);
      this.startHttpPolling();
    } catch {
      if (epoch !== this.requestEpoch) return;
      this.cb.onError?.('ما قدرناش نتصلو بالسيرفر. تأكد من الإنترنت وعاود جرب.', 'CONNECT_ERROR');
    }
  }

  private sendRaw(payload: Record<string, unknown>): void {
    if (this.transport === 'p2p_host' && this.offlineHost) {
      this.offlineHost.handleHostMessage(payload);
      return;
    }
    if (this.transport === 'p2p_guest' && this.offlineGuest) {
      this.offlineGuest.send(payload);
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
        return;
      } catch {
        // Fall through to HTTP fallback if socket broke mid-send
      }
    }
    if (this.transport === 'http' && this.roomCode) {
      const type = String(payload.type || '');
      if (type === 'player:pose') {
        const { type: _t, ...poseFields } = payload;
        void _t;
        this.lastHttpPose = poseFields;
        return;
      }
      const code = this.roomCode;
      const epoch = this.requestEpoch;
      void fetch(this.apiUrl(`/api/rooms/${encodeURIComponent(code)}/action`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          sessionId: this.sessionId,
        }),
      })
        .then(async (res) => {
          if (epoch !== this.requestEpoch || this.closedByUser) return;
          const data = (await res.json()) as Record<string, unknown>;
          if (Array.isArray(data.events)) {
            for (const ev of data.events) {
              if (ev && typeof ev === 'object') {
                this.dispatchMessage(ev as Record<string, unknown>);
              }
            }
          }
          if (data.room) {
            this.cb.onRoomUpdate?.(data.room as CoopRoomState);
          }
          if (data.state) {
            this.cb.onGameState?.(data.state as SyncGameState);
          }
        })
        .catch(() => {
          // Next sync poll will recover automatically
        });
    }
  }

  private armRoomAckFallback(epoch: number, fallback: () => void): void {
    this.clearRoomAckTimeout();
    this.pendingRoomFallback = fallback;
    this.roomAckTimeoutId = window.setTimeout(() => {
      if (epoch !== this.requestEpoch || this.closedByUser) return;
      this.clearRoomAckTimeout();
      this.preferHttp = true;
      fallback();
    }, WS_ROOM_ACK_TIMEOUT_MS);
  }

  createRoom(name: string): void {
    this.playerName = name.trim() || 'مول الحانوت';
    this.isAutoRejoining = false;
    this.closedByUser = false;
    this.clearRoomAckTimeout();
    const epoch = ++this.requestEpoch;
    const fallback = () => {
      if (epoch !== this.requestEpoch) return;
      void this.httpCreateRoom(this.playerName, epoch);
    };
    if (this.preferHttp) {
      fallback();
      return;
    }
    this.ensureSocket(
      () => {
        if (epoch !== this.requestEpoch) return;
        this.armRoomAckFallback(epoch, fallback);
        this.sendRaw({
          type: 'room:create',
          name: this.playerName,
          sessionId: this.sessionId,
        });
      },
      fallback,
    );
  }

  joinRoom(code: string, name: string): void {
    const clean = normalizeRoomCode(code);
    this.playerName = name.trim() || 'صاحبي';
    this.isAutoRejoining = false;
    this.closedByUser = false;
    this.clearRoomAckTimeout();
    const epoch = ++this.requestEpoch;
    const fallback = () => {
      if (epoch !== this.requestEpoch) return;
      void this.httpJoinRoom(clean, this.playerName, epoch);
    };
    if (this.preferHttp) {
      fallback();
      return;
    }
    this.ensureSocket(
      () => {
        if (epoch !== this.requestEpoch) return;
        this.armRoomAckFallback(epoch, fallback);
        this.sendRaw({
          type: 'room:join',
          code: clean,
          name: this.playerName,
          sessionId: this.sessionId,
        });
      },
      fallback,
    );
  }

  private closeActiveSignalRoom(): void {
    const unsub = this.signalUnsub;
    this.signalUnsub = null;
    if (unsub) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe errors
      }
    }
    const code = this.signalRoomCode;
    const alreadyClosed = this.signalClosed;
    this.signalRoomCode = null;
    this.signalClosed = true;
    if (code && !alreadyClosed) {
      void updateDoc(doc(db, 'rooms', code), {
        status: 'closed',
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Room may already be closed by peer or offline
      });
    }
  }

  private randomSixDigitCode(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      return String(100000 + (arr[0] % 900000));
    }
    return String(100000 + Math.floor(Math.random() * 900000));
  }

  private randomHostToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`.slice(0, 24);
  }

  private async isDedicatedServerReachable(): Promise<boolean> {
    const base = this.serverBaseUrl();
    if (!base) return false;
    const now = Date.now();
    if (
      this.serverProbeCache &&
      this.serverProbeCache.url === base &&
      now - this.serverProbeCache.at < 15_000
    ) {
      return this.serverProbeCache.ok;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1800);
    let ok = false;
    try {
      const res = await fetch(`${base}/api/health`, { signal: controller.signal });
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean; transport?: string; rooms?: unknown };
          ok = Boolean(data.ok && (data.transport === 'ws+http' || typeof data.rooms === 'number'));
        }
      }
    } catch {
      ok = false;
    } finally {
      window.clearTimeout(timer);
    }
    this.serverProbeCache = { url: base, ok, at: now };
    return ok;
  }

  private async doesServerRoomExist(code: string): Promise<boolean> {
    const base = this.serverBaseUrl();
    if (!base) return false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1600);
    try {
      const res = await fetch(`${base}/api/rooms/${encodeURIComponent(code)}/exists`, {
        signal: controller.signal,
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { ok?: boolean; exists?: boolean };
      return Boolean(data.ok && data.exists);
    } catch {
      return false;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async createSixDigitRoom(name: string): Promise<string> {
    this.leaveRoom();
    const epoch = this.requestEpoch;
    this.closedByUser = false;
    const cleanName = (name.trim() || 'مول الحانوت').slice(0, 24);
    this.playerName = cleanName;

    if (await this.isDedicatedServerReachable()) {
      if (epoch !== this.requestEpoch || this.closedByUser) return '';
      this.createRoom(cleanName);
      return '';
    }
    if (epoch !== this.requestEpoch || this.closedByUser) return '';

    let chosenCode = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      if (epoch !== this.requestEpoch || this.closedByUser) return '';
      const candidate = this.randomSixDigitCode();
      const path = `rooms/${candidate}`;
      try {
        const snap = await getDoc(doc(db, 'rooms', candidate));
        if (!snap.exists()) {
          chosenCode = candidate;
          break;
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, path);
      }
    }
    if (epoch !== this.requestEpoch || this.closedByUser) return '';
    if (!chosenCode) {
      throw new Error('ما قدرناش نلقاو كود خاوي دابا. عاود جرب.');
    }

    const host = new OfflineP2PHost(cleanName, {
      displayCode: chosenCode,
      onLocal: (msg) => {
        if (this.offlineHost !== host) return;
        this.dispatchMessage(msg);
      },
      onReady: () => {
        if (this.offlineHost !== host) return;
        this.transport = 'p2p_host';
        this.roomCode = chosenCode;
        this.cb.onConnectionChange?.(true);
      },
      onChannelOpen: () => {
        if (this.offlineHost !== host) return;
        this.stopCloudRelay();
      },
      onNeedRelay: () => {
        if (this.offlineHost !== host || this.closedByUser) return;
        this.activateCloudRelay(chosenCode, 'h', (msg) => host.receiveExternalMessage(msg));
        host.setExternalTransport((payload) => this.sendCloudRelay(payload));
      },
      onDisconnect: () => {
        if (this.offlineHost !== host) return;
        this.cb.onConnectionChange?.(false);
      },
      onFailed: (msg) => {
        if (this.offlineHost !== host) return;
        this.activateCloudRelay(chosenCode, 'h', (m) => host.receiveExternalMessage(m));
        host.setExternalTransport((payload) => this.sendCloudRelay(payload));
        if (!this.relayActive) {
          this.cb.onError?.(msg, 'OFFLINE_CONNECT_FAILED');
        }
      },
    });
    this.offlineHost = host;
    this.transport = 'p2p_host';
    this.roomCode = chosenCode;

    let offer: string;
    try {
      offer = await host.createRawOffer(true);
    } catch (err) {
      host.close();
      if (this.offlineHost === host) {
        this.offlineHost = null;
        this.transport = 'none';
        this.roomCode = null;
      }
      throw err;
    }
    if (epoch !== this.requestEpoch || this.closedByUser || this.offlineHost !== host) {
      host.close();
      if (this.offlineHost === host) {
        this.offlineHost = null;
        this.transport = 'none';
        this.roomCode = null;
      }
      return '';
    }
    if (offer.length > 12000) {
      host.close();
      this.offlineHost = null;
      this.transport = 'none';
      this.roomCode = null;
      throw new Error('بيانات الاتصال كبيرة بزاف. عاود جرب.');
    }

    const roomRef = doc(db, 'rooms', chosenCode);
    const roomPath = `rooms/${chosenCode}`;
    const hostToken = this.randomHostToken();
    try {
      await setDoc(roomRef, {
        status: 'waiting',
        hostName: cleanName,
        hostToken,
        offer,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      host.close();
      this.offlineHost = null;
      this.transport = 'none';
      this.roomCode = null;
      handleFirestoreError(err, OperationType.CREATE, roomPath);
    }

    this.signalRoomCode = chosenCode;
    this.signalClosed = false;
    let answerApplied = false;

    this.signalUnsub = onSnapshot(
      roomRef,
      (snap) => {
        if (this.offlineHost !== host || this.closedByUser || answerApplied) return;
        if (!snap.exists()) return;
        const data = snap.data() as { status?: string; answer?: string };
        if (data.status === 'joined' && typeof data.answer === 'string' && data.answer.length >= 10) {
          answerApplied = true;
          // Keep the Firestore room open (status: 'joined') until leaveRoom() so cloud relay stays available if P2P is blocked by NAT/CGNAT
          void host
            .acceptRawAnswer(data.answer)
            .catch(() => {
              this.activateCloudRelay(chosenCode, 'h', (m) => host.receiveExternalMessage(m));
              host.setExternalTransport((payload) => this.sendCloudRelay(payload));
            });
        }
      },
      (err) => {
        if (this.closedByUser || answerApplied) return;
        handleFirestoreError(err, OperationType.GET, roomPath);
      },
    );

    host.emitHostLobby();
    return chosenCode;
  }

  async joinSixDigitRoom(codeRaw: string, name: string): Promise<void> {
    const code = normalizeRoomCode(codeRaw);
    if (!/^[1-9][0-9]{5}$/.test(code)) {
      throw new Error('كتب كود البيت مكون من 6 أرقام (مثال: 482917)!');
    }
    this.leaveRoom();
    const epoch = this.requestEpoch;
    this.closedByUser = false;
    const cleanName = (name.trim() || 'صاحبي').slice(0, 24);
    this.playerName = cleanName;

    if (await this.isDedicatedServerReachable()) {
      if (epoch !== this.requestEpoch || this.closedByUser) return;
      if (await this.doesServerRoomExist(code)) {
        if (epoch !== this.requestEpoch || this.closedByUser) return;
        this.joinRoom(code, cleanName);
        return;
      }
      if (epoch !== this.requestEpoch || this.closedByUser) return;
      const roomRefCheck = doc(db, 'rooms', code);
      const snapCheck = await getDoc(roomRefCheck).catch(() => null);
      if (epoch !== this.requestEpoch || this.closedByUser) return;
      if (!snapCheck || !snapCheck.exists()) {
        this.joinRoom(code, cleanName);
        return;
      }
    }
    if (epoch !== this.requestEpoch || this.closedByUser) return;

    const roomRef = doc(db, 'rooms', code);
    const roomPath = `rooms/${code}`;
    let data: { status?: string; offer?: string } | null = null;
    try {
      const snap = await getDoc(roomRef);
      if (!snap.exists()) {
        throw new Error('هاد الكود ما كاينش! تأكد من 6 أرقام.');
      }
      data = snap.data() as { status?: string; offer?: string };
    } catch (err) {
      if (err instanceof Error && err.message.includes('هاد الكود')) throw err;
      handleFirestoreError(err, OperationType.GET, roomPath);
    }
    if (epoch !== this.requestEpoch || this.closedByUser) return;

    if (!data || data.status !== 'waiting' || typeof data.offer !== 'string') {
      throw new Error('هاد البيت عامر ولا تسد! طلب من صاحبك كود جديد.');
    }

    const guest = new OfflineP2PGuest(cleanName, {
      sessionId: this.sessionId,
      onMessage: (msg) => {
        if (this.offlineGuest !== guest) return;
        this.dispatchMessage(msg);
      },
      onChannelOpen: () => {
        if (this.offlineGuest !== guest) return;
        this.stopCloudRelay();
      },
      onNeedRelay: () => {
        if (this.offlineGuest !== guest || this.closedByUser) return;
        this.activateCloudRelay(code, 'g', (m) => guest.receiveExternalMessage(m));
        guest.setExternalTransport((payload) => this.sendCloudRelay(payload));
      },
      onDisconnect: () => {
        if (this.offlineGuest !== guest) return;
        this.cb.onConnectionChange?.(false);
      },
      onFailed: (msg) => {
        if (this.offlineGuest !== guest) return;
        this.activateCloudRelay(code, 'g', (m) => guest.receiveExternalMessage(m));
        guest.setExternalTransport((payload) => this.sendCloudRelay(payload));
        if (!this.relayActive) {
          this.cb.onError?.(msg, 'OFFLINE_CONNECT_FAILED');
        }
      },
    });
    this.offlineGuest = guest;
    this.transport = 'p2p_guest';
    this.roomCode = code;
    this.signalRoomCode = code;
    this.signalClosed = false;

    let answer: string;
    try {
      answer = await guest.createRawAnswer(data.offer, true);
    } catch (err) {
      guest.close();
      if (this.offlineGuest === guest) {
        this.offlineGuest = null;
        this.transport = 'none';
        this.roomCode = null;
        this.signalRoomCode = null;
        this.signalClosed = true;
      }
      throw err;
    }
    if (epoch !== this.requestEpoch || this.closedByUser || this.offlineGuest !== guest) {
      guest.close();
      if (this.offlineGuest === guest) {
        this.offlineGuest = null;
        this.transport = 'none';
        this.roomCode = null;
        this.signalRoomCode = null;
        this.signalClosed = true;
      }
      return;
    }
    if (answer.length > 12000) {
      guest.close();
      this.offlineGuest = null;
      this.transport = 'none';
      this.roomCode = null;
      this.signalRoomCode = null;
      this.signalClosed = true;
      throw new Error('بيانات الاتصال كبيرة بزاف. عاود جرب.');
    }

    try {
      await updateDoc(roomRef, {
        status: 'joined',
        answer,
        guestName: cleanName,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      guest.close();
      this.offlineGuest = null;
      this.transport = 'none';
      this.roomCode = null;
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
  }

  async startOfflineHost(name: string): Promise<string> {
    this.leaveRoom();
    this.closedByUser = false;
    this.playerName = name.trim() || 'مول الحانوت';
    const host = new OfflineP2PHost(this.playerName, {
      onLocal: (msg) => {
        if (this.offlineHost !== host) return;
        this.dispatchMessage(msg);
      },
      onReady: () => {
        if (this.offlineHost !== host) return;
        this.transport = 'p2p_host';
        this.roomCode = 'LOCAL';
        this.cb.onConnectionChange?.(true);
      },
      onDisconnect: () => {
        if (this.offlineHost !== host) return;
        this.cb.onConnectionChange?.(false);
      },
      onFailed: (msg) => {
        if (this.offlineHost !== host) return;
        this.cb.onError?.(msg, 'OFFLINE_CONNECT_FAILED');
      },
    });
    this.offlineHost = host;
    this.transport = 'p2p_host';
    return host.createOfferCode();
  }

  async acceptOfflineAnswer(answerCode: string): Promise<void> {
    if (!this.offlineHost) {
      throw new Error('صاوب كود الأوفلاين (Host) بعدا!');
    }
    await this.offlineHost.acceptAnswerCode(answerCode);
  }

  async joinOfflineOffer(offerCode: string, name: string): Promise<string> {
    this.leaveRoom();
    this.closedByUser = false;
    this.playerName = name.trim() || 'صاحبي';
    const guest = new OfflineP2PGuest(this.playerName, {
      sessionId: this.sessionId,
      onMessage: (msg) => {
        if (this.offlineGuest !== guest) return;
        this.dispatchMessage(msg);
      },
      onDisconnect: () => {
        if (this.offlineGuest !== guest) return;
        this.cb.onConnectionChange?.(false);
      },
      onFailed: (msg) => {
        if (this.offlineGuest !== guest) return;
        this.cb.onError?.(msg, 'OFFLINE_CONNECT_FAILED');
      },
    });
    this.offlineGuest = guest;
    this.transport = 'p2p_guest';
    this.roomCode = 'LOCAL';
    return guest.createAnswerFromOffer(offerCode);
  }

  cancelOfflineSetup(): void {
    this.closedByUser = true;
    this.requestEpoch++;
    this.stopCloudRelay();
    this.closeActiveSignalRoom();
    const h = this.offlineHost;
    const g = this.offlineGuest;
    this.offlineHost = null;
    this.offlineGuest = null;
    h?.close();
    g?.close();
    if (this.transport === 'p2p_host' || this.transport === 'p2p_guest') {
      this.transport = 'none';
      this.roomCode = null;
    }
  }

  leaveRoom(): void {
    this.closedByUser = true;
    this.isAutoRejoining = false;
    this.requestEpoch++;
    this.clearConnectTimeout();
    this.clearRoomAckTimeout();
    this.stopWsPing();
    this.stopWsUpgrade();
    this.wsUpgradeAttempt = 0;
    this.stopHttpPolling();
    this.clearRelayPoseTimer();
    const h = this.offlineHost;
    const g = this.offlineGuest;
    this.offlineHost = null;
    this.offlineGuest = null;
    const prevCode = this.roomCode;
    const wasHttp = this.transport === 'http';
    const wasHost = this.transport === 'p2p_host';
    const wasGuest = this.transport === 'p2p_guest';
    const hadRelay = this.relayActive;
    const relayCode = this.relayRoomCode;
    const relayRole = this.relayRole;
    let leaveRelaySeq = this.relaySeq;
    const prevRelayUnsub = this.relayUnsub;
    const prevSignalUnsub = this.signalUnsub;
    const prevSignalRoomCode = this.signalRoomCode;
    const prevSignalAlreadyClosed = this.signalClosed;

    this.roomCode = null;
    this.playerId = null;
    this.transport = 'none';
    this.lastHttpPose = null;
    this.pendingOnOpen = [];
    this.pendingOnFail = [];
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    // Clear relay/signal references immediately so a new room can start cleanly
    this.relayUnsub = null;
    this.relayActive = false;
    this.relayRoomCode = null;
    this.relayRole = null;
    this.relaySeq = 0;
    this.relaySeenSeq = 0;
    this.relayLastPoseAt = 0;
    this.signalUnsub = null;
    this.signalRoomCode = null;
    this.signalClosed = true;

    const finishRelayAndSignalCleanup = () => {
      if (prevRelayUnsub) {
        try {
          prevRelayUnsub();
        } catch {
          // Ignore unsubscribe error
        }
      }
      if (prevSignalUnsub) {
        try {
          prevSignalUnsub();
        } catch {
          // Ignore unsubscribe error
        }
      }
      if (prevSignalRoomCode && !prevSignalAlreadyClosed && !wasGuest) {
        void updateDoc(doc(db, 'rooms', prevSignalRoomCode), {
          status: 'closed',
          updatedAt: serverTimestamp(),
        }).catch(() => {
          // Room may already be closed by peer or offline
        });
      }
    };

    if (hadRelay && relayCode && relayRole && (wasHost || wasGuest)) {
      const sendLeavePayload = (payload: Record<string, unknown>) =>
        this.sendCloudRelay(payload, {
          allowWhenClosing: true,
          code: relayCode,
          role: relayRole,
          seq: ++leaveRelaySeq,
        });
      if (wasHost && h) {
        h.setExternalTransport(sendLeavePayload);
        h.hostLeave();
      } else if (wasGuest && g) {
        g.setExternalTransport(sendLeavePayload);
        g.send({ type: 'room:leave' });
        g.close();
      }
      // Allow Firestore write to flush before closing the room gate used by security rules
      window.setTimeout(finishRelayAndSignalCleanup, 180);
    } else {
      if (wasHost && h) {
        h.hostLeave();
      } else {
        h?.close();
      }
      if (wasGuest && g) {
        g.send({ type: 'room:leave' });
      }
      g?.close();
      finishRelayAndSignalCleanup();
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'room:leave' }));
    } else if (wasHttp && prevCode) {
      void fetch(this.apiUrl(`/api/rooms/${encodeURIComponent(prevCode)}/leave`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ sessionId: this.sessionId }),
      }).catch(() => {});
    }
    const s = this.ws;
    this.ws = null;
    s?.close();
  }

  startGame(): void {
    this.sendRaw({ type: 'room:start' });
  }

  restartGame(): void {
    this.sendRaw({ type: 'room:restart' });
  }

  swapRoles(): void {
    this.sendRaw({ type: 'room:swap_roles' });
  }

  sendPose(pose: {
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
    seq?: number;
    ts?: number;
  }): void {
    const seq = pose.seq ?? ++this.poseSeq;
    const ts = pose.ts ?? Date.now();
    this.sendRaw({ type: 'player:pose', ...pose, seq, ts });
  }

  deliverItems(items: string[]): void {
    this.sendRaw({ type: 'action:deliver', items });
  }

  submitChange(given: number): void {
    this.sendRaw({ type: 'action:submit_change', given });
  }

  toggleShutter(): void {
    this.sendRaw({ type: 'action:toggle_shutter' });
  }

  goToSleep(): void {
    this.sendRaw({ type: 'action:sleep' });
  }

  stopAlarm(): void {
    this.sendRaw({ type: 'action:stop_alarm' });
  }

  startNextDay(): void {
    this.sendRaw({ type: 'action:next_day' });
  }

  pickStock(productId: string): void {
    this.sendRaw({ type: 'action:pick_stock', productId });
  }

  returnStock(productId: string): void {
    this.sendRaw({ type: 'action:return_stock', productId });
  }

  weighStock(productId: string, extraKg: number): void {
    this.sendRaw({ type: 'action:weigh_stock', productId, extraKg });
  }

  orderStock(items: Record<string, number>): void {
    this.sendRaw({ type: 'action:order_stock', items });
  }

  deliveryArrived(): void {
    this.sendRaw({ type: 'action:delivery_arrived' });
  }

  unloadDelivery(): void {
    this.sendRaw({ type: 'action:unload_delivery' });
  }

  deliveryLeft(): void {
    this.sendRaw({ type: 'action:delivery_left' });
  }

  sendVoiceState(muted: boolean, speaking: boolean): void {
    this.sendRaw({ type: 'voice:state', muted, speaking });
  }

  sendRtcSignal(signal: unknown): void {
    this.sendRaw({ type: 'rtc:signal', signal });
  }

  callInvite(): void {
    this.sendRaw({ type: 'call:invite' });
  }

  callAccept(): void {
    this.sendRaw({ type: 'call:accept' });
  }

  callDecline(): void {
    this.sendRaw({ type: 'call:decline' });
  }

  callEnd(): void {
    this.sendRaw({ type: 'call:end' });
  }

  dispose(): void {
    this.leaveRoom();
    this.cleanupNetListeners?.();
    this.cleanupNetListeners = null;
  }
}
