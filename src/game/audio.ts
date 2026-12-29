class ShopAudioController {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ambientNode: AudioBufferSourceNode | null = null;
  private ambientGain: GainNode | null = null;
  private alarmInterval: number | null = null;
  private alarmPreviewTimer: number | null = null;
  private alarmMasterGain: GainNode | null = null;
  private alarmNoiseBuffer: AudioBuffer | null = null;
  private callRingInterval: number | null = null;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.startAmbient();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(muted ? 0 : 0.025, this.ctx.currentTime, 0.12);
    }
    if (muted) {
      this.stopAlarmClock();
      this.stopCallRing();
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  startAmbient(): void {
    if (!this.ctx || this.ambientNode) return;
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (last + 0.02 * white) / 1.02;
      last = data[i];
      data[i] *= 2.5;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.025;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();

    this.ambientNode = source;
    this.ambientGain = gain;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.12,
    delay = 0,
    endFreq: number | null = null,
  ): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    }

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playFootstep(): void {
    if (this.muted || !this.ctx) return;
    const freq = 78 + Math.random() * 22;
    this.playTone(freq, 0.075, 'triangle', 0.045, 0, 42);
  }

  playPickup(): void {
    this.playTone(440, 0.09, 'sine', 0.11, 0, 620);
    this.playTone(680, 0.08, 'triangle', 0.06, 0.03, 760);
  }

  playDropBack(): void {
    this.playTone(360, 0.1, 'sine', 0.09, 0, 220);
  }

  playHandoverOk(): void {
    this.playTone(523.25, 0.11, 'sine', 0.12, 0);
    this.playTone(659.25, 0.14, 'sine', 0.12, 0.07);
    this.playTone(783.99, 0.18, 'triangle', 0.09, 0.14);
  }

  playWrongItem(): void {
    this.playTone(230, 0.14, 'sawtooth', 0.065, 0, 180);
    this.playTone(190, 0.16, 'sawtooth', 0.06, 0.11, 145);
  }

  playDoorBell(): void {
    this.playTone(880, 0.35, 'sine', 0.08, 0);
    this.playTone(659.25, 0.45, 'sine', 0.07, 0.16);
  }

  playCoin(): void {
    const freq = 1320 + Math.random() * 380;
    this.playTone(freq, 0.16, 'triangle', 0.09, 0);
    this.playTone(freq * 1.48, 0.2, 'sine', 0.06, 0.02);
  }

  playBill(): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.09);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.09;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(t);
  }

  playCashRegister(): void {
    this.playTone(1046.5, 0.14, 'triangle', 0.12, 0);
    this.playTone(1567.98, 0.42, 'sine', 0.13, 0.06);
    this.playTone(2093, 0.55, 'sine', 0.08, 0.09);
  }

  playAngryLeave(): void {
    this.playTone(260, 0.22, 'triangle', 0.1, 0, 170);
    this.playTone(190, 0.28, 'triangle', 0.1, 0.18, 120);
  }

  playOpenDrawer(): void {
    this.playTone(240, 0.07, 'square', 0.04, 0, 320);
    this.playTone(580, 0.08, 'sine', 0.06, 0.04);
  }

  private playShutterRoll(closing: boolean): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const duration = 0.9;
    const len = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const p = i / len;
      const rattle = 0.5 + 0.5 * Math.sin(p * Math.PI * 38);
      const env = Math.sin(Math.min(1, p * 8) * Math.PI * 0.5) * (1 - Math.pow(p, 3));
      data[i] = (Math.random() * 2 - 1) * rattle * env * 0.55;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.2;
    filter.frequency.setValueAtTime(closing ? 680 : 340, t);
    filter.frequency.linearRampToValueAtTime(closing ? 280 : 760, t + duration);

    const gain = this.ctx.createGain();
    gain.gain.value = 0.14;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(t);

    if (closing) {
      this.playTone(95, 0.14, 'triangle', 0.16, duration - 0.06, 52);
    } else {
      this.playTone(130, 0.11, 'triangle', 0.08, 0.02, 220);
    }
  }

  playShutterClose(): void {
    this.playShutterRoll(true);
  }

  playShutterOpen(): void {
    this.playShutterRoll(false);
  }

  playDoorWood(): void {
    this.playTone(165, 0.14, 'triangle', 0.12, 0, 108);
    this.playTone(420, 0.06, 'square', 0.03, 0.06, 260);
  }

  playSleepLullaby(): void {
    this.playTone(523.25, 0.36, 'sine', 0.08, 0);
    this.playTone(440, 0.38, 'sine', 0.075, 0.22);
    this.playTone(392, 0.45, 'sine', 0.07, 0.44);
    this.playTone(261.63, 0.85, 'sine', 0.085, 0.68);
  }

  playMorningChime(): void {
    this.playTone(392, 0.22, 'sine', 0.09, 0);
    this.playTone(493.88, 0.24, 'sine', 0.09, 0.1);
    this.playTone(587.33, 0.28, 'sine', 0.095, 0.2);
    this.playTone(783.99, 0.48, 'triangle', 0.08, 0.32);
  }

  private getAlarmNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.alarmNoiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.012);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
      this.alarmNoiseBuffer = buf;
    }
    return this.alarmNoiseBuffer;
  }

  private triggerBellStrike(baseTime: number, dest: AudioNode, useRightBell: boolean): void {
    if (!this.ctx) return;
    // Slight pitch difference between the two brass domes gives a classic twin-bell alarm sound
    const f0 = useRightBell ? 2165 : 2065;
    const partials: [number, number, number][] = [
      [1.0, 0.19, 0.12],
      [1.49, 0.11, 0.09],
      [2.03, 0.085, 0.075],
      [2.78, 0.055, 0.055],
      [3.56, 0.032, 0.04],
    ];

    for (const [ratio, amp, decay] of partials) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0 * ratio, baseTime);
      gain.gain.setValueAtTime(0.0001, baseTime);
      gain.gain.linearRampToValueAtTime(amp, baseTime + 0.0025);
      gain.gain.exponentialRampToValueAtTime(0.0001, baseTime + decay);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(baseTime);
      osc.stop(baseTime + decay + 0.01);
    }

    // Metallic clapper impact transient
    const noiseBuf = this.getAlarmNoiseBuffer();
    if (noiseBuf) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = useRightBell ? 4900 : 4450;
      bp.Q.value = 3.2;
      const ng = this.ctx.createGain();
      ng.gain.value = 0.24;
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      noise.start(baseTime);
    }
  }

  private playAlarmBurst(): void {
    if (this.muted || !this.ctx || !this.alarmMasterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const start = this.ctx.currentTime + 0.02;
    const strikeStep = 0.056; // ~18 clapper hits per second
    const count = 20; // ~1.12s loud ring burst followed by ~0.58s pause
    for (let i = 0; i < count; i++) {
      this.triggerBellStrike(start + i * strikeStep, this.alarmMasterGain, i % 2 === 1);
    }
  }

  startAlarmClock(): void {
    this.unlock();
    if (this.muted || !this.ctx) return;
    if (this.alarmInterval !== null) return;

    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.42, this.ctx.currentTime);
    master.connect(this.ctx.destination);
    this.alarmMasterGain = master;

    this.playAlarmBurst();
    this.alarmInterval = window.setInterval(() => {
      if (this.muted || !this.ctx) {
        this.stopAlarmClock();
        return;
      }
      this.playAlarmBurst();
    }, 1700);
  }

  previewAlarmClock(): void {
    this.stopAlarmClock();
    this.startAlarmClock();
    this.alarmPreviewTimer = window.setTimeout(() => {
      this.stopAlarmClock();
    }, 3150);
  }

  stopAlarmClock(): void {
    if (this.alarmInterval !== null) {
      window.clearInterval(this.alarmInterval);
      this.alarmInterval = null;
    }
    if (this.alarmPreviewTimer !== null) {
      window.clearTimeout(this.alarmPreviewTimer);
      this.alarmPreviewTimer = null;
    }
    if (this.alarmMasterGain && this.ctx) {
      const g = this.alarmMasterGain;
      this.alarmMasterGain = null;
      try {
        g.gain.cancelScheduledValues(this.ctx.currentTime);
        g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.025);
        window.setTimeout(() => {
          try {
            g.disconnect();
          } catch {
            // Already disconnected
          }
        }, 120);
      } catch {
        // Ignore audio node teardown errors
      }
    }
  }

  playAlarmButtonClick(): void {
    this.playTone(920, 0.04, 'square', 0.08, 0, 320);
    this.playTone(180, 0.06, 'triangle', 0.14, 0.01, 80);
  }

  isAlarmRinging(): boolean {
    return this.alarmInterval !== null;
  }

  playPhoneTap(): void {
    this.playTone(980, 0.045, 'sine', 0.06, 0, 1220);
  }

  playPhoneRing(): void {
    // Classic Moroccan mobile ringback tone (two soft pulses)
    this.playTone(425, 0.36, 'sine', 0.09, 0);
    this.playTone(425, 0.36, 'sine', 0.09, 0.48);
  }

  playPhoneConnect(): void {
    this.stopCallRing();
    this.playTone(540, 0.08, 'sine', 0.08, 0, 680);
    this.playTone(760, 0.12, 'triangle', 0.075, 0.07, 880);
  }

  startOutgoingCallRing(): void {
    this.stopCallRing();
    this.playPhoneRing();
    this.callRingInterval = window.setInterval(() => {
      if (!this.muted) this.playPhoneRing();
    }, 2400);
  }

  startIncomingCallRing(): void {
    this.stopCallRing();
    const playChime = () => {
      if (this.muted) return;
      this.playTone(659.25, 0.14, 'triangle', 0.11, 0);
      this.playTone(880, 0.14, 'triangle', 0.11, 0.15);
      this.playTone(1046.5, 0.22, 'sine', 0.1, 0.3);
      this.playTone(880, 0.16, 'triangle', 0.09, 0.62);
      this.playTone(1046.5, 0.26, 'sine', 0.1, 0.79);
    };
    playChime();
    this.callRingInterval = window.setInterval(playChime, 2100);
  }

  stopCallRing(): void {
    if (this.callRingInterval !== null) {
      window.clearInterval(this.callRingInterval);
      this.callRingInterval = null;
    }
  }

  playVanHorn(): void {
    // Friendly double van horn ("BEEP BEEP!") outside the shop
    this.playTone(392, 0.16, 'sawtooth', 0.065, 0, 385);
    this.playTone(494, 0.16, 'triangle', 0.055, 0, 488);
    this.playTone(392, 0.22, 'sawtooth', 0.068, 0.24, 380);
    this.playTone(494, 0.22, 'triangle', 0.058, 0.24, 484);
  }

  playRestockCrates(): void {
    this.playTone(220, 0.11, 'triangle', 0.12, 0, 140);
    this.playTone(523.25, 0.12, 'sine', 0.11, 0.08);
    this.playTone(659.25, 0.13, 'sine', 0.11, 0.16);
    this.playTone(783.99, 0.22, 'sine', 0.11, 0.24);
  }

  playCameraShutter(): void {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.055);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.28;
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
    this.playTone(1350, 0.025, 'square', 0.06, 0, 620);
    this.playTone(880, 0.032, 'triangle', 0.07, 0.042, 420);
  }

  playScaleTick(weightKg = 1): void {
    const pitch = 380 + Math.min(4, weightKg) * 95;
    this.playTone(pitch, 0.055, 'triangle', 0.09, 0, pitch * 1.18);
  }

  playScaleBeep(): void {
    this.playTone(1046.5, 0.09, 'sine', 0.11, 0);
    this.playTone(1318.5, 0.16, 'triangle', 0.11, 0.08);
  }
}

export const shopAudio = new ShopAudioController();
