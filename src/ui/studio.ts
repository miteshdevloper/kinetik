import { cameraError, cameraID, cameraList, Cameras, requestCamera, stopVideo, type Sample } from '../camera'
import { looks } from '../art/palette'
import type { Mode, Profile, Seat } from '../contracts'
import { wristVisible } from '../cricket/bat'
import type { Grip } from '../cricket/game'
import type { Cricket } from '../cricket/session'
import type { Stage } from '../art/stage'
import { $, $$, heading, icon, panel } from './shared'
import { Portrait } from './portrait'
import { footwork, Practice } from './footwork'

const edges=[[7,2],[2,0],[0,5],[5,8],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[24,26],[25,27],[26,28],[27,31],[28,32],[27,29],[29,31],[28,30],[30,32]]
const points=[0,11,12,13,14,15,16,23,24,25,26,27,28,31,32]

export function bodyLabel(s:Sample) {
  const p=s.landmarks
  if(s.status!=='tracked'||!p)return s.status==='calibrating'?'Hold still':'Searching'
  const seen=(i:number)=>p[i].visibility>.36&&p[i].y<1.02&&p[i].x>0&&p[i].x<1
  if(![23,24].every(seen))return 'Show hips'
  if(![25,26,27,28].every(seen))return 'Show feet'
  return 'Full body'
}
export function wristLabel(s:Sample) {
  if(s.status!=='tracked'||!s.landmarks)return s.status==='calibrating'?'Hold still':s.status==='lost'?'Out of view':'Searching'
  return !s.fresh?'Searching':wristVisible(s.observation?.screen??s.landmarks,16)?'Bat mapped':'Show right wrist'
}
export function mirror(canvas:HTMLCanvasElement,video:HTMLVideoElement,width:number) {
  const ctx=canvas.getContext('2d')!
  if(video.readyState<2||!video.videoWidth)return ctx
  const height=Math.round(width*video.videoHeight/video.videoWidth)
  if(canvas.height!==height||canvas.width!==width) {
    canvas.width=width
    canvas.height=height
  }
  ctx.setTransform(-1,0,0,1,width,0)
  ctx.drawImage(video,0,0,width,height)
  ctx.resetTransform()
  return ctx
}
export function skeleton(ctx:CanvasRenderingContext2D,sample:Sample|null,color:string,scale=1,grip?:Grip) {
  const joints=sample?.landmarks
  if(!joints)return
  const {width,height}=ctx.canvas
  ctx.lineCap='round'
  ctx.lineJoin='round'
  ctx.lineWidth=3*scale
  ctx.strokeStyle=color
  ctx.fillStyle='#fff'
  const x=(i:number)=>width*(1-joints[i].x), y=(i:number)=>height*joints[i].y
  if(grip)ctx.lineWidth=2.5*scale
  ctx.beginPath()
  for(const [a,b] of edges) {
    if(Math.min(joints[a].visibility,joints[b].visibility)<.38)continue
    ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b))
  }
  ctx.stroke()
  // A shadowed circle used to require its own blur twice per joint. Batch
  // all the joint markers so the preview only blurs the outline once.
  const radius=(grip?3:4.2)*scale
  ctx.beginPath()
  for(const i of points) {
    if(joints[i].visibility<.38)continue
    ctx.moveTo(x(i)+radius,y(i))
    ctx.arc(x(i),y(i),radius,0,Math.PI*2)
  }
  ctx.stroke()
  ctx.shadowBlur=0
  ctx.fill()
  if(!grip)return
  ctx.save()
  ctx.shadowBlur=0
  for(const i of grip==='both'?[15,16] as const:[16] as const) {
    if(!wristVisible(joints,i))continue
    ctx.fillStyle='#0a1722'
    ctx.beginPath()
    ctx.arc(x(i),y(i)-15*scale,9*scale,0,Math.PI*2)
    ctx.fill()
    ctx.fillStyle='#fff'
    ctx.font=`bold ${12*scale}px Arial`
    ctx.textAlign='center'
    ctx.fillText(i===16?'R':'L',x(i),y(i)-11*scale)
  }
  ctx.restore()
}
const txt=(el:HTMLElement,v:string)=>{if(el.textContent!==v)el.textContent=v}
type Tab = 'body'|'photo'
interface StudioOptions {
  seat: Seat
  tab: Tab
  mode: Mode|'games'
  steps:{sensitivity:number}
  grip?: Grip
  cricket?: Cricket
  profile: Profile
  stage: Stage
  cams: Cameras
  onFace: (face:string|null)=>void
  onClose: ()=>void
  onShutter: ()=>void
}

/** Camera setup + close-up preview use the exact same 3D rig as the fight. */
export class Studio {
  private readonly art=$('#art')
  private tab:Tab
  private both:boolean
  private device=''
  private stillVideo:HTMLVideoElement|null=null
  private fit:Portrait|null=null
  private token=0
  private busy=false
  private open=true
  private canvas!:HTMLCanvasElement
  private label!:HTMLElement
  private metrics!:HTMLElement
  private lastFrame=-1
  private practice:Practice[]=[]
  private isCpu:boolean
  private seat:Seat
  private cameras:Cameras
  private stopListener=new AbortController()

  constructor(private cfg:StudioOptions) {
    this.seat=cfg.seat
    this.isCpu=cfg.mode==='ai'&&cfg.seat===1
    this.cameras=cfg.cams
    this.tab=this.isCpu?'photo':cfg.tab
    this.both=cfg.mode==='local' && (cfg.cams.shared(this.seat)||(!cfg.cams.video(0)&&!cfg.cams.video(1)))
    const current=cfg.cams.video(this.seat)
    if(current)this.device=cameraID(current)
    panel.className='studio-modal'
    panel.style.setProperty('--c',looks[cfg.profile.look].accent)
    panel.innerHTML=`
      ${heading((this.isCpu?'CPU':`Player ${cfg.seat+1}`)+' &nbsp; / &nbsp; '+looks[cfg.profile.look].name,'Camera setup')}
      ${this.isCpu?'':`<div class="tab-row">
        <button data-studio="body">${icon('PersonStanding')}${cfg.grip?'Body & wrist':'Body tracking'}</button>
        <button data-studio="photo">${icon('ScanFace')}Custom face</button>
      </div>`}
      <div id="studio-inner"></div>`
    panel.addEventListener('click',e=>{
      const el=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-studio]')
      if(el)void this.command(el.dataset.studio!)
    },{signal:this.stopListener.signal})
    this.build()
  }
  private build() {
    if(!this.open)return
    const {mode,stage,profile}=this.cfg
    const body=this.tab==='body'
    const current=this.cameras.video(this.seat)
    const active=this.cameras.enabled(this.seat)
    const sharing=this.cameras.shared(this.seat)
    const video=this.stillVideo??current
    const editing=!!this.fit
    const both=this.both&&mode==='local'
    const token=this.token
    this.lastFrame=-1
    this.practice=[]
    for(const button of $$('.tab-row button',panel))button.setAttribute('aria-pressed',String(this.tab===button.dataset.studio))
    $('#studio-inner').innerHTML=`
      <div class="device-row" ${editing?'hidden':''}>
        <label class="pick">${icon('Video')}<select id="cam-device" aria-label="Camera" ${(body?active:!!video)||this.busy?'disabled':''}><option value="">Default camera</option></select>${icon('ChevronDown','tiny')}</label>
        ${mode==='local'&&body?`<label class="pick">${icon(both?'UsersRound':'UserRound')}<select id="cam-count" aria-label="Who is using this camera?" ${active||this.busy?'disabled':''}>
          <option value="single" ${both?'':'selected'}>Player ${this.seat+1} only</option>
          <option value="both" ${both?'selected':''}>Both players</option>
        </select>${icon('ChevronDown','tiny')}</label>`:''}
      </div>
      <div class="studio-views">
        <div class="camera-view">
          <div id="lens"></div>
          <div id="feed-label" ${!video||editing?'hidden':''}></div>
          <small id="feed-stats" ${!body||!active?'hidden':''}></small>
        </div>
        <div class="rig-view"><span class="preview-badge">${icon('Eye')} ${body?this.cfg.grip?'Bat preview':'Live rig':'Face preview'}</span>
          ${body&&this.cfg.grip&&active?'<button class="studio-grip" data-command="grip"></button>':''}
        </div>
      </div>
      <div id="studio-hint"></div>
      <div id="camera-error" role="alert" hidden></div>
      <div class="studio-footer">
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden id="face-file" />
        <div class="sub-actions"></div>
        <button class="primary" data-studio="${editing?'apply':'done'}" ${this.busy?'disabled':''}>${icon('Check')}${editing?'Use face':'Done'}</button>
      </div>`
    this.label=$('#feed-label')
    this.metrics=$('#feed-stats')
    const select=$<HTMLSelectElement>('#cam-device')
    if(!editing)this.devices(token,select,video)
    select.onchange=()=>{this.device=select.value}
    const count=$<HTMLSelectElement>('#cam-count')
    if(count)count.onchange=()=>{this.both=count.value==='both';this.build()}
    const lens=$('#lens')
    const foot=$('.sub-actions')
    const hint=$('#studio-hint')
    if(editing) {
      lens.className='fit-mode'
      lens.innerHTML=`<div class="crop-wrap"><div class="crop-hole"></div></div>`
      $('.crop-wrap').prepend(this.fit!.canvas)
      hint.innerHTML=`<div class="zoom-row"><span>${icon('Move')}Drag to align</span><label>${icon('ZoomIn')}<input type="range" aria-label="Zoom" min="1" max="10" value="1" step=".01" id="zoom"/></label></div>`
      const zoom=$<HTMLInputElement>('#zoom')
      zoom.oninput=()=>this.fit?.setZoom(+zoom.value)
      foot.innerHTML=`<button class="sub" data-studio="retake">${icon('RotateCcw')}Retake</button>`
    } else {
      if(video) {
        const frame=document.createElement('div')
        frame.className='lens-frame'
        frame.style.setProperty('--ratio',String(video.videoWidth/video.videoHeight))
        this.canvas=document.createElement('canvas')
        frame.append(this.canvas)
        if(body) {
          if(both)frame.insertAdjacentHTML('beforeend','<div class="half-split"></div>')
        }else{
          frame.insertAdjacentHTML('beforeend',`<div class="face-guide"></div>`)
          this.label.textContent='Live camera'
        }
        lens.append(frame)
      } else {
        lens.innerHTML=`<div class="lens-prompt">
          <div class="reticle">${icon(body?'PersonStanding':'ScanFace')}</div>
          <strong>${this.busy?body?'Starting camera and pose model…':'Opening camera…':body?'Step into the frame':'Put your face in the game'}</strong>
          <p>${body?this.cfg.grip?'Frame your whole body, including both feet.':both?'Stand apart, one player in each half.':'Keep your shoulders, hands and knees visible.':'Face the camera in good light.'}</p>
          <button class="primary" data-studio="start" ${this.busy?'disabled':''}>${icon('Camera')}${body?'Enable tracking':'Start camera'}</button>
        </div>`
      }
      if(body) {
        if(active) {
          foot.innerHTML=`<button class="sub" data-studio="center">${icon('LocateFixed')}Recenter</button>
            <button class="sub" data-studio="stop">${icon('VideoOff')}Stop${sharing?' both':''}</button>`
        }
        hint.innerHTML=mode==='games'
          ? '<p class="hint"><b>Stand where the camera can see your head and feet.</b> Leave space to move sideways and overhead. You can keep this camera on when you choose a game.</p>'
          :mode==='running'
          ? '<p class="hint"><b>Stand upright with your head and feet in view.</b> When the countdown starts, try jumping above the green shoulder line. Step sideways to change lanes and stay low to duck.</p>'
          :this.cfg.grip
          ? `<p class="hint"><b>Stand still with both feet in view.</b> The bat follows your right wrist and hand.${this.cfg.grip==='both'?' Bring your left hand to the handle and it joins automatically.':''} Press <b>G</b> or use the button to drop or pick up the bat. Leave room to swing.</p>`
          : `<p class="hint"><b>${both?'P1 on the left, P2 on the right. Leave space between you.':'Keep your hips in view and stand still to center.'}</b> ${mode==='roam'?'Press V or tap Mirror to dance, jump, kick mid-air and backflip with the avatar.':'Step left or right to move across the screen. Step closer to approach, back to retreat. Return to center to stop. Press T to recenter. Punch forward or lift a knee to kick.'}</p>`
        if(active&&mode!=='games'&&mode!=='running'&&mode!=='cricket'){
          this.practice=sharing?[new Practice(0),new Practice(1)]:[new Practice(this.seat)]
          const value=Math.round(this.cfg.steps.sensitivity*100)
          hint.innerHTML=`<div class="practice-title"><b>Try your moves</b><span>Optional · Any order</span></div>
            <div class="practice-list"></div>
            <label class="practice-range">Step sensitivity<input id="practice-speed" type="range" min="50" max="200" step="5" value="${value}"><output for="practice-speed">${value}%</output></label>
            <p class="hint">Stand still with hips in view. Step back between the green lines to stop. Raise both hands to guard. <b>Back kick:</b> turn away, keep one foot planted and lift the other knee or push your heel back.</p>`
          $('.practice-list',hint).append(...this.practice.map(p=>p.el))
        }
        if(!active)foot.innerHTML=`<span class="privacy">${icon('ShieldCheck')}${mode==='lan'?'Only joint data and controls are sent.':'Video stays on this device.'}</span>`
      } else {
        hint.innerHTML=`<p class="hint">Use a front-facing photo. You can position and zoom it before applying. ${mode==='lan'?'Sharing your face is optional.':'Your face is cleared when you reload.'}</p>`
        foot.innerHTML=`${video?`<button class="secondary" data-studio="capture">${icon('Camera')}Capture</button>`:''}
        <button class="sub" data-studio="upload">${icon('ImagePlus')}Upload photo</button>
        ${profile.face?`<button class="sub" data-studio="clear">${icon('Trash2')}Remove</button>`:''}`
      }
    }
    $('.rig-view').prepend(this.art)
    stage.studio(this.seat,!body)
    const file=$<HTMLInputElement>('#face-file')
    file.onchange=()=>{if(file.files?.[0])void this.fromFile(file.files[0])}
    if(!video&&!editing&&!this.busy && !navigator.mediaDevices?.getUserMedia) this.error('Use localhost or trusted HTTPS for camera access. Keyboard controls and photos still work.')
  }
  private async devices(token:number,el:HTMLSelectElement,video?:HTMLVideoElement) {
    const list=await cameraList()
    if(token!==this.token||!this.open||!el.isConnected)return
    const active=video?cameraID(video):this.device
    if(!list.length)return
    el.replaceChildren()
    for(const [j,entry] of list.entries()) {
      el.add(new Option(entry.label||`Camera ${j+1}`,entry.deviceId,false,entry.deviceId===active))
    }
    if(!video && list.length>1 && !active){
      const sibling=this.cameras.video(this.seat?0:1)
      if(sibling&&!this.both)el.value=list.find(d=>d.deviceId!==cameraID(sibling))?.deviceId??el.value
    }
    this.device=el.value
  }
  error(message:string) {
    if(!this.open)return
    if(!this.cameras.video(this.seat)&&this.tab==='body')this.buildErrorState()
    const el=$('#camera-error')
    el.hidden=false
    el.textContent=message
  }
  private buildErrorState(){
    if($('#lens canvas') || (!$('#lens .lens-prompt')&&!this.busy))this.build()
  }
  private async command(action:string) {
    const {cams,seat,stage,profile}=this.cfg
    const body=this.tab==='body'
    switch(action){
      case 'photo': case 'body':
        if(action!==this.tab){
          this.reset()
          this.tab=action
          stage.setProfile(seat,profile)
          this.both=cams.shared(seat)||this.both
          this.build()
        }
        return
      case 'start': {
        if(this.busy)return
        const token=++this.token
        this.busy=true
        const device=this.device
        this.build()
        try {
          if(body) await cams.start(seat,device,this.both)
          else {
            const video=await requestCamera(device,true,()=>token!==this.token)
            if(!video)return
            this.stillVideo=video
            ;(video.srcObject as MediaStream).getVideoTracks()[0].addEventListener('ended',()=>{
              if(this.stillVideo!==video)return
              this.reset();this.build();this.error('Camera disconnected.')
            },{once:true})
          }
          if(token!==this.token)return
          this.busy=false
          this.build()
        }catch(e){
          if(token!==this.token)return
          this.busy=false
          this.build()
          this.error(cameraError(e))
        }
        return
      }
      case 'stop': cams.stop(seat);this.build();return
      case 'center':
        for(const p of this.practice)p.reset()
        cams.calibrate(seat)
        if(this.both)cams.calibrate(seat?0:1)
        return
      case 'upload': $('#face-file').click();return
      case 'capture': {
        const src=this.stillVideo??cams.video(seat)
        if(src?.videoWidth) {
          this.cfg.onShutter()
          this.edit(src)
        }
        return
      }
      case 'retake':this.reset();stage.setProfile(seat,profile);this.build();return
      case 'clear':this.cfg.onFace(null);this.cfg.onClose();return
      case 'apply':
        if(this.fit)this.cfg.onFace(this.fit.photo())
        this.cfg.onClose()
        return
      case 'done':this.cfg.onClose()
    }
  }
  private async fromFile(file: File) {
    if(file.size>20*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)) {
      this.error('Choose a JPEG, PNG or WebP photo up to 20 MB.')
      return
    }
    const token=this.token
    const url=URL.createObjectURL(file)
    try {
      const image=new Image()
      image.src=url
      await image.decode()
      if(token===this.token&&this.open)this.edit(image)
    }catch {if(token===this.token)this.error('Could not read that image. Try a different photo.')}
    finally {URL.revokeObjectURL(url)}
  }
  private edit(image:HTMLImageElement|HTMLVideoElement) {
    const {stage,seat,profile}=this.cfg
    this.fit?.dispose()
    this.fit=new Portrait(face=>stage.setProfile(seat,{...profile,face}))
    const zoom=this.fit.load(image,this.cameras.read(seat)?.landmarks)
    if(this.stillVideo){ stopVideo(this.stillVideo);this.stillVideo=null }
    this.build()
    $<HTMLInputElement>('#zoom').value=String(zoom)
  }
  render() {
    for(const p of this.practice)p.update(this.cameras.read(p.seat))
    const video=this.stillVideo??this.cameras.video(this.seat)
    if(!this.canvas?.isConnected||!video)return
    if(this.tab!=='body'){
      if(this.lastFrame!==video.currentTime)mirror(this.canvas,video,720)
      this.lastFrame=video.currentTime
      return
    }
    const data=this.cameras.read(this.seat)
    if(!data)return
    const other=this.cameras.read(this.seat?0:1)
    const grip=this.cfg.grip
    const bat=this.cfg.cricket
    const tracked=data.status==='tracked'&&data.fresh&&(!grip||bat?.bat.ready)
    const label=(s:Sample|null)=>s?.status==='tracked'&&s.fresh?s.gesture||'Ready':s?.status==='calibrating'?'Hold still':s?.status==='lost'?'Out of view':'Searching'
    const paired=this.cameras.shared(this.seat)
    txt(this.label,grip&&data.status==='tracked'?(tracked?`${bodyLabel(data)} · ${bat?.bat.pose.paired?'Two-handed bat':'Bat mapped'}`:
      bat?.bat.missingWrist?'Show right wrist':'Waiting for tracking'):
      paired?`P1 · ${label(this.cameras.read(0))}  /  P2 · ${label(this.cameras.read(1))}`:label(data))
    this.label.classList.toggle('tracked',tracked&&(!paired||!!other?.fresh&&other.status==='tracked')&&(!grip||bodyLabel(data)==='Full body'))
    const detail=`${data.model==='full'?'Full':'Lite'} ${data.delegate}`
    txt(this.metrics,data.fps>0?`${data.fps} FPS · ${data.latency} ms · ${detail}`:`${data.pipeline} · ${detail}`)
    const button=$<HTMLButtonElement>('.studio-grip',panel)
    if(button&&bat) {
      button.disabled=!bat.bat.ready
      txt(button,bat.holding?'Drop bat (G)':'Pick up bat (G)')
    }
    // Paint at camera cadence; a 120 Hz display needn't repeatedly copy and
    // composite the same video frame. Keep the status live during a stall.
    const stamp=video.getVideoPlaybackQuality?.().totalVideoFrames||video.currentTime
    if(this.lastFrame===stamp)return
    this.lastFrame=stamp
    const ctx=mirror(this.canvas,video,720)
    skeleton(ctx,data,grip?'#d3ff52':this.seat?'#42d3ff':'#ff602b',1,grip)
    if(paired)skeleton(ctx,other,this.seat?'#ff602b':'#42d3ff')
    for(const p of this.practice){
      const sample=this.cameras.read(p.seat)
      if(sample)footwork(ctx,sample,p.seat?'#42d3ff':'#ff602b')
    }
  }
  private reset(){
    this.token++
    if(this.busy)this.cameras.cancel()
    this.busy=false
    if(this.stillVideo)stopVideo(this.stillVideo)
    this.stillVideo=null
    this.fit?.dispose()
    this.fit=null
  }
  dispose() {
    this.open=false
    this.reset()
    this.stopListener.abort()
    $('#world').append(this.art)
    this.cfg.stage.lobby()
  }
}
