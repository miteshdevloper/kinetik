// node tests/tracking-play.mjs [dist[,baseline]] [auto|cpu|profile] [repetitions] [feed width] [sport|all] [viewport width] [sample ms]
// Profile the built games with the same 30 Hz local image stream each time.
// Count distinct observations independently of the FPS shown on the HUD.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { startServer } from '../server.mjs'

const [builds = 'dist', mode = 'auto', repetitions = '3', width='854', single='all', screen='1280', duration='2700'] = process.argv.slice(2)
const viewport={width:Number(screen),height:Math.round(Number(screen)*9/16)}
const photo = (await readFile(new URL('./fixtures/pose.jpg',import.meta.url))).toString('base64')
const targets=await Promise.all(builds.split(',').map(async dist=>({dist,server:await startServer({port:0,dist})})))
const browser = await chromium.launch({channel:'chromium',args:['--enable-gpu']})
try {
  for(let round=0;round<Number(repetitions);round++) {
    // Keep each comparison close in time and alternate the order, so that
    // cold shader caches and changes in laptop power state affect both builds.
    const sports=single==='all'?['boxing','cricket','running']:[single]
    for(const sport of sports)for(const {dist,server} of targets){
      const page = await browser.newPage({viewport})
      page.on('pageerror',console.error)
      page.on('console',m=>{if(m.text().includes('[KINETIK]'))console.warn(sport,m.text())})
      await page.addInitScript(mode=>{
        localStorage.setItem('kinetik-options',JSON.stringify({muted:true,commentary:false,low:mode.includes('low')}))
        window.timings=[]
        window.roundTrips=[]
        window.startup=[]
        window.missedDetections=0
        if(mode.includes('bitmap'))window.VideoFrame=undefined
        window.Worker=class extends Worker {
          constructor(...args){
            super(...args)
            this.addEventListener('message',({data})=>{
              if(data.ready)window.startup.push({delegate:data.delegate,ready:Math.round(performance.now()-window.began)})
              if(!data.poses)return
              if(!data.poses.length)window.missedDetections++
              if(!this.first){
                this.first=true
                window.startup.push({first:Math.round(performance.now()-window.began),compute:Math.round(data.inference)})
              }
              window.roundTrips.push(performance.now()-this.sent)
              if(Number.isFinite(data.inference))window.timings.push(Math.round(data.inference))
              // Profile the original path for the entire measurement even
              // if slow inference would normally trigger a delegate switch.
              if(mode.includes('profile'))data.inference=0
            })
          }
          postMessage(data,...args){
            if(data.bitmap)this.sent=performance.now()
            if(data.base&&mode.includes('cpu'))data.cpu=true
            if(data.base&&mode.includes('full'))data.model='full'
            super.postMessage(data,...args)
          }
        }
      }, mode)
      await page.goto(`${server.origin}/?stats#${sport}`)
      await page.waitForFunction(()=>window.kinetik&&document.querySelector('#boot').hidden)
      await page.evaluate(async ({photo,width,mode})=>{
        const img=new Image()
        img.src='data:image/jpeg;base64,'+photo
        await img.decode()
        const c=document.createElement('canvas'),g=c.getContext('2d')
        c.width=Number(width)
        c.height=Math.round(c.width*9/16)
        const draw=()=>g.drawImage(img,0,0,c.width,c.height)
        draw()
        setInterval(draw,1000/30)
        navigator.mediaDevices.getUserMedia=async()=>c.captureStream(30)
        const stage=kinetik.stage,render=stage.render.bind(stage)
        if(mode.includes('noreflect')){
          const update=stage.arena.update.bind(stage.arena)
          stage.arena.update=(...args)=>{args[5]=false;update(...args)}
        }
        if(mode.includes('30hz')){
          let pending=0
          stage.render=(dt,...args)=>{
            pending+=dt
            if(pending<.03)return
            render(pending,...args)
            pending=0
          }
        }
        if(mode.includes('noview'))stage.render=()=>{}
        window.began=performance.now()
        await kinetik.cams.start(0,'',false)
      },{photo,width,mode})
      await page.waitForFunction(()=>kinetik.cams.read(0)?.status==='tracked',null,{timeout:45000})
      const setupMs=await page.evaluate(()=>{
        const startup=Math.round(performance.now()-window.began)
        kinetik.play(undefined,42)
        // Exclude movement from opponent contact when checking a standing player.
        if(kinetik.combat)kinetik.combat.cpu.step=()=>({move:0,depth:0})
        return startup
      })
      await page.waitForFunction(sport=>{
        if(sport==='boxing')return kinetik.match.phase==='fight'&&!kinetik.waiting
        if(sport==='running')return kinetik.run.distance>0
        return !kinetik.cricket.waiting&&!kinetik.cricket.game.walkIn
      },sport,{timeout:45000})
      const result=await page.evaluate(async duration=>{
        const k=kinetik,renderer=k.stage.renderer
        const intervals=[],latency=[],render=[]
        const draw=k.stage.render.bind(k.stage)
        k.stage.render=(dt,...args)=>{render.push(1000*dt);draw(dt,...args)}
        const warmup=window.timings.splice(0)
        window.roundTrips.length=0
        window.missedDetections=0
        const delegates=new Set()
        let moved=0,actions=0,untrackedTicks=0,staleTicks=0,lastCapture,previous,longestGap=0
        const start=performance.now()
        let now=start
        while(now-start<duration){
          await new Promise(requestAnimationFrame)
          const t=performance.now()
          now=t
          const sample=k.cams.read(0)
          // A loss does not update the last successful capture. Count missed
          // worker detections and unavailable game ticks separately.
          if(sample?.status!=='tracked'){untrackedTicks++;continue}
          if(sample.fresh===false){staleTicks++;continue}
          if(sample.captured===lastCapture)continue
          lastCapture=sample.captured
          if(previous){
            intervals.push(now-previous)
            longestGap=Math.max(longestGap,now-previous)
          }
          previous=now
          latency.push(sample.latency)
          delegates.add(`${sample.model}/${sample.delegate}`)
          const i=sample.input
          if(i.move||i.depth)moved++
          if(i.kick||i.punch||i.jump||i.fly||i.backKick||i.burst||i.roll||i.guard)actions++
        }
        const stats=a=>{
          if(!a.length)return null
          const mean=a.reduce((sum,n)=>sum+n,0)/a.length
          a.sort((a,b)=>a-b)
          return {mean:+mean.toFixed(1),p95:+a[Math.ceil(a.length*.95)-1].toFixed(1)}
        }
        const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
        return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),startup:window.startup,delegates:[...delegates],
          poseFPS:+(1000*latency.length/(now-start)).toFixed(1),interval:stats(intervals),
          latency:stats(latency),roundTrip:stats(window.roundTrips),inference:stats(window.timings),warmup:stats(warmup),render:stats(render),
          width:gl.drawingBufferWidth,draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,
          moved,actions,missing:window.missedDetections,untrackedTicks,staleTicks,maxGapMs:Math.round(longestGap),
          ...(k.cricket.game?{swung:k.cricket.game.swung,waiting:k.cricket.waiting}:{})}
      },Number(duration))
      console.log(JSON.stringify({dist,mode,sport,round,feed:width,viewport:viewport.width,duration,setupMs,...result}))
      await page.close()
    }
    targets.reverse()
  }
} finally {
  await browser.close()
  await Promise.all(targets.map(({server})=>server.close()))
}
