// Render repeatable stills from the built game without starting a webcam.
// node tests/running-views.mjs [dist]
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { startServer } from '../server.mjs'

const server=await startServer({port:0,dist:process.argv[2]})
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
const errors=[]
try {
  await mkdir('artifacts',{recursive:true})
  const page=await browser.newPage({viewport:{width:1440,height:810}})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error'&&/Shader Error|GL_INVALID|Failed to fetch/.test(m.text()))errors.push(m.text())})
  await page.goto(server.origin+'/?stats#running')
  await page.waitForFunction(()=>window.kinetik?.stage.farm&&document.querySelector('#boot').hidden)
  await page.addStyleTag({content:'#stats{display:none}'})
  await page.evaluate(async()=>{
    await document.fonts.ready
    kinetik.stage.renderer.setAnimationLoop(null)
  })
  async function shot(name,distance,aspect='wide',lane=0,air=0,slide=false){
    const phone=aspect==='phone'
    await page.setViewportSize(phone?{width:390,height:844}:{width:1440,height:810})
    const info=await page.evaluate(async({distance,lane,air,slide})=>{
      const k=kinetik,s=k.stage
      const menu=distance===null
      if(!menu&&k.screen==='lobby')k.play()
      await new Promise(requestAnimationFrame)
      s.resize()
      const g=k.run
      if(!menu){
        g.distance=distance
        g.lane=g.x=lane
        g.air=air
        g.tapSlide=slide?.35:0
        k.runHUD.draw(g,k.cams,[null,null],k.profiles)
      }
      const state=JSON.stringify(g)
      s.time=menu?1.32:distance/10
      s.render(0,null,[null,null],undefined,g,menu)
      const invalid=[]
      s.farm.scene.traverse(o=>{
        if(o.isInstancedMesh&&o.count>o.instanceMatrix.count)invalid.push(o.name)
        if(!o.matrixWorld.elements.every(Number.isFinite))invalid.push(o.name)
        if(o.material?.map&&o.material.map.colorSpace!=='srgb')invalid.push(o.name)
      })
      const {calls,triangles}=s.renderer.info.render
      return {calls,triangles,invalid,changed:JSON.stringify(g)!==state,textures:s.renderer.info.memory.textures}
    },{distance,lane,air,slide})
    assert.deepEqual(info.invalid,[])
    assert.equal(info.changed,false)
    console.log(name,info)
    await page.screenshot({path:`artifacts/run-${name}.jpg`,quality:94})
  }
  await shot('menu',null)
  await shot('mobile-menu',null,'phone')
  await shot('opening',2)
  await shot('chicken',23)
  await shot('dodge',29,'wide',1)
  await shot('hurdle',53,'wide',1)
  await shot('jump',58,'wide',1,.54)
  await shot('gate',78)
  await shot('duck',83,'wide',0,0,true)
  await shot('mobile',23,'phone')
  await shot('mobile-gate',78,'phone',-1)
  // The camera preview, height guide and obstacle cues have to share a
  // small screen. Exercise both landscape and portrait camera frames.
  const overlaps=[]
  for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1280,720]]){
    await page.setViewportSize({width,height})
    const issues=await page.evaluate(()=>{
      const k=kinetik,problems=[]
      for(const [w,h] of [[640,360],[360,640]]){
        const video=Object.assign(document.createElement('canvas'),{
          width:w,height:h,videoWidth:w,videoHeight:h,readyState:4,currentTime:1
        })
        const cameras={video:i=>i===0?video:null,shared:()=>false}
        for(const state of ['centering','playing','stalled','lost']){
          const run=Object.create(k.run)
          run.countdown=state==='centering'?3:0
          run.lost=state==='stalled'||state==='lost'
          const sample={status:run.lost?'lost':'tracked',fresh:!run.lost,
            pipeline:state==='stalled'?'camera stalled':run.lost?'no pose':'tracked'}
          k.runHUD.draw(run,cameras,[sample,null],k.profiles)
          const occupied=[]
          for(const selector of ['>b','>button','>strong','>p','.tracker:not([hidden])']){
            const el=document.querySelector(`#run-hud ${selector}`)
            if(!el?.offsetWidth)continue
            const r=el.getBoundingClientRect()
            const problem=what=>problems.push(`${innerWidth}x${innerHeight}, ${w}x${h} feed, ${state}: ${selector} ${what}`)
            if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5||el.scrollWidth>el.clientWidth+1)problem('clipped')
            for(const [other,b] of occupied){
              if(r.top<b.bottom&&r.bottom>b.top&&r.right>b.left&&r.left<b.right)problem(`overlaps ${other}`)
            }
            occupied.push([selector,r])
          }
        }
      }
      return problems
    })
    overlaps.push(...issues)
  }
  assert.deepEqual(overlaps,[])
  console.log('OK: Running HUD and camera preview, 40 layouts')
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  await server.close()
}
