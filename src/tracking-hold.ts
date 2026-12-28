import type { Sample } from './camera'
import type { Pair, Seat } from './contracts'

/** No simulation ticks during calibration or dropout. A few good frames
 * before resuming keep a disappearing detection from stuttering the clock. */
export class TrackingHold {
  seat:Seat|null=null
  private stableAt=0
  reset(){
    this.seat=null
    this.stableAt=0
  }
  update(samples:Pair<Sample|null>,now:number) {
    const missing=samples.findIndex(s=>s&&s.status!=='tracked')
    if(missing!==-1) {
      this.seat=missing as Seat
      this.stableAt=now+320
    }else if(this.seat!==null&&(!samples[this.seat]||now>=this.stableAt)){
      this.reset()
    }
    return this.seat
  }
}
