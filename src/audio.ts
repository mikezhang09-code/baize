import type { Call } from "./engine/types";

/** C major pentatonic, C6–E7: any order of these notes stays in tune. */
const PLAY_NOTES = [1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093, 2349.32, 2637.02];

/**
 * Original table sound, synthesized in the browser.
 * No recorded samples: a cloth-room hush, paper snaps for cards,
 * and short chords for the result. Pitches and filter centers
 * are jittered so a long deal does not repeat one identical click.
 */
export class TableAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private rustle: AudioBuffer | null = null;
  muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem("baize-muted") === "1";
    } catch {
      this.muted = false;
    }
  }

  unlock(): void {
    const ctx = this.ensure();
    if (ctx.state === "suspended") void ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.85;
    if (!this.muted) this.unlock();
    try {
      localStorage.setItem("baize-muted", this.muted ? "1" : "0");
    } catch {
      /* private mode */
    }
    return this.muted;
  }

  shuffle(): void {
    const ctx = this.ensure();
    const now = ctx.currentTime;
    for (let i = 0; i < 9; i++) {
      this.noiseBurst(now + i * 0.07, 0.09, 900 + i * 80, 0.12);
    }
    this.tone(now, 90, 0.4, "sine", 0.03);
  }

  select(): void {
    this.noiseBurst(this.ensure().currentTime, 0.03, 2200, 0.05);
  }

  /**
   * A card hitting the table: a light, high paper flick plus a short
   * bright pluck. `position` is the card's place in the trick (0–3), so
   * the four plays of a trick climb a little pentatonic arpeggio.
   */
  snap(position = 0): void {
    const now = this.ensure().currentTime;
    this.noiseBurst(now, 0.04, 3200 + Math.random() * 1600, 0.14);
    const step = Math.min(Math.max(position, 0), 3) * 2 + (Math.random() < 0.5 ? 0 : 1);
    this.pluck(now + 0.004, PLAY_NOTES[step], 0.18, 0.05);
  }

  call(call: Call): void {
    const now = this.ensure().currentTime;
    if (call.type === "pass") {
      this.noiseBurst(now, 0.04, 700, 0.06);
      return;
    }
    if (call.type === "double") {
      this.noiseBurst(now, 0.04, 1600, 0.12);
      this.noiseBurst(now + 0.07, 0.04, 1800, 0.1);
      return;
    }
    if (call.type === "redouble") {
      this.noiseBurst(now, 0.035, 1900, 0.1);
      this.noiseBurst(now + 0.06, 0.035, 2100, 0.09);
      this.noiseBurst(now + 0.12, 0.035, 2400, 0.08);
      return;
    }
    this.noiseBurst(now, 0.05, 1200 + call.level * 90, 0.1);
  }

  gather(): void {
    const now = this.ensure().currentTime;
    this.noiseBurst(now, 0.06, 2400, 0.07);
    this.pluck(now + 0.03, 1567.98, 0.14, 0.035);
    this.pluck(now + 0.1, 2093, 0.22, 0.04);
  }

  made(game: boolean, slam: boolean): void {
    const now = this.ensure().currentTime;
    const notes = game ? [523.25, 659.25, 783.99, 1046.5] : [392, 493.88, 587.33];
    notes.forEach((freq, i) => this.tone(now + i * 0.09, freq, game ? 0.55 : 0.35, "triangle", 0.06));
    if (slam) this.tone(now + 0.45, 1318.5, 0.7, "sine", 0.04);
  }

  down(): void {
    const now = this.ensure().currentTime;
    this.tone(now, 311, 0.28, "sine", 0.05);
    this.tone(now + 0.16, 233, 0.4, "triangle", 0.05);
  }

  passedOut(): void {
    this.tone(this.ensure().currentTime, 196, 0.2, "sine", 0.03);
  }

  rubber(): void {
    const now = this.ensure().currentTime;
    [262, 330, 392, 523, 659, 784].forEach((freq, i) => {
      this.tone(now + i * 0.11, freq, 0.7, "triangle", 0.055);
    });
  }

  private ensure(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.85;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.startRoom();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private startRoom(): void {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.roomBuffer();
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0.018;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    source.start();
  }

  private roomBuffer(): AudioBuffer {
    const ctx = this.ctx!;
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      data[i] = brown * 3.2;
    }
    return buffer;
  }

  private noiseBurst(when: number, duration: number, center: number, level: number): void {
    const ctx = this.ensure();
    const source = ctx.createBufferSource();
    source.buffer = this.rustleBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = center;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master!);
    source.start(when);
    source.stop(when + duration + 0.02);
  }

  private rustleBuffer(): AudioBuffer {
    if (this.rustle) return this.rustle;
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * 0.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.6 + white * 0.4;
      data[i] = last;
    }
    this.rustle = buffer;
    return buffer;
  }

  /** A quick, bright plucked note that lilts up into pitch. */
  private pluck(when: number, freq: number, duration: number, level: number): void {
    const ctx = this.ensure();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    gain.connect(this.master!);
    const partials: Array<[OscillatorType, number, number]> = [
      ["triangle", 1, 1],
      ["sine", 2, 0.3],
    ];
    for (const [type, ratio, mix] of partials) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * ratio * 0.94, when);
      osc.frequency.exponentialRampToValueAtTime(freq * ratio, when + 0.025);
      const blend = ctx.createGain();
      blend.gain.value = mix;
      osc.connect(blend);
      blend.connect(gain);
      osc.start(when);
      osc.stop(when + duration + 0.02);
    }
  }

  private tone(
    when: number,
    freq: number,
    duration: number,
    type: OscillatorType,
    level: number,
  ): void {
    const ctx = this.ensure();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    osc.connect(gain);
    gain.connect(this.master!);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }
}

export const tableAudio = new TableAudio();
