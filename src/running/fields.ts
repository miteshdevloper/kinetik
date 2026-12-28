import * as T from 'three'
import { Paint, sides, seed } from './paint'
import { meadow, type Footprint } from './valley'

const {PI,sin,cos}=Math
const cream=0xfff2ce,plank=0x99552e,umber=0x57352b,roof=0x284164,red=0xe33e2e

function barn(p:Paint){
  // Shiplap, a braced double door, hayloft, ridge vent and a deep eave.
  p.box(0,1.98,0,6.5,4,6.8,0xc33025)
  for(let i=-7;i<=7;i++){
    const rise=1.84-Math.abs(i)*.24
    p.box(i*.43,2+rise/2,0,.416,4+rise,6.86,i%3===0?0xdf3d2e:0xf44d31)
  }
  for(const s of sides){
    for(let i=-6;i<=6;i++)p.box(s*3.26,2,i*.52,.05,3.83,.493,i%2?0xca3625:0xe5452c)
    p.box(s*3.22,1.95,3.46,.19,3.96,.19,cream)
    p.box(s*3.22,2,-3.43,.19,4,.17,cream)
    p.box(s*3.26,.25,0,.18,.28,7,0xb83d24)
    for(const z of [-1.75,1.75]){
      p.box(s*3.34,2,z,.13,1.65,1.57,cream)
      p.box(s*3.42,2,z,.04,1.38,1.32,0x315069)
      p.box(s*3.45,2,z,.04,1.44,.08,cream)
      p.box(s*3.45,2,z,.04,.09,1.42,cream)
      p.box(s*3.43,1.17,z,.31,.1,1.78,cream)
    }
    p.box(s*1.79,4.94,0,4.24,.34,7.68,roof,-s*.52)
    p.box(s*1.79,4.9,3.85,4.27,.22,.13,cream,-s*.52)
    for(let k=-4;k<=4;k++)p.box(s*1.79,5.11,k*.86,4.26,.09,.065,0x486180,-s*.52)
    p.box(s*1.63,1.58,3.53,.19,3.2,.21,cream)
    p.box(s*1.92,4.44,3.53,1.58,.14,.15,cream,-s*.62)
  }
  p.box(0,3.88,3.52,6.5,.2,.17,cream)
  p.box(0,4.83,3.49,1.28,1.28,.13,cream)
  p.box(0,4.83,3.59,1.03,1.03,.09,0x471f26)
  for(let j=0;j<4;j++)p.box(0,4.45+.21*j,3.66,1.07,.08,.06,0xbd3e27)
  p.box(0,1.5,3.49,3,3.17,.1,0x88251e)
  p.box(0,3.18,3.57,3.83,.25,.26,cream)
  p.box(0,1.5,3.58,.12,3,.15,cream)
  for(const s of sides)p.box(0,1.55,3.63,4.22,.16,.08,cream,s*.765)
  p.box(0,6.02,0,.25,.25,7.9,0x56728d)
  p.box(0,6.1,-.23,1.22,1.76,1.22,cream)
  p.box(0,6.54,.4,.84,.66,.05,0x48242b)
  p.shape('peak',[0,7.22,-.23],[1.15,.95,1.15],roof)
}

function silo(p:Paint){
  p.shape('post',[0,3.82,0],[1.56,7.72,1.56],0xc7dbe1)
  for(let i=0;i<=5;i++)p.shape('post',[0,1.5*i+.12,0],[1.62,.105,1.62],0x64799a)
  p.shape('oval',[0,7.68,0],[1.61,1.22,1.61],red)
  p.shape('post',[0,8.98,0],[.22,.34,.22],roof)
  for(const x of [-.22,.22])p.box(x,3.87,1.61,.052,7.72,.052,roof)
  for(let i=0;i<15;i++)p.box(0,.4+i*.5,1.62,.48,.045,.045,roof)
}

function windmill(p:Paint){
  const base=0xf9e2b0
  p.shape('post',[0,1.45,0],[2,2.96,2],0xbb8462)
  p.shape('post',[0,4.41,0],[1.68,3.08,1.68],base)
  p.shape('post',[0,6.6,0],[1.37,1.48,1.37],cream)
  p.shape('post',[0,3,0],[2.22,.24,2.22],umber)
  p.shape('post',[0,7.29,0],[1.65,.24,1.65],roof)
  p.shape('peak',[0,8.29,0],[1.85,2.1,1.85],red)
  p.box(0,1,1.88,1.24,2,.24,umber)
  for(const s of sides)p.box(s*.8,4.45,1.46,.46,.86,.22,roof)
}

function sails(){
  const p=new Paint()
  for(let i=0;i<4;i++){
    const a=PI/2*i
    p.box(sin(a)*2.34,cos(a)*2.34,0,.16,4.75,.16,umber,-a)
    p.box(sin(a)*3.1+.41*cos(a),cos(a)*3.1-.41*sin(a),0,.81,3.24,.076,cream,-a)
    for(let k=0;k<=5;k++){
      const t=1.5+k*.631
      p.box(sin(a)*t+.41*cos(a),cos(a)*t-.41*sin(a),.05,.94,.068,.1,k===5?red:plank,-a)
    }
    p.box(sin(a)*3.1+.84*cos(a),cos(a)*3.1-.84*sin(a),0,.076,3.28,.12,plank,-a)
  }
  p.shape('post',[0,0,.14],[.48,.39,.48],red,[PI/2,0,0])
  p.shape('post',[0,0,.4],[.22,.25,.22],cream,[PI/2,0,0])
  return p.mesh('Windmill sails')
}

function appleTree(p:Paint,random:()=>number){
  p.shape('post',[0,1.42,0],[.29,3,.29],plank)
  for(const s of sides){
    p.beam([0,1.56,0],[s*1.2,3,0],.26,.27,plank)
    p.shape('leaf',[s*1.02,3.33,.22],[1.38,1.46,1.57],s===1?0x44954c:0x76b82e,[0,random()*2,.22*s])
  }
  p.shape('leaf',[.28,4.42,-.52],[1.88,1.62,1.84],0x8fc936,[0,random()*3,.15])
  p.shape('leaf',[-.21,3.86,.71],[1.42,1.25,1.37],0x64ad36)
  for(let k=0;k<7;k++){
    const a=k*1.5
    p.shape('tuft',[sin(a)*1.22,3.5+.58*cos(a),1.36+random()*.33],[.14,.16,.14],0xff5028)
  }
}

function hay(p:Paint){
  // Rolled bales, with dark edges and a coiled centre.
  p.shape('post',[0,.79,0],[.82,1.46,.82],0xf4ad33,[PI/2,0,0])
  for(const s of sides)p.shape('post',[0,.79,s*.47],[.85,.084,.85],0xba6428,[PI/2,0,0])
  for(let j=0;j<5;j++){
    const r=.705-.15*j
    p.shape('post',[0,.79,.74+j*.016],[r,.024,r],j%2?0xdaa030:0xffd453,[PI/2,0,0])
  }
}

function verge(p:Paint,s:number,random:()=>number){
  for(let i=0;i<8;i++){
    const z=-4*i,x=s*5.18
    p.box(x,.67,z,.24,1.42,.24,plank)
    p.box(x,1.27,z,.28,.18,.28,cream)
    p.box(x,1.13,z,.25,.096,.25,0xf05429)
    for(const y of [.43,.96]){
      p.box(s*5.11,y,z-2,.11,.162,4.02,cream)
      p.box(s*5.11,y-.1,z-2,.12,.052,4.02,0xb97543)
      p.box(s*5.035,y,z,.064,.064,.064,umber)
    }
    for(let j=0;j<6;j++){
      const x=s*(5.52+random()*.75),t=z-random()*4
      const h=.15+.35*random()
      p.shape('tuft',[x,.12,t],[h*1.32,h,h*1.42],j%2?0x4b9e34:0x7eb42f)
      p.shape('tuft',[s*(4.95+.15*random()),.05,t],[.065,h*.64,.08],0x689f2a,[0,0,random()-.5])
      if(j%2)continue
      const tall=i%4===1,hue=tall?0xffbd11:j===4?0xff7055:0xfffadb
      const y=tall?1.2+random()*.65:h+.21,r=tall?.25:.13
      p.box(x,y*.5,t,.045,y,.045,0x478534)
      p.shape('leaf',[x,y,t],[r,r,r*.52],hue,[0,-s*.64,0])
      p.shape('tuft',[x-s*r*.39,y,t+r*.4],[r*.56,r*.56,r*.48],tall?0x773822:0xffaa0d)
    }
  }
}

/** Recycle the same six 32 m sections. All details outside the fences
 * are purely visual; no course random numbers or collision data are used. */
export class Fields {
  private sections:T.Group[]=[]
  private rotors:T.Mesh[]=[]
  private grass:T.Texture
  constructor(scene:T.Scene){
    const random=seed(908), blades=sails()
    const shadows:Footprint[]=[]
    for(let i=0;i<6;i++){
      const p=new Paint(),group=new T.Group()
      this.sections.push(group)
      for(const s of sides){
        const foot=(x:number,z:number,r:number,h:number)=>shadows.push([x,z-32*i,r,h])
        const orchard=(x:number,z:number,size:number)=>{
          p.at(x,0,z,-s*.64,size,()=>appleTree(p,random))
          foot(x,z,size*2.45,size*4.7)
        }
        verge(p,s,random)
        const kind=(i+(s===1?0:1))%3
        if(kind===0){
          p.at(s*12,0,-18,-s*.7,1,()=>barn(p))
          foot(s*12,-18,5.65,6.4)
          p.at(s*16,0,-23,0,1,()=>silo(p))
          foot(s*16,-23,2.15,8.5)
          p.at(s*8,0,-12,-s*.32,1,()=>hay(p))
          foot(s*8,-12,1.35,1.6)
        }else if(kind===1){
          p.at(s*15,0,-24,0,1,()=>windmill(p))
          foot(s*15,-24,3.4,8.6)
          const rotor=blades.clone()
          rotor.position.set(s*15,6.67,-22.04)
          this.rotors.push(rotor)
          group.add(rotor)
          for(let j=0;j<3;j++){
            p.at(s*(8.5+j%2*1.7),j===2?1.43:0,-19-j*.23,-s*.26,1,()=>hay(p))
          }
          foot(s*9.3,-19,2.1,2.8)
        }else{
          // Rows of ripening wheat; break up the silhouette with ears of grain.
          for(let k=0;k<6;k++){
            const x=s*(8+k*1.43)
            p.box(x,.36,-15,1.16,.72,19,0xd48629)
            for(let j=0;j<12;j++){
              const z=-6-j*1.57
              p.shape('tuft',[x,.73,z],[.8,.44+random()*.21,1.5],k%2?0xffcf48:0xf9bd2e)
              if(k>1&&j>0&&j<11)continue
              for(let n=0;n<5;n++){
                const dx=k<2?-s*.54:n*.24-.48,dz=k<2?n*.29-.58:j===0?.49:-.49
                const tip=1.04+.23*sin(j*15+n*13+k)
                p.shape('tuft',[x+dx,tip*.56,z+dz],[.09,tip*.59,.092],0xffd041,[0,0,.18*sin(j+n)])
                p.shape('tuft',[x+dx,tip,z+dz],[.097,.24,.11],n%2?0xffed83:0xffc51b,[0,0,.16])
              }
            }
          }
          orchard(s*9,-9,.94)
        }
        orchard(s*(9+random()*3),-3.2,.86+random()*.44)
        orchard(s*(9+random()*2),-28,.66+random()*.4)
        for(let k=0;k<7;k++){
          const top=3+random()*6,x=s*(19+random()*6),z=-k*4.65
          p.shape('peak',[x,top*.32,z],[2.57,top,2.57],0x298058)
          p.shape('peak',[x,top*.71,z],[1.92,top*.72,1.92],0x50a851)
        }
        p.shape('leaf',[s*42,-5,-16],[19,12+4*random(),26],i%2?0x72a85d:0x8bbf4b)
      }
      group.add(p.mesh(`Orchard ${i+1}`))
      scene.add(group)
    }
    const base=meadow(shadows)
    this.grass=base.material.map!
    scene.add(base)
  }
  update(distance:number,t:number){
    this.grass.offset.y=(distance%192-16)/192
    for(const [i,group] of this.sections.entries()){
      const z=(distance+96-32*i+192)%192-96
      group.position.z=z
      group.visible=z<48
    }
    for(const [i,rotor] of this.rotors.entries())rotor.rotation.z=.48+i*.55-t*.57
  }
}
