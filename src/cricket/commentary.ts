import type { SuperOver } from './game'
import type { Sound } from '../audio'

const calls={
  opening:['Bat taiyaar? Aaj ball ki khair nahi!','Lo ji, maidaan mein entry ho gayi!'],
  one:['Ek run, khata chalu!','Chhoti si tap, fatafat single!'],
  two:['Ek ke saath ek free!','Do run, kya daud lagayi!'],
  three:['Teen run! Yeh cricket hai ya marathon?','Gap mila, teen nikaal liye!'],
  four:['Chauka! Fielder bas dekhte reh gaye!','Ball nikli, seedha boundary tak!'],
  six:['Chhakka! Ball ke liye passport lao!','Arre bhai, yeh toh seedha chaand pe!','Six! Catch karega koi terrace pe?'],
  caught:['Arre yaar, seedha haath mein!','Catch pakda! Fevicol lagaya tha kya?'],
  bowled:['Gilli udi, batti gul!','Bat so gaya, stumps jag gaye!'],
  win:['Target paar! Mithai kaun laayega?','Jeet gaye! Kya finish tha!'],
  loss:['Bas yaar, agli baar apni baari!','Target reh gaya, rematch toh banta hai!'],
}
type Event=keyof typeof calls
const scores=['bowled','one','two','three','four','four','six'] as const

export class Commentary {
  private lines:Partial<typeof calls>={}
  private last=''
  private counts=new Map<Event,number>()
  private caption=document.createElement('div')
  private timer=0
  private prepared=false
  private speaking=false
  private clips=new Map<Event,ArrayBuffer>()
  private voice?:AudioBufferSourceNode

  constructor(private sound:Sound){
    this.caption.className='commentary'
    this.caption.setAttribute('role','status')
    this.caption.hidden=true
    document.querySelector('#cricket')!.append(this.caption)
  }
  prepare(){
    if(this.prepared)return
    this.prepared=true
    const headers={'X-Kinetik':'cricket'}
    void fetch('/api/commentary',{headers}).then(r=>r.json()).then(async lines=>{
      if(!lines||typeof lines!=='object')return
      this.lines=lines
      // Two workers warm the cache while the player sets up. The game never
      // waits on inference, and a late response never talks over the next ball.
      const queue=(Object.keys(lines) as Event[]).filter(e=>Object.hasOwn(calls,e))
      const load=async()=>{
        while(queue.length){
          const event=queue.shift()!
          try{
            const res=await fetch(`/api/commentary/${event}`,{headers})
            if(res.status!==200||res.headers.get('content-type')!=='application/octet-stream')continue
            const pcm=await res.arrayBuffer()
            if(pcm.byteLength)this.clips.set(event,pcm)
          }catch{/* The local voice is still available. */}
        }
      }
      await Promise.all([load(),load()])
    }).catch(()=>{})
  }
  stop(){
    window.clearTimeout(this.timer)
    this.caption.hidden=true
    this.voice?.stop()
    this.voice=undefined
    if(this.speaking)window.speechSynthesis?.cancel()
    this.speaking=false
  }
  reset(){
    this.stop()
    this.last=''
  }
  update(game:SuperOver,volume:number){
    const shot=game.result
    if(!game.walkIn&&!shot)return
    if(shot?.field&&game.after<shot.field.at)return
    const event:Event=game.finished&&game.target?(game.won?'win':'loss'):
      !shot?'opening':shot.field?.caught?'caught':scores[shot.runs]
    const id=`${game.index}:${event}`
    if(id===this.last)return
    this.last=id
    this.stop()
    const options=this.lines[event]?.length?this.lines[event]!:calls[event]
    const n=this.counts.get(event)??0
    this.counts.set(event,n+1)
    const clip=this.clips.get(event)
    const line=options[clip?0:n%options.length]
    this.caption.textContent=line
    this.caption.hidden=false
    this.timer=window.setTimeout(()=>this.stop(),clip?Math.max(2900,clip.byteLength/48+120):game.walkIn?3200:2900)
    if(!volume)return
    if(clip){
      this.voice=this.sound.speak(clip)
      if(this.voice)return
    }
    const synth=window.speechSynthesis
    if(!synth||!window.SpeechSynthesisUtterance)return
    const utterance=new SpeechSynthesisUtterance(line)
    const voice=synth.getVoices().find(v=>v.localService&&/^en[-_]IN/i.test(v.lang))
    if(voice)utterance.voice=voice
    utterance.lang='en-IN'
    utterance.volume=volume
    utterance.rate=1.17
    utterance.pitch=event==='six'?1.22:1.04
    this.speaking=true
    synth.speak(utterance)
  }
}
