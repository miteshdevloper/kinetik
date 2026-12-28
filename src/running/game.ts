import type { Sample } from '../camera'
import { JumpZone } from './zone'

export type Hazard='chicken'|'jump'|'duck'
export type Obstacle={lane:number,at:number,kind:Hazard}

// Coordinates follow the mirrored preview. Keep the previous lane in a
// narrow band around each divider so a stationary player can't jitter across.
export function cameraLane(x:number,last:number){
  if(x<1/3+(last===-1?.016:-.016))return -1
  if(x>2/3+(last===1?-.016:.016))return 1
  return 0
}

export class Run {
  distance=0
  lane=0
  x=0
  air=0
  private cameraHeight=0
  private grace=0
  private tapSlide=0
  private held=new Map<string|number,'jump'|'duck'>()
  private extension=0
  get slide(){return this.air?0:this.crouched||this.heldDuck?1:this.tapSlide}
  private get heldDuck(){return [...this.held.values()].includes('duck')}
  release(id?:string|number){
    if(id===undefined)this.held.clear()
    else this.held.delete(id)
  }
  lost=false
  countdown=0
  hit:Hazard|null=null
  obstacles:Obstacle[]=[]
  private next=34
  private row=0
  private crouched=false
  private standing?:number
  private lastFrame=-Infinity
  zone=new JumpZone()
  practiceJump=false
  private camera=false
  calibrate(){
    this.air=this.cameraHeight=this.grace=0
    this.lastFrame=-Infinity
    this.zone=new JumpZone()
    this.countdown=3
    this.practiceJump=false
    this.standing=undefined
    this.crouched=false
  }

  get height(){return this.cameraHeight||6.4*this.air*(1-this.air)}
  get speed(){return Math.min(20,10+this.distance/85)}
  get nextBlock(){
    return this.obstacles.find(o=>o.at>=this.distance&&o.lane===this.lane)
  }
  constructor(private random=Math.random){this.fill()}
  private fill(){
    while(this.next<this.distance+100){
      const add=(lane:number,kind:Hazard)=>this.obstacles.push({lane,kind,at:this.next})
      const lane=Math.floor(this.random()*3)-1
      // Opening teaches each action. A whole row of low or overhead
      // barriers always has a single consistent solution across all lanes.
      const pattern=this.row<3?this.row:Math.floor(this.random()*5)
      if(pattern===0)add(this.row===0?0:lane,'chicken')
      else if(pattern<3)for(const i of [-1,0,1])add(i,pattern===1?'jump':'duck')
      else for(const i of [-1,0,1])if(i!==lane)add(i,pattern===3||i<lane?'chicken':this.random()<.5?'jump':'duck')
      this.next+=Math.max(26,Math.min(40,2*(10+this.next/85)))
      this.row++
    }
  }
  action(key:string,source?:string|number){
    if(this.hit||this.lost||this.countdown>0)return
    switch(key){
      case 'ArrowLeft':case 'KeyA':this.lane=Math.max(-1,this.lane-1);break
      case 'ArrowRight':case 'KeyD':this.lane=Math.min(1,this.lane+1);break
      case 'Space':case 'ArrowUp':case 'KeyW':
        if(source!==undefined)this.held.set(source,'jump')
        if(!this.air){this.tapSlide=0;this.air=1;this.extension=0}
        break
      case 'ArrowDown':case 'KeyS':
        this.cameraHeight=this.grace=0
        if(source!==undefined)this.held.set(source,'duck')
        this.air=0
        this.tapSlide=.89
        break
    }
  }
  track(sample:Sample|null,enabled:boolean){
    if(enabled&&!this.camera)this.calibrate()
    this.camera=enabled
    if(!enabled){
      this.countdown=this.grace=0
      if(this.cameraHeight)this.air=this.cameraHeight=0
    }
    const points=sample?.landmarks
    this.lost=enabled&&(!points||sample?.status!=='tracked')
    if(!enabled||this.lost||!sample||!points){
      if(!this.zone.ready)this.zone=new JumpZone()
      this.crouched=false
      return
    }
    const shoulders=(points[11].x+points[12].x)/2
    const visibleHips=Math.min(points[23].visibility,points[24].visibility)>.55
    const hips=visibleHips?(points[23].x+points[24].x)/2:shoulders
    this.lane=cameraLane(1-(shoulders+hips)/2,this.lane)
    // Measure actual camera frames, independent of the predicted boxing pose.
    const time=sample.captured
    if(time===this.lastFrame)return
    this.lastFrame=time
    const y=(points[11].y+points[12].y)/2
    const size=Math.max(.14,Math.min(.5,sample.center?.scale??.28))
    if(!this.zone.ready){
      this.zone.calibrate(sample)
      this.standing=this.zone.shoulder
      this.x=this.lane
      return
    }
    const hop=this.zone.crossed(sample)
    if(this.countdown>0){
      this.x=this.lane
      if(hop)this.practiceJump=true
      return
    }
    this.standing??=y
    const rise=(this.standing-y)/size
    const wasUp=this.cameraHeight>0
    if(wasUp)this.air=this.cameraHeight=0
    if(this.zone.lift||(!wasUp&&hop)){
      // Map the newest measurement directly, including the first frame.
      // A complete hop between renders still gets one visible peak.
      this.cameraHeight=this.zone.lift||hop
      this.air=1
      this.grace=.11
      this.tapSlide=0
      this.crouched=false
      return
    }
    // Act on the newest unfiltered reading. Separate entry and release
    // heights keep the squat stable without waiting for a second frame.
    const raw=sample.heights.at(-1)
    const dip=(raw?.shoulder??y)-this.standing
    if(dip>.28*size&&!this.crouched){
      this.crouched=true
      this.air=0
    }else if(dip<.12*size)this.crouched=false
    if(!this.air&&!this.slide&&Math.abs(rise)<.18)this.standing+=(y-this.standing)*.055
  }
  step(dt:number){
    if(this.lost||this.hit||(this.camera&&!this.zone.ready))return
    if(this.countdown>0){
      this.countdown=Math.max(0,this.countdown-dt)
      return
    }
    const extend=this.air>0&&[...this.held.values()].includes('jump')
    // Substeps prevent a slow camera frame from tunnelling through a gate.
    while(dt>0&&!this.hit){
      const h=Math.min(dt,1/120)
      dt-=h
      this.distance+=this.speed*h
      this.x+=Math.max(-6*h,Math.min(6*h,this.lane-this.x))
      // Keep the original takeoff speed. A sustained lift stretches the
      // middle of the arc by up to 0.36 s without delaying the first frame.
      if(this.cameraHeight&&!this.zone.lift&&this.grace<=0)this.cameraHeight=this.air=0
      if(!this.cameraHeight||!this.zone.lift)this.grace=Math.max(0,this.grace-h)
      if(this.air&&!this.cameraHeight){
        if(extend&&this.air>.5)this.extension=Math.min(.36,this.extension+h*.8)
        const duration=this.air>.8?1.12:1.445+this.extension/.8
        this.air=Math.max(0,this.air-h/duration)
      }
      this.tapSlide=Math.max(0,this.tapSlide-h)
      for(const o of this.obstacles){
        const d=o.at-this.distance
        if(d>(o.kind==='chicken'?.89:.35)||d<-(o.kind==='chicken'?.89:.35)||Math.abs(o.lane-this.x)>.48)continue
        // Allow a late takeoff: by the time the camera reports the jump,
        // the runner can already be at the leading edge of the hurdle.
        if(o.kind==='chicken'||(o.kind==='jump'?this.air<.075&&!this.grace:!this.slide))this.hit=o.kind
      }
    }
    while(this.obstacles.length&&this.obstacles[0].at<this.distance-20)this.obstacles.shift()
    this.fill()
  }
}
