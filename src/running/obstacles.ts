import * as T from 'three'
import type { Run } from './game'
import { Paint, laneWidth, sides, texture } from './paint'

const {PI,sin,cos,abs}=Math
const ink=0x132542,ivory=0xfff6de,white=0xffffff,red=0xf62732,gold=0xffaf0c

/** Each part is shared by all visible obstacles. Four rows can be in view,
 * with three lanes per row; leave room for a row passing the lens. */
class Instances {
  readonly mesh:T.InstancedMesh
  private obj=new T.Object3D()
  constructor(scene:T.Scene,source:T.Mesh,capacity=16){
    const mesh=this.mesh=new T.InstancedMesh(source.geometry,source.material,capacity)
    mesh.name=source.name
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.count=0
    scene.add(mesh)
  }
  place(x:number,y:number,z:number,tilt=0,yaw=0,w=1,h=1,d=1){
    const o=this.obj,m=this.mesh
    o.position.set(x,y,z)
    o.rotation.set(0,yaw,tilt,'YXZ')
    o.scale.set(w,h,d)
    o.updateMatrix()
    m.setMatrixAt(m.count++,o.matrix)
    m.instanceMatrix.needsUpdate=true
  }
}

function hen(){
  const p=new Paint()
  p.shape('oval',[0,0,0],[1,.92,.9],ivory)
  p.shape('oval',[0,-.13,.35],[.83,.7,.61],0xffedbf)
  for(const s of sides){
    p.shape('oval',[s*.33,.45,-.75],[.27,.69,.29],white,[-.9,0,-s*.29])
    p.shape('oval',[s*.31,.34,.49],[.46,.44,.43],white)
    p.shape('oval',[s*.53,-.5,-.07],[.27,.32,.32],0xffe7b6)
  }
  for(let j=-1;j<=1;j++)p.shape('oval',[j*.3,.25,.84],[.21,.33,.14],ivory,[0,0,j*.3])
  return p.mesh('Hen · breast and tail')
}
function head(){
  const p=new Paint()
  p.shape('oval',[0,0,0],[.843,.82,.765],white)
  p.shape('oval',[0,-.35,.025],[.78,.57,.69],white)
  for(const s of sides){
    p.shape('oval',[s*.38,.096,.638],[.169,.223,.118],0x232137,[0,s*.32,0])
    p.shape('oval',[s*.38-.04,.172,.747],[.056,.065,.029],white)
    p.shape('oval',[s*.38+.058,.031,.744],[.027,.026,.013],0x87dbff)
    p.shape('oval',[s*.566,-.13,.534],[.153,.078,.043],0xff8c74,[0,s*.65,0])
    p.shape('oval',[s*.357,.38,.557],[.16,.045,.066],0x523339,[0,s*.29,s*.35])
    p.shape('oval',[s*.095,-.46,.7],[.151,.252,.138],red,[0,0,s*.28])
  }
  p.shape('oval',[0,-.234,.843],[.268,.125,.238],0xfb7111)
  p.shape('oval',[0,-.136,.886],[.304,.048,.27],0x7d341e)
  p.shape('oval',[0,-.072,.886],[.321,.138,.311],0xffbd12)
  for(const s of sides)p.shape('oval',[s*.116,-.016,1.133],[.031,.026,.04],0xb75d1c)
  for(let j=0;j<3;j++){
    p.shape('oval',[0,.75-j*.034,.29-.36*j],[.178,.46-j*.053,.24],j===0?0xff3042:red,[-.38,0,.07])
  }
  return p.mesh('Hen · comb, beak and face')
}
function wing(s:number){
  const p=new Paint()
  p.shape('oval',[s*.2,-.15,0],[.285,.49,.65],0xfff6da)
  for(let j=-1;j<=1;j++){
    p.shape('oval',[s*.24,-.42,j*.32],[.27,.426-.083*abs(j),.247],j===0?white:ivory,[.35*j,0,.07*s])
  }
  return p.mesh('Hen · wing feathers')
}
function feet(){
  const p=new Paint()
  for(const s of sides){
    p.shape('post',[s*.42,.37,0],[.092,.58,.092],0xf58a15)
    p.shape('oval',[s*.42,.15,0],[.185,.12,.2],gold)
    for(let j=-1;j<=1;j++)p.shape('oval',[s*.42+.127*j,.1,.165],[.091,.083,.24],gold,[0,j*.55,0])
  }
  return p.mesh('Hen · feet')
}

function gate(jump:boolean){
  const p=new Paint()
  const y=jump?.48:1.94,h=jump?.76:1.18
  const stripe=jump?0xffd521:0x18dcff,edge=jump?0xf89412:0x0085e8
  p.box(0,y,0,2.85,h,.4,edge)
  p.box(0,y,.105,2.78,h,.31,stripe)
  p.box(0,y,.267,2.61,h-.13,.045,ink)
  p.box(0,y+h*.5,.09,2.91,.07,.39,jump?0xfff59b:0xb5fdff)
  for(const s of sides){
    const x=s*1.385,top=y+h*.5
    p.box(x,top/2,0,.205,top,.34,ink)
    p.box(x,.126,0,.337,.25,.62,0x273a55)
    p.box(x,.051,0,.38,.1,.71,ink)
    p.box(x,top-.08,0,.28,.27,.48,edge)
    p.box(x,top+.056,0,.27,.078,.44,stripe)
    p.box(x,top-.07,.25,.127,.105,.08,white)
    p.shape('post',[x,y,.254],[.065,.084,.065],0x93aac7,[PI/2,0,0])
    for(let j=0;j<(jump?2:5);j++)p.box(x,.32+.213*j,.184,.19,.095,.03,stripe,s*.32)
    // Three high-contrast chevrons retain their meaning at a distance.
    for(const a of [-.815,0,.815]){
      p.box(a+s*.147,y,.303,jump?.443:.515,jump?.134:.185,.057,stripe,(jump?-1:1)*s*.73)
    }
    if(!jump){
      for(let j=-4;j<=4;j++)p.box(.29*j,y+s*.418,.3,.184,.053,.053,0x1997db)
    }
  }
  return p.mesh(jump?'Jump hurdle':'Duck gate')
}

function shadow(){
  const map=texture(96,96,c=>{
    const g=c.createRadialGradient(48,48,0,48,48,48)
    g.addColorStop(0,'#fff')
    g.addColorStop(.44,'#ffffffcc')
    g.addColorStop(.78,'#ffffff58')
    g.addColorStop(1,'#ffffff00')
    c.fillStyle=g;c.fillRect(0,0,96,96)
  })
  const m=new T.Mesh(new T.PlaneGeometry().rotateX(-PI/2),
    new T.MeshBasicMaterial({map,color:0x471f35,transparent:true,opacity:.57,depthWrite:false}))
  m.name='Contact shadows'
  return m
}

export class Obstacles {
  private parts:Instances[]=[]
  private add(source:T.Mesh,capacity?:number){
    const batch=new Instances(this.scene,source,capacity)
    this.parts.push(batch)
    return batch
  }
  private body:Instances
  private face:Instances
  private legs:Instances
  private wings:Instances[]
  private jump:Instances
  private duck:Instances
  private shade:Instances
  private dust:Instances
  constructor(private scene:T.Scene){
    this.body=this.add(hen())
    this.face=this.add(head())
    this.legs=this.add(feet())
    this.wings=sides.map(s=>this.add(wing(s)))
    this.jump=this.add(gate(true))
    this.duck=this.add(gate(false))
    this.shade=this.add(shadow(),64)
    const dust=new T.Mesh(new T.IcosahedronGeometry(1,0),
      new T.MeshBasicMaterial({color:0xffdfad,transparent:true,opacity:.49,depthWrite:false}))
    dust.name='Footfall dust'
    this.dust=this.add(dust)
  }
  private chicken(x:number,z:number,t:number){
    const flap=sin(t*9+x),bob=.085*abs(flap)
    this.shade.place(x,.012,z,0,0,2.94,1,2.09)
    this.shade.place(x+.53,.012,z+.47,0,.77,2.04,1,3.35)
    this.body.place(x,1.21+bob,z,.032*flap)
    this.face.place(x+.053*flap,2.1+bob,z+.17,-.099*flap,.18*sin(t*2.47+x))
    this.legs.place(x,0,z)
    for(const [i,s] of sides.entries()){
      this.wings[i].place(x+s*.76,1.51+bob,z+.09,s*(.53+.5*flap))
    }
  }
  update(run:Run,menu:boolean,calm:boolean,time:number,x:number,jump:number,feet:T.Vector3[],bird=0){
    for(const part of this.parts)part.mesh.count=0
    const t=calm?0:time
    if(menu){
      this.chicken(bird,-9.4,t)
    }else for(const o of run.obstacles){
      const z=run.distance-o.at,lane=o.lane*laneWidth
      if(z>1.12||z< -90)continue
      if(o.kind==='chicken')this.chicken(lane,z,t)
      else{
        const up=o.kind==='jump'
        const gate=up?this.jump:this.duck
        gate.place(lane,0,z)
        this.shade.place(lane+(up?.2:.45),.012,z+(up?.21:.67),0,0,3.77,1,1.36)
        for(const s of sides)this.shade.place(lane+s*1.39,.012,z,0,0,.71,1,1.12)
      }
    }
    const lean=(!menu&&run.slide?.19:.52)+jump*.31
    this.shade.place(x+lean,.012,lean,0,.78,.94,1,2.44)
    this.shade.place(x,.012,0,0,0,1.12-jump*.33,1,1.48-jump*.38)
    for(const f of feet)if(f.y<.39)this.shade.place(f.x,.013,f.z,0,0,.42,1,.71)
    if(calm||menu||jump>.02)return
    for(let i=0;i<12;i++){
      const life=(run.distance*.39+i*.263)%1,r=(1-life)*(.04+.05*abs(sin(i)))
      const side=i%2?1:-1
      this.dust.place(x+side*(.16+life*(.45+.2*cos(i))),.074+life*.22,.17+life*1.69,i,0,r,r,r)
    }
  }
}
