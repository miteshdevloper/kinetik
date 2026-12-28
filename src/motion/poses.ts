import { neutral, type Body, type Joint, type Seat } from '../contracts.ts'
import { Footwork, hipsVisible } from './footwork.ts'

export type Pose = { screen: Joint[]; world: Joint[] }
type Impulse = 'punch' | 'kick' | 'backKick' | 'fly' | 'burst' | 'jump' | 'roll'
const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(x, max))
const mid = (p: Joint[], i: number, axis: 'x' | 'y') => (p[i][axis] + p[i + 1][axis]) / 2
const center = (p: Joint[]) => hipsVisible(p)
  ? mid(p, 11, 'x') * .6 + mid(p, 23, 'x') * .4 : mid(p, 11, 'x')
const valid = (p: Joint[]) => p.length === 33 && p.every(j =>
  [j.x, j.y, j.z, j.visibility].every(Number.isFinite))
const legVisible = (j: Joint) => j.visibility>=.6 && j.x>0 && j.x<1 && j.y>0 && j.y<1
const turnAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** Duration of the mirrored somersault animation. */
export const FLIP_MS = 640

/**
 * One Euro filter. The cutoff rises with angular speed, so a resting joint is
 * smooth while a fast arm, leg or torso swing passes through almost instantly.
 */
class Follow {
  private value = 0
  private raw = 0
  private speed = 0
  private ready = false
  constructor(private min: number, private beta: number) {}
  reset() { this.ready = false; this.speed = this.value = this.raw = 0 }
  push(x: number, dt: number) {
    if (!this.ready) {
      this.ready = true
      this.raw = this.value = x
      return x
    }
    const dx = (x - this.raw) / dt
    // Smooth the derivative so one noisy sample cannot open the gate.
    const aSpeed = 1 / (1 + 1 / (2 * Math.PI * 1.4 * dt))
    this.speed += (dx - this.speed) * aSpeed
    this.raw = x
    const cutoff = this.min + this.beta * Math.abs(this.speed)
    const a = 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))
    this.value += (x - this.value) * a
    return this.value
  }
}

/** Per-axis adaptive filters for every landmark. Depth is damped a little more. */
class JointFollow {
  private axes: Follow[] = []
  constructor(private min: number, private beta: number, private depth: number, private sight: number) {}
  reset() { this.axes = [] }
  push(pose: Joint[], dt: number): Joint[] {
    if (this.axes.length !== pose.length * 4) this.axes = Array.from({ length: pose.length * 4 }, (_, k) =>
      k % 4 === 3 ? new Follow(this.sight, 0) : new Follow(this.min, k % 4 === 2 ? this.beta * this.depth : this.beta))
    return pose.map((j, i) => {
      const k = i * 4
      return {
        x: this.axes[k].push(j.x, dt),
        y: this.axes[k + 1].push(j.y, dt),
        z: this.axes[k + 2].push(j.z, dt),
        visibility: this.axes[k + 3].push(clamp(j.visibility), dt),
      }
    })
  }
}

function measure({ screen: p, world: w }: Pose, aspect: number, legRatio = 1) {
  const shoulder = mid(p, 11, 'y'), hip = mid(p, 23, 'y')
  const size = Math.max(.08, hip - shoulder, Math.abs(p[11].x - p[12].x) * aspect)
  // Shoulder width briefly collapses when the shoulders cross in a turn.
  // Keep leg measurements proportional to the torso throughout that turn.
  const trunk=Math.max(.06,hip-shoulder)
  const legSize=Math.max(.08,trunk*legRatio)
  // A half turn exchanges the screen sides of both arms. Measure extension
  // relative to the current shoulder line, including for a crossed guard.
  const orientation = Math.sign(p[11].x-p[12].x)
  const legs = hipsVisible(p)
  const arms = [0, 1].map(i => {
    const s = p[11 + i], e = p[13 + i], h = p[15 + i], k = p[25 + i]
    const hand = h.visibility > .46 && e.visibility > .4
    const ankle = p[27 + i]
    const y = (s.y - h.y) / size
    const side = (h.x - s.x) * aspect / size * (i ? -1 : 1) * orientation
    const depth = w[11 + i].z - w[15 + i].z
    return {
      high: hand && y > .41,
      up: hand && y > -.11 && h.y < e.y - .1 * size,
      across: hand && side < -.38 && y > -.38,
      side,
      lateral: side > .67,
      striking: hand && y > -.5 && y < .39 && side > -.65,
      reach: hand ? Math.max(.1, depth, side * .55, (s.z - h.z) * aspect / size * .42) : -1,
      kneeHeight: shoulder - k.y,
      footHeight: shoulder - ankle.y,
      knee: legs && k.visibility > .6 && k.y < 1.01
        ? (p[23 + i].y - k.y) / legSize : -2,
      foot: legs && k.visibility > .6 && ankle.visibility > .6 && ankle.y < 1.01
        ? (p[23 + i].y - ankle.y) / legSize : -3,
      heel: legs && ankle.visibility > .6 && ankle.y < 1.01
        ? w[23+i].z - w[27+i].z : null,
    }
  })
  // Prefer torso height to shoulder width for depth: turning sideways should
  // not look like a step away. Hip width contributes only when both hips show.
  const scale=legs?trunk*.85+Math.abs(p[23].x-p[24].x)*aspect*.25:trunk
  const hipX=legs?mid(p,23,'x'):mid(p,11,'x')
  const torso = torsoSize(p,w,aspect)
  return { shoulder, hip, size, scale, torso, hipX, x: center(p), lean: mid(p, 11, 'x') - mid(p, 23, 'x'),
    legs, arms, feet: Math.min(p[27].visibility, p[28].visibility) > .55
      && Math.max(p[27].y, p[28].y) < 1.02 ? Math.max(p[27].y,p[28].y) : null }
}

/** Screen height of an upright torso. Unlike shoulder width this changes
 * very little when the batter turns sideways, leans or lifts one shoulder. */
export function torsoSize(p: Joint[], w: Joint[], aspect: number) {
  const projected = Math.hypot((mid(p,11,'x')-mid(p,23,'x'))*aspect,mid(p,11,'y')-mid(p,23,'y'))
  const flat = Math.hypot(mid(w,11,'x')-mid(w,23,'x'),mid(w,11,'y')-mid(w,23,'y'))
  const depth = .5*(w[11].z+w[12].z-w[23].z-w[24].z)
  return Math.max(.07,projected*clamp(Math.hypot(flat,depth)/Math.max(.05,flat),1,1.35))
}
type Measurement = ReturnType<typeof measure>
type Point = Measurement & { time: number }
type LegReturn = { knee:number; foot:number; heel:number; needsFoot:boolean }

class Player {
  last = -Infinity
  x?: number
  private pose?: Pose
  private observation?: Pose
  private rest?: Measurement
  private legRatio = 1
  private history: Point[] = []
  private pending?: Impulse
  private limb:Seat|null=null
  private expires = 0
  private label = ''
  private cooldown = 0
  private raised = 0
  private special = false
  private dodge = false
  private jumping = false
  private jumpAt = -Infinity
  private flipAt = -Infinity
  private flipDir = 1
  private flipped = false
  /** Which shoulder leads while facing the camera, from calibration. */
  private facing = 1
  /** Time of the last reliable reversed shoulder line, in capture time. */
  private turnedAt = -Infinity
  private turnLift?: {time:number; side:Seat}
  private pitch?: number
  private spin = 0
  private vel?: { x: number; y: number; z: number }[]
  private screenFollow = new JointFollow(3.4, 14, .42, 9)
  private worldFollow = new JointFollow(2.4, 13, .55, 9)
  private extended = [false, false]
  private lifted: (LegReturn|null)[] = [null,null]
  private guard = false
  private steps = new Footwork()
  private sway = 0
  private rise = 0
  private lift = 0
  private riseVel = 0
  private liftVel = 0
  private swayVel = 0
  private hold = 220
  private missedAt=-Infinity
  private cadence=50
  miss(captured:number){
    this.missedAt=captured
    this.pending=undefined
    this.steps.stop()
  }
  private captured = -Infinity
  // Keep short-lived, unfiltered vertical measurements. A jump can peak
  // between display frames, before the smoothed skeleton catches up.
  private heights:{time:number,shoulder:number,hip:number|null}[]=[]

  update(raw: Pose, time: number, aspect: number, hold: number, captured: number, align: boolean) {
    const gap = time - this.last
    if (gap > 1200) Object.assign(this, new Player())
    // A late reply can raise the rolling interval. Use the deadline that
    // applied *before* it arrived, just as sample() did while waiting.
    const elapsed = captured - this.captured
    const discontinuity = gap > this.hold || elapsed > Math.max(this.hold, 330)
    this.cadence=(hold-40)/2
    this.hold = hold
    if (discontinuity) {
      this.steps = new Footwork()
      this.heights.length=0
      this.history = []
      this.raised = 0
      this.pending = undefined
      this.guard = false
      this.sway = this.rise = this.lift = 0
      this.riseVel = this.liftVel = this.swayVel = 0
      this.jumping = false
      this.jumpAt = -Infinity
      this.vel = undefined
      this.pitch = undefined
      this.spin = 0
      this.flipped = false
      this.turnedAt = this.flipAt = -Infinity
      this.turnLift = undefined
      this.label = ''
      this.extended.fill(false)
      this.lifted.fill(null)
      this.screenFollow.reset()
      this.worldFollow.reset()
    }
    const prev = discontinuity ? undefined : this.pose
    this.last = time
    this.captured = captured
    this.observation=raw
    const p=raw.screen
    const hips=hipsVisible(p)
    this.heights.push({time:captured,shoulder:mid(p,11,'y'),
      hip:Math.min(p[23].visibility,p[24].visibility)>.55?mid(p,23,'y'):null})
    while(this.heights.length>8||captured-this.heights[0].time>260)this.heights.shift()
    this.x = center(raw.screen)
    const dt = clamp(elapsed / 1000, .005, .16)
    // Centre the world skeleton on the pelvis before filtering so hip motion
    // never leaks into every joint.
    const [left, right] = raw.world.slice(23, 25)
    const centred = raw.world.map(j => ({
      x: j.x - (left.x + right.x) / 2,
      y: j.y - (left.y + right.y) / 2,
      z: j.z - (left.z + right.z) / 2,
      visibility: j.visibility,
    }))
    this.pose = {
      screen: this.screenFollow.push(raw.screen, dt),
      world: this.worldFollow.push(centred, dt),
    }
    // Estimate each joint's velocity so sample() can extrapolate through the
    // capture and inference latency, keeping fast dance moves tight to the body.
    if (prev) {
      const v = this.vel ??= this.pose.world.map(() => ({ x: 0, y: 0, z: 0 }))
      for (let i = 0; i < 33; i++) {
        const a = prev.world[i], b = this.pose.world[i]
        let vx = v[i].x + ((b.x - a.x) / dt - v[i].x) * .62
        let vy = v[i].y + ((b.y - a.y) / dt - v[i].y) * .62
        let vz = v[i].z + ((b.z - a.z) / dt - v[i].z) * .62
        const speed = Math.hypot(vx, vy, vz)
        if (speed > 10) { const k = 10 / speed; vx *= k; vy *= k; vz *= k }
        v[i].x = vx
        v[i].y = vy
        v[i].z = vz
      }
    } else this.vel = undefined
    const m = measure(this.pose, aspect, this.legRatio)
    const h = this.history
    h.push({ ...m, time: captured })
    // Use the captured shoulder line. Smoothing can delay or erase the
    // brief reversal at the peak of a turn, especially at 8–12 Hz.
    const shoulderX = raw.world[11].x - raw.world[12].x
    const shoulderZ = raw.world[11].z - raw.world[12].z
    const span = Math.hypot(shoulderX,shoulderZ)
    const facing = shoulderX*this.facing/Math.max(.1,span)
    const turning = !!this.rest && span>.15 && facing<.35
    this.steps.update(p,aspect,captured,hold,turning,align)
    if (!this.rest) {
      if (h.length < 5 || captured - h[0].time < 420) return
      const median = (key: 'x' | 'size' | 'lean' | 'hip' | 'shoulder' | 'scale' | 'hipX' | 'torso') =>
        h.map(v => v[key]).sort((a, b) => a - b)[Math.floor(h.length / 2)]
      this.rest = { ...m, x: median('x'), size: median('size'), lean: median('lean'),
        hip: median('hip'), shoulder: median('shoulder'), scale: median('scale'), hipX: median('hipX'), torso:median('torso') }
      this.facing = this.pose.world[11].x - this.pose.world[12].x < 0 ? -1 : 1
      if(this.rest.legs)this.legRatio=clamp(this.rest.size/Math.max(.08,this.rest.hip-this.rest.shoulder),1,1.6)
      this.history = [{...measure(this.pose,aspect,this.legRatio),time:captured}]
      this.special = m.arms.every(a => a.high)
      return
    }
    while (captured - h[0].time > 330) h.shift()
    const r = this.rest
    // A turn and a heel drive can land on different camera frames. Don't
    // treat a head-down or airborne rotation as a grounded turn.
    if (turning && facing<-.25 && hips && mid(p,23,'y')-mid(p,11,'y')>.35*r.size &&
        !this.jumping && captured-this.jumpAt>520) this.turnedAt=captured
    const turned=captured-this.turnedAt<=320
    const hipDx=(m.legs&&r.legs?r.hipX-m.hipX:r.x-m.x)*aspect/r.size
    const sway = clamp(-hipDx*3.1,-1,1)
    const lean = Math.abs((m.lean - r.lean) * aspect / r.size)
    const duck = (m.shoulder - r.shoulder) / r.size
    const rise = clamp(m.legs && r.legs ? (r.hip - m.hip) / r.size : -duck, -1, 1)
    const ratio = m.scale/r.scale-1
    // Discount apparent height changes from walking toward the lens. A
    // grounded squat or a raised knee should leave the support foot planted.
    const vertical=(rest:number,current:number)=>
      (rest-current+(rest-.5)*clamp(ratio,-.35,.35))/r.size
    // When the feet leave the camera frame the screen-space rise still tells
    // how high the body has lifted, so the avatar keeps following the hop.
    const lift=m.feet!==null&&r.feet!==null
      ?clamp(Math.min(vertical(r.feet,m.feet),vertical(r.hip,m.hip),vertical(r.shoulder,m.shoulder))-.035)
      :clamp(rise*.85)
    this.riseVel += ((rise - this.rise) / dt - this.riseVel) * .62
    this.liftVel += ((lift - this.lift) / dt - this.liftVel) * .62
    this.swayVel += ((sway - this.sway) / dt - this.swayVel) * .62
    this.sway = sway
    this.rise = rise
    this.lift = lift
    const bothHigh = m.arms.every(a => a.high)
    if (discontinuity && bothHigh) this.special = true
    const crossed = m.arms.every(a => a.across)
    this.guard = crossed || m.arms.every(a => a.up)
    if (!bothHigh) this.raised = 0
    else if (!this.raised) this.raised = time
    if (m.arms.every(a => !a.high)) this.special = false
    if (duck < .13 && lean < .14) this.dodge = false
    if (this.rise < .06) this.jumping = false
    // Track the torso's pitch in the world frame. Looking from the front, a
    // backflip swings the shoulders away from the camera (positive z) while a
    // frontflip brings them toward it. Unwrapping this angle follows a
    // somersault even when a 2D view of the body is foreshortened or inverted.
    const wj = this.pose.world
    const shZ = (wj[11].z + wj[12].z) / 2
    const shY = (wj[11].y + wj[12].y) / 2
    const pitch = Math.atan2(shZ, -shY)
    if (this.pitch !== undefined) {
      const delta = turnAngle(pitch - this.pitch)
      if (Math.abs(delta) < 2.4) this.spin += delta
    }
    this.pitch = pitch
    // A tucked somersault lifts the knees just like a flying kick. Once the
    // torso is clearly rotating through the air, that lift belongs to the flip.
    const rotating = (this.jumping || captured - this.jumpAt < 700) && Math.abs(this.spin) > .6
    const airborne = this.jumping || captured - this.jumpAt < 520
    let action: Impulse | undefined
    let side:Seat|null=null
    for (const [i, a] of m.arms.entries()) {
      const recent = h.map(v => v.arms[i])
      const visible = raw.screen[15+i].visibility >= .46 && raw.screen[13+i].visibility >= .4
      if (!visible || a.reach < 0 || turning || turned) {
        // Do not compare a newly reacquired wrist with a pre-occlusion low.
        for (const old of recent) old.reach = -1
      }
      const low = Math.min(...recent.map(v => v.reach).filter(v => v >= 0))
      const peak = Math.max(...recent.map(v => v.reach))
      const retract = this.extended[i] && a.reach >= 0 &&
        (a.reach < .32 || (a.reach < .4 && a.reach < peak - .17))
      if (retract) {
        this.extended[i] = false
        // A second punch needs extension after the retraction.
        for (const old of recent.slice(0, -1)) old.reach = -1
      }
      // Lifting both hands to the guard can briefly look like a depth jab.
      // Require asymmetric extension or a clear side strike in that stance.
      const symmetricGuard = this.guard && !a.lateral && Math.abs(a.reach - m.arms[1-i].reach) < .105
      // Depth can settle by several decimetres when the detector finds a
      // player again. A wrist already out to the side needs actual travel,
      // even if jitter takes it across the lateral threshold for one frame.
      const shifting=h.some(v=>Math.abs(v.hipX-m.hipX)*aspect>.2*r.size)
      const heldWide=(a.side>.5 && recent.every(v=>v.reach<0 || (v.side>.38 && a.side-v.side<.20))) ||
        (a.lateral && shifting && m.arms[1-i].lateral)
      if (!heldWide && !retract && !this.extended[i] && a.striking && !crossed && !symmetricGuard && visible &&
          (!m.arms[1 - i].high || a.reach > .49) &&
          a.reach > .405 && a.reach - low > .135) {
        this.extended[i] = true
        if(!action){action='punch';side=i as Seat}
      }
      const ankle=p[27+i],footVisible=legVisible(ankle)
      if(!hips || !legVisible(p[25+i]) || a.knee<=-2)continue
      const down=this.lifted[i]
      if(down){
        // A hidden ankle cannot end a heel drive. A knee-only kick can
        // still rearm with the feet outside the frame.
        if(down.needsFoot && (!footVisible || a.foot<=-3))continue
        if((a.heel??0)>=down.heel)continue
        // A fast turn can change stance between captures. If the original
        // stance was taller, a visible return level with the support foot
        // also counts. Check the raw ankles as well as the filtered pose.
        const support=m.arms[1-i],other=p[28-i]
        const level=footVisible && legVisible(other) && a.knee<-.3 &&
          a.foot> -3 && a.foot<-.7 && support.foot> -3 && support.foot<-.7 &&
          Math.max(Math.abs(ankle.y-other.y),Math.abs(a.footHeight-support.footHeight))<.08*r.size
        if(level || (a.knee<down.knee && a.foot<down.foot))this.lifted[i]=null
        continue
      }
      if(this.rise<=-.22)continue
      // Check travel relative to the shoulders too. A pelvis estimate
      // jumping down must not lift two stationary legs into a kick.
      const kneeLift = a.knee > -.42 ? recent.find(v => v.knee > -2 &&
        a.knee - v.knee > .23 && a.kneeHeight-v.kneeHeight>.09*r.size) : undefined
      const footLift = footVisible && a.foot > -.89 ? recent.find(v => v.foot > -3 &&
        a.foot - v.foot > .38 && a.footHeight-v.footHeight>.15*r.size) : undefined
      // A heel driven back towards the camera can travel a long way in Z
      // without crossing the normal high-kick line. Require an actual lift
      // as well as a change in hip-relative reach, on the same visible leg.
      const heel=a.heel
      const drive=turned && footVisible && heel!==null && heel>.26 ?
        recent.find(v=>v.heel!==null && heel-v.heel>.21 && v.foot>-3 &&
          a.foot-v.foot>.15 && a.footHeight-v.footHeight>.06*r.size) : undefined
      const start=drive??footLift??kneeLift
      if (start) {
        // A wide stance can put a planted foot above the standing threshold,
        // even if calibration was upright. Allow a return to the actual start
        // of this lift. The tolerances are smaller than the trigger distances.
        this.lifted[i]={
          knee:clamp(start.knee+.07,-.59,-.3),
          foot:clamp(start.foot+.08,-1.07,-.7),
          heel:clamp((start.heel??0)+.09,.19,.37),
          needsFoot:!!(drive||footLift),
        }
        // A knee or foot lift during a hop, or right after one, is a flying kick.
        // On the ground with the back turned it becomes a spinning back kick;
        // the tracked skeleton itself supplies the turn and the heel.
        if (!rotating) {
          if(turning && !turned && !airborne){
            // The knee can rise one observation before the shoulders reverse.
            // Wait only in the side-on part of a turn. Front kicks stay immediate.
            this.turnLift ??= {time:captured,side:i as Seat}
          }else{
            action = airborne ? 'fly' : turned ? 'backKick' : 'kick'
            side = i as Seat
          }
        }
      }
    }
    if(this.turnLift){
      const lift=this.turnLift, age=captured-lift.time
      if(airborne||rotating||age>280||!this.lifted[lift.side])this.turnLift=undefined
      else if(hips && p[25+lift.side].visibility>=.6 && (turned||!turning||age>=100)){
        action=turned?'backKick':'kick'
        side=lift.side
        this.turnLift=undefined
      }
    }
    // A hop no longer needs both feet in frame: rising hips and shoulders are
    // enough, which is what a real jump in front of a webcam usually shows.
    const hop = r.legs ? h.some(v => v.hip - m.hip > .085 * r.size) : true
    if (!turning && !turned && !this.jumping && this.rise > .13 && -duck > .08 && hop &&
        h.some(v => m.shoulder - v.shoulder > .07 * r.size || v.hip - m.hip > .10 * r.size)) {
      this.jumping = true
      this.jumpAt = captured
      // Lifting a knee as the hop begins is already a flying kick.
      action = action === 'kick' ? 'fly' : 'jump'
    }
    // A body on the ground that bends over is not flipping: clear the rotation
    // accumulator whenever there is no hop in progress.
    const airWindow = this.jumping || captured - this.jumpAt < 900
    if (!airWindow) { this.spin = 0; this.flipped = false }
    const rawShoulder = (raw.screen[11].y + raw.screen[12].y) / 2
    const rawHip = (raw.screen[23].y + raw.screen[24].y) / 2
    const upsideDown = Math.min(raw.screen[11].visibility, raw.screen[12].visibility,
      raw.screen[23].visibility, raw.screen[24].visibility) > .45 &&
      rawShoulder > rawHip + .04 * m.size
    let flipSide = 0
    if (!this.flipped && time - this.flipAt > 650) {
      if (airWindow && Math.abs(this.spin) > 1.2) {
        // About 69 degrees of committed rotation after takeoff: start the
        // somersault immediately rather than waiting for a lost inverted pose.
        this.flipped = true
        this.flipAt = time
        this.flipDir = this.spin >= 0 ? 1 : -1
        flipSide = this.flipDir
      } else if (airWindow && upsideDown && captured - this.jumpAt < 900) {
        // Safety net if depth collapses or the camera views the flip from the
        // side: shoulders below hips is roughly the midpoint of the somersault,
        // so start the animation already part-way through to land on time.
        this.flipped = true
        this.flipAt = time - FLIP_MS * .42
        this.flipDir = this.spin < -.35 ? -1 : 1
        flipSide = this.flipDir
      }
    }
    if (flipSide && !this.jumping && time >= this.cooldown) action ??= 'jump'
    const shoulderShift=Math.abs(mid(this.pose.screen,11,'x')-r.hipX-r.lean)*aspect/r.size
    if (!turning && !turned && !this.dodge && (duck > .245 || (hips && m.legs && r.legs && lean > .305 && shoulderShift>.13)) &&
        h.some(v => m.shoulder - v.shoulder > .13 * r.size ||
          Math.abs(m.lean - v.lean) * aspect > .17 * r.size)) {
      this.dodge = true
      action ??= 'roll'
    }
    if (bothHigh && !this.special && time - this.raised >= 110) {
      this.special = true
      action = 'burst'
    }
    // A quick one-two is two independent extensions. Same-hand strikes
    // still need a retraction and the full debounce interval.
    const cross=action==='punch'&&this.label==='punch'&&side!==this.limb&&time>=this.cooldown-65
    if (action && (time >= this.cooldown || action === 'burst'||cross)) {
      this.pending = action
      this.limb=action==='punch'||action==='kick'||action==='backKick'||action==='fly'?side:null
      const somersault = flipSide && (action === 'jump' || action === 'fly')
      this.label = somersault ? (flipSide < 0 ? 'frontflip' : 'backflip') : action === 'backKick' ? 'back kick' : action
      this.expires = time + 360
      // Keep the follow-up window short after a jump so the mid-air knee lift
      // can still land in time to become a diving flying kick.
      this.cooldown = time + (action === 'jump' ? 45 : action === 'punch' ? 150 : action === 'backKick' ? 380 : 250)
    }
    if (flipSide) {
      this.label = flipSide < 0 ? 'frontflip' : 'backflip'
      this.expires = Math.max(this.expires, time + 430)
    }
  }

  sample(time: number, fps: number, sensitivity:number) {
    const age = time - this.last
    const status = !this.pose ? 'searching' : age > this.hold ? 'lost' :
      this.rest ? 'tracked' : 'calibrating'
    const weight = clamp(1 - (age - this.hold + 80) / 350)
    const flipAge = time - this.flipAt
    const flipping = !!this.pose && flipAge >= 0 && flipAge < FLIP_MS
    // Keep a tiny signed value on the trigger frame so the rig starts turning
    // in the right direction immediately instead of waiting for the next pose.
    const flip = flipping ? this.flipDir * clamp(Math.max(1e-4, flipAge / FLIP_MS)) : 0
    // Extrapolate joints and body lift forward by the capture-to-now delay
    // (capped) so the avatar keeps up with fast swings and jumps instead of
    // trailing behind the inference pipeline.
    const lead = clamp((time - this.captured) / 1000, 0, .085)
    const rise = clamp(this.rise + this.riseVel * lead * .85, -1, 1)
    const lift = clamp(this.lift + this.liftVel * lead * .85, 0, 1)
    const sway = clamp(this.sway + this.swayVel * lead * .85, -1, 1)
    let joints = this.pose?.world
    const vel = this.vel
    if (joints && vel && !flipping) {
      const horizon = lead * .86
      if (horizon > .004) joints = joints.map((j, i) => {
        const v = vel[i]
        let dx = v.x * horizon, dy = v.y * horizon, dz = v.z * horizon
        const d = Math.hypot(dx, dy, dz)
        if (d > .32) { const k = .32 / d; dx *= k; dy *= k; dz *= k }
        return { x: j.x + dx, y: j.y + dy, z: j.z + dz, visibility: j.visibility }
      })
    }
    const holdWeight = flipping ? Math.max(weight, .6) : weight
    const body: Body | null = joints && holdWeight > 0
      ? { joints, weight: holdWeight, rise, lift, sway, flip } : null
    const input = neutral()
    let gesture = ''
    // Keep the visual grace period for slow cameras, but never keep walking
    // on a dropped detection or a stalled feed.
    const fresh=this.captured>this.missedAt&&age<=Math.min(this.hold,1.4*this.cadence+20)
    const steps=this.steps.sample(sensitivity)
    if (status === 'tracked'&&fresh) {
      input.move = steps.move
      input.depth = steps.depth
      input.guard = this.guard && !(this.label === 'punch' && time < this.expires - 120&&this.limb!==null&&this.extended[this.limb])
      input.assist = !input.move && !input.depth && !input.guard
      if (this.pending && time < this.expires - 140) {
        input[this.pending] = true
        input.limb=this.limb
      }
      gesture = time < this.expires ? this.label : input.guard ? 'guard' :
        Math.abs(input.depth)>Math.abs(input.move)?input.depth>0?'advance':'retreat':
          input.move < 0 ? 'left' : input.move > 0 ? 'right' : steps.hint || 'ready'
    }
    this.pending = undefined
    return { body, input, captured: this.captured, missedAt:this.missedAt, heights:this.heights, fresh,
      observation: fresh ? this.observation : undefined,
      landmarks: age <= this.hold ? this.pose?.screen ?? null : null,
      guide:status==='tracked'&&fresh?steps.guide:null,
      center: this.rest ? { x: this.rest.hipX, scale: this.rest.torso } : null,
      status, gesture, fps } as const
  }
}

export class Players {
  private slots = [new Player(), new Player()]
  private last = -Infinity
  private interval = 0
  constructor(private count: 1 | 2) {}
  reset(slot?: Seat) {
    if (slot === undefined) {
      this.slots = [new Player(), new Player()]
      this.last = -Infinity
      this.interval = 0
    }
    else this.slots[slot] = new Player()
  }
  update(poses: Pose[], time: number, aspect: number, captured = time, align=false) {
    const gap = time - this.last
    if (gap <= 0) return
    if (gap < 600) this.interval = this.interval ? .8 * this.interval + .2 * gap : gap
    this.last = time
    const hold = clamp(2 * this.interval + 40, 220, 540)
    const candidates = poses.filter(({ screen: p, world }) =>
      valid(p) && valid(world) && Math.min(p[11].visibility, p[12].visibility) > .5)
    if (this.count === 1) {
      if (candidates.length) this.slots[0].update(candidates[0], time, aspect, hold, captured,align)
      else this.slots[0].miss(captured)
      return
    }
    // Raw x increases toward mirror-left. Reserve the centre for existing
    // tracks; never compact the surviving person into the empty seat.
    for (const [slot, player] of this.slots.entries()) {
      const sign = slot ? -1 : 1
      const active = player.x !== undefined && time - player.last < 1000
      const anchor = active ? player.x! : .5 + sign * .25
      const distance = (p: Pose) => Math.abs(center(p.screen) - anchor)
      const best = candidates.filter(p => {
        const side = sign * (center(p.screen) - .5)
        return side > (active ? 0 : .055) && (!active || distance(p) < .21)
      }).sort((a, b) => distance(a) - distance(b))[0]
      if (best) player.update(best, time, aspect, hold, captured,align)
      else player.miss(captured)
    }
  }
  sample(slot: Seat, time: number, fps = 0, sensitivity=1) { return this.slots[slot].sample(time, fps, sensitivity) }
}
