// Every sound is synthesised here with Web Audio: no files. Music, effects and the riders' little voices.
import { SONGS, type Song } from './songs';

type Vowel = 'a' | 'e' | 'i' | 'o' | 'u';
// formants, nudged up so the voices sound small and cartoonish
const FORMANTS: Record<Vowel, [number, number, number]> = {
  a: [880, 1500, 2900], e: [560, 2050, 2900], i: [330, 2500, 3300], o: [560, 950, 2700], u: [380, 900, 2500],
};
export type Word = 'taxi' | 'hey' | 'yay' | 'overhere' | 'oi';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Slow motion: half tempo, same key, only kick, bass and tune, over a wobbling hum. */
const SLOW = { tempo: 0.5, cutoff: 1400 };

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private musicTone!: BiquadFilterNode;
  private sfxBus!: GainNode;
  private noiseBuf!: AudioBuffer;
  music = true;
  sound = true;
  /** Called on every 16th note of the music clock (even when music is muted) with its audio time. */
  onStep: ((step: number, time: number) => void) | null = null;
  private song: Song | null = null;
  private step = 0;
  private nextTime = 0;
  private timer = 0;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 2.3; // about -16 LUFS in play, so a phone speaker can be heard
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -20; comp.ratio.value = 4;
      const limit = c.createDynamicsCompressor(); // a brick wall so the louder mix never clips
      limit.threshold.value = -6; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.1;
      const trim = c.createGain(); trim.gain.value = 0.9; // keeps peaks under -1 dBFS
      this.master.connect(comp).connect(limit).connect(trim).connect(c.destination);
      this.musicBus = c.createGain();
      this.sfxBus = c.createGain();
      this.musicTone = c.createBiquadFilter();
      this.musicTone.type = 'lowpass'; this.musicTone.frequency.value = 18000;
      this.musicBus.connect(this.musicTone).connect(this.master);
      this.sfxBus.connect(this.master);
      this.noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.apply();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.wanted && !this.song) this.playSong(this.wanted);
  }

  apply() {
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(this.music ? 0.6 * (this.song?.gain ?? 1) * this.ducked : 0, this.ctx.currentTime, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.sound ? 1.2 : 0, this.ctx.currentTime, 0.05);
  }

  private ducked = 1;
  /** Quieter music while paused (0.3) or while planning in slow motion (0.6). */
  duck(level: number) {
    if (!this.ctx || level === this.ducked) return;
    this.ducked = level;
    this.musicBus.gain.setTargetAtTime(this.music ? 0.6 * (this.song?.gain ?? 1) * level : 0, this.ctx.currentTime, 0.12);
  }

  /** Stops the clock while the tab is hidden, so nothing shouts over a frozen game. */
  sleep(on: boolean) {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend(); else void this.ctx.resume();
  }

  /** A note of the chord playing right now: k = 0 root, 1 third, 2 fifth, then the same an octave up, and so on. */
  chordNote(k: number, octave = 1): number {
    const song = this.song;
    if (!song) return midi(60 + 12 * (octave - 1) + [0, 4, 7][k % 3] + 12 * Math.floor(k / 3));
    const chord = song.chords[Math.floor(this.step / 16) % song.chords.length];
    return midi(song.root + 12 * (octave - 1) + chord[0] + [0, chord[1], chord[2]][k % 3] + 12 * Math.floor(k / 3));
  }

  /** Builds the rising arc of effects from the song's own key, so rewards never sound sour. */
  private keyNote(deg: number, octave = 1): number {
    const song = this.song, root = song ? song.root : 60, scale = song ? song.scale : [0, 2, 4, 5, 7, 9, 11];
    return midi(root + 12 * octave + scale[deg % scale.length] + 12 * Math.floor(deg / scale.length));
  }

  /** Planning in slow motion: the music slows to half tempo and a hum drone comes in. */
  private thinned = false;
  private tempo = 1; // current tempo multiplier, glided in pump()
  private drone: { stop: (t: number) => void } | null = null;
  set thin(on: boolean) {
    if (!this.ctx || on === this.thinned) return;
    this.thinned = on;
    const f = this.musicTone.frequency, t = this.ctx.currentTime;
    f.cancelScheduledValues(t);
    f.setTargetAtTime(on ? SLOW.cutoff : 18000, t, on ? 0.45 : 0.4);
    this.drone?.stop(t);
    this.drone = on ? this.startDrone() : null;
  }
  get thin() { return this.thinned; }

  /** The hum under slow motion, built on the song's own root so it is always in key. */
  private startDrone() {
    const c = this.ctx!, t = c.currentTime, song = this.song, root = song ? song.root : 60;
    const out = c.createGain(); out.gain.setValueAtTime(0.0001, t); out.connect(this.musicBus);
    const oscs: OscillatorNode[] = [];
    const osc = (type: OscillatorType, n: number, g: number, into: AudioNode = out) => {
      const o = c.createOscillator(), gg = c.createGain();
      o.type = type; o.frequency.value = midi(n); gg.gain.value = g;
      o.connect(gg).connect(into); o.start(t); oscs.push(o); return o;
    };
    // a pure hum on root and fifth with a slow wobble, like a fridge in a quiet room
    const trem = c.createGain(); trem.gain.value = 0.7; trem.connect(out);
    osc('sine', root - 12, 0.6, trem); osc('sine', root - 5, 0.35, trem); osc('sine', root + 12, 0.06, trem);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 4.5; lg.gain.value = 0.3;
    lfo.connect(lg).connect(trem.gain); lfo.start(t); oscs.push(lfo);
    out.gain.setTargetAtTime(0.2, t, 0.4);
    return { stop: (at: number) => { out.gain.cancelScheduledValues(at); out.gain.setTargetAtTime(0.0001, at, 0.15); oscs.forEach((o) => o.stop(at + 1)); } };
  }
  tension = false;
  /** I am level or ahead: the city's percussion joins. I am within 2 of winning: the hats double. */
  ahead = true;
  closing = false;

  /** A frequency for a rider's voice: a tone of the chord playing at that moment, in a speaking range. */
  voiceTone(k: number, step: number): number {
    const song = this.song;
    if (!song) return 200;
    const chord = song.chords[Math.floor(step / 16) % song.chords.length];
    const n = song.root - 12 + chord[0] + [0, chord[1], chord[2], 12][k % 4];
    return midi(n < 50 ? n + 12 : n);
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  // ---------- building blocks ----------

  private env(g: GainNode, t: number, peak: number, a: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private tone(t: number, f: number, dur: number, type: OscillatorType, peak: number, bus: AudioNode, slide?: number, cutoff?: number) {
    const c = this.ctx!;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    let node: AudioNode = o;
    if (cutoff) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = cutoff;
      o.connect(lp); node = lp;
    }
    node.connect(g).connect(bus);
    this.env(g, t, peak, 0.005, dur);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private noise(t: number, dur: number, peak: number, bus: AudioNode, type: BiquadFilterType, freq: number, q = 1) {
    const c = this.ctx!;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    src.connect(f).connect(g).connect(bus);
    this.env(g, t, peak, 0.002, dur);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  // ---------- the riders' voices: a sawtooth through three formant filters ----------

  say(word: Word, pitch = 240, at?: number, vol = 1) {
    if (!this.ctx || !this.sound) return;
    const c = this.ctx, t0 = at ?? c.currentTime + 0.01;
    const src = c.createOscillator(), vib = c.createOscillator(), vibG = c.createGain(), amp = c.createGain(), out = c.createGain();
    src.type = 'sawtooth';
    vib.frequency.value = 7; vibG.gain.value = pitch * 0.025;
    vib.connect(vibG).connect(src.frequency);
    const bands = [0, 1, 2].map((k) => {
      const f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.Q.value = [9, 12, 14][k];
      g.gain.value = [1, 0.55, 0.25][k];
      src.connect(f).connect(g).connect(amp);
      return f;
    });
    amp.connect(out).connect(this.sfxBus);
    out.gain.value = 0.9 * vol;
    amp.gain.setValueAtTime(0.0001, t0);
    let t = t0;
    const vowel = (v: Vowel, dur: number, p0: number, p1: number, to?: Vowel) => {
      FORMANTS[v].forEach((f, k) => bands[k].frequency.setValueAtTime(f, t));
      if (to) FORMANTS[to].forEach((f, k) => bands[k].frequency.linearRampToValueAtTime(f, t + dur));
      src.frequency.setValueAtTime(pitch * p0, t);
      src.frequency.linearRampToValueAtTime(pitch * p1, t + dur);
      amp.gain.setValueAtTime(0.0001, t);
      amp.gain.linearRampToValueAtTime(0.5, t + 0.02);
      amp.gain.setValueAtTime(0.5, t + dur - 0.03);
      amp.gain.linearRampToValueAtTime(0.0001, t + dur);
      t += dur;
    };
    const cons = (dur: number, freq: number, peak: number) => { this.noise(t, dur, peak, out, 'bandpass', freq, 1.5); t += dur * 0.8; };
    switch (word) {
      case 'taxi': cons(0.03, 4200, 0.5); vowel('a', 0.13, 1, 0.95); cons(0.07, 5200, 0.45); vowel('i', 0.2, 1.25, 1.5); break;
      case 'hey': cons(0.05, 1800, 0.25); vowel('e', 0.24, 1.1, 1.45, 'i'); break;
      case 'yay': vowel('i', 0.08, 1.2, 1.3); vowel('a', 0.12, 1.3, 1.5); vowel('e', 0.16, 1.5, 1.8, 'i'); break;
      case 'overhere': vowel('o', 0.1, 1.1, 1.05); vowel('e', 0.09, 1.05, 1.0); cons(0.04, 1600, 0.2); vowel('e', 0.08, 1.2, 1.25); vowel('i', 0.18, 1.3, 1.5); break;
      case 'oi': vowel('o', 0.1, 1.4, 1.3, 'i'); vowel('i', 0.12, 1.3, 1.0); break;
    }
    src.start(t0); vib.start(t0);
    src.stop(t + 0.05); vib.stop(t + 0.05);
  }

  // ---------- effects ----------

  private play(fn: (t: number, bus: AudioNode) => void) {
    if (!this.ctx || !this.sound) return;
    fn(this.ctx.currentTime + 0.005, this.sfxBus);
  }

  click() { this.play((t, b) => this.tone(t, 900, 0.04, 'square', 0.12, b, 600)); }
  select() { this.play((t, b) => { this.tone(t, 660, 0.07, 'square', 0.13, b, 990, 3000); this.tone(t + 0.07, 1320, 0.09, 'triangle', 0.12, b); }); }
  flag(n: number) { this.play((t, b) => { const f = this.keyNote(Math.min(9, n)); this.tone(t, f, 0.12, 'triangle', 0.2, b); this.noise(t, 0.03, 0.12, b, 'highpass', 5000); }); }
  go() { this.play((t, b) => { this.tone(t, 520, 0.08, 'square', 0.1, b, 780, 2500); this.tone(t + 0.08, 780, 0.12, 'square', 0.1, b, 1040, 2500); }); }
  undo() { this.play((t, b) => this.tone(t, 500, 0.09, 'triangle', 0.15, b, 300)); }
  capture(cells: number, riders: number) {
    this.play((t, b) => {
      const notes = riders ? [0, 1, 2, 3, 4] : [0, 1, 2];
      notes.forEach((n, k) => this.tone(t + k * 0.06, this.chordNote(n, 2), 0.22, 'square', 0.1, b, undefined, 3500));
      this.noise(t, 0.25 + Math.min(0.4, cells / 300), 0.12, b, 'bandpass', 2500, 0.6);
    });
  }
  /** Into slow motion: a long breath of air that sinks and a tone that winds down. Back out: the same, rising. */
  whoosh(into: boolean) {
    this.play((t, b) => {
      const c = this.ctx!, dur = into ? 1.1 : 0.9;
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = this.noiseBuf; f.type = 'bandpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(into ? 2400 : 300, t);
      f.frequency.exponentialRampToValueAtTime(into ? 260 : 2200, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + dur * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(b);
      src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
      this.tone(t, into ? 520 : 130, dur, 'sine', 0.12, b, into ? 110 : 480);
    });
  }
  cut() {
    this.play((t, b) => {
      this.noise(t, 0.3, 0.35, b, 'lowpass', 1400);
      this.tone(t, 220, 0.3, 'sawtooth', 0.18, b, 70, 1200);
    });
  }
  honk(kind: string) {
    const base = { yellow: 392, black: 330, tuktuk: 620, beetle: 470, sedan: 523, tram: 1046 }[kind] ?? 400;
    // a tram rings its bell: two clear strikes, not a horn
    if (kind === 'tram') return this.play((t, b) => [0, 0.16].forEach((k) => { this.tone(t + k, base, 0.5, 'sine', 0.16, b); this.tone(t + k, base * 2.76, 0.25, 'sine', 0.05, b); }));
    this.play((t, b) => {
      for (const k of kind === 'tuktuk' ? [0, 0.11, 0.22] : [0, 0.16]) {
        this.tone(t + k, base, 0.12, 'square', 0.09, b, undefined, 1800);
        this.tone(t + k, base * 1.26, 0.12, 'square', 0.07, b, undefined, 1800);
      }
    });
  }
  towed() { this.play((t, b) => [0, 0.25, 0.5, 0.8].forEach((k, i) => this.tone(t + k, midi(60 - i * 2), i === 3 ? 0.7 : 0.24, 'sawtooth', 0.12, b, i === 3 ? midi(52) : undefined, 1200))); }
  /** take-off: a rising whoosh and a little engine chirp */
  fly() { this.play((t, b) => { this.noise(t, 0.5, 0.3, b, 'bandpass', 900, 1.2); this.tone(t, 220, 0.45, 'sawtooth', 0.08, b, 880, 2000); this.tone(t + 0.3, 660, 0.15, 'triangle', 0.12, b, 990); }); }
  /** the Roadster turns up: a short fanfare */
  roadster() { this.play((t, b) => [0, 1, 2, 3, 4].forEach((n, k) => this.tone(t + k * 0.07, this.chordNote(n, 2), k === 4 ? 0.4 : 0.1, 'square', 0.09, b, undefined, 3500))); }
  pop() { this.play((t, b) => { this.tone(t, 300, 0.12, 'sine', 0.3, b, 1200); this.tone(t + 0.1, midi(84), 0.2, 'triangle', 0.15, b); }); }
  stolen() { this.play((t, b) => { this.tone(t, midi(64), 0.1, 'square', 0.07, b, undefined, 1500); this.tone(t + 0.1, midi(59), 0.18, 'square', 0.07, b, undefined, 1500); }); }
  /** a beetle bumping into my turf */
  bonk() { this.play((t, b) => { this.tone(t, 180, 0.08, 'sine', 0.22, b, 110); this.noise(t, 0.04, 0.1, b, 'lowpass', 800); }); }
  polite() { this.play((t, b) => [0, 0.12].forEach((k, i) => this.tone(t + k, midi(79 - i * 5), 0.16, 'sine', 0.15, b))); }
  claim() { this.play((t, b) => [0, 0.14, 0.28].forEach((k, i) => this.tone(t + k, midi(62 - i * 3), 0.2, 'square', 0.09, b, undefined, 1600))); }
  win() { this.play((t, b) => [0, 1, 2, 3, 2, 3, 4, 5].forEach((n, k) => this.tone(t + k * 0.1, this.chordNote(n, 2), k === 7 ? 0.6 : 0.16, 'square', 0.12, b, undefined, 4000))); }
  lose() { this.play((t, b) => [0, -1, -3, -5].forEach((n, k) => this.tone(t + k * 0.22, midi(62 + n), k === 3 ? 0.8 : 0.2, 'sawtooth', 0.1, b, undefined, 1400))); }
  star(n: number) { this.play((t, b) => this.tone(t, this.chordNote(2 + n, 2), 0.25, 'triangle', 0.2, b)); }

  // ---------- music: a tiny step sequencer ----------

  private wanted: keyof typeof SONGS | null = null;

  playSong(id: keyof typeof SONGS) {
    this.wanted = id;
    if (!this.ctx) return; // starts on unlock
    if (this.song === SONGS[id]) return;
    this.song = SONGS[id];
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    if (!this.timer) this.timer = window.setInterval(() => this.pump(), 25);
    this.apply(); // the new song's own level
  }

  private pump() {
    const c = this.ctx, song = this.song;
    if (!c || !song) return;
    // slow motion glides the tempo down and back up again
    this.tempo += ((this.thinned ? SLOW.tempo : 1) - this.tempo) * (this.thinned ? 0.04 : 0.05);
    if (Math.abs(this.tempo - 1) < 0.002) this.tempo = 1;
    const sd = 60 / song.bpm / 4 / this.tempo;
    // after a stall, skip what was missed instead of playing it all at once
    if (this.nextTime < c.currentTime - 0.05) this.nextTime = c.currentTime + 0.02;
    while (this.nextTime < c.currentTime + 0.12) {
      const swing = this.step % 2 ? sd * song.swing : 0;
      const t = this.nextTime + swing;
      if (this.music) this.note(song, this.step, t, sd);
      this.onStep?.(this.step, t);
      this.nextTime += sd;
      this.step++;
    }
  }

  private note(s: Song, step: number, t: number, sd: number) {
    const b = this.musicBus, i = step % 16, bar = Math.floor(step / 16);
    const chord = s.chords[bar % s.chords.length];
    const at = (p: string) => p[i] === 'x' || p[i] === 'X';
    const loop = Math.floor(bar / 4) % 4, last = bar % 16 === 15;
    if (this.thinned && !at(s.kick) && !(s.bass[i] && s.bass[i] !== '.' && s.bass[i] !== '-') && (s.lead[(bar % (s.lead.length / 16 | 0)) * 16 + i] ?? '.') === '.') return;
    // every fourth time round: a snare fill into the top
    if (last && i >= 12) { this.noise(t, 0.08, 0.22 + (i - 12) * 0.04, b, 'highpass', 1800); }
    if (s.perc && this.ahead && at(s.perc.pattern)) this.perc(s.perc.voice, t, b);
    if (this.closing && i % 2 === 1) this.noise(t, 0.025, 0.05, b, 'highpass', 7000);
    if (this.tension && i === 0) for (const n of [0, chord[1], chord[2]]) this.tone(t, midi(s.root - 12 + chord[0] + n), sd * 15, 'sawtooth', 0.035, b, undefined, 600);
    if (this.tension && i % 2 === 1) this.noise(t, 0.03, 0.06, b, 'highpass', 9000);
    if (at(s.kick)) { this.tone(t, 150, 0.22, 'sine', s.kick[i] === 'X' ? 0.9 : 0.7, b, 42); }
    if (at(s.snare)) { this.noise(t, 0.14, 0.32, b, 'highpass', 1600); this.tone(t, 190, 0.08, 'triangle', 0.25, b, 140); }
    if (at(s.hat) && !(loop === 1 && s.leadVoice === 'chip' && i % 2 === 1)) this.noise(t, s.hat[i] === 'X' ? 0.12 : 0.04, 0.12, b, 'highpass', 7500);
    if (s.shaker && at(s.shaker) && loop !== 1) this.noise(t, 0.07, 0.07, b, 'bandpass', 4500, 2);
    const bn = s.bass[i];
    if (bn && bn !== '.' && bn !== '-') {
      let len = 1;
      while (s.bass[(i + len) % 16] === '-' && len < 16) len++;
      const n = s.root - 24 + chord[0] + [0, chord[1], chord[2], 12, 10][Number(bn)];
      this.tone(t, midi(n), sd * len * 0.95, s.bassWave, 0.32, b, undefined, 700);
    }
    // second pass: an offbeat bass arpeggio walks the chord
    if (loop === 1 && i % 4 === 2) this.tone(t, midi(s.root - 12 + chord[0] + [0, chord[1], chord[2], chord[1]][(i >> 2) & 3]), sd * 1.5, 'triangle', 0.14, b, undefined, 1200);
    // fourth pass: the lead's two-bar rest becomes a chord arpeggio in eighths, so it is a break, not a hole
    if (loop === 3 && bar % 4 < 2 && i % 2 === 0) this.tone(t, midi(s.root + 12 + chord[0] + [0, chord[1], chord[2], 12][(i >> 1) & 3]), sd * 1.2, 'triangle', 0.06, b, undefined, 3000);
    if (at(s.stab)) for (const n of [0, chord[1], chord[2]]) this.tone(t, midi(s.root + chord[0] + n), sd * 1.6, 'triangle', 0.07, b, undefined, 2200);
    const lead = s.lead[(bar % (s.lead.length / 16 | 0)) * 16 + i] ?? '.';
    // four passes: plain, harmonised, shifted an octave, then a two-bar arpeggio break
    if (lead !== '.' && lead !== '-' && !(loop === 3 && bar % 4 < 2)) {
      let len = 1;
      const li = (bar % (s.lead.length / 16 | 0)) * 16 + i;
      while (s.lead[li + len] === '-') len++;
      const deg = parseInt(lead, 36);
      const base = s.root + 12 + s.scale[deg % s.scale.length] + 12 * Math.floor(deg / s.scale.length);
      const bright = s.leadVoice === 'whistle' || s.leadVoice === 'chip' || s.leadVoice === 'pluck';
      // the third time round: up an octave if it stays sweet, or, for leads already bright, down one for a darker pass
      const n = loop !== 2 ? base : !bright && base + 12 <= 84 ? base + 12 : bright && base - 12 >= s.root ? base - 12 : base;
      this.leadNote(s, t, midi(n), sd * len);
      // second pass: a harmony on the nearest chord tone a third or fourth above the tune, so it always sits in the chord
      if (loop === 1) {
        const tones = [0, chord[1], chord[2]].map((k) => (s.root + chord[0] + k) % 12);
        let hn = -1;
        for (let up = 3; up <= 5 && hn < 0; up++) if (tones.includes((n + up) % 12)) hn = n + up;
        const busy = s.leadVoice === 'pluck' || s.leadVoice === 'chip';
        if (hn > 0 && hn <= 86) this.tone(t, midi(hn), sd * len * 0.9, 'triangle', busy ? 0.075 : 0.045, b, undefined, 2600);
      }
    }
  }

  /** Each city's own little percussion voice. */
  private perc(v: string, t: number, b: AudioNode) {
    switch (v) {
      case 'cowbell': this.tone(t, 560, 0.12, 'square', 0.05, b, undefined, 2600); this.tone(t, 845, 0.12, 'square', 0.05, b, undefined, 2600); break;
      case 'wood': this.tone(t, 1100, 0.05, 'sine', 0.22, b, 900); this.noise(t, 0.02, 0.1, b, 'bandpass', 2200, 3); break;
      case 'bell': this.tone(t, 1318, 0.7, 'sine', 0.06, b); this.tone(t, 1318 * 2.76, 0.4, 'sine', 0.025, b); break;
      case 'clave': this.tone(t, 2500, 0.04, 'sine', 0.16, b); break;
      case 'sleigh': for (let k = 0; k < 3; k++) this.noise(t + k * 0.025, 0.03, 0.05, b, 'bandpass', 7000, 4); break;
      case 'taiko': this.tone(t, 120, 0.35, 'sine', 0.5, b, 55); this.noise(t, 0.1, 0.18, b, 'lowpass', 400); break;
    }
  }

  private leadNote(s: Song, t: number, f: number, dur: number) {
    const b = this.musicBus;
    switch (s.leadVoice) {
      case 'pluck': this.tone(t, f, Math.min(0.35, dur), 'triangle', 0.16, b); this.tone(t, f * 2, 0.08, 'sine', 0.06, b); break;
      case 'brass': this.tone(t, f, dur * 0.9, 'sawtooth', 0.09, b, undefined, 1800); break;
      case 'chip': this.tone(t, f, dur * 0.8, 'square', 0.07, b, undefined, 5000); break;
      case 'reed': this.tone(t, f, dur * 0.9, 'square', 0.05, b, undefined, 2200); this.tone(t, f * 1.006, dur * 0.9, 'sawtooth', 0.04, b, undefined, 2200); break;
      case 'whistle': this.tone(t, f * 2, dur * 0.9, 'sine', 0.1, b); break;
      default: this.tone(t, f, dur * 0.9, 'triangle', 0.14, b);
    }
  }
}

export const audio = new Audio();
