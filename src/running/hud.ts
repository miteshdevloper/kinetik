import type { Cameras, Sample } from '../camera'
import type { Pair, Profile } from '../contracts'
import { $, heading, icon, storageGet, storageSet } from '../ui/shared'
import { MiniTracker, trackingHint } from '../ui/tracker'
import type { Run } from './game'
import './running.css'

export const runControls=()=>`${heading('Running','Hen Dash')}
  <p class="hint">Running is automatic. Dodge chickens by moving into an open lane. Jump over yellow barriers and duck under blue gates.</p>
  <p class="hint"><b>Camera:</b> Stand upright with your head and feet in view. Hop until your shoulders rise above the green line. Try it during the countdown. Move sideways to change lanes and squat to duck. Press T to measure your height again.</p>
  <p class="hint">Your runner rises and lands with you. Time a small hop as the yellow hurdle reaches you. Stay low to keep ducking.</p>
  <p class="hint"><b>Camera off:</b> Arrow keys, WASD or swipes. Hold Up or Space for a longer jump. Hold Down or keep your finger down after swiping to stay low. Esc pauses.</p>`

export class RunHUD {
  prompts=true
  laneLabel=true
  private el=document.createElement('section')
  private tracker:MiniTracker
  constructor(){
    this.el.id='run-hud'
    this.el.hidden=true
    this.el.innerHTML=`<b></b><strong></strong><button data-command="pause" aria-label="Pause">${icon('Pause')}</button><div class="run-feed"></div><p></p>`
    $('#game').append(this.el)
    this.tracker=new MiniTracker($('.run-feed',this.el))
    $('.tracker-image',this.el).insertAdjacentHTML('beforeend',
      '<span class="lane-guide" aria-hidden="true"><span>Left</span><span>Middle</span><span>Right</span></span><span class="jump-zone" hidden>Jump</span>')
  }
  hide(){this.el.hidden=true;this.tracker.clear()}
  draw(run:Run,cams:Cameras,samples:Pair<Sample|null>,profiles:Pair<Profile>){
    this.el.hidden=false
    this.tracker.draw(cams,samples,profiles)
    const label=['Left','Middle','Right'][run.lane+1]
    const ready=run.countdown>0
    this.el.classList.toggle('aligning',ready)
    const zone=$('.jump-zone',this.el)
    zone.hidden=run.zone.line===null||run.lost
    if(!zone.hidden)zone.style.height=`${run.zone.line!*100}%`
    zone.classList.toggle('cleared',ready?run.practiceJump:!!run.air)
    const video=cams.video(0)
    if(video?.videoHeight)this.el.style.setProperty('--feed-width',`${video.videoWidth/video.videoHeight*(ready?60:19)}vh`)
    const zones=$('.lane-guide',this.el).children
    for(let i=0;i<3;i++)zones[i].classList.toggle('active',!run.lost&&run.lane===i-1)
    const caption=$('.tracker-bar strong',this.el)
    if(caption)caption.textContent=run.lost?'Paused':run.air?'Jump':run.slide?'Duck':label
    $('b',this.el).textContent=`${Math.floor(run.distance)} m`
    const block=run.nextBlock
    const cue=$('strong',this.el)
    const seconds=block?(block.at-run.distance)/run.speed:Infinity
    const lead=video&&block?.kind==='jump'?.43:.9
    const hint=trackingHint(samples[0])
    cue.textContent=run.lost?hint??'Step into view':ready?!run.zone.ready?'Height check':`Starting in ${Math.ceil(run.countdown)}`:run.air?'Jump!':seconds>2?'':block?.kind==='chicken'?'Change lane':seconds>lead?`${block?.kind} ahead`:block!.kind
    cue.hidden=!cue.textContent||(!ready&&!run.lost&&!this.prompts)
    $('p',this.el).hidden=!ready&&!run.lost&&!this.laneLabel
    $('p',this.el).textContent=run.lost?hint?'Run paused':'Step into view · T to recenter':ready?run.practiceJump?'Jump detected!':run.zone.message:`${label} lane  ·  ${run.air?'Jump':run.slide?'Duck':'Running'}`
  }
  result(run:Run){
    this.hide()
    const metres=Math.floor(run.distance)
    const best=Math.max(metres,Number(storageGet('run-best',0))||0)
    storageSet('run-best',best)
    const tip=run.hit==='chicken'?'Switch lanes to dodge the chicken.':run.hit==='jump'?'Jump over the yellow hurdle.':'Duck under the blue gate.'
    return `${heading('Hen Dash · Run over',`${metres} m`)}
      <p class="hint">Personal best: ${best} m</p><p class="hint">${tip}</p>
      <div class="stack"><button class="primary" data-command="restart" autofocus>Run again</button>
      <button class="sub" data-command="exit">Back to lobby</button></div>`
  }
}
