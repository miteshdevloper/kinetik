import assert from 'node:assert/strict'
import test from 'node:test'
import { ATTACK_ADVANCE, Combat, FLY_SPEED, INTRO_SECONDS, MOVES, MOVE_SPEED, ROUND_OVER_SECONDS, ROUND_SECONDS } from '../src/combat.ts'
import { neutral } from '../src/contracts.ts'
import type { Difficulty, FightEvent, Input, Pair } from '../src/contracts.ts'

function tick(g: Combat, a: Partial<Input> = {}, b: Partial<Input> = {}) {
  return g.step([{ ...neutral(), ...a }, { ...neutral(), ...b }])
}
function run(g: Combat, n: number, a: Partial<Input> = {}, b: Partial<Input> = {}) {
  const events: FightEvent[] = []
  for (let i = 0; i < n; i++) events.push(...tick(g, a, b))
  return events
}
function close() {
  const g = new Combat()
  run(g, INTRO_SECONDS * 60)
  g.state.fighters[0].x = -.45
  g.state.fighters[1].x = .45
  return g
}

test('phase boundaries, timeout draw, two decisions and terminal immutability', () => {
  const g = new Combat()
  const s = g.state
  assert.deepEqual(run(g, INTRO_SECONDS * 60, { move: 1, punch: true }).map(e => e.type), ['ready', 'fight'])
  assert.equal(s.clock, 60)
  assert.deepEqual(run(g, ROUND_SECONDS * 60).map(e => e.type), ['timeout'])
  assert.equal(s.clock, 0)
  assert.equal(s.winner, null)
  assert.equal(s.phase, 'roundOver')
  for (let round = 2; round <= 3; round++) {
    run(g, (INTRO_SECONDS + ROUND_OVER_SECONDS) * 60)
    assert.equal(s.round, round)
    assert.equal(s.fighters[0].hp, 100)
    assert.equal(s.fighters[1].wins, round - 2)
    s.fighters[0].hp = 99
    run(g, ROUND_SECONDS * 60)
    assert.equal(s.winner, 1)
  }
  assert.deepEqual(run(g, ROUND_OVER_SECONDS * 60), [{ type: 'end', seat: 1 }])
  const final = structuredClone(s)
  assert.equal(final.phase, 'over')
  assert.deepEqual(run(g, 100, { kick: true }), [])
  assert.deepEqual(s, final)
})

test('tracked one-two connects after three ticks, links once, then gives the defender a turn',()=>{
  const g=close()
  const [a,b]=g.state.fighters
  tick(g,{punch:true,limb:0})
  run(g,2)
  assert.equal(b.hp,100)
  assert.equal(tick(g)[0].type,'hit')
  tick(g,{punch:true,limb:1})
  assert.equal(run(g,7).some(e=>e.type==='swing'),true)
  assert.equal(a.limb,1)
  run(g,4)
  assert.equal(b.hp,84)
  assert.equal(a.combo,2)
  tick(g,{punch:true,limb:0})
  assert.equal(run(g,10).some(e=>e.type==='swing'),false)
})
test('a connected jab can return to guard but a whiff must recover',()=>{
  for(const miss of [false,true]){
    const g=close()
    if(miss)g.state.fighters[1].x=3
    tick(g,{punch:true})
    run(g,16,{guard:true})
    assert.equal(g.state.fighters[0].action,miss?'punch':'guard')
  }
})
test('CPU gives an opening and signals the first strike before contact',()=>{
  const g=new Combat('normal',11)
  run(g,INTRO_SECONDS*60+24)
  assert.equal(g.state.fighters[1].x,1.35)
  let warning=0
  for(let i=0;i<300;i++){
    if(g.incoming)warning++
    if(tick(g).some(e=>e.type==='swing')){
      assert.ok(warning>=7)
      return
    }
  }
  assert.fail('CPU did not attack')
})

test('windup, single contact, frozen clocks, buffered chain and decay', () => {
  const g = close()
  const [a, b] = g.state.fighters
  assert.deepEqual(tick(g, { punch: true }), [{ type: 'swing', seat: 0, attack: 'punch' }])
  assert.equal(a.elapsed, 0)
  assert.equal(a.duration, MOVES.punch.duration)
  run(g, MOVES.punch.windup * 60 - 1)
  assert.equal(b.hp, 100)
  assert.equal(tick(g)[0].type, 'hit')
  assert.equal(b.action, 'hit')
  assert.equal(b.hp, 92)
  assert.equal(a.combo, 1)
  const before = structuredClone(g.state)
  run(g, before.freeze * 60)
  assert.deepEqual(g.state, { ...before, freeze: 0 })
  run(g, 8)
  tick(g, { kick: true })
  const events = run(g, 35)
  assert.deepEqual(events.map(e => e.type), ['swing', 'hit'])
  assert.equal(a.limb, 1)
  assert.equal(a.combo, 2)
  assert.equal(b.hp, 78)
  assert.ok(b.x > .6)
  assert.deepEqual(run(g, 80), [])
  assert.equal(a.combo, 0)
})

test('one impulse survives hitstop with gesture assistance, an old manual impulse expires', () => {
  for (const assist of [true, false]) {
    const g = close()
    tick(g, { punch: true })
    run(g, 7)
    tick(g, { punch: true, assist })
    assert.equal(run(g, 80, { assist }).filter(e => e.type === 'swing').length, Number(assist))
  }
})

test('last active frame connects, recovery cannot hit, and a missed burst still costs energy', () => {
  const { windup, active, range } = MOVES.punch
  const last = Math.round((windup + active) * 60) - 1
  for (const late of [0, 1]) {
    const g = close()
    const [a, b] = g.state.fighters
    // b steps in at full speed while a creeps forward during windup only, so
    // the gap reaches striking range on the last active frame (late = 0) or
    // one frame too late (late = 1).
    b.x = a.x + range + windup * ATTACK_ADVANCE + (last + late - .5) * MOVE_SPEED / 60
    tick(g, { punch: true })
    assert.deepEqual(run(g, last - 1, {}, { move: -1 }), [])
    const contacts = run(g, 20, {}, { move: -1 })
    assert.equal(contacts.length, 1 - late)
    assert.equal(b.hp, late ? 100 : 92)
  }
  const g = close()
  const [a, b] = g.state.fighters
  a.x = -3.6
  a.energy = 100
  tick(g, { burst: true })
  assert.deepEqual(run(g, 80), [])
  assert.equal(a.energy, 0)
  assert.equal(b.hp, 100)
})

test('back kick reaches further, turns the rear leg, hits harder and is barred mid-air', () => {
  for (const attack of ['kick', 'backKick'] as const) {
    const g = close()
    const [a, b] = g.state.fighters
    a.x = -1.1; b.x = 1.1
    const start = tick(g, { [attack]: true })
    assert.deepEqual(start.map(e => e.type), ['swing'])
    assert.equal(start[0].attack, attack === 'backKick' ? 'back' : 'kick')
    assert.equal(a.limb, attack === 'backKick' ? 1 : 0)
    const events = run(g, 80)
    const hit = events.find(e => e.type === 'hit')
    if (attack === 'kick') {
      assert.equal(hit, undefined)
      assert.equal(b.hp, 100)
    } else {
      assert.equal(hit?.attack, 'back')
      assert.equal(hit?.damage, MOVES.back.damage)
      assert.equal(b.hp, 100 - MOVES.back.damage)
      assert.ok(b.x > 1.5, 'back kick drives the rival back harder than a kick')
    }
  }
  const g = close()
  tick(g, { backKick: true })
  const block = run(g, 30, {}, { guard: true }).filter(e => e.type === 'block')
  assert.deepEqual(block.map(e => [e.attack, e.damage]), [['back', MOVES.back.chip]])
  assert.equal(g.state.fighters[1].hp, 100 - MOVES.back.chip)

  const air = close()
  tick(air, { jump: true })
  air.step([{ ...neutral(), backKick: true }, neutral()])
  assert.equal(air.state.fighters[0].action, 'jump')

  const tracked = close()
  tick(tracked, { backKick: true, limb: 0 })
  assert.equal(tracked.state.fighters[0].limb, 0)
})

test('late guard catches a kick and grants one powered counterpunch',()=>{
  const g=close()
  tick(g,{kick:true})
  run(g,12)
  const events=run(g,2,{},{guard:true})
  assert.equal(events[0].technique,'perfect')
  assert.equal(g.state.fighters[1].hp,100)
  assert.equal(g.state.fighters[1].energy,20)
  tick(g,{},{punch:true})
  const counter=run(g,22).find(e=>e.type==='hit')
  assert.equal(counter?.technique,'counter')
  assert.equal(counter?.damage,MOVES.punch.damage+6)
  assert.equal(g.state.fighters[0].hp,86)
})

test('tapping guard repeatedly cannot renew the perfect window',()=>{
  const g=close()
  tick(g,{kick:true},{guard:true})
  run(g,12)
  const events=run(g,2,{},{guard:true})
  assert.equal(events[0].type,'block')
  assert.equal(events[0].technique,undefined)
  assert.equal(events[0].damage,MOVES.kick.chip)
})

test('guard blocks punches, takes kick chip and can punish recovery', () => {
  for (const attack of ['punch', 'kick'] as const) {
    const g = close()
    const [a, b] = g.state.fighters
    tick(g, { [attack]: true }, { guard: true })
    const events = run(g, MOVES[attack].windup * 60, {}, { guard: true })
    assert.equal(events[0].type, 'block')
    assert.equal(b.hp, attack === 'kick' ? 97 : 100)
    assert.equal(a.combo, 0)
    tick(g, {}, { punch: true })
    assert.ok(run(g, 25).some(e => e.type === 'hit' && e.seat === 1))
  }
})

test('charge through contact, cap once, spend on burst and break through guard', () => {
  const g = close()
  const [a, b] = g.state.fighters
  assert.deepEqual(tick(g, { burst: true }), [])
  let charged = 0
  for (let i = 0; i < 7; i++) {
    tick(g, { punch: true, assist: true })
    charged += run(g, 50, { assist: true }).filter(e => e.type === 'charged').length
  }
  assert.equal(charged, 1)
  assert.equal(a.energy, 100)
  assert.equal(b.hp, 44)
  tick(g, { burst: true })
  assert.equal(a.energy, 0)
  const events = run(g, 70, {}, { guard: true })
  assert.equal(events.filter(e => e.type === 'block').length, 1)
  assert.equal(b.hp, 32)
  assert.equal(a.energy, 0)
})

test('simultaneous trades are symmetric; double KO on last tick takes precedence over timeout', () => {
  for (const hp of [100, 8]) {
    const g = close()
    const [a, b] = g.state.fighters
    a.hp = b.hp = hp
    if (hp === 8) g.state.clock = 8/60
    tick(g, { punch: true }, { punch: true })
    const events = run(g, 7)
    assert.equal(events.filter(e => e.type === 'hit').length, 2)
    assert.equal(a.hp, hp - 8)
    assert.equal(a.hp, b.hp)
    assert.equal(a.energy, b.energy)
    assert.equal(a.combo, b.combo)
    assert.equal(a.vx, -b.vx || 0)
    if (hp === 8) {
      assert.equal(events.at(-1)?.type, 'ko')
      assert.equal(g.state.winner, null)
      assert.equal(a.wins + b.wins, 0)
      assert.equal(a.action, 'down')
    }
  }
})

test('roll evades the middle of a swing and is vulnerable in recovery', () => {
  const g = close()
  const b = g.state.fighters[1]
  tick(g, { punch: true }, { roll: true })
  run(g, 21)
  assert.equal(b.hp, 100)
  assert.equal(b.action, 'roll')
  tick(g, { punch: true })
  run(g, 7)
  assert.equal(b.hp, 92)
})

test('ground order, stage bounds, jump clearance, turn and land', () => {
  const g = close()
  const [a, b] = g.state.fighters
  run(g, 180, { move: 5 }, { move: -1 })
  assert.ok(a.x < b.x && b.x - a.x > .67)
  tick(g, { jump: true, move: 1 })
  let crossed = false, landAt = -1, peak = 0
  for (let i = 0; i < 60; i++) {
    const events = tick(g, { move: 1 })
    peak = Math.max(peak, a.y)
    if (!crossed && a.x > b.x) {
      crossed = true
      assert.ok(a.y >= .96)
    }
    if (events.some(e => e.type === 'land')) { landAt = i; break }
  }
  assert.ok(crossed && landAt > 0)
  // 9.6 m/s launch under 30 m/s² gravity: apex 1.536 m, airtime ~0.64 s.
  assert.ok(peak > 1.45 && peak <= 1.6)
  assert.equal(a.y, 0)
  assert.equal(a.facing, -1)
  assert.equal(b.facing, 1)
  run(g, 180, { move: 1 }, { move: -1 })
  assert.equal(a.x, 3.6)
  assert.equal(b.x, -3.6)
  tick(g, { move: NaN }, { move: Infinity })
  assert.deepEqual(JSON.parse(JSON.stringify(g.state)), g.state)
})

test('high jump clears jab and allows a descending air kick', () => {
  const g = close()
  tick(g, { jump: true })
  run(g, 11)
  tick(g, { kick: true }, { punch: true })
  const hits = run(g, 50).filter(e => e.type === 'hit')
  assert.deepEqual(hits.map(e => e.seat), [0])
  assert.equal(g.state.fighters[0].y, 0)
})

test('jumping at equal height cannot swap sides, even against a wall', () => {
  const g = close()
  const [a, b] = g.state.fighters
  a.x = 2.92
  b.x = 3.6
  tick(g, { jump: true, move: 1 }, { jump: true, move: -1 })
  for (let i = 0; i < 150; i++) {
    tick(g, { move: 1 }, { move: i < 46 ? -1 : 0 })
    assert.equal(a.y, b.y)
    assert.ok(b.x <= 3.6 && b.x - a.x > .67)
    assert.equal(a.facing, 1)
  }
})

test('a sideways flying kick does not drift toward the opponent', () => {
  const g = new Combat(null)
  g.state.phase='fight'
  tick(g,{fly:true,depth:1})
  assert.ok(Math.abs(g.state.fighters[0].vx)<.001)
  assert.ok(g.state.fighters[0].vz>0)
})

test('flying kick leaps from the floor, launches a clean hit and recovers on landing', () => {
  const g = close()
  const [a, b] = g.state.fighters
  a.x = -.9
  b.x = .9
  assert.deepEqual(tick(g, { fly: true, move: 1 }).map(e => e.type), ['jump', 'swing'])
  assert.equal(a.action, 'fly')
  assert.ok(a.vy > 8 && a.vx === FLY_SPEED)
  assert.ok(a.y > 0)
  const events = run(g, 90, { move: 1 })
  const hit = events.find(e => e.type === 'hit')
  assert.equal(hit?.attack, 'fly')
  assert.equal(hit?.damage, MOVES.fly.damage)
  assert.equal(b.hp, 100 - MOVES.fly.damage)
  assert.ok(events.filter(e => e.type === 'land').length >= 2)
  // The hit launches the rival and both bodies settle back on the floor.
  assert.ok(events.filter(e => e.type === 'land').length === 2)
  assert.equal(a.y, 0)
  assert.equal(b.y, 0)
  assert.ok(a.x < b.x && b.x - a.x > .67)
  assert.equal(b.action, 'idle')
})

test('an air kick becomes a diving flying kick and only one air strike is allowed per airtime', () => {
  const g = close()
  const [a, b] = g.state.fighters
  a.x = -1.3
  b.x = 1.3
  tick(g, { jump: true })
  run(g, 6)
  const vyBefore = a.vy
  const jab = tick(g, { punch: true })
  assert.deepEqual(jab, [{ type: 'swing', seat: 0, attack: 'punch' }])
  assert.ok(a.vy > 1)
  // Still airborne after the jab: neither kick nor fly can start a second attack.
  const events = [...tick(g, { kick: true, fly: true }), ...run(g, 6, { kick: true, fly: true })]
  assert.equal(events.filter(e => e.type === 'swing').length, 0)
  assert.equal(a.action, 'punch')

  const h = close()
  const [c, d] = h.state.fighters
  c.x = -1.3
  d.x = 1.3
  tick(h, { jump: true })
  run(h, 6)
  assert.equal(c.vy, vyBefore)
  const swing = tick(h, { kick: true })
  assert.deepEqual(swing, [{ type: 'swing', seat: 0, attack: 'fly' }])
  assert.equal(c.action, 'fly')
  // Momentum is redirected into a dive: this tick's upward speed is capped.
  assert.ok(c.vy > 0 && c.vy <= 1.6 && c.vy < vyBefore)
  assert.equal(c.vx, FLY_SPEED)
  const hits = run(h, 60).filter(e => e.type === 'hit')
  assert.deepEqual(hits.map(e => e.attack), ['fly'])
  assert.equal(d.hp, 82)
})

test('guarding a flying kick takes chip and makes the attacker bounce off', () => {
  const g = close()
  const [a, b] = g.state.fighters
  a.x = -.6
  b.x = .6
  tick(g, { fly: true, move: 1 }, { guard: true })
  const events = run(g, 40, {}, { guard: true })
  const block = events.find(e => e.type === 'block')
  assert.equal(block?.attack, 'fly')
  assert.equal(block?.damage, MOVES.fly.chip)
  assert.equal(b.hp, 100 - MOVES.fly.chip)
  assert.equal(a.hp, 100)
  assert.ok(a.vy <= 1.2)
  // Bounced back towards the thrower's side and still lands.
  assert.ok(a.x < b.x)
})

test('tracking closes without attacking; manual movement and guard override it', () => {
  const g = new Combat()
  run(g, INTRO_SECONDS * 60)
  const [a, b] = g.state.fighters
  const x = a.x
  run(g, 10, { assist: true, guard: true })
  assert.equal(a.x, x)
  run(g, 10, { assist: true, move: -1 })
  assert.ok(a.x < x)
  assert.deepEqual(run(g, 100, { assist: true }), [])
  assert.ok(b.x - a.x < MOVES.punch.range)
  tick(g, { assist: true, punch: true })
  run(g, 40, { assist: true })
  assert.equal(b.hp, 92)
})

test('seeded replay ignores P2 input and keeps serializable bounded state', () => {
  const a = new Combat('normal', 0)
  const b = new Combat('normal', 0)
  for (let t = 0; t < 6000; t++) {
    const p = { assist: true, kick: t%79 === 0, punch: t%49 === 0, burst: t%83 === 0, roll: t%151 === 0,
      fly: t%113 === 0, jump: t%137 === 0 }
    assert.deepEqual(tick(a, p), tick(b, p, { move: 1, guard: true, kick: true, fly: true, jump: true }))
    assert.deepEqual(a.state, b.state)
    for (const f of a.state.fighters) {
      assert.ok(f.hp >= 0 && f.hp <= 100 && f.energy >= 0 && f.energy <= 100)
      assert.ok(Math.abs(f.x) <= 3.6 && f.y >= 0 && f.y <= 1.6 && Math.abs(f.vy) <= 10)
      assert.ok(Number.isFinite(f.vx + f.vy + f.vz + f.z))
    }
    if (t%60 === 0) assert.deepEqual(JSON.parse(JSON.stringify(a.state)), a.state)
  }
})

function match(level: Difficulty | null, seed: number, cadence: number) {
  const g = new Combat(level, seed)
  const events: FightEvent[] = []
  for (let t = 0; t < 12000 && g.state.phase !== 'over'; t++) {
    const inputs: Pair<Input> = [neutral(), neutral()]
    const player = inputs[0]
    player.assist = cadence > 0
    if (cadence && t % cadence === 0) player[t % (cadence * 3) ? 'punch' : 'kick'] = true
    if (!level) {
      inputs[1].assist = true
      inputs[1].kick = t % 58 === 0
    }
    events.push(...g.step(inputs))
  }
  assert.equal(g.state.phase, 'over')
  assert.equal(events.filter(e => e.type === 'end').length, 1)
  assert.equal(events.filter(e => e.type === 'ko').length, g.state.round)
  assert.equal(g.state.fighters[g.state.winner!].wins, 2)
  return g.state.winner
}

test('local first-to-two and all CPUs finish against an idle player', () => {
  match(null, 0, 32)
  for (const level of ['easy', 'normal', 'hard'] as const) assert.equal(match(level, 12, 0), 1)
})

test('AI difficulty separates slow assisted play; faster play can beat hard', t => {
  function wins(level: Difficulty, cadence: number) {
    let count = 0
    for (let seed = 1; seed <= 30; seed++) if (match(level, seed, cadence) === 0) count++
    return count
  }
  const easy = wins('easy', 38)
  const normal = wins('normal', 38)
  const hard = wins('hard', 38)
  const fast = wins('hard', 28)
  t.diagnostic(`Player wins / 30: easy ${easy}, normal ${normal}, hard ${hard}; faster vs hard ${fast}`)
  assert.ok(easy >= 18 && easy > normal && normal > hard)
  assert.ok(fast > hard && fast < 30)
})
