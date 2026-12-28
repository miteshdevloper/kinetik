import * as T from 'three'
import { laneWidth, seed, sides, texture } from './paint'

const {PI,sin,cos}=Math
type Brush=CanvasRenderingContext2D
function oval(c:Brush,x:number,y:number,rx:number,ry:number,color:string,angle=0){
  c.fillStyle=color
  c.beginPath()
  c.ellipse(x,y,rx,ry,angle,0,PI*2)
  c.fill()
}

/** Paint the far landscape once. The sky follows the lens; real trees,
 * barns, crops and the windmill in front of it provide the parallax. */
export function sky(){
  const random=seed(799)
  const map=texture(3072,1024,c=>{
    c.translate(1536,640)
    const sky=c.createLinearGradient(0,-410,0,20)
    sky.addColorStop(0,'#156bc7')
    sky.addColorStop(.43,'#42acfa')
    sky.addColorStop(.70,'#99e5ff')
    sky.addColorStop(.91,'#ffdfaa')
    sky.addColorStop(1,'#ffc995')
    c.fillStyle=sky
    c.fillRect(-1536,-640,3072,1024)

    const glow=c.createRadialGradient(-234,-126,20,-234,-126,265)
    glow.addColorStop(0,'#fffedc')
    glow.addColorStop(.17,'#fff6bdcc')
    glow.addColorStop(.5,'#fff3b846')
    glow.addColorStop(1,'#fff9c600')
    c.fillStyle=glow
    c.fillRect(-520,-400,570,560)
    oval(c,-234,-126,43,43,'#fffef0')
    for(const [x,y,size] of [[-1030,-210,1.4],[-676,-104,1.28],[-433,-194,.97],
      [-305,-96,.45],[-83,-68,.36],[235,-118,.81],[530,-188,1.43],[784,-85,.91],[990,-244,1.6]]){
      c.save()
      c.translate(x,y)
      c.scale(size,size)
      for(let i=0;i<4;i++)oval(c,random()*230-115,10+random()*14,30+45*random(),2,'#fff8e3af')
      const puffs=[[-95,0,50,10],[-58,-7,32,24],[-32,-6,44,46],[5,-4,27,26],[42,-3,33,16],[78,1,48,6]]
      for(const [x,y,w,h] of puffs)oval(c,x,y,w,h,'#fffdf2')
      for(const [x,y,w,h] of puffs)oval(c,x+10,y+6,w*.94,h*.73,'#e1f4ff')
      oval(c,0,7,101,8,'#ffefdb')
      c.restore()
    }
    // Warm, hazy ridges, with a darker orchard on the valley floor.
    for(const [i,color] of ['#b8cddd','#9abec7','#86b4a5','#b2c485'].entries()){
      const line=(x:number)=>-67+19*i+13*sin(x*.011+i*21)+13*cos(x*.023+i)+4*sin(x*.06)+13*cos(x*.006)
      c.fillStyle=color
      c.beginPath()
      c.moveTo(-1536,380)
      for(let x=-1536;x<=1536;x+=9)c.lineTo(x,line(x))
      c.lineTo(1536,380)
      c.fill()
      if(i<2)continue
      for(let x=-1536;x<1536;x+=6){
        const h=3+random()*10
        oval(c,x,line(x),h*.65,h,color)
      }
    }
    // Continue the scene's distance fog into the base of the painted hills.
    const haze=c.createLinearGradient(0,-24,0,10)
    haze.addColorStop(0,'#ffe1b600')
    haze.addColorStop(1,'#ffe1b6')
    c.fillStyle=haze
    c.fillRect(-1536,-24,3072,408)
    for(const [x,y,s] of [[65,-146,1],[96,-130,.7],[122,-158,.84],[140,-127,.58],[-122,-106,.56]]){
      c.beginPath()
      c.moveTo(x-10*s,y-3*s)
      c.quadraticCurveTo(x-3*s,y-4*s,x,y)
      c.quadraticCurveTo(x+3*s,y-6*s,x+9*s,y-6*s)
      c.strokeStyle='#405e79'
      c.lineWidth=2*s
      c.stroke()
    }
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(420,140),
    new T.MeshBasicMaterial({map,fog:false,depthWrite:false}))
  mesh.renderOrder=-2
  mesh.name='Orchard valley'
  return mesh
}

/** A tile of road in world metres. Paint fine gravel, windblown straw, wheel
 * tracks and the shadows of the static fence here instead of drawing thousands
 * of tiny meshes (or rendering a second view for a shadow map). */
export function road(){
  const random=seed(813)
  const map=texture(1024,2048,c=>{
    c.scale(64,64)
    c.translate(8,0)
    c.fillStyle='#93c84b'
    c.fillRect(-8,0,16,32)
    const dirt=c.createLinearGradient(-5,0,5,0)
    for(const [t,color] of [[0,'#ac613b'],[.046,'#d5854d'],[.15,'#efa963'],
      [.5,'#ffbf72'],[.85,'#efa963'],[.954,'#d5854d'],[1,'#ac613b']] as const)dirt.addColorStop(t,color)
    c.fillStyle=dirt
    c.fillRect(-5,0,10,32)
    for(const x of [-laneWidth,0,laneWidth]){
      for(const side of sides){
        const a=x+side*1.14
        const rut=c.createLinearGradient(a-.26,0,a+.26,0)
        rut.addColorStop(0,'#ad572400')
        rut.addColorStop(.5,'#ae592839')
        rut.addColorStop(1,'#ad572400')
        c.fillStyle=rut
        c.fillRect(a-.26,0,.52,32)
        c.fillStyle='#ffe49763'
        c.fillRect(a+.1,0,.033,32)
      }
    }
    for(let i=0;i<1800;i++){
      const x=random()*9.9-4.95,y=random()*32
      oval(c,x,y,random()*.48+.006,random()*.13+.008,i%2?'#95431a0a':'#fff6af13',random()*.7-.35)
    }
    for(const s of sides){
      const line=laneWidth*.5*s
      for(let j=0;j<8;j++){
        c.fillStyle='#ad542f7a'
        c.fillRect(line-.075,j*4+.91,.15,2.24)
        c.fillStyle='#fff3cf'
        c.fillRect(line-.064,j*4+.86,.128,2.18)
      }
      c.fillStyle='#ffe5a9'
      c.fillRect(4.58*s-.046,0,.092,32)
      for(let i=0;i<440;i++){
        const x=s*(4.96+random()*.5),z=random()*32
        oval(c,x,z,.04+.18*random(),.045+.15*random(),['#8cc14c','#76b549','#a5ce43'][i%3])
      }
      for(let i=0;i<450;i++){
        const x=s*(5+random()*3),z=random()*32
        oval(c,x,z,.04+.34*random(),.035+.29*random(),i%2?'#d7ed581f':'#2e803c25')
      }
      // Low sunlight casts the same diagonal on the road and its shoulder.
      for(const x of [5.17*s+.29,5.17*s+.68]){
        c.fillStyle='#4d283b3f'
        c.fillRect(x-.069,0,.138,32)
      }
      for(let j=0;j<=8;j++){
        const x=5.18*s,y=j*4
        oval(c,x,y,.58,.43,'#31313542')
        c.strokeStyle='#4a2b3959'
        c.lineWidth=.21
        c.beginPath();c.moveTo(x,y);c.lineTo(x+.87,y+.82);c.stroke()
      }
    }
    for(let i=0;i<3800;i++){
      const x=random()*10-5,z=random()*32,r=.007+.042*random()**3
      oval(c,x,z,r*1.43,r,i%2?'#9b451954':'#fff5a766',random()*PI)
      if(i%27===0)oval(c,x,z,.008,.09,'#fff0a990',random()*PI)
    }
  })
  map.wrapT=T.RepeatWrapping
  map.repeat.set(12.5/16,4)
  map.offset.x=(1-map.repeat.x)/2
  map.anisotropy=4
  const mesh=new T.Mesh(new T.PlaneGeometry(12.5,128),new T.MeshBasicMaterial({map}))
  mesh.name='Three-lane dirt track'
  mesh.rotation.x=-PI/2
  mesh.position.z=-48
  return mesh
}

export type Footprint=[x:number,z:number,radius:number,height:number]

/** Bake the shadows of static scenery into one scrolling meadow. Each stamp
 * uses the object's placement in the 192 m loop, including the wrap seam. */
export function meadow(footprints:Footprint[]){
  const random=seed(3921)
  const map=texture(768,2304,c=>{
    c.scale(12,12)
    c.translate(32,0)
    c.fillStyle='#93c84b'
    c.fillRect(-32,0,64,192)
    for(const s of sides){
      for(let x=7;x<32;x+=3.25){
        c.fillStyle='#21783426'
        c.fillRect(s*x,0,s*1.64,192)
      }
      for(let i=0;i<5000;i++){
        const x=s*(6.25+random()*18),y=random()*192
        oval(c,x,y,.05+random()*.65,.05+random()*.24,i%2?'#468d363d':'#f0ff7147',s*.16)
        if(i%10===0){
          for(let j=0;j<4;j++)oval(c,x+random()*.7,y+random()*.4,.062,.061,j?'#fff8aa':'#fba636')
        }
      }
    }
    const shade=c.createRadialGradient(0,0,0,0,0,1)
    shade.addColorStop(0,'#143c3f9c')
    shade.addColorStop(.55,'#24534c74')
    shade.addColorStop(1,'#34593800')
    function cast(x:number,y:number,w:number,h:number){
      c.save()
      c.translate(x,y)
      c.rotate(PI/4)
      c.scale(w,h)
      c.fillStyle=shade
      c.fillRect(-1,-1,2,2)
      c.restore()
    }
    for(const [x,z,r,height] of footprints){
      const y=(z+192)%192
      for(const row of [y,y-192,y+192]){
        if(row>201||row< -15)continue
        cast(x,row,r*.68,r*.68)
        cast(x+height*.39,row+height*.39,r+height*.43,r*1.12)
      }
    }
  })
  map.wrapT=T.RepeatWrapping
  map.repeat.y=128/192
  const mesh=new T.Mesh(new T.PlaneGeometry(64,128),new T.MeshBasicMaterial({map}))
  mesh.name='Meadow and tree shadows'
  mesh.rotation.x=-PI/2
  mesh.position.set(0,-.014,-48)
  return mesh
}
