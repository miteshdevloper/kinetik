import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { Combat, MOVE_SPEED } from '../src/combat.ts'
import { neutral, type Input } from '../src/contracts.ts'
import { Orbit } from '../src/art/orbit.ts'
import { BAGS, EDGE, ROPES, TERRACE, direct } from '../src/world.ts'

function step(game:Combat,frames:number,player:Partial<Input>={}) {
  for(let i=0;i<frames;i++)game.step([{...neutral(),...player},neutral()])
}
function match(){
  const g=new Combat()
  g.state.phase='fight'
  return g
}
test('first person follows either seat with level eyes and screen-relative strafing',()=>{
  const orbit=new Orbit(),g=match(),camera=new PerspectiveCamera(43,16/9,.08,70)
  for(const i of [0,1] as const){
    orbit.start(i,false,false,true)
    orbit.perspective(true)
    const a=g.state.fighters[i],b=g.state.fighters[i?0:1]
    orbit.update(camera,g.state,1/60,false,1,1,2)
    assert.ok(camera.position.distanceTo(new Vector3(a.x,1.73,a.z))<1e-6)
    const forward=camera.getWorldDirection(new Vector3()).setY(0).normalize()
    assert.ok(forward.dot(new Vector3(b.x-a.x,0,b.z-a.z).normalize())>.999)
    const right=orbit.steer({...neutral(),move:1},g.state,i,true)
    assert.ok(right.depth*forward.x-right.move*forward.z>.999)
    orbit.perspective(false)
    orbit.update(camera,g.state,1/60,false,0,0,3)
    assert.ok(camera.position.y>2)
  }
  orbit.start(0,true,false,true)
  orbit.perspective(true)
  assert.equal(orbit.firstPerson,false)
})

test('full circle changes heading and ground axes without increasing diagonal speed',()=>{
  const g=match(),[a,b]=g.state.fighters
  a.x=-1.2;b.x=0
  const visited=new Set<string>()
  for(let i=0;i<180;i++){
    const direction=direct({...neutral(),move:1},b.x-a.x,b.z-a.z)
    step(g,1,direction)
    visited.add(`${Math.sign(a.x)},${Math.sign(a.z)}`)
    assert.ok(Math.abs(Math.hypot(a.vx,a.vz)-MOVE_SPEED)<1e-7)
    assert.ok((b.x-a.x)*Math.cos(a.yaw)-(b.z-a.z)*Math.sin(a.yaw)>1)
  }
  assert.equal(visited.size,4)
  step(g,1,{move:1,depth:1})
  assert.ok(Math.hypot(a.vx,a.vz)<=MOVE_SPEED+1e-6)
})
test('strikes and pushback use depth, and a sidestep clears a committed attack',()=>{
  for(const evade of [false,true]){
    const g=match(),[a,b]=g.state.fighters
    a.x=b.x=0;b.z=1
    step(g,1,{punch:true,limb:1})
    assert.equal(a.limb,1)
    if(evade){b.x=1;b.z=0}
    step(g,8)
    assert.equal(b.hp,evade?100:92)
    if(!evade)assert.ok(b.vz>0&&Math.abs(b.vx)<1e-6)
  }
})
test('corner collisions keep both fighters inside the ropes and separated',()=>{
  const g=match(),[a,b]=g.state.fighters
  a.x=a.z=EDGE-.15;b.x=b.z=EDGE
  step(g,180,{move:1,depth:1})
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>.679)
  for(const f of [a,b])assert.ok(Math.max(Math.abs(f.x),Math.abs(f.z))<=EDGE)
})
test('airborne momentum, wall limits and floor contact come from the physics step',()=>{
  const g=match(),[a,b]=g.state.fighters
  b.x=-2
  a.x=2.6
  step(g,1,{fly:true,move:1})
  let peak=0
  for(let i=0;i<90;i++){
    step(g,1,{move:1})
    peak=Math.max(peak,a.y)
    assert.ok(a.x<=EDGE&&a.y>=0&&Number.isFinite(a.x+a.y+a.z+a.vy))
  }
  assert.ok(peak>1&&peak<=1.6)
  assert.equal(a.y,0)
  assert.equal(a.vy,0)
  assert.equal(a.x,EDGE)
})
test('free roam has open gates, solid ropes, heavy bags and no round timer',()=>{
  const g=new Combat(null,1,true),[a]=g.state.fighters
  step(g,110,{depth:-1})
  assert.ok(a.z<-ROPES)
  a.x=2;a.z=0
  step(g,150,{depth:1})
  assert.ok(a.z<ROPES&&a.z>3)
  const bag=BAGS[0]
  a.x=bag.x;a.z=bag.z+1;a.yaw=Math.PI/2
  step(g,1,{punch:true});step(g,22)
  assert.equal(a.combo,1)
  a.x=0;a.z=0
  step(g,3700,{move:1})
  assert.ok(a.x>ROPES&&a.x<TERRACE)
  assert.equal(g.state.clock,60)
})
test('a sidestep away from a side-on rival cannot be cancelled by moving closer to the lens',()=>{
  const orbit=new Orbit(),g=match()
  orbit.start(0,false,false,true)
  orbit.update(new PerspectiveCamera(43,16/9,.08,70),g.state,1/60,false,0,0,0)
  const [a,b]=g.state.fighters
  const x=Math.cos(orbit.yaw),z=-Math.sin(orbit.yaw)
  b.x=a.x-x*2
  b.z=a.z-z*2
  const input=orbit.steer({...neutral(),move:1,depth:1},g.state,0,true)
  assert.ok(input.move*x+input.depth*z>.95)
  assert.ok(Math.hypot(input.move,input.depth)<=1.00001)
})

test('tracked bouts hold the view and sidesteps keep their direction across side swaps',()=>{
  for(const seat of [0,1] as const)for(const shared of [false,true]){
    const camera=new PerspectiveCamera(43,16/9,.08,70)
    const g=match(), orbit=new Orbit()
    orbit.start(seat,shared,false,true)
    const render=()=>{
      orbit.update(camera,g.state,1/60,false,.7,.4,1)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    }
    render()
    const start=camera.position.clone(),yaw=orbit.yaw
    const a=g.state.fighters[seat],b=g.state.fighters[seat?0:1]
    const x=()=>new Vector3(a.x,1,a.z).project(camera).x
    for(const direction of [-1,1]){
      b.x=direction*1.2
      a.x=-b.x
      const before=x()
      const right=orbit.steer({...neutral(),move:1},g.state,seat,true)
      a.x+=right.move*.6
      a.z+=right.depth*.6
      orbit.steer(neutral(),g.state,seat,true)
      for(let i=0;i<90;i++)render()
      assert.ok(x()>before+.07)
      assert.equal(orbit.yaw,yaw)
      assert.ok(camera.position.distanceTo(start)<.001)
      const forward=orbit.steer({...neutral(),depth:1},g.state,seat,true)
      assert.ok(forward.move*(b.x-a.x)+forward.depth*(b.z-a.z)>0)
    }
    for(const aspect of [.48,16/9]){
      camera.aspect=aspect
      for(const x of [-EDGE,EDGE])for(const z of [-EDGE,EDGE]){
        a.x=x;a.z=z
        render()
        for(const y of [0,2]){
          const point=new Vector3(x,y,z).project(camera)
          assert.ok(Math.abs(point.x)<1&&Math.abs(point.y)<1)
        }
      }
    }
  }
})
test('auto orbit holds its bearing while a fighter moves, then recenters after a pause',()=>{
  const camera=new PerspectiveCamera(43,16/9,.08,70)
  const setup=()=>{
    const g=match(),orbit=new Orbit(),[a,b]=g.state.fighters
    orbit.start(0,false,false,false)
    let time=0
    const update=()=>{
      time+=1/60
      camera.updateProjectionMatrix()
      orbit.update(camera,g.state,1/60,false,0,0,time)
      camera.updateMatrixWorld()
    }
    const drive=(raw:Partial<Input>,frames:number)=>{for(let i=0;i<frames;i++){const input=orbit.steer({...neutral(),...raw},g.state,0,true);g.step([input,neutral()]);update()}}
    drive({},120)
    return {g,orbit,a,b,drive,update}
  }
  const screen=(f:{x:number,z:number})=>new Vector3(f.x,1,f.z).project(camera)
  // Strafing circles the rival: the camera stays put and the avatar visibly crosses the ring.
  {
    const {g,orbit,a,b,drive,update}=setup()
    const yaw=orbit.yaw,p0=screen(a).x,gap=Math.hypot(a.x-b.x,a.z-b.z)
    let drift=0
    for(let i=0;i<30;i++){
      const input=orbit.steer({...neutral(),move:1},g.state,0,true)
      g.step([input,neutral()]);update()
      drift=Math.max(drift,Math.abs(orbit.yaw-yaw))
    }
    assert.equal(drift,0)
    assert.ok(Math.abs(screen(a).x-p0)>.2)
    assert.ok(Math.abs(Math.hypot(a.x-b.x,a.z-b.z)-gap)<.1)
    assert.ok(a.z>.5)
    // Releasing the controls lets the camera ease back behind the fighter.
    drive({},90)
    assert.ok(Math.abs(orbit.yaw-yaw)>.3)
  }
  // Stepping toward the camera closes the distance instead of spinning the world.
  {
    const {g,orbit,a,b,update}=setup()
    const yaw=orbit.yaw,gap=Math.hypot(a.x-b.x,a.z-b.z),x=screen(a).x
    for(let i=0;i<30;i++){
      const input=orbit.steer({...neutral(),depth:1},g.state,0,true)
      g.step([input,neutral()]);update()
      assert.equal(orbit.yaw,yaw)
    }
    assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<gap-1.5)
    assert.ok(screen(a).x>x+.1)
  }
})
test('orbit frames both fighters from all quadrants and preserves camera-relative movement',()=>{
  const g=match(),orbit=new Orbit()
  const camera=new PerspectiveCamera(40,16/9,.08,70)
  orbit.start(0,false,false,false)
  for(let i=0;i<8;i++){
    orbit.rotate(Math.PI/4,0)
    for(let j=0;j<30;j++)orbit.update(camera,g.state,1/60,false,0,0,0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    for(const f of g.state.fighters)for(const y of [0,2.06]){
      const p=new Vector3(f.x,y,f.z).project(camera)
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<1)
    }
    const input=orbit.steer({...neutral(),depth:1},g.state,0)
    const v=camera.getWorldDirection(new Vector3())
    assert.ok(v.x*input.move+v.z*input.depth>.84)
  }
})
