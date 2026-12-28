import * as T from 'three'
import type { Avatar } from '../art/rig'
import type { Pair } from '../contracts'
import { BattingCamera, readyBat } from './camera'
import { fielder, redBall, ribbon, VirtualBat, Wickets } from './equipment'
import { CONTACT_Z, LEAD, RELEASE_Z, fielders as roster, type SuperOver } from './game'
import type { Cricket } from './session'
import { GRIP_SPACING } from './stance'
import { print, Stadium, StadiumPreview } from './stadium'

const V=T.Vector3
const {min,max,abs,sin,cos,PI,tan}=Math
const {clamp,smoothstep:ease,degToRad}=T.MathUtils
const hands:Pair<T.Vector3>=[new V(),new V()], feet:Pair<T.Vector3>=[new V(),new V()]
const hip=new V(), axis=new V(), at=new V(), target=new V(), temp=new V()

function fielders() {
  const model=fielder()
  return roster.map(f=>Object.assign(model.clone(),{name:f.name}))
}

function halo() {
  const map=print(128,128,g=>{
    const grad=g.createRadialGradient(64,64,20,64,64,64)
    grad.addColorStop(0,'#ff924800');grad.addColorStop(.18,'#ff652872');grad.addColorStop(1,'#ff521800')
    g.fillStyle=grad;g.fillRect(0,0,128,128)
    g.strokeStyle='#fff6ca';g.lineWidth=3
    for(let i=0;i<4;i++){
      g.beginPath();g.arc(64,64,41,i*PI/2-.48,i*PI/2+.48);g.stroke()
    }
  })
  return new T.Sprite(new T.SpriteMaterial({map,depthWrite:false,transparent:true}))
}

/** A short spray of sparks at the blade. The ball and its ribbon use the
 * same analytical path, so varying the frame rate does not change length. */
function sparks() {
  const pos=new T.BufferAttribute(new Float32Array(6*28),3)
  const g=new T.BufferGeometry()
  g.setAttribute('position',pos)
  const m=new T.LineBasicMaterial({color:'#fff6ad',transparent:true,depthWrite:false,blending:T.AdditiveBlending})
  const mesh=new T.LineSegments(g,m)
  mesh.frustumCulled=false
  return {
    mesh,
    update(game:SuperOver,calm:boolean) {
      const t=game.age
      mesh.visible=!!game.result?.distance&&!calm&&t>=0&&t<.37
      if(!mesh.visible)return
      const p=game.contact
      m.opacity=(1-t/.37)**1.6
      for(let i=0;i<28;i++){
        const a=i*2.4, r=.1+t*(1.12+2.82*abs(sin(i*13)))
        const l=max(0,r-.15*(1-t/.37))
        const x=cos(a),y=sin(a)
        pos.setXYZ(2*i,p.x+x*l,p.y+y*l-2*t*t,p.z-l*.52)
        pos.setXYZ(2*i+1,p.x+x*r,p.y+y*r-2*t*t,p.z-r*.52)
      }
      pos.needsUpdate=true
    },
  }
}

export class CricketScene {
  readonly root=new T.Group()
  private field=new Stadium()
  private preview=new StadiumPreview()
  private bat=new VirtualBat()
  private wickets=new Wickets()
  private ball=redBall()
  private marker=halo()
  private outfield=fielders()
  private trail=ribbon()
  private burst=sparks()
  private bounce=new T.Mesh(new T.RingGeometry(.94,1,52),new T.MeshBasicMaterial({
    color:'#fffee0',transparent:true,depthWrite:false,side:T.DoubleSide,
  }))
  private camera=new BattingCamera()

  constructor(private renderer:T.WebGLRenderer) {
    const sun=new T.DirectionalLight('#fff4df',2.12)
    sun.position.set(3,7,5)
    const fill=new T.HemisphereLight('#e2f1ff','#b6b1c9',1.86)
    this.bounce.rotation.x=-PI/2
    this.root.add(sun,fill,this.field.root,this.preview.mesh,this.wickets.root,this.ball,this.marker,this.bounce,
      this.trail.mesh,this.burst.mesh,...this.outfield)
    renderer.domElement.addEventListener('webglcontextrestored',()=>this.preview.invalidate())
    this.bat.addTo(this.root)
  }

  render(state:Cricket,players:Pair<Avatar>,cam:T.PerspectiveCamera,studio:boolean,calm:boolean,dt:number,time:number) {
    const game=studio?null:state.game
    const travelling=game&&(game.walkIn||state.running)
    const first=!!game&&state.view==='first'&&!state.spectator&&!travelling&&!game.replay&&!game.cutaway
    const t=calm?0:time
    const [player,bowler]=players
    player.root.visible=!first
    bowler.root.visible=!!game
    this.wickets.root.visible=!!game
    const pose=!travelling&&(!game||!state.spectator)&&state.trackingEnabled && state.bat.pose.ready ? state.bat.pose : null
    const side=pose&&state.switched?-1:1
    this.camera.update(cam,game,first,studio,calm,pose,dt,state.holding?null:state.handle.dropped.position,side)
    if(game&&travelling)this.travel(player,game,cam,calm,t)
    else if(pose) {
      // Never overlay a canned contact arc on live wrists, even while the
      // timing game is resolving a shot. Both views share this transform.
      player.trackedCricket(pose,!game,t)
      player.root.scale.x=side
      player.root.position.x*=side
      this.bat.track(pose,state.handle,player.look,first,!game,t,side)
    } else this.manualBatter(state,game,player,cam,first,studio,t)
    this.ball.visible=!!game&&!game.walkIn
    if(game) {
      this.bowl(bowler,game,t)
      this.wickets.update(game.result?.distance===0?game.after:-1)
      this.flight(game,cam,calm)
      this.burst.update(game,calm)
    } else {
      this.ball.position.set(0,20,-26)
      this.burst.mesh.visible=this.bounce.visible=this.trail.mesh.visible=this.marker.visible=false
    }
    for(const [i,f] of this.outfield.entries()) {
      f.visible=!!game
      if(!game)continue
      const {x,z}=game.defender(i), play=game.result?.field
      const reach=play?.index===i?ease(game.age,0,play.at):0
      const yaw=reach?-game.result!.angle:Math.atan2(-x,-z)
      // Pitch forward for a low pickup or jump for a high catch. Rotate
      // about the boots, accounting for the gloves' offset from the root.
      const height=play?.point.y??.84
      const lean=reach*(Math.acos(min(.84,height)/Math.hypot(.84,.46))-Math.atan2(.46,.84))
      const offset=reach*(.46*cos(lean)+.84*sin(lean))
      f.position.set(x-offset*sin(yaw),reach*max(0,height-.84),z-offset*cos(yaw))
      f.rotation.set(lean,yaw,0,'YXZ')
    }
    this.field.update(game,this.ball.position,first&&!pose?temp.set(-.42,0,.21):player.root.position,bowler.root.position)
    this.preview.mesh.visible=game===null
    this.field.root.visible=true
    if(!game) {
      this.preview.capture(this.renderer,this.field,cam,studio)
      this.field.root.visible=false
    }
  }

  /** A front tracking shot introduces the fitted face. On a scoring run
   * the camera tracks alongside the batter as they ground the bat. */
  private travel(player:Avatar,game:SuperOver,cam:T.PerspectiveCamera,calm:boolean,t:number){
    const walk=game.walkIn
    const u=clamp(walk?(game.time+5.95)/3.6:(game.after-.48)/2,0,1)
    const pace=1-ease(u,.81,1), phase=u*PI*(walk?8:11)
    const stride=sin(phase)*pace, bob=abs(cos(phase))*pace
    const x=(walk?-.65:-.91)+stride*.035
    const z=walk?6.3*(1-u):-.14-17.8*u
    const lift=walk?ease(u,.32,.61)*(1-ease(u,.78,1)):0
    const ground=walk?0:ease(u,.78,1)
    hip.set(x,(walk?.965:.85)+bob*(walk?.04:.095)-ground*.13,z)
    for(const i of [0,1] as const){
      const d=i?1:-1
      feet[i].set(x+.16*d,.113+max(0,cos(phase)*d)*pace*(walk?.15:.36),z-d*stride*(walk?.31:.46))
    }
    hands[0].set(x-.35,hip.y+.19+stride*.12,z-stride*.34-(walk?.11:.33))
    hands[1].set(x+.37,hip.y+.09+lift*.48-ground*.28,z+.19*stride-.18-ground*.57)
    axis.set(.3,.89+lift*.2-ground*1.45,.4-lift*.75-ground*1.26).normalize()
    this.bat.pose(hands[1],axis,.18,player.look,false,false)
    player.cricket(hip,hands,feet,PI+.18*stride,PI-.23*stride,PI+(walk?.25*sin(u*PI):-.2),
      walk?.07:.37+ground*.34,.04*stride,t,pace,false)
    const wide=max(1,.86/cam.aspect)
    if(calm){
      cam.position.set(6,4,walk?-4:-8)
      cam.lookAt(0,1,walk?3:-8)
      cam.fov=76
    }else if(walk){
      const close=ease(u,.14,.54)*(1-ease(u,.72,1))
      cam.position.set(x+1.75-3.2*u,1.06+.74*close,z-(3.65-close*1.98)*wide)
      cam.lookAt(x,1.06+.56*close,z)
      cam.fov=40-7*close
    }else{
      cam.position.set(x+4.7*wide,1.15+u,z-2.45+u*4)
      cam.lookAt(x,1,z-.48)
      cam.fov=43
    }
    cam.updateProjectionMatrix()
  }

  private manualBatter(state:Cricket,game:SuperOver|null,player:Avatar,cam:T.PerspectiveCamera,first:boolean,studio:boolean,t:number) {
    const both=state.grip==='both'
    const menu=!game
    const age=game?game.replay?game.age+game.contactDelay:game.swingTime:state.previewStroke
    const delay=game&&Number.isFinite(game.contactDelay)?game.contactDelay:LEAD
    const down=ease(age,0,delay)
    const up=ease(age-delay,0,.286)
    const back=1-ease(age-delay,.38,.85)
    const stroke=down*back
    const finish=up*back
    const arc=sin(down*PI)*back
    const lift=game?ease(game.time,-.75,-.09)*(1-ease(game.error,.12,.58)):0
    const breath=sin(t*2.55)
    const contact=game?.contact??{x:0,y:.56,z:CONTACT_Z}
    if(first) {
      readyBat(cam,lift,breath,at,axis)
    } else if(menu) {
      at.set(.383,1.171+breath*.016,.46)
      axis.set((cam.aspect<=1.2?.136:.314)+.044*sin(t*1.8),.91,.02)
    } else {
      at.set(.176,1.094+breath*.013+.072*lift,-.147)
      axis.set(.78,.59+.076*lift,.22)
    }
    axis.normalize()
    // Keyboard, touch and controller swings have an authored contact arc.
    const sign=menu?1:-1
    target.set(contact.x+.101,contact.y+.49,sign*(abs(contact.z)-.515))
    at.lerp(target,stroke)
    at.lerp(temp.set(first?-.32:-.29,1.31,sign*.32),finish)
    at.x+=.057*arc
    axis.lerp(temp.set(-.101,-.49,sign*.515).normalize(),stroke)
    axis.x+=arc*.56
    axis.lerp(temp.set(-.75,.58,sign*.32),finish)
    axis.x-=sin(up*PI)*back*.62
    const roll=.17*(1-stroke)+.21*stroke-.66*finish
    this.bat.pose(at,axis,roll,player.look,first,both)
    if(first)return
    hands[1].copy(at)
    hands[0].copy(at).addScaledVector(axis,-GRIP_SPACING)
    if(menu) {
      // Mirror the avatar for camera setup, keeping anatomical R on screen right.
      hip.set(0,.979+.011*breath,0)
      feet[0].set(.243,.113,-.13);feet[1].set(-.274,.113,.164)
      if(!both)hands[0].set(-.431,.961+breath*.015,.24)
      for(const hand of hands)hand.x*=-1
      player.cricket(hip,hands,feet,-.31,-.18+.76*stroke,studio?0:-.36+.031*sin(t),.056,.035-.19*stroke,t,stroke,true)
      player.root.scale.x=-1
    } else {
      hip.set(-.515+.131*stroke,.912+.012*breath-.098*stroke,-.084-.164*stroke)
      feet[0].set(-.654,.113,-.426-.235*stroke)
      feet[1].set(-.412,.113,.261)
      if(!both)hands[0].set(-.317-.208*stroke,1.096+.21*stroke,-.61+.238*finish)
      player.cricket(hip,hands,feet,1.89+.34*stroke,2.09+.87*stroke,2.88+.13*stroke,
        .24+.19*stroke,.049-.115*stroke,t,stroke,false)
    }
  }

  private bowl(bowler:Avatar,game:SuperOver,t:number) {
    const time=game.time
    const run=ease(time,-1.68,-1.18)*(1-ease(time,.1,.61))
    const action=ease(time,-.6,-.36)*(1-ease(time,.26,.54))
    const step=time*13.4
    const swing=sin(step)*run
    const z=RELEASE_Z+min(0,max(-1.46,time))*5.1+1.97*ease(time,-.04,.61)
    const x=-.75+.037*swing-.48*ease(time,.01,.76)
    hip.set(x,.929+.049*abs(swing),z)
    const turn=clamp(time*8.3,-PI,PI)
    hands[0].set(x+.32,1.28+.19*swing,z+.34-.26*swing)
      .lerp(temp.set(x+.31-.288*ease(time,.01,.36),1.422+.772*cos(turn),z+.715*sin(turn)),action)
    hands[1].set(x-.32,1.28-.19*swing,z+.34+.26*swing)
      .lerp(temp.set(x-.36,1.08+1.04*(1-ease(time,-.34,-.05)),z+.42),action)
    for(const i of [0,1] as const) {
      const d=i?-1:1
      feet[i].set(x+d*.178,.113+max(0,cos(step)*d)*.34*run,z+d*(.095+.344*swing))
    }
    bowler.cricket(hip,hands,feet,.16*swing,-.43*swing,0,.078+.26*run-.17*action,
      -.12*action+.04*sin(t*2),t,run,false)
    if(time<0)this.ball.position.copy(hands[0])
    else {
      const p=game.position()
      this.ball.position.set(p.x,p.y,p.z)
    }
  }

  private flight(game:SuperOver,cam:T.PerspectiveCamera,calm:boolean) {
    const shot=game.result
    const flying=game.time>=0
    const hit=!!shot?.distance
    const depth=this.ball.position.distanceTo(cam.position)
    // Minimum apparent size for the far end of the pitch.
    const size=flying?max(.064,depth*tan(degToRad(cam.fov/2))*(hit?.014:.019)):.081
    this.ball.scale.setScalar(size)
    this.ball.rotation.set(-game.time*17,.37,game.time*5)
    this.marker.visible=flying&&(!shot||hit)
    this.marker.material.opacity=ease(depth,2.25,8.1)*(hit?.93:1)
    this.marker.position.copy(this.ball.position)
    this.marker.scale.setScalar(size*5.72)
    this.trail.mesh.visible=flying&&(!shot||hit&&game.age<(shot?.field?.at??1.89))&&!calm
    if(this.trail.mesh.visible)this.trail.update(cam,age=>{
      const past=hit?game.time-game.after+max(0,game.age-age):max(0,game.time-age)
      return game.position(past)
    },hit,size*1.4)
    const elapsed=game.time-game.delivery.bounce
    this.bounce.visible=!game.walkIn&&elapsed<.29&&!shot
    if(this.bounce.visible) {
      const land=game.bouncePoint
      this.bounce.position.set(land.x,.007,land.z)
      this.bounce.material.color.set(elapsed<0?'#d3ff52':'#fff')
      this.bounce.scale.setScalar(.48+max(0,elapsed)*1.96+(calm?0:.046*sin(11*elapsed)))
      this.bounce.material.opacity=(elapsed<0?.56:.93)*(1-ease(elapsed,.015,.29))
    }
  }
}
