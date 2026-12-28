import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import type { Input, Match, Seat } from '../contracts'
import { TERRACE, direct, wrap } from '../world'

const {sin,cos,atan2,hypot,max,min,abs,exp,tan,PI}=Math
const {clamp,lerp}=MathUtils
const LIMIT=TERRACE+1.2
const MIN_PITCH=.045, MAX_PITCH=1.25

/** Azimuth is measured from +Z. The target and the camera never inherit bone motion. */
export class Orbit {
  private pivot=new Vector3()
  private angle=0
  private targetAngle=0
  private pitch=.3
  private targetPitch=.3
  private radius=5
  private zoom=1
  private seat:Seat=0
  private shared=false
  private round=0
  private first=true
  private focus=0
  private action=0
  private moving=false
  private still=1
  private stable=false
  roam=false
  manual=false
  front=false
  private eyes=false
  get firstPerson(){return this.eyes}
  get viewer(){return this.seat}
  perspective(enabled:boolean){
    enabled&&=!this.shared
    if(enabled===this.eyes)return
    this.eyes=enabled
    this.first=true
    this.reset()
    this.angle=this.targetAngle=0
    this.pitch=this.targetPitch=.13
  }
  get yaw() {return this.angle}
  start(seat:Seat,shared:boolean,roam:boolean,mirror:boolean) {
    this.eyes=false
    this.first=true
    this.round=0
    this.seat=seat
    this.shared=shared
    this.roam=roam
    this.stable=mirror&&!roam
    this.focus=0
    this.action=0
    this.moving=false
    this.still=1
    this.reset(mirror&&roam)
  }
  tracking(enabled:boolean){
    const stable=enabled&&!this.roam
    if(this.stable===stable)return
    this.stable=stable
    this.first=true
  }
  reset(front=false) {
    this.front=this.roam&&front
    this.manual=false
    this.targetPitch=this.roam?.21:.29
    this.zoom=1
    this.still=1
  }
  rotate(yaw:number,pitch:number) {
    if(this.eyes){
      if(this.roam){
        this.targetAngle=wrap(this.targetAngle+yaw)
        this.targetPitch=clamp(this.targetPitch+pitch,-.55,.8)
      }
      return
    }
    if(!yaw&&!pitch)return
    if(!this.manual)this.targetAngle=this.angle
    this.manual=true
    this.targetAngle=wrap(this.targetAngle+yaw)
    this.targetPitch=clamp(this.targetPitch+pitch,MIN_PITCH,MAX_PITCH)
  }
  dolly(delta:number) {
    if(this.eyes)return
    this.zoom=clamp(this.zoom*Math.exp(delta*.001),this.roam?.68:.82,1.85)
  }
  steer(input:Input,match:Match,i:Seat,tracked=false) {
    if(this.eyes){
      const a=match.fighters[i],b=match.fighters[i?0:1]
      return this.roam?direct(input,-sin(this.angle),-cos(this.angle)):direct(input,b.x-a.x,b.z-a.z)
    }
    // Physical sidesteps always follow the screen, even after fighters swap sides.
    // Moving closer to the webcam closes the gap to the opponent.
    if(tracked&&!this.roam&&(this.stable||this.manual)){
      const a=match.fighters[i],b=match.fighters[i?0:1]
      const dx=b.x-a.x,dz=b.z-a.z,gap=hypot(dx,dz)||1
      // If the opponent is directly beside us the two axes can oppose
      // each other. Keep the sidestep and use the remaining depth component.
      const rightX=cos(this.angle),rightZ=-sin(this.angle)
      const across=input.depth*(dx*rightX+dz*rightZ)/gap
      const cancel=across*input.move<0?across*min(1,abs(input.move)*3):0
      const x=(input.move-cancel)*rightX+input.depth*dx/gap
      const z=(input.move-cancel)*rightZ+input.depth*dz/gap
      const scale=max(1,hypot(x,z))
      input.move=x/scale
      input.depth=z/scale
      return input
    }
    // With a lock, moving advances toward the rival and strafing circles them.
    // The follow camera holds its bearings while someone is moving so the
    // world does not spin under their feet, then eases back behind them.
    const moving=!this.roam&&!this.manual&&!this.shared&&Math.hypot(input.move,input.depth)>.12
    if(moving&&!this.moving)this.targetAngle=this.angle
    this.moving=moving
    if(moving)this.still=0
    // A free camera or a shared keyboard gives both people screen-relative axes.
    if(this.roam||(!tracked&&(this.manual||this.shared||this.stable))) {
      return direct(input,-sin(this.angle),-cos(this.angle))
    }
    const a=match.fighters[i], b=match.fighters[i?0:1]
    return direct(input,b.x-a.x,b.z-a.z)
  }
  /** Pull the lens in instead of letting it pass through the rooftop boundary. */
  private shrink(origin:number,offset:number) {
    if(offset>0&&origin+offset>LIMIT)return (LIMIT-origin)/offset
    if(offset<0&&origin+offset<-LIMIT)return (-LIMIT-origin)/offset
    return 1
  }
  /** Fixed ringside view. Reserve room for footwork and only widen the
   * field of view when a fighter would otherwise leave the frame. */
  private ringside(camera:PerspectiveCamera,m:Match,dt:number,fresh:boolean){
    this.angle=this.targetAngle=this.seat?PI-.42:-.42
    this.pitch=.31
    const sx=sin(this.angle),cz=cos(this.angle),up=sin(this.pitch),flat=cos(this.pitch)
    const focus=1.12
    let required=0
    for(const f of m.fighters){
      const across=abs(f.x*cz-f.z*sx)+.64
      const near=f.x*sx+f.z*cz
      for(const y of [f.y-.08,f.y+2.15]){
        const h=y-focus
        const depth=near*flat+h*up
        const extent=max(across/(.92*camera.aspect),abs(h*flat-near*up)/.82)
        required=max(required,depth+extent/tan(43*PI/360))
      }
    }
    const radius=max(5.55*this.zoom,required)
    this.radius=fresh?radius:max(radius,lerp(this.radius,radius,1-exp(-dt*2)))
    // A narrow phone may need a wider lens to stay inside the arena.
    const d=min(this.radius,LIMIT/flat)
    const slope=tan(43*PI/360)*this.radius/d
    camera.fov=2*Math.atan(slope)*180/PI
    camera.position.set(sx*d*flat,focus+d*up,cz*d*flat)
    camera.lookAt(0,focus,0)
    this.pivot.set(0,focus,0)
    this.focus=focus
    return 2*d*slope
  }
  update(camera:PerspectiveCamera,m:Match,dt:number,calm:boolean,shake:number,zoom:number,time:number) {
    const a=m.fighters[this.seat], b=this.roam?a:m.fighters[this.seat?0:1]
    const dx=a.x-b.x,dz=a.z-b.z,gap=hypot(dx,dz)
    const fresh=this.first||m.round!==this.round
    this.first=false
    this.round=m.round
    if(this.eyes){
      // Follow the simulation, never the rotating helmet or impact shake.
      const follow=fresh?1:1-exp(-dt*22)
      if(!this.roam&&gap>.01)this.targetAngle=atan2(dx,dz)
      this.angle=wrap(this.angle+wrap(this.targetAngle-this.angle)*follow)
      const pitch=this.roam?this.targetPitch:clamp(atan2(.32+a.y-b.y,max(gap,1.55)),-.32,.55)
      this.pitch=lerp(this.pitch,pitch,follow)
      const height=1.73+a.y-(a.action==='roll'?.34:a.action==='guard'?.08:0)
      this.focus=lerp(this.focus,height,follow)
      // Leave space for the rival's guard in clinches. Preserve eye height
      // and the same lens, so an incoming punch never triggers a zoom.
      const clearance=this.roam?0:clamp((1.65-gap)*.72,0,.68)
      camera.position.set(a.x+clearance*sin(this.angle),this.focus,a.z+clearance*cos(this.angle))
      camera.rotation.set(-this.pitch,this.angle,0,'YXZ')
      camera.fov=clamp(2*Math.atan(.58/camera.aspect)*180/PI,72,108)
      return max(2.5,2*gap*tan(camera.fov*PI/360))
    }
    if(this.stable&&!this.manual)return this.ringside(camera,m,dt,fresh)
    const blend=(speed:number)=>fresh?1:1-exp(-dt*speed)
    const intro=!this.roam&&!this.manual&&!calm&&m.phase==='intro'?max(0,1-m.elapsed/2.25)**2:0
    if(!this.manual) {
      if(this.roam)this.targetAngle=this.front?PI:0
      else if(this.shared)this.targetAngle=-.66
      else {
        // Keep the current view while moving; recenter after a short pause.
        this.still=this.moving?0:this.still+dt
        if((fresh||(!this.moving&&this.still>.16))&&gap>.28) {
          const offset=lerp(1.09,.77,clamp((gap-.85)*.66,0,1))
          this.targetAngle=atan2(dx,dz)+offset
        }
      }
    }
    const delta=wrap(this.targetAngle-this.angle)
    const auto=!this.manual&&!this.roam&&!this.shared
    const maxTurn=fresh?PI:(this.manual?16:calm?4.4:auto?5.5:8.6)*dt
    this.angle=wrap(this.angle+clamp(delta*blend(this.manual?26:auto?7:15),-maxTurn,maxTurn))
    const yaw=this.angle+intro*.36
    const sx=sin(yaw),cz=cos(yaw)
    const across=abs(dx*cz-dz*sx)*.5
    const along=abs(dx*sx+dz*cz)*.5
    const air=max(a.y,b.y)
    const flyer=a.action==='fly'||b.action==='fly'
    const rush=clamp((max(hypot(a.vx,a.vy,a.vz),hypot(b.vx,b.vy,b.vz))-4.2)/5.5,0,1)
    const drama=max(rush*.72,flyer?.9:0)
    this.action=lerp(this.action,calm?drama*.32:drama,blend(calm?3:5.5))
    const fov=(this.roam?47:43)+this.action*(this.roam?2.2:3.6)
    const slope=tan(fov*PI/360)
    const aspect=camera.aspect
    // Frame both bodies including vertical clearance for jumps and diving kicks.
    // Looking straight down the line of combat lifts the view past the near helmet.
    const lift=this.manual||this.roam?0:max(0,.55-across)*.53
    const pitch=clamp(this.targetPitch+intro*.25+lift-(flyer?clamp(air,0,1.6)*.04:0),MIN_PITCH,MAX_PITCH)
    this.pitch=lerp(this.pitch,pitch,blend(15))
    const height=(this.roam?3.12:3.42)+air*1.28
    const fit=max(height*.5+along*sin(this.pitch)*.59,(across+.85)*1.13/aspect)
    const clearance=along*cos(this.pitch)*.93
    const distance=(fit/slope+clearance)*this.zoom+intro*4.85-this.action*(this.roam?0:.2)
    // Close in quickly when a dive or dash shrinks the frame, ease back out.
    this.radius=distance<this.radius?lerp(this.radius,distance,blend(16)):lerp(this.radius,distance,blend(9))
    const d=max(.85,this.radius-zoom*.43)
    // Lead the pivot a fraction towards travel and follow jumps vertically.
    const px=(a.x+b.x)*.5+clamp((a.vx+b.vx)*.5*.045,-.26,.26)
    const pz=(a.z+b.z)*.5+clamp((a.vz+b.vz)*.5*.045,-.26,.26)
    const height_target=(this.roam?1.03:1.075)+air*.58-intro*.69
    this.focus=lerp(this.focus,height_target,blend(11))
    const pan=blend(20)
    this.pivot.x=lerp(this.pivot.x,px,pan)
    this.pivot.z=lerp(this.pivot.z,pz,pan)
    this.pivot.y=this.focus
    const ox=sx*d*cos(this.pitch), oz=cz*d*cos(this.pitch)
    const k=clamp(min(this.shrink(this.pivot.x,ox),this.shrink(this.pivot.z,oz)),.28,1)
    const cx=this.pivot.x+ox*k
    const cameraZ=this.pivot.z+oz*k
    const cy=max(.42,this.pivot.y+d*k*sin(this.pitch))
    const jitter=shake**2*.05
    const x=this.pivot.x+jitter*sin(time*130)
    const y=this.pivot.y+jitter*cos(time*104)
    camera.fov=fov
    camera.position.set(cx,cy,cameraZ)
    camera.lookAt(x,y,this.pivot.z)
    const dist=hypot(cx-this.pivot.x,cy-this.pivot.y,cameraZ-this.pivot.z)
    return dist*slope*2
  }
}
