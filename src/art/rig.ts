import * as T from 'three'
import { MOVES } from '../combat'
import { wrap } from '../world'
import type { Body, Fighter, Pair, Seat } from '../contracts'
import { CREASE_X, type BatterPose } from '../cricket/stance'
import { armorMaterial } from './metal'
import { helmet } from './helmet'
import { looks } from './palette'
import * as suit from './suit'

const V = T.Vector3
const { sin, cos, PI, max, min, sqrt } = Math
const { clamp, lerp, smoothstep: ease } = T.MathUtils
const Y = new V(0,1,0)
const X = new V(1,0,0)
const across = new V(0,0,-1)
const v1 = new V(), v2 = new V(), v3 = new V()
const bx = new V(), by = new V(), bz = new V()
const matrix = new T.Matrix4()
const quat = new T.Quaternion()
const angles = new T.Euler()
const seats = [0,1] as const
const UPPER = .365, FORE = .33, FEMUR = .476, SHIN = .447, FOOT = .113

/** Two-bone IK. Move a target onto the reach sphere before bending towards its pole. */
function bend(origin: T.Vector3, end: T.Vector3, pole: T.Vector3, a: number, b: number, joint: T.Vector3) {
  v1.subVectors(end,origin)
  const d = clamp(v1.length(),Math.abs(a-b)+.005,a+b-.001)
  if (v1.lengthSq() < 1e-7) v1.set(0,-1,0)
  v1.normalize()
  end.copy(origin).addScaledVector(v1,d)
  const along = (a*a-b*b+d*d)/(2*d)
  v2.copy(pole).addScaledVector(v1,-pole.dot(v1))
  if(v2.lengthSq() < 1e-6) v2.crossVectors(v1,Math.abs(v1.z)>.85?X:across)
  joint.copy(origin).addScaledVector(v1,along).addScaledVector(v2.normalize(),sqrt(max(0,a*a-along*along)))
}

function bone(mesh: T.Mesh, start: T.Vector3, end: T.Vector3, axis: T.Vector3) {
  by.subVectors(start,end).normalize()
  bz.crossVectors(axis,by)
  if(bz.lengthSq()<.0001) bz.crossVectors(Math.abs(by.x)>.85?across:X,by)
  bz.normalize()
  bx.crossVectors(by,bz)
  mesh.position.copy(start)
  mesh.quaternion.setFromRotationMatrix(matrix.makeBasis(bx,by,bz))
}

class Tail {
  private geo = new T.PlaneGeometry(1,1,19,4)
  private pigment = new Float32Array(20*5*4)
  mesh: T.Mesh
  constructor(private i: Seat, id: number, material: T.ShaderMaterial) {
    const {cloth,band} = looks[id]
    const color = new T.Color()
    for(let j=0;j<5;j++) for(let x=0;x<20;x++) {
      color.set((x===14 || x===16 || j===0) ? band : cloth).convertLinearToSRGB()
      this.pigment.set([color.r,color.g,color.b,6],(j*20+x)*4)
    }
    this.geo.setAttribute('pigment', new T.BufferAttribute(this.pigment,4))
    this.mesh = new T.Mesh(this.geo,material)
    this.mesh.frustumCulled = false
  }

  update(time: number, wind: number, lobby: boolean) {
    const { i } = this, p = this.geo.attributes.position
    const len = (.86-.21*i)*(lobby ? 1.3 : .94)
    for(let j=0;j<5;j++) {
      const v = (j-2)/2
      for(let x=0;x<20;x++) {
        const u = x/19, t = u*len + (x===19?-.039*((j+i)%3):0)
        const flow = time*3.6 - u*9 + i
        const y = (.066-.013*i)*v + .045*sin(flow+v*.3) + .015*v*sin(flow*1.7)
        p.setXYZ(j*20+x, -.14 - t*(.98-.08*i), .62 + y + t*(.055-.31*i+.099*cos(flow*.49)+wind*.16),
          -.03-.26*i + .14*t*sin(flow*.78) + .06*cos(v*1.3+u*3))
      }
    }
    p.needsUpdate = true
    this.geo.computeVertexNormals()
  }
}

function makeLimb(id: number, d: number, mat: T.Material) {
  return {
    d,
    shoulder:suit.shoulder(id,d).mesh(mat,'Pauldron'), upper:suit.bicep(id,d).mesh(mat,'Bicep'),
    fore:suit.gauntlet(id,d).mesh(mat,'Gauntlet'), hand:suit.glove(id,d).mesh(mat,'Glove'),
    thigh:suit.thigh(id,d).mesh(mat,'Thigh'), shin:suit.shin(id,d).mesh(mat,'Greave'),
    foot:suit.boot(id,d).mesh(mat,'Boot'),
    s:new V(), elbow:new V(), wrist:new V(), knuckle:new V(),
    hip:new V(), knee:new V(), ankle:new V(), pole:new V(), goal:new V(), axis:new V(),
    thighDir:new V(),ankleGoal:new V(),legWeight:0,
  }
}

function swing(f: Fighter) {
  const a = f.action
  if (a!=='punch' && a!=='kick' && a!=='back' && a!=='fly' && a!=='burst') return 0
  const m = MOVES[a], t = f.elapsed/m.windup
  const ready = a==='burst' ? .7 : a==='fly' ? .1 : a==='back' ? .24 : .32
  if (t<ready) return -.19*ease(t,0,ready)
  if (t<1) return -.19+1.19*ease(t,ready,1)
  return 1-ease(f.elapsed,m.windup+m.active*.65,m.duration)
}

/** Fallback turn for keyboard play. Tracked bodies supply their own spin. */
function backSpin(f: Fighter) {
  if (f.action!=='back') return 0
  const m = MOVES.back, t = f.elapsed, active = m.windup + m.active
  if (t<m.windup) return PI*ease(t,0,m.windup)
  if (t<active) return PI+.2*(t-m.windup)/m.active
  return PI+.2+(PI-.2)*ease(t,active,m.duration)
}

/** The visual rig never writes back into the authoritative combat simulation. */
export class Avatar {
  root = new T.Group()
  private body = new T.Group()
  private mat: T.ShaderMaterial
  private shoulders = new T.Group()
  private pelvis: T.Mesh
  private head: ReturnType<typeof helmet>
  private limbs: Pair<ReturnType<typeof makeLimb>>
  private tails: Tail[] = []
  private hit = 0
  private gait = 0
  private step = 0
  private guard = 0
  private weight = 0
  private motion = Array.from({length:33}, () => new V())
  private confidence = new Float32Array(33)
  private mRise = 0
  private mLift = 0
  private sway = 0
  private withFace = false
  private roll = 0
  private front = 0
  private prev = new V()
  private flip = 0
  private flipDir = 1
  private flipActive = false

  constructor(readonly look: number, readonly seat: Seat) {
    const mat = this.mat = armorMaterial(looks[look].light,seat?-1:1)
    const body = this.body
    this.root.name = looks[look].name
    this.root.add(body)
    this.head = helmet(look,mat)
    this.pelvis = suit.waist(look).mesh(mat,'Belt')
    this.shoulders.add(suit.torso(look).mesh(mat,'Torso'),suit.collar(look).mesh(mat,'Collar'))
    body.add(this.shoulders,this.pelvis,this.head.root)
    this.limbs = [makeLimb(look,1,mat),makeLimb(look,-1,mat)]
    for (const l of this.limbs) body.add(l.shoulder,l.upper,l.fore,l.hand,l.thigh,l.shin,l.foot)
    if (look===0 || look===3) for(const i of seats) {
      const tail = new Tail(i,look,mat)
      body.add(tail.mesh)
      this.tails.push(tail)
    }
  }
  face(value: string|null) {
    this.withFace = !!value
    this.head.setFace(value)
  }
  flash(amount: number) {
    this.hit = Math.max(amount,this.hit)
  }
  /** World positions for shadows and ribbons. */
  tip(i: Seat, foot: boolean, target: T.Vector3) {
    const mesh = foot?this.limbs[i].foot:this.limbs[i].hand
    return target.set(0,foot?-.055:-.134,foot?.16:0).applyMatrix4(mesh.matrixWorld)
  }
  eyes(target: T.Vector3) { return target.set(0,.02,.16).applyMatrix4(this.head.root.matrixWorld) }
  facingCamera(camera:T.Camera) {
    const dir=v1.set(0,0,1).transformDirection(this.head.root.matrixWorld)
    return v2.copy(camera.position).sub(v3.setFromMatrixPosition(this.head.root.matrixWorld)).normalize().dot(dir)
  }
  get helmetOn() {return !this.withFace}
  get sideStep() {return this.roll}
  get heading() {return this.front}

  // Reuse the suit geometry. Camera-space wrists keep the helmet and elbows
  // out of the lens even when the tracked player turns or crosses their arms.
  private gloves?:T.Group
  viewHands(camera:T.PerspectiveCamera,f:Fighter){
    if(!this.gloves){
      this.gloves=new T.Group()
      for(const l of this.limbs)this.gloves.add(l.fore.clone(),l.hand.clone(),l.foot.clone())
    }
    const group=this.gloves
    group.position.copy(camera.position)
    group.quaternion.copy(camera.quaternion)
    const width=Math.tan(camera.fov*PI/360)*camera.aspect
    const size=clamp(width/.95,.65,1)
    const swingAmount=swing(f)
    const wrist=new V(),end=new V(),elbow=new V()
    for(const i of seats){
      const l=this.limbs[i],side=-l.d
      const [fore,hand,boot]=group.children.slice(i*3,i*3+3) as T.Mesh[]
      const active=f.limb===i?swingAmount:0
      const jab=f.action==='punch'||f.action==='burst'?active:0
      const guard=f.action==='guard'?Math.max(this.weight,this.guard):this.guard
      const reach=clamp((l.wrist.x-.34)*.75,-.04,.23)*this.weight
      const rise=clamp((l.wrist.y-.52)*.46,-.11,.15)
      const spread=clamp(-l.wrist.z*l.d-.2,-.24,.18)*this.weight
      wrist.set(side*(.31+.38*spread-.1*guard-.25*jab)*size,
        -.285+rise+.065*guard+.18*jab,-.51-reach-.41*jab)
      end.copy(wrist).add(v1.set(-side*.035,.13*(1-jab),-.065-.09*jab))
      elbow.copy(wrist).add(v1.set(side*.11,-.25+.1*jab,.19+.14*jab))
      bone(hand,wrist,end,X)
      bone(fore,elbow,wrist,X)
      hand.scale.setScalar(size)
      fore.scale.set(size,elbow.distanceTo(wrist)/FORE,size)
      boot.visible=active>0&&(f.action==='kick'||f.action==='fly'||f.action==='back')
      if(boot.visible){
        boot.position.set(side*.13,-.94+.72*active,-.55-.57*active)
        boot.rotation.set(-1.2,0,-side*.22)
      }
    }
    return group
  }

  /** Place the same suit at the crease or on the bowler's run-up. The hand
   * targets are the centres of the closed gloves, in pitch coordinates. */
  cricket(
    hip: T.Vector3, hands: Pair<T.Vector3>, feet: Pair<T.Vector3>,
    waist: number, chest: number, gaze: number, bendForward: number, tilt: number,
    t: number, run: number, menu: boolean,
  ) {
    this.root.position.copy(hip)
    this.root.rotation.set(0,0,0)
    this.root.scale.set(1,1,1)
    this.body.rotation.set(0,0,0)
    this.body.position.set(0,0,0)
    this.shoulders.position.set(0,0,0)
    this.pelvis.rotation.set(.085,waist,0,'YXZ')
    this.shoulders.rotation.set(bendForward,chest,tilt,'YXZ')
    const head=this.head.root
    head.position.set(0,.815,.042).applyQuaternion(this.shoulders.quaternion)
    head.scale.setScalar(menu?1.15:1.05)
    head.rotation.set(.047+bendForward*.35,gaze,tilt*.4,'YXZ')
    for(const i of seats) {
      const l=this.limbs[i], d=l.d
      l.hand.visible=true
      l.shin.scale.y=1
      l.s.set(d*.305,.526,0).applyQuaternion(this.shoulders.quaternion)
      l.knuckle.subVectors(hands[i],hip)
      l.wrist.subVectors(l.knuckle,l.s).normalize().multiplyScalar(-.106).add(l.knuckle)
      l.pole.set(.65*d,-1,-.65).applyAxisAngle(Y,chest)
      // Allow a small amount of extension in the articulated armour so
      // both gloves can stay on the handle during the follow-through.
      const reach=clamp(l.wrist.distanceTo(l.s)/(UPPER+FORE-.002),1,1.24)
      bend(l.s,l.wrist,l.pole,UPPER*reach,FORE*reach,l.elbow)
      l.axis.set(0,0,1).applyAxisAngle(Y,chest)
      bone(l.upper,l.s,l.elbow,l.axis)
      bone(l.fore,l.elbow,l.wrist,l.axis)
      l.upper.scale.y=l.fore.scale.y=reach
      l.shoulder.position.copy(l.s)
      l.shoulder.quaternion.copy(this.shoulders.quaternion).slerp(l.upper.quaternion,.31)
      l.axis.set(d,0,0).applyAxisAngle(Y,chest)
      bone(l.hand,l.wrist,l.knuckle,l.axis)
      l.hip.set(.138*d,-.01,0).applyAxisAngle(Y,waist)
      l.ankle.subVectors(feet[i],hip)
      l.pole.set(d*.36,0,1).applyAxisAngle(Y,waist)
      bend(l.hip,l.ankle,l.pole,FEMUR,SHIN,l.knee)
      l.axis.set(1,0,0).applyAxisAngle(Y,waist)
      bone(l.thigh,l.hip,l.knee,l.axis)
      bone(l.shin,l.knee,l.ankle,l.axis)
      l.foot.position.copy(l.ankle)
      l.foot.rotation.set(.98*ease(feet[i].y,.12,.48),waist+d*.22,0,'YXZ')
    }
    this.finishCricket(t,run,menu,chest)
  }

  /** The camera rig already has the measured elbows and knees and a solved
   * support foot. Running the authored stance IK here would erase them. */
  trackedCricket(pose:BatterPose,menu:boolean,t:number) {
    this.root.position.copy(pose.hip)
    this.root.rotation.set(0,0,0)
    this.root.scale.set(1,1,menu?-1:1)
    if(menu) {
      this.root.position.x-=CREASE_X
      this.root.position.z*=-1
    }
    this.body.rotation.set(0,0,0)
    this.body.position.setScalar(0)
    this.pelvis.quaternion.copy(pose.waist)
    this.shoulders.quaternion.copy(pose.chest)
    this.shoulders.position.copy(pose.collar).sub(v1.set(0,.526,0).applyQuaternion(pose.chest))
    const head=this.head.root
    head.position.copy(pose.head)
    head.scale.setScalar(1.05)
    head.quaternion.copy(pose.gaze)
    for(const i of seats) {
      const l=this.limbs[i], joint=pose.limbs[i]
      l.s.copy(joint.shoulder)
      l.elbow.copy(joint.elbow)
      l.wrist.copy(joint.cuff)
      l.knuckle.copy(joint.target)
      l.axis.copy(X).applyQuaternion(pose.chest)
      bone(l.upper,l.s,l.elbow,l.axis)
      bone(l.fore,l.elbow,l.wrist,l.axis)
      l.upper.scale.y=1
      l.fore.scale.y=l.wrist.distanceTo(l.elbow)/FORE
      l.shoulder.position.copy(l.s)
      l.shoulder.quaternion.copy(pose.chest).slerp(l.upper.quaternion,.31)
      // The articulated batting gloves replace the rigid boxing mitts.
      l.hand.visible=false
      l.hip.copy(joint.hip)
      l.knee.copy(joint.knee)
      l.ankle.copy(joint.ankle)
      l.axis.copy(X).applyQuaternion(pose.waist)
      bone(l.thigh,l.hip,l.knee,l.axis)
      bone(l.shin,l.knee,l.ankle,l.axis)
      l.shin.scale.y=l.knee.distanceTo(l.ankle)/SHIN
      l.foot.position.copy(l.ankle)
      l.foot.quaternion.copy(joint.boot)
    }
    v1.set(0,0,1).applyQuaternion(pose.chest)
    this.finishCricket(t,0,menu,Math.atan2(v1.x,v1.z))
  }

  private finishCricket(t:number,run:number,menu:boolean,chest:number) {
    const head=this.head.root
    for(const tail of this.tails) {
      tail.update(t,run,menu)
      tail.mesh.rotation.y=chest-PI/2
      const start=v1.set(-.119,.621,-.127).applyQuaternion(this.shoulders.quaternion).add(this.shoulders.position)
      tail.mesh.position.copy(start).sub(v2.set(-.14,.62,-.13).applyQuaternion(tail.mesh.quaternion))
    }
    this.root.updateMatrixWorld(true)
    const u=this.mat.uniforms
    u.lobby.value=menu?1:0
    u.boost.value=u.impact.value=0
    u.chest.value.set(0,.395,0).applyMatrix4(this.shoulders.matrixWorld)
    u.chin.value.set(0,-.11,0).applyMatrix4(head.matrixWorld)
  }

  private motionPose(b: Body|null, dt: number) {
    const rate = 1-Math.exp(-dt*52)
    const mix = this.weight < .05 ? 1 : rate
    if(b) {
      for(let i=0;i<33;i++) {
        const j=b.joints[i]
        this.motion[i].lerp(v1.set(j.x,-j.y,-j.z),mix)
        this.confidence[i] = lerp(this.confidence[i],j.visibility,mix)
      }
      this.mRise = lerp(this.mRise,b.rise,mix)
      this.mLift = lerp(this.mLift,b.lift,mix)
      this.sway = lerp(this.sway,b.sway,mix)
    }
    const target = b?.flip ?? 0
    if (Math.abs(target) > .001) {
      const dir = Math.sign(target), goal = Math.min(1, Math.abs(target))
      let progress = Math.abs(this.flip)
      // A fresh somersault restarts the cycle even if no upright frame landed
      // between two flips on a slow display.
      if (!this.flipActive || this.flipDir !== dir || (progress > .85 && goal < .25)) {
        this.flipActive = true
        this.flipDir = dir
        this.flip = 0
        progress = 0
      }
      // Follow the capture timer without ever unwinding mid-rotation.
      const next = Math.min(1, Math.max(progress, progress + (goal - progress) * Math.min(1, rate * 1.35)))
      this.flip = dir * next
    } else if (this.flipActive) {
      // Finish the last few degrees if tracking ends near completion. At 2π
      // the avatar is upright again, so wrapping back to zero is seamless.
      const progress = Math.abs(this.flip)
      const next = Math.min(1, progress + (1 - progress) * Math.min(1, rate * .75))
      if (next > .997) { this.flip = 0; this.flipActive = false }
      else this.flip = this.flipDir * next
    }
    this.weight = lerp(this.weight,b?.weight ?? 0,rate)
  }

  pose(f: Fighter, pose: Body|null, dt: number, t: number, scene: 'lobby'|'fight'|'studio') {
    const menu = scene==='lobby', studio = scene==='studio'
    const a=f.action, len=f.duration, time=f.elapsed, phase=len ? clamp(time/len,0,1) : 0
    this.motionPose(pose,dt)
    // A recognised punch still uses the player's elbow, hand and torso.
    // Fall back to the authored swing on a low-confidence striking limb.
    const jointIndex=(a==='kick'||a==='fly'||a==='back'?27:15)+f.limb
    const override=1-this.weight*ease(this.confidence[jointIndex],.17,.62)
    const atk=swing(f)*override, strike = a==='punch'||a==='burst' ? atk : 0
    const kicking = a==='kick'||a==='fly'||a==='back', kick = kicking ? max(atk,0):0
    const flying = a==='fly' ? kick : 0
    const turned = a==='back'
    const chamber = a==='kick'||turned ? sin(PI*phase)**.72*override : 0
    // Authored kickers turn in place; tracked players supply their own spin.
    const spin = backSpin(f)*override
    const lookBack = turned&&!studio ? .9*clamp(spin/PI,0,1) : 0
    const evade = a==='roll' ? sin(phase*PI) : 0
    const hit = a==='hit' ? (1-ease(phase,.17,1)) : 0
    const down = a==='down' ? ease(time,0,.64) : 0
    const win = a==='win' ? ease(time,.24,.89) : 0
    const air = ease(f.y,0,1.2)
    const rate = 1-Math.exp(-dt*18)
    const speed=Math.hypot(f.vx,f.vz)
    const along=f.vx*cos(f.yaw)-f.vz*sin(f.yaw)
    const acrossSpeed=f.vx*sin(f.yaw)+f.vz*cos(f.yaw)
    this.gait = lerp(this.gait,a==='walk'?min(speed*.55,1):0,rate)
    this.guard = lerp(this.guard,a==='guard'?1-this.weight:0,1-Math.exp(-dt*28))
    this.step += dt*speed*(along<-.12?-1:1)*5.6
    this.roll = evade
    this.hit = Math.max(0,this.hit-dt*4.9)
    const stride = this.gait
    const clock = t+(this.seat===1?1.6:0)
    const breath = sin(clock*3.06), bounce = menu ? breath*.009 : breath*.014+stride*.035*Math.abs(sin(this.step))
    const motion = this.motion, vis = this.confidence
    // Keep mirroring the player through hits, rolls and wins: the tracked
    // body is the base pose at all times, authored motion only layers on top.
    const tracked = this.weight * (studio?1:1-down*.5)
    // A somersault is driven as one continuous turn around the hips. Tracked
    // joints guide its start and finish; the middle uses a compact tuck so a
    // lost or upside-down landmark never tangles limbs or doubles the spin.
    const flipProgress = clamp(Math.abs(this.flip), 0, 1)
    const flipTuck = sin(PI * flipProgress)
    const flipArc = sin(PI * flipProgress)
    const flipAngle = this.flipDir * 2 * PI * lerp(flipProgress, ease(flipProgress,0,1), .45)
    const poseTrack = tracked * (1 - flipTuck * .9)
    const trackingYaw = studio ? 0 : (menu?.51:PI/2)
    const forward = v1.addVectors(motion[11],motion[12]).multiplyScalar(.5).applyAxisAngle(Y,trackingYaw)
    const lean = clamp(Math.atan2(forward.x,Math.max(.08,forward.y)),-1.04,1.04)*poseTrack
    const leanZ = clamp(Math.atan2(forward.z,Math.hypot(forward.x,forward.y)),-.98,.98)*poseTrack
    const sh = v2.subVectors(motion[11],motion[12])
    const twist = Math.atan2(-sh.z,sh.x)
    const shoulderTilt=clamp(Math.atan2(sh.y,Math.hypot(sh.x,sh.z)),-.74,.74)
    // Retarget the pelvis separately from the shoulders. This keeps hip
    // rotation and side-to-side weight shifts visible instead of reducing
    // the player to an upper-body tracker.
    const hips = v3.subVectors(motion[23],motion[24])
    const hipTwist = Math.atan2(-hips.z,hips.x)
    const hipRoll = clamp(Math.atan2(hips.y,Math.hypot(hips.x,hips.z)),-.55,.55)
    const hipWeight=poseTrack*ease(min(vis[23],vis[24]),.18,.46)
    const belt=studio?0:.7+.11*strike-.1*stride*cos(this.step)-.3*win
    this.pelvis.rotation.set(
      .1*(1-hipWeight)+leanZ*.22,
      belt+wrap(trackingYaw+hipTwist-belt)*hipWeight,
      hipRoll*hipWeight,'YXZ',
    )
    // Solve both observed legs before placing the root. The lowest visible
    // ankle determines the pelvis height, even when calibration began in a
    // wide or crouched stance. Keep the other ankle free to step or kick.
    let support=Infinity, ground=1
    for(const i of seats) {
      const l=this.limbs[i],d=l.d
      l.hip.set(.093*d,-.012,-.116*d)
      if(studio)l.hip.set(.13*d,0,0)
      if(hipWeight>.001)l.hip.lerp(v1.set(.143*d,-.012,0).applyQuaternion(this.pelvis.quaternion),hipWeight)
      l.legWeight=hipWeight*ease(min(vis[25+i],vis[27+i]),.15,.55)
      l.thighDir.subVectors(motion[25+i],motion[23+i]).normalize().applyAxisAngle(Y,trackingYaw)
      l.ankleGoal.subVectors(motion[27+i],motion[25+i]).normalize().multiplyScalar(SHIN)
        .applyAxisAngle(Y,trackingYaw).addScaledVector(l.thighDir,FEMUR).add(l.hip)
      support=min(support,l.ankleGoal.y)
      ground=min(ground,l.legWeight)
    }
    const resting = lerp(menu?.982:studio?.985:.914,.996,tracked)+bounce*(1-tracked*.82)
      -.104*this.guard-.118*hit-.059*max(0,strike)-evade*.39 + (this.mRise<0?.47:.16)*this.mRise*poseTrack
      + .032*chamber+.052*win
    const hipH=lerp(resting,clamp(FOOT-support,.34,1.06),ground)
    const baseYaw = menu?.48:studio?.04:.56
    const restYaw=baseYaw+sin(clock*1.63)*.039+cos(this.step)*stride*.12-.28*win+.14*this.guard-.13*hit
    const yaw = restYaw+wrap(trackingYaw+twist-restYaw)*poseTrack
      + (f.limb===0?-.51:1.62)*strike + (f.limb===0?.38:-.46)*chamber + (f.limb===0?.24:-.3)*flying
    const tilt = lean + (menu?.068:studio?0:.14)*(1-poseTrack) + .16*strike - .48*kick - .38*flying + .24*this.guard - .56*hit - .25*win + .66*evade
    this.root.scale.x = menu ? f.facing : studio&&pose?-1:1
    const arcLift = flipArc * (studio ? .6 : .88)
    this.root.position.y = max(f.y,this.mLift*.53*ground,arcLift) + hipH*(1-down)+down*.239
    // Translation and heading belong to combat, including directional rolls.
    // A somersault turns around the facing figure's left-right axis: local Z
    // when the fighter faces +X in a bout, local X when the avatar faces +Z in
    // the studio mirror (where the mirrored root reverses the X rotation).
    const rollAngle = a==='roll' ? -Math.PI*2*ease(phase,.08,.97) : 0
    this.body.rotation.set(rollAngle - (studio ? flipAngle : 0), spin,
      down*1.5*(1-flipTuck) + (studio ? 0 : flipAngle))
    this.body.position.set(-.43*down,-.092*evade,0)
    const swayScale=studio||this.root.scale.z<0?.205:.103
    this.body.position.addScaledVector(v1.set(cos(trackingYaw),0,-sin(trackingYaw)),swayScale*this.sway*hipWeight)
    this.shoulders.rotation.set(leanZ+.08*breath*.15, yaw, -tilt, 'ZXY')
    // Rotate the shoulder line around its own front axis without changing
    // the direction of the spine (e.g. lifting just the left shoulder).
    if(tracked>.001) {
      const spine=v3.set(0,1,0).applyQuaternion(this.shoulders.quaternion)
      const roll=clamp(shoulderTilt*tracked-v1.set(1,0,0).applyQuaternion(this.shoulders.quaternion).y,-.63,.63)
      const shoulderOffset=v2.copy(spine).multiplyScalar(.526)
      this.shoulders.rotateZ(roll)
      this.shoulders.position.copy(shoulderOffset).sub(v1.set(0,.526,0).applyQuaternion(this.shoulders.quaternion)).clampLength(0,.105)
    }else this.shoulders.position.setScalar(0)
    this.shoulders.position.x+=.1*strike-.038*hit+.047*win
    const head = this.head.root
    head.scale.setScalar(menu ? 1.16 : 1.05)
    head.position.set(0,(menu?.836:.814)+.012*breath*(1-tracked),.041)
      .applyQuaternion(this.shoulders.quaternion).add(this.shoulders.position)
    const line = v1.subVectors(motion[7],motion[8])
    const faceWeight=poseTrack*ease(min(vis[0],max(vis[7],vis[8])),.12,.45)
    const nose=v2.addVectors(motion[7],motion[8]).multiplyScalar(-.5).add(motion[0])
    const earYaw=Math.atan2(-line.z,line.x)
    const turn=twist+clamp(wrap(earYaw+.4*wrap(Math.atan2(nose.x,nose.z)-earYaw)-twist),-1.65,1.65)
    const nod=clamp(-Math.atan2(nose.y,Math.max(.075,Math.hypot(nose.x,nose.z)))-.105,-.84,.89)
    const bank=clamp(Math.atan2(line.y,Math.hypot(line.x,line.z)),-.95,.95)
    const lookYaw = studio ? .1 : menu ? (this.withFace?.5:1.06) : (this.withFace?.82:1.25)
    const glance=lookYaw+.05*sin(clock*1.37)-.56*win-.15*hit
    this.front=glance+wrap(trackingYaw+turn-glance)*faceWeight+lookBack
    head.rotation.set(.09-.26*hit-.23*win+nod*faceWeight+.22*evade,
      this.front,lerp(-.11*tilt,bank,faceWeight),'YXZ')
    if(faceWeight>.001) {
      // Neck direction is distinct from the direction of the gaze. Move the
      // helmet around the collar when the player pushes their head forward.
      const neck=v1.addVectors(motion[7],motion[8]).sub(motion[11]).sub(motion[12])
      if(neck.lengthSq()>.0001) {
        neck.normalize().applyAxisAngle(Y,trackingYaw).multiplyScalar(.283)
        const delta=neck.sub(v2.set(0,.288,.041).applyQuaternion(this.shoulders.quaternion))
        head.position.addScaledVector(delta.clampLength(0,.117),faceWeight*.82)
      }
    }
    for(const i of seats) {
      const l = this.limbs[i], d=l.d
      l.hand.visible=true
      l.shin.scale.y=1
      l.upper.scale.y=l.fore.scale.y=1
      const isLead = i===0, activeSide = f.limb===i, hand = activeSide?strike:0
      const walk=sin(this.step)*stride*d, lift=max(0,cos(this.step)*d)*stride
      // The pole vector disambiguates which side of the arm the elbow should bend to.
      l.s.set(d*.311,.526,-.007).applyQuaternion(this.shoulders.quaternion).add(this.shoulders.position)
      l.pole.set(isLead?.12:-.5,-1,-.62*d)
      if(menu) {
        l.wrist.set(isLead?.455:.115,isLead?.396:.411,isLead?-.13:.441)
        if(this.seat) l.wrist.add(v1.set(isLead?-.034:-.035,isLead?.061:-.024,isLead?.048:0))
      } else if(studio){
        l.wrist.set(d*.425,-.12,.19)
      } else {
        l.wrist.set(isLead?.537:.209,isLead?.538:.518,isLead?-.157:.298)
      }
      l.wrist.x += .024*sin(clock*2.7+i)-.11*walk -.32*hit-.31*down
      l.wrist.y += .018*breath + .013*sin(clock*3.54+i) - .07*stride-.28*hit - .11*down
      l.wrist.z += .02*sin(clock*2+i) - .15*d*hit
      if(this.guard>.001) l.wrist.lerp(v1.set(.437,i?.68:.71,-.134*d),this.guard)
      if(activeSide&&strike!==0) {
        const reach = a==='burst'?1.21:1.091
        l.wrist.lerp(v1.set(reach,.677+.048*(1-air)-.32*air,.014),hand)
        l.pole.z -= hand*d
      } else if(strike!==0) {
        l.wrist.lerp(v1.set(.17,.45,-.366*d),Math.abs(strike))
      }
      l.wrist.lerp(v1.set(isLead?.08:-.45,isLead?.42:.31,-d*.377),chamber)
      l.wrist.lerp(v1.set(.28,.46,-d*.228),evade)
      l.wrist.lerp(v1.set(i?-.23:.69,i?1.146:.135,-.31*d),win)
      if(flying>.001) l.wrist.lerp(v1.set(isLead?.5:-.36,isLead?.18:.62,isLead?-.12*d:.22*d),flying)
      const elbowWeight=poseTrack*ease(vis[13+i],.1,.5)
      const armWeight = elbowWeight*ease(vis[15+i],.1,.5)
      if(elbowWeight>.001) {
        l.goal.subVectors(motion[13+i],motion[11+i]).normalize().multiplyScalar(UPPER).applyAxisAngle(Y,trackingYaw)
        l.pole.lerp(v1.copy(l.goal).normalize(),elbowWeight)
        l.goal.add(l.s)
        v1.subVectors(motion[15+i],motion[13+i]).normalize().multiplyScalar(FORE).applyAxisAngle(Y,trackingYaw).add(l.goal)
        l.wrist.lerp(v2.copy(l.goal).addScaledVector(l.pole,FORE*.97),elbowWeight-armWeight)
        l.wrist.lerp(v1,armWeight)
        // Complete a recognised strike even if the next webcam frame
        // already shows the hand retracting or the wrist is foreshortened.
        if(activeSide&&(a==='punch'||a==='burst')&&scene==='fight'&&this.root.scale.z>0){
          const extension=max(0,swing(f))*armWeight
          l.wrist.lerp(v2.set(1,.67,-d*.055),extension*.8)
        }
      }
      if(flipTuck>.001) {
        l.wrist.lerp(v1.set(isLead?.24:.22,isLead?.41:.45,-d*.105),flipTuck)
        l.pole.lerp(v2.set(.2,-.9,-d*.5),flipTuck)
      }
      bend(l.s,l.wrist,l.pole,UPPER,FORE,l.elbow)
      l.axis.set(.46,0,-.89).applyAxisAngle(Y,.3*hand)
      bone(l.upper,l.s,l.elbow,l.axis)
      bone(l.fore,l.elbow,l.wrist,l.axis)
      l.shoulder.position.copy(l.s)
      l.shoulder.quaternion.copy(this.shoulders.quaternion)
      l.shoulder.quaternion.slerp(l.upper.quaternion,.35)
      l.knuckle.subVectors(l.wrist,l.elbow).normalize()
      if(armWeight>.001&&min(vis[17+i],vis[19+i])>.35){
        v1.addVectors(motion[17+i],motion[19+i]).multiplyScalar(.5).sub(motion[15+i])
        if(v1.lengthSq()>.0001)l.knuckle.lerp(v1.normalize().applyAxisAngle(Y,trackingYaw),armWeight).normalize()
      }
      l.knuckle.lerp(v3.set(.35,1,-d*.08).normalize(),(menu?.51:.27)*(1-max(0,hand))*(1-armWeight))
      l.knuckle.multiplyScalar(.135).add(l.wrist)
      l.axis.copy(across)
      if(armWeight>.001&&min(vis[17+i],vis[19+i],vis[21+i])>.36){
        // Thumb side vs pinky disambiguates rotation about the wrist.
        const thumb=v1.addVectors(motion[21+i],motion[19+i]).multiplyScalar(.5).sub(motion[17+i]).applyAxisAngle(Y,trackingYaw)
        const normal=v2.subVectors(l.wrist,l.knuckle).cross(thumb)
        if(normal.lengthSq()>1e-6)l.axis.lerp(normal.normalize(),armWeight)
      }
      bone(l.hand,l.wrist,l.knuckle,l.axis)

      const lateral=acrossSpeed/Math.max(speed,.1)
      l.ankle.set(.344*d+.243*walk*(1-Math.abs(lateral)),FOOT-hipH+.153*lift,-.213*d+(.023+.173*lateral)*walk)
      l.pole.set(.8,-.14,-d*.72)
      l.ankle.lerp(v1.set(.32*d,isLead?-.38:-.6,-d*.22),air)
      if(studio) {
        l.ankle.set(.211*d,FOOT-hipH,.01)
        l.pole.set(0,.04,1)
      }
      if(kicking && activeSide) {
        if(turned) {
          // The body has spun round, so the heel drives along its local -X
          // (which points at the rival again once the turn reaches 180°).
          l.ankle.lerp(v1.set(-.24,-.34,-.30*d),chamber)
          l.ankle.lerp(v1.set(-1.26,.44-.58*air,-.11*d),kick)
          l.pole.set(-1,.62,.3*d)
        } else {
          l.ankle.lerp(v1.set(.26,-.28,-.31*d),chamber)
          l.ankle.lerp(v1.set(1.19,.41-.64*air,-.092*d),kick)
          l.pole.set(1,.68,-.3*d)
        }
      }
      if(flying>.001) {
        // Superman-style diving kick: lead leg spears forward, rear leg tucks.
        if(activeSide) {
          l.ankle.lerp(v1.set(1.35,.19,-.1*d),flying)
          l.pole.set(1,.46,-.3*d)
        } else {
          l.ankle.lerp(v1.set(-.3*d,-.36,.16*d),flying)
          l.pole.lerp(v2.set(.25,-.9,.3*d),flying*.8)
        }
      }
      l.ankle.lerp(v1.set(-.21*d,-.29,-.243*d),evade)
      l.ankle.lerp(v1.set(.06*d,-.855,-.28*d),down)
      const legWeight = l.legWeight
      const kneeWeight=hipWeight*ease(vis[25+i],.15,.55)
      if(kneeWeight>.001)l.pole.lerp(l.thighDir,kneeWeight)
      if(kneeWeight>legWeight+.001) {
        // Cropping the feet still allows a visible knee to lift.
        v1.copy(l.hip).addScaledVector(l.thighDir,FEMUR)
        v1.y=max(FOOT-hipH,v1.y-SHIN)
        l.ankle.lerp(v1,kneeWeight-legWeight)
      }
      if(legWeight>.001) {
        v1.copy(l.ankleGoal)
        const raised=motion[27+i].y-motion[28-i].y
        const plant=ground*(1-ease(raised,.018,.072))
        v1.y = lerp(max(FOOT-hipH,v1.y),FOOT-hipH,plant)
        l.ankle.lerp(v1,legWeight)
      }
      if(flipTuck>.001) {
        // Knees and ankles fold toward the chest while the body turns over.
        l.ankle.lerp(v1.set(isLead?.24:.17,isLead?-.07:-.14,-d*.1),flipTuck)
        l.pole.lerp(v2.set(1,.45,-d*.25),flipTuck)
      }
      bend(l.hip,l.ankle,l.pole,FEMUR,SHIN,l.knee)
      l.axis.set(isLead?-.25:.65,0,-.96)
      if (studio) l.axis.copy(X)
      bone(l.thigh,l.hip,l.knee,l.axis)
      bone(l.shin,l.knee,l.ankle,l.axis)
      l.foot.position.copy(l.ankle)
      l.foot.rotation.set(.45*lift+.4*air-.17*(activeSide?kick:0)-.32*(activeSide?flying:0),studio?.18*d:isLead?1.46:.77,0,'YXZ')
      if(legWeight>.01 && vis[31+i]>.4) {
        v1.subVectors(motion[31+i],motion[(vis[29+i]>.45?29:27)+i]).applyAxisAngle(Y,trackingYaw)
        if(v1.lengthSq()>.0001){
          const pitch=clamp(-Math.atan2(v1.y,Math.hypot(v1.x,v1.z)),-.75,1.05)*ease(l.ankle.y+hipH-FOOT,.015,.24)
          quat.setFromEuler(angles.set(pitch,Math.atan2(v1.x,v1.z),0,'YXZ'))
          l.foot.quaternion.slerp(quat,legWeight)
        }
      }
    }
    for(const tail of this.tails) {
      tail.update(t,stride+Math.abs(atk),menu)
      const collar=v1.set(-.119,.621,-.127).applyQuaternion(this.shoulders.quaternion).add(this.shoulders.position)
      tail.mesh.rotation.y=wrap(yaw-PI/2)*poseTrack
      tail.mesh.position.copy(collar).sub(v2.set(-.14,.62,-.13).applyQuaternion(tail.mesh.quaternion))
    }
    this.root.updateMatrixWorld(true)
    const u=this.mat.uniforms
    u.side.value = this.seat?-1:1
    u.lobby.value = menu?1:0
    u.boost.value = a==='burst' ? .7+.3*Math.abs(strike) : a==='back' ? .28+.34*kick : a==='fly' ? .34+.44*Math.abs(kick) : f.energy>=100 ? .09+.08*Math.sin(t*9) : 0
    u.impact.value = this.hit
    u.chest.value.set(0,.395,0).applyMatrix4(this.shoulders.matrixWorld)
    this.prev.set(0,-.11,0).applyMatrix4(head.matrixWorld)
    u.chin.value.copy(this.prev)
  }

  dispose() {
    this.head.setFace(null)
    this.head.screen.material.dispose()
    this.mat.dispose()
    this.root.traverse(node=>{if(node instanceof T.Mesh) node.geometry.dispose()})
    this.root.removeFromParent()
  }
}
