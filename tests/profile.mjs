import { chromium } from 'playwright'
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
try {
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  page.on('pageerror',e=>console.error('ERR',e))
  await page.goto('http://127.0.0.1:5173/tests/stage.html?v=0')
  await page.waitForFunction(()=>window.ready)
  const result=await page.evaluate(async()=>{
    const gl=stage.renderer.getContext()
    const gpu=gl.getExtension('WEBGL_debug_renderer_info')
    const hardware=gpu && gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL)
    const t=performance.now()
    const phases=[]
    const sample=async(name)=>{
      const times=[],frames=[]
      let prev=0
      for(let i=0;i<125;i++){
        const next = await new Promise(requestAnimationFrame)
        if(i>4){times.push(next-prev);frames.push(performance.now()-next)}
        prev=next
      }
      times.sort((a,b)=>a-b)
      frames.sort((a,b)=>a-b)
      const avg=times.reduce((s,v)=>s+v,0)/times.length
      phases.push({name,avg,p95:times[114],p95_lag:frames[114],fps:1e3/avg,width:gl.drawingBufferWidth})
    }
    await sample('Arena')
    stage.settings(false,true)
    await sample('Low')
    stage.lobby()
    stage.settings(false,false)
    await sample('Lobby')
    return {hardware,phases,ms:performance.now()-t}
  })
  console.log(result)
}finally{await browser.close()}
