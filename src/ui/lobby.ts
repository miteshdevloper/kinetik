import { looks, stages } from '../art/palette'
import type { Difficulty, Mode, Pair, Profile, Seat } from '../contracts'
import type { Grip, View } from '../cricket/game'
import { $, $$, attrs, icon, storageGet } from './shared'
import { asset } from '../asset'

export interface LobbyState {
  profiles: Pair<Profile>
  mode: Mode
  difficulty: Difficulty
  stage: number
  lan: { seat: Seat, peer: boolean, ready: boolean, code: string } | null
  muted:boolean
  cricket: { best: number; grip: Grip; view: View; overs:number; target:number }
}
const arrow = (id:string,delta:number,label:string) =>
  `<button class="arrow" ${attrs(label)} data-command="${id}" data-delta="${delta}">${icon(delta>0?'ChevronRight':'ChevronLeft')}</button>`
const levels=['easy','normal','hard'] as const
const glove=`<svg class="icon" viewBox="0 0 26 26" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2">
  <path d="M7 18 4 14Q2 12 3 8L4 6Q6 2 12 2h3q6 0 6 6v3q3 0 2 4l-4 4M7 18v5h12v-5z"/>
  <path d="M21 11h-4a4 4 0 0 0-4 4m-5-8q1-2 4-2"/></svg>`
const bat=`<svg class="icon" viewBox="0 0 26 26" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2">
  <path d="m3 18 10-10q1-1 3 0l2 2q1 2 0 3L8 23q-1 1-2 0l-3-3q-1-1 0-2ZM17 9l6-6m-1-1 2 2M9 18l4-4"/>
  <circle cx="20.8" cy="20.8" r="2.8"/></svg>`
const playerCard = (i: Seat)=>`
  <article class="player player-${i}" aria-label="Player ${i+1}">
    <div class="tag-line"><span class="player-tag"></span><i></i><i></i><i></i></div>
    <div class="fighter-select">
      ${arrow('look'+i,-1,`Previous fighter for player ${i+1}`)}
      <h2 aria-live="polite">${looks[i].name}</h2>
      ${arrow('look'+i,1,`Next fighter for player ${i+1}`)}
    </div>
    <div class="player-choices"></div>
  </article>`
const cover=(game:string,symbol:string,players:string,description:string)=>`
  <button class="game-cover" data-command="${game.toLowerCase()}" aria-label="${game}: ${players}">
    <img alt="" src="${asset(`covers/${game.toLowerCase()}.webp`)}" draggable="false">
    <span class="cover-symbol">${symbol}</span>
    <span class="cover-info">
      <span class="cover-name">${game}</span>
      <span class="cover-copy">${description}</span>
      <span class="cover-bottom">${icon(game==='Running'?'UserRound':'UsersRound')}${players}<i>${icon('ArrowRight')}</i></span>
    </span>
  </button>`
export class Lobby {
  el=$('#lobby')
  get picking(){return this.el.classList.contains('picking')}
  picker(open:boolean){
    this.el.classList.toggle('picking',open)
    $('.game-picker').hidden=!open
    if(open){
      const selected=$('.sports [aria-pressed=true]').dataset.command
      $(`.game-cover[data-command="${selected}"]`).focus({preventScroll:true})
    }
  }
  cycle(step:number){
    const cards=$$('.game-cover')
    const i=cards.findIndex(c=>c===document.activeElement)
    cards[i<0?0:(i+step+cards.length)%cards.length].focus()
  }
  constructor() {
    this.el.innerHTML=`
      <header class="topbar">
        <div class="wordmark"><img src="${asset('k.svg')}" alt=""/><h1>Kinetik</h1></div>
        <button class="all-games" data-command="games">${icon('ArrowLeft')}Games</button>
        <nav class="sports" aria-label="Sport">
          <button data-command="boxing" aria-pressed="true">${glove}Boxing</button>
          <button data-command="cricket" aria-pressed="false">${bat}Cricket</button>
          <button data-command="running" aria-pressed="false">${icon('PersonStanding')}Running</button>
        </nav>
        <nav class="modes" aria-label="Match mode">
          <button data-command="ai" aria-pressed="true">${icon('Bot')}Vs AI</button>
          <button data-command="local" aria-pressed="false">${icon('UsersRound')}Local 2P</button>
          <button data-command="lan" aria-pressed="false">${icon('Wifi')}LAN Play</button>
          <button data-command="roam" aria-pressed="false">${icon('Move')}Free Roam</button>
        </nav>
        <div class="utilities">
          <button class="controls-btn" data-command="controls" ${attrs('Controls')}>${icon('Gamepad2')}<span>Controls</span></button>
          <i class="divider"></i>
          <button data-command="sound" class="icon-btn" ${attrs('Mute audio')}>${icon('Volume2')}</button>
          <button data-command="settings" class="icon-btn" ${attrs('Settings')}>${icon('Settings')}<span>Settings</span></button>
          <button data-command="full" class="icon-btn" ${attrs('Full screen')}>${icon('Maximize')}</button>
        </div>
      </header>
      <section class="game-picker" aria-labelledby="choose-game" hidden>
        <div class="picker-title">
          <h2 id="choose-game">Choose your <em>game</em></h2>
          <div class="picker-actions"><button class="help-games" data-command="guide" ${attrs('How to play')}>${icon('CircleHelp')}<span>How to play</span></button>
          <button class="setup-camera" data-command="camera0">${icon('Video')}<span>Camera setup</span></button></div>
        </div>
        <nav class="game-grid" aria-label="Game selection">
          ${cover('Boxing',glove,'Solo · Local 2P · LAN','Fight in the ring or train in Free Roam.')}
          ${cover('Cricket',bat,'Solo · LAN co-op','Hit sixes and chase a target.')}
          ${cover('Running',icon('PersonStanding'),'Solo','Dodge chickens in Hen Dash.')}
        </nav>
        <footer><span>${icon('Video')}<span class="input-note">Camera optional · Keyboard and touch supported</span></span>
          <span class="key-guide"><kbd>←</kbd><kbd>→</kbd> Browse <kbd>Enter</kbd> Select</span>
        </footer>
      </section>
      <div class="versus" aria-label="Versus"><img alt="" src="${asset('versus.svg')}" draggable="false" /></div>
      <div class="solo-intro" hidden>
        <p class="eyebrow">Solo training</p>
        <h2>Free <em>Roam</em></h2>
        <p>Walk through the ropes and try the four heavy bags. Turn on your camera for a full-body mirror.</p>
        <button class="flat" data-command="controls">${icon('Gamepad2')}View controls</button>
      </div>
      <button class="room-link" data-command="lan" hidden></button>
      <div class="match-options">
        ${playerCard(0)}
        ${playerCard(1)}
        <div class="center-choices">
          <div class="cricket-intro run-intro" hidden>
            <p class="cricket-kicker"><span>3 lanes</span>Endless run</p>
            <h2>Hen <em>Dash</em></h2>
            <p class="cricket-copy">Dodge the giant chickens. Jump over yellow hurdles and duck under blue gates.</p>
            <p class="cricket-copy">Step left or right in the camera to change lanes. Your runner handles the sprint.</p>
            <p class="cricket-best">${icon('Trophy')}Personal best <b></b></p>
          </div>
          <div class="cricket-intro" hidden>
            <p class="cricket-kicker"><span>6 balls</span>Mixed pace</p>
            <h2>Super <em>Over</em></h2>
            <p class="cricket-copy">Time your swing in the green zone. Find a gap or clear the rope for six.</p>
            <div class="chase-settings">
              <button data-command="rules"></button>
              <button data-command="coop">${icon('Wifi')} LAN co-op</button>
            </div>
            <div class="cricket-choice" role="group" aria-label="Bat tracking">
              <span>Bat</span>
              <button data-command="right-grip">Right hand</button>
              <button data-command="both-grip">Two hands</button>
            </div>
            <div class="cricket-choice" role="group" aria-label="View">
              <span>View</span>
              <button data-command="first-view">First person</button>
              <button data-command="third-view">Behind batter</button>
            </div>
            <p class="cricket-best">${icon('Trophy')}Personal best <b>0</b></p>
          </div>
          <div class="stage-select" role="group" aria-label="Select arena">
            ${arrow('stage',-1,'Previous arena')}
            <button data-command="arenas" ${attrs('Choose arena')}>${icon('MapPin')}<span></span></button>
            ${arrow('stage',1,'Next arena')}
          </div>
          <button id="play" data-command="play" class="primary"><span>Fight</span>${icon('ChevronsRight')}</button>
          <p class="cricket-input" hidden></p>
        </div>
      </div>`
  }

  audio(muted:boolean) {
    const b=$('button[data-command="sound"]')
    b.title = muted ? 'Enable audio' : 'Mute audio'
    b.setAttribute('aria-label',b.title)
    b.innerHTML=icon(muted?'VolumeX':'Volume2')
  }
  fullscreen(active:boolean) {
    const b=$('button[data-command="full"]')
    b.hidden = !document.fullscreenEnabled
    b.title = active ? 'Exit full screen' : 'Full screen'
    b.setAttribute('aria-label',b.title)
    b.innerHTML=icon(active?'Minimize':'Maximize')
  }
  update({profiles,mode,difficulty,stage,lan,muted,cricket}:LobbyState) {
    this.audio(muted)
    $('.setup-camera span').textContent=profiles[0].motion?'Camera on':'Camera setup'
    $('.setup-camera').classList.toggle('active',profiles[0].motion)
    $('.input-note').textContent=profiles[0].motion?'Camera on · Video stays on this device':'Camera optional · Keyboard and touch supported'
    const running=mode==='running',batting=mode==='cricket',solo=mode==='roam'||batting||running
    this.el.classList.toggle('batting',batting||running)
    this.el.classList.toggle('sprinting',running)
    $('.modes').hidden=$('.stage-select').hidden=batting||running
    $('.cricket-intro:not(.run-intro)').hidden=!batting
    $('.run-intro').hidden=!running
    $('.cricket-input').hidden=!batting&&!running
    if(running){
      $('.run-intro b').textContent=`${storageGet('run-best',0)} m`
      $('.cricket-input').textContent=profiles[0].motion?'Jump above the shoulder line · Squat to duck':'Arrow keys or swipe · Space to jump'
    }
    for(const tab of $$('.sports button'))tab.setAttribute('aria-pressed',String(tab.dataset.command===(batting||running?mode:'boxing')))
    if (batting) {
      const intro=$('.cricket-intro:not(.run-intro)')
      $('.cricket-kicker',intro).innerHTML=`<span>${cricket.overs*6} balls</span>${lan?'Shared innings':'Mixed pace'}`
      $('h2',intro).innerHTML=lan?'Team <em>Chase</em>':cricket.target?'Run <em>Chase</em>':cricket.overs===1?'Super <em>Over</em>':'Free <em>Batting</em>'
      const rules=$<HTMLButtonElement>('[data-command=rules]')
      rules.disabled=!!lan?.seat
      rules.textContent=`${cricket.overs} over${cricket.overs===1?'':'s'} · ${cricket.target?`Target ${cricket.target}`:'No target'}`
      $('[data-command=coop]').innerHTML=`${icon('Wifi')} ${lan?`Room ${lan.code}`:'LAN co-op'}`
      $('.cricket-copy',intro).textContent=lan?'Take turns each ball. Both scores count toward one team target.':'Swing in the green zone. Find a gap or clear the rope for six.'
      for (const button of $$('.cricket-choice button')) {
        button.setAttribute('aria-pressed',String([`${cricket.grip}-grip`,`${cricket.view}-view`].includes(button.dataset.command!)))
      }
      $('.cricket-best b',intro).textContent=`${cricket.best} / 36`
      $('.cricket-input').textContent=profiles[0].motion
        ? cricket.grip==='both'?'Camera on · Bring both wrists together at the bat':'Camera on · Bat follows your right wrist'
        : 'Camera off · Press Space or tap to swing'
    }
    this.el.classList.toggle('solo',solo)
    $('.solo-intro').hidden=mode!=='roam'
    $('.versus').hidden=solo
    $('.player-1').hidden=solo
    for(const tab of $$('nav.modes button'))tab.setAttribute('aria-pressed',String(tab.dataset.command===mode))
    const room=$('.room-link')
    room.hidden=!lan||batting
    room.innerHTML=lan?`${icon('Wifi')} Room ${lan.code} <span>${lan.peer?'Connected':'Invite friend'}</span>`:''
    for(const i of [0,1] as const) {
      const profile=profiles[i]
      const item=$(`.player-${i}`)
      const name=$('h2',item), choices=$('.player-choices',item)
      const computer=mode==='ai'&&i===1
      const locked=mode==='lan'&&(lan?.seat??0)!==i
      const look=looks[profile.look]
      const waiting=locked&&!lan?.peer
      document.documentElement.style.setProperty('--p'+i,look.accent)
      item.style.setProperty('--c',look.accent)
      item.classList.toggle('waiting',waiting)
      $('.player-tag',item).textContent=running?'Runner':batting?'Batter':computer?'CPU':waiting?'Open slot':`Player ${i+1}`+(lan&&!locked?' · You':'')
      if(name.textContent!==look.name){
        name.textContent=look.name
        name.animate([{opacity:.4,translate:'0 6px'},{opacity:1,translate:'0 0'}],{duration:200})
      }
      for(const b of $$<HTMLButtonElement>('.arrow',item))b.disabled=locked
      let options=''
      if(locked) {
        options=`<button class="flat" data-command="lan">${icon(waiting?'UsersRound':profile.motion?'Video':'Wifi')}${waiting?'Invite friend':lan?.ready||i===0?'Connected':'In lobby'}</button>`
      }else{
        options=computer?`
          <button class="flat" data-command="difficulty" aria-haspopup="true" aria-expanded="false" ${attrs('AI difficulty')}>
            ${icon('Gauge')}<span>${difficulty}</span>${icon('ChevronDown','tiny')}
          </button>
          <div id="levels" hidden>${levels.map(d=>`<button data-command="level" data-level="${d}" aria-pressed="${difficulty===d}">${d}${d===difficulty?icon('Check'):''}</button>`).join('')}</div>`:
          `<button class="flat ${profile.motion?'active':''}" data-command="camera${i}" ${attrs(`Camera setup for player ${i+1}`)}>
            ${icon('Video')}<span>${profile.motion?'Motion on':batting?'Enable camera':'Camera setup'}</span>${profile.motion?'<i class="led"></i>':''}
          </button>`
        options+=`<button class="flat ${batting?'face-choice':'square'} ${profile.face?'active':''}" data-command="face${i}" ${attrs(`Customize face for ${computer?'the CPU':`player ${i+1}`}`)}>${icon('ScanFace')}${batting?'<span>Face</span>':''}</button>`
      }
      if(choices.dataset.state!==options) {
        choices.innerHTML=options
        choices.dataset.state=options
      }
    }
    $('.stage-select span').textContent=stages[stage]
    for(const b of $$<HTMLButtonElement>('.stage-select button')) b.disabled=!!lan?.seat
    const play=$<HTMLButtonElement>('#play')
    const label=running?'Start running':lan?(!lan.peer?'Invite':lan.seat?(lan.ready?'Ready!':'Ready up'):lan.ready?(batting?'Start chase':'Fight'):'Waiting'):batting?'Start batting':solo?'Explore':'Fight'
    play.classList.toggle('compact',label.length>5)
    play.classList.toggle('latched',!!lan?.seat&&lan.ready)
    play.disabled=!!(lan&&lan.peer&&!lan.ready&&!lan.seat)
    $('span',play).textContent=label
  }
  toggleLevel(close=false) {
    const menu=$('#levels')
    if(!menu) return
    const wasOpen=!menu.hidden
    menu.hidden=close||wasOpen
    const button=$('[data-command="difficulty"]')
    button.setAttribute('aria-expanded', String(!menu.hidden))
    if (wasOpen && !close) button.focus()
  }
}
