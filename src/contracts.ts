/** Shared, JSON-safe contracts. All clock values in seconds, world units in metres. */
export type Seat = 0 | 1
export type Pair<T> = [T, T]
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Mode = 'ai' | 'local' | 'lan' | 'roam' | 'cricket' | 'running'
export type Attack = 'punch' | 'kick' | 'back' | 'fly' | 'burst'
export type Action = Attack | 'idle' | 'walk' | 'guard' | 'roll' | 'jump' | 'hit' | 'down' | 'win'

/** Controls supply strafe/advance. Before simulation they become world X/Z. */
export interface Input {
  move: number
  depth: number
  /** Tracked limb that actually initiated the strike, if any. */
  limb: Seat | null
  guard: boolean
  jump: boolean
  punch: boolean
  kick: boolean
  /** Spinning back kick: turn your back and drive the heel at the rival. */
  backKick: boolean
  /** Dedicated flying kick: leaps and dives when grounded, dives when airborne. */
  fly: boolean
  roll: boolean
  burst: boolean
  /** If tracked and stationary, close the distance automatically. */
  assist: boolean
}
export function neutral(): Input {
  return { move: 0, depth: 0, limb: null, guard: false, jump: false, punch: false, kick: false, backKick: false, fly: false, roll: false, burst: false, assist: false }
}

export interface Fighter {
  x: number
  /** Height of the feet above the floor, from the physics body. */
  y: number
  z: number
  /** Radians about +Y. The rig's attacking axis at zero is +X. */
  yaw: number
  facing: 1 | -1
  vx: number
  /** Vertical velocity, positive while rising. */
  vy: number
  vz: number
  hp: number
  energy: number
  wins: number
  action: Action
  /** Time since entering action; duration is 0 for looping actions. */
  elapsed: number
  duration: number
  /** 0 for the lead hand/foot, 1 for the rear. */
  limb: Seat
  combo: number
}
export interface Match {
  fighters: Pair<Fighter>
  phase: 'intro' | 'fight' | 'roundOver' | 'over'
  /** Time in this phase, round clock remaining, and 1-based round number. */
  elapsed: number
  clock: number
  round: number
  /** null for a draw or a round in progress. */
  winner: Seat | null
  /** Remaining shared hit-stop. */
  freeze: number
}
export interface FightEvent {
  type: 'swing' | 'hit' | 'block' | 'roll' | 'jump' | 'land' | 'ready' | 'fight' | 'ko' | 'timeout' | 'end' | 'charged'
  /** Attacking player for hit/guard events. */
  seat: Seat
  attack?: Attack
  damage?: number
  technique?: 'perfect' | 'counter'
}

/** World joints (MediaPipe order) relative to mid-hip, in original MediaPipe XYZ axes. */
export interface Joint { x: number; y: number; z: number; visibility: number }
export interface Body {
  joints: Joint[]
  /** Strength of joint retargeting, 0…1. Fades when a person leaves the frame. */
  weight: number
  /** Normalised hip height change, positive on rising. 1 = one torso length. */
  rise: number
  /** Both feet leaving the ground, in torso lengths, for unassisted mirroring. */
  lift: number
  /** Hip displacement measured before normalising the skeleton around the pelvis. */
  sway: number
  /** Signed progress of a mirrored somersault: positive backflip, negative frontflip, 0 when upright. */
  flip: number
}

/** Only the deliberately fitted still image, never a stream. */
export interface Profile {
  look: number
  face: string | null
  motion: boolean
}
export interface RoomFrame {
  match: Match
  events: FightEvent[]
  body: Body | null
}
export type Chase = {overs:number; target:number}
export type BatTick = {ball:number; time:number; dt:number; camera:boolean; swing:import('./cricket/game').Swing|null; waiting:boolean}
export type Packet =
  | { t:'chase'; rules:Chase; seed:number|null }
  | { t:'bat'; tick:BatTick }
  | { t: 'profile'; profile: Profile }
  | { t: 'gear'; look: number; motion: boolean }
  | { t: 'stage'; stage: number }
  | { t: 'ready'; value: boolean }
  | { t: 'start'; match: Match }
  | { t: 'input'; input: Input; body: Body | null }
  | { t: 'frame'; frame: RoomFrame }
  | { t: 'pause'; value: boolean }
  | { t: 'tracking'; waiting: boolean }
  | { t: 'lobby' }
