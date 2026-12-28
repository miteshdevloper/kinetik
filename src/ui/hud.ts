import type { Cameras, Sample } from '../camera'
import type { Attack, FightEvent, Match, Mode, Pair, Profile, Seat } from '../contracts'
import { ATTACK_ADVANCE, MOVES, punchReach } from '../combat'
import { glyph, labels, padNames, type Controls, type KeyAction } from '../input'
import { looks } from '../art/palette'
import { $, $$, attrs, icon } from './shared'
import { map, MiniTracker, trackingHint } from './tracker'

const seats=[0,1] as const
const names:Record<Attack,string>={punch:'Punch',kick:'Kick',back:'Back kick',fly:'Flying kick',burst:'Burst'}
const set=(el:HTMLElement,value:string)=>{ if(el.textContent!==value) el.textContent=value }
const compact:Record<KeyAction,string>={left:'←',right:'→',forward:'↑',back:'↓',jump:'Jump',guard:'Guard',roll:'Roll',punch:'Punch',kick:'Kick',backKick:'Back',fly:'Fly',burst:'Burst'}
const attacks:KeyAction[]=['jump','guard','punch','kick','backKick','fly','roll','burst']
const directions:KeyAction[]=['forward','left','back','right']
const fighterPanel=(i:Seat)=>`
  <div class="gauge side-${i}">
    <div class="fighter-name"><span class="hud-id"></span><strong></strong>
      <div class="rounds" role="img"><i></i><i></i></div>
    </div>
    <div class="hp" role="meter" aria-valuemin="0" aria-valuemax="100" aria-label="Player ${i+1} health"><i></i><b></b></div>
    <div class="under-hp">
      <div class="charge" role="meter" aria-valuemin="0" aria-valuemax="100" aria-label="Player ${i+1} energy"><i></i></div>
      <span class="charged">${icon('Zap')} Burst</span>
      <span class="sensor" hidden></span>
    </div>
    <div class="combo"></div>
  </div>`

export class HUD {
  private scores=seats.map(()=>({hits:0,swings:0,blocks:0,perfect:0,counters:0,damage:0}))
  resetScores(){
    for(const s of this.scores)Object.assign(s,{hits:0,swings:0,blocks:0,perfect:0,counters:0,damage:0})
  }
  scorecard(){
    const rows:[string,(s:typeof this.scores[number])=>string|number][]=[
      ['Landed / thrown',s=>`${s.hits} / ${s.swings}`],['Damage',s=>s.damage],
      ['Blocks',s=>s.blocks],['Perfect guards',s=>s.perfect],['Counters',s=>s.counters]
    ]
    const names=this.mode==='lan'?(this.seat?['Rival','You']:['You','Rival']):['P1',this.mode==='ai'?'CPU':'P2']
    return `<table class="scorecard"><thead><tr><th>${names[0]}</th><th>Match stats</th><th>${names[1]}</th></tr></thead><tbody>
      ${rows.map(([title,get])=>`<tr><td>${get(this.scores[0])}</td><th scope="row">${title}</th><td>${get(this.scores[1])}</td></tr>`).join('')}
    </tbody></table>`
  }
  el=$('#fight')
  private slots:HTMLElement[]
  private clock:HTMLElement
  private callout:HTMLElement
  private cue:HTMLElement
  private impact:HTMLElement
  private tick:HTMLElement
  private label=''
  private progress:Pair<number>=[-1,-1]
  private energy:Pair<number>=[-1,-1]
  private wins:Pair<number>=[-1,-1]
  private comboTimers:Pair<number>=[0,0]
  private padHint=false
  private eyes=false
  private mode:Mode='ai'
  private seat:Seat=0
  private profiles!:Pair<Profile>
  private touch='auto'
  private flicker=false
  private tracker:MiniTracker
  private map:HTMLCanvasElement
  private wait:HTMLElement
  private status:HTMLElement
  private mirror=false
  private orbit=false
  constructor(private controls:Controls) {
    this.el.innerHTML=`
      <div id="impact-edge" aria-hidden="true"></div>
      <div id="match-bars">
        ${fighterPanel(0)}
        <div class="clock"><b>60</b><span>Round 1</span></div>
        ${fighterPanel(1)}
      </div>
      <div id="shout" aria-live="polite" hidden></div>
      <div id="bout-cue" hidden></div>
      <div class="roam-title"><strong>Free roam</strong><span></span></div>
      <canvas id="map" width="248" height="248" aria-label="Rooftop map: gold dots mark the heavy bags"></canvas>
      <div id="trackers" hidden></div>
      <div id="tracking-hold" hidden>
        <p class="eyebrow">Tracking paused</p>
        <strong role="status"></strong>
        <div><button data-command="reconnect">${icon('Video')}Camera setup</button>
          <button data-command="manual">${icon('Keyboard')}Use controls</button></div>
      </div>
      <div class="quick-keys"></div>
      <div class="touch-zone"></div>
      <div class="view-tools">
        <button data-command="perspective" ${attrs('First-person view')} aria-pressed="false">${icon('Eye')}<span>POV</span></button>
        <button data-command="mirror" ${attrs('Toggle full-body mirror (V)')} hidden>${icon('PersonStanding')}<span>Mirror</span></button>
        <button data-command="reconnect" ${attrs('Camera setup')}>${icon('Video')}</button>
        <button data-command="view" ${attrs('Reset view (C). Drag or use Q / E to orbit. Scroll to zoom.')}>${icon('Focus')}</button>
        <button class="pause-button" data-command="pause" ${attrs('Pause (Esc)')}>${icon('Pause')}</button>
      </div>`
    this.slots=$$('.gauge',this.el)
    this.clock=$('.clock b')
    this.tick=$('.clock span')
    this.callout=$('#shout')
    this.cue=$('#bout-cue')
    this.impact=$('#impact-edge')
    this.tracker=new MiniTracker($('#trackers'))
    this.wait=$('#tracking-hold')
    this.status=$('strong',this.wait)
    this.map=$<HTMLCanvasElement>('#map')
  }
  hide(){
    this.el.hidden=true
    this.tracker.clear()
  }
  show(mode:Mode,seat:Seat,profiles:Pair<Profile>,touch:string,calm:boolean){
    this.mode=mode;this.seat=seat;this.profiles=profiles;this.touch=touch
    this.flicker=!calm
    this.el.hidden=false
    this.el.classList.toggle('training',mode==='roam')
    this.wait.hidden=this.callout.hidden=this.cue.hidden=true
    this.mirror=this.orbit=false
    this.label=''
    for(const i of seats){
      const slot=this.slots[i]
      slot.style.setProperty('--c',looks[profiles[i].look].accent)
      $('.hud-id',slot).textContent=i&&mode==='ai'?'CPU':mode==='lan'&&seat===i?'You':`P${i+1}`
      $('strong',slot).textContent=looks[profiles[i].look].name
      const combo=$('.combo',slot)
      combo.hidden=true
      $('.sensor',slot).hidden=true
      this.progress[i]=this.energy[i]=this.wins[i]=-1
    }
    this.hints()
  }
  view(mirror:boolean,orbit:boolean,eyes:boolean) {
    if(this.mirror===mirror&&this.orbit===orbit&&this.eyes===eyes)return
    this.eyes=eyes
    this.mirror=mirror
    this.orbit=orbit
    this.viewHint()
  }
  private viewHint() {
    const pov=$('[data-command="perspective"]',this.el)
    pov.hidden=this.mode==='local'
    this.el.classList.toggle('first-person',this.eyes)
    pov.setAttribute('aria-pressed',String(this.eyes))
    pov.title=this.eyes?'Return to third person (C)':this.mode==='roam'?'First-person view':'First-person view (V)'
    const button=$('[data-command="mirror"]',this.el)
    button.hidden=this.mode!=='roam'||!this.profiles[0].motion
    button.setAttribute('aria-pressed',String(this.mirror))
    $('[data-command="view"]',this.el).classList.toggle('active',this.orbit)
    set($('.roam-title span'),this.mirror?'Mirror · Dance, jump, kick, flip':this.orbit?'Free camera · C to reset':'Walk through the gaps to reach the bags')
    const tip=$('.orbit-hint',this.el)
    if(tip)set(tip,this.eyes?this.mode==='roam'?'Drag to turn':'V to switch view':this.orbit?'C to reset view':'Drag to orbit')
  }
  hints() {
    this.padHint=this.controls.padMode
    const hints=$('.quick-keys'),zone=$('.touch-zone')
    const locals=this.mode==='local'?seats:[this.seat]
    const touched=this.touch==='on'||(this.touch==='auto'&&matchMedia('(any-pointer:coarse)').matches&&!this.padHint)
    this.el.classList.toggle('touch',touched)
    hints.replaceChildren()
    zone.replaceChildren()
    zone.classList.toggle('split',locals.length>1)
    for(const i of locals) {
      const active=this.profiles[i].motion
      const j=this.mode==='lan'?0:i
      const keys=this.controls.keys[j]
      const display=(k:KeyAction)=>this.padHint?padNames[k]:glyph(keys[k])
      const stick=(a:KeyAction)=>`<button class="touch-${a}" data-key="${keys[a]}" ${attrs(`${labels[a]}, player ${i+1}`)}>${compact[a]}</button>`
      if(touched) {
        zone.insertAdjacentHTML('beforeend',`<div class="touch-pad side-${i}" style="--c:var(--p${i})">
          <button class="joystick" data-stick="${j}" ${attrs(`Move player ${i+1}`)}><i></i></button>
          <div>${(['punch','kick','backKick','fly','jump','guard','roll','burst'] as KeyAction[]).map(stick).join('')}</div>
        </div>`)
      }else {
        const bindings=`<span><kbd>${this.padHint?'L stick':directions.map(display).join('')}</kbd> Move</span>`+
          attacks.map(a=>`<span><kbd>${display(a)}</kbd>${compact[a]}</span>`).join('')
        const camera=`<span class="motion-hint">${icon('ScanLine')}<strong>Motion on</strong> <span>${this.mode==='roam'?'V toggles mirror · Dance, jump, kick, backflip':'Step sideways to move · T to recenter'}</span></span>`
        hints.insertAdjacentHTML('beforeend',`<div class="hint-line side-${i}" style="--c:var(--p${i})">${locals.length===2?`<b>P${i+1}</b>`:''}${active?camera:bindings}</div>`)
      }
    }
    if(!touched&&locals.length===1)hints.insertAdjacentHTML('beforeend','<div class="orbit-hint"></div>')
    hints.classList.toggle('single',locals.length===1)
    this.viewHint()
  }
  hold(seat:Seat|null,remote:boolean,sample:Sample|null) {
    const held=remote||seat!==null
    this.wait.hidden=!held
    this.el.classList.toggle('holding',held)
    if(!held)return
    $('div',this.wait).hidden=seat===null
    const who=this.mode==='local'?`P${(seat??0)+1} · `:''
    const hint=trackingHint(sample)??(sample?.fresh?'Stand still to center':'Step back into view')
    set(this.status,seat===null?'Waiting for your opponent’s camera':who+hint)
  }
  event(e:FightEvent,m:Match) {
    const attacker=this.scores[e.seat],defender=this.scores[e.seat?0:1]
    if(e.type==='swing')attacker.swings++
    if(e.type==='hit')attacker.hits++
    if(e.type==='block')defender.blocks++
    attacker.damage+=e.damage??0
    if(e.technique==='perfect')defender.perfect++
    if(e.technique==='counter')attacker.counters++
    if(this.flicker&&this.mode!=='local'&&this.mode!=='roam'&&e.seat!==this.seat&&(e.type==='hit'||e.type==='block')){
      this.impact.style.color=e.type==='hit'?'#ff431a':'#60eaff'
      this.impact.getAnimations().forEach(a=>a.cancel())
      this.impact.animate([{opacity:e.type==='hit'?.46:.23},{opacity:0}],{duration:260,easing:'ease-out'})
    }
    const i=e.type==='block'?(e.seat?0:1):e.seat
    if(e.type==='hit'||e.type==='block'||e.type==='charged') {
      const combo=$('.combo',this.slots[i])
      const n=m.fighters[i].combo
      if(this.mode==='roam'&&e.type==='hit'&&n<2)return
      if(e.type==='charged'&&combo.dataset.technique==='perfect'&&!combo.hidden)return
      combo.dataset.technique=e.technique??''
      const word=e.technique==='perfect'?'Perfect! · Punch':e.technique==='counter'?`Counter · ${e.damage}`:
        e.type==='charged'?'Burst ready':e.type==='block'?'Blocked':n>1?`<b>${n}</b> Hits`:`${names[e.attack??'punch']} · ${e.damage}`
      combo.innerHTML=word
      combo.hidden=false
      if(this.flicker)combo.animate([{scale:1.3,opacity:.6},{scale:1,opacity:1}],{duration:160})
      clearTimeout(this.comboTimers[i])
      this.comboTimers[i]=window.setTimeout(()=>combo.hidden=true,e.technique==='perfect'?600:e.type==='charged'?1100:665)
    }
  }
  draw(match:Match,samples:Pair<Sample|null>,cams:Cameras,yaw:number,incoming?:Attack) {
    if(this.padHint!==this.controls.padMode)this.hints()
    this.tracker.draw(cams,samples,this.profiles,undefined,!this.mirror)
    if(this.mode==='roam') {
      map(this.map,match,yaw,looks[this.profiles[0].look].accent)
      return
    }
    set(this.clock,String(Math.ceil(match.clock)).padStart(2,'0'))
    this.clock.classList.toggle('short',match.clock<=10)
    set(this.tick,`Round ${match.round}`)
    this.cue.hidden=match.phase!=='fight'||this.mode==='local'||!this.wait.hidden
    if(!this.cue.hidden){
      const me=match.fighters[this.seat],rival=match.fighters[this.seat?0:1]
      const gap=Math.hypot(me.x-rival.x,me.z-rival.z)
      const attack=rival.action as Attack
      const threat=incoming??(MOVES[attack]&&rival.elapsed<MOVES[attack].windup?attack:undefined)
      const close=gap<=punchReach
      const kick=gap<=MOVES.kick.range+MOVES.kick.windup*ATTACK_ADVANCE
      const expected=threat&&names[threat]
      const state=expected?'danger':me.action==='guard'?'guard':close?'close':kick?'kick':'far'
      if(this.cue.dataset.state!==state)this.cue.dataset.state=state
      set(this.cue,expected?`${expected} incoming`:state==='guard'?'Guard up':close?'Punch range':kick?'Kick range':'Close the gap')
    }
    for(const i of seats){
      const f=match.fighters[i],slot=this.slots[i]
      if(this.progress[i]!==f.hp) {
        const hp=$('.hp',slot)
        hp.style.setProperty('--hp',`${f.hp}%`)
        hp.setAttribute('aria-valuenow',String(f.hp))
        hp.classList.toggle('danger',f.hp<26)
        this.progress[i]=f.hp
      }
      if(this.wins[i]!==f.wins) {
        const el=$('.rounds',slot)
        el.setAttribute('aria-label',`${f.wins} rounds won`)
        $$('i',el).forEach((e,k)=>e.classList.toggle('won',k<f.wins))
        this.wins[i]=f.wins
      }
      if(this.energy[i]!==f.energy) {
        const el=$('.charge',slot)
        el.style.setProperty('--meter',`${f.energy}%`)
        el.setAttribute('aria-valuenow',String(f.energy))
        slot.classList.toggle('full',f.energy>=100)
        this.energy[i]=f.energy
      }
      const sample=samples[i]
      if(sample) {
        const flag=$('.sensor',slot)
        if(flag.hidden)flag.hidden=false
        const good=sample.status==='tracked'&&sample.fresh
        flag.classList.toggle('tracking',good)
        set(flag,good?(sample.gesture||'Ready'):sample.status==='calibrating'?'Centering':'Searching')
      }else $('.sensor',slot).hidden=true
    }
    const label=match.phase==='intro' ? `Round ${match.round}` :
      match.phase==='fight'&&match.elapsed<.57?'Fight':
      match.phase==='roundOver'?match.winner===null?'Draw':match.clock===0?'Time up':'K.O.':''
    if(label!==this.label) {
      this.label=label
      this.callout.hidden=!label
      this.callout.textContent=label
      this.callout.classList.toggle('hot',label==='K.O.'||label==='Fight')
      if(label&&this.flicker)this.callout.animate([{scale:1.46,opacity:.1},{scale:.94,opacity:1,offset:.74},{scale:1,opacity:1}],{duration:223})
    }
  }
}
