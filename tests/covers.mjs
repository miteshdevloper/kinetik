// Render the picker covers from the game's own models on a clean profile.
import {chromium} from 'playwright'
import {startServer} from '../server.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
const server=await startServer({port:0,dist:process.argv[3]})
const browser=await chromium.launch({channel:'chromium',args:['--enable-unsafe-swiftshader']})
try{
  await mkdir('public/covers',{recursive:true})
  for(const [i,name] of ['boxing','cricket','running'].entries()){
    if(process.argv[2]&&name!==process.argv[2])continue
    const p=await browser.newPage({viewport:{width:960,height:1080}})
    await p.goto(`${server.origin}/?stats#${name}`)
    await p.waitForFunction(()=>window.kinetik&&document.querySelector('#boot').hidden)
    const image=await p.evaluate(async i=>{
      const bg=new Image()
      bg.src='/scenes/lobby.webp'
      await bg.decode()
      const k=window.kinetik,s=k.stage
      s.renderer.setAnimationLoop(null)
      k.local[0].look=i
      k.refresh()
      s.time=1.4
      if(i===1){k.play();k.cricket.game.time=-4.1}
      const draw=s.renderer.render.bind(s.renderer)
      s.renderer.render=(scene,cam)=>{
        const a=s.actors[0].root
        if(i===0){
          s.actors[1].root.visible=false
          a.position.x=0
          cam.position.set(.45,1.25,2.38)
          cam.lookAt(0,1.39,0)
          cam.fov=35
        }else if(i===1){
          cam.position.set(a.position.x+.35,1.12,a.position.z-2.25)
          cam.lookAt(a.position.x+.17,1.36,a.position.z)
          cam.fov=40
        }else{
          cam.position.set(.08,1.11,3.6)
          cam.lookAt(-.355,.94,0)
          cam.fov=38
        }
        cam.updateProjectionMatrix()
        draw(scene,cam)
      }
      s.render(.01,null,[null,null],i===1?k.cricket:undefined,i===2?k.run:undefined,true)
      const c=document.createElement('canvas'),g=c.getContext('2d')
      c.width=960;c.height=1080
      if(i===0)g.drawImage(bg,-480,0,1920,1080)
      g.drawImage(s.renderer.domElement,0,0,960,1080)
      return c.toDataURL('image/webp',.93).split(',')[1]
    },i)
    await writeFile(`public/covers/${name}.webp`,Buffer.from(image,'base64'))
    await p.close()
  }
}finally{await browser.close();await server.close()}
