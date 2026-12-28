import * as T from 'three'
import type { Avatar } from '../art/rig'
import type { Pair } from '../contracts'
import type { Run } from './game'
import { Fields } from './fields'
import { Obstacles } from './obstacles'
import { laneWidth } from './paint'
import { road, sky } from './valley'

const {PI,sin,cos,max,abs,atan,tan}=Math
const pair=():Pair<T.Vector3>=>[new T.Vector3(),new T.Vector3()]

export class Farm {
  scene=new T.Scene()
  camera=new T.PerspectiveCamera(56,1,.08,260)
  private hip=new T.Vector3()
  private hands=pair()
  private feet=pair()
  private valley=sky()
  private track=road()
  private fields=new Fields(this.scene)
  private obstacles=new Obstacles(this.scene)

  constructor(){
    this.scene.fog=new T.Fog(0xffe1b6,16,92)
    this.scene.background=new T.Color(0x83d5ff)
    const sun=new T.DirectionalLight(0xffe3ab,2.25)
    sun.position.set(-6,9,-6)
    const bounce=new T.DirectionalLight(0xfff7ea,1.36)
    bounce.position.set(-3,5,7)
    this.scene.add(this.valley,this.track,sun,bounce,new T.HemisphereLight(0xfffaff,0xb6a0d7,1.95))
  }
  render(run:Run,actor:Avatar,aspect:number,menu:boolean,calm:boolean,time:number){
    const cam=this.camera
    const distance=menu?(calm?0:time*5):run.distance
    this.track.material.map!.offset.y=(distance%32-16)/32
    this.fields.update(distance,calm?0:time)
    const x=menu?0:run.x*laneWidth
    const jump=menu?0:run.height,duck=!menu&&run.slide>0
    const tuck=Math.min(1,jump*1.65)
    const phase=distance*1.55,stride=sin(phase)*(1-tuck),lift=cos(phase)*(1-tuck)
    this.hip.set(x,duck?.36:.87+.085*abs(lift)+jump,0)
    for(const i of [0,1] as const){
      const s=i?1:-1
      this.feet[i].set(x+s*.16,.115+jump+.22*tuck+max(0,lift*s)*(duck?0:.38),duck?-.57+s*.23:-s*stride*.45+.19*tuck)
      this.hands[i].set(x+s*(.39+.16*tuck),this.hip.y+(duck?-.12:.23-s*stride*.19+.35*tuck),duck?.32:s*stride*.43-.24)
    }
    const lean=menu||calm?0:(run.lane-run.x)*.15
    actor.cricket(this.hip,this.hands,this.feet,PI+.14*stride,PI-.2*stride,PI,duck?1.15:.32,lean,distance/10,1,false)
    if(menu)actor.root.rotation.y=PI+.38
    actor.root.visible=true
    cam.aspect=aspect
    cam.fov=menu?43:55
    const portrait=menu&&aspect<1.2
    if(menu){
      // Line the runner up with the character selector across aspect ratios.
      // Keep the hen visible beside the runner, clear of the title.
      const z=portrait?max(8.15,3.85/aspect):4.08
      const frame=aspect*tan(cam.fov*PI/360)
      const yaw=atan(-1.35/z)+atan(.51*frame)
      cam.position.set(1.35,1.51,z)
      cam.lookAt(1.35+z*tan(yaw),portrait?-.22:.84,0)
      const bird=1.35+(z+9.4)*tan(yaw-atan((portrait?.76:.135)*frame))
      this.obstacles.update(run,true,calm,time,x,jump,this.feet,bird)
    }else{
      const wide=max(1,1.05/aspect)
      cam.position.set(x*.28,3.25*wide,5.3*wide)
      cam.lookAt(x*.14,.99,-5.5*wide)
      this.obstacles.update(run,false,calm,time,x,jump,this.feet)
    }
    cam.updateProjectionMatrix()
    this.valley.position.copy(cam.position)
    this.valley.position.y+=17.5
    this.valley.position.z-=105
  }
}
