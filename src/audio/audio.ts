// All sound is synthesised with WebAudio: no audio files to license or download.
// One scale everywhere: C major pentatonic.

const PENTA = [0, 2, 4, 7, 9];
const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** MIDI note for a city index: walks the pentatonic scale across three octaves. */
export function cityNote(index: number): number {
  const deg = index % 15;
  return 60 + Math.floor(deg / 5) * 12 + PENTA[deg % 5];
}

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private verb!: ConvolverNode;
  private musicTimer: number | null = null;
  private lastNote = 0;
  muted = false;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(3.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.verb.connect(wet).connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.55;
    this.sfx.connect(this.master);
    this.sfx.connect(this.verb);
    this.music = ctx.createGain();
    this.music.gain.value = 0.0;
    this.music.connect(this.master);
    this.music.connect(this.verb);
    this.music.gain.linearRampToValueAtTime(0.32, ctx.currentTime + 6);
    this.startMusic();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (!this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.linearRampToValueAtTime(m ? 0 : 0.8, this.ctx.currentTime + 0.3);
  }

  private impulse(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  private tone(midi: number, when: number, dur: number, gain: number, type: OscillatorType, dest: AudioNode, attack = 0.005) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = midiToHz(midi);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(dest);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  /** Soft bell for a city ride or purchase. */
  cityChime(index: number, velocity = 1) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastNote < 0.09) return;
    this.lastNote = now;
    const m = cityNote(index) + 12;
    this.tone(m, now, 1.2, 0.07 * velocity, 'sine', this.sfx);
    this.tone(m + 12, now, 0.5, 0.02 * velocity, 'triangle', this.sfx);
  }

  click() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.tone(84, now, 0.08, 0.05, 'sine', this.sfx, 0.002);
  }

  back() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.tone(79, now, 0.1, 0.04, 'sine', this.sfx, 0.002);
    this.tone(76, now + 0.05, 0.12, 0.035, 'sine', this.sfx, 0.002);
  }

  buy(index: number) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const m = cityNote(index);
    this.tone(m + 12, now, 0.5, 0.08, 'triangle', this.sfx);
    this.tone(m + 19, now + 0.07, 0.7, 0.06, 'sine', this.sfx);
  }

  fanfare() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [72, 76, 79, 84].forEach((m, i) => this.tone(m, now + i * 0.09, 1.4, 0.06, 'triangle', this.sfx));
  }

  denied() {
    if (!this.ctx || this.muted) return;
    this.tone(67, this.ctx.currentTime, 0.18, 0.03, 'sine', this.sfx, 0.004);
  }

  // ---------- city match sounds ----------
  /** Pickup chime, pitched by the hotspot it came from, snapped to the next 8th note at 96 bpm. */
  pickup(hotspotIndex: number) {
    if (!this.ctx || this.muted) return;
    const eighth = 60 / 96 / 2;
    const now = this.ctx.currentTime;
    const when = Math.ceil(now / eighth) * eighth;
    if (when - this.lastNote < 0.06) return;
    this.lastNote = when;
    const m = 72 + PENTA[(hotspotIndex * 2) % 5] + (hotspotIndex > 2 ? 12 : 0);
    this.tone(m, when, 0.9, 0.06, 'sine', this.sfx);
    this.tone(m + 12, when, 0.35, 0.018, 'triangle', this.sfx);
  }

  /** Soft chord when a fare lands. */
  dropoff() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    for (const m of [60, 64, 67]) this.tone(m + 12, now, 0.6, 0.018, 'sine', this.sfx, 0.01);
  }

  /** One soft falling note: a rider gave up or a rival took them. */
  lost() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.tone(64, now, 0.25, 0.04, 'triangle', this.sfx, 0.004);
    this.tone(57, now + 0.12, 0.45, 0.035, 'triangle', this.sfx, 0.004);
  }

  built() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.tone(67, now, 0.3, 0.05, 'triangle', this.sfx, 0.003);
    this.tone(74, now + 0.08, 0.5, 0.05, 'triangle', this.sfx, 0.003);
  }

  waveStart() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [60, 67, 72].forEach((m, i) => this.tone(m, now + i * 0.11, 0.8, 0.05, 'sine', this.sfx));
  }

  /** Two flat square-wave beeps: an old cab leaning on the horn. */
  honk() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.tone(55, now, 0.16, 0.035, 'square', this.sfx, 0.004);
    this.tone(58, now, 0.16, 0.025, 'square', this.sfx, 0.004);
    this.tone(55, now + 0.2, 0.3, 0.035, 'square', this.sfx, 0.004);
    this.tone(58, now + 0.2, 0.3, 0.025, 'square', this.sfx, 0.004);
  }

  /** A soft tick while a route is drawn. */
  tick() {
    if (!this.ctx || this.muted) return;
    this.tone(84, this.ctx.currentTime, 0.05, 0.012, 'sine', this.sfx, 0.002);
  }

  // ---------- ambient music: slow pentatonic pads with a sparse bell line ----------
  private startMusic() {
    const chords = [
      [48, 55, 62, 64, 69],
      [45, 52, 60, 64, 67],
      [41, 48, 57, 60, 64],
      [43, 50, 57, 62, 67],
    ];
    let bar = 0;
    const play = () => {
      if (!this.ctx) return;
      const now = this.ctx.currentTime + 0.05;
      const chord = chords[bar % chords.length];
      for (const m of chord) this.pad(m, now, 9.5);
      // sparse melody from the same scale
      for (let i = 0; i < 4; i++) {
        if (Math.random() < 0.55) {
          const deg = Math.floor(Math.random() * 10);
          const note = 72 + Math.floor(deg / 5) * 12 + PENTA[deg % 5];
          this.tone(note, now + 1 + i * 2 + Math.random() * 0.4, 2.6, 0.022, 'sine', this.music, 0.02);
        }
      }
      bar++;
    };
    play();
    this.musicTimer = window.setInterval(play, 8000);
  }

  private pad(midi: number, when: number, dur: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    f.Q.value = 0.3;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.05, when + 3);
    g.gain.linearRampToValueAtTime(0.0, when + dur);
    for (const det of [-7, 6]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = midiToHz(midi);
      o.detune.value = det;
      o.connect(f);
      o.start(when);
      o.stop(when + dur + 0.1);
    }
    f.connect(g).connect(this.music);
  }

  stop() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    void this.ctx?.close();
    this.ctx = null;
  }
}
