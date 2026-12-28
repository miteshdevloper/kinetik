import * as T from 'three'
import { armorMaterial, Mill, S } from '../art/metal'
import { looks } from '../art/palette'
import { venueMaterial } from '../art/ring'
import { gauntlet } from '../art/suit'
import { MID_PITCH, WICKET_Z } from './game'
import { monogram, print } from './stadium'
import { BattingGlove } from './gloves'
import { CREASE_X, GRIP_SPACING, type BatterPose } from './stance'
import type { BatGrip } from './grip'

const {PI,sin,cos,max,min}=Math
const V=T.Vector3
const up=new V(0,1,0)
const navy='#111925', lime='#d3ff52'
const side=new V(),wrist=new V()

/** Grain, pressed markings and a single wraparound label on the willow. */
function willow() {
  return print(384,1792,g=>{
    let seed=1296
    const rand=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296
    const finish=g.createLinearGradient(0,0,384,0)
    for(const [x,c] of [[0,'#bb773f'],[.06,'#f6bf77'],[.31,'#ffd697'],[.64,'#f6c583'],[.94,'#f8cc8a'],[1,'#cb844d']] as const)finish.addColorStop(x,c)
    g.fillStyle=finish;g.fillRect(0,0,384,1792)
    for(let i=0;i<460;i++){
      const x=rand()*400-8, y=rand()*2460-1200
      g.strokeStyle=i%2?'#6934081c':'#fffbe52b'
      g.lineWidth=rand()*2
      g.beginPath();g.moveTo(x,y)
      g.bezierCurveTo(x+sin(x)*4,y+570,x+.04*x,y+1155,x+cos(x)*4,y+1850)
      g.stroke()
    }
    for(let i=0;i<11;i++){
      g.strokeStyle='#a1622947';g.lineWidth=2
      g.beginPath();g.moveTo(11+35*i,0);g.lineTo(7+35*i,1792);g.stroke()
    }
    g.fillStyle='#132032';g.fillRect(0,0,384,35)
    g.fillStyle=lime;g.fillRect(0,37,384,12)
    const chevron=(y:number,h:number,c:string)=>{
      g.fillStyle=c
      g.beginPath()
      g.moveTo(0,y);g.lineTo(191,y-99);g.lineTo(384,y)
      g.lineTo(384,y+h);g.lineTo(191,y+h-99);g.lineTo(0,y+h)
      g.closePath();g.fill()
    }
    chevron(746,18,navy);chevron(783,38,navy);chevron(834,74,lime)
    chevron(906,1053,navy)
    chevron(955,17,'#516078')
    chevron(1024,500,'#212f43')
    chevron(1548,49,lime);chevron(1618,20,lime)
    monogram(g,70,995,244,lime)
    g.save()
    g.translate(192,1262);g.transform(1,0,-.16,1,0,0)
    g.textAlign='center';g.font='900 64px Arial'
    g.fillStyle='#f7fbff';g.fillText('KINETIK',0,0,334)
    g.font='bold 30px Arial';g.fillStyle=lime;g.fillText('P R O   /   0 1',0,64)
    g.restore()
    monogram(g,121,134,142,navy)
    for(let i=0;i<3;i++)chevron(325+i*26,13,navy)
  })
}

function blade() {
  // A flat striking face, rounded edges, a raised spine and a tapered splice.
  const geo=new T.BufferGeometry(),xyz:number[]=[],uv:number[]=[],tri:number[]=[]
  const rows=[
    [.088,.029,.025],[.121,.037,.028],[.146,.071,.031],[.18,.083,.034],
    [.49,.087,.044],[.7,.087,.041],[.889,.084,.027],[.926,.079,.024],[.938,.066,.021],
  ]
  const cols=[[-1,.6],[-.95,.91],[-.76,1],[0,1],[.76,1],[.95,.91],[1,.6]]
  for(const d of [1,-1]) {
    const offset=xyz.length/3
    for(const [j,[y,width,depth]] of rows.entries()){
      for(const [i,[x,v]] of cols.entries()){
        const z=d>0?v*depth*(1-.37*Math.abs(x)):v*-.023
        xyz.push(x*width,y,z)
        uv.push((1+x*d)*.5,(y-.088)/.85)
        const a=offset+j*cols.length+i,b=a+cols.length
        if(j<rows.length-1&&i<cols.length-1){
          if(d>0)tri.push(a,a+1,b,b,a+1,b+1)
          else tri.push(a,b,a+1,b,b+1,a+1)
        }
      }
    }
  }
  const half=rows.length*cols.length
  const join=(a:number,b:number)=>{
    const k=xyz.length/3
    for(const i of [a,b,a+half,b+half]) {
      xyz.push(xyz[3*i],xyz[3*i+1],xyz[3*i+2])
      uv.push(i<half?.015:.07,uv[i*2+1])
    }
    tri.push(k,k+1,k+2,k+1,k+3,k+2)
  }
  for(let i=0;i<rows.length-1;i++) {
    const l=cols.length
    join(i*l,(i+1)*l);join((i+2)*l-1,(i+1)*l-1)
  }
  for(let i=0;i<cols.length-1;i++) {
    join(i+1,i);join(half-cols.length+i,half-cols.length+i+1)
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(tri)
  geo.computeVertexNormals()
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({map:willow(),roughness:.51,side:T.DoubleSide}))
  mesh.name='Willow blade'
  return mesh
}

function handle() {
  const m=new Mill()
  m.rod([0,-.3,0],[0,.119,0],.026,navy,S.soft,.029,18)
  for(let i=0;i<47;i++){
    const y=-.292+i*.00874
    m.rod([0,y,0],[0,y+.004,0],.029,i%12<2?lime:'#31394b',S.soft,.030,14)
  }
  m.rod([0,-.308,0],[0,-.29,0],.036,lime,S.enamel,.035,20)
  m.rod([0,-.312,0],[0,-.307,0],.029,'#171720')
  m.rod([0,.087,0],[0,.115,0],.032,lime,S.soft,.033)
  return m.mesh(venueMaterial(),'Wrapped handle')
}

function mitt(dir:number) {
  const m=new Mill().transform([0,0,0],[0,0,0],[dir,1,1])
  const white='#e6e4db', grey='#a7adbc'
  m.box([.033,0,.031],[.106,.143,.099],navy,S.soft,.035)
  m.box([.057,-.006,.066],[.093,.14,.06],white,S.soft,.021,[0,.16,0])
  for(let j=0;j<4;j++){
    const y=-.055+j*.036
    m.box([.026,y,-.012],[.116,.038,.098],navy,S.soft,.016)
    m.box([.045,y,-.027],[.082,.033,.068],white,S.soft,.012,[0,-.24,0])
    m.box([-.017,y,-.043],[.046,.033,.043],grey,S.soft,.01,[0,.35,0])
    m.box([-.035,y,.002],[.039,.033,.069],white,S.soft,.012,[0,-.11,0])
    m.box([.068,y,.026],[.056,.029,.05],grey,S.soft,.009)
    m.box([.082,y,.029],[.033,.03,.033],j?white:lime,S.enamel,.008)
  }
  m.box([-.012,.033,.052],[.098,.058,.054],navy,S.soft,.02,[0,.21,.25])
  m.box([-.038,.023,.054],[.077,.05,.048],white,S.soft,.017,[0,-.25,.32])
  m.box([.069,-.008,.085],[.064,.12,.036],navy,S.cloth,.008,[0,.1,0])
  for(let j=0;j<3;j++)m.box([.065,.018-j*.018,.105],[.042,.009,.007],lime,S.light,.002,[0,0,.31])
  return m.end()
}

/** The handle pivot is the centre of the right palm. The second hand sits
 * above it on the grip (towards the end cap, away from the blade). */
export class VirtualBat {
  readonly root=new T.Group()
  readonly gloves=new T.Group()
  private display=new T.Group()
  private limbs=new T.Group()
  readonly articulated=[new BattingGlove(0),new BattingGlove(1)]
  private pickup=new T.Mesh(new T.RingGeometry(.118,.142,36),new T.MeshBasicMaterial({
    color:lime,transparent:true,opacity:.9,depthWrite:false,side:T.DoubleSide,
  }))
  private material=armorMaterial('#c5ff62',1)
  private arms:T.Mesh[]=[]
  private look=-1

  constructor() {
    this.root.name='Virtual cricket bat'
    this.gloves.add(mitt(1).mesh(this.material,'Right glove'),mitt(-1).mesh(this.material,'Left glove'))
    this.gloves.children[1].position.y=-GRIP_SPACING
    this.material.uniforms.lobby.value=0
    this.root.add(blade(),handle(),this.gloves)
    this.pickup.rotation.x=-PI/2
    this.display.add(this.root,this.limbs,this.pickup,...this.articulated.map(g=>g.mesh))
  }
  addTo(parent:T.Group) { parent.add(this.display) }

  private armsFor(look:number) {
    if(this.look===look)return
    this.look=look
    for(const mesh of this.arms)mesh.geometry.dispose()
    this.material.uniforms.edgeColor.value.set(looks[look].light).convertLinearToSRGB()
    this.arms=[1,-1].map(d=>gauntlet(look,d).mesh(this.material,'Batting arm'))
    this.limbs.clear().add(...this.arms)
  }

  pose(at:T.Vector3,axis:T.Vector3,roll:number,look:number,first:boolean,both:boolean) {
    this.display.scale.x=1
    this.display.scale.z=1
    this.display.position.x=0
    this.pickup.visible=false
    for(const g of this.articulated)g.mesh.visible=false
    this.root.position.copy(at)
    this.root.quaternion.setFromUnitVectors(up,axis.normalize())
    this.root.rotateY(roll)
    this.gloves.visible=this.limbs.visible=first
    this.gloves.children[1].visible=both
    if(!first)return
    this.armsFor(look)
    for(const [i,arm] of this.arms.entries()) {
      const dir=i?-1:1
      arm.visible=!i||both
      if(!arm.visible)continue
      wrist.set(.062*dir,i?-GRIP_SPACING:0,.073).applyQuaternion(this.root.quaternion).add(at)
      side.set(i?-.44:.86,.55,.54).sub(wrist)
      arm.scale.set(.77,side.length()/.327,.77)
      arm.quaternion.setFromUnitVectors(up,side.normalize())
      arm.position.copy(wrist).addScaledVector(side,arm.scale.y*.327)
    }
  }

  track(pose:BatterPose,handle:BatGrip,look:number,first:boolean,menu:boolean,t:number,sign:number) {
    this.display.scale.x=sign
    this.display.scale.z=menu?-1:1
    this.display.position.x=menu?-CREASE_X*sign:0
    this.root.position.copy(handle.holding?pose.grip:handle.dropped.position)
    this.root.quaternion.copy(handle.holding?pose.rotation:handle.dropped.rotation)
    this.gloves.visible=false
    this.gloves.children[1].visible=false
    this.limbs.visible=first
    this.pickup.visible=!handle.holding
    if(this.pickup.visible) {
      this.pickup.position.copy(this.root.position)
      this.pickup.position.y=.011
      this.pickup.scale.setScalar(1+.08*sin(t*5))
      this.pickup.material.color.set(handle.near?lime:'#ffe7a7')
    }
    for(const glove of this.articulated) {
      glove.mesh.visible=true
      glove.update(pose,handle.holding)
    }
    if(!first)return
    this.armsFor(look)
    for(const [i,arm] of this.arms.entries()) {
      const l=pose.limbs[i?0:1]
      arm.visible=true
      arm.position.addVectors(l.elbow,pose.hip)
      side.subVectors(l.elbow,l.cuff)
      arm.scale.set(.77,side.length()/.327,.77)
      arm.quaternion.setFromUnitVectors(up,side.normalize())
    }
  }
}

export function redBall() {
  const mesh=new T.Mesh(new T.SphereGeometry(1,32,20),new T.ShaderMaterial({
    vertexShader:`
      varying vec3 local, n, v;
      void main(){
        local=position;
        n=normalMatrix*normal;
        vec4 p=modelViewMatrix*vec4(position,1.);
        v=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 local, n, v;
      void main(){
        vec3 N=normalize(n), V=normalize(v);
        vec3 L=normalize(vec3(-.35,.7,.62));
        float rim=1.-max(dot(N,V),0.);
        float y=abs(local.y);
        float detail=1.-smoothstep(.06,.18,fwidth(local.y));
        float stitch=step(.23,fract(atan(local.x,local.z)*7.16+local.y*2.));
        float stripe=(1.-smoothstep(.012,.027,abs(y-.082)))*stitch;
        float seam=max(1.-smoothstep(.031,.046,y),stripe);
        vec3 leather=mix(vec3(1.,.065,.031),vec3(1.,.87,.62),seam*detail);
        vec3 light=vec3(.67,.32,.28)+vec3(.53,.86,.91)*max(0.,dot(N,L));
        float spec=pow(max(0.,dot(N,normalize(L+V))),38.);
        gl_FragColor=vec4(leather*light+.72*spec+vec3(.98,.81,.36)*pow(rim,2.3),1.);
      }`,
  }))
  mesh.name='Seamed ball'
  return mesh
}

function wicket() {
  const m=new Mill()
  for(const x of [-.128,0,.128]) {
    m.rod([x,.002,0],[x,.758,0],.024,'#fff0c6',S.enamel,.023,14)
    for(const y of [.048,.229,.512,.679]){
      m.rod([x,y,0],[x,y+.052,0],.0247,navy,S.soft)
      m.rod([x,y+.034,0],[x,y+.05,0],.025,lime,S.light)
    }
  }
  return m.mesh(venueMaterial(),'Stumps')
}

export class Wickets {
  readonly root=new T.Group()
  private bails:T.Mesh[]=[]
  constructor() {
    const front=wicket(),far=front.clone()
    front.position.z=WICKET_Z;far.position.z=MID_PITCH*2-WICKET_Z
    this.root.add(front,far)
    const bail=new Mill().rod([-.068,0,0],[.068,0,0],.011,'#f7da9e')
      .rod([-.041,0,0],[.041,0,0],.018,'#ff5228',S.light).mesh(venueMaterial(),'Bail')
    for(const d of [-1,1]) {
      const a=bail.clone()
      a.position.set(d*.064,.77,far.position.z)
      this.bails.push(bail.clone())
      this.root.add(a,...this.bails.slice(-1))
    }
  }
  update(miss:number) {
    const t=min(.77,max(0,miss-.115))
    for(const [i,bail] of this.bails.entries()) {
      const d=i?1:-1
      bail.position.set(d*(.064+t*(1.07+i*.37)),max(.025,.77+(2.12+i*.46)*t-5.48*t*t),WICKET_Z+t*1.07)
      bail.rotation.set(t*15*d,t*7,t*23)
    }
  }
}

export function fielder() {
  const m=new Mill(), blue='#309cfc', pad='#d8ebff', sock='#213b6e'
  // Low-detail outfield kits keep distant players to one draw per fielder.
  m.transform([0,.84,0],[.25,0,0])
  m.shell([[0,.175,.144],[.24,.18,.125],[.46,.234,.155],[.566,.167,.139]],blue)
  m.box([0,.476,.134],[.376,.046,.04],pad,S.soft,0)
  m.ball([0,.729,0],[.146,.188,.15],pad,S.enamel,[0,0,0],10)
  m.box([0,.735,.125],[.246,.115,.11],navy,S.lens,.022)
  m.box([0,.752,.179],[.202,.022,.015],'#51ffff',S.light,0)
  m.end()
  for(const d of [-1,1]){
    const x=.28*d
    m.ball([x,1.3,.116],[.107,.112,.116],blue,S.enamel,[0,0,0],8)
    m.rod([x,1.29,.116],[x*1.26,1,.225],.081,blue)
    m.rod([x*1.26,1,.225],[x*.29,.84,.46],.068,pad)
    m.ball([x*.29,.84,.46],[.083,.095,.1],sock,S.soft,[0,0,0],8)
    m.rod([.116*d,.89,0],[x,.49,.143],.116,sock,S.cloth,.096)
    m.rod([x,.49,.143],[x*1.41,.08,-.04],.098,blue,S.enamel,.063)
    m.box([x*1.41,.065,0],[.149,.13,.272],pad,S.soft,0)
  }
  return m.mesh(venueMaterial(),'Fielder')
}

/** A thin, fading ribbon sampled in seconds, independent of display FPS. */
export function ribbon() {
  const count=16, geo=new T.BufferGeometry()
  const positions=new T.BufferAttribute(new Float32Array((count+1)*6),3)
  const uv=[],indices=[]
  for(let i=0;i<=count;i++) {
    uv.push(0,i/count,1,i/count)
    const a=i*2
    if(i<count)indices.push(a,a+1,a+2,a+2,a+1,a+3)
  }
  geo.setAttribute('position',positions)
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  const shader=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{power:{value:0}},
    vertexShader:`varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 v;
      uniform float power;
      void main(){
        float a=1.-abs(2.*v.x-1.);
        vec3 core=mix(vec3(1.,.44,.12),vec3(.86,1.,.23),power);
        gl_FragColor=vec4(mix(core,vec3(1.,.98,.85),a*a),pow(1.-v.y,1.12)*a*.92);
      }`,
  })
  const mesh=new T.Mesh(geo,shader)
  mesh.frustumCulled=false
  const normal=new V(),p=new V(),prev=new V(),eye=new V()
  return {
    mesh,
    update(camera:T.Camera,sample:(age:number)=>{x:number;y:number;z:number},hit:boolean,width:number) {
      shader.uniforms.power.value=hit?1:0
      for(let i=0;i<=count;i++) {
        const f=i/count
        const v=sample(f*(hit?.22:.12))
        p.set(v.x,v.y,v.z)
        if(i===0)prev.copy(p)
        eye.subVectors(camera.position,p)
        normal.subVectors(p,prev).cross(eye).normalize()
        const size=width*(1-f)*(.78+.22*cos(PI*f))
        positions.setXYZ(i*2,p.x+normal.x*size,p.y+normal.y*size,p.z+normal.z*size)
        positions.setXYZ(i*2+1,p.x-normal.x*size,p.y-normal.y*size,p.z-normal.z*size)
        prev.copy(p)
      }
      positions.needsUpdate=true
    },
  }
}
