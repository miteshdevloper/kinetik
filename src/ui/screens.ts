import { stages } from '../art/palette'
import { actions, glyph, labels, padNames, type Controls } from '../input'
import type { Network } from '../network'
import type { Mode, Seat } from '../contracts'
import { $, attrs, heading, icon, panel, storageGet } from './shared'
import { asset } from '../asset'

export interface Options {
  music:number
  effects:number
  muted:boolean
  commentary:boolean
  runScenes:boolean
  runPrompts:boolean
  laneLabel:boolean
  calm:boolean
  low:boolean
  approach:boolean
  firstPerson:boolean
  sensitivity:number
  touch:'auto'|'on'|'off'
}
export function loadOptions(saved:Partial<Options>=storageGet<Partial<Options>>('options',{})??{}): Options {
  const volume=(n:number|undefined,initial:number)=>typeof n==='number'&&n<=1&&n>=0?n:initial
  return {
    music:volume(saved.music,.38),
    effects:volume(saved.effects,.78),
    muted:saved.muted===true,
    commentary:saved.commentary!==false,
    runScenes:saved.runScenes!==false,
    runPrompts:saved.runPrompts!==false,
    laneLabel:saved.laneLabel!==false,
    calm:saved.calm??matchMedia('(prefers-reduced-motion: reduce)').matches,
    low:saved.low===true,
    approach:saved.approach===true,
    firstPerson:saved.firstPerson===true,
    sensitivity:typeof saved.sensitivity==='number'&&saved.sensitivity>=.5&&saved.sensitivity<=2?saved.sensitivity:1,
    touch:saved.touch==='on'||saved.touch==='off'?saved.touch:'auto',
  }
}

function option(label:string,desc:string,key:string,value:boolean) {
  return `<label class="option"><span>${label}${desc?`<small>${desc}</small>`:''}</span>
    <input type="checkbox" class="switch" role="switch" id="${key}" ${value?'checked':''} /></label>`
}
function slider(label:string,key:string,value:number,muted:boolean) {
  return `<label class="option slider"><span>${label}</span><input type="range" id="${key}" aria-label="${label}" value="${Math.round(value*100)}" min="0" max="100" ${muted?'disabled':''}/><output for="${key}">${Math.round(value*100)}%</output></label>`
}

export function settings(o:Options,mode:Mode|null){
  const sport=mode==='cricket'?'Cricket':mode==='running'?'Running':'Boxing'
  const game=mode==='cricket'
    ? option('Hinglish commentary','Spoken calls and captions.','commentary',o.commentary)+
      option('Runs between wickets','Show the cutscene after a scoring shot.','runScenes',o.runScenes)
    :mode==='running'
    ? option('Obstacle prompts','Show when to jump, duck or change lanes.','runPrompts',o.runPrompts)+
      option('Lane indicator','Show your lane and current move.','laneLabel',o.laneLabel)
    :`${mode==='local'?'':option('First-person view',mode==='roam'?'Drag or use Q / E to turn. C returns to third person.':'Look through your fighter’s eyes. Press V to switch during a fight.','firstPerson',o.firstPerson)}
      <label class="option slider footwork"><span>Step sensitivity</span>
        <input type="range" id="sensitivity" aria-label="Step sensitivity" min="50" max="200" step="5" value="${Math.round(o.sensitivity*100)}">
        <output for="sensitivity">${Math.round(o.sensitivity*100)}%</output>
        <small>Raise for smaller steps. Lower if your fighter drifts.</small></label>
      ${option('Auto-approach','Move into striking range when you stand still on camera.','approach',o.approach)}
      <label class="option">Touch buttons<span class="pick"><select id="touch" aria-label="Boxing touch buttons">
        ${['auto','on','off'].map(x=>`<option ${o.touch===x?'selected':''} value="${x}">${x==='auto'?'Automatic':x==='on'?'Always':'Never'}</option>`).join('')}
      </select>${icon('ChevronDown','tiny')}</span></label>`
  return `${heading(mode?sport:'All games','Settings')}
    <div class="preferences">
      ${mode?`<section><h3>${icon('Gamepad2')}${sport}</h3>${game}</section>`:''}
      <section><h3>${icon('Volume2')}Sound</h3>
        ${option('Mute all sound','','muted',o.muted)}
        ${slider('Music','music',o.music,o.muted)}
        ${slider('Effects','effects',o.effects,o.muted)}
      </section>
      <section><h3>${icon('Monitor')}Display</h3>
        ${option('Performance mode','Lower resolution and fewer reflections for smoother play.','low',o.low)}
        ${option('Reduce motion','Less camera shake and no impact flashes.','calm',o.calm)}
      </section>
    </div>
    <footer class="preferences-foot">
      <button class="sub" data-command="defaults">${icon('RotateCcw')}Restore defaults</button>
      <span role="status"></span>
    </footer>`
}
export function guide(){
  return `${heading('Quick start','How to play')}
    <p class="hint">Choose a game, then pick your character. For motion controls, open Camera setup and stand where you can see your head and feet.</p>
    <div class="guide-games">
    ${[
      ['Boxing','Punch and kick toward the camera. Open Controls in Boxing for key bindings or use the on-screen buttons.'],
      ['Cricket','Swing your right wrist when the ball reaches the green zone. You can also tap or press Space.'],
      ['Running','Step sideways to dodge, jump over yellow hurdles and duck under blue gates. Swipes and arrow keys work too.'],
    ].map(([game,tip])=>`<section><img src="${asset(`covers/${game.toLowerCase()}.webp`)}" alt=""><div><h3>${game}</h3><p class="hint">${tip}</p></div></section>`).join('')}
    </div><p class="hint">Press Esc or use the pause button to take a break.</p>`
}
const gestures: Record<string,string> = {
  left:'Shift left', right:'Shift right', forward:'Step toward camera', back:'Step away from camera',
  jump:'Small hop',guard:'Raise fists or cross forearms',
  punch:'Extend one hand quickly',kick:'Lift a knee or kick',backKick:'Turn away, then lift a knee or push a heel back',fly:'Leap with a knee lift, or jump then kick',roll:'Duck or lean sharply',burst:'Both hands overhead',
}
export function instructions(c:Controls) {
  const bind=(i:Seat,k:typeof actions[number])=>
    `<button class="keycap" data-command="bind" data-seat="${i}" data-action="${k}" ${attrs(`Change ${labels[k].toLowerCase()} for player ${i+1}`)}></button>`
  const html=`${heading('How to play','Controls')}
    <p class="hint">Win two rounds by KO or by having more health at the bell. Hits charge <b>Burst</b>. Use it when the meter fills.</p>
    <p class="hint"><b>Perfect guard:</b> raise your guard just before a punch, kick or back kick lands. You take no damage and gain 20 energy. Punch within half a second for extra reach and 6 bonus damage. Flying kicks and Burst can only be blocked normally.</p>
    <div class="bindings">
      <div class="bind-row bind-head"><b>Move</b><b>P1</b><b>P2</b><b>Pad</b><b>Motion</b></div>
      ${actions.map(k=>`<div class="bind-row"><span>${labels[k]}</span>${bind(0,k)}${bind(1,k)}
        <span>${padNames[k]}</span><span>${gestures[k]}</span></div>`).join('')}
    </div>
    <p class="hint">Move with the left stick or keys. <b>Jump</b>, then <b>Kick</b> in the air (or press <b>Flying kick</b>) to dive into a launch kick. <b>Back kick</b> turns your back and drives a heavier heel into a guarding rival. <b>Drag, Q / E or the right stick</b> to orbit. Scroll or pinch to zoom. <b>C</b> resets the view. Shared-screen and free camera controls follow the screen.</p>
    <p class="hint fine"><b>T</b> recenters tracking. In Free Roam, press <b>V</b> or tap <b>Mirror</b> to leave combat behind and dance with the avatar: every joint follows you live, plus jumps, mid-air kicks, backflips and frontflips. Leave room to move. A small lean or duck triggers a roll.</p>
    <p class="hint fine" id="key-help">Select a key to rebind it. <b>Esc</b> pauses. Both LAN players use P1 keys.</p>
    <div class="panel-actions"><button class="sub" data-command="reset-keys">${icon('RotateCcw')}Reset keys</button>
      <button class="primary" data-command="close">Got it ${icon('Check')}</button></div>`
  panel.innerHTML=html
  for(const i of [0,1] as const) for (const k of actions) {
    $(`[data-seat="${i}"][data-action="${k}"]`,panel).textContent=glyph(c.keys[i][k])
  }
}

export function arenas(selected:number) {
  return `${heading('Match setup','Choose arena')}
    <div class="stage-list">
    ${stages.map((s,i)=>`
      <button class="stage-card" aria-pressed="${i===selected}" data-command="arena" data-id="${i}">
        <img src="${asset(`scenes/${['district','shrine','foundry'][i]}.webp`)}" alt=""/><span>${s}${i===selected?icon('Check'):''}</span>
      </button>`).join('')}
    </div>`
}
export function pauseContent(mode:Mode,cam:boolean,remote:boolean,seat:Seat,lan=mode==='lan'){
  return `${heading('Time out','Paused')}
    ${remote?'<p class="hint">Your friend paused the match.</p>':''}
    <p class="hint warn" id="pause-error" hidden></p>
    <div class="stack">
      <button class="primary" data-command="resume" autofocus>${icon('Play')}Resume</button>
      <button class="secondary" data-command="controls">${icon('Gamepad2')}Controls</button>
      ${mode==='local'?`<div class="setup-pair">${[0,1].map(i=>`<button class="secondary" data-command="camera${i}">${icon('Video')}P${i+1} camera</button>`).join('')}</div>`:
        `<button class="secondary" data-command="camera${seat}">${icon('Video')}Camera setup</button>`}
      ${cam?`<button class="secondary" data-command="recenter">${icon('LocateFixed')}Recenter tracking</button>`:''}
      <button class="secondary" data-command="settings">${icon('Settings')}Settings</button>
      ${!lan?`<button class="secondary" data-command="restart">${icon('RefreshCw')}${mode==='cricket'?'Restart over':mode==='roam'?'Return to ring':'Restart match'}</button>`:''}
      <button class="sub" data-command="exit">${icon('ArrowLeft')}Back to lobby</button>
    </div>`
}
export function resultContent(winner:string,score:string,lan:boolean,stats:string) {
  return `<div class="victory">${icon('Trophy')}
    <p class="eyebrow">Match result &nbsp; / &nbsp; ${score}</p>
    <h2>${winner==='You'?'You win':`${winner} wins`}</h2></div>${stats}
    <div class="stack">
      <button class="primary" data-command="${lan?'exit':'restart'}" autofocus>${icon(lan?'ArrowLeft':'RefreshCw')}${lan?'Return to room':'Rematch'}</button>
      ${lan?'':`<button class="sub" data-command="exit">${icon('ArrowLeft')}Back to lobby</button>`}
    </div>`
}

export function connectionUI(net:Network,face:boolean,suggested='',cricket=false) {
  const invite=net.links.length>0
  if(!net.active) {
    const local=location.hostname==='127.0.0.1'||location.hostname==='localhost'
    panel.innerHTML=`${heading('Multiplayer','LAN play')}
      <p class="hint">Play on two devices on the same network. Each player uses their own camera or keyboard.</p>
      ${local?`<button class="host-card" data-command="host">${icon('Router')}<span>Host a match<small>Get a private invite link and room code</small></span>${icon('ChevronRight')}</button>
      <div class="or">or</div>`:''}
      <form id="join-form">
        <label for="join-code">Join a room</label>
        <div class="join-row"><input type="text" name="room" id="join-code" inputmode="text" placeholder="Room code" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false"/>
          <button type="submit" class="primary">Join ${icon('ArrowRight')}</button></div>
      </form>
      <div id="room-error" role="alert" hidden></div>
      <p class="hint footnote">${local?'On another device, open the host’s LAN link first. Codes only work on the same game server.':'Enter the six-character code from your host.'}</p>`
    const code=$<HTMLInputElement>('#join-code')
    code.value=suggested
    if(suggested||!local)code.focus()
    return
  }
  const share=face&&net.peer?option('Share my fitted face','Send one cropped still to this opponent. No live video.','share-face',net.publicFace):''
  panel.innerHTML=`${heading('LAN play',net.peer?'Connected':'Invite a friend')}
    <div class="connection">
      <div class="room-pass">
        <div class="caption">Room code</div>
        <button data-command="copy-code" id="room-code" ${attrs('Copy room code')}>${net.code}${icon('Copy')}</button>
        <p class="hint">${net.peer?`You are <b>Player ${net.seat+1}.</b> ${cricket?(net.seat?'Press Ready up. You bat on even balls.':'Choose overs and a target. You bat first.'):(net.seat?'Choose your fighter, then press Ready up.':'Start the fight when your friend is ready.')}`:
          'Share this invite with one friend on the same Wi-Fi. They can scan the code or open the link and press Join.'}</p>
      </div>
      ${!net.peer&&invite?'<canvas id="qr" width="130" height="130" aria-label="QR code for LAN invitation"></canvas>':''}
    </div>
    ${!net.peer&&invite?`<div class="link-row">
      <label class="pick"><select id="invite-link" aria-label="LAN invite link"></select>${icon('ChevronDown','tiny')}</label>
      <button data-command="copy-link" class="flat">${icon('Copy')}Copy link</button>
    </div>`:''}
    ${!net.peer&&!invite?'<p class="hint warn">No private network adapter found. Open another window on this computer and enter the room code.</p>':''}
    ${net.selfSigned&&!net.peer?'<p class="hint footnote">The host uses a temporary local HTTPS certificate. Verify the address with your friend. Some browsers require a trusted certificate for camera access.</p>':''}
    ${share}
    <p class="hint fine">${cricket?'Only batting inputs and match timing are shared during play.':'Your controls and tracked joints are shared during play.'} Camera video stays on this device.</p>
    <div id="room-error" role="status" hidden></div>
    <div class="panel-actions">
      <button class="sub" data-command="leave">${icon('Unplug')}Leave room</button>
      <button class="primary" data-command="close">Lobby ${icon('ArrowRight')}</button>
    </div>`
  const list=$<HTMLSelectElement>('#invite-link')
  if(!list)return
  for(const link of net.links) list.add(new Option(link,link))
  const canvas=$<HTMLCanvasElement>('#qr')
  const qr=async()=>{
    const {toCanvas}=await import('qrcode')
    await toCanvas(canvas,list.value,{width:240,margin:2,color:{dark:'#090c12',light:'#ffffff'}})
  }
  list.onchange=qr
  void qr().catch(()=>canvas.hidden=true)
}
