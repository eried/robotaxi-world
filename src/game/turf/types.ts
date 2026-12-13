// Turf match types. Everything here is plain data so a match can be cloned, saved and replayed.
import type { Cell } from './grid';

export type RivalId = 'checker' | 'lyfd' | 'yoober';
export type Company = 'you' | RivalId;
export const COMPANIES: Company[] = ['you', 'checker', 'lyfd', 'yoober'];
export const RIVALS: RivalId[] = ['checker', 'lyfd', 'yoober'];

export interface TurfBalance {
  rounds: number;
  winZones: number;
  rivalZonesToLose: number;
  conquerAt: number;
  conquerLead: number;
  cars: Record<CarKind, { battery: number; seats: number }>;
  regen: number;
  regenPerZone: number;
  fare: { single: number; group: number };
  patience: number;
  walkPenalty: number;
  spawn: { base: number; everyRounds: number; max: number; groupFrom: number; groupChance: number; minTrip: number; maxTrip: number };
  rivals: Record<RivalId, { speed: number; steal: number; from: number; cancelEvery?: number }>;
  turfBias: number;
  hailBonus: number;
  stars: { three: number; two: number };
}

export type CarKind = 'cab' | 'van';

export interface Rider {
  id: number;
  at: Cell;          // road cell where they wait
  dest: Cell;        // road cell where they want to go
  zone: number;      // zone they were picked up in (scores there)
  group: boolean;    // 3 people: only a van has the seats
  patience: number;  // rounds left before they walk
  state: 'waiting' | 'aboard';
  car: number | null;
}

export interface Car { id: number; kind: CarKind; at: Cell; battery: number; max: number; seats: number }

export interface Intent { target: number | null; path: Cell[]; cancel: boolean }

export interface RivalCar {
  id: number;
  company: RivalId;
  at: Cell;
  /** Shown during planning: where it is heading and the cells it will drive if nothing is in the way. */
  intent: Intent;
  /** Checker & Sons memorises one route and never reroutes. */
  route: Cell[];
  age: number;
}

export interface ZoneState { sat: Record<Company, number>; owner: Company | null }

export interface TurfState {
  round: number;
  phase: 'plan' | 'won' | 'lost';
  rng: number;
  nextId: number;
  cars: Car[];
  rivals: RivalCar[];
  riders: Rider[];
  zones: ZoneState[];
  served: number;
  stolen: number;
  walked: number;
  lostReason: null | 'time' | RivalId;
}

export type TurfEvent =
  | { kind: 'pickup'; car: number; rider: number; step: number }
  | { kind: 'deliver'; car: number; rider: number; zone: number; value: number; step: number }
  | { kind: 'charge'; car: number; step: number }
  | { kind: 'steal'; rival: number; company: RivalId; rider: number; zone: number; value: number }
  | { kind: 'honk'; rival: number; company: RivalId; at: Cell }
  | { kind: 'stuck'; rival: number; company: RivalId }
  | { kind: 'cancel'; rival: number; company: RivalId }
  | { kind: 'arrive'; rival: number; company: RivalId }
  | { kind: 'walked'; rider: number; zone: number; hailed: RivalId }
  | { kind: 'conquer'; zone: number; company: Company; from: Company | null }
  | { kind: 'unlock'; car: number; carKind: CarKind }
  | { kind: 'won' }
  | { kind: 'lost'; reason: 'time' | RivalId };

/** What happened in one round, in order, so the view can play it back. */
export interface Timeline {
  drives: { car: number; path: Cell[] }[];
  driveEvents: TurfEvent[];
  rivalMoves: { rival: number; path: Cell[]; events: TurfEvent[] }[];
  endEvents: TurfEvent[];
  walls: Cell[];
}

export type Routes = Record<number, Cell[]>;
