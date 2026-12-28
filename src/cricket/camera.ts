import { MathUtils, Vector3, type PerspectiveCamera } from 'three'
import { CREASE_X, type BatterPose } from './stance'
import type { SuperOver } from './game'

const { tan, exp, atan2, max, min, sqrt, sin, cos } = Math
const { lerp, clamp, smoothstep: ease, degToRad } = MathUtils
const eyePitch = -.187
const bladeLength = .938
const tightness = (aspect: number) => clamp((1.26 - aspect) / .84, 0, 1)
const eyeFov = (tight: number) => 62 + tight * 15

/** Follow the player's torso gently. Fast wrist movement only controls the bat. */
export class BattingCamera {
  private head = new Vector3()
  private tracking = false
  private pickup = 0

  update(cam: PerspectiveCamera, game: SuperOver | null, first: boolean, studio: boolean,
    calm: boolean, pose: BatterPose | null, dt: number, dropped: Vector3 | null = null, side=1) {
    const aspect = cam.aspect
    cam.far = 160
    if (!game) {
      this.tracking = false
      this.pickup = 0
      const portrait = aspect <= 1.2
      const height = studio ? max(2.74, 2.45 / aspect) : portrait ? max(3.61, 2.85 / aspect) : max(1.94, 2.44 / aspect)
      const x = studio ? .12 : height * aspect * (portrait ? .265 : .246)
      const y = studio ? 1.1 : portrait ? 1.8 - height * .218 : 1.502
      cam.fov = studio ? 29 : 30
      cam.position.set(x, y - .23, height / (2 * tan(degToRad(cam.fov / 2))))
      cam.lookAt(x, y, 0)
    } else if (game.replay || game.cutaway) {
      const shot=game.result!, a=shot.angle, dx=sin(a), dz=-cos(a)
      const p=game.position(), focus=shot.field?.point ?? p
      const chase=game.replay && game.age>.58
      const lateral=shot.field?3.2:chase?5:8
      const behind=shot.field?4:chase?13:2
      cam.fov=44+12*tightness(aspect)
      if (calm) {
        cam.position.set(0,74,14)
        cam.fov=94
        cam.lookAt(0,0,-9)
      } else {
        cam.position.set(focus.x-dz*lateral-dx*behind,focus.y+(chase?5:1.5),focus.z+dx*lateral-dz*behind)
        cam.lookAt(focus.x,shot.field?max(.78,focus.y):focus.y,focus.z)
      }
    } else {
      const tight = tightness(aspect)
      const shot = game.result, age = game.after
      const active = !calm && !!shot?.distance
      const hold = active ? 1 - ease(age, 1.51, shot.runs >= 4 ? 2.45 : 1.93) : 0
      const follow = hold * ease(age, 0, .38)
      const hit = active ? exp(-age * 12) : 0
      this.pickup = lerp(this.pickup,dropped && !game.reviewing ? 1 : 0,1-exp(-dt*9))
      if (pose) this.head.lerp(pose.head,this.tracking ? 1-exp(-dt*18) : 1)
      this.tracking = !!pose
      let pitch, yaw
      if (first) {
        cam.fov = eyeFov(tight)
        cam.position.set(0,1.495,.69+tight*.42)
        pitch = eyePitch
        yaw = 0
        if (pose) {
          // An offset behind the eyes keeps the real wrists in the frustum.
          // Move the camera with the calibrated hips, never with a stroke.
          cam.fov += 10
          const {hip} = pose
          cam.position.set(side*(hip.x+this.head.x*.78),hip.y+this.head.y-.19,
            hip.z+this.head.z*.45+.91+tight*.76)
          pitch = -.26
          yaw = atan2(cam.position.x,18)
          if (this.pickup) {
            const at = dropped ?? pose.grip
            cam.position.z += this.pickup*.58
            pitch = lerp(pitch,atan2(.17-cam.position.y,Math.max(.28,cam.position.z-at.z)),this.pickup)
            yaw = lerp(yaw,atan2(cam.position.x-side*at.x,cam.position.z-at.z),this.pickup)
          }
        }
      } else {
        cam.fov = 54 + tight * 6
        cam.position.set(.16, 2.55, 5.33)
        yaw = -.023 + tight * .052
        pitch = -.214 + tight * .017
        if (pose) {
          cam.position.x+=side*(pose.hip.x-CREASE_X)*(.38+tight*.4)
          cam.position.z+=pose.hip.z*.47
        }
      }
      cam.fov -= follow * 5
      if (active && follow) {
        // Unwrap around the shot direction: a ball crossing the -π/π seam
        // behind the batter must not spin the camera through a full circle.
        const ball = game.position()
        const dx=cam.position.x-ball.x, dz=cam.position.z-ball.z
        const delta = atan2(dx,dz)+shot.angle
        const bearing = -shot.angle+atan2(sin(delta),cos(delta))
        const range=Math.hypot(dx,dz)
        const turn = ease(age,.025,.31)*(1-tight*.34)+tight*.34*ease(age,.015,.14)
        yaw = lerp(yaw,lerp(-shot.angle,bearing,ease(range,.6,4.5)),turn*hold)
        pitch = lerp(pitch,atan2(ball.y-cam.position.y,max(1.8,range)),follow)
      }
      cam.rotation.set(pitch + hit * .015, yaw, 0, 'YXZ')
    }
    cam.updateProjectionMatrix()
  }
}

/** Intersect the desired screen ray with a sphere around the grip. Keeping
 * the bat at a fixed length lets it tilt in depth during a wide backlift
 * without cutting off the toe of the blade or hiding the bowler. */
export function readyBat(cam: PerspectiveCamera, lift: number,
  breath: number, palm: Vector3, axis: Vector3) {
  const tight = tightness(cam.aspect)
  const scale = tan(degToRad(eyeFov(tight) / 2))
  const width = scale * min(cam.aspect, 1.9)
  const reach = cam.position.z + .116
  palm.set(.47 * width * reach, -.451 + .012 * breath + .043 * lift, -reach)
  const side = .72 + .045 * lift - .05 * tight
  const height = .60 - .16 * tight + .021 * breath
  const up = height * scale
  axis.set(side * width, up * cos(eyePitch) + sin(eyePitch), up * sin(eyePitch) - cos(eyePitch)).normalize()
  const dot = axis.dot(palm)
  const distance = dot + sqrt(max(0, dot * dot + bladeLength ** 2 - palm.lengthSq()))
  axis.multiplyScalar(distance).sub(palm).normalize()
  palm.add(cam.position)
}
