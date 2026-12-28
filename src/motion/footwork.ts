import type { Joint } from '../contracts.ts'

const clamp = (n:number) => Math.min(1, Math.max(0,n))
const inside = (p:Joint) => p.visibility>.55 && p.x>0 && p.x<1 && p.y>0 && p.y<1
export const hipsVisible = (p:Joint[]) => inside(p[23]) && inside(p[24])

type Stance = {time:number; hip:number; shoulder:number; height:number; scale:number; size:number; trunk:number; span:number}

/** Steering has a stricter calibration than the upper-body gesture tracker.
 * Never substitute a shoulder or an inferred, off-screen pelvis for a hip. */
export class Footwork {
  private rest?:Stance
  private still:Stance[]=[]
  private last=-Infinity
  private side=0
  private depth=0
  private rawX=0
  private rawZ=0
  private unit=1
  private visible=false
  private aligning=false

  stop(){
    this.side=this.depth=this.rawX=this.rawZ=0
    this.visible=false
    this.still.length=0
  }

  update(p:Joint[],aspect:number,time:number,hold:number,turning:boolean,align:boolean){
    const gap=time-this.last
    if(gap>hold || (align&&!this.aligning)){
      this.stop()
      this.rest=undefined
    }
    this.aligning=align
    const height=(p[11].y+p[12].y)*.5
    const trunk=(p[23].y+p[24].y)*.5-height
    if(!hipsVisible(p)||!inside(p[11])||!inside(p[12])||trunk<.065){
      this.stop()
      return
    }
    const hip=(p[23].x+p[24].x)*.5, shoulder=(p[11].x+p[12].x)*.5
    const span=Math.abs(p[11].x-p[12].x)*aspect
    const size=Math.max(trunk,span)
    const scale=.85*trunk+.25*Math.abs(p[23].x-p[24].x)*aspect
    const first=this.still[0]
    // An isolated pelvis jump shouldn't poison (or continually restart)
    // calibration. A persistent change times out the window via `gap`.
    if(first && (!this.rest||align) && Math.abs(hip-first.hip)*aspect>.2*size &&
        Math.abs(shoulder-first.shoulder)*aspect<.10*size)return
    this.last=time
    this.visible=true
    if(!this.rest||align){
      const h=this.still
      // Use a quiet window, not the first frames of someone walking into view.
      // During the intro keep accepting a more recent settled stance.
      if(first && (Math.abs(hip-first.hip)*aspect>.11*size ||
          Math.abs(shoulder-first.shoulder)*aspect>.11*size ||
          Math.abs(height-first.height)>.12*size || Math.abs(scale/first.scale-1)>.085)){
        h.length=0
        this.rest=undefined
      }
      if(turning){this.stop();return}
      h.push({time,hip,shoulder,height,scale,size,trunk,span})
      if(h.length<4||time-h[0].time<320)return
      const median=(key:keyof Stance)=>h.map(v=>v[key]).sort((a,b)=>a-b)[h.length>>1]
      this.rest={time,hip:median('hip'),shoulder:median('shoulder'),height:median('height'),
        scale:median('scale'),size:median('size'),trunk:median('trunk'),span:median('span')}
      this.unit=this.rest.size/aspect
      h.shift()
      this.side=this.depth=this.rawX=this.rawZ=0
      return
    }
    const r=this.rest
    this.unit=r.size/aspect
    const hips=(r.hip-hip)/this.unit, shoulders=(r.shoulder-shoulder)/this.unit
    // Only the common translation is a step. A lean or a jumping hip estimate
    // changes the relative positions of the shoulders and pelvis.
    const dx=Math.sign(hips)*Math.min(Math.abs(hips),Math.max(0,Math.sign(hips)*shoulders+.012))
    const dz=scale/r.scale-1
    const upright=!turning && Math.abs(hips-shoulders)<.24 && Math.abs(height-r.height)<.22*r.size
    // A changing hip estimate can make a stationary torso look bigger.
    // Require some of that scale change in both trunk length and shoulders.
    // Near the image centre the shoulders can widen with little vertical travel.
    const dir=Math.sign(dz)
    const widthChange=(span-r.span)/Math.max(r.span,.4*r.size)
    const heightChange=Math.sign(.5-r.height)*(r.height-height)/r.size
    const upper=Math.max(dir*widthChange,dir*heightChange)
    const supported=Math.min(Math.abs(dz),2*dir*(trunk/r.trunk-1),3*upper)
    const x=turning?0:dx, z=upright?dir*Math.max(0,supported):0
    const blend=1-Math.exp(-24*gap/1000)
    const follow=(last:number,next:number)=>next*last>0?last+(next-last)*blend:next*blend
    this.side=follow(this.side,x)
    this.depth=follow(this.depth,z)
    this.rawX=x
    this.rawZ=z
    // Follow only slow drift well inside the smallest selectable dead zone.
    // A held deliberate step must not drag the center along with it.
    if(upright && Math.max(Math.abs(hips),Math.abs(shoulders))<.046 && Math.abs(dz)<.025){
      const settle=1-Math.exp(-gap/800)
      r.hip+=(hip-r.hip)*settle
      r.shoulder+=(shoulder-r.shoulder)*settle
      r.scale+=(scale-r.scale)*settle
      r.trunk+=(trunk-r.trunk)*settle
      if(Math.abs(widthChange)<.025)r.span+=(span-r.span)*settle
    }
  }

  sample(sensitivity:number){
    const r=this.rest
    if(!this.visible||!r)return {move:0,depth:0,guide:null,hint:this.visible?'centering':'show hips'}
    // Require the raw AND smoothed estimate outside the zone. This brakes on
    // the very first centered frame, even after a large step on a slow camera.
    const axis=(filtered:number,raw:number,edge:number,gain:number)=>
      Math.abs(raw)<=edge?0:Math.sign(filtered)*clamp((Math.abs(filtered)-edge)*sensitivity*gain)||0
    const edge=.10/sensitivity
    const move=axis(this.side,this.rawX,edge,3.8)
    const depth=axis(this.depth,this.rawZ,.062/sensitivity,7.5)
    return {move,depth,guide:{x:1-r.hip,offset:(move?this.side:Math.sign(this.rawX)*Math.min(edge,Math.abs(this.rawX)))*this.unit,halfWidth:edge*this.unit},hint:''}
  }
}
