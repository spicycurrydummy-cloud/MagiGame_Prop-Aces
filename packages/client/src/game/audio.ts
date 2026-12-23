// 音は、Web Audio でその場で作る（音のファイルは使わない）。
// ブラウザの決まりで、キーを押すかクリックするまでは鳴らせないので、最初の操作で始める。

export interface Sound {
  /** エンジンの音の高さを、速さに合わせる（speed は 0〜150 くらい） */
  engine(speed: number, alive: boolean): void;
  gun(): void;
  boom(volume: number): void;
  whoosh(): void;
  blip(kind: 'item' | 'stall' | 'down' | 'kill'): void;
  toggleMute(): boolean;
  stop(): void;
}

export function startSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let engineOsc: OscillatorNode | null = null;
  let engineGain: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let muted = localStorage.getItem('prop-aces-mute') === '1';

  const wake = () => {
    if (ctx) {
      if (ctx.state === 'suspended') void ctx.resume();
      return;
    }
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 70;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(lp).connect(engineGain).connect(master);
    engineOsc.start();
  };
  addEventListener('keydown', wake);
  addEventListener('pointerdown', wake);

  /** ざーっという音を、短く鳴らす */
  const burst = (seconds: number, volume: number, from: number, to: number, type: BiquadFilterType = 'lowpass') => {
    if (!ctx || !master || !noise) return;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), ctx.currentTime + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + seconds);
    src.connect(f).connect(g).connect(master);
    src.start(ctx.currentTime, Math.random() * 0.5);
    src.stop(ctx.currentTime + seconds);
  };
  const tone = (freq: number, at: number, seconds: number, volume: number, type: OscillatorType = 'square') => {
    if (!ctx || !master) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, ctx.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + seconds);
    o.connect(g).connect(master);
    o.start(ctx.currentTime + at);
    o.stop(ctx.currentTime + at + seconds);
  };

  return {
    engine(speed, alive) {
      if (!ctx || !engineOsc || !engineGain) return;
      engineOsc.frequency.setTargetAtTime(38 + speed * 0.42, ctx.currentTime, 0.1);
      engineGain.gain.setTargetAtTime(alive ? 0.09 : 0, ctx.currentTime, 0.1);
    },
    gun: () => burst(0.07, 0.25, 2400, 600),
    boom: (volume) => burst(0.7, Math.min(0.9, volume), 900, 60),
    whoosh: () => burst(0.5, 0.3, 500, 3000, 'bandpass'),
    blip(kind) {
      if (kind === 'item') [660, 880, 1320].forEach((f, i) => tone(f, i * 0.07, 0.12, 0.12));
      else if (kind === 'stall') [220, 180].forEach((f, i) => tone(f, i * 0.16, 0.18, 0.14, 'sawtooth'));
      else if (kind === 'kill') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.16, 0.12));
      else [300, 220, 150].forEach((f, i) => tone(f, i * 0.12, 0.2, 0.14, 'sawtooth'));
    },
    toggleMute() {
      muted = !muted;
      localStorage.setItem('prop-aces-mute', muted ? '1' : '0');
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    stop() {
      removeEventListener('keydown', wake);
      removeEventListener('pointerdown', wake);
      void ctx?.close();
      ctx = null;
    },
  };
}
