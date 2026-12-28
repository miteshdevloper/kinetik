import { spawn } from 'node:child_process'
import { startServer } from './server.mjs'

const port=Number(process.env.PORT??4173)
let url=`http://127.0.0.1:${port}/`
try {
  const server=await startServer({port})
  url=server.origin+'/'
  console.log('Keep this window open while playing. Close it to stop the game server.')
}catch(error) {
  if(error.code!=='EADDRINUSE')throw error
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(2500)})
  if(!response.ok||!(await response.text()).includes('<title>Kinetik'))throw error
}
console.log('KINETIK:',url)
if(process.platform==='win32') {
  const browser=spawn('explorer.exe',[url],{stdio:'ignore',detached:true})
  browser.on('error',()=>console.log('Open the address above in your browser.'))
  browser.unref()
}
