import { Vector3, type Camera } from 'three'
import type { Avatar } from './rig'
import type { FightEvent, Match, Pair, Seat } from '../contracts'
import { looks } from './palette'
import { MOVES } from '../combat'

const { sin, cos, PI, max, min, abs } = Math
type Vec = Vector3
const point = new Vector3()
const v = new Vector3()
const atlas = new Map<string, HTMLCanvasElement>()
function glowStamp(color: string) {
  if(atlas.has(color))return atlas.get(color)!
  const img=document.createElement('canvas')
  img.width=img.height=128
  const g=img.getContext('2d')!
  const grad=g.createRadialGradient(64,64,0,64,64,64)
  for(const [offset,opacity] of [[0,1],[.08,.8],[.25,.42],[.54,.13],[1,0]]) {
    grad.addColorStop(offset,color+Math.floor(opacity*255).toString(16).padStart(2,'0'))
  }
  g.fillStyle=grad
  g.fillRect(0,0,128,128)
  atlas.set(color,img)
  return img
}

interface Burst {
  pos: Vec
  age: number
  color: string
  angle: number
  size: number
  block: boolean
  ground: boolean
}

export class Effects {
  private g: CanvasRenderingContext2D
  private width=0
  private height=0
  private meter=0
  private camera!: Camera
  private motes=Array.from({length:155},()=>[Math.random(),Math.random(),Math.random(),Math.random()])
  private bursts:Burst[]=[]
  private streaks: Pair<{pos:Vec,life:number}[]>=[[],[]]
  calm=false
  constructor(private canvas: HTMLCanvasElement) { this.g=canvas.getContext('2d')! }
  resize(w:number,h:number) {
    this.canvas.width=this.width=w
    this.canvas.height=this.height=h
  }
  clear() {
    this.g.clearRect(0,0,this.width,this.height)
    this.streaks=[[],[]]
    this.bursts=[]
  }
  event(e:FightEvent,game:Match,actors:Pair<Avatar>) {
    if(!['block','hit','land','roll','jump'].includes(e.type))return
    const f=game.fighters[e.seat], opp=game.fighters[e.seat?0:1]
    const block=e.type==='block', ground=e.type!=='hit'&&!block
    const reach=block?.42:.19
    const fly=e.attack==='fly', back=e.attack==='back'
    const pos = ground
      ? new Vector3(f.x,.074,f.z)
      : new Vector3(opp.x-cos(f.yaw)*reach,opp.y+(fly?1.08:e.attack==='kick'?1.22:back?1.16:1.53),opp.z+sin(f.yaw)*reach)
    this.bursts.push({pos, age:0, color:ground?'#c7dcff':block?'#98dfff':looks[actors[e.seat].look].accent,angle:Math.random()*PI*2,
      block,ground,size:ground?.48:block?.52:e.attack==='burst'?1.68:back?1.5:fly?1.32:e.attack==='kick'?.97:.79})
  }
  private glow(x:number,y:number,color:string,w:number,h:number,alpha:number) {
    const g=this.g
    g.globalAlpha=min(1,max(0,alpha))
    g.drawImage(glowStamp(color),x-w,y-h,2*w,2*h)
  }
  private project(p:Vec){
    v.copy(p).project(this.camera)
    v.x=(v.x*.5+.5)*this.width
    v.y=(.5-v.y*.5)*this.height
    return v
  }
  private flare(b:Burst){
    const {x,y}=this.project(b.pos)
    const {age:t, color, ground, block}=b
    const g=this.g, m=this.meter*b.size, size=m*(1+t*2), fade=max(0,1-t*2.2)
    const flash=max(0,1-6*t)*(this.calm?.17:1)
    this.glow(x,y,color,size,size*(ground?.23:.8),flash)
    if(!ground) {
      this.glow(x,y,'#fff3d5',m*1.94,m*.096,flash)
      this.glow(x,y,'#fff4ec',m*.37,m*.37,flash)
      g.strokeStyle=block?'#bfffff':color
      g.globalAlpha=fade**3*.93
      g.lineWidth=m*(block?.033:.012)*fade
      g.beginPath()
      g.ellipse(x,y,m*(.18+1.74*t)*(block?.31:1),m*(.17+1.8*t),.16,0,2*PI)
      g.stroke()
    }
    g.fillStyle=color
    const n=ground?13:block?16:36
    for(let k=0;k<n;k++){
      const a=b.angle+k*2.391
      const vx=cos(a), vy=sin(a)*(ground?.36:1)
      const length=(1-(k%7)/10)*m
      const r=length*(.09+t*3.6-t*t*2.2)
      const len=length*fade*fade*(.14+(.31*(k%4===1?1:0)))
      const px=x+vx*r, py=y+(ground?-abs(vy):vy)*r+t*t*m*.69
      const w=length*.016*fade
      g.globalAlpha=fade*(.59+.41*cos(k*3.6))
      g.beginPath()
      g.moveTo(px,py); g.lineTo(px-vx*len*.27+vy*w,py-vy*len*.27-vx*w)
      g.lineTo(px-vx*len,py-vy*len)
      g.lineTo(px-vx*len*.27-vy*w,py-vy*len*.27+vx*w); g.fill()
      if (k%4===0) this.glow(px,py,color,w*6,w*6,fade)
    }
  }
  private trail(i:Seat,match: Match,unit: Avatar,dt: number){
    const f=match.fighters[i], a=f.action, m=this.meter, g=this.g, color=looks[unit.look].light
    const queue=this.streaks[i]
    for(const s of queue) s.life-=dt
    while(queue.length && queue[0].life<=0)queue.shift()
    if(a==='punch'||a==='kick'||a==='back'||a==='fly'||a==='burst') {
      const move=MOVES[a],foot=a==='kick'||a==='back'||a==='fly'
      unit.tip(f.limb,foot,point)
      const {x,y}=this.project(point)
      if(f.elapsed<move.windup+move.active) {
        if(!queue.length||queue[queue.length-1].pos.distanceToSquared(point)>.0002)
          queue.push({pos:point.clone(),life:a==='fly'?.2:a==='back'?.17:.135})
        const radius=m*(a==='burst'?.57:a==='back'?.5:a==='fly'?.47:.31)
        this.glow(x,y,color,radius,radius,a==='burst'?.86:a==='back'?.84:a==='fly'?.78:.52)
      }
    }
    let previous
    for(const s of queue) {
      const {x,y}=this.project(s.pos)
      if(previous) {
        g.globalAlpha=s.life*4.3
        g.lineCap='round'
        g.strokeStyle=color
        g.lineWidth=m*s.life*1.11
        g.beginPath();g.moveTo(previous.x,previous.y);g.lineTo(x,y);g.stroke()
        g.lineWidth=m*s.life*.28
        g.strokeStyle='#fffaeb';g.stroke()
      }
      previous={x,y}
    }
    if(f.energy>=100 && !this.calm)for(const limb of [0,1] as const) {
      unit.tip(limb,false,point)
      const {x,y}=this.project(point)
      this.glow(x,y,color,m*.36,m*.36,.48)
    }
  }
  draw(camera: Camera, height: number, dt:number, time:number, actors:Pair<Avatar>, game:Match|null, stage:number, studio:Seat|null) {
    this.camera=camera
    const g = this.g, w=this.width, h=this.height, m=this.meter=h/height
    g.clearRect(0,0,w,h)
    g.globalCompositeOperation='lighter'
    if(studio===null&&!this.calm) {
      const snow=game&&stage===1
      const rate=snow?.065:game?stage===2?.135:.041:.069
      const limit=game?stage===0?57:145:105
      for(let i=0;i<limit;i++) {
        const [u,z,q,a]=this.motes[i]
        const k=(z+time*rate*(.33+a))%1
        const y=h*(snow?k:1-k)
        const x=w*((u+time*.013+sin(time*.73+u*14)*.032)%1)
        const col=game?stage===1?'#d1eaff':stage===2?'#ffa448':i%2?'#83d5ff':'#ff8047':
          x<w*.5?'#ff6d24':'#4ccdff'
        const size=(.26+q*q*2.07)*min(2,h/850)
        const alpha=sin(k*PI)*(.52+.35*sin(i+time*3.56))
        this.glow(x,y,col,size*4,size*4,alpha*.42)
        g.globalAlpha=alpha*(game?.6:.89)
        g.fillStyle=col
        g.beginPath();g.ellipse(x,y,size*.62,size*(snow?1.1:2.61),.62,0,PI*2);g.fill()
      }
    }
    for(const i of [0,1] as const) {
      const unit=actors[i]
      if (!unit.root.visible)continue
      if(unit.helmetOn&&(!game||unit.facingCamera(camera)>.07)) {
        unit.eyes(point)
        const {x,y}=this.project(point)
        const col=looks[unit.look].light, strength=game?.49:.82
        this.glow(x,y,col,m*.218,m*.089,strength)
        this.glow(x,y,col,m*(game?.26:.48),m*.021,strength*.53)
      }
      if(game)this.trail(i,game,unit,dt)
    }
    for(let i=this.bursts.length-1;i>=0;i--){
      const b=this.bursts[i]
      this.flare(b)
      if((b.age+=dt)>.455)this.bursts.splice(i,1)
    }
    g.globalAlpha=1
    g.globalCompositeOperation='source-over'
  }
}
