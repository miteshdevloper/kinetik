import type { Sample } from '../camera'
import type { Joint } from '../contracts.ts'
import { torsoSize } from '../motion/poses.ts'
import { BatterPose } from './stance.ts'
import { MAX_FRAME_MS, MAX_MIDPOINT_MS, type Grip, type Swing } from './game.ts'

export type BatFrame = Pick<Sample, 'status' | 'captured' | 'landmarks' | 'body'> &
  Partial<Pick<Sample,'center'|'observation'|'fresh'|'missedAt'>>
type SamplePoint = { x: number; y: number; z: number; time: number }
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const inFrame = (j: Joint | undefined) => !!j && j.x>0 && j.x<1 && j.y>0 && j.y<1

/** The real bat is mapped from body pose only. A visible right wrist is the
 * one requirement: the wrist sets the grip position, the pose hand points set
 * the blade direction and roll. */
export function wristVisible(p: readonly Joint[] | null | undefined, n: 15 | 16) {
  const j = p?.[n]
  if (!p || !j || !inFrame(j)) return false
  if (j.visibility>.4) return true
  // Allow a partially obscured wrist only with a clearly visible forearm
  // and both knuckles next to the wrist on that same hand.
  const elbow=p[n-2]
  return j.visibility>.27 && inFrame(elbow) && elbow.visibility>.55 && [p[n+2],p[n+4]].every(k=>
    inFrame(k) && k.visibility>.45 && Math.hypot(k.x-j.x,k.y-j.y)<.12)
}

/** The suit and the physical grip are continuous. Only the separate stroke
 * detector is edge-triggered, once per new camera frame. */
export class BatTracker {
  readonly pose = new BatterPose()
  /** True while the right wrist is mapped and the bat can follow it. */
  ready = false
  missingWrist = false
  private history: SamplePoint[] = []
  private span = 0
  private lastSwing = -Infinity
  private grip: Grip = 'right'
  private paired = false

  clearStroke() {
    this.history.length = 0
    this.lastSwing = -Infinity
  }

  reset() {
    this.ready = false
    this.missingWrist = false
    this.paired = false
    this.span = 0
    this.clearStroke()
    this.pose.reset()
  }

  update(frame: BatFrame | null, aspect: number, gripMode: Grip, now: number, dt = 1/60): Swing | null {
    const both = gripMode === 'both'
    const body = frame?.body, screen=frame?.landmarks
    // The rendered avatar is predicted ahead. A stroke must compare two
    // measurements taken at known times, never two display predictions.
    const p = frame?.observation?.screen ?? screen
    if (!p || !screen || !body || frame.status !== 'tracked') {
      // Preserve the last measured stance through an occlusion. Recenter
      // explicitly when calibration starts, never when just one wrist hides.
      if (frame?.status==='calibrating') this.reset()
      this.ready = false
      this.missingWrist=false
      this.history.length=0
      return null
    }
    const time=frame.captured
    // A detector miss breaks the path even if the next successful result
    // arrived before the game had a chance to sample the empty one.
    const missedAt=frame.missedAt??-Infinity
    if(missedAt>(this.history.at(-1)?.time??Infinity))this.history.length=0
    const previous=this.history.at(-1)
    if(frame.fresh===false || now-time>MAX_FRAME_MS){
      // Don't use an old frame to move the bat. If this is a display tick
      // between valid observations, keep the last measured point for timing.
      this.ready=false
      if(time!==previous?.time)this.history.length=0
      if(missedAt>=time)this.missingWrist=false
      return null
    }
    const wasMissing=this.missingWrist
    this.missingWrist=false
    const w = frame.observation?.world ?? body.joints
    if (!wristVisible(p, 16)) {
      this.missingWrist = true
      this.ready = false
      return null
    }
    // The left hand joins automatically only while its wrist is actually in
    // view. With one wrist, the right hand alone still maps the bat.
    this.pose.update(body, screen, frame.center, aspect, both && wristVisible(p, 15), now, dt)
    this.ready = true
    // A change of hands (or a gap) starts a fresh stroke history so releasing
    // the second hand can never look like a swing.
    if (this.grip !== gripMode || this.paired !== this.pose.paired ||
        (previous && time-previous.time>240)) this.history.length=0
    else if (previous && time<=previous.time) return null
    this.grip = gripMode
    this.paired = this.pose.paired
    const scale = Math.max(.095,torsoSize(p,w,aspect)*.76,
      Math.hypot((p[11].x-p[12].x)*aspect,p[11].y-p[12].y))
    this.span = this.span ? .91*this.span+.09*scale : scale
    // A straight-arm sweep moves wrist and elbow together. Measure relative
    // to the same shoulder, so walking alone cannot spend a delivery.
    const motion = (n: number) => ({
      x: (p[n-4].x-p[n].x)*aspect/this.span,
      y: (p[n-4].y-p[n].y)/this.span,
      z: clamp(w[n-4].z-w[n].z,-.85,.95)/.42,
    })
    const r = motion(16), l = this.paired ? motion(15) : r
    const point = {x:(r.x+l.x)*.5,y:(r.y+l.y)*.5,z:(r.z+l.z)*.5,time}
    const h = this.history
    // A blink can bridge two close points. A jump across an occlusion is
    // ambiguous: seed a new path and wait for observable travel. Neither
    // an occlusion nor a change of grip can bypass the stroke cooldown.
    if (wasMissing && previous && Math.hypot(point.x-previous.x,point.y-previous.y,point.z-previous.z)>.18)
      h.length=0
    while (h.length && time-h[0].time>225) h.shift()
    h.push(point)
    if (time-this.lastSwing<420) return null
    let best = 0, aim = 0
    for (const old of h) {
      const elapsed = (time-old.time)*.001
      if (elapsed<.022) continue
      const across = point.x-old.x, down = old.y-point.y, forward = point.z-old.z
      const plane = Math.hypot(across,forward)
      if (down < -.08 && -down > plane*.62) continue
      const path = Math.hypot(plane,Math.max(0,down))
      if (path<.235 || (Math.hypot(across,down)<.09 && Math.abs(forward)<.53)) continue
      const speed = path/Math.max(.045,elapsed)
      if (speed<=best) continue
      best = speed
      // Both components are signed. Left/right cuts, reverse sweeps and
      // backward shots use exactly the same convention as ball.position().
      aim = plane>.11 ? Math.atan2(across,forward) :
        Math.atan2(w[12].z-w[11].z,w[11].x-w[12].x)
    }
    if (best<2.15) return null
    this.lastSwing = time
    h.length = 1
    h[0] = point
    // At low cadence the stroke started between the two latest captures.
    // Estimate the midpoint of that interval, tapering to zero correction
    // at normal camera rates. Never use the ball's position to infer timing.
    const gap=previous ? time-previous.time : 0
    const midpoint=clamp(gap-45,0,Math.min(MAX_MIDPOINT_MS,gap*.5))
    return { power:clamp((best-1.6)/4.6,.13,1), aim, delay:(Math.max(0,now-time)+midpoint)/1000 }
  }
}
