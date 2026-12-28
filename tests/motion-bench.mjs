// node tests/motion-bench.mjs pose.jpg [auto|cpu|bitmap|software|fail]
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const mode = process.argv[3] || 'auto'
const photo = (await readFile(process.argv[2])).toString('base64')
const dir = await mkdtemp(join(tmpdir(), 'kinetik-bench-'))
const browser = await chromium.launch({ channel: 'chromium', args: mode === 'software'
  ? ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] : ['--enable-gpu'] })
const server = await (await createServer({ configFile: false, cacheDir: dir, logLevel: 'error',
  server: { host: '127.0.0.1', port: 5398, strictPort: true } })).listen()
try {
  for (const count of [1,2]) {
    const page = await browser.newPage()
    page.on('pageerror', console.error)
    page.on('console', m => { if ((m.type() === 'error' && !/WebSocket|vite|INFO:/.test(m.text()))||m.text().includes('[KINETIK]')) console.log(m.text().slice(0,160)) })
    const base = server.resolvedUrls.local[0]
    await page.route(base, route => route.fulfill({ contentType: 'text/html', body: '<video muted></video>' }))
    await page.goto(base)
    console.log(await page.evaluate(async ({ count, photo, mode }) => {
      const { Tracker } = await import('/src/motion.ts')
      const gl = new OffscreenCanvas(2,2).getContext('webgl2')
      const ext = gl?.getExtension('WEBGL_debug_renderer_info')
      const renderer = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      const img = new Image()
      img.src = 'data:image/jpeg;base64,' + photo
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 1280
      canvas.height = 720
      const video = document.querySelector('video')
      const ctx = canvas.getContext('2d', { willReadFrequently: mode === 'software' })
      const scale = Math.min(720/img.height, 1280/count/img.width)
      const w = img.width * scale, h = img.height * scale
      video.srcObject = canvas.captureStream(30)
      const draw = () => {
        for (let i=0;i<count;i++) ctx.drawImage(img,(1280-count*w)/2+i*w,(720-h)/2,w,h)
      }
      setInterval(draw, 1000/30)
      await video.play()
      // Observe actual submissions and replies, independently of sample().fps.
      let capture, replied, delegate = 'CPU', submitted = 0, last, lastTimestamp
      let duplicates = 0, missed = 0, falseHits = 0, moved=0, tracked = 0, first, workers = 0
      const beginning = performance.now()
      const intervals = [], turnaround = [], points = []
      if (mode === 'bitmap') window.VideoFrame = undefined
      else if (window.VideoFrame) window.VideoFrame = class extends VideoFrame {
        constructor(...args) { capture = performance.now(); super(...args) }
      }
      const make = window.createImageBitmap
      window.createImageBitmap = (...args) => { capture = performance.now(); return make(...args) }
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args)
          workers++
          this.addEventListener('error', e => console.error('worker failed', e.message))
          this.addEventListener('message', ({data}) => {
            if (data.error) console.error('worker response', data.error)
            if (data.delegate) delegate = data.delegate
            if (data.poses) replied = { end: performance.now(), capture: this.capture, n: data.poses.length }
          })
        }
        postMessage(data,...args) {
          if (data.base && mode === 'cpu') data.cpu = true
          if (data.base && mode === 'fail' && workers === 1) {
            queueMicrotask(() => this.dispatchEvent(new MessageEvent('message',
              { data: {error:'Simulated GPU startup failure'} })))
            return
          }
          if (data.bitmap) {
            this.capture = capture
            submitted++
            const stamp = data.bitmap.timestamp
            if (stamp != null && stamp === lastTimestamp) duplicates++
            lastTimestamp = stamp
          }
          super.postMessage(data,...args)
        }
      }
      const tracker = new Tracker(video,count,console.error)
      const original = tracker.players.update.bind(tracker.players)
      await new Promise((resolve,reject) => {
        const timeout = setTimeout(() => reject(new Error(`timeout after ${submitted} frames (${renderer}, ${video.currentTime}, ${tracker.sample().status}, worker=${!!tracker.worker}, ${workers})`)),40000)
        tracker.players.update = (...args) => {
          original(...args)
          if(args[0].length)first ??= Math.round(performance.now()-beginning)
          if (!replied) return
          const {end,capture,n} = replied
          replied = null
          if (submitted > 15) {
            intervals.push(end-last)
            turnaround.push(end-capture)
            if (n !== count) missed++
            for (let i=0;i<count;i++) {
              const s = tracker.sample(i)
              if (s.status === 'tracked') tracked++
              if (s.input.punch || s.input.kick || s.input.roll || s.input.jump || s.input.burst || s.input.backKick || s.input.fly) falseHits++
              if (s.input.move || s.input.depth) moved++
              if (s.landmarks) {
                const shoulders = (s.landmarks[11].x+s.landmarks[12].x)/2
                points.push(1280*shoulders - (count===2 ? (i===0 ? w/2 : -w/2) : 0))
              }
            }
            if (intervals.length === 60) { clearTimeout(timeout); resolve() }
          }
          last = end
        }
        tracker.start().catch(reject)
      })
      tracker.stop()
      const stats = a => {
        a.sort((a,b)=>a-b)
        return [.5,.95].map(q => +a[Math.ceil(a.length*q)-1].toFixed(1))
      }
      const avg = points.reduce((a,b)=>a+b,0)/points.length
      const jitter = Math.sqrt(points.reduce((a,b)=>a+(b-avg)**2,0)/points.length)
      return {count,mode,renderer,delegate,workers,first,frames:intervals.length,interval:stats(intervals),
        roundTrip:stats(turnaround),missed,tracked,falseHits,moved,duplicates,shoulderSD:+jitter.toFixed(2)}
    }, {count,photo,mode}))
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
  await rm(dir,{recursive:true,force:true})
}
