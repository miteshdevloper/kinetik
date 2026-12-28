import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BALLS, BOUNDARY, CONTACT_Z, LEAD, MID_PITCH, RELEASE_Z, SuperOver, WICKET_Z, WINDOW, grade, timingMarker, type Swing } from '../src/cricket/game.ts'
import { BatTracker, wristVisible, type BatFrame } from '../src/cricket/bat.ts'
import { Cricket } from '../src/cricket/session.ts'
import { Players } from '../src/motion/poses.ts'

const drive: Swing = { power: 1, aim: 0, delay: 0 }

test('running scenes can be skipped once or disabled without changing runs or LAN timing',()=>{
  for(const coop of [true,false])for(const enabled of [true,false]){
    const c=new Cricket()
    c.coop=coop
    c.runScenes=enabled
    c.start(21)
    const g=c.game!
    g.step(g.delivery.target-g.time-.11,{...drive,aim:1.9})
    g.step(g.contactDelay+.65)
    assert.equal(g.runs,3)
    assert.equal(c.running,enabled)
    if(enabled)c.press(1000)
    assert.equal(c.running,false)
    c.advance(.02,1020,false)
    assert.equal(g.index,coop?0:1)
    assert.equal(g.runs,3)
    assert.equal(c.runScenes,enabled)
  }
})

test('two devices alternate balls across overs, replay once and finish on the same target',()=>{
  const pair=[new Cricket(),new Cricket()]
  for(const seat of [0,1] as const){
    const c=pair[seat]
    c.seat=seat
    c.coop=true
    c.rules={overs:2,target:42}
    c.start(129,true)
  }
  assert.deepEqual(pair[0].game!.balls,pair[1].game!.balls)
  for(let ball=0;ball<7;ball++){
    const active=pair[ball%2], other=pair[1-ball%2]
    assert.ok(other.spectator&&!active.spectator)
    const game=active.game!
    assert.equal(game.over,Math.floor(ball/6))
    other.press(0)
    if(game.walkIn)active.press(0)
    for(let frame=0;frame<500 && game.index===ball&&!game.finished;frame++){
      if(game.replay || Math.abs(game.error)<.009)active.press(0)
      active.advance(1/60,0,false,tick=>other.follow(tick))
    }
    assert.deepEqual(game.shots,other.game!.shots)
    assert.equal(game.runs,6*(ball+1))
    assert.equal(game.finished,ball===6)
    assert.equal(other.game!.finished,game.finished)
  }
})

test('an unmet target plays every delivery, including the last over',()=>{
  const game=new SuperOver(()=>.4,2,24)
  for(let i=0;i<12;i++){
    assert.equal(game.index,i)
    assert.equal(game.bouncePoint.y,.064)
    game.step(game.delivery.target-game.time+.21)
    game.step(2)
  }
  assert.ok(game.finished&&!game.won)
  assert.equal(game.shots.length,12)
})
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < .00001, `${a} != ${b}`)

function frame(captured: number, right = .36, left = .64, visible = true): BatFrame {
  const landmarks = Array.from({ length: 33 }, () => ({ x: .5, y: .48, z: 0, visibility: 1 }))
  for (const [n, x, y] of [[11,.6,.31],[12,.4,.31],[14,.33,.46],[15,left,.5],[16,right,.5],[24,.41,.6]]) {
    Object.assign(landmarks[n], { x, y })
  }
  landmarks[16].visibility = visible ? 1 : .07
  const joints = landmarks.map(j => ({ ...j }))
  return { status: 'tracked', captured, landmarks, body: { joints, weight: 1, rise: 0, lift: 0, sway: 0, flip: 0 } }
}

test('six distinct paces per over, with a single bounce and a reachable contact plane', () => {
  for (const value of [0,.47,.999]) {
    const game = new SuperOver(() => value)
    assert.equal(game.balls.length, BALLS)
    assert.equal(new Set(game.balls.map(d => d.speed)).size, BALLS)
    for (let i = 0; i < BALLS; i++) {
      const d = game.delivery
      assert.ok(d.speed >= 62 && d.speed <= 132)
      close((CONTACT_Z - RELEASE_Z) / d.target * 3.6, d.speed)
      close(game.incoming(0).z, RELEASE_Z)
      close(game.incoming(d.target + LEAD).z, CONTACT_Z)
      const bounce = game.incoming(d.bounce)
      assert.ok(game.incoming(d.bounce - .005).y > bounce.y)
      assert.ok(game.incoming(d.bounce + .005).y > bounce.y)
      assert.ok(bounce.z > RELEASE_Z && bounce.z < CONTACT_Z)
      assert.deepEqual(game.step(d.bounce - game.time + .0001), ['bounce'])
      assert.deepEqual(game.step(.01), [])
      assert.deepEqual(game.step(1), ['wicket'])
      game.step(2)
    }
    assert.ok(game.finished)
    assert.equal(game.runs, 0)
  }
})

test('timing and speed produce exactly 1, 2, 3, 4 or 6 on hits, zero on misses', () => {
  const runs = new Set<number>()
  for (let ms = -205; ms <= 205; ms++) {
    const shot = grade(ms / 1000, drive)
    runs.add(shot.runs)
    assert.equal(shot.runs, grade(-ms / 1000, drive).runs)
    assert.ok(grade(ms / 1000, { ...drive, power: .15 }).runs <= shot.runs)
  }
  assert.deepEqual([...runs], [1,2,3,4,6])
  assert.equal(grade(-WINDOW - .001, drive).timing, 'Too early')
  assert.equal(grade(WINDOW + .001, drive).timing, 'Too late')
  assert.equal(grade(0, null).timing, 'No swing')
  assert.equal(grade(0, drive).runs, 6)
  assert.ok(grade(0, { ...drive, power: .2 }).runs < 6)
})

test('the timing bar shows the same boundary zone at every pace and freezes at the recorded swing', () => {
  for (const d of new SuperOver().balls) {
    close(timingMarker(-d.target, d.target), 0)
    close(timingMarker(-WINDOW, d.target), .52)
    close(timingMarker(0, d.target), .76)
    close(timingMarker(WINDOW, d.target), 1)
    for (let ms = -235; ms <= 235; ms += 3) {
      const cursor = timingMarker(ms / 1000, d.target)
      assert.equal(cursor >= .664 && cursor <= .856, grade(ms / 1000, drive).runs >= 4)
    }
  }
  const g = new SuperOver()
  g.step(g.delivery.target - g.time + .1, { ...drive, delay: .1 }, true)
  close(g.marker, .76)
  g.step(.04)
  close(g.marker, .76)
  g.step(.03)
  assert.equal(g.result?.runs, 6)
  g.step(2.51)
  assert.ok(g.replay)
  g.skipReplay()
  g.step(.01)
  close(g.marker, 0)
})

test('one shot and one result cue per ball, then freeze at 36 and restart cleanly', () => {
  const session = new Cricket()
  session.start()
  const game = session.game!
  for (let i = 0; i < BALLS; i++) {
    assert.equal(game.index, i)
    game.step(.01, drive)
    assert.ok(!game.swung, 'practice swing spent the delivery')
    assert.deepEqual(game.step(game.delivery.target - game.time, drive), ['bounce'])
    assert.ok(game.swung)
    assert.deepEqual(game.step(.02, drive), [])
    assert.deepEqual(game.step(LEAD, drive), ['six'])
    assert.equal(game.runs, 6 * (i + 1))
    assert.equal(game.index, i)
    assert.deepEqual(game.step(.35, drive), [])
    assert.deepEqual(game.step(2.2), [])
    assert.ok(game.replay)
    const original=game.position(game.time-game.after+game.age)
    for(const k of ['x','y','z'] as const) close(game.position()[k],original[k])
    assert.deepEqual(game.step(3.1),[])
  }
  assert.ok(game.finished)
  assert.equal(game.runs, 36)
  const before = JSON.stringify(game)
  assert.deepEqual(game.step(8, drive), [])
  assert.equal(JSON.stringify(game), before)
  session.start()
  assert.equal(session.game!.runs, 0)
  assert.equal(session.game!.index, 0)
  assert.ok(!session.game!.finished)
})

test('an early swing cannot be overwritten and a miss breaks the wicket', () => {
  const game = new SuperOver()
  game.step(-game.time + .036, drive)
  game.step(-game.error, drive)
  assert.deepEqual(game.step(WINDOW + .12), ['wicket'])
  assert.equal(game.result?.timing, 'Too early')
  close(game.position().z, WICKET_Z)
  assert.deepEqual(game.step(.15), [])
})

test('shot arcs start at contact, clear the field only on boundaries, and sixes carry over the rope', () => {
  for (const [error,runs] of [[.182,1],[-.144,2],[.1,3],[-.064,4],[0,6]]) {
    // Aim through gaps; the deep fielder can stop a straight four.
    for (const bearing of [-1.55,-.1,1.55]) {
      const aim=bearing-error*3.7
      const game = new SuperOver(() => .38)
      game.step(game.delivery.target + error - game.time, { ...drive, aim })
      const start = game.time + game.contactDelay
      const cues = game.step(game.contactDelay + 1e-6)
      assert.equal(game.result?.runs, runs)
      assert.deepEqual(cues, [runs === 6 ? 'six' : runs === 4 ? 'four' : 'hit'])
      const p = game.position(start)
      for (const k of ['x','y','z'] as const) close(p[k], game.contact[k])
      let crossed = false
      for (let t = 0; t <= 2; t += .002) {
        const a = game.position(start + t)
        assert.ok(a.y >= .06)
        if (Math.hypot(a.x, a.z - MID_PITCH) >= BOUNDARY) {
          if (!crossed) assert.equal(a.y > .3, runs === 6)
          crossed = true
        }
      }
      assert.equal(crossed, runs >= 4)
    }
  }
})

test('delayed camera and keyboard observations are graded at capture time across display rates', () => {
  for (const hz of [12,24,60,144]) {
    for (const camera of [true,false]) {
      const game = new SuperOver(() => .8)
      const lag = camera ? .082 : .029
      const dt = 1 / hz
      let sent = false
      while (!game.reviewing) {
        const delay = game.error + dt
        if (!sent && delay >= lag) {
          game.step(dt, { ...drive, delay }, camera)
          sent = true
        } else game.step(dt, null, camera)
      }
      assert.equal(game.result?.runs, 6)
    }
  }
  const late = new SuperOver()
  late.step(late.delivery.target + WINDOW + .12 - late.time, null, true)
  assert.ok(!late.reviewing)
  late.step(.01, { ...drive, delay: .165 }, true)
  late.step(.15, null, true)
  assert.equal(late.result?.runs, 1)
})

test('fielders catch before the bounce and stop grounded shots without adding runs',()=>{
  for(const error of [-.15,-.1,-.17]) {
    const game=new SuperOver(()=>.5)
    game.step(game.delivery.target-game.time+error,drive)
    assert.deepEqual(game.step(game.contactDelay+.001),['hit'])
    const play=game.result!.field!
    assert.equal(play.caught,error===-.15)
    assert.ok(game.runs<=play.original)
    assert.equal(game.runs===0,play.caught)
    assert.deepEqual(game.step(play.at),play.caught?['wicket']:[])
    assert.deepEqual(game.step(.01),[])
    assert.deepEqual(game.position(),play.point)
    close(game.defender(play.index).x,play.point.x)
    close(game.defender(play.index).z,play.point.z)
  }
})

test('switching camera sides reverses the same wrist stroke',()=>{
  for(const switched of [true,false]) {
    const c=new Cricket()
    c.start()
    c.switched=switched
    c.track(frame(0),1,0,.04)
    c.track(frame(40,.54),1,40,.04)
    const g=c.game!
    g.time=g.delivery.target-.01
    c.advance(.01,40,true)
    g.step(.2)
    assert.equal(g.position().x>0,switched)
  }
})

test('only the anatomical right wrist moves the bat in right-hand mode', () => {
  const bat = new BatTracker()
  bat.update(frame(0), 1, 'right', 20)
  assert.equal(bat.ready, true)
  for (let n = 1; n < 14; n++) {
    const f = frame(40*n, .36, n%2 ? .19 : .78)
    f.body!.joints[15].z = n%2 ? -.9 : .03
    f.landmarks![15].visibility = n%3 ? .84 : 0
    assert.equal(bat.update(f, 1, 'right', f.captured+35), null)
    assert.equal(bat.ready, true)
  }
  const shot = bat.update(frame(560, .48), 1, 'right', 631)
  assert.ok(shot && shot.power > .85)
  close(shot.delay, .071)
  assert.equal(bat.update(frame(560, .72), 1, 'right', 644), null)
  assert.equal(bat.update(frame(621, .71), 1, 'right', 668), null)
})

test('a partly hidden right wrist can guide a shot only with visible nearby hand points',()=>{
  const partial=(t:number,right:number)=>{
    const f=frame(t,right)
    const p=f.landmarks!
    p[16].visibility=.31
    p[18].x=right+.017
    p[20].x=right-.023
    return f
  }
  const bat=new BatTracker()
  for(let t=0;t<600;t+=100){
    assert.equal(bat.update(partial(t,.36),1,'right',t+90),null)
    assert.equal(bat.ready,true)
  }
  assert.ok(bat.update(partial(600,.56),1,'right',690))
  for(const index of [14,18,20]){
    const p=partial(0,.36).landmarks!
    p[index].visibility=.15
    assert.equal(wristVisible(p,16),false)
  }
  const p=partial(0,.36).landmarks!
  p[18].x=.62
  assert.equal(wristVisible(p,16),false)
  const edge=partial(0,.99).landmarks!
  assert.equal(wristVisible(edge,16),false,'off-screen knuckles are estimates')
  edge[16].visibility=1
  assert.equal(wristVisible(edge,16),true,'a clearly visible wrist works on its own')
  edge[16].x=1.01
  assert.equal(wristVisible(edge,16),false)
})

test('two-hand mode pairs automatically when the wrists meet and never needs a finger gesture', () => {
  const bat = new BatTracker()
  // Left wrist out of view: the right wrist alone still maps the bat.
  const hiddenLeft = frame(0, .36, .40)
  hiddenLeft.landmarks![15].visibility = .08
  assert.equal(bat.update(hiddenLeft, 1, 'both', 20), null)
  assert.equal(bat.ready, true)
  assert.equal(bat.pose.paired, false)
  // Left wrist visible but far from the handle: still a one-hand bat.
  assert.equal(bat.update(frame(40, .36, .95), 1, 'both', 62), null)
  assert.equal(bat.ready, true)
  assert.equal(bat.pose.paired, false)
  // Wrists close together: after the pose settles the left hand joins the same handle.
  for (let i = 1; i <= 8; i++) {
    const t = 40 + i*40
    assert.equal(bat.update(frame(t, .36, .40), 1, 'both', t+22), null)
  }
  assert.equal(bat.pose.paired, true)
  // Losing the left wrist lets go without firing; losing the right pauses mapping.
  const lostLeft = frame(400, .36, .40)
  lostLeft.landmarks![15].visibility = .07
  assert.equal(bat.update(lostLeft, 1, 'both', 423), null)
  assert.equal(bat.ready, true)
  assert.equal(bat.pose.paired, false)
  assert.equal(bat.update(frame(440, .36, .40, false), 1, 'both', 463), null)
  assert.equal(bat.ready, false)
  assert.equal(bat.update(frame(480, .36, .40), 1, 'both', 503), null)
  assert.equal(bat.ready, true)
})

test('the bat is held by default and dropping or picking it up is an explicit toggle', () => {
  const idle = new Cricket()
  idle.start()
  idle.toggleGrip()
  assert.equal(idle.holding, true, 'no live pose means no drop')

  const c = new Cricket()
  c.start()
  c.track(frame(0), 1, 20, .02)
  assert.equal(c.holding, true)
  c.toggleGrip()
  assert.equal(c.holding, false)
  for (let i = 1; i <= 12; i++) c.track(frame(i*40), 1, 20+i*40, .12)
  assert.ok(c.handle.dropped.resting, 'released bat settles on the pitch')
  assert.ok(c.handle.dropped.position.y < .3)
  c.advance(.05, 520, true)
  assert.ok(c.waiting, 'a dropped bat pauses the delivery')
  c.toggleGrip()
  assert.equal(c.holding, true)
  c.track(frame(560), 1, 582, .02)
  c.advance(.02, 582, true)
  assert.ok(c.waiting, 'pick-up waits out the short settle')
  c.advance(.15, 760, true)
  assert.ok(!c.waiting)
  assert.ok(c.game!.time < 0, 'delivery restarts once the bat is back in hand')
})

test('backswing, torso translation, jitter and reacquisition after lost frames have no scoring impulse', () => {
  const bat = new BatTracker()
  for (let i = 0; i < 12; i++) {
    const f = frame(i*40,.53 - i*.023)
    f.landmarks![16].y -= i*.03
    for (const j of f.landmarks!) j.x += i*.02
    assert.equal(bat.update(f, 1, 'right', i*40+22), null)
  }
  assert.equal(bat.update(frame(930, .68), 1, 'right', 953), null)
  for (let i = 1; i < 20; i++) {
    const t=930+33*i
    assert.equal(bat.update(frame(t,.68+.005*(i%2)), 1, 'right', t+19), null)
  }
})

test('brief wrist occlusion does not restart the ball or move the bat to an inferred hand',()=>{
  const c=new Cricket()
  c.start(33)
  const g=c.game!
  g.time=.1
  c.track(frame(0),1,70,.02)
  c.advance(.02,70,true)
  const grip=c.bat.pose.grip.clone()
  for(const t of [100,200,300]){
    const hidden=frame(t,.79,.15,false)
    hidden.body!.joints[16].z=-.7
    c.track(hidden,1,t+70,.1)
    c.advance(.1,t+70,true)
    assert.equal(c.bat.ready,false)
    assert.equal(c.waiting,false)
    assert.ok(c.bat.pose.grip.distanceTo(grip)<.001)
  }
  c.track(frame(400,.64),1,470,.1)
  c.advance(.1,470,true)
  close(g.time,.52)
  assert.ok(c.bat.ready && !g.swung)
  assert.equal(g.shots.length,0)
})

test('a blink cannot manufacture a stroke or rearm one during the cooldown',()=>{
  const bat=new BatTracker()
  bat.update(frame(0),1,'right',30)
  bat.update(frame(50,.9,.4,false),1,'right',80)
  assert.equal(bat.update(frame(100,.73),1,'right',130),null)
  assert.ok(bat.update(frame(150,.49),1,'right',180))
  bat.update(frame(200,.33,.4,false),1,'right',230)
  assert.equal(bat.update(frame(250,.48),1,'right',280),null)
  assert.equal(bat.update(frame(300,.69),1,'right',330),null)
})

test('a missing right wrist pauses a prolonged loss and replays just that delivery',()=>{
  const c=new Cricket()
  c.start(17)
  const g=c.game!,ball=g.delivery
  g.time=.32
  for(let t=0;t<=800;t+=100){
    c.track(frame(t,.31,.49,t===0),1,t+47,.1)
    c.advance(.1,t+47,true)
  }
  assert.ok(c.waiting)
  for(let t=900;t<=1400;t+=100){
    c.track(frame(t,.59),1,t+47,.1)
    c.advance(.1,t+47,true)
  }
  assert.ok(!c.waiting&&!g.swung)
  assert.equal(g.delivery,ball)
  assert.ok(g.time<0&&!g.shots.length)
})

test('a flickering wrist cannot repeatedly restart a paused delivery',()=>{
  const c=new Cricket()
  c.start(7)
  const g=c.game!,ball=g.delivery
  g.time=.1
  const read=(time:number,visible:boolean)=>{
    c.track(frame(time,.36,.64,visible),1,time+45,.1)
    c.advance(.1,time+45,true)
  }
  read(0,true)
  for(let t=100;t<=600;t+=100)read(t,false)
  assert.ok(c.waiting)
  const paused=g.time
  for(let t=700;t<=1600;t+=100){
    read(t,t%200===100)
    assert.ok(c.waiting,`first clear frame at ${t} ms restarted the ball`)
    assert.equal(g.time,paused)
  }
  for(let t=1700;t<=2100;t+=100)read(t,true)
  assert.ok(!c.waiting && g.time<0 && !g.swung)
  assert.equal(g.delivery,ball)
  assert.equal(g.shots.length,0)
})

test('stroke detection uses captured points, never extrapolated display joints or stale frames',()=>{
  const bat = new BatTracker()
  for(let t=0;t<600;t+=100){
    const f=frame(t)
    f.observation={screen:f.landmarks!,world:structuredClone(f.body!.joints)}
    f.body!.joints[16].z=t===100?-.76:.1
    assert.equal(bat.update(f,1,'right',t+77),null)
  }
  assert.equal(bat.update({...frame(600,.62),fresh:false},1,'right',690),null)
  assert.equal(bat.ready,false)
  assert.equal(bat.update(frame(700,.31),1,'right',995),null)
  assert.equal(bat.update(frame(800,.72),1,'right',1015),null)
})

for(const fps of [8,10,12])test(`a sweep sampled at ${fps} FPS is graded at the observed movement, including camera lag`,()=>{
  for(const lag of [70,125,200,250]){
    const bat=new BatTracker(), step=1000/fps
    const g=new SuperOver(()=>.55)
    bat.update(frame(1000-step),1,'right',1000-step+lag)
    const swing=bat.update(frame(1000,.56),1,'right',1000+lag)
    assert.ok(swing)
    const delay=(lag+step/2)/1000
    g.step(g.delivery.target-g.time+delay,swing,true)
    g.step(.18,null,true)
    assert.equal(g.result?.timing,'Perfect',`${lag} ms delivery lag`)
    const late=new SuperOver(()=>.55)
    late.step(late.delivery.target+WINDOW+.025-late.time+delay,swing,true)
    late.step(.6,null,true)
    assert.equal(late.result?.timing,'Too late')
  }
})

test('display ticks between slow camera samples do not erase a timely sweep',()=>{
  for(const fps of [8,10,12])for(const lag of [145,195,235]){
    const c=new Cricket()
    c.start(23)
    const g=c.game!,gap=1000/fps
    const first=frame(1000),second=frame(1000+gap,.56)
    g.time=g.delivery.target+(lag-gap*.5)/1000
    // The same observation is read every display tick until a new one arrives.
    // It can turn 260 ms old between two on-time worker replies.
    c.track(first,1,1000+lag,1/60)
    c.advance(0,1000+lag,true)
    const steps=Math.ceil(gap/(1000/60))
    for(let n=1;n<=steps;n++){
      const now=1000+lag+n*gap/steps
      const dt=gap/steps/1000
      c.track(n===steps?second:first,1,now,dt)
      c.advance(dt,now,true)
      assert.equal(c.waiting,false)
    }
    assert.ok(g.swung,`${fps} FPS, ${lag} ms lag: missed the second observation`)
    c.advance(.18,1000+lag+gap+180,true)
    assert.equal(g.result?.timing,'Perfect')
  }
})

test('a slow reply can complete a sweep, but a missing pose breaks its path',()=>{
  for(const missed of ['none','visible','between ticks']){
    const players=new Players(1),bat=new BatTracker()
    const observe=(time:number,lag:number,x=.36)=>{
      const f=frame(time,x)
      players.update([{screen:f.landmarks!,world:f.body!.joints}],time+lag,1,time)
      return bat.update(players.sample(0,time+lag),1,'right',time+lag)
    }
    for(let time=0;time<=1000;time+=100)assert.equal(observe(time,65),null)
    assert.ok(bat.ready)
    if(missed!=='none')players.update([],1140,1,1050)
    // A busy worker can take 150 ms on the next observation. The display
    // must stop predicting the bat in the meantime, even on a live stream.
    if(missed!=='between ticks'){
      const pending=players.sample(0,1235)
      assert.equal(pending.status,'tracked')
      assert.equal(pending.fresh,false)
      assert.equal(bat.update(pending,1,'right',1235),null)
      assert.equal(bat.ready,false)
    }
    const swing=observe(1100,150,.56)
    if(missed!=='none')assert.equal(swing,null)
    else {
      assert.ok(swing,'two valid observations 100 ms apart should form a stroke')
      close(swing.delay,.2)
    }
  }
})

test('camera mode ignores manual swings, pauses on loss and replays only the unresolved ball', () => {
  const c = new Cricket()
  c.start()
  const game = c.game!
  const original = game.delivery
  c.advance(.05,0,true)
  assert.ok(c.waiting)
  c.track(frame(401),1,425,.04)
  c.advance(.04,425,true)
  assert.ok(!c.waiting)
  game.time = .12
  c.press(450)
  c.advance(.04,470,true)
  assert.ok(!game.swung)
  c.track(null,1,500,.05)
  c.advance(.05,500,true)
  c.advance(.09,720,true)
  const paused = game.time
  c.advance(1.2,1900,true)
  assert.ok(c.waiting)
  assert.equal(game.time,paused)
  c.track(frame(1997,.56),1,2012,.03)
  c.advance(.03,2012,true)
  assert.ok(c.waiting)
  c.track(frame(2264,.56),1,2281,.03)
  c.advance(.03,2281,true)
  assert.ok(!c.waiting)
  assert.ok(game.time < 0)
  assert.equal(game.delivery,original)
  assert.equal(game.shots.length,0)
  c.track(frame(2314,.7),1,2331,.05)
  game.time=game.delivery.target-.033
  c.advance(.05,2331,true)
  c.track(null,1,2500,.17)
  assert.deepEqual(c.advance(.17,2500,true),['six'])
  assert.ok(!c.waiting)
  c.advance(2.6,5100,true)
  assert.ok(game.replay)
  c.press(5100)
  c.advance(.01,5110,true)
  assert.equal(game.index,1)
  assert.equal(game.runs,6)
})
