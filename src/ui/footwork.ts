import type { Sample } from '../camera'
import type { Seat } from '../contracts'
import { icon } from './shared'

export function footwork(ctx:CanvasRenderingContext2D,s:Sample,color:string){
  if(!s.guide)return
  const {width:w,height:h}=ctx.canvas
  const center=s.guide.x*w, edge=s.guide.halfWidth*w
  const x=center+s.guide.offset*w,y=h*.86
  const {move,depth}=s.input
  ctx.save()
  ctx.fillStyle='#60edb92b'
  ctx.fillRect(center-edge,h*.12,edge*2,y-h*.12)
  ctx.setLineDash([6,5])
  ctx.strokeStyle='#90ffdecc'
  ctx.lineWidth=2
  ctx.beginPath()
  for(const side of [-1,1]){
    ctx.moveTo(center+side*edge,h*.12)
    ctx.lineTo(center+side*edge,y)
  }
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineCap='round'
  ctx.strokeStyle='#071120dd'
  ctx.lineWidth=10
  ctx.beginPath()
  ctx.moveTo(center,y)
  ctx.lineTo(x,y)
  ctx.stroke()
  ctx.lineWidth=5
  ctx.strokeStyle=color
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x,y,7,0,Math.PI*2)
  ctx.fillStyle=move||depth?color:'#60edb9'
  ctx.fill()
  ctx.strokeStyle='#081324'
  ctx.lineWidth=3
  ctx.stroke()
  if(move||depth){
    ctx.translate(x,y)
    ctx.rotate(Math.atan2(-depth,move))
    ctx.beginPath()
    ctx.moveTo(13,-8)
    ctx.lineTo(22,0)
    ctx.lineTo(13,8)
    ctx.stroke()
    ctx.strokeStyle='white'
    ctx.lineWidth=4
    ctx.stroke()
  }
  ctx.restore()
}

const moves=['Left','Right','Closer','Retreat','Punch','Guard','Kick','Back kick']

/** Read the same samples as a bout, without consuming a second gesture. */
export class Practice {
  readonly el=document.createElement('div')
  private marks:HTMLElement[]
  private progress:HTMLElement
  private seen=new Set<number>()
  constructor(readonly seat:Seat){
    this.el.className='practice-row'
    this.el.innerHTML=`<strong role="status"></strong><div>${moves.map(move=>`<span>${icon('Check')}${move}</span>`).join('')}</div>`
    this.marks=Array.from(this.el.querySelectorAll('span'))
    this.progress=this.el.querySelector('strong')!
    this.reset()
  }
  reset(){
    this.seen.clear()
    for(const mark of this.marks)mark.className=''
    this.progress.textContent=`P${this.seat+1} · 0/${moves.length}`
  }
  update(sample:Sample|null){
    const input=sample?.status==='tracked'?sample.input:null
    const active=input?[input.move<-.12,input.move>.12,input.depth>.12,input.depth<-.12,
      input.punch,input.guard,input.kick,input.backKick]:[]
    this.marks.forEach((mark,i)=>{
      mark.classList.toggle('detecting',!!active[i])
      if(!active[i]||this.seen.has(i))return
      this.seen.add(i)
      mark.classList.add('detected')
      this.progress.textContent=`P${this.seat+1} · ${this.seen.size}/${moves.length}`
    })
  }
}
