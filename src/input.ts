import { neutral, type Input, type Pair, type Seat } from './contracts'
import { $$, storageGet, storageSet } from './ui/shared'

export const actions=['left','right','forward','back','jump','guard','punch','kick','backKick','fly','roll','burst'] as const
export type KeyAction=typeof actions[number]
export const taps=['jump','fly','roll','punch','kick','backKick','burst'] as const
export const labels:Record<KeyAction,string>={
  left:'Strafe left',right:'Strafe right',forward:'Advance',back:'Retreat',jump:'Jump',guard:'Guard',punch:'Punch',kick:'Kick',backKick:'Back kick',fly:'Flying kick',roll:'Dodge roll',burst:'Burst',
}
export type Keys = Record<KeyAction,string>
const defaults: Pair<Keys> = [
  {left:'KeyA',right:'KeyD',forward:'KeyW',back:'KeyS',jump:'Space',guard:'ShiftLeft',punch:'KeyF',kick:'KeyG',backKick:'KeyX',fly:'KeyB',roll:'KeyR',burst:'KeyH'},
  {left:'ArrowLeft',right:'ArrowRight',forward:'ArrowUp',back:'ArrowDown',jump:'KeyU',guard:'KeyO',punch:'KeyJ',kick:'KeyK',backKick:'KeyM',fly:'KeyN',roll:'KeyI',burst:'KeyL'},
]
export const padNames:Record<KeyAction,string>={left:'←',right:'→',forward:'↑',back:'↓',jump:'A',guard:'LB',punch:'X',kick:'B',backKick:'Back',fly:'RT',roll:'RB',burst:'Y'}
const padButtons:Record<KeyAction,number>={left:14,right:15,forward:12,back:13,jump:0,guard:4,punch:2,kick:1,backKick:8,fly:7,roll:5,burst:3}
const reserved = /^(?:Key[QECVT]|Escape|Enter|Backspace|Tab|AltLeft|AltRight|MetaLeft|MetaRight|ControlLeft|ControlRight|F\d+|CapsLock|ContextMenu|Unidentified)$/
const keyGlyphs:Record<string,string>={
  ArrowLeft:'←',ArrowRight:'→',ArrowDown:'↓',ArrowUp:'↑',Comma:',',Period:'.',Slash:'/',Semicolon:';',Minus:'-',Equal:'=',Quote:"'",BracketLeft:'[',BracketRight:']',Backslash:'\\',Backquote:'`',
}
export const glyph=(k:string)=>keyGlyphs[k]??k.replace(/^(Key|Digit)/,'').replace('Numpad','Num ').replace('ShiftLeft','L Shift').replace('ShiftRight','R Shift')
function valid(k:unknown):k is string {return typeof k==='string' && /^[A-Za-z0-9]{1,26}$/.test(k) && !reserved.test(k)}
function storedKeys() {
  const saved=storageGet<Pair<Keys>|null>('keys',null)
  if(Array.isArray(saved) && saved.length===2){
    const all=saved.flatMap(k=>actions.map(a=>k?.[a]))
    if(all.every(valid) && new Set(all).size===actions.length*2) return saved
  }
  return structuredClone(defaults)
}

export function latch(dst:Input,src:Input) {
  dst.move=src.move
  dst.depth=src.depth
  if(src.punch||src.kick||src.backKick)dst.limb=src.limb
  dst.guard=src.guard
  dst.assist=src.assist
  for(const k of taps) dst[k] ||= src[k]
}
export function releaseTaps(input: Input) {
  input.limb=null
  for(const k of taps)input[k]=false
}
export function pressed(input:Input) {
  return taps.some(a=>input[a])
}

/** Route continuous and edge-triggered commands independently of the render/simulation rate. */
export class Controls {
  keys = storedKeys()
  private down = new Set<string>()
  private pending = new Set<string>()
  private pointers = new Map<number,string>()
  private sticks = new Map<number,{el:HTMLElement,seat:Seat,x:number,y:number}>()
  private axes:Pair<[number,number]>=[[0,0],[0,0]]
  private look=[0,0]
  manual:Pair<boolean>=[false,false]
  private padHeld: Pair<Set<number>> = [new Set(),new Set()]
  private uiDelay = 0
  padConnected=false
  private lastPad = false
  constructor() {
    window.addEventListener('keyup',e=>this.down.delete(e.code))
    window.addEventListener('blur',()=>this.clear())
    document.addEventListener('pointerdown',e=>{
      const stick=(e.target as Element).closest<HTMLElement>('[data-stick]')
      if(stick) {
        e.preventDefault()
        this.lastPad=false
        this.sticks.set(e.pointerId,{el:stick,seat:Number(stick.dataset.stick) as Seat,x:0,y:0})
        stick.setPointerCapture(e.pointerId)
        this.drag(e)
        return
      }
      const el=(e.target as HTMLElement).closest<HTMLElement>('[data-key]')
      if(!el) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      this.lastPad=false
      const code=el.dataset.key!
      this.pointers.set(e.pointerId,code)
      this.pending.add(code)
      el.classList.add('pressed')
    })
    document.addEventListener('pointermove',e=>this.drag(e))
    const up=(e: PointerEvent)=>{
      const stick=this.sticks.get(e.pointerId)
      if(stick) {
        stick.el.style.removeProperty('--offset')
        this.sticks.delete(e.pointerId)
      }
      this.pointers.delete(e.pointerId)
      const el=(e.target as HTMLElement).closest?.('[data-key]')
      el?.classList.remove('pressed')
    }
    document.addEventListener('pointerup',up)
    document.addEventListener('pointercancel',up)
    document.addEventListener('lostpointercapture',up)
  }
  private drag(e:PointerEvent) {
    const stick=this.sticks.get(e.pointerId)
    if(!stick)return
    const r=stick.el.getBoundingClientRect()
    const x=(e.clientX-r.left-r.width/2)/(r.width*.32),y=(e.clientY-r.top-r.height/2)/(r.height*.32)
    const d=Math.max(1,Math.hypot(x,y))
    stick.x=x/d;stick.y=-y/d
    stick.el.style.setProperty('--offset',`translate(${stick.x*r.width*.32}px,${-stick.y*r.width*.32}px)`)
  }
  get orbitX(){return Number(this.down.has('KeyE'))-Number(this.down.has('KeyQ'))+this.look[0]}
  get orbitY(){return this.look[1]}
  keyDown(e: KeyboardEvent) {
    if(e.altKey||e.metaKey||e.ctrlKey)return
    if(e.code==='KeyQ'||e.code==='KeyE'){this.down.add(e.code);return}
    if(!this.keys.some(k=>actions.some(a=>k[a]===e.code)))return
    e.preventDefault()
    if(e.repeat||this.down.has(e.code))return
    this.lastPad=false
    this.down.add(e.code)
    this.pending.add(e.code)
  }
  clear() {
    for(const s of this.sticks.values())s.el.style.removeProperty('--offset')
    this.sticks.clear()
    this.pointers.clear()
    this.pending.clear()
    this.down.clear()
    for(const b of $$('[data-key].pressed'))b.classList.remove('pressed')
  }
  bind(i:Seat,a:KeyAction,k:string) {
    if (!valid(k))return false
    const old=this.keys[i][a]
    for(const row of this.keys)for(const key of actions) if(row[key]===k)row[key]=old
    this.keys[i][a]=k
    storageSet('keys',this.keys)
    return true
  }
  reset(){
    this.keys=structuredClone(defaults)
    storageSet('keys',this.keys)
  }
  private held(code:string) {
    if (this.down.has(code))return true
    for(const c of this.pointers.values()) if(c===code)return true
    return false
  }
  poll(inFight:boolean,menuAction:(a:'next'|'prev'|'accept'|'back'|'pause')=>void) {
    const pads=navigator.getGamepads?.() ?? []
    this.look[0]=this.look[1]=0
    const analog=(v=0)=>Math.sign(v)*Math.max(0,Math.abs(v)-.18)/.82
    let i=0
    for(const pad of pads) {
      if(!pad?.connected||i>=2||pad.mapping!=='standard')continue
      const held=this.padHeld[i]
      this.axes[i]=[analog(pad.axes[0]),-analog(pad.axes[1])]
      if(!i){this.look[0]=analog(pad.axes[2]);this.look[1]=analog(pad.axes[3])}
      for(let n=0;n<=15;n++) {
        const down=pad.buttons[n]?.pressed || (!inFight&&((n===14 && pad.axes[0]<-.33) || (n===15 && pad.axes[0]>.33)
          || (n===12 && pad.axes[1]<-.6) || (n===13 && pad.axes[1]>.6)))
        const was=held.has(n)
        if(down&&!was) {
          held.add(n)
          this.lastPad=true
          if (n===9) menuAction(inFight?'pause':'accept')
          else if(inFight) {
            const key=actions.find(a=>padButtons[a]===n)
            if(key) this.pending.add(this.keys[i][key])
          }else if (n===0 || n===1)menuAction(n===0?'accept':'back')
          else if(n>=12 && performance.now()>this.uiDelay) {
            this.uiDelay=performance.now()+140
            menuAction(n===12||n===14?'prev':'next')
          }
        }
        if(!down) held.delete(n)
      }
      i++
    }
    this.padConnected=!!i
    for(;i<2;i++){this.padHeld[i].clear();this.axes[i][0]=this.axes[i][1]=0}
  }
  get padMode(){return this.padConnected&&this.lastPad}
  /** Player 2 on LAN uses their own P1 keys. */
  sample(seat:Seat,motion?:Input) {
    const input=motion?{...motion}:neutral(), keys=this.keys[seat]
    const held=(a:KeyAction)=>this.held(keys[a])||this.padHeld[seat].has(padButtons[a])
    let x=Number(held('right'))-Number(held('left')) || this.axes[seat][0]
    let y=Number(held('forward'))-Number(held('back')) || this.axes[seat][1]
    for(const s of this.sticks.values())if(seat===s.seat){x=s.x;y=s.y}
    this.manual[seat]=!!(x||y)
    if(this.manual[seat]) {input.move=x;input.depth=y;input.assist=false}
    input.guard ||= held('guard')
    for (const a of taps) input[a] ||= this.pending.has(keys[a])
    for(const a of actions)this.pending.delete(keys[a])
    return input
  }
}
