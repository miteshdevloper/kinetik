export type Runs = 0 | 1 | 2 | 3 | 4 | 6
export type Grip = 'right' | 'both'
export type View = 'first' | 'third'
/** aim is a world-space angle in radians. It is intentionally not clamped to
 * the usual cricket cone: a player can turn and hit anywhere around them. */
export type Swing = { power: number; aim: number; delay: number }
export type Point = { x: number; y: number; z: number }
export type Delivery = {
  speed: number
  line: number
  height: number
  bounce: number
  target: number
}
export type Shot = {
  runs: Runs
  timing: 'Perfect' | 'On time' | 'Early' | 'Late' | 'Too early' | 'Too late' | 'No swing'
  angle: number
  distance: number
  field?: { index:number; at:number; point:Point; caught:boolean; original:Runs }
}
export type CricketCue = 'bounce' | 'wicket' | 'hit' | 'four' | 'six' | 'entrance' | 'stride' | 'replay' | 'won'
export const BALLS = 6
export const CONTACT_Z = -.97
export const RELEASE_Z = CONTACT_Z - 18
export const WICKET_Z = 1.25
export const MID_PITCH = WICKET_Z - 10.11
export const BOUNDARY = 48
export const WINDOW = .205
export const LEAD = .12
// Maximum accepted camera age plus half a sample interval at ~8 Hz.
// Only the wait for a result is extended. grade() still uses WINDOW.
export const MAX_FRAME_MS = 260
export const MAX_MIDPOINT_MS = 65
const cameraDelay = (MAX_FRAME_MS + MAX_MIDPOINT_MS) / 1000
const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

export const fielders = [
  {name:'Vega',x:-6.2,z:-8.75}, {name:'Bolt',x:8.25,z:-10},
  {name:'Nova',x:-8.6,z:-20}, {name:'Echo',x:9.2,z:-21},
  {name:'Atlas',x:-12,z:13}, {name:'Sol',x:15,z:11},
  {name:'Flint',x:-29,z:-26}, {name:'Jet',x:33,z:-18}, {name:'Rune',x:3.8,z:-48},
]
const replayStart = 2.05
const replaySpeed = .55

/** The green band spans the timing for a full-power boundary. Preserve its
 * width across delivery speeds, including the delayed half of the window. */
export function timingMarker(error: number, target: number) {
  if (error < -WINDOW) return .52 * clamp((target + error) / (target - WINDOW))
  return .76 + .24 * clamp(error / WINDOW, -1)
}

/** Open with a readable medium ball, then mix slower balls and express pace.
 * The six speed bands do not overlap, even with a constant test RNG. */
export function deliveries(random: () => number): Delivery[] {
  const bands = [62, 86, 98, 110, 122]
  for (let i = bands.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1))
    ;[bands[i], bands[k]] = [bands[k], bands[i]]
  }
  return [74, ...bands].map(base => {
    const speed = base + Math.floor(random() * 11)
    const target = (CONTACT_Z - RELEASE_Z) * 3.6 / speed
    const length = .59 + random() * .13
    return {
      speed, target, bounce: target * length,
      line: (random() - .5) * .25,
      height: .53 + (.66 - length) * 1.65,
    }
  })
}

/** Timing is measured at the start of the stroke. A slower stroke can still
 * find a gap, but a six needs good timing and a committed swing. */
export function grade(error: number, swing: Swing | null): Shot {
  if (!swing || Math.abs(error) > WINDOW) return {
    runs: 0, timing: !swing ? 'No swing' : error < 0 ? 'Too early' : 'Too late',
    angle: 0, distance: 0,
  }
  const power = clamp(swing.power)
  const accuracy = 1 - Math.abs(error) / WINDOW
  const quality = accuracy * (.57 + .43 * power)
  const runs = quality >= .81 ? 6 : quality >= .6 ? 4 : quality >= .41 ? 3 : quality >= .2 ? 2 : 1
  const timing = accuracy >= .81 ? 'Perfect' : accuracy >= .58 ? 'On time' : error < 0 ? 'Early' : 'Late'
  const bearing = error * 3.7 + swing.aim
  const angle = Math.atan2(Math.sin(bearing),Math.cos(bearing))
  const distance = [9, 19, 30, 54, 0, 62][runs - 1] + 6 * quality
  return { runs, timing, angle, distance }
}

/** All times are simulation seconds relative to release. Sampling the paths
 * analytically keeps even the quickest delivery hittable between frames. */
export class SuperOver {
  readonly balls: Delivery[]
  readonly shots: Shot[] = []
  time = -2.35
  finished = false
  private swungAt = -Infinity
  private inputAt = -Infinity
  private decision: Shot | null = null
  private impact = Infinity
  private resolvedAt = Infinity
  private bounced = false

  constructor(random = Math.random,readonly overs=1,readonly target=0) {
    this.balls=Array.from({length:overs},()=>deliveries(random)).flat()
  }

  get walkIn(){return this.time < -2.35}
  get running(){return !!this.result?.runs && this.result.runs<4 && this.after>=.48 && !this.result.field}
  get won(){return this.target>0 && this.runs>=this.target}
  get over(){return Math.floor(this.index/BALLS)}
  get bouncePoint(){return this.incoming(this.delivery.bounce)}

  get runs() { return this.shots.reduce((n, s) => n + s.runs, 0) }
  get reviewing() { return this.resolvedAt !== Infinity }
  get index() { return this.shots.length - Number(this.reviewing) }
  get delivery() { return this.balls[this.index] }
  get result() { return this.reviewing ? this.shots[this.index] : null }
  get after() { return this.time - this.resolvedAt }
  get error() { return this.time - this.delivery.target }
  get swung() { return this.decision !== null }
  get swingTime() { return this.time - this.swungAt }
  get contactDelay() { return this.impact - this.swungAt }
  get contact() { return this.incoming(this.decision?.distance ? this.impact : this.delivery.target + LEAD) }
  get replay() { return this.result?.runs === 6 && this.after >= replayStart && !this.finished }
  get age() { return this.replay ? (this.after-replayStart)*replaySpeed : this.after }
  get cutaway() { return !!this.result?.field && this.after >= this.result.field.at*.55 }
  skipReplay() { if (this.replay) this.time = this.resolvedAt + 6 }
  get marker() {
    return timingMarker(this.swung ? this.inputAt - this.delivery.target : this.error, this.delivery.target)
  }

  /** Replay an interrupted, unscored ball at its original speed. */
  resetDelivery() {
    if (this.reviewing || this.finished) return
    this.time = -1.55
    this.decision = null
    this.bounced = false
    this.swungAt = -Infinity
    this.inputAt = -Infinity
    this.impact = Infinity
  }

  step(dt: number, swing: Swing | null = null, camera = false) {
    const cues: CricketCue[] = []
    if (this.finished) return cues
    this.time += dt
    if (this.reviewing) {
      const shot = this.result!
      if (shot.field && this.after-dt < shot.field.at && this.after >= shot.field.at && shot.field.caught) cues.push('wicket')
      if (this.after >= (shot.runs === 6 ? replayStart+1.88/replaySpeed : shot.field || shot.runs===4 || this.running ? 2.48 : 1.94)) {
        if (this.shots.length === this.balls.length || this.won) this.finished = true
        else {
          this.resolvedAt = Infinity
          this.resetDelivery()
        }
      }
      return cues
    }
    const ball = this.delivery
    if (!this.bounced && this.time >= ball.bounce) {
      this.bounced = true
      cues.push('bounce')
    }
    if (swing && !this.swung) {
      const inputAt = this.time - clamp(swing.delay, 0, camera ? cameraDelay : .13)
      this.swungAt = this.time
      // Practice swings during the bowler's run-up don't spend a shot.
      if (inputAt >= 0) {
        this.inputAt = inputAt
        this.decision = grade(inputAt - ball.target, swing)
        this.impact = this.decision.runs ? Math.max(this.time + .06, ball.target + LEAD) : this.time + LEAD
      } else this.impact = this.time + LEAD
    }
    const hit = !!this.decision?.runs
    // Leave room for an in-flight camera result to report a timely swing.
    const missAt = ball.target + WINDOW + (camera ? cameraDelay : 0)
    if (this.time >= (hit ? this.impact : missAt)) {
      const result = this.decision ?? grade(0, null)
      if (hit && result.runs !== 6) this.intercept(result)
      this.resolvedAt = hit ? this.impact : missAt
      this.shots.push(result)
      cues.push(!hit ? 'wicket' : result.runs === 6 ? 'six' : result.runs === 4 ? 'four' : 'hit')
      if (result.field?.caught && this.after>=result.field.at) cues.push('wicket')
    }
    return cues
  }

  /** A single bounce, then a short eased approach through the hitting zone. */
  incoming(time: number): Point {
    const d = this.delivery, t = Math.max(0, time)
    const u = clamp(t / d.bounce)
    const v = clamp((t - d.bounce) / (d.target + LEAD - d.bounce))
    const pace = t < d.bounce ? t / d.target :
      mix(d.bounce / d.target, 1, 1 - (1 - v) ** 1.45)
    const y = t < d.bounce ? .064 + 2.13 * (1 - u) + .84 * u * (1 - u) :
      .064 + (d.height - .064) * v + .61 * v * (1 - v)
    // Keep travelling through the crease while the last camera result is
    // in flight. A late stroke meets the ball closer to the batter.
    const late = Math.max(0, t - d.target - LEAD)
    return { x: mix(-.44, d.line, pace) + .16 * Math.sin(pace * Math.PI),
      y: y - late * late * 1.65, z: mix(RELEASE_Z, CONTACT_Z, pace) + late * 1.21 }
  }

  /** Fours skid over the rope; sixes clear it in flight. */
  position(time = this.replay ? this.resolvedAt+this.age : this.time): Point {
    const shot = this.result, age = time - this.resolvedAt
    if (!shot || age < 0) return this.incoming(time)
    const at = this.incoming(this.resolvedAt)
    if (!shot.distance) {
      const p = clamp(age / .12)
      return { x: at.x * (1 - p), y: at.y * (1 - clamp((age - .12) * 2.3) ** 2) + .06 * p,
        z: mix(at.z, WICKET_Z, p) - Math.max(0, age - .12) * .75 }
    }
    if (shot.field && age>=shot.field.at) return shot.field.point
    return this.flight(at,shot,age)
  }

  get destination() {
    return this.result?.field?.point ?? this.position(this.resolvedAt+2)
  }

  // Project each defender onto the shot line, then invert p*(2-p) to
  // find when the ball gets there. No dependence on display frame rate.
  private intercept(shot:Shot) {
    const start=this.contact, dx=Math.sin(shot.angle), dz=-Math.cos(shot.angle)
    for (const [index,f] of fielders.entries()) {
      const along=(f.x-start.x)*dx+(f.z-start.z)*dz
      if (along<=0 || along>shot.distance) continue
      const at=1.6*(1-Math.sqrt(1-along/shot.distance))
      if (shot.field && at>=shot.field.at) continue
      const point=this.flight(start,shot,at)
      const reach=.52+Math.max(0,at-.12)*4.5
      if (point.y>2.05 || Math.hypot(f.x-point.x,f.z-point.z)>reach) continue
      shot.field={index,at,point,caught:at<1.6*.36,original:shot.runs}
    }
    if (shot.field) shot.runs=shot.field.caught ? 0 : shot.runs===1 || shot.field.at<.95 ? 1 : 2
  }

  defender(index:number) {
    const f=fielders[index], play=this.result?.field
    if (!play || play.index!==index) return f
    const u=clamp(this.age/play.at)
    return {name:f.name,x:mix(f.x,play.point.x,u),z:mix(f.z,play.point.z,u)}
  }

  private flight(at:Point,shot:Shot,age:number):Point {
    const runs=shot.field?.original ?? shot.runs
    const six = runs === 6
    const p = clamp(age / (six ? 1.88 : 1.6))
    const distance = shot.distance * (six ? p : p * (2 - p))
    const loft = six ? 14.5 : runs === 4 ? 2.15 : .48 + runs * .28
    const air = p / (six ? 1 : .36)
    const y = air < 1 ? mix(at.y, .065, air) + 4 * loft * air * (1 - air) :
      .065 + Math.abs(Math.sin((air - 1) * 6)) * (1 - p) ** 2 * loft * .5
    return { x: at.x + Math.sin(shot.angle) * distance, y, z: at.z - Math.cos(shot.angle) * distance }
  }
}
