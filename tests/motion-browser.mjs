// Run with node tests/motion-browser.mjs path/to/pose.jpg (Google MediaPipe pose fixture).
import { chromium } from 'playwright'
import { build, createServer, preview } from 'vite'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const photo = (await readFile(process.argv[2])).toString('base64')
const dir = await mkdtemp(join(process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA,'Temp','opencode') : tmpdir(), 'motion-'))
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] })
const options = { configFile: false, cacheDir: join(dir, 'cache'),
  server: { host: '127.0.0.1', port: 5396, strictPort: true, hmr: false },
  preview: { host: '127.0.0.1', port: 5397, strictPort: true },
  build: { outDir: join(dir, 'out'), rollupOptions: { input: 'src/motion.ts',
    preserveEntrySignatures: 'strict', output: { entryFileNames: 'motion.js' } } } }
try {
  for (const prod of [false, true]) {
    if (prod) await build(options)
    const server = prod ? await preview(options) : await (await createServer(options)).listen()
    try {
      for (const [fallback, count, bitmap=false] of prod ? [[false, 1], [false, 1, true], [false, 2]] : [[false, 1], [true, 1]]) {
        const page = await browser.newPage()
        const base = server.resolvedUrls.local[0]
        const requests = []
        page.on('request', req => requests.push(req.url()))
        page.on('pageerror', console.error)
        page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
        await page.route(base, route => route.fulfill({ contentType: 'text/html', body: '<video muted></video>' }))
        await page.goto(base)
        await page.evaluate(async ({ photo, prod, fallback, count, bitmap }) => {
          if (fallback) window.Worker = undefined
          if (bitmap) window.VideoFrame = undefined
          const { Tracker } = await import(prod ? '/motion.js' : '/src/motion.ts')
          const img = new Image()
          img.src = 'data:image/jpeg;base64,' + photo
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = img.width * count
          canvas.height = img.height
          const video = document.querySelector('video')
          if(prod&&count===1){
            const request=video.requestVideoFrameCallback.bind(video)
            video.requestVideoFrameCallback=cb=>request((now,meta)=>{
              if(window.skipCallback)window.restoreCallback=()=>request(cb)
              else cb(now,meta)
            })
          }
          video.srcObject = canvas.captureStream(25)
          setInterval(() => {
            if (window.freezeSource) return
            for (let i = 0; i < count; i++) canvas.getContext('2d').drawImage(img, i * img.width, 0)
          }, 40)
          await video.play()
          window.tracker = new Tracker(video, count, console.error)
          await tracker.start()
        }, { photo, prod, fallback, count, bitmap })
        await page.waitForFunction(count => tracker.sample().status === 'tracked' &&
          (count === 1 || tracker.sample(1).status === 'tracked'), count, { timeout: 45000 })
        assert.equal(await page.evaluate(()=>tracker.sample().model),'lite')
        if(prod&&count===1) {
          const stamp=await page.evaluate(()=>{
            const v=document.querySelector('video')
            window.sourceStream=v.srcObject
            v.pause()
            return tracker.sample().captured
          })
          await page.waitForFunction(stamp=>{
            const v=document.querySelector('video'),s=tracker.sample()
            return v.srcObject===sourceStream&&!v.paused&&s.status==='tracked'&&s.fresh&&s.captured>stamp+400
          },stamp,{timeout:7000})
          // A camera can also stop delivering images while the video still
          // reports "playing". The watchdog must not promote its last image
          // to a new observation, even on the ImageBitmap path.
          await page.evaluate(()=>{
            window.sourceWorker=tracker.worker
            window.freezeSource=true
          })
          await page.waitForFunction(()=>tracker.sample().status==='lost',null,{timeout:4500})
          const stoppedAt=await page.evaluate(()=>tracker.sample().captured)
          await page.waitForFunction(()=>{
            const s=tracker.sample()
            return s.pipeline==='camera stalled'&&s.fps===0
          },null,{timeout:4500})
          assert.deepEqual(await page.evaluate(()=>{
            const v=document.querySelector('video'),s=tracker.sample()
            return [v.paused,s.captured,s.fresh,s.input.move,s.input.depth,s.input.assist]
          }),[false,stoppedAt,false,0,0,false])
          await page.evaluate(()=>window.freezeSource=false)
          await page.waitForFunction(stamp=>{
            const v=document.querySelector('video'),s=tracker.sample()
            return v.srcObject===sourceStream&&tracker.worker===sourceWorker&&s.captured>stamp&&
              s.status==='tracked'&&s.fresh&&s.guide&&s.fps>0&&!s.input.move&&!s.input.depth
          },stoppedAt,{timeout:7000})
          // Simulate compositor callbacks disappearing on a live source.
          // The frame counter can still advance; tracking must follow it.
          await page.evaluate(()=>window.skipCallback=true)
          await page.waitForFunction(()=>!!window.restoreCallback)
          const interrupted=await page.evaluate(()=>performance.now())
          await page.waitForFunction(stamp=>{
            const s=tracker.sample()
            return s.captured>stamp+850&&s.fresh&&s.guide&&s.fps>0&&s.status==='tracked'
          },interrupted,{timeout:7000})
          const restored=await page.evaluate(()=>{
            window.skipCallback=false
            restoreCallback()
            return performance.now()
          })
          await page.waitForFunction(stamp=>tracker.sample().captured>stamp+200,restored,{timeout:7000})
          // Hold one result long enough for its original observation to go
          // stale. The worker must keep running without replaying that pose.
          const late=await page.evaluate(()=>new Promise(resolve=>{
            const w=tracker.worker, handle=w.onmessage
            w.onmessage=e=>{
              w.onmessage=handle
              const before=tracker.sample().captured
              setTimeout(()=>{
                handle.call(w,e)
                const s=tracker.sample()
                resolve([s.captured===before,s.fresh,s.status,s.input.move,s.input.depth,s.input.assist])
              },650)
            }
          }))
          assert.deepEqual(late,[true,false,'lost',0,0,false])
          await page.waitForFunction(()=>{
            const s=tracker.sample()
            return s.fresh&&s.status==='tracked'&&s.guide&&s.fps>0&&!s.recovery
          },null,{timeout:7000})
          // Drop a reply on a working stream. The play loop must go neutral
          // and reconnect without acquiring a new camera or requiring a click.
          await page.evaluate(()=>{
            const w=tracker.worker
            const send=w.postMessage.bind(w)
            w.postMessage=(data,...rest)=>{
              if(data.bitmap){data.bitmap.close();return}
              send(data,...rest)
            }
          })
          await page.waitForFunction(()=>tracker.sample().pipeline==='inference stalled')
          assert.deepEqual(await page.evaluate(()=>{
            const s=tracker.sample()
            return [s.status,s.input.move,s.input.depth,s.input.assist,s.fresh]
          }),['lost',0,0,false,false])
          await page.waitForFunction(()=>{
            const s=tracker.sample()
            return s.recovery==='inference timed out'&&s.status==='tracked'&&s.fresh&&s.fps>0
          },null,{timeout:16000})
          assert.ok(await page.evaluate(()=>tracker.sample().delegate==='CPU'&&
            document.querySelector('video').srcObject===sourceStream))
          console.log('OK: paused and frozen camera recovery, stale reply discarded and worker timeout recovery')
        }
        if (count === 2) assert.ok(await page.evaluate(() =>
          tracker.sample().landmarks[11].x > tracker.sample(1).landmarks[11].x))
        const result = await page.evaluate(() => {
          const { landmarks, body, fps, gesture } = tracker.sample()
          tracker.stop()
          return { screen: landmarks.length, world: body.joints.length, fps, gesture,
            stopped: tracker.sample().status, video: !document.querySelector('video').paused }
        })
        console.log({ prod, fallback, bitmap, count, result, wasm: requests.filter(url => url.endsWith('.wasm')) })
        assert.equal(result.screen, 33)
        assert.equal(result.world, 33)
        assert.equal(result.stopped, 'searching')
        assert.ok(result.video)
        assert.ok(requests.every(url => url.startsWith(base) || url.startsWith('data:')))
        assert.ok(requests.some(url => url.endsWith('/pose_landmarker_lite.task')))
        assert.ok(!requests.some(url => url.endsWith('/pose_landmarker_full.task')))
        assert.ok(requests.some(url => url.endsWith(fallback ? '/vision_wasm_internal.wasm' : '/vision_wasm_module_internal.wasm')))
        await page.close()
      }
    } finally { await server.close() }
  }
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
