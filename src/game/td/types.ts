// Match state for one city. Plain data so it can be cloned, saved and compared.

import type { Cell, FieldCache } from './grid';
import type { CityMap, CityRecipe, RiderKind, RivalId } from './recipe';

export type { RivalId, RiderKind };

export interface TdBalance {
  step: number;
  startCash: number;
  startCabs: number;
  trust: number;
  breakSeconds: number;
  patience: number;
  groupPatience: number;
  fareBase: number;
  farePerTile: number;
  priorityBonus: number;
  cab: { speed: number; drainEmpty: number; drainLoaded: number; low: number; chargeRate: number };
  gold: { speed: number };
  charger: { cost: number; stalls: number; ring: number; buildSeconds: number };
  rivals: Record<RivalId, { speed: number; grabBelow: number; parks: boolean }>;
  fleetCap: number;
  cabCost: number;
  stars: { trust3: number };
}

export interface Rider {
  id: number;
  kind: RiderKind;
  size: number;
  curb: Cell;
  dest: Cell;
  patience: number;
  maxPatience: number;
  state: 'waiting' | 'riding' | 'done' | 'lost';
  claimedBy: number | null;
  rivalId: number | null;
  priority: boolean;
  hotspot: string;
}

export interface Mover { x: number; y: number; cell: Cell; next: Cell; prog: number; target: Cell }

export interface Cab extends Mover {
  id: number;
  gold: boolean;
  battery: number;
  mode: 'idle' | 'toRider' | 'toDest' | 'toCharger' | 'charging' | 'queued' | 'stalled' | 'manual';
  riderId: number | null;
  chargerId: number | null;
  everFlat: boolean;
}

export interface RivalCar extends Mover {
  id: number;
  company: RivalId;
  mode: 'enter' | 'toRider' | 'toDest' | 'leave' | 'parked';
  riderId: number | null;
}

export interface Charger { id: number; pad: number; buildLeft: number; occupants: number[]; queue: number[] }

export type Input =
  | { type: 'tapRider'; id: number }
  | { type: 'build'; pad: number }
  | { type: 'goldTo'; cell: Cell }
  | { type: 'buyCab' }
  | { type: 'startWave' };

export type MatchEvent =
  | { kind: 'pickup' | 'dropoff'; riderId: number; cabId: number; fare?: number; hotspot: string }
  | { kind: 'lost'; riderId: number; reason: 'timeout' | 'flat' }
  | { kind: 'stolen'; riderId: number; rival: RivalId; rivalId: number }
  | { kind: 'built'; pad: number }
  | { kind: 'rejected'; reason: string }
  | { kind: 'waveStart' | 'waveEnd'; wave: number }
  | { kind: 'rivalArrives'; rival: RivalId }
  | { kind: 'flat'; cabId: number }
  | { kind: 'won' | 'failed' };

export interface MatchState {
  t: number;
  phase: 'build' | 'wave' | 'won' | 'lost';
  /** Index of the current wave while in 'wave', of the next one while in 'build'. */
  wave: number;
  /** 'build': seconds left in the break. 'wave': seconds since the wave started. */
  phaseT: number;
  cash: number;
  fares: number;
  trust: number;
  cabs: Cab[];
  riders: Rider[];
  rivals: RivalCar[];
  chargers: Charger[];
  events: MatchEvent[];
  nextId: number;
  rngState: number;
  pending: { at: number; hotspot: string; kind: RiderKind }[];
  pendingRivals: { at: number; company: RivalId }[];
  /** Fares earned per hotspot in the current or last wave, for the end-of-wave line. */
  waveFares: Record<string, number>;
  seen: RivalId[];
}

export interface MatchCtx { map: CityMap; recipe: CityRecipe; bal: TdBalance; fields: FieldCache }
