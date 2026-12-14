// One loop per city plus the title. Patterns are 16 steps a bar.
// Drums: x hit, X accent. Bass: digit picks a chord tone (0 root, 1 third, 2 fifth, 3 octave, 4 flat seventh), - holds.
// Lead: base-36 scale degrees over four bars, - holds, . rests. Chords: [root offset, third, fifth].
export interface Song {
  bpm: number; swing: number; root: number; scale: number[]; chords: number[][];
  kick: string; snare: string; hat: string; shaker?: string; bass: string; bassWave: OscillatorType; stab: string;
  lead: string; leadVoice: 'soft' | 'pluck' | 'brass' | 'chip' | 'whistle' | 'reed';
  /** loudness trim so every city sits at the same level */
  gain?: number;
  /** a city's own percussion: 16-step pattern and voice */
  perc?: { pattern: string; voice: 'cowbell' | 'wood' | 'bell' | 'clave' | 'taiko' | 'sleigh' };
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const PENTA = [0, 2, 4, 7, 9];

export const SONGS = {
  title: {
    gain: 1.15,
    bpm: 100, swing: 0.12, root: 60, scale: DORIAN, chords: [[0, 3, 7], [5, 4, 7], [3, 4, 7], [7, 4, 7]],
    kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xX',
    bass: '0..0..2.3...2.1.', bassWave: 'triangle', stab: '....x.......x...',
    lead: '4...4.6.7-6.4...' + '3...2.3.4-------' + '4...4.6.7-9.7.6.' + '4.3.2.0.--------', leadVoice: 'soft',
  },
  ny: {
    gain: 1.2,
    bpm: 118, swing: 0.33, root: 60, scale: MAJOR, chords: [[2, 3, 7], [7, 4, 7], [0, 4, 7], [9, 4, 7]],
    kick: 'x.......x.......', snare: '....x.......x...', hat: 'X..x.xX..x.xX..x',
    bass: '0...1...2...4...', bassWave: 'triangle', stab: '..x.......x.....',
    lead: '..4.5.6.7.......' + '..8.7.6.5-------' + '..4.5.6.7.9.7.6.' + '5-------........', leadVoice: 'brass',
    perc: { pattern: '..x...x...x.x...', voice: 'cowbell' },
  },
  bangkok: {
    gain: 0.95,
    bpm: 112, swing: 0, root: 62, scale: PENTA, chords: [[0, 4, 7], [0, 4, 7], [5, 4, 7], [7, 4, 7]],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', shaker: 'xxxxxxxxxxxxxxxx',
    bass: '0.0...2.0.0...3.', bassWave: 'square', stab: '..x...x...x...x.',
    lead: '5.6.7.6.5.3.2.3.' + '5...7...6.5.3...' + '7.8.7.6.5.6.7.5.' + '3.2.0-----......', leadVoice: 'pluck',
    perc: { pattern: 'x..x..x...x.x...', voice: 'wood' },
  },
  london: {
    gain: 0.95,
    bpm: 124, swing: 0, root: 57, scale: MINOR, chords: [[0, 3, 7], [8, 4, 7], [3, 4, 7], [10, 4, 7]],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    bass: '0.0.0.0.0.0.2.3.', bassWave: 'sawtooth', stab: 'x..x..x...x..x..',
    lead: '7...7.6.4...2...' + '4---------......' + '7...7.8.9...8.7.' + '6---4---3---2---', leadVoice: 'whistle',
    perc: { pattern: 'x.......x.......', voice: 'bell' },
  },
  mexico: {
    gain: 0.97,
    bpm: 96, swing: 0.05, root: 62, scale: MAJOR, chords: [[0, 4, 7], [5, 4, 7], [7, 4, 7], [0, 4, 7]],
    kick: 'x...x...x...x...', snare: '..............x.', hat: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx',
    bass: '0..2..0.0..2..0.', bassWave: 'triangle', stab: '..x...x...x...x.',
    lead: '4.4.5.4.2...0...' + '1.1.2.1.6-------' + '4.4.5.4.7...6...' + '5.4.2.1.0-------', leadVoice: 'reed',
    perc: { pattern: 'x..x..x...x.x...', voice: 'clave' },
  },
  oslo: {
    gain: 1.0,
    bpm: 104, swing: 0.08, root: 62, scale: DORIAN, chords: [[0, 3, 7], [10, 4, 7], [5, 4, 7], [7, 3, 7]],
    kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.',
    bass: '0...2...0...3.2.', bassWave: 'triangle', stab: '....x.......x...',
    lead: '0.2.4---3.2.0...' + '6.4.2---1.2.4...' + '4.5.7---6.5.4.2.' + '3.2.1.2.0-------', leadVoice: 'soft',
    perc: { pattern: 'x.x...x.x.x...x.', voice: 'sleigh' },
  },
  tokyo: {
    gain: 0.65,
    bpm: 128, swing: 0, root: 64, scale: MAJOR, chords: [[5, 4, 7], [7, 4, 7], [4, 3, 7], [9, 3, 7]],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx',
    bass: '0.03.0.20.03.02.', bassWave: 'square', stab: 'x.....x...x.....',
    lead: '4.6.8.b.8.6.4.6.' + '4.6.9.b.9.6.4.6.' + '2.4.7.9.7.4.2.4.' + '5.7.9.c.9.7.b---', leadVoice: 'chip',
    perc: { pattern: 'x.....x.x.......', voice: 'taiko' },
  },
} satisfies Record<string, Song>;
