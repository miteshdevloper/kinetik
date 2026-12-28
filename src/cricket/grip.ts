import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { BatterPose } from './stance.ts'

const x = new Vector3(), y = new Vector3(), z = new Vector3(), basis = new Matrix4()
const { abs,max,min } = Math

/** A released bat falls about its centre of mass and settles on a broad
 * face. Both ends and the edges of the blade stay above the pitch. */
export class DroppedBat {
  readonly position = new Vector3()
  readonly rotation = new Quaternion()
  private start = new Quaternion()
  private flat = new Quaternion()
  private height = 0
  private elapsed = 0
  resting = false

  release(at: Vector3, rotation: Quaternion) {
    this.elapsed = 0
    this.resting = false
    this.position.copy(at)
    this.start.copy(rotation)
    y.set(0,1,0).applyQuaternion(rotation)
    this.height = at.y+.38*y.y
    y.y = 0
    if (y.lengthSq()<.001) y.set(0,0,-1)
    y.normalize()
    z.set(0,0,1).applyQuaternion(rotation)
    z.set(0,z.y<0?-1:1,0)
    x.crossVectors(y,z)
    this.flat.setFromRotationMatrix(basis.makeBasis(x,y,z))
    this.step(0)
  }

  step(dt: number) {
    if (this.resting) return
    this.elapsed += dt
    const fall = Math.sqrt(2*max(.08,this.height-.044)/9.81)
    const t = this.elapsed
    this.rotation.slerpQuaternions(this.start,this.flat,MathUtils.smoothstep(t,0,fall+.17))
    const e = basis.makeRotationFromQuaternion(this.rotation).elements
    const width = abs(e[1])*.087 + abs(e[9])*.044
    const vertical = e[5]
    const floor = max(.036+.312*vertical,.033-.115*vertical,
      width-.088*vertical,width-.938*vertical)
    const bounce = Math.sin(Math.PI*min(1,max(0,t-fall)/.18))*.036
    this.position.y = max(floor+bounce,this.height-.38*vertical-4.905*t*t)
    this.resting = t>=fall+.18
  }

  near(palm: Vector3) {
    return this.resting && palm.y<.54 &&
      Math.hypot(this.position.x-palm.x,this.position.z-palm.z)<.39
  }
}

/** The bat stays in the mapped hand. Dropping and picking it up is deliberate:
 * a key or button toggles the grip, never a guessed fist or open palm. */
export class BatGrip {
  readonly dropped = new DroppedBat()
  holding = true
  near = false

  reset() {
    this.holding = true
    this.near = false
  }
  toggle(pose: BatterPose) {
    if (!pose.ready) return
    if (this.holding) {
      this.dropped.release(pose.grip,pose.rotation)
      this.holding = false
    } else this.holding = true
    this.near = false
  }
  update(pose: BatterPose, dt: number) {
    if (!this.holding) this.dropped.step(dt)
    this.near = !this.holding && pose.ready && this.dropped.near(pose.grip)
  }
}
