// npm run build && npm run test:ui [-- <check|all> <dist>]. Exercises the built game and actual
// MediaPipe worker with a moving, local canvas stream (no webcam needed).
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { startServer } from '../server.mjs'

const photo=(await readFile(new URL('./fixtures/pose.jpg',import.meta.url))).toString('base64')
await mkdir('artifacts',{recursive:true})
const server=await startServer({port:0,lanPort:0,interfaces:()=>['127.0.0.1'],certFile:'',keyFile:'',dist:process.argv[3]})
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
const errors=[]
const click=(p,name)=>p.locator(`[data-command="${name}"]:visible`).first().click()
const snap=(p,name)=>p.screenshot({path:`artifacts/check-${name}.jpg`,quality:87})
async function page(url=server.origin,viewport={width:1280,height:720}){
  // Software WebGL shares the CPU with the live pose worker. Keep the CSS
  // viewport and camera resolution intact while reducing raster work.
  const p=await browser.newPage({ignoreHTTPSErrors:true,viewport,deviceScaleFactor:.65})
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error'&&/Shader Error|GL_INVALID|Failed to fetch/.test(m.text()))errors.push(m.text())})
  p.setDefaultTimeout(30000)
  const u=new URL(url)
  u.search='stats'
  await p.goto(u.href)
  await p.waitForFunction(()=>window.kinetik&&document.querySelector('#boot').hidden)
  await p.addStyleTag({content:'#stats{display:none}'})
  return p
}
async function camera(p,seat=0,count=1) {
  await p.evaluate(async({photo,count})=>{
    const img=new Image()
    img.src='data:image/jpeg;base64,'+photo
    await img.decode()
    const c=document.createElement('canvas'),g=c.getContext('2d')
    // A shared camera is one 1280x720 frame holding two full-height people,
    // not two 16:9 feeds glued into 32:9. Small figures in a very wide frame
    // fall below the pose model's detection size.
    const shared=count>1
    c.width=shared?1280:960;c.height=shared?720:540
    const f=window.fixture={blank:false,dx:0,zoom:1,arm:1,right:1}
    const draw=()=>{
      g.fillRect(0,0,c.width,c.height)
      for(let i=0;i<count;i++){
        if(shared){
          // Seat 0 sits at raw x > .5 (mirror-left), matching the single feed.
          if(!i&&f.blank)continue
          g.drawImage(img,(1-i)*640,0,640,720)
          continue
        }
        if(!i&&f.blank)continue
        g.save()
        g.translate(480+(i?0:f.dx),270+(f.dy??0))
        g.scale(f.zoom,f.zoom)
        g.translate(-480,-270)
        if(f.view==='cropped')g.drawImage(img,160,100,680,305,0,0,960,540)
        else g.drawImage(img,0,0,960,540)
        if(f.view==='dim'||f.view==='glare'){
          const glow=g.createRadialGradient(640,110,5,640,110,500)
          glow.addColorStop(0,'#fff5d9f0')
          glow.addColorStop(1,'#ffffeb0a')
          g.fillStyle=f.view==='dim'?'#0809108c':glow
          g.fillRect(0,0,960,540)
        }
        if(f.arm!==1){
          g.drawImage(img,950,200,45,200,524,162,436,162)
          g.drawImage(img,546,200,454,200,524,162,436*f.arm,162)
        }
        if(f.right!==1){
          g.drawImage(img,40,262,160,110,215,212,207,89)
          g.drawImage(img,224,262,216,110,422-207*f.right,212,207*f.right,89)
        }
        g.restore()
      }
    }
    draw()
    setInterval(draw,33)
    navigator.mediaDevices.getUserMedia=async()=>c.captureStream(30)
  },{photo,count})
  await click(p,`camera${seat}`)
  await p.click('[data-studio="start"]')
  await p.waitForFunction(([seat,count])=>kinetik.cams.read(seat)?.status==='tracked'&&
    (count===1||kinetik.cams.read(1)?.status==='tracked'),[seat,count],{timeout:48000}).catch(async error=>{
      console.error(errors,await p.evaluate(i=>({
        mode:kinetik.mode,status:kinetik.cams.read(i)?.status,active:kinetik.cams.enabled(i),
        video:kinetik.cams.video(i)?.currentTime,panel:document.querySelector('#panel').innerText
      }),seat))
      throw error
    })
  const start=await p.evaluate(i=>kinetik.cams.video(i).currentTime,seat)
  if(await p.locator('.practice-row').count()){
    assert.equal(await p.locator('.practice-row').count(),count)
    assert.deepEqual(await p.locator('.practice-row').first().locator('span').allTextContents(),
      ['Left','Right','Closer','Retreat','Punch','Guard','Kick','Back kick'])
    if(await p.evaluate(()=>kinetik.mode==='roam')){
      await p.locator('#practice-speed').press('ArrowRight')
      assert.equal(await p.evaluate(()=>kinetik.options.sensitivity),1.05)
      await p.evaluate(()=>fixture.dx=-91)
      await p.waitForSelector('.practice-row span:nth-child(2).detected')
      await p.evaluate(()=>fixture.dx=91)
      await p.waitForSelector('.practice-row span:first-child.detected')
      await snap(p,'boxing-practice')
      assert.equal(await p.locator('.practice-row span:nth-child(5).detected').count(),0)
      await p.evaluate(()=>fixture.dx=0)
      await p.waitForFunction(()=>kinetik.cams.read(0).input.move===0)
      await p.click('[data-studio="center"]')
      await p.waitForFunction(()=>kinetik.cams.read(0)?.status==='tracked')
      assert.equal(await p.locator('.practice-row span:first-child.detected').count(),0)
    }
  }
  await p.click('[data-studio="done"]')
  await p.waitForFunction(([i,start])=>{
    const v=kinetik.cams.video(i)
    return v?.isConnected&&!v.paused&&v.currentTime>start+.2&&kinetik.cams.read(i)?.status==='tracked'
  },[seat,start])
}
// Start on alternate sides of the webcam. Keep Player 2 on the keyboard to
// isolate drift from physical contact, hit reactions and AI movement.
async function stationary(){
  const p=await page()
  await click(p,'boxing')
  await camera(p)
  await click(p,'local')
  const checkStill=async()=>{
    const check=await p.evaluate(async()=>{
      const k=kinetik,f=k.match.fighters[0]
      const {x,z}=f
      let peak=0,frames=0,commands=0,last=-1
      const elapsed=k.match.elapsed
      const begin=performance.now()
      while(performance.now()-begin<1300){
        await new Promise(requestAnimationFrame)
        const s=k.cams.read(0)
        peak=Math.max(peak,Math.hypot(f.x-x,f.z-z))
        if(s.input.move||s.input.depth||s.input.guard||s.input.jump||s.input.punch||s.input.roll||s.input.kick||s.input.backKick||s.input.fly||s.input.burst)commands++
        if(s.fresh&&s.captured!==last){last=s.captured;frames++}
      }
      return {x,z,peak,frames,commands,advanced:k.match.elapsed-elapsed}
    })
    assert.ok(check.frames>=4,`insufficient new camera observations: ${JSON.stringify(check)}`)
    assert.ok(check.advanced>.5,'bout was not actually running')
    assert.equal(check.commands,0,'standing still generated input')
    // Cannon's rotated floor adds floating point noise along Z (~1e-14 m).
    // Match the solver's position tolerance; inputs must remain exactly zero.
    assert.ok(check.peak<1e-9,`standing still moved a fighter ${check.peak} m`)
    return check
  }
  for(const side of [1,-1]){
    // Let the resized lobby receive fresh frames at the previous position.
    // A gap during the scene transition can correctly start a new calibration.
    const entered=await p.evaluate(()=>performance.now())
    await p.waitForFunction(t=>{
      const s=kinetik.cams.read(0)
      return s?.guide&&s.captured>t+450&&s.input.move===0&&s.input.depth===0
    },entered)
    await p.evaluate(side=>fixture.dx=side*67,side)
    await p.waitForFunction(side=>kinetik.cams.read(0).input.move*side<-.25,side,{timeout:6000}).catch(async error=>{
      console.error('Lobby step',side,await p.evaluate(()=>{
        const s=kinetik.cams.read(0)
        return {fixture,mode:kinetik.mode,screen:kinetik.screen,tracking:s?.pipeline,fps:s?.fps,
          input:s?.input,guide:s?.guide,hips:s?.landmarks?.slice(23,25),shoulders:s?.landmarks?.slice(11,13)}
      }))
      throw error
    })
    await click(p,'play')
    await p.waitForFunction(()=>kinetik.match?.phase==='intro'&&kinetik.match.elapsed>.16)
    // Settle into a slightly different stance during the countdown.
    await p.evaluate(side=>fixture.dx=side*35,side)
    await p.waitForFunction(()=>kinetik.match?.phase==='fight'&&!kinetik.waiting&&kinetik.cams.read(0)?.guide)
    const start=await checkStill()
    assert.ok(Math.hypot(start.x+1.35,start.z)<1e-9,'drifted before the first observation')
    await p.evaluate(side=>fixture.dx=-side*51,side)
    await p.waitForFunction(({x,side})=>
      (kinetik.match.fighters[0].x-x)*side>.32&&kinetik.cams.read(0).input.move*side>.3,{...start,side})
    await p.evaluate(side=>fixture.dx=side*35,side)
    await p.waitForFunction(()=>kinetik.cams.read(0).guide&&kinetik.cams.read(0).input.move===0&&
      kinetik.match.fighters[0].action==='idle')
    await checkStill()
    await p.evaluate(()=>fixture.blank=true)
    await freeze(p)
    await p.evaluate(side=>{fixture.dx=-side*26;fixture.blank=false},side)
    await p.waitForFunction(()=>!kinetik.waiting&&kinetik.cams.read(0)?.guide)
    await checkStill()
    await p.keyboard.press('Escape')
    await click(p,'exit')
  }
  // Auto-approach still needs a calibrated stance. A visible upper body
  // alone must never start the approach.
  await click(p,'settings')
  assert.equal(await p.isChecked('#approach'),false)
  await p.click('label:has(#approach)')
  await p.keyboard.press('Escape')
  await p.evaluate(()=>{
    const w=kinetik.cams.feeds[0].tracker.worker,handle=w.onmessage
    fixture.hideHips=true
    w.onmessage=e=>{
      const pose=e.data.poses?.[0]
      if(pose&&fixture.hideHips)pose.screen[23].visibility=pose.screen[24].visibility=.08
      handle.call(w,e)
    }
  })
  await p.waitForFunction(()=>kinetik.cams.read(0).gesture==='show hips')
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.match?.phase==='fight'&&!kinetik.waiting&&kinetik.cams.read(0).gesture==='show hips')
  const blocked=await checkStill()
  assert.ok(Math.abs(blocked.x+1.35)<1e-9,'Auto-approach moved without visible hips')
  await p.evaluate(()=>fixture.hideHips=false)
  await p.waitForFunction(x=>kinetik.cams.read(0).guide&&kinetik.match.fighters[0].x>x+.3,blocked.x)
  assert.equal(await p.evaluate(()=>kinetik.cams.read(0).input.move),0)
  await p.close()
  console.log('OK: stationary bouts, deliberate steps both ways, stops and recovery, Auto-approach requires opt-in and visible hips')
}
// Change the pixels before detection. These controlled variations check
// steering and recovery independently of any assumptions about the webcam.
async function framing(){
  const p=await page()
  await click(p,'boxing')
  await camera(p)
  for(const view of ['dim','glare','cropped','full']){
    await p.evaluate(()=>fixture.blank=true)
    await p.waitForFunction(()=>kinetik.cams.read(0)?.status==='lost')
    await p.evaluate(view=>{
      kinetik.cams.calibrate(0)
      fixture.view=view
      fixture.blank=false
    },view)
    await p.waitForFunction(()=>kinetik.cams.read(0)?.status==='tracked'&&kinetik.cams.read(0).fresh)
    const result=await p.evaluate(async()=>{
      const start=performance.now()
      let previous=-1,frames=0,guides=0
      while(performance.now()-start<2200 && frames<18){
        await new Promise(requestAnimationFrame)
        const s=kinetik.cams.read(0)
        if(!s?.fresh||s.captured===previous||s.status!=='tracked')continue
        previous=s.captured
        frames++
        if(s.guide)guides++
        const a=s.input
        if(a.move||a.depth||a.guard||a.punch||a.kick||a.backKick||a.fly||a.jump||a.roll||a.burst)
          return {frames,guides,unexpected:a}
      }
      return {frames,guides}
    })
    assert.ok(!result.unexpected&&result.frames>=5,`${view} camera: ${JSON.stringify(result)}`)
    if(view==='cropped')assert.equal(result.guides,0,'a cropped pelvis enabled steering')
    else assert.ok(result.guides>0,`no footwork after ${view} recovery`)
  }
  await p.close()
  console.log('OK: no movement or strikes with dim, bright, waist-up and restored photo streams')
}
async function freeze(p) {
  await p.waitForFunction(()=>kinetik.waiting)
  const state=()=>p.evaluate(()=>JSON.stringify(kinetik.match))
  const before=await state()
  await p.waitForTimeout(520)
  assert.equal(await state(),before,'tracking loss changed simulation state')
  assert.ok(await p.isVisible('#tracking-hold'))
}
async function practiceLayout(p,players){
  await p.evaluate(()=>document.fonts.ready)
  for(const [width,height] of [[1280,720],[390,844],[320,568],[844,390]]){
    await p.setViewportSize({width,height})
    const panel=p.locator('#panel')
    await panel.evaluate(el=>el.scrollTop=0)
    const info=await panel.evaluate(el=>{
      const rows=[...el.querySelectorAll('.practice-row')]
      return {
        rows:rows.length,overflow:Math.max(0,el.scrollWidth-el.clientWidth),
        clipped:[...el.querySelectorAll('.practice-row span,.practice-title,.practice-range,#feed-stats,#feed-label')]
          .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent),
      }
    })
    assert.deepEqual(info,{rows:players,overflow:0,clipped:[]},`Practice at ${width}px: ${JSON.stringify(info)}`)
    const name=`practice-${players}p-${width}`
    await snap(p,name)
    await p.locator('[data-studio="done"]').click({trial:true})
    await p.locator('[data-studio="center"]').click({trial:true})
    if(width<=390)await snap(p,`${name}-controls`)
  }
  await p.setViewportSize({width:1280,height:720})
}
// The photo provides a real stream and calibration. For the kick, transform
// its landmarks at the detector boundary; no controls or hit events are injected.
async function backKick(){
  const p=await page()
  await click(p,'boxing')
  await camera(p)
  await click(p,'camera0')
  await p.evaluate(()=>{
    const w=kinetik.cams.feeds[0].tracker.worker,handle=w.onmessage
    w.onmessage=event=>{
      const pose=event.data.poses?.[0]
      if(pose&&fixture.turn){
        const {screen,world}=pose
        for(const joints of [world,screen]){
          const axis=joints[23].x+joints[24].x
          for(const point of joints)point.x=axis-point.x
        }
        if(fixture.heel){
          screen[27].y-=.17
          world[27].z=world[23].z-.53
        }
      }
      handle.call(w,event)
    }
    fixture.turn=true
  })
  await p.waitForFunction(()=>kinetik.cams.read(0).observation?.world[11].x<0)
  await p.evaluate(()=>fixture.heel=true)
  await p.waitForSelector('.practice-row span:last-child.detected')
  assert.equal(await p.locator('.practice-row span:nth-child(7).detected').count(),0)
  await practiceLayout(p,1)
  await p.evaluate(()=>{fixture.turn=fixture.heel=false})
  await p.click('[data-studio="done"]')
  await click(p,'local')
  await p.waitForFunction(()=>kinetik.cams.read(0).observation?.world[11].x>0)
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.match?.phase==='fight'&&!kinetik.waiting&&kinetik.cams.read(0)?.guide)
  await p.evaluate(()=>{
    const k=kinetik,feedback=k.feedback.bind(k)
    window.strikes=[]
    k.feedback=e=>{
      if(e.type==='hit'||e.type==='swing')strikes.push(e)
      feedback(e)
    }
    fixture.turn=true
  })
  await p.waitForFunction(()=>kinetik.cams.read(0).observation?.world[11].x<0)
  for(const n of [1,2]){
    await p.evaluate(()=>{
      // Return to range after the previous hit's knockback.
      const [a,b]=kinetik.match.fighters
      a.x=-.75;b.x=.75
      fixture.heel=true
    })
    await p.waitForFunction(n=>strikes.filter(e=>e.type==='hit').length>=n,n,{timeout:6000}).catch(async err=>{
      console.error('Back kick',n,await p.evaluate(()=>{
        const sample=kinetik.cams.read(0)
        return {strikes,gesture:sample.gesture,tracking:sample.pipeline,
          positions:kinetik.match.fighters.map(({x,z,hp,action})=>({x,z,hp,action}))}
      }))
      throw err
    })
    await p.waitForFunction(()=>kinetik.match.fighters[0].action==='idle')
    const result=await p.evaluate(()=>{
      const [a,b]=kinetik.match.fighters
      return {events:strikes.map(e=>[e.type,e.attack]),hp:b.hp,limb:a.limb,flip:kinetik.cams.read(0).body.flip}
    })
    const events=Array.from({length:n},()=>[['swing','back'],['hit','back']]).flat()
    assert.deepEqual(result,{events,hp:100-21*n,limb:0,flip:0})
    const plant=await p.evaluate(()=>{fixture.heel=false;return performance.now()})
    await p.waitForFunction(t=>kinetik.cams.read(0).captured>t+550,plant)
  }
  await p.close()
  console.log('OK: back kick in camera practice and combat, two separate drives, exactly 21 damage each')
}
async function motion(){
  const p=await page()
  await click(p,'boxing')
  await click(p,'roam')
  await camera(p)
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.stage.orbit.front&&kinetik.stage.actors[0].weight>.95)
  await p.waitForFunction(()=>kinetik.stage.actors[0].limbs.some(l=>Math.abs(l.ankle.y+kinetik.stage.actors[0].root.position.y-.113)<.05))
  await snap(p,'mirror')
  assert.equal(await p.locator('#trackers canvas:visible').count(),1)
  await p.keyboard.press('v')
  await p.evaluate(()=>{fixture.arm=.42})
  await p.waitForFunction(()=>kinetik.cams.read(0).landmarks?.[15].x<.64)
  await p.waitForTimeout(520)
  await p.evaluate(()=>fixture.arm=1)
  await p.waitForFunction(()=>kinetik.match.fighters[0].action==='punch',{},{timeout:3500})
  assert.equal(await p.evaluate(()=>kinetik.match.fighters[0].limb),0)
  await p.keyboard.press('v')
  await p.waitForFunction(()=>kinetik.stage.orbit.front)
  await p.evaluate(()=>fixture.dx=-122)
  await p.waitForFunction(()=>kinetik.cams.read(0).input.move>.45&&Math.abs(kinetik.stage.actors[0].body.position.z)>.08)
  assert.equal(await p.evaluate(()=>kinetik.match.fighters[0].x),0)
  await p.keyboard.press('v')
  await p.waitForFunction(()=>Math.hypot(kinetik.match.fighters[0].x,kinetik.match.fighters[0].z)>.48)
  await p.evaluate(()=>{fixture.dx=0;fixture.zoom=1.15})
  await p.waitForFunction(()=>kinetik.cams.read(0).input.depth>.16)
  await p.evaluate(()=>fixture.zoom=.82)
  await p.waitForFunction(()=>kinetik.cams.read(0).input.depth<-.2)
  await p.evaluate(()=>fixture.zoom=1)
  await p.waitForFunction(()=>kinetik.cams.read(0).input.depth===0)
  await p.keyboard.press('Escape');await click(p,'exit')
  await click(p,'ai');await click(p,'play')
  await p.waitForFunction(()=>kinetik.match?.phase==='fight'&&kinetik.match.elapsed>.6)
  await snap(p,'match')
  await p.waitForSelector('#bout-cue[data-state="danger"]:visible')
  await snap(p,'incoming')
  await p.keyboard.press('v')
  await p.waitForFunction(()=>kinetik.stage.orbit.firstPerson&&kinetik.stage.camera.fov>=72)
  await snap(p,'boxing-pov-camera')
  await p.keyboard.press('c')
  await p.waitForFunction(()=>!kinetik.stage.orbit.firstPerson)
  await p.waitForFunction(()=>!kinetik.waiting&&!!kinetik.cams.read(0)?.guide)
  const start=await p.evaluate(()=>{
    const k=kinetik
    // Hold the CPU still to isolate actual movement from knockback.
    k.combat.cpu.step=()=>({...k.cams.read(0).input,move:0,depth:0,guard:false,assist:false})
    const a=k.match.fighters[0], yaw=k.stage.orbit.yaw
    fixture.dx=-95
    return {x:a.x,z:a.z,yaw}
  })
  await p.waitForFunction(({x,z,yaw})=>{
    const a=kinetik.match.fighters[0]
    return (a.x-x)*Math.cos(yaw)-(a.z-z)*Math.sin(yaw)>.48
  },start).catch(async error=>{
    console.error('Sidestep',start,await p.evaluate(()=>{
      const s=kinetik.cams.read(0)
      return {fighter:kinetik.match.fighters[0],waiting:kinetik.waiting,
        yaw:kinetik.stage.orbit.yaw,input:s.input,status:s.status,guide:s.guide,
        fps:s.fps,pipeline:s.pipeline,recovery:s.recovery}
    }))
    throw error
  })
  await snap(p,'boxing-step')
  await p.evaluate(()=>fixture.dx=0)
  await p.waitForFunction(()=>kinetik.cams.read(0).input.move===0)
  await p.waitForFunction(()=>kinetik.match.elapsed>2)
  assert.equal(await p.evaluate(()=>kinetik.stage.orbit.yaw),start.yaw)
  await p.evaluate(()=>fixture.blank=true)
  await freeze(p)
  await p.evaluate(()=>fixture.blank=false)
  await p.waitForFunction(()=>!kinetik.waiting&&kinetik.cams.read(0)?.status==='tracked')
  await p.keyboard.press('t')
  await p.waitForFunction(()=>kinetik.waiting)
  await p.waitForFunction(()=>!kinetik.waiting)
  await click(p,'reconnect')
  await p.waitForFunction(()=>!!document.querySelector('#lens canvas')?.width)
  await p.click('[data-studio="done"]');await click(p,'resume')
  await p.waitForFunction(()=>kinetik.stage.mode==='fight'&&!kinetik.paused&&kinetik.cams.read(0)?.fps>0)
  await p.mouse.move(300,250);await p.mouse.down()
  await p.mouse.move(720,300,{steps:5});await p.mouse.up()
  await p.waitForFunction(()=>kinetik.stage.orbit.manual)
  await p.keyboard.press('c')
  assert.equal(await p.evaluate(()=>kinetik.stage.orbit.manual),false)
  await p.close()
  console.log('OK: camera handoff, feet, hips, mirror, tracked punch, 3D motion, AI hold/recovery, recenter, setup and orbit')
}
async function shared(){
  const p=await page()
  await click(p,'boxing')
  await click(p,'local')
  await camera(p,0,2)
  await p.evaluate(()=>{
    const cams=kinetik.cams, sample=cams.sample.bind(cams)
    window.unexpected=[]
    cams.sample=(...args)=>{
      const samples=sample(...args)
      samples.forEach((s,i)=>{
        if(!s?.fresh)return
        const {move,depth,guard,punch,kick,backKick,jump,fly,roll,burst}=s.input
        if((move||depth||guard||punch||kick||backKick||jump||fly||roll||burst)&&unexpected.length<3)
          unexpected.push({seat:i,input:s.input,captured:s.captured,status:s.status})
      })
      return samples
    }
  })
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.match?.phase==='fight')
  assert.equal(await p.locator('.capture-source').count(),1)
  assert.equal(await p.locator('#trackers canvas:visible').count(),1)
  await p.evaluate(()=>fixture.blank=true)
  await freeze(p)
  await p.waitForFunction(()=>kinetik.cams.read(1).status==='tracked'&&kinetik.cams.read(0).status==='lost'&&kinetik.waiting)
  await p.evaluate(()=>fixture.blank=false)
  await p.waitForFunction(()=>!kinetik.waiting)
  await snap(p,'shared')
  await click(p,'reconnect')
  await p.waitForSelector('.practice-row')
  await practiceLayout(p,2)
  assert.deepEqual(await p.evaluate(()=>unexpected),[],'both stationary players must remain neutral')
  await p.close()
  console.log('OK: two tracked fighters on one feed, independent dropout and recovery')
}
async function lan(){
  const host=await page()
  await click(host,'boxing')
  await click(host,'lan');await click(host,'host')
  await host.waitForSelector('#invite-link')
  const guest=await page(await host.inputValue('#invite-link'),{width:900,height:600})
  await guest.click('#join-form button')
  for(const p of [host,guest]){
    await p.waitForFunction(()=>kinetik.net.peer)
    await p.click('#panel .primary[data-command="close"]')
  }
  await camera(guest,1)
  await click(guest,'play');await click(host,'play')
  await host.waitForFunction(()=>kinetik.match?.phase==='fight'&&kinetik.faces[1]?.joints.length===33)
  await guest.keyboard.down('d')
  await host.waitForFunction(()=>kinetik.match.fighters[1].z<-.55)
  await guest.keyboard.up('d')
  await guest.waitForFunction(()=>kinetik.match.fighters[1].z<-.55)
  await guest.evaluate(()=>fixture.blank=true)
  await freeze(host)
  await guest.evaluate(()=>fixture.blank=false)
  await host.waitForFunction(()=>!kinetik.waiting)
  await guest.keyboard.press('Escape')
  await host.waitForFunction(()=>kinetik.paused)
  await click(guest,'resume')
  await host.waitForFunction(()=>!kinetik.paused)
  await host.keyboard.press('Escape');await click(host,'exit')
  await guest.waitForFunction(()=>kinetik.screen==='lobby')
  await guest.close();await host.close()
  console.log('OK: HTTP host + HTTPS guest, joint transfer, guest movement, tracking hold, pause and return')
}
async function chase(){
  const host=await page()
  await click(host,'cricket')
  await click(host,'rules')
  await host.fill('[name=overs]','2')
  await host.fill('[name=target]','7')
  await host.click('#chase-rules .primary')
  await click(host,'coop')
  await click(host,'host')
  await host.waitForSelector('#invite-link')
  const guest=await page(await host.inputValue('#invite-link'),{width:900,height:600})
  await guest.click('#join-form button')
  for(const p of [host,guest]){
    await p.waitForFunction(()=>kinetik.net.peer&&kinetik.cricket.coop&&kinetik.cricket.rules.target===7)
    await p.click('#panel [data-command=close]')
  }
  await click(guest,'play')
  await click(host,'play')
  await guest.waitForFunction(()=>kinetik.cricket.game?.walkIn&&kinetik.cricket.spectator)
  await host.keyboard.press('Escape')
  await guest.waitForFunction(()=>kinetik.paused)
  await click(host,'resume')
  for(const [i,p] of [host,guest].entries()){
    await p.waitForFunction(i=>kinetik.cricket.game.index===i&&!kinetik.cricket.spectator,i)
    await p.evaluate(async()=>{
      const g=kinetik.cricket.game
      while(g.error<-.03)await new Promise(requestAnimationFrame)
      document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}))
    })
    await p.waitForFunction(()=>kinetik.cricket.game.reviewing)
    await p.evaluate(async()=>{
      const g=kinetik.cricket.game
      if(g.result.runs===6){
        while(!g.replay)await new Promise(requestAnimationFrame)
        kinetik.cricket.press(performance.now())
      }
    })
  }
  for(const p of [host,guest])await p.waitForSelector('.cricket-result')
  const score=p=>p.evaluate(()=>({runs:kinetik.cricket.game.runs,shots:kinetik.cricket.game.shots,balls:kinetik.cricket.game.balls.length}))
  const result=await score(host)
  assert.deepEqual(await score(guest),result)
  assert.equal(result.balls,12)
  assert.ok(result.runs>=7&&result.shots.length===2)
  await click(host,'exit')
  await guest.waitForFunction(()=>kinetik.screen==='lobby')
  await guest.close();await host.close()
  console.log('OK: LAN cricket, two overs, alternate batters, pause, common target and identical scores')
}
async function cricket(){
  const p=await page()
  // Verify the decoded Gemini clip is sent to Web Audio without using an API key.
  await p.route('**/api/commentary',route=>route.fulfill({json:{opening:['Aaj ka match!']}}))
  await p.route('**/api/commentary/opening',route=>route.fulfill({
    contentType:'application/octet-stream',body:Buffer.alloc(144000)
  }))
  await click(p,'cricket')
  await p.waitForFunction(()=>kinetik.stage.pitch?.root.visible)
  assert.ok(!await p.isVisible('.modes'))
  assert.equal(await p.innerText('#play span'),'START BATTING')
  await p.waitForFunction(()=>kinetik.sound.clips.size===4)
  await snap(p,'cricket-lobby')
  await click(p,'controls')
  assert.ok(await p.isVisible('.bat-instructions'))
  await click(p,'close')
  await click(p,'both-grip')
  await click(p,'third-view')
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.cricket.game?.walkIn&&kinetik.cricket.game.time>-4.3)
  assert.equal(await p.evaluate(()=>kinetik.commentary.voice?.buffer.sampleRate),24000)
  assert.equal(await p.textContent('.commentary'),'Aaj ka match!')
  assert.ok(await p.isVisible('.commentary'))
  await snap(p,'cricket-walk')
  await p.waitForFunction(()=>kinetik.cricket.game?.time<0&&kinetik.stage.actors[0].root.visible&&!!kinetik.stage.pitch.ball.visible)
  await snap(p,'cricket-third')
  await p.keyboard.press('c')
  await p.waitForFunction(()=>kinetik.stage.pitch.bat.gloves.visible&&kinetik.stage.pitch.bat.gloves.children[1].visible)
  await p.keyboard.press('Escape')
  await click(p,'restart')
  const speeds=await p.evaluate(()=>kinetik.cricket.game.balls.map(b=>b.speed))
  assert.equal(new Set(speeds).size,6)
  await p.keyboard.press('Space')
  await p.waitForSelector('.pace:visible')
  await snap(p,'cricket-first')
  assert.ok(await p.isVisible('.field-map canvas'))
  await p.evaluate(()=>{
    const g=kinetik.cricket.game
    g.step(g.delivery.target-g.time,{power:1,aim:.5,delay:0})
    g.step(.13)
  })
  await p.waitForSelector('[data-command=skip-six]:visible')
  await snap(p,'cricket-replay')
  await click(p,'skip-six')
  await p.waitForFunction(()=>kinetik.cricket.game.index===1)
  await p.evaluate(()=>{
    const g=kinetik.cricket.game
    g.step(g.delivery.target-g.time-.15,{power:1,aim:0,delay:0})
    g.step(g.contactDelay+.01)
  })
  await p.waitForSelector('.shot-call:visible')
  assert.equal(await p.innerText('.shot-call strong'),'CAUGHT!')
  assert.ok(await p.isVisible('.commentary'))
  await snap(p,'cricket-catch')
  await p.waitForFunction(()=>kinetik.cricket.game.index===2)
  await p.evaluate(()=>{
    const g=kinetik.cricket.game
    g.step(g.delivery.target-g.time-.11,{power:1,aim:1.9,delay:0})
    g.step(g.contactDelay+.85)
  })
  await p.waitForFunction(()=>kinetik.cricket.game.running)
  await snap(p,'cricket-run')
  await click(p,'skip-six')
  await p.waitForFunction(()=>kinetik.cricket.game.index===3)
  await p.keyboard.press('Escape')
  await click(p,'settings')
  await p.locator('label:has(#runScenes)').click()
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('kinetik-options')).runScenes),false)
  await p.click('#panel [data-command=close]')
  await click(p,'restart')
  // Use the real keyboard and pointer handlers. Follow the visible timing window
  // in the browser so time spent on the Playwright connection cannot affect hits.
  const result=await p.evaluate(async()=>{
    const c=kinetik.cricket, g=c.game, audio=kinetik.sound
    const cues=[],starts=[]
    const cue=audio.cricket.bind(audio)
    audio.cricket=event=>{
      cues.push(event)
      cue(event)
      starts.push(audio.voices.size)
    }
    let last=-1
    while(!g.finished){
      await new Promise(requestAnimationFrame)
      if(g.reviewing||g.index===last||g.index===5||g.error<-.126)continue
      last=g.index
      if(last%2) document.querySelector('#cricket').dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true}))
      else document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}))
    }
    return {shots:g.shots,score:g.runs,cues,starts}
  })
  assert.equal(result.shots.length,6)
  assert.ok(result.shots.slice(0,5).every(s=>s.distance>0),JSON.stringify(result))
  assert.equal(result.shots[5].timing,'No swing')
  assert.equal(result.cues.filter(c=>c==='bounce').length,6)
  assert.equal(result.cues.filter(c=>c==='wicket').length,1+result.shots.filter(s=>s.field?.caught).length)
  assert.ok(result.starts.every((n,i)=>result.cues[i]==='stride'||n>0),'recorded effects must start')
  assert.ok(await p.isVisible('.cricket-result'))
  assert.equal(await p.locator('.cricket-result .balls i').count(),6)
  assert.equal(await p.evaluate(()=>Number(localStorage.getItem('kinetik-cricket-best'))),result.score)
  await snap(p,'cricket-result')
  await click(p,'restart')
  await p.keyboard.press('Escape')
  await click(p,'exit')
  await click(p,'right-grip')
  await camera(p)
  await p.waitForFunction(()=>kinetik.cricket.bat.ready)
  await p.evaluate(()=>fixture.arm=.4)
  await p.waitForFunction(()=>kinetik.cams.read(0).landmarks?.[15].x<.64)
  assert.ok(await p.evaluate(()=>kinetik.cricket.previewStroke>.4),'moving only the left arm triggered the right bat')
  await p.evaluate(()=>fixture.arm=1)
  await p.waitForFunction(()=>kinetik.cams.read(0).landmarks?.[15].x>.69)
  await p.evaluate(()=>fixture.right=.4)
  await p.waitForFunction(()=>kinetik.cricket.previewStroke<.37,null,{timeout:5500})
  await p.evaluate(()=>fixture.right=1)
  await p.waitForFunction(()=>kinetik.cams.read(0).landmarks?.[16].x<.33&&kinetik.cricket.previewStroke>.5)
  await click(p,'play')
  await p.waitForSelector('.bat-feed canvas',{state:'visible'})
  await p.waitForFunction(()=>kinetik.cricket.bat.ready&&!kinetik.cricket.waiting)
  await p.waitForFunction(()=>kinetik.stage.pitch.bat.display.scale.x===-1)
  await p.keyboard.press('h')
  await p.waitForFunction(()=>kinetik.stage.pitch.bat.display.scale.x===1)
  await p.keyboard.press('h')
  assert.ok(!await p.evaluate(()=>kinetik.stage.pitch.bat.gloves.children[1].visible))
  // The bat is dropped and picked up on purpose, with no fist or palm gesture.
  await p.keyboard.press('g')
  await p.waitForFunction(()=>!kinetik.cricket.holding)
  await p.waitForFunction(()=>kinetik.cricket.handle.dropped.resting)
  await p.waitForFunction(()=>kinetik.cricket.waiting)
  await p.keyboard.press('g')
  await p.waitForFunction(()=>kinetik.cricket.holding)
  await p.waitForFunction(()=>!kinetik.cricket.waiting)
  await p.evaluate(()=>fixture.blank=true)
  await p.waitForFunction(()=>kinetik.cricket.waiting)
  const paused=await p.evaluate(()=>kinetik.cricket.game.time)
  await p.keyboard.press('Space')
  await snap(p,'cricket-tracking')
  assert.equal(await p.evaluate(()=>kinetik.cricket.game.time),paused)
  await p.evaluate(()=>fixture.blank=false)
  await p.waitForFunction(()=>!kinetik.cricket.waiting&&kinetik.cricket.game.time<0)
  // Hide only the right wrist at the detector boundary. The shoulders,
  // hips, opposite hand and the video keep moving through the real pipeline.
  await p.evaluate(()=>{
    const w=kinetik.cams.feeds[0].tracker.worker, handle=w.onmessage
    fixture.hideWrist=true
    fixture.ball=kinetik.cricket.game.delivery
    w.onmessage=event=>{
      const pose=event.data.poses?.[0]
      if(pose&&fixture.hideWrist)pose.screen[16].visibility=.06
      handle.call(w,event)
    }
  })
  await p.waitForFunction(()=>kinetik.cricket.bat.missingWrist)
  assert.ok(await p.evaluate(()=>!kinetik.cricket.waiting&&kinetik.cams.read(0).status==='tracked'),
    'a single hidden wrist frame should not pause a delivery')
  await p.waitForSelector('.bat-wait:visible')
  assert.equal(await p.locator('.bat-wait strong').textContent(),'Show your right wrist')
  await p.evaluate(()=>fixture.hideWrist=false)
  await p.waitForFunction(()=>kinetik.cricket.bat.ready&&!kinetik.cricket.waiting)
  assert.ok(await p.evaluate(()=>{
    const g=kinetik.cricket.game
    return g.delivery===fixture.ball&&g.time<0&&!g.swung&&!g.shots.length
  }),'recovering a wrist should retain the same unscored ball')
  await p.waitForFunction(()=>kinetik.cricket.game.time>0)
  await p.keyboard.press('Space')
  await p.waitForFunction(()=>{
    if(kinetik.cricket.game.error<=-.16)return false
    if(kinetik.cricket.game.swung)throw Error('manual key overrode camera')
    fixture.right=.36
    return true
  })
  await p.waitForFunction(()=>kinetik.cricket.game.shots.length===1)
  const shot=await p.evaluate(()=>kinetik.cricket.game.shots[0])
  assert.ok(shot.distance>0,`camera stroke was ${shot.timing}`)
  await snap(p,'cricket-live')
  await click(p,'camera0')
  await p.waitForFunction(()=>!!document.querySelector('#lens canvas')?.width)
  await snap(p,'cricket-setup')
  assert.ok(await p.isVisible('.studio-grip'))
  await p.click('.studio-grip')
  await p.waitForFunction(()=>!kinetik.cricket.holding)
  await p.waitForFunction(()=>kinetik.cricket.handle.dropped.resting)
  await p.click('.studio-grip')
  await p.waitForFunction(()=>kinetik.cricket.holding)
  await p.click('[data-studio="done"]')
  await click(p,'resume')
  await p.waitForFunction(()=>!kinetik.paused&&kinetik.stage.pitch.root.visible&&kinetik.cricket.game.shots[0].distance>0)
  await p.keyboard.press('Escape');await click(p,'exit')
  await click(p,'boxing')
  await p.waitForFunction(()=>!kinetik.stage.pitch.root.visible&&kinetik.stage.actors[1].root.visible)
  await click(p,'ai');await click(p,'play')
  await p.waitForFunction(()=>kinetik.match?.phase==='fight')
  assert.equal(await p.locator('#cricket:visible').count(),0)
  assert.ok(await p.isVisible('#trackers canvas'))
  assert.equal(await p.evaluate(()=>kinetik.stage.actors[0].limbs[1].fore.scale.y),1)
  await p.close()
  console.log(`OK: Cricket: ${result.score} runs, six deliveries, recorded effects, camera hit for ${shot.runs}, wrist-only bat mapping, drop/pick-up, recovery, both views, grips, restart and Boxing handoff`)
}
async function running(){
  const p=await page()
  await click(p,'running')
  await p.waitForFunction(()=>kinetik.stage.farm)
  await snap(p,'run-menu')
  await p.setViewportSize({width:390,height:844})
  await snap(p,'run-mobile')
  await p.setViewportSize({width:1280,height:720})
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.run.distance>23)
  await snap(p,'run-hen')
  await p.waitForSelector('.result-modal')
  await click(p,'restart')
  await p.keyboard.press('ArrowRight')
  await p.waitForFunction(()=>kinetik.run.distance>54)
  await p.keyboard.press('Space')
  await p.waitForFunction(()=>kinetik.run.distance>80)
  await p.keyboard.press('ArrowDown')
  await p.waitForFunction(()=>kinetik.run.distance>87)
  await p.keyboard.press('Escape')
  await click(p,'exit')
  await camera(p)
  await click(p,'play')
  await p.waitForSelector('.aligning .lane-guide .active')
  await p.waitForSelector('.aligning .jump-zone:visible')
  assert.equal(await p.locator('.aligning .lane-guide span').count(),3)
  assert.equal(await p.evaluate(()=>kinetik.run.distance),0)
  await snap(p,'run-align')
  await p.evaluate(()=>{fixture.dy=-26})
  await p.waitForSelector('.aligning .jump-zone.cleared')
  await p.evaluate(()=>{fixture.dy=0})
  await p.waitForFunction(()=>kinetik.run.distance>0)
  // A modest lift must clear a real hurdle, not just flash the HUD.
  await p.evaluate(()=>{
    kinetik.run.obstacles=[{lane:0,kind:'jump',at:kinetik.run.distance+8}]
    fixture.dy=-24
  })
  await p.waitForFunction(()=>kinetik.run.height>.2)
  await p.waitForFunction(()=>kinetik.run.distance>kinetik.run.obstacles[0].at+.4)
  await snap(p,'run-hop')
  await p.evaluate(()=>{fixture.dy=0})
  await p.waitForFunction(()=>!kinetik.run.air)
  assert.equal(await p.evaluate(()=>kinetik.run.hit),null)
  await p.evaluate(()=>{fixture.dy=65})
  await p.waitForFunction(()=>kinetik.run.slide>0)
  const duckStart=await p.evaluate(()=>kinetik.run.distance)
  await p.waitForFunction(start=>kinetik.run.distance>start+17,duckStart)
  assert.ok(await p.evaluate(()=>kinetik.run.slide>0))
  await p.evaluate(()=>{fixture.dy=0})
  await p.waitForFunction(()=>!kinetik.run.slide)
  await p.evaluate(()=>{fixture.dx=211})
  await p.waitForFunction(()=>kinetik.run.lane===-1)
  await snap(p,'run-feed')
  await p.evaluate(()=>{fixture.dx=-211})
  await p.waitForFunction(()=>kinetik.run.lane===1)
  await p.evaluate(()=>{fixture.blank=true})
  await p.waitForFunction(()=>kinetik.run.lost)
  await p.evaluate(()=>{fixture.blank=false;fixture.dx=0})
  await p.waitForFunction(()=>!kinetik.run.lost&&kinetik.run.lane===0)
  await p.keyboard.press('Escape')
  await click(p,'exit')
  await click(p,'cricket')
  await click(p,'boxing')
  assert.ok(await p.isVisible('.modes'))
  await p.close()
  console.log('OK: Running, chicken collision, restart, dodge, jump, duck, camera lanes, dropout and recovery')
}
async function perspective(){
  const p=await page()
  await click(p,'boxing')
  await click(p,'settings')
  await p.click('label:has(#firstPerson)')
  await p.keyboard.press('Escape')
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.match.phase==='fight'&&kinetik.stage.orbit.firstPerson)
  await p.waitForFunction(()=>kinetik.match.elapsed>.65)
  await snap(p,'boxing-pov')
  await p.keyboard.down('Shift')
  await p.waitForFunction(()=>kinetik.match.fighters[0].action==='guard')
  await snap(p,'boxing-guard')
  await p.keyboard.up('Shift')
  await p.setViewportSize({width:390,height:844})
  await snap(p,'boxing-pov-phone')
  await click(p,'perspective')
  await p.waitForFunction(()=>!kinetik.stage.orbit.firstPerson&&kinetik.stage.camera.fov<60)
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('kinetik-options')).firstPerson),false)
  await p.close()
  console.log('OK: Boxing first-person preference, guard, phone and third-person return')
}
async function boxingAudio(){
  const p=await page()
  await click(p,'boxing')
  await p.waitForFunction(()=>['swing','punch','kick','block','land','bell'].every(n=>kinetik.sound.boxing.has(n)))
  await click(p,'settings')
  await p.click('label:has(#muted)')
  assert.ok(await p.isEnabled('#sensitivity'))
  await p.locator('#sensitivity').press('ArrowRight')
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('kinetik-options')).sensitivity),1.05)
  await click(p,'defaults')
  assert.equal(await p.inputValue('#sensitivity'),'100')
  await p.keyboard.press('Escape')
  await click(p,'play')
  await p.waitForFunction(()=>kinetik.match.phase==='fight')
  await p.evaluate(()=>{
    const s=kinetik.sound
    const check=(value,msg)=>{if(!value)throw Error(msg)}
    check([...s.activeBoxing].some(a=>a.buffer===s.boxing.get('bell')),'Missing opening bell')
    for(const [type,attack,name] of [['swing','punch','swing'],['hit','punch','punch'],['hit','fly','kick'],['block','kick','block'],['land',undefined,'land']]){
      s.event({seat:0,type,attack})
      check([...s.activeBoxing].some(a=>a.buffer===s.boxing.get(name)),name)
    }
    // Use an existing buffer to exercise speech lifecycle without an API key.
    s.boxing.set('ko',s.boxing.get('bell'))
    s.event({type:'ko',seat:1})
    check(s.referee,'No referee')
    s.set(.3,.7,true)
    check(!s.referee&&!s.activeBoxing.size,'Mute left audio active')
    s.set(.3,.7,false)
    s.event({seat:0,type:'fight'})
    kinetik.pause(true,false)
    check(!s.activeBoxing.size,'Pause left audio active')
    kinetik.waiting=true
    kinetik.pause(false,false)
    check(s.mode==='pause','Tracking hold resumed audio')
    kinetik.waiting=false
    kinetik.hud.resetScores()
    kinetik.feedback({type:'block',seat:1,attack:'kick',damage:0,technique:'perfect'})
    check(document.querySelector('.side-0 .combo').textContent.includes('Perfect'),'Wrong guard side')
    kinetik.feedback({type:'swing',seat:0,attack:'punch'})
    kinetik.feedback({type:'hit',seat:0,attack:'punch',damage:14,technique:'counter'})
    kinetik.match.phase='over'
    kinetik.match.winner=0
    kinetik.match.fighters[0].wins=2
    kinetik.screen='result'
    kinetik.open('result')
  })
  assert.deepEqual(await p.locator('.scorecard tbody td:first-child').allTextContents(),['1 / 1','14','1','1','1'])
  await click(p,'restart')
  assert.equal(await p.evaluate(()=>kinetik.hud.scores[0].damage),0)
  await p.close()
  console.log('OK: Boxing clips, referee lifecycle, mute, pause and tracking hold')
}
async function menus(){
  const p=await page()
  await p.evaluate(()=>document.fonts.ready)
  await p.waitForFunction(()=>[...document.querySelectorAll('.game-cover img')].every(img=>img.naturalWidth))
  await snap(p,'games')
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Enter')
  await p.waitForSelector('#lobby.batting:not(.picking)')
  await p.keyboard.press('Escape')
  await click(p,'camera0')
  await p.waitForSelector('#panel.studio-modal')
  await p.keyboard.press('Escape')
  assert.ok(await p.isVisible('.game-picker'))
  await click(p,'guide')
  assert.equal(await p.locator('.guide-games section').count(),3)
  await p.keyboard.press('Escape')
  await click(p,'settings')
  await p.locator('#panel').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
  await snap(p,'settings')
  assert.equal(await p.locator('#touch,#commentary,#runPrompts').count(),0)
  await p.click('label:has(#muted)')
  assert.ok(await p.isDisabled('#music'))
  await click(p,'defaults')
  assert.ok(await p.isEnabled('#music'))
  assert.equal(await p.inputValue('#music'),'38')
  await p.keyboard.press('Escape')
  await click(p,'running')
  await click(p,'settings')
  await p.click('label:has(#laneLabel)')
  await p.keyboard.press('Escape')
  await click(p,'games')
  await click(p,'settings')
  await click(p,'defaults')
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('kinetik-options')).laneLabel),false)
  await p.keyboard.press('Escape')
  for(const [width,height] of [[1280,720],[375,812],[844,390],[360,640],[1024,768],[320,568],[768,1024],[2560,1080]]){
    await p.setViewportSize({width,height})
    if(width===375||height===390)await snap(p,`games-${width}`)
    for(const game of ['boxing','cricket','running']){
      await click(p,game)
      await p.waitForSelector('#play:visible')
      if(width===320||height===390){
        await click(p,'settings')
        const key={boxing:'touch',running:'runPrompts',cricket:'commentary'}[game]
        assert.ok(await p.isVisible('#'+key))
        await p.locator('#calm').scrollIntoViewIfNeeded()
        await p.locator('#calm').click({trial:true})
        await snap(p,`prefs-${game}-${width}`)
        await p.keyboard.press('Escape')
      }
      if(width!==1024)await snap(p,`setup-${game}-${width}`)
      const blocked=await p.evaluate(()=>Array.from(document.querySelectorAll('#lobby button'))
        .filter(b=>b.offsetWidth&&!b.disabled).filter(b=>{
          const r=b.getBoundingClientRect()
          return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }).map(b=>b.dataset.command))
      assert.deepEqual(blocked,[],`${game} ${width}: ${blocked}`)
      await click(p,'games')
    }
  }
  await p.close()
  console.log('OK: game picker, keyboard, settings and three setup screens at eight viewport sizes')
}
try {
  const checks=[menus,perspective,boxingAudio,lan,motion,stationary,framing,backKick,shared,cricket,chase,running]
  const selected=process.argv[2]||'all'
  const run=checks.filter(check=>selected==='all'||selected===check.name)
  assert.ok(run.length,`Unknown UI check: ${selected}`)
  for(const check of run)await check()
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  await server.close()
}
