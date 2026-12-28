import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraLane, Run } from '../src/running/game'
import type { Sample } from '../src/camera'

function pose(captured:number,dy=0,scale=1){
  const landmarks=Array.from({length:33},(_,i)=>({x:.5,y:.15+dy+scale*(i===0?0:i>=27?.75:i>=25?.56:i>=23?.36:.14),visibility:1}))
  const heights=[{time:captured,shoulder:landmarks[11].y,hip:landmarks[23].y}]
  return {captured,status:'tracked',center:{scale:.22},landmarks,heights,input:{}} as unknown as Sample
}
function ready(scale=1){
  const run=new Run()
  for(let t=0;t<=800;t+=100)run.track(pose(t,0,scale),true)
  assert.ok(run.zone.ready)
  run.step(3)
  return run
}
test('seated poses and missing feet block the countdown',()=>{
  const run=new Run()
  for(let t=0;t<=2000;t+=100){
    const s=pose(t)
    if(t<1000)s.landmarks![27].visibility=0
    else for(const i of [25,26])s.landmarks![i].y=s.landmarks![23].y
    run.track(s,true)
    run.step(.1)
  }
  assert.equal(run.zone.ready,false)
  assert.equal(run.countdown,3)
})
test('jump height scales with the person and one peak between renders counts once',()=>{
  for(const scale of [.6,1]){
    const run=ready(scale)
    run.distance=59.5
    assert.ok(Math.abs(run.zone.line!-(.15+.14*scale-.023*.75*1.12*scale))<.0001)
    const wave=pose(900,-.012*scale,scale)
    wave.landmarks![15].y=.02
    wave.input.jump=true
    run.track(wave,true)
    assert.equal(run.air,0)
    const land=pose(1100,0,scale)
    land.heights.unshift(...pose(1000,-.04*scale,scale).heights)
    run.track(land,true)
    assert.equal(run.air,1)
    run.step(1.5)
    assert.equal(run.hit,null)
    run.track(land,true)
    assert.equal(run.air,0)
  }
})

test('a camera squat starts and ends on the first frame and lasts until standing',()=>{
  const run=ready()
  let captured=900
  const frame=(y:number)=>{
    captured+=50
    run.track(pose(captured,y-.35),true)
    run.step(.05)
  }
  for(let i=0;i<12;i++)frame(.35)
  assert.equal(run.slide,0)
  frame(.46)
  assert.ok(run.slide>0)
  for(let i=0;i<48;i++)frame(.46)
  assert.ok(run.slide>0)
  frame(.35)
  assert.equal(run.slide,0)
  assert.equal(run.air,0)
  run.action('ArrowDown')
  frame(.30)
  assert.ok(run.air>0)
  assert.equal(run.slide,0)
})

test('raw hops map to height and land immediately, including consecutive jumps',()=>{
  const run=ready()
  const shrug=pose(850,-.04)
  shrug.heights[0].hip=pose(850).heights[0].hip
  run.track(shrug,true)
  assert.equal(run.height,0)
  run.track(pose(900,-.021),true)
  const low=run.height
  assert.ok(low>0)
  run.track(pose(950,-.07),true)
  assert.ok(run.height>low*2)
  run.track(pose(1000,-.021),true)
  assert.equal(run.height,low)
  run.track(pose(1050),true)
  assert.equal(run.height,0)
  assert.equal(run.air,0)
  run.track(pose(1100,-.04),true)
  assert.ok(run.height>0)
  run.calibrate()
  assert.equal(run.height,0)
})

test('keyboard and swipe holds extend a duck until release',()=>{
  for(const id of ['ArrowDown',7]){
    const run=new Run()
    run.action('ArrowDown',id)
    run.step(2)
    assert.ok(run.slide)
    run.release(id)
    assert.equal(run.slide,0)
  }
})

test('camera thirds resist jitter while allowing a direct two-lane switch',()=>{
  assert.equal(cameraLane(.32,0),0)
  assert.equal(cameraLane(.31,0),-1)
  assert.equal(cameraLane(.34,-1),-1)
  assert.equal(cameraLane(.36,-1),0)
  assert.equal(cameraLane(.8,-1),1)
  assert.equal(cameraLane(.2,1),-1)
})

test('a jump or slide cannot clear a chicken, and losing tracking freezes distance',()=>{
  for(const key of ['ArrowUp','ArrowDown']){
    const run=new Run()
    run.track(null,true)
    run.step(1)
    assert.equal(run.distance,0)
    run.track(null,false)
    run.distance=29
    run.action(key)
    run.step(1)
    assert.equal(run.hit,'chicken')
  }
})

test('the opening gates require the correct action even on a long frame',()=>{
  for(const [at,kind,key] of [[60,'jump','Space'],[86,'duck','KeyS']] as const){
    for(const act of [true,false]){
      const run=new Run()
      run.distance=at-5
      if(act)run.action(key)
      run.step(.65)
      assert.equal(run.hit,act?null:kind)
    }
  }
})
