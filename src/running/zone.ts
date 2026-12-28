import type { Sample } from '../camera'

type Standing={shoulder:number,hip:number,height:number,time:number}
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]

/** All heights are fractions of the video frame, increasing downwards. */
export class JumpZone {
  private frames:Standing[]=[]
  private rest?:Standing
  lift=0
  private processed=-Infinity
  message='Stand upright · Show head and feet'
  get ready(){return !!this.rest}
  get shoulder(){return this.rest?.shoulder}
  get line(){return this.rest?this.rest.shoulder-.023*this.rest.height:null}

  private reject(message:string){
    this.frames.length=0
    this.message=message
  }
  calibrate(sample:Sample){
    const p=sample.landmarks
    if(!p||[0,11,12,23,24,25,26,27,28].some(i=>p[i].visibility<.5||p[i].y<0||p[i].y>1))
      return this.reject('Step back · Show head and feet')
    const shoulder=(p[11].y+p[12].y)/2,hip=(p[23].y+p[24].y)/2
    const ankle=(p[27].y+p[28].y)/2
    // Estimate crown to floor from the visible nose-to-ankle distance.
    const height=(ankle-p[0].y)*1.12
    if(height<.33)return this.reject('Move closer · Keep feet visible')
    if(p[0].y<.13*height)return this.reject('Leave room above your head')
    const upright=Math.abs(p[11].x+p[12].x-p[23].x-p[24].x)<.31*height
    const support=[0,1].some(i=>p[25+i].y-p[23+i].y>.13*height&&p[27+i].y-p[25+i].y>.13*height)
    if(!upright||!support||hip-shoulder<.21*height||ankle-hip<.34*height||shoulder-p[0].y<.046*height)
      return this.reject('Stand tall · Straighten your legs')
    const first=this.frames[0],time=sample.captured
    if(first&&(time-first.time>1800||Math.abs(first.shoulder-shoulder)>.025*height||Math.abs(first.hip-hip)>.03*height))
      this.frames.length=0
    this.frames.push({shoulder,hip,height,time})
    this.message='Hold still · Measuring height'
    if(this.frames.length<5||time-this.frames[0].time<650)return
    this.rest={shoulder:median(this.frames.map(f=>f.shoulder)),hip:median(this.frames.map(f=>f.hip)),
      height:median(this.frames.map(f=>f.height)),time}
    this.processed=time
    this.message='Jump to lift shoulders past the line'
  }
  crossed(sample:Sample){
    const rest=this.rest
    if(!rest)return 0
    let peak=0
    for(const f of sample.heights){
      if(f.time<=this.processed)continue
      this.processed=f.time
      const shoulder=(rest.shoulder-f.shoulder)/rest.height
      const hip=f.hip===null?0:(rest.hip-f.hip)/rest.height
      // Both landmarks must rise together. A lower release threshold keeps
      // a small hop from flickering at the line on its way back down.
      const up=this.lift?shoulder>.011&&hip>.008:shoulder>=.023&&hip>=.018
      this.lift=up?Math.min(1.65,(shoulder+hip)*7.5):0
      peak=Math.max(peak,this.lift)
    }
    return peak
  }
}
