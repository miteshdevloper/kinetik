import { BatTracker, type BatFrame } from './bat'
import type { BatTick, Chase, Seat } from '../contracts'
import { BatGrip } from './grip'
import { SuperOver, type CricketCue, type Grip, type Swing, type View } from './game'

/** Keeps camera observations, practice strokes and the scored over separate. */
export class Cricket {
  rules:Chase={overs:1,target:0}
  seat:Seat=0
  coop=false
  runScenes=true
  private skippedRun=-1
  get running(){return this.runScenes&&!!this.game?.running&&this.skippedRun!==this.game.index}
  get spectator(){return this.coop && !!this.game && this.game.index%2!==this.seat}
  private elapsed=0
  game: SuperOver | null = null
  readonly bat = new BatTracker()
  grip: Grip = 'right'
  view: View = 'first'
  switched = true
  waiting = false
  /** True only when a real pose camera is driving the bat. */
  trackingEnabled = false
  readonly handle = new BatGrip()
  get holding() { return this.handle.holding }
  private readyAt = 0
  private lostSince = -Infinity
  private manualAt: number | null = null
  private practice = Infinity
  private observed: Swing | null = null

  start(seed=Math.floor(Math.random()*1000000),intro=false) {
    // The same seed gives both screens identical lines, lengths and pace.
    const random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
    this.game = new SuperOver(random,this.rules.overs,this.rules.target)
    this.skippedRun=-1
    if(intro)this.game.time=-5.95
    this.elapsed=0
    this.clear(true)
  }

  clear(keepTracking = false) {
    this.waiting = false
    this.lostSince = -Infinity
    this.readyAt = 0
    this.practice = Infinity
    this.manualAt = null
    this.observed = null
    this.bat.clearStroke()
    if (!keepTracking) {
      this.bat.reset()
      this.trackingEnabled = false
      this.handle.reset()
    }
  }

  /** Drop or pick up the bat on purpose. The pose must be live so a dropped
   * bat starts from the hand's real position and rotation. */
  toggleGrip() {
    if (!this.trackingEnabled || !this.bat.ready) return
    this.handle.toggle(this.bat.pose)
    this.bat.pose.positionHands(this.holding)
    this.bat.clearStroke()
    this.observed = null
  }

  press(now: number) {
    if(this.running){this.skippedRun=this.game!.index;return}
    if(this.spectator)return
    if(this.game?.walkIn){this.game.time=-2.35;return}
    if (this.game?.replay) { this.game.skipReplay(); return }
    if (!this.waiting && this.manualAt === null) this.manualAt = now
  }

  /** Still preview the virtual bat while in camera setup. */
  track(frame: BatFrame | null, aspect: number, now: number, dt: number) {
    if (frame) this.trackingEnabled = true
    const held = this.holding
    this.observed=this.bat.update(frame, aspect, this.grip, now, dt)
    if(this.observed && this.switched)this.observed.aim *= -1
    this.handle.update(this.bat.pose, dt)
    this.bat.pose.positionHands(this.holding)
    if (!this.holding || !held) {
      this.observed = null
      this.bat.clearStroke()
    }
    this.practice = this.observed ? 0 : this.practice + dt
  }

  get previewStroke() { return this.practice }

  /** Only the current batter advances the ball. Send the input and its
   * exact simulation interval, so LAN latency cannot change the grade. */
  follow(tick:BatTick) {
    const game=this.game
    if(!game||!this.spectator||game.finished||game.index!==tick.ball)return []
    this.waiting=tick.waiting
    if(tick.waiting)return []
    if(tick.time<game.time && !game.reviewing)game.resetDelivery()
    game.time=tick.time
    return game.step(tick.dt,tick.swing,tick.camera)
  }

  advance(dt: number, now: number, camera: boolean,send?:(tick:BatTick)=>void): CricketCue[] {
    if (!this.game) return []
    if(this.spectator) {
      this.observed=null
      this.manualAt=null
      this.bat.clearStroke()
      return []
    }
    if(send){
      this.elapsed+=dt
      if(this.elapsed<1/90 && !this.observed && this.manualAt===null)return []
      dt=this.elapsed
      this.elapsed=0
    }
    const game=this.game
    const share=(swing:Swing|null)=>send?.({time:game.time,ball:game.index,dt,camera,swing,waiting:this.waiting})
    // Skip the remaining review in solo. LAN peers keep the same clock,
    // even when one of them prefers to stay in the batting view.
    if(!this.coop&&game.running&&!this.running)dt=Math.max(dt,2.49-game.after)
    this.trackingEnabled = camera
    if (!camera && !this.holding) this.handle.reset()
    const manual = this.manualAt
    this.manualAt = null
    const swing = camera ? (this.holding ? this.observed : null) : manual === null ? null :
      { power: 1, aim: 0, delay: Math.max(0, now - manual) / 1000 }
    this.observed = null
    if(game.walkIn){
      share(null)
      return game.step(dt)
    }
    if (camera && !this.game.reviewing && !this.holding) {
      this.waiting = true
      this.readyAt = now+180
      share(null)
      return []
    }
    if (camera && !this.game.reviewing && !this.game.swung) {
      const ready = this.bat.ready
      if (ready) this.lostSince = Infinity
      else {
        if (this.lostSince === Infinity) this.lostSince = now
        // An arm crossing the torso can obscure a wrist for 1–2 camera
        // frames. Hold the bat through that gap without restarting the ball.
        // Once paused, a wrist that keeps flickering in and out must settle
        // before the delivery restarts. A tick between slow frames is fine.
        if ((this.waiting && this.bat.missingWrist) ||
            now - this.lostSince > (this.bat.missingWrist ? 320 : 160)) {
          if(!this.waiting)this.bat.clearStroke()
          this.waiting = true
          this.readyAt = now + 320
        }
      }
      if (this.waiting && (!ready || now < this.readyAt)) {share(null);return []}
    }
    if (this.waiting) {
      this.waiting = false
      this.game.resetDelivery()
      return []
    }
    share(swing)
    return this.game.step(dt, swing, camera)
  }
}
