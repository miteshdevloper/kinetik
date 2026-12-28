import { Room } from './room'
import type { Chase, BatTick } from './contracts'
import { latch, releaseTaps } from './input'
import { looks, stages } from './art/palette'
import { neutral, type Body, type FightEvent, type Match, type Profile, type RoomFrame, type Seat } from './contracts'
import type { LobbyState } from './ui/lobby'

interface Handlers {
  chase:(rules:Chase,seed:number|null)=>void
  bat:(tick:BatTick)=>void
  closed:(reason:string)=>void
  change:()=>void
  peer:(online:boolean)=>void
  select:(stage:number)=>void
  start:(match:Match)=>void
  update:(frame:RoomFrame)=>void
  pause:(paused:boolean)=>void
  lobby:()=>void
}
const small=(x:number)=>Math.round(x*1000)/1000
/** Reduce 64-bit JSON floats to millimetres on the LAN; leave the local rig full precision. */
export function compress(b:Body|null):Body|null {
  if(!b)return null
  return {weight:small(b.weight),rise:small(b.rise),lift:small(b.lift),sway:small(b.sway),flip:small(b.flip),joints:b.joints.map(({x,y,z,visibility})=>({
    x:small(x),y:small(y),z:small(z),visibility:small(visibility),
  }))}
}
export class Network {
  private room:Room
  private info:Awaited<ReturnType<Room['connect']>>|null=null
  private lastShared:string|null=null
  private at=0
  private inputTime=0
  private pending:FightEvent[]=[]
  private lastSample:Body['joints']|null=null
  private packed:Body|null=null
  peer=false
  ready=false
  waiting=false
  remoteWaiting=false
  publicFace=false
  remote:Profile|null=null
  pose:Body|null=null
  input=neutral()
  out=neutral()
  constructor(handlers:Handlers) {
    this.room=new Room({
      close:reason=>{this.close();handlers.closed(reason)},
      peer:online=>{
        this.peer=online
        if(!online) {
          this.publicFace=false
          this.lastShared=null
          this.remote=null
          this.reset()
        }
        handlers.peer(online)
      },
      packet:p=>{
        if(!this.peer)return
        switch(p.t){
          case 'chase':handlers.chase(p.rules,p.seed);break
          case 'bat':handlers.bat(p.tick);break
          case 'profile':
            if(!looks[p.profile.look])return
            this.remote=p.profile
            handlers.change()
            break
          case 'gear':
            if(!looks[p.look])return
            this.remote={look:p.look,motion:p.motion,face:this.remote?.face??null}
            handlers.change()
            break
          case 'stage': if(stages[p.stage])handlers.select(p.stage);break
          case 'ready':
            if(this.seat===0) {this.ready=p.value;handlers.change()}
            break
          case 'start':
            this.reset()
            handlers.start(p.match)
            break
          case 'frame':
            this.pose=p.frame.body
            handlers.update(p.frame)
            break
          case 'input':
            latch(this.input,p.input)
            this.inputTime=performance.now()
            this.pose=p.body
            break
          case 'pause':this.clearInput();handlers.pause(p.value);break
          case 'tracking':this.remoteWaiting=p.waiting;this.clearInput();break
          case 'lobby':this.reset();handlers.lobby();break
        }
      },
    })
  }
  get code(){return this.info?.code??''}
  get links(){return this.info?.links??[]}
  get selfSigned(){return !!this.info?.selfSigned}
  get seat():Seat{return this.info?.seat??0}
  get active(){return !!this.info}
  get lobby():LobbyState['lan'] {
    return this.info?{code:this.code,seat:this.seat,peer:this.peer,ready:this.ready}:null
  }
  async connect(code?:string) {this.info=await this.room.connect(code)}
  close() {
    this.room.close()
    this.info=null
    this.remote=null
    this.peer=false
    this.publicFace=false
    this.lastShared=null
    this.reset()
  }
  reset() {
    this.waiting=this.remoteWaiting=false
    this.ready=false
    this.pending=[]
    this.at=0
    this.pose=null
    this.lastSample=null
    this.packed=null
    this.clearInput()
  }
  clearInput() {
    this.input=neutral()
    this.out=neutral()
  }
  expire(now:number) {
    if(now-this.inputTime>360&&(this.input.move||this.input.depth||this.input.guard||this.pose||this.input.assist)){
      this.input=neutral()
      this.pose=null
    }
  }
  tracking(waiting:boolean) {
    if(!this.peer||this.waiting===waiting)return
    this.waiting=waiting
    this.room.send({t:'tracking',waiting})
  }
  profile(p:Profile,full=false) {
    if(!this.peer)return
    const face=this.publicFace?p.face:null
    if (full||face!==this.lastShared) {
      this.room.send({t:'profile',profile:{...p,face}})
      this.lastShared=face
    } else this.room.send({t:'gear',look:p.look,motion:p.motion})
  }
  setReady(value:boolean) {
    this.ready=value
    this.room.send({t:'ready',value})
  }
  select(stage:number) {if(!this.seat)this.room.send({t:'stage',stage})}
  chase(rules:Chase,seed:number|null=null) {
    if(this.peer&&!this.seat)this.room.send({t:'chase',rules,seed})
  }
  bat(tick:BatTick){this.room.send({t:'bat',tick})}
  pause(value:boolean){this.clearInput();this.room.send({t:'pause',value})}
  exit(){this.reset();this.room.send({t:'lobby'})}
  start(match:Match){this.reset();this.room.send({t:'start',match})}
  event(e:FightEvent){this.pending.push(e)}
  /** Send a fresh action right away; otherwise cap messages to ~30 Hz. */
  send(now:number, b:Body|null, match:Match, force=false){
    if(!this.peer||(!force&&!this.pending.length&&now-this.at<31))return
    this.at=now
    if(this.lastSample!==(b?.joints??null)){
      this.packed=compress(b)
      this.lastSample=b?.joints??null
    }
    if(this.packed&&b){
      this.packed.weight=small(b.weight)
      this.packed.rise=small(b.rise)
      this.packed.lift=small(b.lift)
      this.packed.sway=small(b.sway)
      this.packed.flip=small(b.flip)
    }
    if(this.seat) {
      this.room.send({t:'input',input:this.out,body:this.packed})
      releaseTaps(this.out)
    }else{
      this.room.send({t:'frame',frame:{match,body:this.packed,events:this.pending}})
      this.pending.length=0
    }
  }
}
