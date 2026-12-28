import { Matrix4, MathUtils, Quaternion, Vector3 } from 'three'
import type { Body, Joint, Pair, Seat } from '../contracts.ts'
import { torsoSize } from '../motion/poses.ts'

const V = Vector3
const { clamp, lerp, smoothstep } = MathUtils
const sides = [0,1] as const
const up = new V(0,1,0), down = new V(0,-1,0), forward = new V(0,0,-1)
const a = new V(), b = new V(), x = new V(), y = new V(), z = new V()
const basis = new Matrix4(), q = new Quaternion()
export const GRIP_SPACING = .164
export const CREASE_X = -.35
const FOOT = .113
const unit = (v: Vector3, fallback: Vector3) => v.lengthSq() > .00001 ? v.normalize() : v.copy(fallback)
const map = (j: Joint, v: Vector3) => v.set(-j.x,-j.y,j.z)

/** Local X points to the suit's anatomical left. The bowler is down -Z,
 * so the player's right side appears on the right from behind the batter. */
function frameRotation(across: Vector3, spine: Vector3, result: Quaternion) {
  x.copy(across)
  if (x.lengthSq() < .0001) x.set(-1,0,0)
  x.normalize()
  z.crossVectors(x,spine)
  if (z.lengthSq() < .0001) z.crossVectors(x,Math.abs(x.y)<.95 ? up : forward)
  z.normalize()
  y.crossVectors(z,x)
  return result.setFromRotationMatrix(basis.makeBasis(x,y,z))
}

function limb() {
  return {
    shoulder:new V(), elbow:new V(), wrist:new V(), palm:new V(), cuff:new V(), target:new V(),
    hip:new V(), knee:new V(), ankle:new V(), boot:new Quaternion(),
    axis:new V(0,1,0), direction:new V(0,0,-1),
  }
}
export type BatterLimb = ReturnType<typeof limb>

/** A single solve, in metres, feeds the suit, gloves, camera and handle.
 * Limbs are relative to the pelvis; grip and hip are pitch coordinates. */
export class BatterPose {
  readonly hip = new V(CREASE_X,1,0)
  readonly waist = new Quaternion()
  readonly chest = new Quaternion()
  readonly collar = new V()
  readonly head = new V()
  readonly gaze = new Quaternion()
  readonly limbs: Pair<BatterLimb> = [limb(),limb()]
  readonly grip = new V()
  readonly rotation = new Quaternion()
  readonly axis = new V(0,1,0)
  paired = false
  ready = false
  feetVisible = false
  private joints = Array.from({length:33},()=>new V())
  private anchor?: {x:number; scale:number}
  private last = -Infinity
  private depth = 0

  reset() {
    this.ready = this.paired = this.feetVisible = false
    this.anchor = undefined
    this.last = -Infinity
    this.depth = 0
  }

  /** Solve the batter from the body pose alone. Wrists set the grip; the
   * pose's hand points (index and little finger) give hand direction and roll. */
  update(body: Body, screen: Joint[], center: {x:number;scale:number}|null|undefined,
    aspect: number, both: boolean, now: number, dt: number) {
    const fresh = !this.ready || now-this.last > 350
    const mix = fresh ? 1 : 1-Math.exp(-Math.max(.001,dt)*60)
    this.last = now
    const p = this.joints, w = body.joints
    for (let i=0;i<33;i++) {
      if (fresh || screen[i].visibility>.22) p[i].lerp(map(w[i],a),mix)
    }
    const hips = Math.min(screen[23].visibility,screen[24].visibility)>.44 && screen[23].y<1 && screen[24].y<1
    const screenX = hips ? .5*(screen[23].x+screen[24].x) : .5*(screen[11].x+screen[12].x)
    const scale = torsoSize(screen,w,aspect)
    const reference = center ?? (this.anchor ??= {x:screenX,scale})
    const ratio = clamp(scale/reference.scale,.62,1.66)
    const lateral = (reference.x-screenX)*aspect*.56/scale
    const rate = fresh ? 1 : 1-Math.exp(-dt*20)
    this.hip.x = lerp(this.hip.x,CREASE_X+clamp(lateral,-1.55,1.55),rate)
    // Pelvis-centred world coordinates have no global depth. Estimate the
    // change in distance from the calibrated trunk and ignore small jitter.
    if (hips && Math.abs(body.rise)<.46) {
      const step = 2.65*(1/ratio-1)
      this.depth = clamp(Math.sign(step)*Math.max(0,Math.abs(step)-.045),-1.45,1)
    }
    this.hip.z = lerp(this.hip.z,this.depth,fresh ? 1 : 1-Math.exp(-dt*12))

    frameRotation(a.subVectors(p[23],p[24]),up,this.waist)
    const spine = b.addVectors(p[11],p[12]).sub(p[23]).sub(p[24])
    unit(spine,up)
    frameRotation(a.subVectors(p[11],p[12]),spine,this.chest)
    // The chest's centre follows the spine independently of shoulder tilt.
    this.collar.copy(spine).multiplyScalar(.526)
    this.head.addVectors(p[7],p[8]).sub(p[11]).sub(p[12])
    unit(this.head,spine).multiplyScalar(.285).add(this.collar)
    this.gaze.copy(this.chest)
    if (Math.min(screen[7].visibility,screen[8].visibility,screen[0].visibility)>.36) {
      a.subVectors(p[7],p[8])
      b.addVectors(p[7],p[8]).multiplyScalar(-.5).add(p[0])
      if (a.lengthSq()>.0004 && b.lengthSq()>.0004) {
        b.cross(a)
        frameRotation(a,b,this.gaze)
      }
    }
    this.legs(body,screen)
    for (const i of sides) this.arm(i,screen,fresh)
    const [left,right] = this.limbs
    // Two-handed grip is automatic: when the wrists come close together the
    // left hand joins the handle, and lets go as soon as they separate.
    const separation = a.subVectors(right.wrist,left.wrist).length()
    this.paired = both && separation < (this.paired ? .5 : .42)
    const two = this.paired && separation>.055
    this.axis.copy(two ? a.normalize() : right.axis)
    // Preserve wrist twist as the blade moves through vertical. Looking down
    // the handle, local +Z points back toward the wrist.
    z.copy(right.direction).negate()
    x.crossVectors(this.axis,z)
    if (x.lengthSq()<.0001) x.crossVectors(this.axis,Math.abs(this.axis.y)<.96 ? up : forward)
    x.normalize()
    z.crossVectors(x,this.axis)
    q.setFromRotationMatrix(basis.makeBasis(x,this.axis,z))
    this.rotation.slerp(q,fresh ? 1 : 1-Math.exp(-dt*44))
    this.axis.copy(up).applyQuaternion(this.rotation)
    this.grip.copy(right.palm).add(this.hip)
    if (this.paired) {
      // A shared rigid handle cannot stretch. Split the distance correction
      // equally between the two hands while retaining the measured angle.
      this.grip.lerp(a.copy(left.palm).add(this.hip).addScaledVector(this.axis,GRIP_SPACING),.5)
    }
    this.ready = true
  }

  /** Fit the measured palms around one rigid handle. The same cuff is used
   * for both the suit's forearm and the first-person glove. */
  positionHands(holding: boolean) {
    for (const i of sides) {
      const l = this.limbs[i]
      if (holding && (i===1 || this.paired)) {
        l.target.subVectors(this.grip,this.hip).addScaledVector(this.axis,i ? 0 : -GRIP_SPACING)
      } else l.target.copy(l.palm)
      l.cuff.subVectors(l.target,l.palm).add(l.wrist)
    }
  }

  private legs(body: Body, screen: Joint[]) {
    const p = this.joints
    let support = Infinity
    this.feetVisible = true
    for (const i of sides) {
      const l = this.limbs[i]
      l.hip.set(i?-.138:.138,-.01,0).applyQuaternion(this.waist)
      const knee = screen[25+i].visibility>.36 && screen[25+i].y<1.02
      const foot = knee && screen[27+i].visibility>.36 && screen[27+i].y<1.02
      this.feetVisible &&= foot
      a.subVectors(p[25+i],p[23+i])
      if (!knee) a.set(i?.11:-.11,-1,-.15)
      l.knee.copy(l.hip).addScaledVector(unit(a,down),.476)
      a.subVectors(p[27+i],p[25+i])
      if (!foot) a.set(0,-1,.15)
      l.ankle.copy(l.knee).addScaledVector(unit(a,down),.447)
      if (foot) support = Math.min(support,l.ankle.y)
    }
    const height = Number.isFinite(support) ? FOOT-support : .997 + Math.min(0,body.rise)*.52
    this.hip.y = clamp(height,.31,1.07) + body.lift*.54
    for (const i of sides) {
      const l = this.limbs[i]
      l.ankle.y = Math.max(FOOT-this.hip.y,l.ankle.y)
      if (!this.feetVisible && screen[27+i].visibility<.36) l.ankle.y = FOOT-this.hip.y
      const height = this.hip.y+l.ankle.y-FOOT
      if (height<.02 && body.lift<.025) l.ankle.y = FOOT-this.hip.y
      a.subVectors(p[31+i],p[(screen[29+i].visibility>.35?29:27)+i])
      if (screen[31+i].visibility<.36 || a.lengthSq()<.0004) a.set(i?.14:-.14,0,1).applyQuaternion(this.waist)
      const pitch = clamp(-Math.atan2(a.y,Math.hypot(a.x,a.z)),-.84,.95)*smoothstep(height,.015,.2)
      l.boot.setFromAxisAngle(up,Math.atan2(a.x,a.z)).multiply(q.setFromAxisAngle(x.set(1,0,0),pitch))
    }
  }

  private arm(i: Seat, screen: Joint[], fresh: boolean) {
    const l = this.limbs[i], p = this.joints
    l.shoulder.set(i?-.305:.305,0,0).applyQuaternion(this.chest).add(this.collar)
    a.subVectors(p[13+i],p[11+i])
    if (screen[13+i].visibility<.26 && fresh) a.copy(down)
    l.elbow.copy(l.shoulder).addScaledVector(unit(a,down),.365)
    b.subVectors(p[15+i],p[13+i])
    if (screen[15+i].visibility<.26 && fresh) b.copy(down)
    l.wrist.copy(l.elbow).addScaledVector(unit(b,forward),.33)
    // The body model also locates the hand itself. Index and little-finger
    // knuckles show where the hand points and how the palm is rolled, which
    // is all the bat needs. No separate finger tracking is involved.
    a.addVectors(p[17+i],p[19+i]).multiplyScalar(.5).sub(p[15+i])
    const hand = Math.min(screen[17+i].visibility,screen[19+i].visibility)>.4
    l.direction.copy(hand && a.lengthSq()>.0006 ? a.normalize() : b)
    a.subVectors(p[19+i],p[17+i])
    if (!hand || a.lengthSq()<.00045) a.set(i?.23:-.23,.88,-.46)
    a.addScaledVector(l.direction,-a.dot(l.direction))
    if (a.lengthSq()<.00001) a.set(i?.37:-.37,.9,-.2)
    l.axis.copy(a).normalize()
    l.palm.copy(l.wrist).addScaledVector(l.direction,.098)
  }
}
