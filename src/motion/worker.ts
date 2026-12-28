import { detect, modelFor, open, prepareInput, type Message, type Reply } from './detector.ts'

let model: Awaited<ReturnType<typeof open>>
let input: ReturnType<typeof prepareInput>

function accelerated() {
  const probe = new OffscreenCanvas(2, 2)
  const gl = probe.getContext('webgl2', { failIfMajorPerformanceCaveat: true })
  if (!gl) return false
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const name = ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  const ok = name && !/swiftshader|llvmpipe|softpipe|software|basic render|warp/i.test(name)
    && !!gl.getExtension('EXT_color_buffer_float')
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return ok
}

const reply = (message: Reply) => self.postMessage(message)
self.onmessage = async ({ data }: MessageEvent<Message>) => {
  try {
    if ('base' in data) {
      const delegate = !data.cpu && accelerated() ? 'GPU' : 'CPU'
      input=prepareInput(data.count)
      model = await open(data, true, delegate)
      reply({ ready: true, delegate, model: modelFor(data) })
    } else {
      const start=performance.now()
      const image=input(data.bitmap)
      // Once resized, the canvas owns the pixels. Release the video decoder
      // surface before inference, including first-use shader compilation.
      if(image!==data.bitmap)data.bitmap.close()
      const poses=detect(model, image, data.time)
      reply({ poses, inference:performance.now()-start })
    }
  } catch (err) {
    reply({ error: String(err) })
  } finally {
    if ('bitmap' in data) data.bitmap.close()
  }
}
