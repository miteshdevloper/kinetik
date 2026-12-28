import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Players, type Pose } from '../src/motion/poses.ts'
import { neutral, type Seat } from '../src/contracts.ts'
import { Combat, MOVES } from '../src/combat.ts'

function pose(x = .5): Pose {
  const screen = Array.from({ length: 33 }, () => ({ x, y: .2, z: 0, visibility: 1 }))
  const world = screen.map(j => ({ ...j, x: 0, y: 0 }))
  for (const i of [0, 1]) {
    const sign = i ? -1 : 1
    for (const [index, offset, y] of [[11,.10,.3],[13,.13,.43],[15,.09,.37],
      [23,.07,.56],[25,.07,.77],[27,.07,.97]]) {
      screen[index+i] = { x: x + sign * offset, y, z: 0, visibility: 1 }
      world[index+i] = { x: sign * offset * 2, y: (y - .56) * 2, z: index === 15 ? -.19 : 0, visibility: 1 }
    }
  }
  return { screen, world }
}
function trace(...initial: Pose[]) {
  const players = new Players(initial.length === 2 ? 2 : 1)
  let time = 0
  const frame = (...poses: Pose[]) => players.update(poses, time += 50, 1)
  const sample = (slot: Seat = 0) => players.sample(slot, time)
  for (let i = 0; i < 14; i++) frame(...initial)
  assert.equal(sample().status, 'tracked')
  return { frame, sample, players }
}

test('waist-up depth jab, retraction, side strike and one-shot sampling', () => {
  const p = pose()
  for (const point of p.screen.slice(23)) point.visibility = .1
  const { frame, sample } = trace(p)
  assert.equal(sample().input.assist, true)
  p.world[15].z = -.55
  frame(p)
  const s = sample()
  assert.equal(s.input.punch, true)
  assert.equal(s.input.limb,0)
  assert.ok(s.body!.joints[15].z < -.4 && s.body!.joints[15].z > -.55)
  assert.equal(sample().input.punch, false)
  for (let i = 0; i < 18; i++) {
    frame(p)
    assert.equal(sample().input.punch, false)
  }
  p.world[15].z = -.19
  for (let i = 0; i < 6; i++) frame(p)
  p.screen[15].x = .87
  frame(p)
  assert.equal(sample().input.punch, true)
})

test('two independent hand extensions can register 100 ms apart',()=>{
  const {frame,sample}=trace(pose())
  const left=pose(),right=pose()
  left.world[15].z=right.world[16].z=-.58
  frame(left)
  assert.equal(sample().input.limb,0)
  frame(pose())
  frame(right)
  assert.equal(sample().input.limb,1)
  frame(right)
  assert.equal(sample().input.punch,false)
})

test('sidestepping with extended arms does not throw a punch',()=>{
  const wide=(x:number,span:number)=>{
    const p=pose(x)
    p.screen[15].x=x+span
    p.screen[16].x=x-span
    return p
  }
  const {frame,sample}=trace(wide(.5,.31))
  for(const x of [.41,.4,.51,.6,.5]){
    frame(wide(x,.39))
    assert.equal(sample().input.punch,false)
  }
})

test('depth settling after reacquisition cannot punch with both arms already out',()=>{
  const players=new Players(2)
  let t=0
  const other=pose(.25)
  const person=(span:number,depth:number)=>{
    const p=pose(.75)
    for(const i of [0,1]){
      p.screen[11+i].x=.75+(i ? -.02 : .02)
      p.screen[15+i].x=.75+(i ? -1 : 1)*span
      p.screen[23+i].x=.75+(i ? -.01 : .01)
      p.screen[23+i].y=.52
    }
    p.world[15].z=depth
    return p
  }
  const feed=(p?:Pose)=>{
    players.update(p?[p,other]:[other],t+=66,16/9)
    return players.sample(0,t)
  }
  for(let i=0;i<20;i++)feed(person(.1,-.32))
  for(let i=0;i<11;i++)feed()
  for(let i=0;i<20;i++){
    const p=person(i%3===0?.097:.102,i<4?-.32:-.58)
    assert.equal(feed(p).input.punch,false,'stationary lateral reach')
  }
  for(let i=0;i<9;i++)feed(person(.052,-.16))
  assert.equal(feed(person(.14,-.58)).input.punch,true,'real side strike')
})

test('step sensitivity changes the guide and dead zone together without recalibrating',()=>{
  const {frame,players}=trace(pose())
  for(let i=0;i<12;i++)frame(pose(.482))
  const low=players.sample(0,1300,20,.5)
  const high=players.sample(0,1300,20,2)
  assert.equal(low.input.move,0)
  assert.ok(high.input.move>.1)
  assert.equal(low.guide!.x,high.guide!.x)
  assert.ok(low.guide!.offset<low.guide!.halfWidth)
  assert.ok(high.guide!.offset>high.guide!.halfWidth)
  assert.equal(players.sample(0,2200,20,2).guide,null)
})

test('recentering brakes both axes immediately and a missed frame cannot carry a step',()=>{
  const {frame,sample,players}=trace(pose())
  const step=pose(.40)
  for(const j of step.screen)j.y=.5+(j.y-.5)*1.17
  for(let i=0;i<5;i++)frame(step)
  assert.ok(sample().input.move>.55)
  assert.ok(sample().input.depth>.4)
  frame(pose())
  assert.equal(sample().input.move,0)
  assert.equal(sample().input.depth,0)
  frame(step)
  assert.ok(sample().input.move>.1)
  frame()
  assert.equal(sample().status,'tracked')
  assert.deepEqual(sample().input,neutral())
  assert.equal(sample().guide,null)
  frame(step)
  assert.ok(sample().input.move>.1)
  assert.deepEqual(players.sample(0,1320).input,neutral())
})

test('footwork needs stable, in-frame hips; guessed hips cannot steer a waist-up player',()=>{
  for(const x of [.36,.64]){
    const {frame,sample}=trace(pose(x))
    for(let i=0;i<20;i++){
      const p=pose(x)
      for(const j of p.screen.slice(23,25)){
        j.x+=.09
        if(i<10)j.visibility=.22
        else j.y=1.07
      }
      frame(p)
      const s=sample()
      assert.equal(s.input.move,0)
      assert.equal(s.input.depth,0)
      assert.equal(s.guide,null)
    }
    // The player moves back into view somewhere else, then stands still.
    for(let i=0;i<18;i++){
      frame(pose(1-x))
      const {input}=sample()
      assert.equal(input.move,0)
      assert.equal(input.depth,0)
    }
    frame(pose(1-x-.1))
    assert.ok(sample().input.move>.4)
  }
})

test('a moving calibration, isolated hip errors and natural sway cannot latch a direction',()=>{
  for(const fps of [8,10,12,30]){
    const players=new Players(1)
    let t=0
    const feed=(p:Pose)=>{
      players.update([p],t+=1000/fps,16/9,t-70)
      return players.sample(0,t)
    }
    for(let i=0;i<fps;i++)feed(pose(.35+i*.22/fps))
    for(let i=0;i<fps*5;i++){
      const p=pose(.57+.009*Math.sin(i*1.4))
      if(i%8===7)for(const j of p.screen.slice(23,25))j.x-=.09
      const {input}=feed(p)
      assert.equal(input.move,0,'lateral drift')
      assert.equal(input.depth,0,'depth drift')
    }
    assert.ok(feed(pose(.47)).input.move>.45)
    assert.equal(feed(pose(.57)).input.move,0)
    assert.ok(feed(pose(.67)).input.move<-.45)
  }
})

test('pelvis height or width errors alone cannot advance, retreat or kick',()=>{
  for(const fps of [8,30]){
    const players=new Players(1)
    let t=0
    const feed=(p:Pose)=>{
      players.update([p],t+=1000/fps,16/9)
      return players.sample(0,t)
    }
    for(let n=0;n<fps;n++)feed(pose())
    for(const [y,w] of [[0,.04],[0,-.04],[-.05,0],[.05,0],[0,0]]){
      const p=pose()
      p.screen[23].y+=y;p.screen[24].y+=y
      p.screen[23].x+=w;p.screen[24].x-=w
      for(let n=0;n<fps;n++){
        const s=feed(p)
        assert.deepEqual(s.input,{...neutral(),assist:true},`${fps} Hz, y ${y}, width ${w}, ${s.gesture}`)
      }
    }
    for(const factor of [.85,1.15]){
      const p=pose()
      for(const j of p.screen){j.x=.5+(j.x-.5)*factor;j.y=.5+(j.y-.5)*factor}
      for(let n=0;n<fps;n++)feed(p)
      assert.equal(Math.sign(feed(p).input.depth),Math.sign(factor-1))
    }
  }
})

test('a long deliberate step stays active until the first centered frame',()=>{
  for(const fps of [8,30])for(const side of [-1,1]){
    const players=new Players(1)
    let t=0
    const feed=(p:Pose)=>{
      players.update([p],t+=1000/fps,16/9)
      return players.sample(0,t)
    }
    for(let n=0;n<fps;n++)feed(pose())
    for(let n=0;n<fps*12;n++){
      const x=.5-side*.085+.002*Math.sin(n),p=pose(x)
      for(const j of p.screen){
        j.x=x+(j.x-x)*(1+side*.16)
        j.y=.5+(j.y-.5)*(1+side*.16)
      }
      const {input,guide}=feed(p)
      assert.ok(guide&&Math.abs(guide.x-.5)<.001)
      assert.ok(side*input.move>.1&&side*input.depth>.1,`${fps} FPS, frame ${n}: ${input.move}, ${input.depth}`)
    }
    const {input}=feed(pose())
    assert.equal(input.move,0)
    assert.equal(input.depth,0)
  }
})

test('a lost pose followed by a new stationary position does not resume the old step',()=>{
  const {frame,sample}=trace(pose(.62))
  frame(pose(.46))
  assert.ok(sample().input.move>.5)
  for(let i=0;i<9;i++)frame()
  assert.equal(sample().status,'lost')
  for(let i=0;i<20;i++){
    frame(pose(.40))
    const {input}=sample()
    assert.equal(input.move,0)
    assert.equal(input.depth,0)
    assert.equal(input.roll,false)
    assert.equal(input.jump,false)
  }
  assert.equal(sample().gesture,'ready')
})

test('the first late reply cannot widen the timeout and revive a lost step',()=>{
  for(const interval of [100,125,165]){
    const players=new Players(1)
    let t=0
    for(let i=0;i<15;i++)players.update([pose()],t+=interval,1)
    players.update([pose(.4)],t+=interval,1)
    assert.ok(players.sample(0,t).input.move>.5)
    // Just beyond the *previous* hold. Counting this gap as ordinary
    // inference time would inflate the new hold enough to mask the loss.
    t+=2*interval+64
    assert.equal(players.sample(0,t-1).status,'lost')
    players.update([pose(.38)],t,1)
    for(let i=0;i<9;i++){
      const s=players.sample(0,t)
      assert.equal(s.input.move,0)
      assert.equal(s.input.depth,0)
      players.update([pose(.38)],t+=interval,1)
    }
    players.update([pose(.5)],t+=interval,1)
    assert.ok(players.sample(0,t).input.move<-.5)
  }
})

test('a missed detection only stops the affected player',()=>{
  const {frame,sample}=trace(pose(.75),pose(.25))
  frame(pose(.65),pose(.35))
  frame(pose(.35))
  assert.deepEqual(sample(0).input,neutral())
  assert.ok(sample(1).input.move<-.4)
})

test('calibrated hips retain lateral sway and scale controls forward and backward movement',()=>{
  const {frame,sample}=trace(pose())
  const offset=pose(.423)
  for(let i=0;i<6;i++)frame(offset)
  assert.ok(sample().body!.sway<-.7)
  assert.ok(sample().input.move>.45)
  for(const scale of [1.17,.8,1]){
    const p=pose()
    for(const j of p.screen){j.x=.5+(j.x-.5)*scale;j.y=.5+(j.y-.5)*scale}
    for(let i=0;i<12;i++)frame(p)
    const s=sample()
    assert.equal(Math.sign(s.input.depth),Math.sign(scale-1))
    assert.equal(s.input.move,0)
    assert.equal(s.input.jump,false)
  }
})

test('both forearms, crossed wrists and held overhead special', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.screen[15].y = p.screen[16].y = .255
  frame(p)
  assert.equal(sample().input.guard, true)
  assert.equal(sample().input.guard, true)
  p.screen[15].y = p.screen[16].y = .36
  p.screen[15].x = .45
  p.screen[16].x = .55
  frame(p)
  assert.equal(sample().input.guard, true)
  p.screen[15].y = p.screen[16].y = .12
  let bursts = 0
  for (let i = 0; i < 30; i++) {
    frame(p)
    const { input } = sample()
    if (input.burst) bursts++
    assert.equal(input.punch, false)
  }
  assert.equal(bursts, 1)
})

test('a quick strike from a low hand with the opposite hand at forehead height', () => {
  const p = pose()
  p.screen[16].y = .18
  p.screen[15].y = .53
  const { frame, sample } = trace(p)
  p.screen[15].y = .32
  p.world[15].z = -.61
  frame(p)
  assert.equal(sample().input.punch, true)
})

test('a static elevated stance does not fire on calibration or reacquisition', () => {
  const p = pose()
  p.screen[16].y = p.screen[15].y = .1
  p.screen[25].y = .58
  const { frame, sample } = trace(p)
  for (let i = 0; i < 35; i++) {
    if (i === 10) for (let j = 0; j < 7; j++) frame()
    frame(p)
    assert.deepEqual(sample().input, { ...neutral(), guard: true })
  }
})

for (const action of ['kick','foot','duck','lean','jump'] as const) {
  test(`${action} fires exactly once and requires a return to neutral`, () => {
    const p = pose()
    const { frame, sample } = trace(p)
    if (action === 'kick') p.screen[25].y = .59
    if (action === 'foot') p.screen[28].y = .72
    if (action === 'duck') p.screen.forEach(j => j.y += .085)
    if (action === 'lean') p.screen.slice(0,23).forEach(j => j.x += .11)
    if (action === 'jump') p.screen.forEach(j => j.y -= .065)
    const events = []
    for (let i = 0; i < 20; i++) {
      frame(p)
      const { input } = sample()
      for (const k of ['jump','roll','kick','burst','punch'] as const) if (input[k]) events.push(k)
    }
    assert.deepEqual(events, [action === 'lean' || action === 'duck' ? 'roll' :
      action === 'foot' ? 'kick' : action])
  })
}

test('a hop followed by a knee lift becomes a flying kick, even with feet out of frame', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.screen[27].visibility = p.screen[28].visibility = 0
  p.screen.forEach(j => { j.y -= .065 })
  frame(p)
  assert.equal(sample().input.jump, true)
  p.screen[25].y = p.screen[23].y - .09
  frame(p)
  const s = sample()
  assert.equal(s.input.fly, true)
  assert.equal(s.input.kick, false)
  assert.equal(s.input.limb, 0)
  assert.equal(s.gesture, 'fly')
  // One-shot: holding the knee up does not fire again.
  let repeats = 0
  for (let i = 0; i < 20; i++) { frame(p); if (sample().input.fly) repeats++ }
  assert.equal(repeats, 0)
})

test('a quick knee lift right after a hop opens the airborne kick instead of being dropped by cooldown', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.screen.forEach(j => { j.y -= .065 })
  frame(p)
  assert.equal(sample().input.jump, true)
  p.screen[25].y = p.screen[23].y - .09
  frame(p)
  assert.equal(sample().input.fly, true)
  // Then landing returns the next grounded lift to a normal kick.
  p.screen.forEach(j => { j.y += .065 })
  p.screen[25].y = .77
  for (let i = 0; i < 12; i++) frame(p)
  sample()
  p.screen[25].y = .59
  frame(p)
  assert.equal(sample().input.kick, true)
  assert.equal(sample().input.fly, false)
})

test('turning your back turns a knee lift into a one-shot back kick', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.world[11].x *= -1
  p.world[12].x *= -1
  frame(p)
  p.screen[25].y = .59
  frame(p)
  const s = sample()
  assert.equal(s.input.backKick, true)
  assert.equal(s.input.kick, false)
  assert.equal(s.input.limb, 0)
  assert.equal(s.gesture, 'back kick')
  let repeats = 0
  for (let i = 0; i < 20; i++) { frame(p); if (sample().input.backKick) repeats++ }
  assert.equal(repeats, 0)
})

for(const fps of [8,10,12,30])test(`grounded heel drive at ${fps} Hz reaches combat as one back kick, on either leg`,()=>{
  for(const side of [0,1] as const){
    const players=new Players(1)
    const fight=new Combat()
    fight.state.phase='fight'
    const [a,b]=fight.state.fighters
    a.x=-.7;b.x=.7
    let t=0
    const forward=pose(),turned=pose()
    for(const j of [11,12,23,24]){
      turned.world[j].x*=-1
      turned.screen[j].x=1-turned.screen[j].x
    }
    const kick=structuredClone(turned)
    // A rearward drive is mostly along the optical axis. It needn't look
    // like a high knee in the 2D image.
    kick.screen[27+side].y=.85
    kick.world[27+side].z=-.49
    kick.world[29+side].z=-.54
    const actions:string[]=[]
    const feed=(p:Pose)=>{
      t+=1000/fps
      players.update([p],t+92,16/9,t)
      const s=players.sample(0,t+92)
      for(const k of ['backKick','kick','jump','fly','roll','punch','burst'] as const)if(s.input[k])actions.push(k)
      assert.equal(s.body?.flip,0)
      if(s.input.backKick)assert.equal(s.input.limb,side)
      const events=fight.step([{...s.input,assist:false},neutral()])
      for(let j=1;j<Math.round(60/fps);j++)events.push(...fight.step([neutral(),neutral()]))
      return events
    }
    for(let i=0;i<fps;i++)feed(forward)
    for(let i=0;i<Math.ceil(fps*.35);i++)feed(turned)
    assert.deepEqual(actions,[])
    const events=[]
    for(let i=0;i<fps;i++)events.push(...feed(kick))
    assert.deepEqual(actions,['backKick'])
    assert.equal(a.limb,side)
    assert.deepEqual(events.filter(e=>e.type==='swing'||e.type==='hit').map(e=>e.attack),['back','back'])
    assert.equal(b.hp,100-MOVES.back.damage)
  }
})

test('a second back kick needs a real return to the starting stance, including a deep bend',()=>{
  for(const fps of [8,10,12,30])for(const leg of [0,1] as const)for(const deep of [false,true]){
    const players=new Players(1)
    const stance=pose()
    for(const i of [0,1]){
      // The wide pose in the browser fixture has a knee and foot about
      // 0.42 and 0.88 torso lengths below the hip, even when planted.
      stance.screen[25+i].y=deep?.71:.747
      stance.screen[27+i].y=deep?.874:.926
    }
    const turn=structuredClone(stance)
    for(const j of turn.screen)j.x=1-j.x
    for(const j of turn.world)j.x*=-1
    const strike=structuredClone(turn)
    strike.screen[27+leg].y-=.113
    strike.world[27+leg].z=-.46
    const hidden=structuredClone(turn)
    hidden.screen[27+leg].visibility=.04
    let time=0
    const actions:string[]=[]
    const hold=(p:Pose,seconds:number)=>{
      for(let n=0;n<Math.ceil(seconds*fps);n++){
        players.update([p],time+=1000/fps,16/9)
        const {input}=players.sample(0,time)
        for(const k of ['kick','backKick','fly','jump','punch','roll','burst'] as const)
          if(input[k])actions.push(`${k}:${input.limb}`)
      }
    }
    hold(deep?pose():stance,1)
    for(let n=0;n<2;n++){
      hold(turn,.65)
      assert.equal(actions.length,n,`turn alone fired at ${fps} fps, leg ${leg}, deep bend ${deep}`)
      hold(strike,.6)
      assert.equal(actions.length,n+1,`missed drive ${n+1} at ${fps} fps, leg ${leg}, deep bend ${deep}`)
      hold(hidden,.21)
      hold(strike,.6)
      assert.equal(actions.length,n+1,`hidden ankle rearmed the strike at ${fps} fps`)
      hold(turn,.7)
    }
    assert.deepEqual(actions,[`backKick:${leg}`,`backKick:${leg}`],`${fps} fps, leg ${leg}, deep bend ${deep}`)
  }
})

test('a quick turn and heel drive can finish in a wider stance than they started',()=>{
  for(const fps of [8,10,12,30])for(const leg of [0,1] as const)for(const pause of [0,.10,.18,.25]){
    const players=new Players(1),upright=pose(),plant=pose()
    for(const j of plant.screen)j.x=1-j.x
    for(const j of plant.world)j.x=-j.x
    for(const i of [0,1]){
      plant.screen[25+i].y=.71
      plant.screen[27+i].y=.874
    }
    const kick=structuredClone(plant)
    kick.screen[27+leg].y-=.113
    kick.world[27+leg].z=-.46
    const halfway=structuredClone(plant)
    halfway.screen[27+leg].y-=.056
    const hidden=structuredClone(plant)
    hidden.screen[27+leg].visibility=.04
    let time=0
    const events:string[]=[]
    const hold=(p:Pose,duration:number)=>{
      for(let n=0;n<Math.ceil(fps*duration);n++){
        players.update([p],time+=1000/fps,16/9)
        const {input}=players.sample(0,time)
        for(const k of ['kick','backKick','jump','roll','punch','fly'] as const)
          if(input[k])events.push(`${k}:${input.limb}`)
      }
    }
    const id=`${fps} fps, leg ${leg}, turn ${pause}s`
    hold(upright,1)
    hold(plant,pause)
    assert.deepEqual(events,[],id)
    hold(kick,.5)
    assert.deepEqual(events,[`backKick:${leg}`],id)
    // Neither a partial retraction nor an inferred ankle is a plant.
    for(const p of [halfway,hidden]){
      hold(p,.4)
      hold(kick,.5)
      assert.deepEqual(events,[`backKick:${leg}`],id)
    }
    hold(plant,.5)
    hold(kick,.5)
    assert.deepEqual(events,[`backKick:${leg}`,`backKick:${leg}`],id)
  }
})

test('a brief turn dropout before a knee lift retains the turn; an ordinary lift stays a kick',()=>{
  const {frame,sample}=trace(pose())
  const turn=pose()
  turn.world[11].x*=-1
  turn.world[12].x*=-1
  for(let i=0;i<4;i++)frame(turn)
  frame()
  assert.deepEqual(sample().input,neutral())
  const lifted=pose()
  lifted.screen[26].y=.59
  frame(lifted)
  assert.ok(sample().input.backKick)
  for(let i=0;i<20;i++)frame(pose())
  frame(lifted)
  assert.equal(sample().input.kick,true)
})

test('outstretched arms stay open while the shoulders reverse for a back kick',()=>{
  const wide=pose()
  wide.screen[15].x=.85
  wide.screen[16].x=.15
  const {frame,sample}=trace(wide)
  const turned=structuredClone(wide)
  for(const j of turned.screen)j.x=1-j.x
  for(const j of turned.world)j.x*=-1
  for(let i=0;i<14;i++){
    frame(turned)
    assert.deepEqual(sample().input,{ ...neutral(), assist:true })
  }
  turned.screen[15].x=.55
  turned.screen[16].x=.45
  for(let i=0;i<5;i++)frame(turned)
  assert.ok(sample().input.guard,'a deliberate crossed guard should still register')
})

test('a knee that rises midway through a turn finishes as one back kick',()=>{
  for(const fps of [8,10,12,30])for(const completes of [false,true]){
    const players=new Players(1)
    let t=0
    const actions:string[]=[]
    const push=(p:Pose)=>{
      players.update([p],t+=1000/fps,16/9)
      const {input}=players.sample(0,t)
      for(const k of ['kick','backKick','jump','fly','roll','punch'] as const)if(input[k]){
        assert.equal(input.limb,1)
        actions.push(k)
      }
    }
    for(let i=0;i<fps;i++)push(pose())
    const side=pose()
    side.screen[26].y=.54
    side.world[11].x=side.world[12].x=0
    side.world[11].z=-.2
    side.world[12].z=.2
    // At this angle the model sees the lift before it can see the back.
    push(side)
    const end=structuredClone(side)
    if(completes){
      end.world[11].x=-.2
      end.world[12].x=.2
    }
    for(let i=0;i<fps;i++)push(end)
    assert.deepEqual(actions,[completes?'backKick':'kick'],`${fps} FPS; turned=${completes}`)
  }
})

test('grounded turns and occluded feet never become flips or spurious back kicks',()=>{
  const {frame,sample}=trace(pose())
  const p=pose()
  for(const k of [11,12]){
    p.world[k].x*=-1
    p.world[k].y=-.06
    p.world[k].z=.51
  }
  for(const j of p.screen.slice(11,25))j.y-=.019
  p.screen[27].visibility=.12
  p.world[27].z=-.75
  for(let i=0;i<12;i++){
    frame(p)
    const s=sample()
    assert.equal(s.input.backKick,false)
    assert.equal(s.body?.flip,0)
    assert.notEqual(s.gesture,'backflip')
  }
})

test('mirrored movement, per-seat calibration, shuffled detections and loss', () => {
  const left = pose(.73), right = pose(.26)
  const { frame, sample, players } = trace(left, right)
  frame(right, left)
  assert.ok(sample().landmarks![0].x > .7)
  frame(pose(.63), pose(.35))
  assert.ok(sample().input.move > .4)
  assert.ok(sample(1).input.move < -.4)
  for (let i = 0; i < 6; i++) frame(right)
  assert.equal(sample().status, 'lost')
  assert.deepEqual(sample().input, neutral())
  assert.ok(sample().body!.weight < 1)
  assert.equal(sample(1).status, 'tracked')
  for (let i = 0; i < 5; i++) frame(right)
  assert.equal(sample().body, null)
  frame(left,right)
  assert.equal(sample().status, 'tracked')
  players.reset(1)
  frame(left,right)
  assert.equal(sample().status, 'tracked')
  assert.equal(sample(1).status, 'calibrating')
})

test('uncertain legs, jitter, long dropout and invalid world coordinates', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.screen[25].visibility = .1
  for (let i = 0; i < 40; i++) {
    p.screen[25].y = i > 12 ? .5 : .8
    p.world[16].z = -.35 + .04 * Math.sin(i)
    frame(p)
    assert.deepEqual(sample().input, { ...neutral(), assist: true })
  }
  p.world[11].x = NaN
  for (let i = 0; i < 30; i++) frame(p)
  assert.equal(sample().status, 'lost')
  frame(pose())
  assert.equal(sample().status, 'calibrating')
})

test('slow irregular dual inference preserves calibration and weight, then times out', () => {
  const players = new Players(2)
  const left = pose(.75), right = pose(.25)
  let t = 0
  for (let i = 0; i < 30; i++) {
    const dt = [175, 250, 195, 280, 230][i % 5]
    t += dt
    if (i > 5) {
      assert.equal(players.sample(0, t - 1).body?.weight, 1)
      assert.equal(players.sample(1, t - 1).status, 'tracked')
    }
    players.update([right,left], t, 1, t - 110 - (i%3)*15)
    if (i > 5) assert.deepEqual(players.sample(0,t).input,{ ...neutral(), assist:true })
  }
  left.world[15].z = -.61
  t += 225
  players.update([left,right],t,1,t-130)
  assert.equal(players.sample(0,t).input.punch,true)
  assert.equal(players.sample(0,t+16).input.punch,false)
  assert.equal(players.sample(1,t+550).status,'lost')
  assert.deepEqual(players.sample(0,t+550).input,neutral())
  assert.equal(players.sample(1,t+900).body,null)
})

test('occluded wrist cannot generate an attack or re-arm a held punch', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  const hand = (z: number, visibility: number) => {
    p.world[15].z = z
    p.screen[15].visibility = visibility
    frame(p)
    return sample().input.punch
  }
  assert.equal(hand(-.64, .1),false)
  assert.equal(hand(-.64, 1),false)
  for (let i=0;i<7;i++) assert.equal(hand(-.18,1),false)
  assert.equal(hand(-.64,1),true)
  for (let i=0;i<6;i++) assert.equal(hand(-.1,.1),false)
  for (let i=0;i<8;i++) assert.equal(hand(-.64,1),false)
})

test('symmetrical forearm lift into guard cannot fire a depth punch', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.screen[15].y = p.screen[16].y = .26
  p.world[15].z = p.world[16].z = -.49
  for (let i=0;i<10;i++) {
    frame(p)
    assert.deepEqual(sample().input, { ...neutral(), guard: true })
  }
})

function somersault(sign: 1 | -1) {
  const p = pose()
  const { frame, sample } = trace(p)
  const shoulderY = p.world[11].y
  // Leave the floor first, like a real jump before the rotation.
  p.screen.forEach(j => { j.y -= .065 })
  frame(p)
  assert.equal(sample().input.jump, true)
  let started = false
  const labels = new Set<string>()
  let peak = 0
  for (let i = 0; i < 12; i++) {
    const a = Math.min(Math.PI, (i + 1) * .26) * sign
    for (const k of [11, 12]) {
      p.world[k].y = shoulderY * Math.cos(a)
      p.world[k].z = -shoulderY * Math.sin(a)
    }
    frame(p)
    const s = sample()
    if (s.gesture) labels.add(s.gesture)
    if (s.body?.flip) {
      started = true
      peak = Math.max(peak, Math.abs(s.body.flip))
    }
  }
  return { p, frame, sample, started, labels, peak }
}

test('a jumping backflip mirrors as a full one-shot somersault', () => {
  const { frame, sample, started, labels, peak } = somersault(1)
  assert.equal(started, true)
  assert.ok(labels.has('backflip'))
  assert.ok(peak > .3)
  assert.ok(sample().body!.flip > 0)
  // Keep rotating and airborne: the same leap never triggers a second flip.
  for (let i = 0; i < 8; i++) { frame(); sample() }
  const s = sample()
  assert.equal(s.body!.flip, 0)
  assert.ok(!['backflip', 'frontflip'].includes(s.gesture))
})

test('a jumping frontflip mirrors in the negative direction', () => {
  const { sample, started, labels } = somersault(-1)
  assert.equal(started, true)
  assert.ok(labels.has('frontflip'))
  assert.ok(sample().body!.flip < 0)
})

test('shoulders dropping below the hips right after a hop complete a backflip', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  p.screen.forEach(j => { j.y -= .065 })
  frame(p)
  assert.equal(sample().input.jump, true)
  // Depth landmarks collapse mid-flip; the inverted silhouette still counts.
  p.screen[11].y = p.screen[23].y + .03
  p.screen[12].y = p.screen[24].y + .03
  frame(p)
  const s = sample()
  assert.ok(s.body!.flip > 0)
  assert.equal(s.gesture, 'backflip')
  // Landing clears the rotation and allows a new trick later.
  p.screen.forEach(j => { j.y += .065 })
  for (let i = 0; i < 16; i++) { frame(p); sample() }
  assert.equal(sample().body!.flip, 0)
  p.screen.forEach(j => { j.y -= .065 })
  frame(p)
  assert.equal(sample().body!.flip, 0)
})

test('bending upside down on the floor never triggers a somersault', () => {
  const p = pose()
  const { frame, sample } = trace(p)
  for (let i = 0; i < 12; i++) {
    p.screen[11].y = p.screen[12].y = p.screen[23].y + .03
    p.world[11].z = p.world[12].z = .2
    frame(p)
    assert.equal(sample().body!.flip, 0)
  }
})
