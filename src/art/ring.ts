import * as T from 'three'
import { BAGS, GATE, ROPES as R } from '../world'
import { Mill, S } from './metal'
import type { Match } from '../contracts'

const {PI,sin}=Math
const dark='#111721', graphite='#263043', steel='#a1adbd'
const red='#ff4323', blue='#119fee', ivory='#e7eaf2'

// Lighting is baked into one shared shader for all the merged truss, rope
// and pad geometry. Only the part *between* a fighter and the lens can fade.
export function venueMaterial(fade=false) {
  return new T.ShaderMaterial({
    side:T.DoubleSide,transparent:fade,depthWrite:!fade,
    uniforms:{p1:{value:new T.Vector3()},p2:{value:new T.Vector3()}},
    vertexShader:`
      attribute vec4 pigment;
      varying vec4 paint;
      varying vec3 at, N;
      void main(){
        at=(modelMatrix*vec4(position,1.)).xyz;
        paint=pigment;
        N=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
      }`,
    fragmentShader:`
      varying vec4 paint;
      varying vec3 at,N;
      uniform vec3 p1,p2;
      float visible(vec3 target){
        vec2 line=cameraPosition.xz-target.xz;
        float t=dot(at.xz-target.xz,line)/max(.001,dot(line,line));
        float nearBody=length(target.xz+line*t-at.xz);
        float lower=mix(target.y-.3,cameraPosition.y,t);
        float upper=mix(target.y+2.28,cameraPosition.y,t);
        float occludes=smoothstep(.0,.085,t)*(1.-smoothstep(.86,1.46,nearBody))
          *smoothstep(lower-.2,lower+.06,at.y)*(1.-smoothstep(upper,upper+.22,at.y));
        return 1.-occludes;
      }
      void main(){
        vec3 V=normalize(cameraPosition-at);
        vec3 n=normalize(N);
        float k=dot(n,normalize(vec3(.49,.87,.24)));
        float spec=pow(max(0.,dot(reflect(-V,n),normalize(vec3(.1,1.,.24)))),23.);
        vec3 color=paint.rgb*(.63+.2*n.y+.32*max(0.,k));
        color+=vec3(.5,.73,.98)*max(0.,-k)*.12;
        color+=vec3(.86,.9,1.)*spec*(paint.a<1.5?.08:.44);
        color+=vec3(.31,.37,.56)*pow(1.-abs(dot(n,V)),3.)*.27;
        if(paint.a==4.)color=paint.rgb*1.2+.1;
        float opacity=1.;
        ${fade?`opacity=min(visible(p1),visible(p2))*smoothstep(.38,1.22,distance(at,cameraPosition));
          if(opacity<.02)discard;`:''}
        gl_FragColor=vec4(color,opacity);
      }`,
  })
}

function ropes(m:Mill,start:number,end:number) {
  const cord=(y:number,x1:number,x2:number,r:number,color:string,kind:number=S.soft)=>
    m.rod([x1,y,R],[x2,y,R],r,color,kind,r,12)
  for(const [i,y] of [.38,.69,1,1.31].entries()){
    cord(y,start,end,.025,[blue,ivory,ivory,red][i])
    for(const d of [-1,1]){
      const edge=d===1?end:start
      cord(y,edge,edge-.18*d,.036,dark)
      for(const off of [.025,.16])cord(y,edge-d*off,edge-d*(off+.018),.038,steel,S.metal)
    }
  }
}

function corner(m:Mill,x:number,z:number) {
  const color=x<0?red:blue
  m.transform([R*x,0,R*z],[0,Math.atan2(-x,-z),0])
  m.rod([0,.01,0],[0,1.63,0],.103,graphite)
  m.rod([0,1.58,0],[0,1.65,0],.11,steel)
  m.rod([0,.01,0],[0,.16,0],.19,dark)
  m.rod([0,.16,0],[0,.18,0],.18,color,S.light)
  for(const y of [.38,.69,1,1.31]) {
    m.rod([0,y-.045,0],[0,y+.045,0],.127,steel)
    for(const d of [-1,1])m.rod([0,y,0],[d*.21,y,.21],.038,dark)
  }
  m.box([0,.89,.155],[.345,1.36,.23],color,S.soft,.064)
  m.box([0,.89,.263],[.28,1.23,.055],color,S.soft,.024)
  for(const y of [.34,1.43])m.box([0,y,.294],[.242,.016,.007],ivory,S.ink,0)
  for(let j=0;j<3;j++)m.box([0,1.04-j*.132,.297],[.18,.067,.01],ivory,S.ink,.004,[0,0,.43])
  m.end()
}

function bag(color:string,material:T.ShaderMaterial) {
  const m=new Mill()
  m.rod([0,.005,0],[0,.104,0],.41,dark,S.soft,.355,24)
  m.rod([0,.098,0],[0,.14,0],.354,color,S.light,.35,24)
  m.rod([0,.13,0],[0,.5,0],.12,steel)
  m.shell([[.39,.15,.15],[.475,.26,.26],[.53,.27,.27],[1.68,.27,.27],[1.74,.225,.225],[1.755,.16,.16]],graphite,S.soft,1,24)
  for(const y of [.57,.68,1.04,1.44,1.59])
    m.rod([0,y-.034,0],[0,y+.034,0],.273,y===1.04?ivory:color,S.cloth,.273,28)
  m.rod([0,1.711,0],[0,1.753,0],.257,color,S.light,.218,20)
  for(let i=0;i<4;i++){
    m.transform([0,0,0],[0,i*PI/2,0])
    m.ball([0,1.26,.256],[.118,.118,.039],color,S.enamel)
    m.ball([0,1.26,.277],[.059,.059,.026],ivory,S.light)
    m.end()
  }
  return m.mesh(material,'Heavy bag')
}

export class BoxingRing {
  readonly root=new T.Group()
  private material=venueMaterial(true)
  private gates:T.Mesh
  private bags=BAGS.map((pt,i)=>{
    const mesh=bag(i%2?red:blue,this.material)
    mesh.position.set(pt.x,0,pt.z)
    return {mesh,t:1,dx:0,dz:0}
  })
  constructor() {
    const m=new Mill(),g=new Mill()
    for(let i=0;i<4;i++) {
      const turn=i*PI/2
      m.transform([0,0,0],[0,turn,0])
      g.transform([0,0,0],[0,turn,0])
      ropes(g,-GATE,GATE)
      for(const d of [-1,1]) {
        ropes(m,d*GATE,d*(R-.21))
        for(const k of [GATE,3.12]) {
          m.box([k*d,.845,R],[.068,.996,.071],dark,S.soft,.015)
          for(const y of [.38,.69,1,1.31])
            m.box([k*d,y,R],[.074,.06,.076],steel,S.metal,.01)
        }
      }
      m.end();g.end()
    }
    for(const x of [-1,1])for(const z of [-1,1])corner(m,x,z)
    this.gates=g.mesh(this.material,'Rope gates')
    this.root.add(m.mesh(this.material,'Padded corners & ropes'),this.gates,...this.bags.map(b=>b.mesh))
  }
  training(on:boolean) {
    this.gates.visible=!on
    for(const b of this.bags)b.mesh.visible=on
  }
  strike(m:Match) {
    const [a,b]=m.fighters
    const target=this.bags.find(o=>o.mesh.position.x===b.x&&o.mesh.position.z===b.z)
    if(target){target.t=0;target.dx=b.x-a.x;target.dz=b.z-a.z}
  }
  update(match:Match,dt:number,roam:boolean) {
    const u=this.material.uniforms
    const [a,b]=match.fighters
    u.p1.value.set(a.x,a.y,a.z)
    if(!roam)u.p2.value.set(b.x,b.y,b.z)
    else {
      u.p2.value.copy(u.p1.value)
      for(const bag of this.bags) {
        bag.t=Math.min(bag.t+dt,1)
        const swing=sin(bag.t*19)*.27*Math.exp(-bag.t*5)
        bag.mesh.rotation.set(bag.dz*swing,0,-bag.dx*swing)
      }
    }
  }
}

/** Screen-printed canvas markings in fixed ring coordinates. */
export function canvasPrint() {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1536
  const c=canvas.getContext('2d')!
  c.scale(1.5,1.5)
  c.fillStyle='#303f57';c.fillRect(0,0,1024,1024)
  c.translate(512,512)
  for(let i=0;i<4;i++) {
    c.fillStyle=i===1||i===2?'#2185ca':'#dc432a'
    c.beginPath();c.moveTo(-512,-512);c.lineTo(-145,-512);c.lineTo(-512,-145);c.fill()
    c.fillStyle='#132435'
    c.rotate(-PI/4)
    c.fillRect(-260,-469,520,14)
    c.fillStyle='#c1cbd5'
    for(let k=0;k<9;k++)c.fillRect(-86+20*k,-508,11,19)
    c.rotate(PI/4)
    c.fillRect(-354,-489,708,2)
    c.fillRect(-334,-482,668,1)
    c.fillStyle='#d2dfeb'
    c.font='italic 900 22px Arial'
    c.textAlign='center'
    c.fillText('K I N E T I K',0,-446)
    for(const d of [-1,1]){
      c.fillRect(85*d-3,-462,7,19)
      c.fillRect(101*d-2,-462,3,19)
    }
    c.rotate(PI/2)
  }
  c.strokeStyle='#708098'
  for(const r of [216,222,265,372]){
    c.lineWidth=r===222?3:1
    c.beginPath();c.arc(0,0,r,0,2*PI);c.stroke()
  }
  for(let i=0;i<96;i++) {
    c.fillStyle=i%4?'#75869e':'#bccbdb'
    c.fillRect(-1,232,i%4?2:4,i%4?9:20)
    c.rotate(PI/48)
  }
  c.fillStyle='#8897ab'
  c.scale(4.3,4.3)
  c.translate(-31,-24)
  c.fill(new Path2D('M13 3h12L12 45H0zM29 3h10L26 45H16z M47 3h15L40 23l11 22H37L27 24z'))
  const map=new T.CanvasTexture(canvas)
  map.anisotropy=4
  return map
}
