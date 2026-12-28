import * as T from 'three'
import { Avatar } from './rig'
import { Arena } from './arena'
import { Effects } from './effects'
import { BoxingRing } from './ring'
import { Orbit } from './orbit'
import { Farm } from '../running/scene'
import type { Run } from '../running/game'
import { Combat } from '../combat'
import { CricketScene } from '../cricket/scene'
import type { Cricket } from '../cricket/session'
import type { Body, Match, Pair, Seat, FightEvent, Profile } from '../contracts'

const { min, max, tan, PI } = Math
const { lerp, clamp } = T.MathUtils
const both = [0,1] as const
const idle = new Combat().state
const angle = PI/180

export class Stage {
  private actors: Pair<Avatar>
  private models = new T.Group()
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(26,1,.08,70)
  private arena = new Arena()
  private ring = new BoxingRing()
  private pitch?: CricketScene
  private farm?:Farm
  readonly orbit=new Orbit()
  private fx: Effects
  private observer: ResizeObserver
  private w = 1
  private h = 1
  private time = 0
  private shake = 0
  private zoom = 0
  private stage = 0
  private mode: 'fight'|'studio'|'lobby' = 'lobby'
  private selected: Seat|null = null
  private solo = false
  private closeUp = false
  private firstFrame = false
  private transitions:Pair<number>=[0,0]
  private low = false
  private autoScale = 1
  private measure = 0
  private slow = 0
  private reduced = false
  private pointer = new T.Vector2()
  private pan = new T.Vector2()
  readonly renderer: T.WebGLRenderer
  constructor(private container: HTMLElement) {
    this.renderer = new T.WebGLRenderer({
      canvas:container.querySelector('canvas')!,alpha:true,antialias:true,powerPreference:'high-performance',
    })
    this.renderer.setClearColor(0x000000,0)
    this.fx=new Effects(container.querySelectorAll('canvas')[1])
    this.actors=[new Avatar(0,0),new Avatar(1,1)]
    this.models.add(this.actors[0].root,this.actors[1].root)
    this.arena.root.add(this.ring.root)
    this.scene.add(this.models,this.arena.root)
    this.arena.root.visible=false
    this.observer=new ResizeObserver(()=>this.resize())
    this.observer.observe(container)
    this.resize()
    window.addEventListener('pointermove',e=>{
      this.pointer.set(e.clientX/innerWidth-.5,e.clientY/innerHeight-.5)
    })
    window.addEventListener('resize',()=>this.resize())
  }
  private resize() {
    this.w=max(1,this.container.clientWidth)
    this.h=max(1,this.container.clientHeight)
    const ratio=min(window.devicePixelRatio || 1,1.6,Math.sqrt(2764800/(this.w*this.h))) * (this.low?.73:this.autoScale)
    this.renderer.setDrawingBufferSize(this.w,this.h,ratio)
    this.fx.resize(this.renderer.domElement.width,this.renderer.domElement.height)
    this.camera.aspect=this.w/this.h
    this.camera.updateProjectionMatrix()
  }
  settings(calm:boolean,low:boolean) {
    this.fx.calm=this.reduced=calm
    if(this.low!==low){
      this.low=low
      this.resize()
    }
  }
  setProfile(i:Seat,p:Profile) {
    const current=this.actors[i]
    if(current.look!==p.look) {
      current.dispose()
      const next=this.actors[i]=new Avatar(p.look,i)
      this.models.clear().add(this.actors[0].root,this.actors[1].root)
      next.root.visible=this.visible(i)
      this.transitions[i]=.24
    }
    this.actors[i].face(p.face)
  }
  setStage(id:number) {
    this.stage=id
    this.arena.setStage(id)
  }
  private visible(i:Seat) {
    if(this.mode==='studio')return this.selected===i
    return !i||!(this.mode==='fight'?this.orbit.roam:this.solo)
  }
  soloLobby(solo:boolean) {
    this.solo=solo
    if(this.mode==='lobby')this.actors[1].root.visible=!solo
  }
  private change(mode:'lobby'|'studio'|'fight',seat:Seat|null=null) {
    this.mode=mode
    this.arena.root.visible=mode==='fight'
    this.selected=seat
    for(const i of both) this.actors[i].root.visible=this.visible(i)
    this.fx.clear()
    this.shake=this.zoom=0
    this.firstFrame=true
    this.resize()
  }
  studio(i:Seat, portrait:boolean) {
    this.closeUp=portrait
    this.change('studio',i)
  }
  lobby() { this.change('lobby') }
  fight(id:number,seat:Seat=0,shared=false,roam=false,mirror=false) {
    this.setStage(id)
    this.orbit.start(seat,shared,roam,mirror)
    this.ring.training(roam)
    this.change('fight')
  }
  restoreFight(){this.change('fight')}
  event(e: FightEvent, match:Match) {
    if(this.orbit.roam&&e.type==='hit')this.ring.strike(match)
    const impact = e.attack==='burst'?.93:e.attack==='fly'?.86:e.attack==='back'?.76:e.attack==='kick'?.62:.39
    if(!this.reduced) {
      if(e.type==='hit'||e.type==='block') {
        this.shake=max(this.shake,impact*(e.type==='block'?.39:1))
        this.actors[e.seat?0:1].flash(e.type==='block'?.086:impact*.49)
      } else if(e.type==='land')this.shake=max(this.shake,.17)
      else if(e.type==='ko'){this.zoom=.37;this.shake=.93}
    }
    this.fx.event(e,match,this.actors)
  }
  render(dt:number, game:Match|null, poses:Pair<Body|null>, cricket?:Cricket,run?:Run,preview=false) {
    if(document.hidden || this.w<2 || this.h<2)return
    if(!this.low && dt>0 && !this.firstFrame) {
      this.measure+=dt
      if(dt>.039)this.slow+=dt
      if(this.measure>3.1) {
        if(this.slow>1.71 && this.autoScale>.77) {
          this.autoScale=max(.74,this.autoScale-.13)
          this.resize()
        }
        this.measure=this.slow=0
      }
    }
    const fight=this.mode==='fight' ? game : null
    const studio=this.mode==='studio'
    const aspect=this.camera.aspect
    const step=fight?.freeze ? 0 : dt
    this.time+=step
    if(run&&!studio){
      const farm=this.farm??=new Farm()
      const actor=this.actors[0]
      farm.scene.add(actor.root)
      farm.render(run,actor,aspect,preview,this.reduced,this.time)
      this.renderer.render(farm.scene,farm.camera)
      this.models.add(actor.root)
      this.firstFrame=false
      return
    }
    if(cricket&&!(studio&&this.closeUp)) {
      if(!this.pitch) {
        this.pitch=new CricketScene(this.renderer)
        this.pitch.root.visible=false
        this.scene.add(this.pitch.root)
      }
      if(!this.pitch.root.visible) {
        this.fx.clear()
        this.pitch.root.visible=true
      }
      this.pitch.render(cricket,this.actors,this.camera,studio,this.reduced,dt,this.time)
      this.renderer.render(this.scene,this.camera)
      this.firstFrame=false
      return
    }
    if(this.pitch?.root.visible) {
      this.pitch.root.visible=false
      this.camera.far=70
      for(const i of both)this.actors[i].root.visible=this.visible(i)
    }
    let height,offset=0
    if(fight) {
      height=this.orbit.update(this.camera,fight,dt,this.reduced,this.shake,this.zoom,this.time)
      this.shake=max(0,this.shake-dt*2.25)
      this.zoom=lerp(this.zoom,0,1-Math.exp(-dt*3))
    }else {
      this.pan.lerp(this.pointer,1-Math.exp(-dt*5))
      const parallax = studio||this.reduced?0:1
      const narrow=aspect<1.25
      height = studio ? (this.closeUp ? max(.83,.85/aspect) : max(2.42,1.47/aspect)) :
        max(2.13/aspect,1.47+max(0,1.52-aspect)*.29)
      const center = studio ? (this.closeUp?1.708:1.06) : (narrow ? 1.796-height*(.5-clamp(.32-(aspect-.64)*.11,.255,.36)) : 1.56)
      const width=height*aspect
      offset=clamp(width*.32,.795,.95) + max(0,width-3.05)*.253
      if(narrow)offset=width*.313
      if(this.solo&&!studio)offset=width*(narrow?.238:.202)
      this.camera.fov=studio?25:22
      this.camera.position.set(.083*this.pan.x*parallax,center-(studio?0:.085)+.065*this.pan.y*parallax,height/(2*tan(this.camera.fov*angle*.5)))
      this.camera.lookAt(0,center,0)
    }
    this.camera.updateProjectionMatrix()
    for(const i of both) {
      const rig = this.actors[i]
      if(!rig.root.visible)continue
      const f=(fight??idle).fighters[i]
      this.transitions[i]=max(0,this.transitions[i]-dt)
      const entry = this.reduced?0:.25*(this.transitions[i]/.24)**3
      rig.root.position.x=fight ? f.x : studio?0:(i?1:-1)*(offset+entry)
      rig.root.position.z=fight?f.z:0
      rig.root.rotation.y=fight?f.yaw:0
      const livePose=studio&&this.closeUp?null:poses[i]
      rig.root.scale.z=fight&&this.orbit.front&&livePose?-1:1
      rig.pose(f,livePose,livePose?dt:step, this.reduced&&!fight?1:this.time, this.mode)
    }
    if(fight){
      this.ring.update(fight,dt,this.orbit.roam)
      this.arena.update(fight,this.models,this.renderer,this.scene,this.camera,!this.low && this.autoScale>.77,this.orbit.roam)
    }
    const viewer=fight&&this.orbit.firstPerson?this.actors[this.orbit.viewer]:null
    const hands=viewer?.viewHands(this.camera,fight!.fighters[this.orbit.viewer])
    if(viewer&&hands){
      viewer.root.visible=false
      this.scene.add(hands)
    }
    this.renderer.render(this.scene,this.camera)
    this.fx.draw(this.camera,height,dt,this.time,this.actors,fight,this.stage,this.selected)
    if(viewer&&hands){
      this.scene.remove(hands)
      viewer.root.visible=true
    }
    this.firstFrame=false
  }
}
