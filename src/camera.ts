import type { Pair, Seat } from './contracts'
import { Tracker } from './motion'
export type Sample=ReturnType<Tracker['sample']>

export function cameraError(err:unknown) {
  if(err instanceof DOMException) {
    if(err.name==='NotAllowedError'||err.name==='SecurityError')return 'Camera access is blocked. Allow camera access for this site in your browser, then try again.'
    if(err.name==='NotFoundError')return 'No camera found. Connect one or use the keyboard.'
    if(err.name==='OverconstrainedError')return 'That camera is unavailable. Pick another camera and retry.'
    if(err.name==='NotReadableError'||err.name==='AbortError')return 'The camera is busy. Close other camera apps or select another device.'
  }
  return err instanceof Error ? err.message : 'Could not open the camera.'
}
export function stopVideo(video: HTMLVideoElement) {
  const stream=video.srcObject as MediaStream|null
  stream?.getTracks().forEach(t=>t.stop())
  video.pause()
  video.srcObject=null
  video.remove()
}

export async function requestCamera(device:string, wide:boolean, cancelled:()=>boolean) {
  if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw Error('Camera access requires localhost or a trusted HTTPS connection. You can still use the keyboard.')
  const stream=await navigator.mediaDevices.getUserMedia({
    audio:false,
    video:{
      ...(device?{deviceId:{exact:device}}:{facingMode:{ideal:'user'}}),
      width:{ideal:wide?1280:854},height:{ideal:wide?720:480},frameRate:{ideal:30,max:60},
    },
  })
  if(cancelled()) {stream.getTracks().forEach(t=>t.stop()); return null}
  const video=document.createElement('video')
  video.autoplay=true
  video.playsInline=true
  video.muted=true
  // Removing a playing video from the DOM pauses it in Chromium. Give each
  // stream one permanent owner; all previews are copies painted on canvases.
  video.className='capture-source'
  video.setAttribute('aria-hidden','true')
  document.body.append(video)
  video.srcObject=stream
  try {
    await video.play()
    if(cancelled()) {stopVideo(video);return null}
    if(!video.videoWidth)throw Error('No camera image. Check the camera and try again.')
    return video
  }catch(e) { stopVideo(video); throw e }
}

export const cameraID=(video:HTMLVideoElement) =>
  (video.srcObject as MediaStream|null)?.getVideoTracks()[0]?.getSettings().deviceId ?? ''
export const cameraList=async()=> {
  try {return (await navigator.mediaDevices?.enumerateDevices()??[]).filter(d=>d.kind==='videoinput')}
  catch {return []}
}

interface Source {
  video: HTMLVideoElement
  tracker: Tracker
  shared: boolean
  active: boolean
}

/** A two-person capture uses one stream and one detector, never two reads of the same webcam. */
export class Cameras {
  private readonly feeds: Pair<Source|null>=[null,null]
  private readonly samples: Pair<Sample|null>=[null,null]
  private request=0
  constructor(private report:(message:string)=>void, private changed:()=>void) {
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)return
      for(const source of new Set(this.feeds)) {
        if(source?.active&&source.video.paused)void source.video.play().catch(()=>{
          if(this.feeds.includes(source))this.report('Camera playback paused. Reopen Camera setup to restart it.')
        })
      }
    })
  }
  video(i:Seat){return this.feeds[i]?.video}
  enabled(i:Seat){return !!this.feeds[i]?.active}
  shared(i:Seat){return !!this.feeds[i]?.shared}
  calibrate(i:Seat){this.feeds[i]?.tracker.calibrate(this.shared(i)?i:0)}
  read(i:Seat){return this.samples[i]}
  sample(sensitivity=1,align=false){
    for(const seat of [0,1] as const){
      const source=this.feeds[seat]
      this.samples[seat]=source?.active?source.tracker.sample(source.shared?seat:0,sensitivity,align):null
    }
    return this.samples
  }
  cancel() {
    this.request++
    for(const i of [0,1] as const) if(this.feeds[i]&&!this.enabled(i))this.release(i)
  }
  private release(i:Seat) {
    const source=this.feeds[i]
    if(!source)return
    for(const seat of [0,1] as const)if(this.feeds[seat]===source) {
      this.feeds[seat]=null
      this.samples[seat]=null
    }
    source.tracker.stop()
    stopVideo(source.video)
  }
  stop(i?:Seat) {
    this.cancel()
    if(i!==undefined)this.release(i)
    else {this.release(0);this.release(1)}
    this.changed()
  }
  async start(i:Seat,device:string,shared:boolean) {
    this.cancel()
    const ticket=this.request
    const cancelled=()=>this.request!==ticket
    const other=i?0:1
    const sibling=this.video(other)
    if(!shared&&sibling && !this.shared(i)){
      const same=cameraID(sibling)
      if(!device)device=(await cameraList()).find(d=>d.deviceId!==same)?.deviceId??''
      if(!device||same===device)throw Error('That camera is in use. Choose “Both players” to share it or pick a different camera.')
    }
    if(cancelled())return
    this.release(i)
    if(shared)this.release(other)
    this.changed()
    const video=await requestCamera(device,shared,cancelled)
    if(!video)return
    const fail=(reason:string)=>{
      if(this.video(i)!==video)return
      this.release(i)
      this.changed()
      this.report(reason)
    }
    const tracker=new Tracker(video,shared?2:1,fail)
    const source={video,tracker,shared,active:false}
    this.feeds[i]=source
    if(shared)this.feeds[other]=source
    const track=(video.srcObject as MediaStream).getVideoTracks()[0]
    track.addEventListener('ended',()=>fail('Camera disconnected. Reconnect it and enable tracking again.'),{once:true})
    try {
      this.changed()
      await tracker.start()
      if(this.video(i)!==video||cancelled())return
      source.active=true
      this.changed()
    }catch(e){
      if (this.video(i)===video)this.release(i)
      this.changed()
      throw e
    }
  }
}
