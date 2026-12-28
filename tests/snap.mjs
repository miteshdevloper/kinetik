import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
const browser = await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader','--disable-gpu-sandbox']})
const [pagePath='', output='snap', dimensions='1440x900', command] = process.argv.slice(2)
const [width,height] = dimensions.split('x').map(Number)
const page = await browser.newPage({viewport:{width,height}})
page.on('pageerror',e=>console.error('ERR',e))
page.on('console',m=>{if(m.type()!=='debug'&&!m.text().includes('ReadPixels')) console.log(m.text().slice(0,3000))})
await mkdir('artifacts',{recursive:true})
try{
  await page.goto(pagePath.startsWith('http')?pagePath:`http://127.0.0.1:5173/${pagePath}`,{waitUntil:'networkidle'})
  if(command) console.log(await page.evaluate(command))
  console.log(await page.evaluate(()=>window.ready ?? 'rendered'))
  await page.screenshot({path:resolve(`artifacts/${output}.png`)})
}finally{await browser.close()}
