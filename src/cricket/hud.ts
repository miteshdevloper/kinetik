import type { Cameras, Sample } from '../camera'
import type { Pair, Profile } from '../contracts'
import { $, $$, attrs, heading, icon, storageGet, storageSet } from '../ui/shared'
import { MiniTracker, trackingHint } from '../ui/tracker'
import { asset } from '../asset'
import { BALLS, WINDOW, fielders, type Shot, type SuperOver } from './game'
import { drawMap } from './map'
import type { Cricket } from './session'

const text = (el: HTMLElement, v: string) => { if (el.textContent !== v) el.textContent = v }
const dots = () => Array.from({ length: BALLS }, () => '<i></i>').join('')
const title = (shot: Shot) => shot.field?.caught ? 'Caught!' : !shot.runs ? 'Bowled!' : shot.runs === 6 ? 'Six!' : shot.runs === 4 ? 'Four!' :
  `${shot.runs} run${shot.runs === 1 ? '' : 's'}`
const saveKey = 'cricket-best'

export class CricketHUD {
  private el = $('#cricket')
  private tracker: MiniTracker
  private runs: HTMLElement
  private count: HTMLElement
  private length: HTMLElement
  private banner: HTMLElement
  private balls: HTMLElement[]
  private meter: HTMLElement
  private cursor: HTMLElement
  private call: HTMLElement
  private caption: HTMLElement
  private tools: HTMLElement
  private view: HTMLElement
  private wait: HTMLElement
  private feedback: HTMLElement
  private map: HTMLCanvasElement
  private skip: HTMLElement
  private side: HTMLElement
  private last: Shot | null = null
  best = 0

  constructor() {
    const best = storageGet<number>(saveKey, 0)
    if (Number.isInteger(best) && best > 0 && best <= BALLS * 6) this.best = best
    this.el.innerHTML = `
      <div class="score-strip">
        <div class="run-total"><strong>0</strong><span>Runs</span></div>
        <div class="over"><span><em></em> <b></b></span><div class="balls">${dots()}</div></div>
      </div>
      <div class="pace"><span>Bounce</span><strong></strong><small>m away</small></div>
      <div class="innings" role="status"></div>
      <div class="cricket-tools">
        <button data-command="view" ${attrs('Change view (C)')}>${icon('Eye')}<span></span></button>
        <button data-command="camera0" ${attrs('Camera setup')}>${icon('Video')}</button>
        <button data-command="pause" ${attrs('Pause (Esc)')}>${icon('Pause')}</button>
      </div>
      <div class="bat-feed" hidden></div>
      <div class="field-map"><canvas width="360" height="360" aria-label="Blue fielders, lime batter, red ball and projected path"></canvas>
        <span>Field map</span></div>
      <button data-command="switch-side" hidden></button>
      <button data-command="skip-six" hidden>Replay · 0.55× &nbsp; | &nbsp; Skip ›</button>
      <div class="shot-call" role="status" aria-live="polite" hidden><strong></strong><span></span></div>
      <div class="swing-guide">
        <strong></strong>
        <div class="timing-meter"><span></span><i></i></div>
        <small></small>
      </div>
      <div class="bat-wait" hidden>
        <div><strong></strong><p>Tracking paused. The same delivery will restart.</p>
          <button class="flat" data-command="camera0">${icon('Video')}Camera setup</button>
          <button class="flat" data-command="manual">${icon('Keyboard')}Use Space / tap</button>
        </div>
      </div>`
    const get = (s: string) => $(s, this.el)
    this.tracker = new MiniTracker(get('.bat-feed'))
    this.runs = get('.run-total strong')
    this.count = get('.over b')
    this.length = get('.pace strong')
    this.banner = get('.innings')
    this.balls = $$('.balls i', this.el)
    this.meter = get('.swing-guide')
    this.cursor = get('.timing-meter i')
    this.call = get('.swing-guide strong')
    this.caption = get('.swing-guide small')
    this.tools = get('.cricket-tools')
    this.view = get('[data-command="view"] span')
    this.wait = get('.bat-wait')
    this.feedback = get('.shot-call')
    this.map = this.el.querySelector('.field-map canvas')!
    this.skip = get('[data-command=skip-six]')
    this.side = get('[data-command=switch-side]')
  }

  hide() {
    this.el.hidden = true
    this.tracker.clear()
    this.last = null
  }

  draw(state: Cricket, cams: Cameras, samples: Pair<Sample | null>, profiles: Pair<Profile>, pad: boolean) {
    const game = state.game!
    drawMap(this.map,game)
    const play=game.result?.field
    text($('.field-map span',this.el),play?fielders[play.index].name:'Field map')
    this.skip.hidden=!state.running&&(state.spectator||(!game.replay&&!game.walkIn))
    text(this.skip,state.running?'Skip run ›':game.walkIn?'Walk-in  ·  Skip ›':'Replay · 0.55×  |  Skip ›')
    this.side.hidden=state.spectator||!state.trackingEnabled || game.reviewing||game.walkIn
    text(this.side,`Bat: ${state.switched?'left':'right'} · H`)
    this.el.classList.toggle('broadcast',game.replay||game.cutaway||game.walkIn||state.running)
    this.el.classList.toggle('entrance',game.walkIn)
    const camera = cams.enabled(0)
    this.el.hidden = false
    text(this.view, state.view === 'first' ? 'First person' : 'Behind batter')
    this.tools.classList.toggle('motion-on', camera)
    const pending=play && game.after<play.at
    text(this.runs, String(game.runs-(pending?game.result!.runs:0)))
    text($('.over em',this.el),`Over ${game.over+1}/${game.overs}`)
    text(this.count, `Ball ${game.index%BALLS + 1}/${BALLS}`)
    text(this.length,Math.abs(game.bouncePoint.z).toFixed(1))
    $('.pace',this.el).hidden=game.walkIn||game.reviewing
    const left=game.balls.length-game.shots.length
    const turn=state.coop?(state.spectator?state.waiting?'Partner tracking paused':'Partner batting':'Your turn'):''
    const chase=game.target?`${Math.max(0,game.target-game.runs)} needed · ${left} balls`:''
    text(this.banner,game.walkIn?`${state.coop?'Team chase':'At the crease'} · ${game.target?`Target ${game.target}`:`${game.balls.length} balls`}`:[turn,chase].filter(Boolean).join('  /  '))
    this.banner.hidden=!this.banner.textContent
    for (const [i, el] of this.balls.entries()) {
      const shot = game.shots[i+game.over*BALLS]
      if (pending && i===game.index%BALLS) {
        text(el,'')
        el.className='current'
        continue
      }
      text(el, shot?.field?.caught?'W':shot ? String(shot.runs) : '')
      el.className = !shot ? i === game.index%BALLS ? 'current' : '' :
        !shot.runs ? 'miss' : shot.runs >= 4 ? 'boundary' : 'hit'
    }
    this.tracker.draw(cams, samples, profiles, state.grip)
    this.wait.hidden = !state.waiting||state.spectator
    if (state.waiting) {
      text($('strong', this.wait), !state.holding ? 'Pick up the bat · G' :
        trackingHint(samples[0])??(state.bat.ready?'Ready':state.bat.missingWrist?'Show your right wrist':'Step into view'))
    }
    const shot = game.result
    this.feedback.hidden = !shot || !!pending
    if (shot && shot !== this.last) {
      this.feedback.classList.toggle('big', shot.runs >= 4)
      this.feedback.classList.toggle('miss', !shot.runs)
      text($('strong', this.feedback), title(shot))
      text($('span', this.feedback), play ? `${fielders[play.index].name} · ${play.caught?'Catch':'Stop'} · +${shot.runs}` :
        shot.runs ? `${shot.timing} · ${Math.round(shot.distance)} m · +${shot.runs}` :
        `${shot.timing} · 0 runs`)
    }
    this.last = shot
    this.meter.hidden = !!shot || state.waiting||game.walkIn||state.spectator
    if (this.meter.hidden) return
    const now = Math.abs(game.error) <= WINDOW && !game.swung
    this.cursor.style.left = `${game.marker * 100}%`
    this.meter.classList.toggle('now', now)
    text(this.call, game.time < 0 ? 'Get ready' : game.swung ? 'Swing' : now ? 'Swing now!' :
      game.error > WINDOW ? ' ' : 'Watch the ball')
    text(this.caption, camera ? (state.grip === 'right' ? 'Swing your right hand' : 'Swing with both hands') :
      pad ? 'A to swing' : 'Space or tap to swing')
  }

  result(game: SuperOver,coop=false) {
    const record = game.runs > this.best && game.overs===1&&!coop
    if (record) {
      this.best = game.runs
      storageSet(saveKey, this.best)
    }
    return `<div class="victory cricket-result">${icon('Trophy')}
      <p class="eyebrow">${game.target?`${game.won?'Target reached':'Target missed'} · ${game.target}`:record ? 'New personal best' : 'Innings complete'}</p>
      <h2>${game.runs} run${game.runs === 1 ? '' : 's'}</h2>
      <div class="balls">${game.shots.map(s => `<i class="${!s.runs ? 'miss' : s.runs >= 4 ? 'boundary' : 'hit'}">${s.field?.caught?'W':s.runs}</i>`).join('')}</div>
      <p class="hint">${game.shots.filter(s => s.runs === 4).length} fours · ${game.shots.filter(s => s.runs === 6).length} sixes · ${game.shots.length} balls</p>
      ${coop?`<p class="hint">${[0,1].map(seat=>`P${seat+1}: ${game.shots.reduce((sum,s,i)=>sum+(i%2===seat?s.runs:0),0)}`).join(' · ')}</p>`:''}
      <p class="hint">Fan challenges · Game targets<br>${[['Virat Kohli',12],['Rohit Sharma',18],['Chris Gayle',24]].map(([name,n])=>`${game.runs>=Number(n)?'✓':'○'} ${name} ${n}`).join(' · ')}</p>
    </div>
    <div class="stack">
      ${coop?'':`<button class="primary" data-command="restart" autofocus>${icon('RefreshCw')}Play again</button>`}
      <button class="sub" data-command="exit">${icon('ArrowLeft')}Back to lobby</button>
    </div>`
  }
}

export function cricketControls() {
  return `${heading('Cricket · Super over', 'How to bat')}
    <div class="bat-instructions">
      <p class="hint"><b>Six balls per over.</b> Choose a target in the lobby. In LAN co-op you alternate balls. The lime ring marks the bounce. Swing as the white marker enters the green zone.</p>
      <p class="hint"><b>Right hand:</b> Face the camera with your right wrist and feet visible. The bat is mapped to your right wrist and hand direction, your stance follows your feet, and you can move around the crease. Press <b>G</b> (or tap the bat button in camera setup) to drop or pick up the bat. Turn and swing in any direction for a 360° shot.</p>
      <p class="hint"><b>Two hands:</b> Keep your right wrist in view and bring your left wrist to the handle. The left hand joins the bat automatically whenever both wrists are close, and lets go when you separate them.</p>
      <p class="hint"><b>Field map:</b> Blue dots are fielders, red is the ball. Aim for gaps. Catches score zero, stops limit runs. Press <b>H</b> to switch camera sides. Space or tap skips a six replay.</p>
      <p class="hint"><b>Camera off:</b> Press Space, tap the pitch or use A on a controller. <b>C</b> changes view, <b>T</b> recenters, <b>G</b> drops or picks up the bat and <b>Esc</b> pauses.</p>
      <p class="hint fine">Sound effects: SocializedArtist45, Gregor Quendel, Breviceps and pauliuw. <a href="${asset('cricket/credits.txt')}" target="_blank" rel="noopener">Credits and licenses</a></p>
    </div>
    <div class="panel-actions"><button class="primary" data-command="close">Got it ${icon('Check')}</button></div>`
}
