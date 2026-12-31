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

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ];
  const turnUrl = String(import.meta.env.VITE_TURN_URL || '').trim();
  if (turnUrl) {
    const turnEntry: RTCIceServer = { urls: turnUrl };
    const username = String(import.meta.env.VITE_TURN_USERNAME || '').trim();
    const credential = String(import.meta.env.VITE_TURN_CREDENTIAL || '').trim();
    if (username) turnEntry.username = username;
    if (credential) turnEntry.credential = credential;
    servers.push(turnEntry);
  }
  return servers;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: buildIceServers(),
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

function serializeDescription(desc: RTCSessionDescription | null): RTCSessionDescriptionInit | null {
  if (!desc || !desc.type || !desc.sdp) return null;
  return { type: desc.type, sdp: desc.sdp };
}

function findAudioTransceiver(pc: RTCPeerConnection): RTCRtpTransceiver | null {
  const list = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
  return (
    list.find(
      (t) =>
        t.receiver?.track?.kind === 'audio' ||
        t.sender?.track?.kind === 'audio' ||
        (t.mid !== null && t.receiver?.track?.kind !== 'video'),
    ) ||
    list[0] ||
    null
  );
}

export class CoopVoiceChat {
  private cb: VoiceCallbacks;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteAudio: HTMLAudioElement;
  private remoteTrackId: string | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelTimer: number | null = null;
  private disconnectRestartTimer: number | null = null;
  private muted = true;
  private speaking = false;
  private hasPeer = false;
  private isPolite = true;
  private makingOffer = false;
  private ignoreOffer = false;
  private isSettingRemoteAnswerPending = false;
  private needsRenegotiation = false;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private iceRetryCount = 0;
  private signalQueue: Promise<void> = Promise.resolve();
  private micRequestPromise: Promise<{ ok: true } | { ok: false; code: MicErrorCode; message: string }> | null =
    null;

  constructor(callbacks: VoiceCallbacks) {
    this.cb = callbacks;
    this.remoteAudio = document.createElement('audio');
    this.remoteAudio.autoplay = true;
    this.remoteAudio.setAttribute('playsinline', 'true');
    this.remoteAudio.setAttribute('webkit-playsinline', 'true');
    this.remoteAudio.muted = false;
    this.remoteAudio.volume = 1;
    this.remoteAudio.style.display = 'none';
    // Attach to DOM so mobile Safari/Chrome/Android WebView allow WebRTC audio playback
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
      this.remoteAudio.muted = false;
      this.remoteAudio.volume = 1;
      if (!this.remoteAudio.srcObject && this.pc) {
        const liveReceiver = this.pc
          .getReceivers()
          .find((r) => r.track && r.track.kind === 'audio' && r.track.readyState === 'live');
        if (liveReceiver?.track) {
          this.attachRemoteTrack(liveReceiver.track);
        }
      }
      if (this.remoteAudio.srcObject && this.remoteAudio.paused) {
        void this.remoteAudio.play().catch(() => {});
      }
    } catch {
      // Ignore autoplay errors until next user gesture
    }
  }

  private attachRemoteTrack(track: MediaStreamTrack, sourceStream?: MediaStream): void {
    let stream = sourceStream;
    if (!stream || !stream.getAudioTracks().some((t) => t.id === track.id)) {
      stream = new MediaStream([track]);
    }
    if (this.remoteTrackId !== track.id || this.remoteAudio.srcObject !== stream) {
      this.remoteTrackId = track.id;
      this.remoteAudio.srcObject = stream;
    }
    this.remoteAudio.muted = false;
    this.remoteAudio.volume = 1;
    track.onunmute = () => {
      this.remoteAudio.muted = false;
      this.remoteAudio.volume = 1;
      void this.remoteAudio.play().catch(() => {});
    };
    void this.remoteAudio.play().catch(() => {
      // Mobile Safari / WebView may wait for next tap; unlockAudio() will resume it
    });
  }

  private safeBindStream(sender: RTCRtpSender, stream: MediaStream): void {
    if (typeof sender.setStreams !== 'function') return;
    try {
      sender.setStreams(stream);
    } catch {
      // Older WebViews may throw on setStreams while replaceTrack still transmits audio
    }
  }

  private ensureAudioTransceiver(pc: RTCPeerConnection): RTCRtpTransceiver | null {
    const existing = findAudioTransceiver(pc);
    const localTrack = this.localStream?.getAudioTracks().find((t) => t.readyState === 'live') || null;
    if (existing) {
      try {
        if (existing.direction !== 'sendrecv') {
          existing.direction = 'sendrecv';
        }
      } catch {
        // Ignore if transceiver is already stopped
      }
      return existing;
    }
    try {
      const created = pc.addTransceiver(localTrack ?? 'audio', {
        direction: 'sendrecv',
      });
      if (localTrack && this.localStream) {
        this.safeBindStream(created.sender, this.localStream);
      }
      return created;
    } catch {
      if (localTrack && this.localStream) {
        try {
          pc.addTrack(localTrack, this.localStream);
        } catch {
          // Ignore duplicate track errors
        }
      }
      return findAudioTransceiver(pc);
    }
  }

  private ensurePeer(createTransceiver = false): RTCPeerConnection {
    if (this.pc) {
      if (createTransceiver) {
        this.ensureAudioTransceiver(this.pc);
      }
      return this.pc;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;
    this.iceRetryCount = 0;

    // Only create the audio transceiver proactively when initiating an offer.
    // On the answering side, wait for setRemoteDescription(offer) so we reuse the
    // exact negotiated m-line instead of creating an unmatched duplicate transceiver.
    if (createTransceiver) {
      this.ensureAudioTransceiver(pc);
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.cb.onSignal({ kind: 'ice', candidate: e.candidate.toJSON() });
      }
    };

    pc.ontrack = (e) => {
      if (this.pc !== pc || e.track.kind !== 'audio') return;
      const sourceStream = e.streams && e.streams[0] ? e.streams[0] : undefined;
      this.attachRemoteTrack(e.track, sourceStream);
      this.cb.onRemoteConnected?.(true);
      this.cb.onLinkStatus?.('connected');
    };

    pc.onsignalingstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.signalingState === 'stable' && this.needsRenegotiation && this.hasPeer) {
        this.needsRenegotiation = false;
        void this.makeOffer();
      }
    };

    pc.onnegotiationneeded = () => {
      if (!this.hasPeer || this.pc !== pc) return;
      // Avoid glare while answering an initial remote offer before remoteDescription is applied
      if (!pc.remoteDescription && this.isPolite) return;
      void this.makeOffer();
    };

    pc.oniceconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const state = pc.iceConnectionState;
      if (state === 'connected' || state === 'completed') {
        this.clearDisconnectTimer();
        this.iceRetryCount = 0;
        this.unlockAudio();
        this.cb.onRemoteConnected?.(true);
        this.cb.onLinkStatus?.('connected');
      } else if (state === 'checking' || state === 'new') {
        if (this.hasPeer) this.cb.onLinkStatus?.('connecting');
      } else if (state === 'failed') {
        this.clearDisconnectTimer();
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.('failed');
        this.tryRestartIce(pc);
      } else if (state === 'disconnected') {
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.('connecting');
        this.scheduleDisconnectIceRestart(pc);
      } else if (state === 'closed') {
        this.clearDisconnectTimer();
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.('idle');
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.clearDisconnectTimer();
        this.unlockAudio();
        this.cb.onRemoteConnected?.(true);
        this.cb.onLinkStatus?.('connected');
      } else if (pc.connectionState === 'connecting') {
        this.cb.onLinkStatus?.('connecting');
      } else if (pc.connectionState === 'failed') {
        this.clearDisconnectTimer();
        this.cb.onRemoteConnected?.(false);
        this.cb.onLinkStatus?.('failed');
        this.tryRestartIce(pc);
      } else if (pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.cb.onRemoteConnected?.(false);
      }
    };

    return pc;
  }

  private clearDisconnectTimer(): void {
    if (this.disconnectRestartTimer !== null) {
      window.clearTimeout(this.disconnectRestartTimer);
      this.disconnectRestartTimer = null;
    }
  }

  private scheduleDisconnectIceRestart(pc: RTCPeerConnection): void {
    this.clearDisconnectTimer();
    this.disconnectRestartTimer = window.setTimeout(() => {
      this.disconnectRestartTimer = null;
      if (this.pc !== pc || !this.hasPeer) return;
      if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
        this.tryRestartIce(pc);
      }
    }, 4500);
  }

  private tryRestartIce(pc: RTCPeerConnection): void {
    if (!this.hasPeer || this.pc !== pc || this.iceRetryCount >= 3) return;
    this.iceRetryCount++;
    try {
      if (typeof pc.restartIce === 'function') {
        pc.restartIce();
      }
      if (!this.isPolite || pc.signalingState === 'stable') {
        void this.makeOffer({ iceRestart: true });
      }
    } catch {
      // Keep failed status visible for manual retry
    }
  }

  /** Called whenever a second player is present/connected in the room. */
  async onPeerJoined(isPolite: boolean, forceReset = false): Promise<void> {
    this.isPolite = isPolite;
    this.hasPeer = true;

    const existing = this.pc;
    const isBroken =
      !existing ||
      forceReset ||
      existing.iceConnectionState === 'failed' ||
      existing.iceConnectionState === 'closed' ||
      existing.connectionState === 'failed' ||
      existing.connectionState === 'closed';

    if (isBroken) {
      this.resetPeer(true);
    }

    const pc = this.ensurePeer(!this.isPolite || forceReset);
    if (pc.connectionState !== 'connected' && pc.iceConnectionState !== 'connected') {
      this.cb.onLinkStatus?.('connecting');
    }

    // Deterministic initiator sends the opening offer; manual forceReset always re-offers so either side can recover
    if ((!this.isPolite || forceReset) && pc.signalingState === 'stable' && !pc.remoteDescription) {
      await this.makeOffer();
    } else if (existing && existing === pc && pc.iceConnectionState === 'disconnected') {
      this.tryRestartIce(pc);
    }
  }

  /** Request microphone permission and attach audio track to the peer connection. */
  async requestMicStream(): Promise<{ ok: true } | { ok: false; code: MicErrorCode; message: string }> {
    if (this.localStream) {
      const liveTrack = this.localStream.getAudioTracks().find((t) => t.readyState === 'live');
      if (liveTrack) return { ok: true };
      this.stopLocalStream();
    }

    if (this.micRequestPromise) {
      return this.micRequestPromise;
    }

    this.micRequestPromise = this.acquireMicStreamInternal().finally(() => {
      this.micRequestPromise = null;
    });
    return this.micRequestPromise;
  }

  private async acquireMicStreamInternal(): Promise<
    { ok: true } | { ok: false; code: MicErrorCode; message: string }
  > {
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
      track.enabled = !this.muted;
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
    const pc = this.pc;
    const track = this.localStream.getAudioTracks().find((t) => t.readyState === 'live');
    if (!track) return;

    track.enabled = !this.muted;

    try {
      let transceiver = findAudioTransceiver(pc);
      let needsOffer = false;

      if (!transceiver) {
        transceiver = this.ensureAudioTransceiver(pc);
        needsOffer = true;
      }

      if (transceiver) {
        if (transceiver.direction !== 'sendrecv') {
          try {
            transceiver.direction = 'sendrecv';
            needsOffer = true;
          } catch {
            needsOffer = true;
          }
        }
        const prevTrack = transceiver.sender.track;
        if (prevTrack !== track) {
          await transceiver.sender.replaceTrack(track);
          this.safeBindStream(transceiver.sender, this.localStream);
        }
        // Only renegotiate if the active SDP direction is not already sending audio
        const curDir = transceiver.currentDirection;
        if (curDir !== 'sendrecv' && curDir !== 'sendonly') {
          needsOffer = true;
        }
      } else {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
        if (sender) {
          await sender.replaceTrack(track);
          this.safeBindStream(sender, this.localStream);
          if (!pc.remoteDescription) needsOffer = true;
        } else {
          pc.addTrack(track, this.localStream);
          needsOffer = true;
        }
      }

      if (needsOffer && this.hasPeer) {
        await this.makeOffer();
      }
    } catch {
      if (this.hasPeer) {
        this.needsRenegotiation = true;
        if (pc.signalingState === 'stable') {
          this.needsRenegotiation = false;
          void this.makeOffer();
        }
      }
    }
  }

  async toggleMic(isPolite: boolean): Promise<MicToggleResult> {
    this.isPolite = isPolite;
    this.unlockAudio();

    if (this.muted) {
      return this.setMuted(false, isPolite);
    }
    return this.setMuted(true, isPolite);
  }

  /** Explicitly mute or unmute microphone (used when answering/hanging up friend calls or mic button). */
  async setMuted(nextMuted: boolean, isPolite: boolean): Promise<MicToggleResult> {
    this.isPolite = isPolite;
    this.unlockAudio();

    if (!nextMuted) {
      this.muted = false;
      const hadStream = Boolean(this.localStream?.getAudioTracks().some((t) => t.readyState === 'live'));
      if (!hadStream) {
        const res = await this.requestMicStream();
        if (!res.ok) {
          this.muted = true;
          this.cb.onStateChange(true, false);
          this.cb.onError(res.message, res.code);
          return 'error';
        }
      }
      if (this.localStream) {
        for (const track of this.localStream.getAudioTracks()) {
          track.enabled = true;
        }
      }
      // If we already had a live stream before unmuting, make sure it is attached to the active peer
      if (hadStream && this.hasPeer) {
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
    if (!this.hasPeer) return;
    const pc = this.ensurePeer(true);
    if (this.makingOffer || pc.signalingState !== 'stable') {
      this.needsRenegotiation = true;
      return;
    }
    try {
      this.makingOffer = true;
      this.needsRenegotiation = false;
      this.ensureAudioTransceiver(pc);
      const offer = await pc.createOffer(options);
      if (this.pc !== pc || pc.signalingState !== 'stable') {
        this.needsRenegotiation = true;
        return;
      }
      await pc.setLocalDescription(offer);
      const payload = serializeDescription(pc.localDescription);
      if (payload) {
        this.cb.onSignal({ kind: 'sdp', sdp: payload });
      }
    } catch {
      // Ignore transient signaling race; Perfect Negotiation recovers when signalingState stabilizes
      this.needsRenegotiation = true;
    } finally {
      this.makingOffer = false;
    }
  }

  handleSignal(rawSignal: unknown): Promise<void> {
    this.signalQueue = this.signalQueue
      .then(() => this.processSignal(rawSignal))
      .catch(() => {
        this.isSettingRemoteAnswerPending = false;
      });
    return this.signalQueue;
  }

  private async processSignal(rawSignal: unknown): Promise<void> {
    const signal = rawSignal as {
      kind?: string;
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    };
    if (!signal || !signal.kind) return;

    this.hasPeer = true;
    // Do NOT proactively addTransceiver when receiving an incoming offer/ICE signal;
    // wait for setRemoteDescription(offer) so we reuse the negotiated m-line cleanly.
    const pc = this.ensurePeer(false);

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

        if (offerCollision && this.isPolite && pc.signalingState !== 'stable') {
          await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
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
          // Ensure the negotiated audio transceiver allows sending AND receiving,
          // and attach our local mic track if we already hold mic permission.
          const transceiver = findAudioTransceiver(pc) || this.ensureAudioTransceiver(pc);
          if (transceiver) {
            try {
              if (transceiver.direction !== 'sendrecv') {
                transceiver.direction = 'sendrecv';
              }
            } catch {
              // Ignore if stopped
            }
            const localTrack = this.localStream?.getAudioTracks().find((t) => t.readyState === 'live');
            if (localTrack && this.localStream) {
              localTrack.enabled = !this.muted;
              if (transceiver.sender.track !== localTrack) {
                await transceiver.sender.replaceTrack(localTrack);
                this.safeBindStream(transceiver.sender, this.localStream);
              }
            }
          }

          await pc.setLocalDescription(await pc.createAnswer());
          const payload = serializeDescription(pc.localDescription);
          if (payload) {
            this.cb.onSignal({ kind: 'sdp', sdp: payload });
          }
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
        const nowSpeaking = avg > 14;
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
    this.clearDisconnectTimer();
    this.pendingCandidates = [];
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.isSettingRemoteAnswerPending = false;
    this.needsRenegotiation = false;
    this.remoteTrackId = null;
    if (!keepHasPeer) {
      this.hasPeer = false;
    }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onsignalingstatechange = null;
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
