import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Seat } from '../contracts'
import type { BatterPose } from './stance'

const V=T.Vector3
const up=new V(0,1,0), a=new V(), b=new V(), side=new V(), back=new V()
const center=new V(), size=new V(), q=new T.Quaternion(), m=new T.Matrix4()
const rubber=new T.Color('#152131'), ivory=new T.Color('#f4f2e8'), silver=new T.Color('#abbcd1'), lime=new T.Color('#d3ff52')
const shape=new RoundedBoxGeometry(1,1,1,2,.31)
const material=new T.MeshStandardMaterial({roughness:.59,metalness:.09})

/** One instanced draw for an articulated glove. There is no finger tracking:
 * fingers close around the handle while gripping and stay loosely open when
 * the hand is free or the bat is on the ground. */
export class BattingGlove {
  readonly mesh=new T.InstancedMesh(shape,material,48)
  private points=Array.from({length:21},()=>new V())
  private count=0
  constructor(private i:Seat) {
    this.mesh.name=i?'Right articulated glove':'Left articulated glove'
    this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  }

  private segment(from:T.Vector3,to:T.Vector3,width:number,color:T.Color,pad=0) {
    center.lerpVectors(from,to,.5)
    a.subVectors(to,from)
    size.set(width,a.length()+pad,width*.92)
    q.setFromUnitVectors(up,a.normalize())
    this.mesh.setMatrixAt(this.count,m.compose(center,q,size))
    this.mesh.setColorAt(this.count++,color)
  }

  update(pose:BatterPose,holding:boolean) {
    const l=pose.limbs[this.i], d=this.i?1:-1, p=this.points
    const onHandle=holding&&(this.i===1||pose.paired)
    this.mesh.position.addVectors(pose.hip,l.target)
    p[0].subVectors(l.cuff,l.target)
    side.copy(onHandle?pose.axis:l.axis)
    back.crossVectors(side,l.direction).normalize().multiplyScalar(d)
    for(let finger=0;finger<5;finger++) {
      const base=1+finger*4
      const curl=onHandle?1:.32
      const wrap=onHandle?T.MathUtils.smoothstep(curl,.16,.77):0
      const lateral=finger===0?.065:(2.5-finger)*.032
      for(let k=0;k<4;k++) {
        const j=base+k
        p[j].copy(p[0]).addScaledVector(side,lateral)
          .addScaledVector(l.direction,finger===0?.038+.021*k:.105+.034*k)
          .addScaledVector(back,(finger===0?-.024:.014)+.004*k*k)
        if(wrap>0) {
          // Finger roots sit beside the handle, distal joints wrap under
          // the blade face. Use the live wrist to orient the supporting hand.
          const radius=finger===0?.054:.047
          const theta=finger===0?-.27-k*.63:1.13+k*(.79+.26*curl)
          b.copy(back).multiplyScalar(Math.sin(theta)*radius)
            .addScaledVector(l.direction,-Math.cos(theta)*radius)
            .addScaledVector(side,lateral-(finger===0?k*.012:0))
          p[j].lerp(b,wrap)
        }
      }
    }
    this.count=0
    for(let finger=0;finger<5;finger++) {
      const base=1+finger*4
      const width=finger===0?.036:finger===4?.027:.031
      this.segment(p[0],p[base],finger===0?.053:.049,rubber,.022)
      for(let k=0;k<3;k++) {
        const j=base+k
        this.segment(p[j],p[j+1],width+.003,rubber,.017)
        this.segment(p[j],p[j+1],width+.006,k===1?silver:ivory,.006)
      }
    }
    // A padded back and contrast seams join the metacarpals at the cuff.
    this.segment(p[5],p[17],.047,ivory,.021)
    const s=p[0]
    b.lerpVectors(s,p[9],.28)
    this.segment(s,b,.095,rubber,.024)
    b.lerpVectors(s,p[9],.14)
    this.segment(s,b,.098,lime,.003)
    this.mesh.count=this.count
    this.mesh.instanceMatrix.needsUpdate=true
    this.mesh.instanceColor!.needsUpdate=true
  }
}
