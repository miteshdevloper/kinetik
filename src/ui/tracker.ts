import type { Cameras, Sample } from '../camera'
import type { Match, Pair, Profile, Seat } from '../contracts'
import type { Grip } from '../cricket/game'
import { looks } from '../art/palette'
import { BAGS, GATE, ROPES, TERRACE } from '../world'
import { $, attrs, icon } from './shared'
import { mirror, skeleton, wristLabel } from './studio'
import { footwork } from './footwork'

const seats=[0,1] as const
const text=(el:HTMLElement,value:string)=>{if(el.textContent!==value)el.textContent=value}

/** Keep a stalled camera or detector distinct from a player stepping away. */
export function trackingHint(sample:Sample|null){
  switch(sample?.pipeline){
    case 'camera stalled':return 'Waiting for camera frames'
    case 'starting':case 'warming up':return 'Starting tracking…'
    case 'inference stalled':return 'Waiting for tracking…'
    case 'recovering':return 'Restarting tracking…'
    case 'calibrating':return 'Stand still to center'
  }
}

/** Draw once per camera frame. A shared feed has two skeletons on one image. */
function preview(i:Seat) {
  const el=document.createElement('div')
  el.className='tracker'
  el.hidden=true
  el.innerHTML=`
    <button class="tracker-image" type="button" aria-pressed="true" ${attrs('Show or hide the camera image behind the skeleton')}>
      <canvas></canvas>
      <span class="tracker-fps"></span>
    </button>
    <div class="tracker-bar"><strong></strong>
      <button data-command="recenter" ${attrs('Recenter tracking (T)')}>${icon('LocateFixed')}</button>
    </div>`
  const canvas=$<HTMLCanvasElement>('canvas',el)
  const toggle=$('button',el),caption=$('strong',el),fps=$('.tracker-fps',el)
  let image=true, frame=-1, last:HTMLVideoElement|undefined
  toggle.onclick=()=>{
    image=!image
    toggle.setAttribute('aria-pressed',String(image))
    frame=-1
  }
  return {
    el,
    clear(){
      if(last)canvas.getContext('2d')!.clearRect(0,0,canvas.width,canvas.height)
      last=undefined
      frame=-1
      el.hidden=true
    },
    paint(video:HTMLVideoElement,shared:boolean,samples:Pair<Sample|null>,profiles:Pair<Profile>,grip?:Grip,steps=false){
      const s=samples[i]
      if(!s||!video.videoWidth)return
      el.hidden=false
      const good=s.status==='tracked'&&s.fresh&&(!shared||(samples[1]?.status==='tracked'&&samples[1].fresh))&&(!grip||wristLabel(s)==='Bat mapped')
      el.classList.toggle('live',good)
      const read=(k:Seat)=>{
        const p=samples[k]
        return `P${k+1} ${p?.status==='tracked'&&p.fresh?p.gesture||'ready':p?.status==='calibrating'?'centering':'lost'}`
      }
      text(caption,grip?wristLabel(s):shared?`${read(0)} · ${read(1)}`:read(i))
      text(fps,`${s.fps} FPS`)
      const stamp=video.getVideoPlaybackQuality?.().totalVideoFrames||video.currentTime
      if(video===last&&frame===stamp)return
      last=video
      frame=stamp
      const width=shared?480:352
      const height=Math.round(width*video.videoHeight/video.videoWidth)
      if(canvas.width!==width||canvas.height!==height) {
        canvas.width=width
        canvas.height=height
      }
      const ctx=canvas.getContext('2d')!
      if(image) {
        mirror(canvas,video,width)
        ctx.fillStyle='#090d194d'
      }else ctx.fillStyle='#0b101a'
      ctx.fillRect(0,0,width,height)
      if(shared){
        ctx.fillStyle='#ffffff68'
        ctx.fillRect(width/2-1,0,2,height)
      }
      const bones=(k:Seat)=>{
        ctx.shadowColor='#040718d9'
        ctx.shadowBlur=3
        skeleton(ctx,samples[k],grip?'#d3ff52':looks[profiles[k].look].accent,Math.min(1.3,height/200),grip)
        ctx.shadowBlur=0
        const player=samples[k]
        if(steps&&player)footwork(ctx,player,looks[profiles[k].look].accent)
      }
      bones(i)
      if(shared)bones(1)
    },
  }
}

export class MiniTracker {
  private views=seats.map(preview)
  constructor(private el:HTMLElement){
    el.append(...this.views.map(v=>v.el))
  }
  draw(cams:Cameras,samples:Pair<Sample|null>,profiles:Pair<Profile>,grip?:Grip,steps=false) {
    let count=0
    for(const i of seats){
      const view=this.views[i], video=cams.video(i)
      if(!video||!samples[i]||(i===1&&cams.shared(1))) {
        if(!view.el.hidden)view.clear()
        continue
      }
      count++
      view.paint(video,cams.shared(i),samples,profiles,grip,steps)
    }
    this.el.classList.toggle('two',count>1)
    this.el.hidden=!count
  }
  clear(){for(const view of this.views)view.clear()}
}

/** Camera-relative overhead view for finding the rope openings and the bags. */
export function map(canvas:HTMLCanvasElement,m:Match,yaw:number,color:string) {
  const c=canvas.getContext('2d')!, half=canvas.width/2
  const scale=half*.89/(TERRACE*Math.SQRT2)
  const box=(edge:number)=>c.strokeRect(-edge,-edge,2*edge,2*edge)
  const f=m.fighters[0]
  c.clearRect(0,0,canvas.width,canvas.height)
  c.save()
  c.translate(half,half)
  c.scale(scale,scale)
  c.rotate(yaw)
  c.lineWidth=.29
  c.strokeStyle='#859ab7'
  c.fillStyle='#202e48'
  c.fillRect(-TERRACE,-TERRACE,TERRACE*2,TERRACE*2)
  box(TERRACE)
  c.fillStyle='#3f5370'
  c.fillRect(-ROPES,-ROPES,ROPES*2,ROPES*2)
  c.strokeStyle='#e3efff'
  c.beginPath()
  for(let k=0;k<4;k++){
    c.moveTo(-ROPES,-ROPES);c.lineTo(-GATE,-ROPES)
    c.moveTo(GATE,-ROPES);c.lineTo(ROPES,-ROPES)
    c.rotate(Math.PI/2)
  }
  c.stroke()
  for(const p of BAGS){
    c.beginPath();c.arc(p.x,p.z,.8,0,Math.PI*2)
    c.fillStyle='#ffcd7b'
    c.fill()
  }
  c.translate(f.x,f.z)
  c.rotate(-f.yaw)
  c.fillStyle=color
  c.strokeStyle='#fff'
  c.lineWidth=.34
  c.beginPath()
  c.moveTo(1.85,0);c.lineTo(-1.1,1.08);c.lineTo(-.61,0);c.lineTo(-1.1,-1.08)
  c.closePath();c.fill();c.stroke()
  c.restore()
}
