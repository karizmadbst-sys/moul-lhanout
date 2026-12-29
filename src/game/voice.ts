export type MicErrorCode =
  | 'permission_denied'
  | 'not_found'
  | 'busy'
  | 'insecure'
  | 'unsupported'
  | 'unknown';

export type VoiceLinkStatus = 'idle' | 'connecting' | 'connected' | 'failed';
export type MicToggleResult = 'on' | 'off' | 'error';

export interface VoiceCallbacks {
  onSignal: (signal: unknown) => void;
  onStateChange: (muted: boolean, speaking: boolean) => void;
  onError: (message: string, code: MicErrorCode) => void;
  onRemoteConnected?: (connected: boolean) => void;
  onLinkStatus?: (status: VoiceLinkStatus) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
};

function classifyMicError(err: unknown): { code: MicErrorCode; message: string } {
  const e = err as { name?: string; message?: string } | null;
  const name = String(e?.name || '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      code: 'permission_denied',
      message: 'رفض المتصفح صلاحية المايك! فعل المايك من إعدادات الموقع/الإضافة وعاد حاول.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'not_found',
      message: 'ما تلقيناش مايكروفون فهاد الجهاز.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'busy',
      message: 'المايك مشغول بتطبيق آخر. سدو وعاد جرب.',
    };
  }
  if (!window.isSecureContext) {
    return {
      code: 'insecure',
      message: 'المايك كيخدم غير فـ HTTPS.',
    };
  }
  return {
    code: 'unknown',
    message: 'ما قدرناش نفتحو المايك — تأكد من الصلاحية فالمتصفح وعاد حاول.',
  };
}

export class CoopVoiceChat {
  private cb: VoiceCallbacks;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteAudio: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelTimer: number | null = null;
  private muted = true;
  private speaking = false;
  private hasPeer = false;
  private isPolite = true;
  private makingOffer = false;
  private ignoreOffer = false;
  private isSettingRemoteAnswerPending = false;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private iceRetryCount = 0;
  private audioTransceiver: RTCRtpTransceiver | null = null;

  constructor(callbacks: VoiceCallbacks) {
    this.cb = callbacks;
    this.remoteAudio = document.createElement('audio');
    this.remoteAudio.autoplay = true;
    this.remoteAudio.setAttribute('playsinline', 'true');
    this.remoteAudio.setAttribute('webkit-playsinline', 'true');
    this.remoteAudio.muted = false;
    this.remoteAudio.volume = 1;
    this.remoteAudio.style.display = 'none';
    // Attach to DOM so mobile Safari/Chrome allow WebRTC audio playback
    if (document.body) {
      document.body.appendChild(this.remoteAudio);
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get hasPermission(): boolean {
    return this.localStream !== null;
  }

  /** Call inside any user gesture so mobile browsers unlock AudioContext + remote audio playback. */
  unlockAudio(): void {
    try {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      if (this.remoteAudio.srcObject && this.remoteAudio.paused) {
        void this.remoteAudio.play().catch(() => {});
      }
    } catch {
      // Ignore autoplay errors until next user gesture
    }
  }

  private ensurePeer(): RTCPeerConnection {
    if (this.pc) return this.pc;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    this.iceRetryCount = 0;

    // Ensure an audio transceiver exists so even muted players can hear their teammate immediately
    try {
      const localTrack = this.localStream?.getAudioTracks()[0] || null;
      this.audioTransceiver = pc.addTransceiver(localTrack ?? 'audio', {
        direction: 'sendrecv',
      });
      if (localTrack && this.localStream) {
        void this.audioTransceiver.sender.setStreams(this.localStream);
      }
    } catch {
      // Fallback for older WebKit builds
      this.audioTransceiver = null;
      if (this.localStream) {
        for (const track of this.localStream.getTracks()) {
          pc.addTrack(track, this.localStream);
        }
      }
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.cb.onSignal({ kind: 'ice', candidate: e.candidate.toJSON() });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams && e.streams[0] ? e.streams[0] : new MediaStream([e.track]);
      if (this.remoteAudio.srcObject !== stream) {
        this.remoteAudio.srcObject = stream;
      }
      this.remoteAudio.play().catch(() => {
        // Mobile Safari may wait for the next tap; unlockAudio() will resume it
      });
      this.cb.onRemoteConnected?.(true);
      this.cb.onLinkStatus?.('connected');
    };

    pc.onnegotiationneeded = async () => {
      if (!this.hasPeer || this.pc !== pc) return;
      await this.makeOffer();
    };

    pc.oniceconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const state = pc.iceConnectionState;
      if (state === 'connected' || state === 'completed') {
        this.iceRetryCount = 0;
        this.cb.onRemoteConnected?.(true);
        this.cb.onLinkStatus?.('connected');
      } else if (state === 'checking' || state === 'new') {
        if (this.hasPeer) this.cb.onLinkStatus?.('connecting');
      } else if (state === 'failed') {
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.('failed');
        if (this.hasPeer && this.iceRetryCount < 2 && typeof pc.restartIce === 'function') {
          this.iceRetryCount++;
          try {
            pc.restartIce();
            void this.makeOffer({ iceRestart: true });
          } catch {
            // Keep failed status visible
          }
        }
      } else if (state === 'disconnected' || state === 'closed') {
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.(state === 'closed' ? 'idle' : 'connecting');
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.cb.onRemoteConnected?.(true);
        this.cb.onLinkStatus?.('connected');
      } else if (pc.connectionState === 'connecting') {
        this.cb.onLinkStatus?.('connecting');
      } else if (pc.connectionState === 'failed') {
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.('failed');
      } else if (pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.cb.onRemoteConnected?.(false);
      }
    };

    return pc;
  }

  /** Called whenever a second player is present/connected in the room. */
  async onPeerJoined(isPolite: boolean): Promise<void> {
    this.isPolite = isPolite;
    this.hasPeer = true;
    this.resetPeer(true);
    this.cb.onLinkStatus?.('connecting');
    this.ensurePeer();
    // Deterministic initiator (impolite side) kicks off the initial SDP offer so both sides connect immediately
    if (!this.isPolite) {
      await this.makeOffer();
    }
  }

  /** Request microphone permission and attach audio track to the peer connection. */
  async requestMicStream(): Promise<{ ok: true } | { ok: false; code: MicErrorCode; message: string }> {
    if (this.localStream) {
      const liveTrack = this.localStream.getAudioTracks().find((t) => t.readyState === 'live');
      if (liveTrack) return { ok: true };
      this.stopLocalStream();
    }

    if (!window.isSecureContext) {
      return {
        ok: false,
        code: 'insecure',
        message: 'المايك كيخدم غير فـ HTTPS (ماشي HTTP).',
      };
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        code: 'unsupported',
        message: 'المتصفح ما كيدعمش المايكروفون.',
      };
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (firstErr) {
      const errName = String((firstErr as { name?: string } | null)?.name || '');
      if (errName === 'OverconstrainedError' || errName === 'TypeError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch (secondErr) {
          const info = classifyMicError(secondErr);
          return { ok: false, code: info.code, message: info.message };
        }
      } else {
        const info = classifyMicError(firstErr);
        return { ok: false, code: info.code, message: info.message };
      }
    }

    this.localStream = stream;
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.onended = () => {
        this.muted = true;
        this.speaking = false;
        this.localStream = null;
        this.cb.onStateChange(true, false);
        this.cb.onError('تقطع المايكروفون فجأة. عاود شعلو.', 'busy');
      };
    }

    this.startSpeakingMonitor(stream);
    await this.attachLocalTrackToPeer();
    return { ok: true };
  }

  private async attachLocalTrackToPeer(): Promise<void> {
    if (!this.pc || !this.localStream) return;
    const track = this.localStream.getAudioTracks()[0];
    if (!track) return;

    try {
      if (this.audioTransceiver) {
        await this.audioTransceiver.sender.replaceTrack(track);
        void this.audioTransceiver.sender.setStreams(this.localStream);
      } else {
        const sender = this.pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
        if (sender) {
          await sender.replaceTrack(track);
        } else {
          this.pc.addTrack(track, this.localStream);
        }
      }
      if (this.hasPeer) {
        await this.makeOffer();
      }
    } catch {
      // Negotiation will recover on next signal
    }
  }

  async toggleMic(isPolite: boolean): Promise<MicToggleResult> {
    this.isPolite = isPolite;
    this.unlockAudio();

    if (!this.localStream) {
      const res = await this.requestMicStream();
      if (!res.ok) {
        this.cb.onError(res.message, res.code);
        return 'error';
      }
      this.muted = false;
      for (const track of this.localStream!.getAudioTracks()) {
        track.enabled = true;
      }
      this.cb.onStateChange(false, this.speaking);
      return 'on';
    }

    this.muted = !this.muted;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !this.muted;
    }
    if (this.muted) {
      this.speaking = false;
    } else if (this.hasPeer) {
      // Ensure track is attached if peer was created before unmuting
      await this.attachLocalTrackToPeer();
    }
    this.cb.onStateChange(this.muted, this.speaking);
    return this.muted ? 'off' : 'on';
  }

  /** Explicitly mute or unmute microphone (used when answering/hanging up friend calls). */
  async setMuted(nextMuted: boolean, isPolite: boolean): Promise<MicToggleResult> {
    this.isPolite = isPolite;
    this.unlockAudio();
    if (!nextMuted) {
      if (!this.localStream) {
        const res = await this.requestMicStream();
        if (!res.ok) {
          this.cb.onError(res.message, res.code);
          return 'error';
        }
      }
      this.muted = false;
      for (const track of this.localStream!.getAudioTracks()) {
        track.enabled = true;
      }
      if (this.hasPeer) {
        await this.attachLocalTrackToPeer();
      }
      this.unlockAudio();
      this.cb.onStateChange(false, this.speaking);
      return 'on';
    }
    this.muted = true;
    this.speaking = false;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = false;
      }
    }
    this.cb.onStateChange(true, false);
    return 'off';
  }

  async makeOffer(options?: RTCOfferOptions): Promise<void> {
    const pc = this.ensurePeer();
    if (!this.hasPeer || this.makingOffer) return;
    try {
      this.makingOffer = true;
      await pc.setLocalDescription(await pc.createOffer(options));
      this.cb.onSignal({ kind: 'sdp', sdp: pc.localDescription });
    } catch {
      // Ignore transient signaling race; Perfect Negotiation recovers
    } finally {
      this.makingOffer = false;
    }
  }

  async handleSignal(rawSignal: unknown): Promise<void> {
    const signal = rawSignal as {
      kind?: string;
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    };
    if (!signal || !signal.kind) return;

    this.hasPeer = true;
    const pc = this.ensurePeer();

    try {
      if (signal.kind === 'sdp' && signal.sdp) {
        const desc = new RTCSessionDescription(signal.sdp);
        const readyForOffer =
          !this.makingOffer &&
          (pc.signalingState === 'stable' || this.isSettingRemoteAnswerPending);
        const offerCollision = desc.type === 'offer' && !readyForOffer;

        this.ignoreOffer = !this.isPolite && offerCollision;
        if (this.ignoreOffer) {
          return;
        }

        this.isSettingRemoteAnswerPending = desc.type === 'answer';
        await pc.setRemoteDescription(desc);
        this.isSettingRemoteAnswerPending = false;

        // Flush queued ICE candidates now that remote description is applied
        const queued = this.pendingCandidates;
        this.pendingCandidates = [];
        for (const c of queued) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }

        if (desc.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          this.cb.onSignal({ kind: 'sdp', sdp: pc.localDescription });
        }
      } else if (signal.kind === 'ice' && signal.candidate) {
        try {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } else {
            this.pendingCandidates.push(signal.candidate);
          }
        } catch (err) {
          if (!this.ignoreOffer) {
            throw err;
          }
        }
      }
    } catch {
      this.isSettingRemoteAnswerPending = false;
    }
  }

  private startSpeakingMonitor(stream: MediaStream): void {
    try {
      if (this.levelTimer !== null) {
        window.clearInterval(this.levelTimer);
        this.levelTimer = null;
      }
      if (this.audioCtx) {
        this.audioCtx.close().catch(() => {});
        this.audioCtx = null;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      const source = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);

      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.levelTimer = window.setInterval(() => {
        if (!this.analyser || this.muted) {
          if (this.speaking) {
            this.speaking = false;
            this.cb.onStateChange(this.muted, false);
          }
          return;
        }
        this.analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const nowSpeaking = avg > 18;
        if (nowSpeaking !== this.speaking) {
          this.speaking = nowSpeaking;
          this.cb.onStateChange(this.muted, nowSpeaking);
        }
      }, 140);
    } catch {
      // Speaking indicator optional if AudioContext is restricted
    }
  }

  private stopLocalStream(): void {
    if (this.levelTimer !== null) {
      window.clearInterval(this.levelTimer);
      this.levelTimer = null;
    }
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
  }

  resetPeer(keepHasPeer = false): void {
    this.pendingCandidates = [];
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.isSettingRemoteAnswerPending = false;
    this.audioTransceiver = null;
    if (!keepHasPeer) {
      this.hasPeer = false;
    }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onnegotiationneeded = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.remoteAudio.srcObject = null;
    this.cb.onRemoteConnected?.(false);
    if (!keepHasPeer) {
      this.cb.onLinkStatus?.('idle');
    }
  }

  dispose(): void {
    this.resetPeer(false);
    this.stopLocalStream();
    if (this.remoteAudio.parentNode) {
      this.remoteAudio.parentNode.removeChild(this.remoteAudio);
    }
  }
}
