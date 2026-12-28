import { neutral } from './contracts.ts'
import type { Attack, Difficulty, Fighter, FightEvent, Input, Match, Pair, Seat } from './contracts.ts'
import { GRAVITY, Physics } from './physics.ts'
import { BAGS, bound as clamp, wrap } from './world.ts'

export const INTRO_SECONDS = 2.5
export const ROUND_SECONDS = 60
export const ROUND_OVER_SECONDS = 2.5

const FPS = 60
const frames = (seconds: number) => Math.round(seconds * FPS)
const advance = (seconds: number) => (frames(seconds) + 1) / FPS
const ROLL = 33

/** Ground and air speeds in metres per second, shared with tests and the AI. */
export const MOVE_SPEED = 4.6
export const GUARD_SPEED = 2.05
export const AIR_SPEED = 4.3
export const ROLL_SPEED = 6.4
export const JUMP_SPEED = 9.6
export const FLY_SPEED = 7.2
/** Frames a fighter needs to recover after a flying kick returns to the floor. */
export const LAND_LAG = 12
/** Forward creep while winding up (m/s) and the burst lunge speed. */
export const ATTACK_ADVANCE = 0.92
export const BACK_KICK_ADVANCE = 1.5
export const BURST_ADVANCE = 2.2
// A detected fist has already travelled most of the way to extension.
const JAB_LEAD=4
const seats = [0, 1] as const
const other = (i: Seat): Seat => i === 0 ? 1 : 0

interface Move {
  windup: number
  active: number
  duration: number
  damage: number
  range: number
  stun: number
  stop: number
  push: number
  chip: number
}

export const MOVES: Record<Attack, Move> = {
  punch: { windup: 7/60, active: 5/60, duration: 22/60, damage: 8, range: 1.18,
    stun: 16/60, stop: 3/60, push: 1.1, chip: 0 },
  kick: { windup: 14/60, active: 6/60, duration: 36/60, damage: 14, range: 1.5,
    stun: 22/60, stop: 5/60, push: 3.4, chip: 3 },
  // Turning heel kick: slower, longer reach and the heaviest pushback of the
  // uncharged strikes. It commits hard, so a whiff leaves the attacker open.
  back: { windup: 20/60, active: 7/60, duration: 46/60, damage: 21, range: 1.72,
    stun: 28/60, stop: 6/60, push: 6.2, chip: 6 },
  fly: { windup: 4/60, active: 16/60, duration: 40/60, damage: 18, range: 1.95,
    stun: 30/60, stop: 6/60, push: 7.2, chip: 5 },
  burst: { windup: 18/60, active: 9/60, duration: 48/60, damage: 26, range: 1.93,
    stun: 32/60, stop: 7/60, push: 6, chip: 12 },
}

export const punchReach=MOVES.punch.range+ATTACK_ADVANCE*MOVES.punch.windup
type Command = Attack | 'jump' | 'roll'
function isAttack(action: Fighter['action']): action is Attack {
  return action === 'punch' || action === 'kick' || action === 'back' || action === 'fly' || action === 'burst'
}

function fighter(i: Seat, wins = 0): Fighter {
  return {
    x: i ? 1.35 : -1.35, y: 0, z: 0, vx: 0, vy: 0, vz: 0, facing: i ? -1 : 1, yaw: i ? Math.PI : 0,
    hp: 100, energy: 0, wins, action: 'idle', elapsed: 0, duration: 0, limb: 0, combo: 0,
  }
}

// Transient controller state stays out of network snapshots.
class Controller {
  pending?: Command
  limb:Seat|null = null
  rollX = 0
  rollZ = 0
  buffer = 0
  airborne = false
  airStrike = false
  connected = false
  nextLimb: Seat = 0
  chain = 0
  guardLock = 0
  guardHeld = false
  guardCooldown = 0
  perfectWindow = 0
  counterWindow = 0
  counterPunch = false
  punchPace=ATTACK_ADVANCE
  landLag = 0

  queue(input: Input, f: Fighter) {
    let cmd: Command | undefined
    if (input.burst && f.energy >= 100) cmd = 'burst'
    else if (input.roll) cmd = 'roll'
    // Fly also auto-leaps from the ground, and jump + kick pressed together
    // becomes a flying kick. A kick in mid-air is always the diving variant.
    else if (input.fly || (input.jump && input.kick)) cmd = 'fly'
    else if (input.jump) cmd = 'jump'
    else if (input.backKick) cmd = 'back'
    else if (input.kick) cmd = f.y > .02 ? 'fly' : 'kick'
    else if (input.punch) cmd = 'punch'
    if (!cmd) return
    this.pending = cmd
    this.limb = input.limb
    this.buffer = input.assist || input.limb!==null ? 17 : 10
  }
}

function aim(f:Fighter,target:Fighter) {
  const dx=target.x-f.x, dz=target.z-f.z
  if(dx)f.facing=dx>0?1:-1
  // Commit to a line of attack. An opponent can step outside its cone.
  if(isAttack(f.action)&&f.elapsed < MOVES[f.action].windup+MOVES[f.action].active)return
  if(f.action!=='roll' && Math.hypot(dx,dz)>.001) f.yaw=Math.atan2(-dz||0,dx)
}
const forward=(yaw:number)=>{
  const x=Math.cos(yaw),z=-Math.sin(yaw)
  return { x:Math.abs(x)<1e-8?0:x, z:Math.abs(z)<1e-8?0:z }
}

function enter(f: Fighter, action: Fighter['action'], duration = 0) {
  if (action === f.action && !duration) return
  f.action = action
  f.elapsed = 0
  f.duration = duration
}

export class Combat {
  readonly state: Match = {
    fighters: [fighter(0), fighter(1)], phase: 'intro', elapsed: 0, clock: ROUND_SECONDS,
    round: 1, winner: null, freeze: 0,
  }
  private controls: Pair<Controller> = [new Controller(), new Controller()]
  private readonly cpu?: Opponent
  get incoming(){return this.cpu?.incoming}
  private readonly physics: Physics

  constructor(difficulty: Difficulty | null = null, seed = Math.floor(Math.random() * 2 ** 32), readonly roam=false) {
    if(roam) {
      this.state.phase='fight'
      const [player,target]=this.state.fighters
      Object.assign(player,{x:0,yaw:Math.PI/2,energy:100})
      Object.assign(target,BAGS[0])
    } else if (difficulty) this.cpu = new Opponent(difficulty, seed)
    this.physics = new Physics(roam)
    this.physics.reset(this.state.fighters)
  }

  step(inputs: Pair<Input>, mirror=false,heading?:number): FightEvent[] {
    const s = this.state
    const events: FightEvent[] = []
    if (s.phase === 'over') return events
    if (s.phase !== 'fight') {
      if (s.phase === 'intro' && !s.elapsed) events.push({ type: 'ready', seat: 0 })
      s.elapsed = advance(s.elapsed)
      for (const f of s.fighters) f.elapsed = advance(f.elapsed)
      if (s.phase === 'intro' && s.elapsed >= INTRO_SECONDS) {
        s.phase = 'fight'
        s.elapsed = 0
        events.push({ type: 'fight', seat: 0 })
      } else if (s.phase === 'roundOver' && s.elapsed >= ROUND_OVER_SECONDS) {
        s.elapsed = 0
        if (s.winner !== null && s.fighters[s.winner].wins === 2) {
          s.phase = 'over'
          events.push({ type: 'end', seat: s.winner })
        } else {
          for (const i of seats) {
            Object.assign(s.fighters[i], fighter(i, s.fighters[i].wins))
            this.controls[i] = new Controller()
          }
          this.cpu?.reset()
          this.physics.reset(s.fighters)
          s.phase = 'intro'
          s.round++
          s.clock = ROUND_SECONDS
          s.winner = null
        }
      }
      return events
    }

    const [a, b] = s.fighters
    this.controls[0].queue(inputs[0], a)
    if(this.roam) {
      this.training(inputs[0],mirror,events,heading)
      return events
    }
    if (!this.cpu) this.controls[1].queue(inputs[1], b)
    if (s.freeze > 0) {
      s.freeze = (frames(s.freeze) - 1) / FPS
      return events
    }
    const p2 = this.cpu?.step(a, b) ?? inputs[1]
    if (this.cpu) this.controls[1].queue(p2, b)
    s.elapsed = advance(s.elapsed)
    s.clock = Math.max(0, frames(s.clock) - 1) / FPS
    aim(a,b)
    aim(b,a)
    const distance = Math.hypot(a.x-b.x,a.z-b.z)
    const air: [boolean, boolean] = [a.y > .0005, b.y > .0005]
    this.update(0, inputs[0], distance, events)
    this.update(1, p2, distance, events)
    this.physics.step(s.fighters)
    for (const i of seats) if (air[i] && s.fighters[i].y <= .0005) this.landed(i, events)
    aim(a,b)
    aim(b,a)

    // Snapshot both contacts before either hit can interrupt the other swing.
    const first = this.contact(0)
    const second = this.contact(1)
    if (first) this.strike(0, first, events)
    if (second) this.strike(1, second, events)
    if (first && second) a.combo = b.combo = 0
    const ko = a.hp === 0 || b.hp === 0
    if (ko || !s.clock) {
      s.phase = 'roundOver'
      s.elapsed = s.freeze = 0
      s.winner = a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1
      if (s.winner !== null) s.fighters[s.winner].wins++
      for (const i of seats) {
        const f = s.fighters[i]
        f.vx = f.vy = f.vz = f.y = 0
        enter(f, i === s.winner ? 'win' : f.hp === 0 ? 'down' : 'idle')
      }
      this.physics.reset(s.fighters)
      events.push({ type: ko ? 'ko' : 'timeout', seat: s.winner ?? 0 })
    }
    return events
  }

  /** Untimed movement and pose practice, with four strike targets outside the ropes. */
  private training(input:Input,mirror:boolean,events:FightEvent[],heading?:number) {
    const s=this.state, [a,b]=s.fighters
    s.elapsed=advance(s.elapsed)
    if(heading!==undefined)a.yaw=heading
    else if(!mirror && !isAttack(a.action) && a.action!=='roll' && Math.hypot(input.move,input.depth)>.01){
      const bearing=Math.atan2(-input.depth,input.move)
      a.yaw=wrap(a.yaw+clamp(wrap(bearing-a.yaw),.31))
    }
    a.energy=100
    const air = a.y > .0005
    this.update(0,input,0,events)
    this.physics.step(s.fighters)
    if(air && a.y <= .0005) this.landed(0,events)
    for(const bag of BAGS) {
      if(Math.hypot(a.x-bag.x,a.z-bag.z)>2.2)continue
      Object.assign(b,bag)
      const attack=this.contact(0)
      if(attack){
        this.controls[0].connected=true
        a.combo++
        events.push({type:'hit',seat:0,attack})
      }
    }
  }

  /** Resolve landing after the physics step: cancel air actions and apply recovery. */
  private landed(i: Seat, events: FightEvent[]) {
    const f = this.state.fighters[i], c = this.controls[i]
    const was = f.action
    c.airborne = false
    c.airStrike = false
    if (was === 'fly') {
      enter(f, 'idle')
      c.landLag = LAND_LAG
    } else if (was === 'jump') {
      enter(f, 'idle')
    }
    events.push({ type: 'land', seat: i })
  }

  private update(i: Seat, input: Input, distance: number, events: FightEvent[]) {
    const f = this.state.fighters[i]
    const c = this.controls[i]
    if (c.chain && --c.chain === 0) f.combo = 0
    if (c.guardLock) c.guardLock--
    if (c.landLag) c.landLag--
    f.elapsed = advance(f.elapsed)
    if (f.duration && f.elapsed >= f.duration) enter(f, 'idle')
    const grounded = !c.airborne && f.y <= .0005
    // After contact, link one opposite-hand cross or return to guard.
    // A whiff still pays full recovery, as does the second punch.
    if(grounded&&f.action==='punch'&&c.connected&&frames(f.elapsed)>=12){
      const cross=f.combo===1&&c.pending==='punch'&&c.limb!==null&&c.limb!==f.limb
      if(cross||input.guard&&!c.pending)enter(f,'idle')
    }
    const free = !f.duration || f.action === 'jump'
    if(c.guardCooldown)c.guardCooldown--
    if(c.perfectWindow)c.perfectWindow--
    if(c.counterWindow)c.counterWindow--
    if(input.guard&&!c.guardHeld&&grounded&&free&&!c.guardLock&&!c.guardCooldown){
      c.perfectWindow=6
      c.guardCooldown=24
    }
    if(!input.guard)c.perfectWindow=0
    c.guardHeld=input.guard
    const x = Number.isFinite(input.move) ? clamp(input.move, 1) : 0
    const z = Number.isFinite(input.depth) ? clamp(input.depth, 1) : 0
    const magnitude = Math.max(1,Math.hypot(x,z))
    const move=x/magnitude, depth=z/magnitude
    const dir=forward(f.yaw)
    const assist = !this.roam && input.assist && !move && !depth && !input.guard && grounded
    const cmd = c.landLag > 0 ? undefined : c.pending
    if (c.buffer && --c.buffer === 0) c.pending = undefined
    if (free && !c.guardLock && cmd) {
      if (isAttack(cmd)) {
        // Let a slightly early tracked strike finish closing the last few cm.
        const closing = assist && distance > MOVES[cmd].range - .08 && c.buffer > 0
        const barred = !grounded && (c.airStrike || cmd === 'burst' || cmd === 'back')
        if (!closing && !barred) {
          c.pending = undefined
          c.connected = false
          c.counterPunch=cmd==='punch'&&c.counterWindow>0
          c.counterWindow=c.perfectWindow=0
          // Keyboard back kicks default to the rear leg; a tracked kick keeps
          // whichever limb the player actually threw.
          f.limb = c.limb ?? (cmd === 'back' ? 1 : c.nextLimb)
          if (cmd !== 'back') c.nextLimb = other(f.limb)
          if (cmd === 'burst') f.energy = 0
          if (cmd === 'fly') {
            // Launch from the floor or redirect a jump into a diving kick.
            if (grounded) {
              c.airborne = true
              f.vy = JUMP_SPEED * .94
              events.push({ type: 'jump', seat: i })
            } else {
              f.vy = Math.min(f.vy, 1.6)
            }
            c.airStrike = true
            const steering = move !== 0 || depth !== 0
            const ax = steering ? move : dir.x, az = steering ? depth : dir.z
            const length = Math.hypot(ax, az) || 1
            f.vx = ax / length * FLY_SPEED
            f.vz = az / length * FLY_SPEED
            if (move || depth) f.yaw = Math.atan2(-az, ax)
          }
          // Any strike started off the floor spends the jump's one air attack.
          if (!grounded) c.airStrike = true
          enter(f, cmd, MOVES[cmd].duration)
          if(cmd==='punch'){
            if(c.limb!==null)f.elapsed=JAB_LEAD/FPS
            c.punchPace=ATTACK_ADVANCE*MOVES.punch.windup/(MOVES.punch.windup-f.elapsed)
          }
          events.push({ type: 'swing', seat: i, attack: cmd })
        }
      } else if (grounded && (cmd === 'jump' || cmd === 'roll')) {
        c.pending = undefined
        if (cmd === 'jump') {
          c.airborne = true
          c.airStrike = false
          f.vy = JUMP_SPEED
          if (move || depth) {
            const launch = MOVE_SPEED * 1.15
            f.vx = move * launch
            f.vz = depth * launch
          }
          enter(f, cmd, 0)
        } else {
          c.rollX = move
          c.rollZ = depth
          enter(f, cmd, ROLL / FPS)
        }
        events.push({ type: cmd, seat: i })
      }
    }

    if (f.action === 'hit') {
      const drag = c.airborne ? .985 : .87
      f.vx *= drag
      f.vz *= drag
    } else if (c.airborne) {
      // Momentum is kept in the air; stick input adds a bounded steering force.
      if (move || depth) {
        const drive = (f.action === 'fly' ? 5.5 : 11) / FPS
        f.vx += move * drive
        f.vz += depth * drive
      }
      const cap = f.action === 'fly' ? FLY_SPEED : MOVE_SPEED * 1.15
      const speed = Math.hypot(f.vx, f.vz)
      if (speed > cap) { f.vx *= cap / speed; f.vz *= cap / speed }
      if (!f.duration) enter(f, 'jump', 0)
    } else if (f.action === 'roll') {
      const pace=ROLL_SPEED*Math.sin(Math.PI*f.elapsed/f.duration)
      f.vx=c.rollX*pace
      f.vz=c.rollZ*pace
    } else if (isAttack(f.action)) {
      const step = f.action === 'burst' ? BURST_ADVANCE : f.action === 'back' ? BACK_KICK_ADVANCE : ATTACK_ADVANCE
      // Keep the same total punch step across webcam and button inputs.
      const pace=f.action==='punch'?c.punchPace:step
      const advance = !this.roam && f.elapsed < MOVES[f.action].windup ? pace : 0
      f.vx = dir.x*advance
      f.vz = dir.z*advance
      if(this.roam){f.vx=move*MOVE_SPEED;f.vz=depth*MOVE_SPEED}
    } else if (input.guard || c.guardLock) {
      enter(f, 'guard')
      const speed=this.roam?MOVE_SPEED:GUARD_SPEED
      f.vx = c.guardLock ? f.vx * .77 : move * speed
      f.vz = c.guardLock ? f.vz * .77 : depth * speed
    } else {
      const approach=assist && distance>.96 ? Math.min(MOVE_SPEED,(distance-.96)*FPS):0
      const scale = c.landLag > 0 ? .35 : 1
      f.vx = approach ? dir.x*approach : move * MOVE_SPEED * scale
      f.vz = approach ? dir.z*approach : depth * MOVE_SPEED * scale
      enter(f, f.vx || f.vz ? 'walk' : 'idle')
    }
    f.vx ||= 0
    f.vz ||= 0
  }

  private contact(i: Seat): Attack | undefined {
    const f = this.state.fighters[i]
    const target = this.state.fighters[other(i)]
    if (!isAttack(f.action) || this.controls[i].connected) return
    const m = MOVES[f.action]
    const age = frames(f.elapsed) - frames(m.windup)
    if (age < 0 || age >= frames(m.active)) return
    if (target.action === 'roll' && frames(target.elapsed) >= 2 && frames(target.elapsed) < 22) return
    const dx=target.x-f.x,dz=target.z-f.z,r=Math.hypot(dx,dz)
    if (r > m.range+(this.controls[i].counterPunch?.5:0)) return
    const dir=forward(f.yaw)
    const cone=f.action==='burst'?.35:f.action==='fly'?.74:f.action==='back'?.8:f.action==='kick'?.78:.84
    if (dx*dir.x+dz*dir.z < cone*r)return
    const height = target.y - f.y
    const ceil = f.action === 'fly' ? 1.75 : f.action === 'burst' ? 1.3 : .88
    const floor = f.action === 'fly' ? -1.9 : (f.action === 'kick' || f.action === 'back') ? -1.3 : -.8
    if (height > ceil || height < floor) return
    return f.action
  }

  private charge(i: Seat, amount: number, events: FightEvent[]) {
    const f = this.state.fighters[i]
    if (f.energy >= 100) return
    f.energy = Math.min(100, f.energy + amount)
    if (f.energy === 100) events.push({ type: 'charged', seat: i })
  }

  private strike(i: Seat, attack: Attack, events: FightEvent[]) {
    const j = other(i)
    const f = this.state.fighters[i]
    const t = this.state.fighters[j]
    const m = MOVES[attack]
    const block = t.action === 'guard'
    this.controls[i].connected = true
    const defender=this.controls[j]
    if(block&&defender.perfectWindow&&attack!=='burst'&&attack!=='fly'){
      defender.perfectWindow=0
      defender.counterWindow=31
      defender.guardLock=0
      f.combo=0
      enter(f,'hit',23/FPS)
      f.vx=f.vz=0
      this.state.freeze=6/FPS
      events.push({type:'block',seat:i,attack,damage:0,technique:'perfect'})
      this.charge(j,20,events)
      return
    }
    const counter=!block&&attack==='punch'&&this.controls[i].counterPunch
    const damage = Math.min(t.hp, block ? m.chip : m.damage+(counter?6:0))
    t.hp -= damage
    const force=m.push*(block?.6:1)
    const dir=forward(f.yaw)
    t.vx=dir.x*force
    t.vz=dir.z*force
    if (attack === 'fly') {
      // A clean flying kick launches the target and rebounds the attacker.
      if (block) {
        f.vx = -dir.x * 2.6; f.vz = -dir.z * 2.6; f.vy = Math.min(f.vy, 1.2)
      } else {
        // An airborne target near the apex has little launch height left.
        const launch=Math.sqrt(2*GRAVITY*Math.max(0,1.6-t.y))
        t.vy = Math.min(launch,Math.max(t.vy,3.8))
        const tc = this.controls[j]
        tc.airborne = true
        tc.airStrike = true
        f.vx = -dir.x * 1.7; f.vz = -dir.z * 1.7; f.vy = Math.min(f.vy, 1.4)
      }
    }
    if (block) {
      this.controls[j].guardLock = attack === 'burst' ? 17 : attack === 'back' ? 13 : 7
      f.combo = 0
    } else {
      defender.counterWindow=0
      enter(t, 'hit', m.stun)
      t.combo = 0
      f.combo++
      this.controls[i].chain = 56
    }
    this.state.freeze = Math.max(this.state.freeze, block ? 2 / FPS : m.stop)
    events.push({ type: block ? 'block' : 'hit', seat: i, attack, damage, ...(counter?{technique:'counter' as const}:{}) })
    if (attack !== 'burst') this.charge(i, block ? 10 : m.damage + 9, events)
    this.charge(j, block ? 5 : damage, events)
  }
}

const tuning = {
  easy:   { delay: 19, interval: 21, defend: .18, attack: .43, speed: .6, prepare:20 },
  normal: { delay: 10, interval: 11, defend: .62, attack: .78, speed: .84, prepare:7 },
  hard:   { delay: 6, interval: 7, defend: .83, attack: .92, speed: 1, prepare:3 },
}

interface Observation {
  gap: number
  x: number
  z: number
  threat: boolean
  guarding: boolean
}

class Opponent {
  private readonly config: typeof tuning[Difficulty]
  private history: Observation[] = []
  private wait = 0
  private held = neutral()
  private guardHold = 0
  private wasHit = false
  private plan?:Input
  private diving=false
  private prepare=0
  private opening=24
  get incoming():Attack|undefined{
    const p=this.plan
    return !p?undefined:this.diving||p.fly?'fly':p.backKick?'back':p.burst?'burst':p.kick?'kick':'punch'
  }

  constructor(level: Difficulty, private seed: number) {
    this.config = tuning[level]
  }

  reset() {
    this.history = []
    this.wait = 0
    this.held = neutral()
    this.guardHold = 0
    this.wasHit = false
    this.plan=undefined
    this.opening=24
  }

  private random() {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return this.seed / 2 ** 32
  }

  /** Hold guard, drifting a little away from the incoming line. */
  private brace(nx: number, nz: number) {
    const input = neutral()
    input.guard = true
    input.move = -nx * .35
    input.depth = -nz * .35
    return input
  }

  step(enemy: Fighter, self: Fighter): Input {
    if(this.opening>0){this.opening--;return neutral()}
    if(this.plan){
      if(self.action==='hit'||(this.diving&&self.action!=='jump')){
        this.plan=undefined
        this.wait=0
      }else{
        if(--this.prepare>0)return neutral()
        const strike=this.plan
        this.plan=undefined
        return strike
      }
    }
    const input=this.decide(enemy,self)
    // A kick requested during a jump becomes a dive in Controller.queue.
    // Give it the same warning as a ground launch and cancel it on landing.
    const diving=self.action==='jump'&&input.kick
    if(diving||(!self.duration&&self.y===0&&(input.punch||input.kick||input.backKick||input.fly||input.burst))){
      this.diving=diving
      this.plan=input
      this.prepare=this.config.prepare
      return neutral()
    }
    return input
  }
  private decide(enemy: Fighter, self: Fighter): Input {
    const cfg = this.config
    const x=enemy.x-self.x,z=enemy.z-self.z
    const gap=Math.hypot(x,z)
    const nx=x/(gap||1), nz=z/(gap||1)
    // A flying kick crosses the ring in a few frames, faster than the delayed
    // observation queue turns over, so it is read on its launch tick instead.
    if (this.guardHold > 0) {
      this.guardHold--
      if (!this.guardHold) this.wait = 0
      return this.brace(nx, nz)
    }
    if (enemy.action === 'fly' && enemy.elapsed < 1 / 120 && gap < 4.5) {
      if (this.random() < cfg.defend) {
        if (this.random() < .3) {
          // Roll off the dive line (plain roll input with no direction would
          // work too, but lateral travel also creates punish distance).
          const side = this.random() < .5 ? 1 : -1
          const input = neutral()
          input.roll = true
          input.move = -nz * side
          input.depth = nx * side
          return input
        }
        this.guardHold = 22
        return this.brace(nx, nz)
      }
    }
    // Recovering from a hit: guard or roll straight away instead of waiting for
    // the decision interval, which would let a fast string stun-lock the AI.
    const recovering = this.wasHit && self.action !== 'hit'
    this.wasHit = self.action === 'hit'
    if (recovering) {
      this.wait = 0
      if (this.random() < cfg.defend * .85) {
        if (gap < 2 && this.random() < .25) {
          const side = this.random() < .5 ? 1 : -1
          const input = neutral()
          input.roll = true
          input.move = -nz * side
          input.depth = nx * side
          return input
        }
        this.guardHold = 12 + Math.floor(this.random() * 7)
        return this.brace(nx, nz)
      }
    }
    this.history.push({
      gap, x, z,
      threat: isAttack(enemy.action) && enemy.elapsed < MOVES[enemy.action].windup + MOVES[enemy.action].active,
      guarding: enemy.action === 'guard',
    })
    if (this.history.length <= cfg.delay) return this.held
    const seen = this.history.shift()!
    if (this.wait-- > 0) {
      // Use live distance only to brake. The delayed decision still selects
      // the attack, but a previous walk cannot bulldoze through the player.
      if(gap<1.12&&this.held.move*nx+this.held.depth*nz>0)return neutral()
      return this.held
    }
    this.wait = cfg.interval - 1
    const input = neutral()
    this.held = neutral()
    const d = seen.gap
    const walk=(direction:number,flank=0)=>{
      const pace=cfg.speed/((d||1)*Math.max(1,Math.hypot(direction,flank)))
      this.held.move=input.move=(seen.x*direction-seen.z*flank)*pace
      this.held.depth=input.depth=(seen.z*direction+seen.x*flank)*pace
    }
    if (self.duration && self.duration - self.elapsed > .1 && self.action !== 'jump' && self.action !== 'fly') return input
    if (self.duration && self.action === 'fly') return input
    if (seen.threat && d < 2.2 && this.random() < cfg.defend) {
      if (this.random() < .23) input.roll = true
      else {
        this.held.guard = input.guard = true
        this.wait = Math.max(14, this.wait)
      }
    } else if (self.y > .04 && d < 2.7 && this.random() < cfg.attack * .9) {
      // Mid-air kick becomes a diving flying kick.
      input.kick = true
    } else if (self.y <= .04 && d > 1.4 && d < 3.1 && this.random() < cfg.attack * .17) {
      input.fly = true
    } else if (d > 1.45 && !(d < 2.1 && self.energy === 100)) {
      walk(1, d>1.85 ? Math.sin(this.seed*.002)*.42 : 0)
      if (d < 2.5 && this.random() < .08) input.jump = true
    } else if (this.random() < cfg.attack) {
      if (self.energy === 100 && self.y === 0) input.burst = true
      else if (self.y < .04 && d < 1.75 && (seen.guarding ? this.random() < .35 : this.random() < .1)) input.backKick = true
      else if (seen.guarding || d > 1.1 || this.random() < .38) input.kick = true
      else input.punch = true
    } else if (this.random() < .5) {
      this.held.guard = input.guard = true
    } else {
      walk(-.6,Math.sin(this.seed)*.68)
    }
    return input
  }
}
