import {
  CUSTOMER_ARCHETYPES,
  PRODUCTS_BY_ID,
  createFullStock,
  decodeCarriedKey,
  type CoopRoomState,
  type DeliveryOrderState,
  type PlayerLocation,
  type PlayerPosePayload,
  type PlayerRole,
  type SyncCustomerSnapshot,
  type SyncGameState,
} from './data';

type MsgListener = (msg: Record<string, unknown>) => void;

interface HostPlayer {
  id: string;
  sessionId?: string;
  name: string;
  role: PlayerRole;
  isHost: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
  location: PlayerLocation;
  color: string;
  phoneNumber: string;
  lastPose: PlayerPosePayload | null;
  lastPoseSeq: number;
  lastPoseTs: number;
}

const OFFLINE_RECONNECT_GRACE_MS = 45_000;

interface HostCustomer extends SyncCustomerSnapshot {
  enterTimer: number;
  leaveTimer: number;
}

interface HostDelivery extends DeliveryOrderState {
  leaveTimer?: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function decompressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('المتصفح ما كيدعمش فك ضغط الكود أوفلاين.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  await writer.write(new Uint8Array(bytes));
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

interface ParsedCandidate {
  type: 0 | 1 | 2; // 0 = IPv4, 1 = IPv6, 2 = hostname/mDNS
  addr: string;
  port: number;
}

const SETUP_VALUES = ['actpass', 'active', 'passive'] as const;

function parseIPv4(ip: string): Uint8Array | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const n = Number(parts[i]);
    if (n < 0 || n > 255) return null;
    out[i] = n;
  }
  return out;
}

function formatIPv4(bytes: Uint8Array, offset: number): string {
  return `${bytes[offset]}.${bytes[offset + 1]}.${bytes[offset + 2]}.${bytes[offset + 3]}`;
}

function parseIPv6(ip: string): Uint8Array | null {
  const clean = ip.toLowerCase().split('%')[0];
  if (!clean.includes(':')) return null;
  const sides = clean.split('::');
  if (sides.length > 2) return null;
  const left = sides[0] ? sides[0].split(':') : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':') : [];
  if (sides.length === 1 && left.length !== 8) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const out = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    const v = parseInt(groups[i], 16);
    out[i * 2] = (v >> 8) & 0xff;
    out[i * 2 + 1] = v & 0xff;
  }
  return out;
}

function formatIPv6(bytes: Uint8Array, offset: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 8; i++) {
    const v = (bytes[offset + i * 2] << 8) | bytes[offset + i * 2 + 1];
    parts.push(v.toString(16));
  }
  return parts.join(':');
}

function candidateRank(c: ParsedCandidate): number {
  if (c.type === 0) {
    if (c.addr === '127.0.0.1' || c.addr === '0.0.0.0') return 90;
    if (c.addr.startsWith('192.168.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(c.addr)) return 2;
    if (c.addr.startsWith('10.')) return 3;
    return 4;
  }
  if (c.type === 1) {
    if (c.addr === '0:0:0:0:0:0:0:1' || c.addr === '0:0:0:0:0:0:0:0') return 95;
    if (c.addr.startsWith('fe80:')) return 30;
    return 15;
  }
  return 20;
}

function encodeCompactSdp(kind: 'offer' | 'answer', sdp: string): string | null {
  const lines = sdp.split(/\r?\n/);
  let ufrag = '';
  let pwd = '';
  let fpHex = '';
  let setupIdx = kind === 'offer' ? 0 : 1;
  let mid = '0';
  let sctpPort = 5000;
  const rawCands: ParsedCandidate[] = [];
  const seen = new Set<string>();

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('a=ice-ufrag:')) {
      ufrag = line.slice(12).trim();
    } else if (line.startsWith('a=ice-pwd:')) {
      pwd = line.slice(10).trim();
    } else if (line.toLowerCase().startsWith('a=fingerprint:sha-256 ')) {
      fpHex = line.slice(22).trim();
    } else if (line.startsWith('a=setup:')) {
      const s = line.slice(8).trim();
      const idx = SETUP_VALUES.indexOf(s as (typeof SETUP_VALUES)[number]);
      if (idx >= 0) setupIdx = idx;
    } else if (line.startsWith('a=mid:')) {
      mid = line.slice(6).trim() || '0';
    } else if (line.startsWith('a=sctp-port:')) {
      const p = Number(line.slice(12).trim());
      if (Number.isInteger(p) && p > 0 && p <= 65535) sctpPort = p;
    } else if (line.startsWith('a=candidate:')) {
      const parts = line.slice(12).trim().split(/\s+/);
      // foundation component protocol priority ip port typ type ...
      if (parts.length < 8) continue;
      if (parts[2].toLowerCase() !== 'udp') continue;
      if (parts[6].toLowerCase() !== 'typ' || parts[7].toLowerCase() !== 'host') continue;
      const addr = parts[4];
      const port = Number(parts[5]);
      if (!addr || !Number.isInteger(port) || port <= 0 || port > 65535) continue;
      const key = `${addr.toLowerCase()}:${port}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (parseIPv4(addr)) {
        rawCands.push({ type: 0, addr, port });
      } else if (parseIPv6(addr)) {
        rawCands.push({ type: 1, addr, port });
      } else if (addr.length <= 255) {
        rawCands.push({ type: 2, addr, port });
      }
    }
  }

  if (!ufrag || !pwd || !fpHex) return null;
  const fpParts = fpHex.split(':');
  if (fpParts.length !== 32) return null;
  const fpBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    if (!/^[0-9a-fA-F]{2}$/.test(fpParts[i])) return null;
    fpBytes[i] = parseInt(fpParts[i], 16);
  }

  const encoder = new TextEncoder();
  const ufragBytes = encoder.encode(ufrag);
  const pwdBytes = encoder.encode(pwd);
  const midBytes = encoder.encode(mid);
  if (ufragBytes.length > 255 || pwdBytes.length > 255 || midBytes.length > 255) return null;

  rawCands.sort((a, b) => candidateRank(a) - candidateRank(b));
  const hasRealIPv4 = rawCands.some((c) => c.type === 0 && candidateRank(c) < 90);
  const selected = (
    hasRealIPv4
      ? rawCands.filter((c) => c.type === 0 && candidateRank(c) < 90)
      : rawCands.filter((c) => candidateRank(c) < 90)
  ).slice(0, 2);
  const candidates = selected.length > 0 ? selected : rawCands.slice(0, 2);

  const hasCustomPort = sctpPort !== 5000;
  const hasCustomMid = mid !== '0';
  const flags =
    (setupIdx & 0x03) |
    (hasCustomPort ? 0x04 : 0) |
    (hasCustomMid ? 0x08 : 0) |
    ((candidates.length & 0x0f) << 4);

  const chunks: Uint8Array[] = [
    new Uint8Array([flags]),
    new Uint8Array([ufragBytes.length]),
    ufragBytes,
    new Uint8Array([pwdBytes.length]),
    pwdBytes,
    fpBytes,
  ];
  if (hasCustomPort) {
    chunks.push(new Uint8Array([(sctpPort >> 8) & 0xff, sctpPort & 0xff]));
  }
  if (hasCustomMid) {
    chunks.push(new Uint8Array([midBytes.length]), midBytes);
  }
  for (const c of candidates) {
    if (c.type === 0) {
      const ip = parseIPv4(c.addr)!;
      chunks.push(new Uint8Array([0, ip[0], ip[1], ip[2], ip[3], (c.port >> 8) & 0xff, c.port & 0xff]));
    } else if (c.type === 1) {
      const ip = parseIPv6(c.addr)!;
      const b = new Uint8Array(19);
      b[0] = 1;
      b.set(ip, 1);
      b[17] = (c.port >> 8) & 0xff;
      b[18] = c.port & 0xff;
      chunks.push(b);
    } else {
      const host = encoder.encode(c.addr);
      if (host.length > 255) return null;
      const b = new Uint8Array(4 + host.length);
      b[0] = 2;
      b[1] = host.length;
      b.set(host, 2);
      b[2 + host.length] = (c.port >> 8) & 0xff;
      b[3 + host.length] = c.port & 0xff;
      chunks.push(b);
    }
  }

  let total = 0;
  for (const ch of chunks) total += ch.length;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    offset += ch.length;
  }

  const prefix = kind === 'offer' ? 'O2:' : 'A2:';
  return `${prefix}${bytesToBase64Url(merged)}`;
}

function decodeCompactSdp(kind: 'offer' | 'answer', body: string): RTCSessionDescriptionInit {
  const bytes = base64UrlToBytes(body);
  const decoder = new TextDecoder();
  let pos = 0;
  const need = (n: number) => {
    if (pos + n > bytes.length) {
      throw new Error('الكود ناقص أو تالف. عاود ولّد كود جديد.');
    }
  };

  need(1);
  const flags = bytes[pos++];
  const setup = SETUP_VALUES[flags & 0x03] || (kind === 'offer' ? 'actpass' : 'active');
  const hasCustomPort = Boolean(flags & 0x04);
  const hasCustomMid = Boolean(flags & 0x08);
  const candCount = (flags >> 4) & 0x0f;

  need(1);
  const ufragLen = bytes[pos++];
  need(ufragLen);
  const ufrag = decoder.decode(bytes.subarray(pos, pos + ufragLen));
  pos += ufragLen;

  need(1);
  const pwdLen = bytes[pos++];
  need(pwdLen);
  const pwd = decoder.decode(bytes.subarray(pos, pos + pwdLen));
  pos += pwdLen;

  need(32);
  const fpParts: string[] = [];
  for (let i = 0; i < 32; i++) {
    fpParts.push(bytes[pos++].toString(16).toUpperCase().padStart(2, '0'));
  }
  const fingerprint = fpParts.join(':');

  let sctpPort = 5000;
  if (hasCustomPort) {
    need(2);
    sctpPort = (bytes[pos] << 8) | bytes[pos + 1];
    pos += 2;
  }

  let mid = '0';
  if (hasCustomMid) {
    need(1);
    const midLen = bytes[pos++];
    need(midLen);
    mid = decoder.decode(bytes.subarray(pos, pos + midLen)) || '0';
    pos += midLen;
  }

  const candLines: string[] = [];
  for (let i = 0; i < candCount; i++) {
    need(1);
    const cType = bytes[pos++];
    let addr = '';
    let port = 0;
    let prio = 2122260223 - i;
    if (cType === 0) {
      need(6);
      addr = formatIPv4(bytes, pos);
      pos += 4;
      port = (bytes[pos] << 8) | bytes[pos + 1];
      pos += 2;
      prio = 2122260223 - i;
    } else if (cType === 1) {
      need(18);
      addr = formatIPv6(bytes, pos);
      pos += 16;
      port = (bytes[pos] << 8) | bytes[pos + 1];
      pos += 2;
      prio = 2122262783 - i;
    } else if (cType === 2) {
      need(1);
      const hLen = bytes[pos++];
      need(hLen + 2);
      addr = decoder.decode(bytes.subarray(pos, pos + hLen));
      pos += hLen;
      port = (bytes[pos] << 8) | bytes[pos + 1];
      pos += 2;
      prio = 2113937151 - i;
    } else {
      throw new Error('الكود غير معروف أو تالف.');
    }
    candLines.push(`a=candidate:${i + 1} 1 udp ${prio} ${addr} ${port} typ host generation 0`);
  }

  const sdpLines = [
    'v=0',
    'o=- 1234567890 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    `a=group:BUNDLE ${mid}`,
    'a=extmap-allow-mixed',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${fingerprint}`,
    `a=setup:${setup}`,
    `a=mid:${mid}`,
    `a=sctp-port:${sctpPort}`,
    'a=max-message-size:262144',
    ...candLines,
  ];

  return {
    type: kind,
    sdp: `${sdpLines.join('\r\n')}\r\n`,
  };
}

export async function encodeP2PSignal(
  kind: 'offer' | 'answer',
  desc: RTCSessionDescriptionInit,
): Promise<string> {
  const sdp = String(desc.sdp || '').trim();
  // Try ultra-compact binary O2:/A2: encoding first (~90-110 chars instead of ~1500 chars)
  // with zero CompressionStream dependency so all Android/iOS devices stay 100% compatible.
  const compact = encodeCompactSdp(kind, sdp);
  if (compact) return compact;

  // Fallback to universal uncompressed OFF0:/ANS0: JSON if SDP has unusual fields.
  const payload = JSON.stringify({
    t: desc.type || kind,
    s: sdp,
  });
  const raw = new TextEncoder().encode(payload);
  const prefix = kind === 'offer' ? 'OFF0:' : 'ANS0:';
  return `${prefix}${bytesToBase64Url(raw)}`;
}

export async function decodeP2PSignal(
  input: string,
): Promise<{ kind: 'offer' | 'answer'; desc: RTCSessionDescriptionInit }> {
  // Extract code even if pasted inside a WhatsApp/SMS message with extra text or line wraps
  const compact = input.replace(/[\s\u200B-\u200D\uFEFF]+/g, '');
  const match = compact.match(/(O2|A2|OFF[01]|ANS[01]):([A-Za-z0-9_-]+)/);
  if (!match) {
    throw new Error('الكود غير صحيح! تأكد أنك نسختي كود الأوفلاين كامل.');
  }
  const tag = match[1];
  const body = match[2];

  if (tag === 'O2' || tag === 'A2') {
    const kind: 'offer' | 'answer' = tag === 'O2' ? 'offer' : 'answer';
    return { kind, desc: decodeCompactSdp(kind, body) };
  }

  const kind: 'offer' | 'answer' = tag.startsWith('OFF') ? 'offer' : 'answer';
  const compressed = tag.endsWith('1');

  const bytes = base64UrlToBytes(body);
  const decoded = compressed ? await decompressDeflateRaw(bytes) : bytes;
  const parsed = JSON.parse(new TextDecoder().decode(decoded)) as {
    t?: RTCSdpType;
    s?: string;
  };
  if (!parsed || typeof parsed.s !== 'string' || !parsed.s.includes('v=0')) {
    throw new Error('الكود تالف أو ناقص. عاود ولّد كود جديد.');
  }
  return {
    kind,
    desc: {
      type: parsed.t || kind,
      sdp: parsed.s,
    },
  };
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      pc.removeEventListener('icecandidate', onCandidate);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (ev: RTCPeerConnectionIceEvent) => {
      if (!ev.candidate) finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onChange);
    pc.addEventListener('icecandidate', onCandidate);
  });
}

function genId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function genMoroccanPhone(existing: string[]): string {
  for (let i = 0; i < 16; i++) {
    const prefix = Math.random() < 0.5 ? '06' : '07';
    const d = () => Math.floor(Math.random() * 10);
    const num = `${prefix}${d()}${d()}-${d()}${d()}${d()}-${d()}${d()}${d()}`;
    if (!existing.includes(num)) return num;
  }
  return `06${Math.floor(10 + Math.random() * 89)}-${Math.floor(100 + Math.random() * 899)}-${Math.floor(100 + Math.random() * 899)}`;
}

function sanitizeName(raw: unknown, fallback: string): string {
  const s = String(raw || '').trim().slice(0, 20);
  return s || fallback;
}

function safeNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export class OfflineP2PHost {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private onLocal: MsgListener;
  private onReady: () => void;
  private onDisconnect: () => void;
  private tickTimer: number | null = null;
  private closed = false;
  private joinedEmitted = false;
  private lastTick = Date.now();
  private lastStateBroadcast = 0;

  private hostPlayer: HostPlayer;
  private guestPlayer: HostPlayer | null = null;

  private started = false;
  private cashEarned = 0;
  private servedCount = 0;
  private missedCount = 0;
  private streak = 0;
  private dayCount = 1;
  private dayProgress = 0.1;
  private dayStartCash = 0;
  private dayServed = 0;
  private dayMissed = 0;
  private bestStreak = 0;
  private shopClosed = false;
  private sleepOpen = false;
  private sleepWakeAt: number | null = null;
  private alarmTriggered = false;
  private nightNotified = false;
  private customers: HostCustomer[] = [];
  private deliveredOrder: string[] = [];
  private stock: Record<string, number> = createFullStock();
  private wholesaleSpent = 0;
  private delivery: HostDelivery | null = null;
  private nextSpawnTimer = 0.7;
  private customerIdSeq = 1;
  private lastArchId = '';
  private onFailed?: (message: string) => void;
  private onNeedRelay?: () => void;
  private onChannelOpen?: () => void;
  private externalSend: ((payload: Record<string, unknown>) => void) | null = null;
  private handshakeTimer: number | null = null;
  private disconnectGraceTimer: number | null = null;
  private displayCode = 'LOCAL';

  constructor(
    hostName: string,
    opts: {
      onLocal: MsgListener;
      onReady: () => void;
      onDisconnect: () => void;
      onFailed?: (message: string) => void;
      onNeedRelay?: () => void;
      onChannelOpen?: () => void;
      displayCode?: string;
    },
  ) {
    this.onLocal = opts.onLocal;
    this.onReady = opts.onReady;
    this.onDisconnect = opts.onDisconnect;
    this.onFailed = opts.onFailed;
    this.onNeedRelay = opts.onNeedRelay;
    this.onChannelOpen = opts.onChannelOpen;
    if (opts.displayCode) {
      this.displayCode = opts.displayCode;
    }
    this.hostPlayer = {
      id: genId(),
      name: sanitizeName(hostName, 'مول الحانوت'),
      role: 'cashier',
      isHost: true,
      connected: true,
      disconnectedAt: null,
      voiceMuted: true,
      voiceSpeaking: false,
      location: 'shop',
      color: '#1b6548',
      phoneNumber: genMoroccanPhone([]),
      lastPose: null,
      lastPoseSeq: 0,
      lastPoseTs: 0,
    };
  }

  setRoomCode(code: string): void {
    this.displayCode = code || 'LOCAL';
  }

  emitHostLobby(): void {
    if (this.closed || this.joinedEmitted) return;
    this.joinedEmitted = true;
    this.onReady();
    this.startTickLoop();
    this.sendTo(this.hostPlayer, {
      type: 'room:joined',
      playerId: this.hostPlayer.id,
      room: this.serializeRoom(),
      state: this.serializeGame(),
    });
  }

  get myId(): string {
    return this.hostPlayer.id;
  }

  async createOfferCode(): Promise<string> {
    const desc = await this.createOfferDesc(false);
    return encodeP2PSignal('offer', desc);
  }

  async createRawOffer(useStun = true): Promise<string> {
    const desc = await this.createOfferDesc(useStun);
    return JSON.stringify({ type: desc.type || 'offer', sdp: desc.sdp || '' });
  }

  private async createOfferDesc(useStun: boolean): Promise<RTCSessionDescriptionInit> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('هاد الجهاز ما كيدعمش الاتصال المباشر (WebRTC).');
    }
    this.close();
    this.closed = false;

    const iceServers: RTCIceServer[] = useStun
      ? [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun3.l.google.com:19302' },
        ]
      : [];
    if (useStun) {
      const turnUrl = String(import.meta.env.VITE_TURN_URL || '').trim();
      if (turnUrl) {
        const entry: RTCIceServer = { urls: turnUrl };
        const user = String(import.meta.env.VITE_TURN_USERNAME || '').trim();
        const cred = String(import.meta.env.VITE_TURN_CREDENTIAL || '').trim();
        if (user) entry.username = user;
        if (cred) entry.credential = cred;
        iceServers.push(entry);
      }
    }
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;
    const dc = pc.createDataChannel('moul-lhanout', { ordered: true });
    this.bindChannel(dc);

    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (this.onNeedRelay) {
          this.clearHandshakeTimer();
          this.onNeedRelay();
          return;
        }
        if (pc.connectionState === 'failed') {
          if (!this.guestPlayer) {
            this.clearHandshakeTimer();
            this.onFailed?.('تعذر ربط الجهازين — تأكد من الإنترنت أو عاود جرب بكود جديد.');
          } else {
            this.handlePeerLost();
          }
        }
      } else if (pc.connectionState === 'closed' && this.guestPlayer && !this.externalSend) {
        this.handlePeerLost();
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, useStun ? 5000 : 2500);

    if (!pc.localDescription) {
      throw new Error('ما قدرناش نصاوبو البيت. تأكد من الاتصال وعاود جرب.');
    }
    return pc.localDescription;
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer !== null) {
      window.clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
  }

  async acceptRawAnswer(rawAnswer: string): Promise<void> {
    if (!this.pc) {
      throw new Error('البيت ما بقاش مفتوح.');
    }
    const parsed = JSON.parse(rawAnswer) as RTCSessionDescriptionInit;
    if (!parsed || typeof parsed.sdp !== 'string' || !parsed.sdp.includes('v=0')) {
      throw new Error('بيانات الاتصال غير صالحة.');
    }
    await this.pc.setRemoteDescription({ type: 'answer', sdp: parsed.sdp });
    this.clearHandshakeTimer();
    this.handshakeTimer = window.setTimeout(() => {
      if (this.closed || this.hasOpenDataChannel) return;
      this.handshakeTimer = null;
      if (this.onNeedRelay) {
        this.onNeedRelay();
      } else if (!this.guestPlayer) {
        this.onFailed?.('تعطل ربط صاحبك — تأكد من الإنترنت وعاود جرب.');
      }
    }, 6000);
  }

  async acceptAnswerCode(answerCode: string): Promise<void> {
    if (!this.pc) {
      throw new Error('صاوب كود العرض (Host) بعدا!');
    }
    const { kind, desc } = await decodeP2PSignal(answerCode);
    if (kind !== 'answer') {
      throw new Error('هادا ماشي كود الرد! خاصك تحط كود صاحبك (A2:...).');
    }
    await this.pc.setRemoteDescription(desc);
    this.clearHandshakeTimer();
    this.handshakeTimer = window.setTimeout(() => {
      if (this.closed || this.guestPlayer) return;
      this.handshakeTimer = null;
      this.onFailed?.(
        'تعطل الربط بين الجهازين! تأكد أنكم بجوج فنفس الويفي أو نقطة الاتصال (Hotspot) وعاود جرب.',
      );
    }, 12_000);
  }

  private bindChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => {
      if (this.closed) return;
      this.clearHandshakeTimer();
      this.onChannelOpen?.();
      this.onReady();
      this.startTickLoop();
    };
    dc.onmessage = (ev) => {
      if (this.closed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.receiveExternalMessage(msg);
    };
    dc.onclose = () => {
      if (this.closed) return;
      if (this.externalSend) return;
      if (this.onNeedRelay) {
        this.onNeedRelay();
        return;
      }
      this.handlePeerLost();
    };
    dc.onerror = () => {
      // onclose or connectionState fires cleanly if channel drops
    };
  }

  get hasOpenDataChannel(): boolean {
    return Boolean(this.dc && this.dc.readyState === 'open');
  }

  setExternalTransport(fn: ((payload: Record<string, unknown>) => void) | null): void {
    this.externalSend = fn;
    if (fn) {
      this.startTickLoop();
    }
  }

  receiveExternalMessage(msg: Record<string, unknown>): void {
    if (this.closed) return;
    if (msg.type === 'room:join') {
      this.registerGuest(msg.name, msg.sessionId);
      return;
    }
    if (this.guestPlayer) {
      this.handleMessage(this.guestPlayer, msg);
    }
  }

  private clearDisconnectGraceTimer(): void {
    if (this.disconnectGraceTimer !== null) {
      window.clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
  }

  private handlePeerLost(): void {
    const guest = this.guestPlayer;
    if (guest && guest.connected) {
      guest.connected = false;
      guest.disconnectedAt = Date.now();
      guest.voiceSpeaking = false;
      this.emitToast(`تقطع الاتصال مع ${guest.name}.`, 'warn');
      this.emitRoomState();
      this.clearDisconnectGraceTimer();
      const targetId = guest.id;
      this.disconnectGraceTimer = window.setTimeout(() => {
        this.disconnectGraceTimer = null;
        if (
          this.closed ||
          !this.guestPlayer ||
          this.guestPlayer.id !== targetId ||
          this.guestPlayer.connected
        ) {
          return;
        }
        this.removeGuest('timeout');
      }, OFFLINE_RECONNECT_GRACE_MS);
    }
    this.onDisconnect();
  }

  private removeGuest(reason: 'left' | 'timeout'): void {
    const guest = this.guestPlayer;
    if (!guest) return;
    this.clearDisconnectGraceTimer();
    this.guestPlayer = null;
    guest.connected = false;
    guest.disconnectedAt = null;
    guest.voiceSpeaking = false;
    guest.lastPose = null;
    guest.lastPoseSeq = 0;
    guest.lastPoseTs = 0;
    this.hostPlayer.isHost = true;
    this.hostPlayer.role = 'cashier';
    this.sendTo(this.hostPlayer, { type: 'call:ended', byName: guest.name });
    this.broadcast({
      type: 'player:removed',
      playerId: guest.id,
      name: guest.name,
      reason,
    });
    this.emitRoomState();
    this.emitToast(
      reason === 'timeout'
        ? `⏱️ ${guest.name} ما رجعش وتفصل من البيت.`
        : `👋 ${guest.name} خرج من البيت.`,
      'warn',
    );
  }

  hostLeave(): void {
    if (this.closed) return;
    if (this.guestPlayer) {
      this.sendTo(this.guestPlayer, {
        type: 'player:removed',
        playerId: this.hostPlayer.id,
        name: this.hostPlayer.name,
        reason: 'left',
      });
      this.sendTo(this.guestPlayer, {
        type: 'room:leave',
        playerId: this.hostPlayer.id,
        name: this.hostPlayer.name,
      });
    }
    this.close();
  }

  private players(): HostPlayer[] {
    return this.guestPlayer ? [this.hostPlayer, this.guestPlayer] : [this.hostPlayer];
  }

  private registerGuest(name: unknown, rawSessionId?: unknown): void {
    const cleanName = sanitizeName(name, 'صاحبي');
    const sessionId = rawSessionId ? String(rawSessionId).slice(0, 64) : undefined;

    if (this.guestPlayer) {
      const sameSession = Boolean(
        sessionId && this.guestPlayer.sessionId && this.guestPlayer.sessionId === sessionId,
      );
      const sameDisconnectedName =
        !this.guestPlayer.connected && this.guestPlayer.name === cleanName;
      if (sameSession || sameDisconnectedName) {
        this.clearDisconnectGraceTimer();
        this.guestPlayer.connected = true;
        this.guestPlayer.disconnectedAt = null;
        this.guestPlayer.name = cleanName;
        if (sessionId) this.guestPlayer.sessionId = sessionId;
        const room = this.serializeRoom();
        const state = this.serializeGame();
        this.sendTo(this.guestPlayer, {
          type: 'room:joined',
          playerId: this.guestPlayer.id,
          room,
          state,
        });
        this.emitRoomState();
        this.emitToast(`🔄 ${this.guestPlayer.name} رجع للبيت!`, 'good');
      }
      return;
    }

    const guest: HostPlayer = {
      id: genId(),
      sessionId,
      name: cleanName,
      role: this.hostPlayer.role === 'cashier' ? 'helper' : 'cashier',
      isHost: false,
      connected: true,
      disconnectedAt: null,
      voiceMuted: true,
      voiceSpeaking: false,
      location: 'shop',
      color: '#b84a2d',
      phoneNumber: genMoroccanPhone([this.hostPlayer.phoneNumber]),
      lastPose: null,
      lastPoseSeq: 0,
      lastPoseTs: 0,
    };
    this.guestPlayer = guest;

    const room = this.serializeRoom();
    const state = this.serializeGame();

    if (!this.joinedEmitted) {
      this.joinedEmitted = true;
      this.sendTo(this.hostPlayer, {
        type: 'room:joined',
        playerId: this.hostPlayer.id,
        room,
        state,
      });
    } else {
      this.emitRoomState();
    }

    this.sendTo(guest, {
      type: 'room:joined',
      playerId: guest.id,
      room,
      state,
    });
    this.emitRoomState();
    this.emitToast(`✅ ${guest.name} دخل معاك أوفلاين (بلا نت)!`, 'good');
  }

  handleHostMessage(msg: Record<string, unknown>): void {
    if (this.closed) return;
    this.handleMessage(this.hostPlayer, msg);
  }

  private sendTo(player: HostPlayer, payload: Record<string, unknown>): void {
    if (player.isHost) {
      this.onLocal(payload);
      return;
    }
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(payload));
        return;
      } catch {
        // Fall through to external relay if data channel broke mid-send
      }
    }
    if (this.externalSend) {
      this.externalSend(payload);
    }
  }

  private broadcast(payload: Record<string, unknown>, exceptId?: string): void {
    for (const p of this.players()) {
      if (exceptId && p.id === exceptId) continue;
      this.sendTo(p, payload);
    }
  }

  private serializeRoom(): CoopRoomState {
    return {
      code: this.displayCode,
      started: this.started,
      players: this.players().map((p) => ({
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

  private serializeGame(): SyncGameState {
    return {
      cashEarned: this.cashEarned,
      servedCount: this.servedCount,
      missedCount: this.missedCount,
      streak: this.streak,
      dayCount: this.dayCount,
      dayProgress: this.dayProgress,
      dayStartCash: this.dayStartCash,
      dayServed: this.dayServed,
      dayMissed: this.dayMissed,
      bestStreak: this.bestStreak,
      shopClosed: this.shopClosed,
      sleepOpen: this.sleepOpen,
      sleepWakeAt: this.sleepWakeAt,
      alarmRinging: this.alarmTriggered,
      deliveredOrder: [...this.deliveredOrder],
      stock: { ...this.stock },
      wholesaleSpent: this.wholesaleSpent,
      delivery: this.delivery
        ? {
            phase: this.delivery.phase,
            items: { ...this.delivery.items },
            totalCost: this.delivery.totalCost,
            etaSeconds: Math.round(this.delivery.etaSeconds * 10) / 10,
            orderedAt: this.delivery.orderedAt,
          }
        : null,
      customers: this.customers.map((c) => ({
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

  private emitRoomState(): void {
    this.broadcast({ type: 'room:update', room: this.serializeRoom() });
  }

  private emitGameState(): void {
    this.lastStateBroadcast = Date.now();
    this.broadcast({ type: 'game:state', state: this.serializeGame() });
  }

  private emitToast(message: string, toastType: 'info' | 'good' | 'warn' = 'info'): void {
    this.broadcast({ type: 'game:toast', message, toastType });
  }

  private emitSound(sound: string): void {
    this.broadcast({ type: 'game:sound', sound });
  }

  private getQueued(): HostCustomer[] {
    return this.customers
      .filter((c) => c.phase === 'entering' || c.phase === 'waiting' || c.phase === 'paying')
      .sort((a, b) => a.spotIndex - b.spotIndex);
  }

  private getActive(): HostCustomer | null {
    return (
      this.customers.find(
        (c) => c.spotIndex === 0 && (c.phase === 'waiting' || c.phase === 'paying'),
      ) || null
    );
  }

  private reassignQueue(): void {
    this.getQueued().forEach((c, idx) => {
      c.spotIndex = idx;
    });
  }

  private spawnCustomer(): void {
    const queued = this.getQueued();
    if (queued.length >= 4) return;
    const pool = CUSTOMER_ARCHETYPES.filter((a) => a.id !== this.lastArchId);
    const arch = pool[Math.floor(Math.random() * pool.length)] || CUSTOMER_ARCHETYPES[0];
    this.lastArchId = arch.id;

    const desiredCount =
      this.servedCount < 3 ? 2 : Math.random() < 0.35 ? 3 : Math.random() < 0.75 ? 2 : 1;
    const itemCount = Math.max(1, Math.min(desiredCount, arch.prefs.length));
    const items = [...arch.prefs]
      .sort(() => Math.random() - 0.5)
      .slice(0, itemCount)
      .map((productId) => {
        if (PRODUCTS_BY_ID[productId]?.isWeighted) {
          return { productId, delivered: false, weightKg: 1 + Math.floor(Math.random() * 3) };
        }
        return { productId, delivered: false };
      });

    const total = items.reduce(
      (s, it) => s + (PRODUCTS_BY_ID[it.productId]?.price || 5) * (it.weightKg ?? 1),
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

    const greeting = arch.greetings[Math.floor(Math.random() * arch.greetings.length)] || 'عطيني';
    const spotIndex = queued.length;
    const maxPatience = arch.patience + (spotIndex > 0 ? 18 : 0);

    this.customers.push({
      id: this.customerIdSeq++,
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

    this.emitSound('doorbell');
    this.emitGameState();
  }

  private resetGameData(keepCash = false): void {
    if (!keepCash) {
      this.cashEarned = 0;
      this.servedCount = 0;
      this.missedCount = 0;
      this.streak = 0;
      this.dayCount = 1;
      this.dayStartCash = 0;
    } else {
      this.dayCount++;
      this.dayStartCash = this.cashEarned;
    }
    this.dayProgress = 0.1;
    this.dayServed = 0;
    this.dayMissed = 0;
    this.bestStreak = 0;
    this.shopClosed = false;
    this.sleepOpen = false;
    this.sleepWakeAt = null;
    this.alarmTriggered = false;
    this.nightNotified = false;
    this.customers = [];
    this.deliveredOrder = [];
    if (!keepCash) {
      this.stock = createFullStock();
      this.wholesaleSpent = 0;
      this.delivery = null;
    }
    this.nextSpawnTimer = keepCash ? 2.2 : 0.7;
    if (!keepCash) {
      this.spawnCustomer();
    }
  }

  private startTickLoop(): void {
    this.stopTickLoop();
    this.lastTick = Date.now();
    this.tickTimer = window.setInterval(() => this.tick(), 200);
  }

  private stopTickLoop(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private tick(): void {
    if (this.closed || !this.started) return;
    const now = Date.now();
    const dt = Math.min(0.5, Math.max(0.05, (now - this.lastTick) / 1000));
    this.lastTick = now;

    if (this.sleepOpen) {
      if (this.sleepWakeAt !== null && now >= this.sleepWakeAt) {
        this.resetGameData(true);
        this.shopClosed = true;
        this.sleepOpen = false;
        this.sleepWakeAt = null;
        this.alarmTriggered = true;
        this.emitSound('alarm');
        this.emitToast('⏰ صباح الخير! المكانة كترن! طفيها [E] وفتح باب الدار والكاراج.', 'warn');
        this.emitGameState();
      }
      return;
    }

    let dirty = false;
    if (this.dayProgress < 0.95) {
      this.dayProgress = Math.min(0.95, this.dayProgress + dt * (0.62 / 600));
    }

    if (this.delivery) {
      if (this.delivery.phase === 'arriving') {
        this.delivery.etaSeconds = Math.max(0, this.delivery.etaSeconds - dt);
        if (this.delivery.etaSeconds <= 0) {
          this.delivery.phase = 'unloading';
          this.emitSound('van_horn');
          this.emitToast('🚚 بييب بييب! وصل مول السلعة قدام الحانوت — فرغ الصناديق [E].', 'good');
          dirty = true;
        }
      } else if (this.delivery.phase === 'leaving') {
        this.delivery.leaveTimer = Math.max(0, (this.delivery.leaveTimer ?? 4.5) - dt);
        if (this.delivery.leaveTimer <= 0) {
          this.delivery = null;
          dirty = true;
        }
      }
    }

    const canSpawn = this.dayProgress < 0.72 && !this.shopClosed;
    if (canSpawn && this.getQueued().length < 4) {
      this.nextSpawnTimer -= dt;
      if (this.nextSpawnTimer <= 0) {
        this.spawnCustomer();
        const baseDelay = Math.max(6.2, 11.2 - this.servedCount * 0.25);
        this.nextSpawnTimer = baseDelay + Math.random() * 2.5;
        dirty = true;
      }
    }

    const queued = this.getQueued();
    if (!this.nightNotified && this.dayProgress >= 0.72 && queued.length === 0) {
      this.nightNotified = true;
      this.emitToast('🌙 وصل الليل وما بقى حتى كليان! سدو الريدو وسيرو تنعسو فالدار.', 'good');
      dirty = true;
    }

    const toRemove: number[] = [];
    for (const c of this.customers) {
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
          this.missedCount++;
          this.dayMissed++;
          this.streak = 0;
          if (wasFront) this.deliveredOrder = [];
          this.emitSound('wrong');
          this.emitToast('😠 مشى الكليان مقلق!', 'warn');
          this.reassignQueue();
          dirty = true;
        }
      } else {
        c.leaveTimer -= dt;
        if (c.leaveTimer <= 0) {
          toRemove.push(c.id);
          dirty = true;
        }
      }
    }
    if (toRemove.length > 0) {
      this.customers = this.customers.filter((c) => !toRemove.includes(c.id));
    }

    if (dirty || now - this.lastStateBroadcast >= 1000) {
      this.emitGameState();
    }
  }

  private handleMessage(player: HostPlayer, msg: Record<string, unknown>): void {
    const type = String(msg.type || '');

    if (type === 'room:leave') {
      if (player.isHost) {
        this.hostLeave();
      } else {
        this.removeGuest('left');
      }
      return;
    }

    if (!this.players().some((p) => p.id === player.id)) {
      return;
    }
    if (!player.isHost && !player.connected) {
      this.clearDisconnectGraceTimer();
      player.connected = true;
      player.disconnectedAt = null;
      this.emitRoomState();
    }

    const peer = this.players().find((p) => p.id !== player.id) || null;

    if (type === 'room:swap_roles') {
      if (!this.guestPlayer) return;
      const oldHostRole = this.hostPlayer.role;
      this.hostPlayer.role = this.guestPlayer.role;
      this.guestPlayer.role = oldHostRole;
      this.emitRoomState();
      const cashier = this.players().find((p) => p.role === 'cashier');
      this.emitToast(`🔄 تبدلو الأدوار! دابا ${cashier?.name || ''} هو أمين الصندوق.`, 'good');
      return;
    }

    if (type === 'room:start') {
      if (!this.started) {
        this.started = true;
        this.resetGameData(false);
        this.emitRoomState();
        this.emitGameState();
        this.emitToast('🚀 بسم الله! بداو الخدمة أوفلاين مع بعضياتكم!', 'good');
      }
      return;
    }

    if (type === 'room:restart') {
      this.resetGameData(false);
      this.broadcast({ type: 'room:restarted' });
      this.emitGameState();
      this.emitToast('بديتو من جديد!', 'info');
      return;
    }

    if (type === 'player:pose') {
      const rawSeq = Number(msg.seq);
      const seq = Number.isSafeInteger(rawSeq) && rawSeq > 0 ? rawSeq : 0;
      const rawTs = Number(msg.ts);
      const ts = Number.isFinite(rawTs) && rawTs > 0 ? Math.trunc(rawTs) : Date.now();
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
        this.emitRoomState();
      }
      const pose: PlayerPosePayload = {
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
              .filter((raw) => Boolean(PRODUCTS_BY_ID[decodeCarriedKey(raw).productId]))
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
      this.broadcast({ type: 'peer:pose', pose }, player.id);
      return;
    }

    if (type === 'voice:state') {
      player.voiceMuted = Boolean(msg.muted);
      player.voiceSpeaking = !player.voiceMuted && Boolean(msg.speaking);
      this.emitRoomState();
      return;
    }

    if (type === 'rtc:signal' && peer) {
      this.sendTo(peer, { type: 'rtc:signal', fromId: player.id, signal: msg.signal });
      return;
    }

    if (type === 'call:invite' && peer) {
      this.sendTo(player, {
        type: 'call:ringing',
        toId: peer.id,
        toName: peer.name,
        toPhone: peer.phoneNumber,
      });
      this.sendTo(peer, {
        type: 'call:incoming',
        fromId: player.id,
        fromName: player.name,
        fromPhone: player.phoneNumber,
      });
      return;
    }

    if (type === 'call:accept' && peer) {
      const startedAt = Date.now();
      this.sendTo(player, {
        type: 'call:accepted',
        peerId: peer.id,
        peerName: peer.name,
        peerPhone: peer.phoneNumber,
        startedAt,
      });
      this.sendTo(peer, {
        type: 'call:accepted',
        peerId: player.id,
        peerName: player.name,
        peerPhone: player.phoneNumber,
        startedAt,
      });
      return;
    }

    if (type === 'call:decline' && peer) {
      this.sendTo(peer, { type: 'call:declined', reason: 'صاحبك قطع المكالمة.' });
      return;
    }

    if (type === 'call:end' && peer) {
      this.sendTo(peer, { type: 'call:ended', byName: player.name });
      return;
    }

    if (type === 'action:deliver') {
      if (this.sleepOpen) {
        this.sendTo(player, { type: 'action:deliver_ack', ok: false, accepted: [] });
        return;
      }
      const active = this.getActive();
      if (!active || active.phase !== 'waiting') {
        this.sendTo(player, { type: 'action:deliver_ack', ok: false, accepted: [] });
        return;
      }
      const incoming = Array.isArray(msg.items) ? msg.items.map(String).slice(0, 3) : [];
      const accepted: string[] = [];
      for (const rawKey of incoming) {
        const dec = decodeCarriedKey(rawKey);
        const info = PRODUCTS_BY_ID[dec.productId];
        if (!info) continue;
        if (info.isWeighted && (!dec.weightKg || dec.weightKg <= 0)) continue;
        const slot = active.items.find((it) => {
          if (it.delivered || it.productId !== dec.productId) return false;
          if (info.isWeighted) return Math.abs((dec.weightKg ?? 0) - (it.weightKg ?? 1)) < 0.01;
          return true;
        });
        if (slot) {
          slot.delivered = true;
          accepted.push(rawKey);
          this.deliveredOrder.push(rawKey);
        }
      }
      this.sendTo(player, { type: 'action:deliver_ack', ok: accepted.length > 0, accepted });

      if (accepted.length > 0) {
        active.patience = Math.min(active.maxPatience, active.patience + accepted.length * 4.5);
        this.emitSound('handover');
        if (active.items.every((it) => it.delivered)) {
          active.phase = 'paying';
          this.emitSound(active.paidAmount < 20 ? 'coin' : 'bill');
          const cashier = this.players().find((p) => p.role === 'cashier');
          const isExact = Math.abs(active.changeDue) < 0.01;
          this.emitToast(
            isExact
              ? `كملتو الطلب! عطى ${active.paidAmount} درهم بالضبط — ${cashier?.name || 'أمين الصندوق'} ياخد الفلوس [E].`
              : `كملتو الطلب! عطى ${active.paidAmount} درهم — ${cashier?.name || 'أمين الصندوق'} يرجع الصرف ف لا كيس!`,
            'good',
          );
        } else {
          this.emitToast(`✅ ${player.name} حط ${accepted.length} حاجة ف الكونتوار!`, 'good');
        }
        this.emitGameState();
      } else {
        this.sendTo(player, {
          type: 'game:toast',
          message: 'هادي ماشي داكشي لي بغا الكليان! ([Q] باش ترجعو)',
          toastType: 'warn',
        });
      }
      return;
    }

    if (type === 'action:submit_change') {
      if (player.role !== 'cashier') {
        this.sendTo(player, {
          type: 'drawer:result',
          ok: false,
          feedback: 'غير أمين الصندوق لي يقدر يرجع الصرف!',
        });
        this.emitSound('wrong');
        return;
      }
      const active = this.getActive();
      if (!active || active.phase !== 'paying') {
        this.sendTo(player, { type: 'drawer:result', ok: true, close: true });
        return;
      }
      const given = Math.round((Number(msg.given) || 0) * 100) / 100;
      const due = active.changeDue;
      if (Math.abs(given - due) < 0.01) {
        this.cashEarned = Math.round((this.cashEarned + active.total) * 100) / 100;
        this.servedCount++;
        this.dayServed++;
        this.streak++;
        if (this.streak > this.bestStreak) this.bestStreak = this.streak;
        const arch = CUSTOMER_ARCHETYPES.find((a) => a.id === active.archId);
        const happy =
          arch?.happyLines[Math.floor(Math.random() * arch.happyLines.length)] || 'شكراً!';
        active.phase = 'leaving_happy';
        active.spotIndex = 99;
        active.leaveTimer = 3.6;
        this.deliveredOrder = [];
        this.emitSound('register');
        this.emitToast(`+${active.total} درهم • ${arch?.name || ''}: "${happy}"`, 'good');
        this.reassignQueue();
        this.sendTo(player, { type: 'drawer:result', ok: true, close: true });
        this.emitGameState();
      } else {
        active.patience = Math.max(4, active.patience - 4);
        this.emitSound('wrong');
        this.sendTo(player, {
          type: 'drawer:result',
          ok: false,
          feedback: given < due ? 'ناقص الصرف أخويا! زيد شوية.' : 'زدتي بزاف! نقص شوية.',
        });
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:toggle_shutter') {
      if (this.sleepOpen) return;
      if (!this.shopClosed) {
        if (this.dayProgress < 0.72) {
          this.emitSound('wrong');
          this.sendTo(player, {
            type: 'game:toast',
            message: 'مازال النهار! تسنى حتى يوصل الليل 🌙 باش تسد الحانوت.',
            toastType: 'warn',
          });
          return;
        }
        if (this.getQueued().length > 0) {
          this.emitSound('wrong');
          this.sendTo(player, {
            type: 'game:toast',
            message: 'باقين الكليان فالصف! ساليو معاهم بعدا.',
            toastType: 'warn',
          });
          return;
        }
        this.shopClosed = true;
        this.emitSound('shutter_close');
        this.emitToast(`🔒 ${player.name} سد الريدو! سيرو لباب الدار باش تنعسو.`, 'good');
        this.emitGameState();
      } else if (!this.alarmTriggered) {
        this.shopClosed = false;
        this.nextSpawnTimer = 1.8;
        this.emitSound('shutter_open');
        this.emitToast(`🔓 ${player.name} فتح الكاراج!`, 'good');
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:stop_alarm') {
      if (this.alarmTriggered) {
        this.alarmTriggered = false;
        this.emitSound('alarm_click');
        this.emitToast(`⏰ ${player.name} طفى المكانة!`, 'good');
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:sleep') {
      if (this.sleepOpen || this.alarmTriggered || !this.shopClosed) return;
      this.sleepOpen = true;
      this.sleepWakeAt = Date.now() + 30 * 1000;
      this.alarmTriggered = false;
      this.emitSound('sleep');
      this.emitGameState();
      return;
    }

    if (type === 'action:next_day') {
      if (this.sleepOpen && this.sleepWakeAt === null) {
        this.resetGameData(true);
        this.shopClosed = true;
        this.alarmTriggered = false;
        this.emitSound('morning');
        this.emitToast(`☀️ صباح الخير! بدا نهار ${this.dayCount}`, 'good');
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:pick_stock') {
      const pid = String(msg.productId || '');
      if (!this.sleepOpen && PRODUCTS_BY_ID[pid] && (this.stock[pid] ?? 0) > 0) {
        this.stock[pid] = Math.max(0, (this.stock[pid] ?? 0) - 1);
        this.sendTo(player, { type: 'action:pick_stock_ack', ok: true, productId: pid });
        this.emitGameState();
      } else {
        this.sendTo(player, { type: 'action:pick_stock_ack', ok: false, productId: pid });
      }
      return;
    }

    if (type === 'action:return_stock') {
      const pid = String(msg.productId || '');
      const info = PRODUCTS_BY_ID[pid];
      if (!this.sleepOpen && info) {
        this.stock[pid] = Math.min(info.maxStock, (this.stock[pid] ?? 0) + 1);
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:weigh_stock') {
      const pid = String(msg.productId || '');
      const info = PRODUCTS_BY_ID[pid];
      const delta = Math.max(-4, Math.min(4, Math.trunc(Number(msg.extraKg) || 0)));
      if (!this.sleepOpen && info && info.isWeighted && delta !== 0) {
        this.stock[pid] = Math.min(info.maxStock, Math.max(0, (this.stock[pid] ?? 0) - delta));
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:order_stock') {
      if (this.sleepOpen) return;
      if (this.delivery && this.delivery.phase !== 'idle') {
        this.sendTo(player, {
          type: 'game:toast',
          message: '🚚 مول السلعة ديجا ف الطريق!',
          toastType: 'warn',
        });
        return;
      }
      const rawItems =
        msg.items && typeof msg.items === 'object' ? (msg.items as Record<string, unknown>) : {};
      const cleanItems: Record<string, number> = {};
      let totalCost = 0;
      let totalUnits = 0;
      for (const [pid, qtyRaw] of Object.entries(rawItems)) {
        const info = PRODUCTS_BY_ID[pid];
        if (!info) continue;
        const roomSpace = Math.max(0, info.maxStock - (this.stock[pid] ?? 0));
        const qty = Math.min(roomSpace, Math.max(0, Math.floor(Number(qtyRaw) || 0)));
        if (qty > 0) {
          cleanItems[pid] = qty;
          totalCost += qty * info.wholesalePrice;
          totalUnits += qty;
        }
      }
      totalCost = Math.round(totalCost * 100) / 100;
      if (totalUnits <= 0) {
        this.sendTo(player, {
          type: 'game:toast',
          message: 'الرفوف عامرين ولا ما ختاريتي والو!',
          toastType: 'warn',
        });
        return;
      }
      if (this.cashEarned + 0.001 < totalCost) {
        this.emitSound('wrong');
        this.sendTo(player, {
          type: 'game:toast',
          message: `ما عندكش الفلوس الكافية! خاصك ${totalCost} درهم.`,
          toastType: 'warn',
        });
        return;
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
      this.emitSound('phone_connect');
      this.emitToast(`📞 ${player.name} طلب ${totalUnits} سلعة (${totalCost} درهم)!`, 'good');
      this.emitGameState();
      return;
    }

    if (type === 'action:delivery_arrived') {
      if (this.delivery && this.delivery.phase === 'arriving') {
        this.delivery.phase = 'unloading';
        this.delivery.etaSeconds = 0;
        this.emitSound('van_horn');
        this.emitToast('🚚 بييب بييب! وصل مول السلعة قدام الحانوت.', 'good');
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:unload_delivery') {
      if (this.delivery && this.delivery.phase === 'unloading') {
        for (const [pid, qty] of Object.entries(this.delivery.items)) {
          const info = PRODUCTS_BY_ID[pid];
          if (!info) continue;
          this.stock[pid] = Math.min(info.maxStock, (this.stock[pid] ?? 0) + qty);
        }
        this.delivery.phase = 'leaving';
        this.delivery.leaveTimer = 4.5;
        this.emitSound('restock');
        this.emitToast(`📦 ${player.name} فرغ السلعة! الرفوف عمرات.`, 'good');
        this.emitGameState();
      }
      return;
    }

    if (type === 'action:delivery_left') {
      if (this.delivery && this.delivery.phase === 'leaving') {
        this.delivery = null;
        this.emitGameState();
      }
    }
  }

  close(): void {
    this.closed = true;
    this.clearHandshakeTimer();
    this.clearDisconnectGraceTimer();
    this.stopTickLoop();
    try {
      this.dc?.close();
    } catch {
      // Ignore
    }
    try {
      this.pc?.close();
    } catch {
      // Ignore
    }
    this.dc = null;
    this.pc = null;
  }
}

export class OfflineP2PGuest {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private onMessage: MsgListener;
  private onDisconnect: () => void;
  private onFailed?: (message: string) => void;
  private onNeedRelay?: () => void;
  private onChannelOpen?: () => void;
  private externalSend: ((payload: Record<string, unknown>) => void) | null = null;
  private handshakeTimer: number | null = null;
  private guestName: string;
  private sessionId: string;
  private closed = false;
  private connectedOnce = false;
  private joinedSent = false;

  constructor(
    guestName: string,
    opts: {
      sessionId?: string;
      onMessage: MsgListener;
      onDisconnect: () => void;
      onFailed?: (message: string) => void;
      onNeedRelay?: () => void;
      onChannelOpen?: () => void;
    },
  ) {
    this.guestName = sanitizeName(guestName, 'صاحبي');
    this.sessionId = opts.sessionId ? String(opts.sessionId).slice(0, 64) : genId();
    this.onMessage = opts.onMessage;
    this.onDisconnect = opts.onDisconnect;
    this.onFailed = opts.onFailed;
    this.onNeedRelay = opts.onNeedRelay;
    this.onChannelOpen = opts.onChannelOpen;
  }

  get hasOpenDataChannel(): boolean {
    return Boolean(this.dc && this.dc.readyState === 'open');
  }

  setExternalTransport(fn: ((payload: Record<string, unknown>) => void) | null): void {
    this.externalSend = fn;
    if (fn && !this.joinedSent) {
      this.joinedSent = true;
      this.send({ type: 'room:join', name: this.guestName, sessionId: this.sessionId });
    }
  }

  receiveExternalMessage(msg: Record<string, unknown>): void {
    if (this.closed) return;
    if (msg.type === 'room:joined') {
      this.connectedOnce = true;
      this.joinedSent = true;
    }
    this.onMessage(msg);
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer !== null) {
      window.clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
  }

  async createAnswerFromOffer(offerCode: string): Promise<string> {
    const { kind, desc } = await decodeP2PSignal(offerCode);
    if (kind !== 'offer') {
      throw new Error('هادا ماشي كود الدعوة! خاصك تحط كود صاحبك (O2:...).');
    }
    const answerDesc = await this.createAnswerDesc(desc, false);
    return encodeP2PSignal('answer', answerDesc);
  }

  async createRawAnswer(rawOffer: string, useStun = true): Promise<string> {
    const parsed = JSON.parse(rawOffer) as RTCSessionDescriptionInit;
    if (!parsed || typeof parsed.sdp !== 'string' || !parsed.sdp.includes('v=0')) {
      throw new Error('بيانات الغرفة غير صالحة.');
    }
    const answerDesc = await this.createAnswerDesc({ type: 'offer', sdp: parsed.sdp }, useStun);
    return JSON.stringify({ type: answerDesc.type || 'answer', sdp: answerDesc.sdp || '' });
  }

  private async createAnswerDesc(
    desc: RTCSessionDescriptionInit,
    useStun: boolean,
  ): Promise<RTCSessionDescriptionInit> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('هاد الجهاز ما كيدعمش الاتصال المباشر (WebRTC).');
    }
    this.close();
    this.closed = false;
    this.joinedSent = false;

    const iceServers: RTCIceServer[] = useStun
      ? [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun3.l.google.com:19302' },
        ]
      : [];
    if (useStun) {
      const turnUrl = String(import.meta.env.VITE_TURN_URL || '').trim();
      if (turnUrl) {
        const entry: RTCIceServer = { urls: turnUrl };
        const user = String(import.meta.env.VITE_TURN_USERNAME || '').trim();
        const cred = String(import.meta.env.VITE_TURN_CREDENTIAL || '').trim();
        if (user) entry.username = user;
        if (cred) entry.credential = cred;
        iceServers.push(entry);
      }
    }
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    pc.ondatachannel = (ev) => {
      if (this.closed) return;
      const dc = ev.channel;
      this.dc = dc;
      dc.onopen = () => {
        if (this.closed) return;
        this.clearHandshakeTimer();
        this.connectedOnce = true;
        this.onChannelOpen?.();
        if (!this.joinedSent) {
          this.joinedSent = true;
          this.send({ type: 'room:join', name: this.guestName, sessionId: this.sessionId });
        }
      };
      dc.onmessage = (msgEv) => {
        if (this.closed) return;
        try {
          const parsed = JSON.parse(String(msgEv.data)) as Record<string, unknown>;
          this.receiveExternalMessage(parsed);
        } catch {
          // Ignore malformed message
        }
      };
      dc.onclose = () => {
        if (this.closed) return;
        if (this.externalSend) return;
        if (this.onNeedRelay) {
          this.onNeedRelay();
          return;
        }
        this.onDisconnect();
      };
    };

    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (this.onNeedRelay) {
          this.clearHandshakeTimer();
          this.onNeedRelay();
          return;
        }
        if (pc.connectionState === 'failed') {
          if (!this.connectedOnce) {
            this.onFailed?.('تعذر الاتصال بصاحبك — تأكد من الإنترنت أو عاود جرب.');
          } else {
            this.onDisconnect();
          }
        }
      } else if (pc.connectionState === 'closed' && this.connectedOnce && !this.externalSend) {
        this.onDisconnect();
      }
    };

    await pc.setRemoteDescription(desc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, useStun ? 5000 : 2500);

    if (useStun) {
      this.clearHandshakeTimer();
      this.handshakeTimer = window.setTimeout(() => {
        if (this.closed || this.hasOpenDataChannel) return;
        this.handshakeTimer = null;
        this.onNeedRelay?.();
      }, 6000);
    }

    if (!pc.localDescription) {
      throw new Error('ما قدرناش نكملو الاتصال. عاود جرب.');
    }
    return pc.localDescription;
  }

  send(payload: Record<string, unknown>): void {
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(JSON.stringify(payload));
        return;
      } catch {
        // Fall through to external relay if data channel broke mid-send
      }
    }
    if (this.externalSend) {
      this.externalSend(payload);
    }
  }

  close(): void {
    this.closed = true;
    try {
      this.dc?.close();
    } catch {
      // Ignore
    }
    try {
      this.pc?.close();
    } catch {
      // Ignore
    }
    this.dc = null;
    this.pc = null;
  }
}
