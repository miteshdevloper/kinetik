import type { FightEvent } from './contracts'
import type { CricketCue } from './cricket/game'
import { asset } from './asset'

type Scene = 'menu' | 'match' | 'pause' | 'result' | 'cricket'
const recordings = ['ball.mp3', 'bat.mp3', 'wood.wav', 'stand.mp3'] as const
type Recording = typeof recordings[number]
const boxingFiles = import.meta.glob<string>('./boxing-audio/*.wav', {eager:true,query:'?url',import:'default'})
type Cue = 'select' | 'back' | 'start' | 'move' | 'capture' | 'ready'
const tick = 60 / 132 / 4
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12)
const level = (x: number) => Math.min(1, Math.max(0, x || 0)) ** 2

// D minor. Bass, then four upper voices ordered for the answering arpeggio.
const chords = [
  [38, 57, 64, 65, 72], [34, 57, 62, 65, 72], [41, 57, 60, 67, 72],
  [36, 55, 62, 64, 70], [31, 58, 62, 65, 69], [33, 55, 61, 64, 70],
]
const form = [
  0, 1, 2, 3, 0, 1, 4, 5, 0, 0, 1, 3, 4, 1, 0, 5,
  1, 3, 0, 2, 1, 4, 3, 5, 0, 1, 2, 3, 4, 1, 5, 5,
]
// Sixteenth offset, MIDI pitch, length. Leave room for the delayed replies.
const lines = [
  [[0, 69, 4], [6, 72, 2], [9, 76, 3], [14, 74, 2]],
  [[2, 69, 5], [10, 65, 2], [13, 62, 3]],
  [[0, 67, 3], [4, 69, 2], [7, 72, 6]],
  [[3, 67, 2], [6, 64, 4], [12, 62, 3]],
  [[0, 65, 4], [6, 69, 2], [9, 70, 3], [13, 74, 2]],
  [[2, 76, 3], [7, 73, 5], [14, 69, 2]],
]

function mix(ctx: AudioContext) {
  const bus = (to: AudioNode, value = 1) => {
    const g = ctx.createGain()
    g.gain.value = value
    g.connect(to)
    return g
  }
  const pan = (to: AudioNode, position: number) => {
    const p = ctx.createStereoPanner()
    p.pan.value = position
    p.connect(to)
    return p
  }
  // Mostly linear, bending over on simultaneous blows; bounded even on double KOs.
  const ceiling = ctx.createWaveShaper()
  ceiling.curve = Float32Array.from({ length: 2049 }, (_, i) => .83 * Math.tanh((i - 1024) / 800))
  ceiling.connect(ctx.destination)
  const master = bus(ceiling, 0)
  const effects = bus(master, 0)
  const combat = bus(effects)
  const sides = [pan(combat, -.26), pan(combat, .26)]
  const music = bus(master, 0)
  const duck = bus(music)
  const score = bus(duck, 0)
  const wide = [pan(score, -.5), pan(score, .5)]
  const lead = bus(score)
  const echo = ctx.createDelay()
  echo.delayTime.value = tick * 3
  lead.connect(echo)
  echo.connect(bus(wide[1], .24))
  const repeat = ctx.createDelay()
  repeat.delayTime.value = tick * 3
  echo.connect(repeat)
  repeat.connect(bus(wide[0], .1))

  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const wave = (...partials: number[]) =>
    ctx.createPeriodicWave(new Float32Array(partials.length + 1), new Float32Array([0, ...partials]))
  const glass = wave(1, .29, .06, .13, 0, .04)
  const drive = wave(1, .47, .28, .16, .11, .06, .08, .04, .03)
  return { ctx, master, music, effects, combat, sides, duck, score, wide, lead, noise, glass, drive }
}

function fade(node: GainNode, value: number, seconds = .018) {
  const t = node.context.currentTime
  node.gain.cancelScheduledValues(t)
  node.gain.setTargetAtTime(value, t, seconds)
}

export class Sound {
  private graph?: ReturnType<typeof mix>
  private timer?: number
  private mode: Scene = 'menu'
  private music = .49
  private effects = .81
  private muted = false
  private tense = false
  private disposed = false
  private next = 0
  private step = 0
  private lastMove = -1
  private clips = new Map<Recording, AudioBuffer>()
  private loading = new Set<Recording>()
  private voices = new Set<AudioBufferSourceNode>()
  private boxing = new Map<string, AudioBuffer>()
  private boxingLoading = new Set<string>()
  private activeBoxing = new Set<AudioBufferSourceNode>()
  private referee?: AudioBufferSourceNode

  prepareBoxing(){
    const ctx=this.graph?.ctx
    if(!ctx)return
    for(const [path,url] of Object.entries(boxingFiles)){
      const name=path.split('/').pop()!.slice(0,-4)
      if(this.boxing.has(name)||this.boxingLoading.has(name))continue
      this.boxingLoading.add(name)
      void fetch(url).then(async res=>{
        if(!res.ok)throw Error(res.statusText)
        const buffer=await ctx.decodeAudioData(await res.arrayBuffer())
        if(!this.disposed)this.boxing.set(name,buffer)
      }).catch(()=>console.warn(`Unavailable Boxing sound: ${name}`))
        .finally(()=>this.boxingLoading.delete(name))
    }
  }

  private stopBoxing(){
    for(const source of this.activeBoxing)source.stop()
    this.activeBoxing.clear()
    this.referee=undefined
    if(this.graph)fade(this.graph.duck,1)
  }

  private sample(name:string,to:AudioNode,gain:number,rate=1,voice=false){
    const buffer=this.boxing.get(name)
    if(!buffer)return false
    const g=this.graph!
    const src=g.ctx.createBufferSource(),volume=g.ctx.createGain()
    if(voice){
      this.referee?.stop()
      this.referee=src
      fade(g.duck,.25,.012)
    }
    src.buffer=buffer
    src.playbackRate.value=rate
    volume.gain.value=gain
    src.connect(volume).connect(to)
    this.activeBoxing.add(src)
    src.onended=()=>{
      this.activeBoxing.delete(src)
      src.disconnect()
      volume.disconnect()
      if(this.referee===src){
        this.referee=undefined
        fade(g.duck,1,.16)
      }
    }
    src.start()
    return true
  }

  unlock(): void {
    if (this.disposed || typeof AudioContext === 'undefined' || document.hidden) return
    if (!this.graph) {
      this.graph = mix(new AudioContext({ latencyHint: 'interactive' }))
      document.addEventListener('visibilitychange', this.sync)
      this.sync()
    }
    const ctx = this.graph.ctx
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  }

  set(music: number, effects: number, muted: boolean): void {
    this.music = level(music)
    this.effects = level(effects)
    this.muted = muted
    this.sync()
  }

  scene(mode: Scene): void {
    if (this.mode === mode) return
    if(mode!=='result')this.stopBoxing()
    if(mode!=='match')this.tense=false
    if (this.mode === 'cricket') {
      for (const source of this.voices) source.stop()
      this.voices.clear()
    }
    this.mode = mode
    if (mode === 'cricket') this.prepareCricket()
    this.sync()
  }

  /** Locally bundled field recordings; see /cricket/credits.txt. */
  prepareCricket() {
    const ctx = this.graph?.ctx
    if (!ctx) return
    for (const name of recordings) {
      if (this.clips.has(name) || this.loading.has(name)) continue
      this.loading.add(name)
      void fetch(asset(`cricket/${name}`)).then(async response => {
        if (!response.ok) throw Error(response.statusText)
        const clip = await ctx.decodeAudioData(await response.arrayBuffer())
        if (!this.disposed) this.clips.set(name, clip)
      }).catch(() => console.warn(`Unavailable cricket effect: ${name}`))
        .finally(() => this.loading.delete(name))
    }
  }

  /** Gemini speech is signed 16-bit little-endian mono PCM at 24 kHz. */
  speak(pcm:ArrayBuffer){
    const g=this.graph
    if(!g||this.muted||document.hidden||!pcm.byteLength||pcm.byteLength%2)return
    const data=new DataView(pcm)
    const buffer=g.ctx.createBuffer(1,pcm.byteLength/2,24000)
    const samples=buffer.getChannelData(0)
    for(let i=0;i<samples.length;i++)samples[i]=data.getInt16(i*2,true)/32768
    const src=g.ctx.createBufferSource()
    src.buffer=buffer
    src.connect(g.effects)
    src.onended=()=>src.disconnect()
    src.start()
    return src
  }

  cricket(cue: CricketCue) {
    const g = this.graph
    if (!g || this.mode !== 'cricket' || this.muted || !this.effects || document.hidden) return
    const play = (name: Recording, gain: number, offset = 0, delay = 0, duration?: number) => {
      const clip = this.clips.get(name)
      if (!clip) return
      const start = g.ctx.currentTime + delay
      const src = g.ctx.createBufferSource(), volume = g.ctx.createGain()
      src.buffer = clip
      volume.gain.value = gain
      if (duration) {
        volume.gain.setValueAtTime(0, start)
        volume.gain.linearRampToValueAtTime(gain, start + .08)
        volume.gain.setValueAtTime(gain, start + duration * .48)
        volume.gain.linearRampToValueAtTime(0, start + duration)
      }
      src.connect(volume).connect(g.combat)
      this.voices.add(src)
      src.onended = () => { this.voices.delete(src); src.disconnect(); volume.disconnect() }
      src.start(start, offset, duration)
    }
    const now=g.ctx.currentTime
    if(cue==='stride'){
      this.tone(g.combat,now,116,.12,.13,'sine',46)
      this.air(g.combat,now,1350,240,.115,.12)
      return
    }
    if(cue==='entrance'||cue==='won'||cue==='replay'){
      const win=cue==='won'
      play('stand.mp3',win?.77:.46,win?.9:2.2,0,win?3.8:3.1)
      this.air(g.combat,now,240,4200,.56,.29,.26)
      this.tone(g.combat,now+.23,152,.62,.31,'sine',39)
      this.air(g.combat,now+.28,3800,160,.61,.34)
      return
    }
    if (cue === 'bounce') return play('ball.mp3', .56)
    if (cue === 'wicket') return play('wood.wav', .32, .01, .087)
    play('bat.mp3', cue === 'hit' ? 1.22 : 1.62, .092)
    if(cue==='six'){
      this.tone(g.combat,now,182,.41,.31,'sine',45)
      this.air(g.combat,now+.07,400,4500,.72,.24,.09)
    }
    if (cue === 'hit') play('stand.mp3', .31, 4.62, .06, 1.18)
    else play('stand.mp3', cue === 'six' ? .65 : .47, .38, .05, cue === 'six' ? 2.32 : 1.85)
  }

  danger(value: boolean): void { this.tense = value }

  private sync = () => {
    const g = this.graph
    if (!g) return
    const audible = !document.hidden && !this.muted
    if(!audible||!this.effects)this.stopBoxing()
    const playing = audible && this.mode !== 'pause' && this.mode !== 'cricket' && this.music > 0
    fade(g.master, audible ? 1 : 0, .005)
    fade(g.effects, this.effects)
    fade(g.combat, this.mode === 'pause' ? 0 : 1, .006)
    fade(g.music, this.music)
    fade(g.score, !playing ? 0 : this.mode === 'match' ? 1.55 : .85, playing ? .09 : .006)
    if (!playing) {
      window.clearInterval(this.timer)
      this.timer = undefined
    } else if (this.timer === undefined) {
      this.next = g.ctx.currentTime + .025
      this.schedule()
      this.timer = window.setInterval(this.schedule, 50)
    }
  }

  dispose(): void {
    this.disposed = true
    this.stopBoxing()
    if (!this.graph) return
    document.removeEventListener('visibilitychange', this.sync)
    window.clearInterval(this.timer)
    const { ctx, master } = this.graph
    this.graph = undefined
    fade(master, 0, .003)
    window.setTimeout(() => void ctx.close().catch(() => {}), 30)
  }

  private envelope(to: AudioNode, t: number, length: number, peak: number, attack: number) {
    const env = this.graph!.ctx.createGain()
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(peak, t + attack)
    env.gain.exponentialRampToValueAtTime(peak * .002, t + length - .004)
    env.gain.linearRampToValueAtTime(0, t + length)
    env.connect(to)
    return env
  }

  private tone(to: AudioNode, t: number, f: number, length: number, peak: number,
    wave: OscillatorType | PeriodicWave = 'sine', end = f, attack = .003) {
    const osc = this.graph!.ctx.createOscillator()
    if (wave instanceof PeriodicWave) osc.setPeriodicWave(wave)
    else osc.type = wave
    osc.frequency.setValueAtTime(f, t)
    if (end !== f) osc.frequency.exponentialRampToValueAtTime(end, t + length * .56)
    osc.connect(this.envelope(to, t, length, peak, attack))
    osc.start(t)
    osc.stop(t + length)
  }

  private air(to: AudioNode, t: number, f: number, end: number, length: number, peak: number, attack = .002) {
    const { ctx, noise } = this.graph!
    const source = ctx.createBufferSource()
    source.buffer = noise
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = .85
    filter.frequency.setValueAtTime(f, t)
    filter.frequency.exponentialRampToValueAtTime(end, t + length * .84)
    source.connect(filter).connect(this.envelope(to, t, length, peak, attack))
    source.start(t, Math.random() * (1 - length))
    source.stop(t + length)
  }

  // Audio-clock lookahead: skip missed steps after a long render instead of stacking notes.
  private schedule = () => {
    if (!this.graph) return
    const now = this.graph.ctx.currentTime
    if (this.next < now) {
      const missed = Math.ceil((now - this.next) / tick)
      this.step = (this.step + missed) % (16 * form.length)
      this.next += missed * tick
    }
    while (this.next < now + .17) {
      this.playStep(this.next, this.step >> 4, this.step % 16)
      this.step = (this.step + 1) % (16 * form.length)
      this.next += tick
    }
  }

  private playStep(t: number, bar: number, s: number) {
    const { score, wide, lead, glass, drive } = this.graph!
    const match = this.mode === 'match'
    const urgent = match && this.tense
    const id = form[bar]
    const chord = chords[id]
    const bass = hz(chord[0])
    const fill = bar % 4 === 3
    if (!s) {
      for (let i = 1; i <= 4; i++) {
        this.tone(wide[i % 2], t, hz(chord[i]) * (i % 2 ? .998 : 1.002),
          tick * 23, match ? .041 : .064, 'triangle', hz(chord[i]), tick * 2)
      }
      if (!match) this.tone(score, t, bass, 2.3, .115, 'triangle', bass, .12)
    }
    const reply = bar % 16 >= 8
    if (match || this.mode === 'result' || bar % 2 === 0) {
      for (const [at, note, duration] of lines[id]) {
        if (s !== at || (!match && at === 14)) continue
        const pitch = hz(note + (reply && at >= 7 ? 12 : 0))
        this.tone(lead, t, pitch * 1.008, duration * tick + .24, .068, glass, pitch, .012)
      }
    }
    if (!match) return
    if (s === 0 || s === 10 || s === (bar % 2 ? 7 : 6) || (urgent && s === 12)) {
      this.tone(score, t, 140, .095, .16, 'sine', 48)
      this.tone(score, t + .024, 56, .31, .155, 'sine', 43)
      this.air(score, t, 3100, 700, .04, .08)
    }
    if (s === 4 || s === 12 || (fill && s >= 14)) {
      const v = s >= 14 ? .48 : 1
      this.tone(score, t, 213, .155, .096 * v, 'triangle', 141)
      this.air(score, t, 4300, 1500, .22, .18 * v)
    }
    if (s % 2 === 0 || (urgent && s % 4 === 3)) {
      this.air(wide[(s >> 1) % 2], t, 8800, 5400, s === 10 ? .19 : .062, s % 4 === 2 ? .067 : .036)
    }
    if (s === 0 || s === 3 || s === 6 || s === 8 || s === 11 || s === 14) {
      const f = bass * (s === 11 || (fill && s === 14) ? 2 : 1)
      this.tone(score, t + (s ? 0 : .05), f, s % 4 ? .26 : .42, .145, drive)
    }
    if ((urgent && s % 2 === 1) || (reply && s % 4 === 2)) {
      const i = 1 + ((s >> 1) + bar) % 4
      this.tone(wide[i % 2], t, hz(chord[i]), .2, .042, drive)
    }
  }

  private gong(to: AudioNode, t: number, root: number) {
    this.air(to, t, 2800, 520, .36, .23)
    for (const ratio of [1, 1.49, 2.04, 2.76, 4.13, 6.23]) {
      this.tone(to, t, root * ratio * .97, 2.6 / Math.sqrt(ratio), .19 / ratio,
        'sine', root * ratio, .007)
    }
  }

  ui(cue: Cue): void {
    const g = this.graph
    if (!g || this.muted || !this.effects || document.hidden) return
    const { effects, glass } = g
    const t = g.ctx.currentTime + .004
    if (cue === 'start') return this.gong(effects, t, hz(50))
    if (cue === 'move') {
      if (t - this.lastMove < .045) return
      this.lastMove = t
      this.tone(effects, t, 910, .057, .06, 'sine', 650)
      return
    }
    if (cue === 'capture') {
      this.air(effects, t, 5600, 900, .084, .18)
      this.air(effects, t + .072, 2100, 4100, .06, .105)
    }
    const back = cue === 'back'
    this.tone(effects, t, hz(back ? 69 : 74), .16, .085, glass)
    this.tone(effects, t + .053, hz(back ? 62 : cue === 'ready' ? 86 : 81), .26, .066, glass)
  }

  event(e: FightEvent): void {
    const g = this.graph
    if (!g || this.muted || !this.effects || this.mode !== 'match' || document.hidden) return
    const t = g.ctx.currentTime + .004
    const out = g.sides[e.seat]
    const r = (e.seat ? 1.055 : .945) * (.96 + Math.random() * .08)
    const burst = e.attack === 'burst'
    const back = e.attack === 'back'
    const kick = e.attack === 'kick'
    const fly = e.attack === 'fly'
    const weight = burst ? 1.6 : back ? 1.5 : fly ? 1.42 : kick ? 1.23 : 1
    if (['ready','fight','ko','timeout','end'].includes(e.type))this.sample(e.type,g.combat,.87,1,true)
    if (!this.referee && (e.type === 'hit' || e.type === 'ko' || e.type === 'fight')) {
      const big = e.type !== 'hit' || burst || back
      fade(g.duck, big ? .24 : .6, .007)
      g.duck.gain.setTargetAtTime(1, t + (big ? .19 : .065), big ? .21 : .093)
    }
    switch (e.type) {
      case 'swing':
        if(this.sample('swing',out,.32,r/weight))break
        this.air(out, t, (burst ? 360 : back ? 1100 : 2700) * r, burst ? 5600 : back ? 1900 : 300, .18 * weight, .34, .051 * weight)
        this.tone(out, t, 380 * r, .13 * weight, back ? .12 : .077, 'triangle', burst ? 1200 : 85, .036)
        break
      case 'hit':
        if(e.technique==='counter'){
          this.sample('kick',out,.78,.82)
          this.air(out,t,4200,530,.25,.49)
          this.tone(out,t,156,.42,.38,'sine',39)
          break
        }
        if(this.sample(weight>1?'kick':'punch',out,.65*weight,r/Math.sqrt(weight)))break
        this.air(out, t, 4700 * r, 670, .115, .55)
        this.air(out, t + .014, 930 * r, 180, .21 * weight, .64)
        this.tone(out, t, 240 * r / weight, .115, .36, 'triangle', 62)
        this.tone(out, t + .016, 106 * r / weight, .32 * weight, .4, 'sine', 39)
        if (burst) {
          this.tone(out, t + .065, 720 * r, .56, .14, g.drive, 48)
          this.air(out, t + .074, 5600, 290, .72, .39)
        }
        break
      case 'block':
        if(e.technique==='perfect'){
          const shield=g.sides[e.seat?0:1]
          this.sample('block',shield,.43,1.22)
          for(const f of [1120,1683,2630])this.tone(shield,t,f,.38,.12,'sine',f*1.08)
          break
        }
        if(this.sample('block',out,.49,r))break
        this.air(out, t, 6800, 1300, .14, .41)
        this.tone(out, t, 340 * r, .11, .22, 'triangle', 137)
        for (const f of [865, 1322, 2330]) this.tone(out, t, f * r, .32, .077)
        break
      case 'roll':
      case 'jump':
        this.air(out, t, 350 * r, e.type === 'jump' ? 3300 : 1250, .32, .29, .052)
        this.tone(out, t, 90 * r, .18, .11, 'triangle', e.type === 'jump' ? 265 : 44)
        break
      case 'land':
        if(this.sample('land',out,.36,r))break
        this.tone(out, t, 148 * r, .17, .2, 'triangle', 60)
        this.air(out, t, 1300, 330, .16, .32)
        break
      case 'charged':
        for (let i = 0; i < 3; i++) this.tone(out, t + i * .068, hz(69 + 7 * i), .35, .076, g.glass)
        break
      case 'ready':
        this.tone(g.combat, t, 220, .54, .13, g.glass)
        this.air(g.combat, t, 230, 3400, .74, .16, .51)
        break
      case 'fight':
        if(this.sample('bell',g.combat,.34))break
        this.gong(g.combat, t, hz(45))
        break
      case 'ko':
        this.tone(out, t + .07, 128, 1.25, .37, g.drive, 31)
        this.air(out, t + .08, 3600, 140, .86, .39, .04)
        if(!this.sample('bell',g.combat,.36,.88))this.gong(g.combat, t + .18, hz(38))
        break
      case 'timeout':
        if(this.sample('bell',g.combat,.4))break
        this.gong(g.combat, t, hz(43))
        break
      case 'end':
        for (const [i, n] of [50, 57, 65, 76].entries()) {
          this.tone(g.combat, t + i * tick, hz(n), 1.45, .13, g.glass)
        }
    }
  }
}
