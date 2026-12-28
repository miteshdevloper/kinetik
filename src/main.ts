import './ui/base.css'
import './ui/fight.css'
import './ui/screens.css'
import './ui/cricket.css'
import './ui/menu.css'
import { Timer } from 'three'
import { Stage } from './art/stage'
import { looks, stages } from './art/palette'
import { Sound } from './audio'
import { Cameras, type Sample } from './camera'
import { TrackingHold } from './tracking-hold'
import { Combat } from './combat'
import { Cricket } from './cricket/session'
import { Run } from './running/game'
import { RunHUD, runControls } from './running/hud'
import { Commentary } from './cricket/commentary'
import { CricketHUD, cricketControls } from './cricket/hud'
import { Controls, latch, pressed, releaseTaps, type KeyAction } from './input'
import { Network } from './network'
import { neutral, type Body, type Difficulty, type FightEvent, type Input, type Match, type Mode, type Pair, type Profile, type Seat } from './contracts'
import { Lobby } from './ui/lobby'
import { HUD } from './ui/hud'
import { Studio } from './ui/studio'
import { $, $$, notice, panel, storageSet } from './ui/shared'
import { asset } from './asset'
import { arenas, connectionUI, guide, instructions, loadOptions, pauseContent, resultContent, settings } from './ui/screens'

type Screen='lobby'|'match'|'result'
type Overlay='settings'|'guide'|'controls'|'arenas'|'lan'|'studio'|'pause'|'result'|'rules'
const everyone=[0,1] as const
const dt=1/60
const empty=(look:number):Profile=>({look,motion:false,face:null})
const debug=new URLSearchParams(location.search).has('stats')
const timer=new Timer()

class Kinetik {
  private sound=new Sound()
  private options=loadOptions()
  private saved=false
  private controls=new Controls()
  private lobby=new Lobby()
  private hud=new HUD(this.controls)
  private cricket=new Cricket()
  private run=new Run()
  private runHUD=new RunHUD()
  private cricketHUD=new CricketHUD()
  private commentary=new Commentary(this.sound)
  private stage=new Stage($('#art'))
  private mode:Mode='ai'
  private previousMode:Mode='ai' 
  private boxingMode:Mode='ai'
  private screen:Screen='lobby'
  private paused=false
  private opponentPause=false
  private hold=new TrackingHold()
  private waiting=false
  private cameraIssue=''
  private drags=new Map<number,{x:number,y:number}>()
  private overlay:Overlay|null=null
  private studio:Studio|null=null
  private binding:{seat:Seat,action:KeyAction}|null=null
  private local:Pair<Profile>=[empty(0),empty(1)]
  private profiles:Pair<Profile>=[...this.local]
  private arena=0
  private difficulty:Difficulty='normal'
  private combat:Combat|null=null
  private match:Match|null=null
  private buffer:Pair<Input>=[neutral(),neutral()]
  private remainder=0
  private faces:Pair<Body|null>=[null,null]
  private connecting=false
  private returnFocus:HTMLElement|null=null
  private frames=0
  private drawTime=0
  private elapsed=0
  private lastBeat=''
  private cameraChange=()=>{
    const wasOn=this.local[0].motion
    for(const i of everyone)this.local[i].motion=this.cams.enabled(i)
    if(this.mode==='cricket' && wasOn && !this.local[0].motion)this.cricket.clear()
    if(this.screen==='match'&&this.mode==='roam'&&wasOn!==this.local[0].motion)this.mirror(this.local[0].motion)
    this.refresh(true)
  }
  private cams=new Cameras(
    message=>{
      if(this.studio)this.studio.error(message)
      else {
        if(this.screen==='match') {
          this.cameraIssue=message
          if(!this.paused)this.pause(true,true)
          else if(this.overlay==='pause')this.open('pause')
        }else notice(message)
      }
    },this.cameraChange,
  )
  private net=new Network({
    chase:(rules,seed)=>{
      if(!this.net.seat||this.screen!=='lobby')return
      if(this.mode!=='cricket'){
        this.cams.stop()
        this.cricket.clear()
        this.mode='cricket'
        this.boxingMode='ai'
        this.sound.prepareCricket()
      }
      this.cricket.rules=rules
      this.refresh(true)
      if(seed!==null)this.play(undefined,seed)
      else if(this.overlay==='lan')this.open('lan')
    },
    bat:tick=>{
      if(this.mode!=='cricket'||this.screen!=='match')return
      for(const cue of this.cricket.follow(tick))this.sound.cricket(cue)
    },
    change:()=>this.refresh(),
    closed:reason=>{
      this.leave()
      notice(reason==='Host left'?'The host left the room.':reason)
    },
    peer:online=>{
      if(!online) {
        if(this.screen!=='lobby')this.back()
        this.refresh()
        this.open('lan')
      }else{
        this.net.profile(this.local[this.localSeat],true)
        if(this.mode==='cricket')this.net.chase(this.cricket.rules)
        else this.net.select(this.arena)
        this.refresh()
        if(this.overlay==='lan')this.open('lan')
        else notice('Opponent connected')
      }
    },
    select:stage=>{
      if(this.mode==='cricket'&&this.net.seat&&this.screen==='lobby'){
        this.cams.stop()
        this.mode='lan'
        this.refresh(true)
        if(this.overlay==='lan')this.open('lan')
      }
      this.arena=stage;this.refresh()
    },
    start:m=>{if(this.mode==='lan'&&this.screen==='lobby'&&this.net.seat===1)this.play(m)},
    update:frame=>{
      if(this.mode!=='lan'||this.screen!=='match'||this.net.seat!==1)return
      this.match=frame.match
      for(const e of frame.events)this.feedback(e)
    },
    pause:pause=>{if(this.screen==='match')this.pause(pause,false)},
    lobby:()=>{this.back();notice('Returned to the room')},
  })
  constructor() {
    this.settingsChanged()
    this.refresh()
    this.lobby.fullscreen(!!document.fullscreenElement)
    this.attach()
    timer.connect(document)
    this.stage.renderer.setAnimationLoop(this.tick)
    const code=/^#join=([a-zA-Z0-9]{6})$/.exec(location.hash)?.[1]
    if(code){
      this.mode='lan'
      this.refresh()
      this.open('lan',code.toUpperCase())
      history.replaceState(null,'',location.pathname+location.search)
    }else if(location.hash==='#cricket')this.changeMode('cricket')
    else if(location.hash==='#running')this.changeMode('running')
    else if(location.hash!=='#boxing')this.lobby.picker(true)
    if(debug) {
      $('#stats').hidden=false
      Object.assign(window,{kinetik:this})
    }
  }
  private get localSeat():Seat {return this.mode==='cricket'?0:this.net.seat}
  private refresh(sync=false) {
    const lan=this.net.active
    this.cricket.coop=lan&&this.mode==='cricket'
    this.cricket.seat=this.net.seat
    this.profiles=everyone.map(i=>{
      if(this.cricket.coop)return i===0?this.local[0]:this.net.remote??empty(1)
      if(lan&&i!==this.net.seat)return this.net.remote??empty(i)
      return this.local[i]
    }) as Pair<Profile>
    if(!this.studio)for(const i of everyone)this.stage.setProfile(i,this.profiles[this.cricket.coop&&this.cricket.spectator?1-i:i])
    this.stage.soloLobby(this.mode==='roam'||this.mode==='cricket'||this.mode==='running')
    this.lobby.update({mode:this.mode,profiles:this.profiles,stage:this.arena,lan:this.net.lobby,difficulty:this.difficulty,muted:this.options.muted,
      cricket:{best:this.cricketHUD.best,grip:this.cricket.grip,view:this.cricket.view,...this.cricket.rules}})
    if(sync&&lan)this.net.profile(this.local[this.localSeat])
    if(this.screen==='match'&&this.match)this.hud.hints()
  }
  private settingsChanged() {
    const o=this.options
    this.sound.set(o.music,o.effects,o.muted)
    this.cricket.runScenes=o.runScenes
    if(!o.commentary||o.muted||!o.effects)this.commentary.stop()
    if(this.mode==='cricket'&&o.commentary)this.commentary.prepare()
    this.stage.settings(o.calm,o.low)
    this.lobby.audio(o.muted)
    document.body.classList.toggle('calm',o.calm)
    this.runHUD.prompts=o.runPrompts
    this.runHUD.laneLabel=o.laneLabel
    this.saved=storageSet('options',o)
    if(this.overlay==='settings')this.settingsStatus()
    if(this.screen==='match'&&this.match){
      this.stage.orbit.perspective(o.firstPerson)
      this.hud.show(this.mode,this.net.seat,this.profiles,o.touch,o.calm)
    }
  }
  private settingsStatus(){
    for(const slider of $$<HTMLInputElement>('#music,#effects',panel))slider.disabled=this.options.muted
    $('.preferences-foot span',panel).textContent=this.saved?'Saved on this device':'Session only · Storage unavailable'
  }
  private changeMode(mode:Mode) {
    if(this.cricket.coop && mode!=='cricket')this.leave()
    if(mode==='lan'){
      if(this.mode!=='lan'){
        this.previousMode=this.mode
        this.cams.stop()
      }
      this.mode='lan'
      this.refresh()
      this.open('lan')
      return
    }
    if(this.mode==='lan')this.leave()
    if((mode==='cricket'||mode==='running')&&this.mode!=='cricket'&&this.mode!=='running')
      this.boxingMode=this.mode
    if(mode==='cricket'&&this.mode!=='cricket') {
      this.cricket.clear()
      this.sound.prepareCricket()
      if(this.options.commentary)this.commentary.prepare()
    }
    if(mode!=='local'&&this.cams.enabled(1))this.cams.stop(1)
    this.mode=mode
    this.refresh()
  }
  private leave(){
    this.connecting=false
    this.net.close()
    this.mode=this.previousMode
    this.cams.stop()
    this.back()
  }
  private async connect(code?:string) {
    if(this.connecting||this.net.active)return
    const error=$('#room-error')
    this.connecting=true
    error.hidden=false
    error.textContent=code!==undefined?'Joining room…':'Creating a private room…'
    try {
      await this.net.connect(code)
      if(this.mode==='cricket'&&!code&&!this.cricket.rules.target)this.cricket.rules.target=12*this.cricket.rules.overs
      this.connecting=false
      this.refresh()
      this.open('lan')
    }catch(e) {
      this.connecting=false
      error.textContent=e instanceof Error?e.message:'Could not connect to the room.'
    }
  }
  private async copy(text:string) {
    const el=$('#room-error')
    el.hidden=false
    try {
      await navigator.clipboard.writeText(text)
      el.textContent='Copied to clipboard'
    }catch{
      el.textContent=text
      el.style.userSelect='text'
    }
  }
  private open(overlay:Overlay,code='') {
    if(this.net.seat&&this.net.ready&&this.screen==='lobby'&&overlay!=='lan')this.net.setReady(false)
    this.lobby.toggleLevel(true)
    this.binding=null
    this.controls.clear()
    if(!panel.open) {
      this.returnFocus=document.activeElement as HTMLElement
      panel.showModal()
    }
    if(this.studio) {this.finishStudio();this.refresh()}
    this.overlay=overlay
    panel.removeAttribute('style')
    panel.className=overlay==='arenas'?'stages-modal':`${overlay}-modal`
    panel.scrollTop=0
    switch(overlay) {
      case 'guide':panel.innerHTML=guide();break
      case 'settings':
        panel.innerHTML=settings(this.options,this.lobby.picking?null:this.mode)
        this.settingsStatus()
        break
      case 'controls':
        if(this.mode==='cricket')panel.innerHTML=cricketControls()
        else if(this.mode==='running')panel.innerHTML=runControls()
        else instructions(this.controls)
        break
      case 'arenas':panel.innerHTML=arenas(this.arena);break
      case 'lan':connectionUI(this.net,!!this.local[this.localSeat].face,code,this.mode==='cricket');break
      case 'rules':{
        const {overs,target}=this.cricket.rules
        panel.innerHTML=`<form id="chase-rules"><h2>Run chase</h2>
          <label>Overs (1–20)<input name="overs" required type="number" min="1" max="20" value="${overs}"></label>
          <label>Target runs<input name="target" required type="number" min="${this.net.active?1:0}" max="${overs*36}" value="${target}"></label>
          <p class="hint">${this.net.active?'Alternate balls and chase one score.':'Set 0 to play without a target.'} Maximum: 36 runs per over.</p>
          <div class="panel-actions"><button type="button" class="sub" data-command="close">Cancel</button><button class="primary">Apply</button></div></form>`
        break
      }
      case 'studio':break
      case 'pause':
        panel.innerHTML=pauseContent(this.mode,this.cams.enabled(0)||this.cams.enabled(1),this.opponentPause,this.localSeat,this.net.active)
        if(this.cameraIssue) {
          const error=$('#pause-error')
          error.textContent=this.cameraIssue
          error.hidden=false
        }
        break
      case 'result':{
        if(this.mode==='running'){
          panel.innerHTML=this.runHUD.result(this.run)
          break
        }
        if(this.cricket.game) {
          panel.style.setProperty('--c','var(--lime)')
          panel.innerHTML=this.cricketHUD.result(this.cricket.game,this.net.active)
          break
        }
        const state=this.match!
        const i=state.winner??0
        const [a,b]=state.fighters
        panel.style.setProperty('--c',`var(--p${i})`)
        const name=this.mode==='local'?`P${i+1}`:this.net.active?(i===this.net.seat?'You':'Opponent'):(i===0?'Player 1':'CPU')
        panel.innerHTML=resultContent(name,`${a.wins} &ndash; ${b.wins}`,this.net.active,this.hud.scorecard())
        break
      }
    }
    this.focusPanel()
  }
  private focusPanel(){
    const h=$('h2',panel)
    if(h) { h.id='panel-title';panel.setAttribute('aria-labelledby','panel-title') }
    if(!panel.contains(document.activeElement)||document.activeElement===panel) {
      const button=$('[autofocus],.primary:not(:disabled),.stage-card[aria-pressed=true]',panel)??$('button',panel)
      button?.focus({preventScroll:true})
    }
  }
  private finishStudio(){
    if(!this.studio)return
    this.studio.dispose()
    this.studio=null
    if(this.screen==='match') {
      if(this.mode==='running'){
        this.stage.lobby()
        this.stage.render(0,null,this.faces,undefined,this.run)
        return
      }
      if(!this.cricket.game)this.stage.restoreFight()
      this.stage.render(0,this.match,this.faces,this.cricket.game?this.cricket:undefined)
    }
  }
  private closePanel(){
    this.finishStudio()
    this.overlay=null
    this.binding=null
    if(panel.open)panel.close()
    panel.replaceChildren()
    this.returnFocus?.focus({preventScroll:true})
    this.returnFocus=null
    this.refresh()
  }
  private close(){
    if(this.binding) {this.binding=null;instructions(this.controls);return}
    if(this.overlay==='result'){this.back(true);return}
    if(this.overlay==='pause'){this.pause(false,true);return}
    if(this.paused) {this.open('pause');return}
    if(this.overlay==='lan'&&!this.net.active) {
      this.net.close()
      this.mode=this.previousMode
    }
    this.closePanel()
  }
  private setup(i:Seat,photo:boolean){
    if(this.net.active&&i!==this.localSeat)return
    if(this.screen==='match'&&!this.paused)this.pause(true,true)
    this.cameraIssue=''
    this.open('studio')
    this.studio=new Studio({
      seat:i,mode:this.lobby.picking?'games':this.mode,tab:photo?'photo':'body',profile:this.local[i],cams:this.cams,stage:this.stage,steps:this.options,
      grip:!this.lobby.picking&&this.mode==='cricket'?this.cricket.grip:undefined,
      cricket:!this.lobby.picking&&this.mode==='cricket'?this.cricket:undefined,
      onFace:face=>{
        this.local[i].face=face
        this.stage.setProfile(i,this.local[i])
        this.net.publicFace=false
        this.refresh(true)
        notice(face?'Face applied':'Face removed')
      },
      onShutter:()=>this.sound.ui('capture'),
      onClose:()=>this.close(),
    })
    this.focusPanel()
  }
  private changeLook(i:Seat,delta:number){
    if(this.net.active&&this.localSeat!==i)return
    const p=this.local[i]
    p.look=(p.look+delta+looks.length)%looks.length
    this.refresh(true)
  }
  private chooseArena(id:number) {
    if(this.net.seat!==0)return
    this.arena=(id+stages.length)%stages.length
    if(this.overlay==='arenas')this.close()
    this.net.select(this.arena)
    this.refresh()
  }
  private prepare(){
    if(this.lobby.picking){$('.game-cover').click();return}
    if(this.mode==='lan'||this.cricket.coop) {
      if(!this.net.active||!this.net.peer){this.open('lan');return}
      if(this.net.seat===1) {
        this.net.setReady(!this.net.ready)
        this.refresh()
        this.sound.ui('ready')
        return
      }
      if(!this.net.ready)return
    }
    this.play()
  }
  private play(incoming?:Match,seed=Math.floor(Math.random()*1000000)){
    this.closePanel()
    this.lobby.toggleLevel(true)
    this.clearInputs()
    this.hold.reset()
    this.waiting=false
    this.cameraIssue=''
    this.paused=false
    this.opponentPause=false
    this.screen='match'
    this.lobby.el.hidden=true
    $('#game').classList.add('in-match')
    if(this.mode==='running'){
      this.run=new Run()
      this.sound.scene('match')
      this.sound.ui('start')
      timer.reset()
      return
    }
    if(this.mode==='cricket') {
      this.cricket.start(seed,true)
      if(this.cricket.coop){
        this.net.reset()
        this.net.chase(this.cricket.rules,seed)
        this.refresh()
      }
      this.sound.scene('cricket')
      this.commentary.reset()
      if(this.options.commentary)this.commentary.prepare()
      this.sound.cricket('entrance')
      timer.reset()
      return
    }
    const roam=this.mode==='roam'
    // Setup and the lobby can have an entirely different stance. Never
    // carry their movement, queued strikes or calibration into a new bout.
    for(const i of everyone)if(this.cams.enabled(i))this.cams.calibrate(i)
    this.hud.resetScores();this.sound.prepareBoxing()
    this.combat=incoming?null:new Combat(this.mode==='ai'?this.difficulty:null,undefined,roam)
    this.match=incoming??this.combat!.state
    if(!incoming&&this.net.active)this.net.start(this.match)
    this.hud.show(this.mode,this.net.seat,this.profiles,this.options.touch,this.options.calm)
    this.stage.fight(this.arena,this.net.seat,this.mode==='local',roam,this.cams.enabled(this.localSeat)||this.mode==='local'&&this.cams.enabled(1))
    this.stage.orbit.perspective(this.options.firstPerson)
    this.sound.scene('match')
    timer.reset()
  }
  private clearInputs(){
    this.run.release()
    this.controls.clear()
    this.drags.clear()
    this.net.clearInput()
    this.buffer=[neutral(),neutral()]
    this.remainder=0
  }
  private pause(value:boolean,send:boolean) {
    if(this.screen!=='match'||this.paused===value)return
    this.paused=value
    this.opponentPause=value&&!send
    if(send&&this.net.active)this.net.pause(value)
    this.clearInputs()
    if(this.cricket.game)this.cricket.clear(true)
    if(value) {
      this.open('pause')
      this.commentary.stop()
      this.sound.scene('pause')
    }else{
      this.cameraIssue=''
      this.closePanel()
      this.sound.scene(this.waiting?'pause':this.cricket.game?'cricket':'match')
      timer.reset()
    }
  }
  private back(send=false){
    if(send&&this.net.active)this.net.exit()
    this.screen='lobby'
    this.match=null
    this.combat=null
    this.cricket.game=null
    this.cricket.clear()
    this.cricketHUD.hide()
    this.runHUD.hide()
    this.commentary.reset()
    this.clearInputs()
    this.paused=false
    this.closePanel()
    this.lobby.el.hidden=false
    this.hud.hide()
    $('#game').classList.remove('in-match')
    this.stage.lobby()
    this.sound.scene('menu')
    this.sound.danger(false)
    this.refresh()
  }
  private feedback(e:FightEvent) {
    if(!this.match)return
    this.stage.event(e,this.match)
    this.hud.event(e,this.match)
    this.sound.event(e)
    if(this.net.active&&this.net.seat===0)this.net.event(e)
  }
  private recenter() {
    if(!this.cams.enabled(0)&&!this.cams.enabled(1))return
    if(this.mode==='running')this.run.calibrate()
    for(const i of everyone)this.cams.calibrate(i)
    if(this.paused)this.pause(false,true)
  }
  private mirror(enabled:boolean) {
    if(this.mode!=='roam'||!this.match)return
    if(this.stage.orbit.firstPerson){
      if(this.overlay==='studio'||!enabled)return
      this.perspective(false)
    }
    this.stage.orbit.reset(enabled)
    if(enabled) {
      const f=this.match.fighters[0]
      f.yaw=Math.PI/2
    }
    this.clearInputs()
  }
  private commands(i:Seat,sample:Sample|null) {
    const controller=this.net.active?0:i
    // Mirror mode keeps dance moves, bends and hand gestures entirely
    // independent from combat. The keyboard and stick still move the player.
    const motion=this.stage.orbit.front?undefined:sample?.input
    const input=this.controls.sample(controller,motion)
    input.assist&&=this.options.approach&&!!sample?.guide
    return this.stage.orbit.steer(input,this.match!,i,!!motion&&!this.controls.manual[controller])
  }
  private gameFrame(delta:number,samples:Pair<Sample|null>) {
    const match=this.match!,now=performance.now(),lan=this.net.active
    const orbit=this.stage.orbit
    orbit.tracking(!!samples[this.localSeat]||this.mode==='local'&&!!samples[1])
    orbit.rotate(this.controls.orbitX*delta*3.5,this.controls.orbitY*delta*2)
    this.hud.view(orbit.front,orbit.manual,orbit.firstPerson)
    const seat=this.hold.update(samples,now)
    if(lan)this.net.tracking(seat!==null)
    const waiting=seat!==null||(lan&&this.net.remoteWaiting)
    if(this.waiting!==waiting) {
      this.clearInputs()
      this.waiting=waiting
      this.sound.scene(waiting?'pause':'match')
    }
    this.hud.hold(seat,waiting&&seat===null,seat===null?null:samples[seat])
    if(waiting) {
      // The pose preview and network remain live while the clock, AI and
      // every fighter stay on the same authoritative tick.
      if(lan)this.net.send(now,this.faces[this.net.seat],match)
    }else if(this.combat) {
      latch(this.buffer[0],this.commands(0,samples[0]))
      if(this.mode==='local')latch(this.buffer[1],this.commands(1,samples[1]))
      if(lan) {
        this.net.expire(now)
        this.buffer[1]=this.net.input
      }
      this.remainder+=delta
      while(this.remainder>=dt) {
        const heading=orbit.roam&&orbit.firstPerson?orbit.yaw+Math.PI/2:undefined
        for(const e of this.combat.step(this.buffer,orbit.front,heading))this.feedback(e)
        releaseTaps(this.buffer[0])
        releaseTaps(this.buffer[1])
        this.remainder-=dt
      }
      if(lan)this.net.send(now,this.faces[0],match,match.phase==='over')
    }else if(lan){
      const local=this.commands(1,samples[1])
      const immediate=local.guard!==this.net.out.guard||pressed(local)||
        Math.hypot(this.net.out.move-local.move,this.net.out.depth-local.depth)>.4
      latch(this.net.out,local)
      this.net.send(now,this.faces[1],match,immediate)
    }
    this.hud.draw(match,samples,this.cams,orbit.yaw,this.combat?.incoming)
    this.sound.danger(!waiting&&match.phase==='fight'&&match.fighters.some(f=>f.hp<=25))
    if(match.phase==='over'){
      this.screen='result'
      this.open('result')
      this.sound.scene('result')
    }
  }
  private tick=()=>{
    timer.update()
    const delta=Math.min(.135,Math.max(0,timer.getDelta()))
    if(document.hidden)return
    this.controls.poll(this.screen==='match'&&!this.paused,this.gamepad)
    if(this.lobby.picking&&!this.studio){
      $('#boot').hidden=true
      return
    }
    const samples=this.cams.sample(this.mode==='running'||this.mode==='cricket'?1:this.options.sensitivity,
      this.match?.phase==='intro'&&!this.studio)
    for(const i of everyone) {
      this.faces[i]=this.net.active&&this.net.seat!==i?this.net.pose:samples[i]?.body??null
    }
    if(!this.lobby.picking&&this.mode==='cricket'&&(!this.paused||this.studio)) {
      const video=this.cams.video(0), now=performance.now()
      this.cricket.track(samples[0],video?.videoHeight?video.videoWidth/video.videoHeight:1,now,delta)
      if(this.screen==='match'&&!this.paused&&this.cricket.game) {
        if(this.controls.sample(0).jump)this.cricket.press(now)
        if(!this.cricket.game.finished)for(const cue of this.cricket.advance(delta,now,this.cams.enabled(0),
          this.cricket.coop?tick=>this.net.bat(tick):undefined))this.sound.cricket(cue)
        if(this.cricket.coop){
          const batter=this.cricket.spectator?1:0
          this.stage.setProfile(0,this.profiles[batter])
          this.stage.setProfile(1,this.profiles[1-batter])
        }
        this.cricketHUD.draw(this.cricket,this.cams,samples,this.profiles,this.controls.padMode)
        const g=this.cricket.game
        if(this.options.commentary)this.commentary.update(g,this.options.muted?0:this.options.effects)
        const beat=g.walkIn?`walk${Math.floor((g.time+5.95)*8/3.6)}`:this.cricket.running?`run${Math.floor((g.after-.48)*5.5)}`:g.replay?'replay':''
        if(beat&&beat!==this.lastBeat)this.sound.cricket(g.replay?'replay':'stride')
        this.lastBeat=beat
        if(this.cricket.game.finished) {
          this.screen='result'
          this.open('result')
          if(this.cricket.game.won)this.sound.cricket('won')
          else this.sound.scene('result')
        }
      }
    }
    if(this.mode==='running'&&this.screen==='match'&&!this.paused){
      this.run.track(samples[0],this.cams.enabled(0))
      this.run.step(delta)
      this.runHUD.draw(this.run,this.cams,samples,this.profiles)
      if(this.run.hit){
        this.screen='result'
        this.sound.ui('back')
        this.sound.scene('result')
        this.open('result')
      }
    }
    if(this.screen==='match'&&this.match&&!this.paused)this.gameFrame(delta,samples)
    if(!this.paused||this.studio){
      // Keep simulation, scoring, input and feedback at display cadence. Only
      // the expensive 3D pass shares its time with a busy camera worker.
      this.drawTime+=delta
      if(this.drawTime>=.03 || !(samples[0]?.limitScene||samples[1]?.limitScene)){
        this.stage.render(this.drawTime,this.match,this.faces,!this.lobby.picking&&this.mode==='cricket'?this.cricket:undefined,
          this.mode==='running'?this.run:undefined,this.screen==='lobby')
        this.drawTime=0
        if(debug)this.frames++
      }
      this.studio?.render()
    }
    if(!$('#boot').hidden)$('#boot').hidden=true
    if(debug) {
      this.elapsed+=delta
      if(this.elapsed>.61){
        const info=this.stage.renderer.info.render
        const tracking=samples.map(s=>s?` · ${s.fps} pose fps ${s.model}/${s.delegate} · ${s.inference} ms inference / ${s.latency} ms total · ${s.pipeline}${s.recovery?' · '+s.recovery:''}`:'').join('')
        $('#stats').textContent=`${Math.round(this.frames/this.elapsed)} fps · ${info.calls} draws · ${info.triangles.toLocaleString()} tris${tracking}`
        this.elapsed=this.frames=0
      }
    }
  }
  private gamepad=(action:'accept'|'next'|'prev'|'back'|'pause')=>{
    if(action==='pause') {this.pause(true,true);return}
    if(action==='back') {this.escape();return}
    const root=panel.open?panel:this.lobby.el
    const current=document.activeElement as HTMLElement
    if(action==='accept') {
      this.sound.unlock()
      if(current&&root.contains(current)&&current!==panel)current.click()
      else if(!panel.open)this.prepare()
      return
    }
    const list=$$('button:not(:disabled),input:not(:disabled),select:not(:disabled)',root).filter(b=>b.offsetWidth>0)
    const index=list.indexOf(current)
    list[(index+(action==='next'?1:-1)+list.length)%list.length]?.focus()
  }
  private escape(){
    if(panel.open){this.close();return}
    if(this.screen==='match')this.pause(true,true)
    else if($('#levels')&&!$('#levels').hidden)this.lobby.toggleLevel(true)
    else if(!this.lobby.picking&&!this.net.active)this.lobby.picker(true)
  }
  private perspective(enabled:boolean){
    if(!this.match||this.mode==='local')return
    this.options.firstPerson=enabled
    this.stage.orbit.perspective(enabled)
    this.saved=storageSet('options',this.options)
    notice(enabled?'First person':'Third person')
  }
  private switchView() {
    if(this.mode==='cricket') {
      this.cricket.view=this.cricket.view==='first'?'third':'first'
      this.refresh()
    } else if(this.stage.orbit.firstPerson)this.perspective(false)
    else this.stage.orbit.reset(this.stage.orbit.front)
  }
  private keyboard=(e:KeyboardEvent)=>{
    if (e.ctrlKey||e.altKey||e.metaKey)return
    this.sound.unlock()
    if(e.code==='Escape') {
      e.preventDefault()
      if(!e.repeat)this.escape()
      return
    }
    if(this.binding&&!e.repeat) {
      e.preventDefault()
      const {seat,action}=this.binding
      if(!this.controls.bind(seat,action,e.code)) {
        $('#key-help').textContent='That key is reserved. Choose another or press Esc to cancel.'
      }else {
        this.binding=null
        instructions(this.controls)
        $(`[data-seat="${seat}"][data-action="${action}"]`).focus()
        this.hud.hints()
      }
      return
    }
    if(panel.open)return
    if(this.screen==='match') {
      if(this.mode==='running'){
        if(e.code==='KeyT'){if(!e.repeat)this.recenter();return}
        if(['Space','ArrowLeft','ArrowRight','ArrowDown','ArrowUp','KeyW','KeyA','KeyS','KeyD'].includes(e.code)){
          e.preventDefault()
          if(!e.repeat)this.run.action(e.code,e.code)
        }
        return
      }
      if(e.code==='KeyC'){if(!e.repeat)this.switchView();return}
      if(e.code==='KeyV'&&(this.mode==='ai'||this.mode==='lan')){if(!e.repeat)this.perspective(!this.stage.orbit.firstPerson);return}
      if(e.code==='KeyV'&&this.cams.enabled(0)){if(!e.repeat)this.mirror(!this.stage.orbit.front);return}
      if(e.code==='KeyT'){if(!e.repeat)this.recenter();return}
      if(this.mode==='cricket') {
        if(e.code==='KeyH'&&!e.repeat)this.cricket.switched=!this.cricket.switched
        if(e.code==='KeyG'&&!e.repeat)this.cricket.toggleGrip()
        if(e.code==='Space'&&!(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          if(!e.repeat)this.cricket.press(performance.now())
        }
        return
      }
      this.controls.keyDown(e)
      return
    }
    if(this.screen!=='lobby'||e.repeat||e.target instanceof HTMLInputElement)return
    if(this.lobby.picking&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)){
      e.preventDefault()
      this.lobby.cycle(e.code==='ArrowLeft'||e.code==='ArrowUp'?-1:1)
      this.sound.ui('move')
      return
    }
    if(e.code==='Enter'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();this.prepare()}
    else if(e.code==='ArrowLeft'||e.code==='ArrowRight') {
      e.preventDefault()
      this.changeLook(this.localSeat,e.code==='ArrowLeft'?-1:1)
      this.sound.ui('move')
    }
  }
  private clicked=(e:MouseEvent)=>{
    const el=(e.target as Element).closest<HTMLButtonElement>('button[data-command]')
    const cmd=el?.dataset.command
    if(cmd!=='difficulty')this.lobby.toggleLevel(true)
    if(!cmd||!el)return
    if(e.detail>0)el.blur()
    this.sound.unlock()
    if(cmd==='boxing'||cmd==='lan'||cmd==='join'||cmd==='ai'||cmd==='local'||cmd==='roam')this.sound.prepareBoxing()
    if(cmd!=='play'&&cmd!=='restart')this.sound.ui(cmd==='close'||cmd==='exit'?'back':'select')
    const delta=Number(el.dataset.delta)
    const fromPicker=el.classList.contains('game-cover')
    if(fromPicker)this.lobby.picker(false)
    switch(cmd){
      case 'games':
        if(this.net.active){this.open('lan');notice('Leave the room to switch games');break}
        this.lobby.picker(true)
        break
      case 'rules':if(!this.net.seat)this.open('rules');break
      case 'coop':
        this.previousMode='cricket'
        this.open('lan')
        break
      case 'switch-side':this.cricket.switched=!this.cricket.switched;break
      case 'skip-six':this.cricket.press(performance.now());break
      case 'boxing':if(this.mode==='cricket'||this.mode==='running')this.changeMode(this.boxingMode);break
      case 'running':this.changeMode('running');break
      case 'ai':case 'local':case 'lan':case 'roam':case 'cricket':this.changeMode(cmd);break
      case 'right-grip':case 'both-grip':
        this.cricket.grip=cmd==='right-grip'?'right':'both'
        this.refresh()
        break
      case 'first-view':case 'third-view':
        this.cricket.view=cmd==='first-view'?'first':'third'
        this.refresh()
        break
      case 'guide':case 'controls':case 'settings':case 'arenas':this.open(cmd);break
      case 'defaults':{
        const defaults=loadOptions({})
        for(const key of Object.keys(defaults) as (keyof typeof defaults)[]){
          if(panel.querySelector(`#${key}`))Object.assign(this.options,{[key]:defaults[key]})
        }
        this.settingsChanged()
        this.open('settings')
        if(this.saved)$('.preferences-foot span',panel).textContent='Defaults restored'
        break
      }
      case 'sound': this.options.muted=!this.options.muted;this.settingsChanged();break
      case 'full':
        if(document.fullscreenElement)void document.exitFullscreen().catch(()=>notice('Could not exit full screen'))
        else void document.documentElement.requestFullscreen().catch(()=>notice('Full screen is not available here'))
        break
      case 'camera0':case 'camera1':case 'face0':case 'face1':this.setup(cmd.endsWith('1')?1:0,cmd.startsWith('face'));break
      case 'look0':case 'look1':this.changeLook(cmd==='look0'?0:1,delta);break
      case 'stage':this.chooseArena(this.arena+delta);break
      case 'arena':this.chooseArena(Number(el.dataset.id));break
      case 'difficulty':this.lobby.toggleLevel();break
      case 'level':this.difficulty=el.dataset.level as Difficulty;this.refresh();break
      case 'play':this.prepare();break
      case 'pause':this.pause(true,true);break
      case 'resume':this.pause(false,true);break
      case 'recenter':this.recenter();break
      case 'reconnect':this.setup(this.hold.seat??this.localSeat,false);break
      case 'manual':this.cams.stop();break
      case 'grip':this.cricket.toggleGrip();break
      case 'view':this.switchView();break
      case 'perspective':this.perspective(!this.stage.orbit.firstPerson);break
      case 'mirror':this.mirror(!this.stage.orbit.front);break
      case 'exit':this.back(true);break
      case 'restart':if(!this.net.active)this.play();break
      case 'close':this.close();break
      case 'bind':
        instructions(this.controls)
        this.binding={seat:Number(el.dataset.seat) as Seat,action:el.dataset.action as KeyAction}
        $(`[data-seat="${this.binding.seat}"][data-action="${this.binding.action}"]`,panel).classList.add('listening')
        $('#key-help').textContent='Press a key. If already assigned, the keys will swap. Esc cancels.'
        break
      case 'reset-keys':
        this.controls.reset();this.binding=null;instructions(this.controls);this.hud.hints()
        break
      case 'host':void this.connect();break
      case 'leave':this.leave();break
      case 'copy-code':void this.copy(this.net.code);break
      case 'copy-link':void this.copy($<HTMLSelectElement>('#invite-link').value);break
    }
    if(fromPicker&&!panel.open&&!e.detail)$('#play').focus()
  }
  private cameraControls(){
    const root=$('#game'),orbit=this.stage.orbit
    const playing=()=>this.screen==='match'&&!this.paused&&!panel.open
    const span=()=>{
      const [a,b]=this.drags.values()
      return b?Math.hypot(a.x-b.x,a.y-b.y):0
    }
    root.addEventListener('pointerdown',e=>{
      if(!playing()||e.button!==0||(e.target as Element).closest('button,dialog')||this.drags.size>=2)return
      if(this.mode==='cricket') {
        this.cricket.press(performance.now())
        return
      }
      this.drags.set(e.pointerId,{x:e.clientX,y:e.clientY})
      root.setPointerCapture(e.pointerId)
    })
    root.addEventListener('pointermove',e=>{
      const from=this.drags.get(e.pointerId)
      if(!from||!playing())return
      const before=span(),dx=e.clientX-from.x,dy=e.clientY-from.y
      if(this.mode==='running'){
        if(Math.max(Math.abs(dx),Math.abs(dy))<24)return
        this.run.action(Math.abs(dx)>Math.abs(dy)?dx>0?'ArrowRight':'ArrowLeft':dy>0?'ArrowDown':'ArrowUp',e.pointerId)
        this.drags.delete(e.pointerId)
        return
      }
      from.x=e.clientX;from.y=e.clientY
      if(this.drags.size===2)orbit.dolly((before-span())*4.2)
      else orbit.rotate(-dx/innerWidth*7.2,dy/innerHeight*2.6)
    })
    const up=(e:PointerEvent)=>{this.drags.delete(e.pointerId);this.run.release(e.pointerId)}
    root.addEventListener('pointerup',up)
    root.addEventListener('pointercancel',up)
    root.addEventListener('lostpointercapture',up)
    root.addEventListener('wheel',e=>{
      if(!playing()||this.mode==='cricket'||e.ctrlKey)return
      e.preventDefault()
      orbit.dolly(e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?240:1))
    },{passive:false})
  }
  private attach(){
    this.cameraControls()
    document.addEventListener('keydown',this.keyboard)
    document.addEventListener('keyup',e=>this.run.release(e.code))
    window.addEventListener('blur',()=>this.run.release())
    document.addEventListener('click',this.clicked)
    document.addEventListener('pointerdown',()=>this.sound.unlock(),{once:true})
    document.addEventListener('fullscreenchange',()=>this.lobby.fullscreen(!!document.fullscreenElement))
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&this.screen==='match')this.pause(true,true)})
    panel.addEventListener('cancel',e=>{e.preventDefault();this.close()})
    panel.addEventListener('click',e=>{
      if(e.target!==panel)return
      const r=panel.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)this.close()
    })
    panel.addEventListener('submit',e=>{
      e.preventDefault()
      if(this.overlay==='lan')void this.connect($<HTMLInputElement>('#join-code').value)
      if(this.overlay==='rules'&&!this.net.seat){
        const data=new FormData(e.target as HTMLFormElement)
        this.cricket.rules={overs:Number(data.get('overs')),target:Number(data.get('target'))}
        this.net.chase(this.cricket.rules)
        this.close()
      }
    })
    panel.addEventListener('input',e=>{
      const field=e.target as HTMLInputElement
      if(this.overlay==='rules'&&field.name==='overs'){
        const target=$<HTMLInputElement>('[name=target]',panel)
        target.max=String(36*Number(field.value))
        return
      }
      if(field.id==='share-face'){
        this.net.publicFace=field.checked
        this.net.profile(this.local[this.localSeat])
        return
      }
      if(this.overlay==='studio'&&field.id==='practice-speed'){
        this.options.sensitivity=Number(field.value)/100
        field.nextElementSibling!.textContent=field.value+'%'
        this.saved=storageSet('options',this.options)
        return
      }
      if(this.overlay!=='settings')return
      switch(field.id){
        case 'low':case 'calm':case 'muted':case 'approach':case 'firstPerson':case 'commentary':case 'runScenes':case 'runPrompts':case 'laneLabel':this.options[field.id]=field.checked;break
        case 'music':case 'effects':case 'sensitivity':
          this.options[field.id]=Number(field.value)/100
          field.nextElementSibling!.textContent=field.value+'%'
          break
        case 'touch':this.options.touch=field.value as 'on'|'off'|'auto';break
      }
      this.settingsChanged()
    })
    window.addEventListener('pagehide',e=>{
      this.studio?.dispose()
      this.studio=null
      this.net.close()
      this.cams.stop()
      if(!e.persisted)this.sound.dispose()
    })
    window.addEventListener('pageshow',e=>{if(e.persisted)this.leave()})
    this.stage.renderer.domElement.addEventListener('webglcontextlost',()=>{
      if(this.screen==='match')this.pause(true,true)
      notice('Graphics interrupted. Waiting for the device to recover.')
    })
  }
}

try {
  new Kinetik()
}catch(error){
  console.error(error)
  const boot=$('#boot')
  boot.classList.add('error')
  boot.innerHTML=`<img src="${asset('k.svg')}" alt="Kinetik"><p>Kinetik needs WebGL 2. Enable hardware acceleration in Chrome or Edge and reload.</p><button class="primary">Reload</button>`
  $('button',boot).onclick=()=>location.reload()
}
