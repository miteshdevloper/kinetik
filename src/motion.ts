import type { Seat } from './contracts.ts'
import type { Delegate, Model, Reply } from './motion/detector.ts'
import { Players, type Pose } from './motion/poses.ts'

// The classic main-thread loader uses a shared ModuleFactory. Serialize
// fallback creation when two cameras start simultaneously.
let loading = Promise.resolve()

export class Tracker {
  private players: Players
  private worker?: Worker
  private cancel?: () => void
  private close?: () => void
  private unschedule?: () => void
  private generation = 0
  private period = 0
  private latency = 0
  private inference = 0
  private cost = 0
  private limitScene = false
  private sourceFrame = 0
  private submitted = 0
  private recovery = ''
  private starting = false
  private delegate: Delegate = 'CPU'
  private model: Model = 'lite'
  private last = 0
  private align = false
  constructor(private video: HTMLVideoElement, private count: 1 | 2,
    private onError: (message: string) => void) {
    this.players = new Players(count)
  }

  sample(slot: Seat = 0,sensitivity=1,align=false) {
    this.align=align
    const now = performance.now()
    const fps = this.period && now - this.last < 1000 ? Math.round(1000 / this.period) : 0
    const sample=this.players.sample(slot, now, fps,sensitivity)
    const pipeline=this.starting ? this.recovery?'recovering':'starting' :
      now-this.sourceFrame>850 ? 'camera stalled' :
      !this.last&&this.submitted>0 ? 'warming up' :
      this.submitted>this.last && now-this.submitted>550 ? 'inference stalled' :
      sample.status==='lost'||sample.status==='searching' ? 'no pose' : sample.status
    return { ...sample, latency: Math.round(this.latency), inference:Math.round(this.inference),
      delegate: this.delegate, model: this.model, pipeline, recovery:this.recovery,
      limitScene:this.limitScene||!this.last }
  }
  calibrate(slot?: Seat) {
    this.players.reset(slot)
  }
  stop() {
    this.generation++
    this.unschedule?.()
    this.unschedule = undefined
    this.cancel?.()
    this.cancel = undefined
    this.worker?.terminate()
    this.worker = undefined
    this.close?.()
    this.close = undefined
    this.players.reset()
    this.period = this.latency = this.last = this.inference = this.submitted = this.sourceFrame = 0
    this.cost=0
    this.limitScene=false
    this.starting=this.align=false
    this.recovery=''
    this.delegate = 'CPU'
    this.model = 'lite'
  }

  async start(): Promise<void> {
    this.stop()
    const id = this.generation
    const video = this.video
    const setup = { base: new URL(import.meta.env.BASE_URL + 'vision', document.baseURI).href,
      count: this.count }
    let captured = -Infinity
    let aspect = 1
    const active = () => id === this.generation
    const fail = (err: unknown) => {
      if (!active()) return
      this.stop()
      this.onError(`Pose tracking failed: ${String(err)}`)
    }
    const accept = (poses: Pose[],inference:number) => {
      const now = performance.now()
      this.inference=inference
      this.latency=now-captured
      // Never replay a pre-suspension frame as an action. Keep servicing the
      // stream, but escalate repeated stale replies just like a hung worker.
      if(this.latency>550 || document.hidden){
        this.players.update([],now,aspect,captured)
        return false
      }
      // Competing game draws can nearly double inference time on integrated
      // graphics. Back off the 3D pass below ~20 observations/second. Require
      // spare capacity to uncap it again, so the two rates don't oscillate.
      this.cost+=.2*(Math.min(125,inference)-this.cost)
      if(this.cost>50)this.limitScene=true
      if(this.cost<33)this.limitScene=false
      const gap=now-this.last
      if(this.last&&gap<1000)this.period=this.period?.8*this.period+.2*gap:gap
      else this.period=0
      this.last = now
      this.players.update(poses,now,aspect,captured,this.align)
      return true
    }
    // Keep observing timestamps while inference is busy. A pending frame is just
    // a flag: take a fresh snapshot only when the previous result arrives.
    const stream = (run: () => void) => {
      this.starting=false
      this.sourceFrame=performance.now()
      let busy = false, fresh = false, stopped = false, resuming=false
      let handle=0, fallbackHandle=0, previous=-1, latest=0
      const rvfc = typeof video.requestVideoFrameCallback === 'function'
      const decoded=()=>video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime
      const pump = () => {
        if (stopped || busy || !fresh || video.readyState < 2 || !video.videoWidth || document.hidden || video.paused) return
        const now = performance.now()
        // The worker already provides backpressure. This guard only applies
        // to the main-thread fallback; 24 ms keeps it responsive at 30/60 Hz
        // without allowing a second inference to queue behind the first.
        if (!this.worker && now - this.submitted < 24) return
        if(latest<=captured || now-latest>350)return
        captured=latest
        this.submitted=now
        aspect = video.videoWidth / video.videoHeight
        busy = true
        fresh = false
        run()
      }
      const tick = (now: number, meta?: VideoFrameCallbackMetadata) => {
        if (stopped) return
        if(meta){
          handle=video.requestVideoFrameCallback(tick)
          if(fallbackHandle){
            // Resume camera timestamps as soon as the compositor catches up.
            cancelAnimationFrame(fallbackHandle)
            fallbackHandle=0
            if(decoded()===previous)return
          }
        }else{
          fallbackHandle=requestAnimationFrame(tick)
          const stamp=decoded()
          if(stamp===previous)return
          previous=stamp
        }
        fresh=true
        this.sourceFrame=performance.now()
        // Display and worker queues are separate. Date the movement at the
        // latest camera frame, including the time it waited for the worker.
        const at=meta?.captureTime
        latest=at!==undefined&&at>0&&at<=this.sourceFrame&&this.sourceFrame-at<1000
          ? at : meta?.presentationTime ?? now
        pump()
      }
      // Some compositors stop presenting the (intentionally tiny) source
      // video. Recover its existing stream without opening a second camera.
      const watchdog = window.setInterval(() => {
        if (stopped || document.hidden) return
        if(video.paused && !resuming){
          resuming=true
          void video.play().catch(()=>{}).finally(()=>{resuming=false})
        }
        if (rvfc && !fallbackHandle && performance.now()-this.sourceFrame>550) {
          // Changing clocks isn't a new image. Seed the fallback counter
          // from the frozen frame, including browsers without VideoFrame.
          previous=decoded()
          fallbackHandle=requestAnimationFrame(tick)
        }
      }, 400)
      this.unschedule = () => {
        clearInterval(watchdog)
        stopped = true
        if (rvfc) video.cancelVideoFrameCallback(handle)
        if(fallbackHandle)cancelAnimationFrame(fallbackHandle)
      }
      if(rvfc)handle=video.requestVideoFrameCallback(tick)
      else fallbackHandle=requestAnimationFrame(tick)
      return () => { busy = false; pump() }
    }
    const fallback = async () => {
      if (!active()) return
      this.delegate = 'CPU'
      this.model='lite'
      this.starting=true
      const { open, detect, prepareInput } = await import('./motion/detector.ts')
      const input=prepareInput(this.count)
      const init = loading.then(() => active() ? open(setup, false) : undefined)
      loading = init.then(() => {}, () => {})
      const model = await init
      if (!model) return
      if (!active()) { model.close(); return }
      this.close = () => model.close()
      let stale=0
      const done = stream(() => {
        try {
          const poses=detect(model,input(video),captured)
          stale=accept(poses,performance.now()-this.submitted)||document.hidden?0:stale+1
          if(stale>=5)return fail('Camera frames are arriving too late. Reopen Camera setup to retry.')
          done()
        } catch (err) { fail(err) }
      })
    }
    const launch = async (cpu: boolean): Promise<void> => {
      this.starting=true
      if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined')
        return fallback()
      let worker: Worker
      try {
        worker = this.worker = new Worker(new URL('./motion/worker.ts', import.meta.url), { type: 'module' })
      } catch { return fallback() }
      const current = () => active() && worker === this.worker
      await new Promise<void>((resolve, reject) => {
        let done: (() => void) | undefined
        let frames = typeof VideoFrame !== 'undefined'
        let replies = 0, slow = 0, stale=0
        let previous: number | undefined
        let timeout = window.setTimeout(() => error('worker startup timed out'), 20000)
        this.cancel = () => { clearTimeout(timeout); resolve() }
        const error = (reason:string) => {
          if (!current()) return
          clearTimeout(timeout)
          this.unschedule?.()
          worker.terminate()
          this.worker = undefined
          this.players.reset()
          this.last=this.period=this.submitted=0
          this.recovery=reason
          console.warn(`[KINETIK] ${reason}; retrying on ${cpu?'main thread':'CPU worker'}`)
          const recovery = cpu ? fallback() : launch(true)
          recovery.then(resolve, done ? fail : reject)
        }
        const post = (bitmap: VideoFrame | ImageBitmap) => {
          if (!current()) return bitmap.close()
          try {
            worker.postMessage({ bitmap, time: captured }, [bitmap])
          } catch (e) { bitmap.close(); throw e }
        }
        const run = () => {
          // First use on an uncached GPU can compile kernels for ~20 s.
          // Once it is warm, use the short deadline even if the first
          // (cold) result had to be discarded.
          timeout = window.setTimeout(()=>error('inference timed out'),replies?2500:this.delegate==='GPU'?26000:6000)
          if (frames) {
            try {
              const frame = new VideoFrame(video)
              if (frame.timestamp === previous) {
                frame.close()
                clearTimeout(timeout)
                done?.()
                return
              }
              previous = frame.timestamp
              post(frame)
              return
            } catch { frames = false }
          }
          if (typeof createImageBitmap !== 'function') return error('camera frame transfer unavailable')
          createImageBitmap(video).then(post).catch(err=>error(String(err)))
        }
        worker.onerror = e => { e.preventDefault(); error(e.message||'pose worker failed') }
        worker.onmessageerror=()=>error('could not read pose worker reply')
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (!current()) return
          clearTimeout(timeout)
          if ('error' in data) return error(data.error)
          if ('ready' in data) {
            this.delegate = data.delegate
            this.model = data.model
            done = stream(run)
            resolve()
          } else {
            // Time the worker itself. A late main-thread message (e.g. during
            // scene compilation) is not evidence of a slow GPU delegate.
            replies++
            if (this.delegate === 'GPU' && replies > 8 && !document.hidden) {
              const overBudget = data.inference > (this.count === 1 ? 110 : 170)
              slow = overBudget ? slow + 1 : Math.max(0, slow - 2)
              if (slow >= 12) return error('sustained slow GPU inference')
            }
            stale=accept(data.poses,data.inference)||document.hidden?0:stale+1
            if(stale>=3)return error('stale pose replies')
            done?.()
          }
        }
        worker.postMessage({ ...setup, cpu })
      })
    }
    try { await launch(false) }
    catch (err) {
      if (!active()) return
      this.stop()
      throw err
    }
  }
}
