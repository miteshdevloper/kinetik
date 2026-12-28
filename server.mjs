// Run npm run build, then npm start. Open http://127.0.0.1:4173/ or
// http://localhost:4173/ (PORT overrides 4173). Vite dev has no room backend.
// For a second local tab use the same HTTP origin and manually enter the code.
// While hosting, each private IPv4 adapter (including VPNs) gets HTTPS on
// LAN_PORT or an OS-assigned port. Share only the trusted Wi-Fi link. The
// fragment contains the invitation; it is never part of an HTTP request.
// Guest devices may require a trusted certificate to use WSS or a camera.
// Set KINETIK_CERT (PEM chain with the guest-facing IP in its SAN) and
// KINETIK_KEY (PEM key) outside dist; otherwise the cert is temporary.
import http from 'node:http'
import https from 'node:https'
import { randomInt } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { createReadStream } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { validPacket } from './server/packets.mjs'
import { commentaryBank, voiceBank } from './server/commentary.mjs'

const local = '127.0.0.1'
const privateIP = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
const addresses = () => [...new Set(Object.values(networkInterfaces()).flat()
  .filter(n => n?.family === 'IPv4' && !n.internal && privateIP(n.address))
  .map(n => n.address))]
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.glb': 'model/gltf-binary',
}))

async function serve(root, req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
  try {
    const path = decodeURIComponent(req.url.split('?')[0])
    if (!path.startsWith('/') || /[\\:\x00-\x1f]/.test(path)
      || path.slice(1).split('/').some(s => s.startsWith('.') || /[. ]$/.test(s))) {
      return res.writeHead(404).end()
    }
    const file = await realpath(resolve(root, path === '/' ? 'index.html' : '.' + path))
    if (!file.startsWith(root + sep) || /\.(pem|key|pfx|p12)$/i.test(file)) return res.writeHead(404).end()
    const info = await stat(file)
    if (!info.isFile()) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': types.get(extname(file).toLowerCase()) ?? 'application/octet-stream',
      'Content-Length': info.size,
    })
    if (req.method === 'HEAD') return res.end()
    const stream = createReadStream(file)
    res.on('close', () => stream.destroy())
    stream.on('error', () => res.destroy()).pipe(res)
  } catch {
    res.writeHead(404).end()
  }
}

async function credentials(ips, certFile, keyFile) {
  if (certFile || keyFile) {
    if (!certFile || !keyFile) throw Error('Set both KINETIK_CERT and KINETIK_KEY')
    return { cert: await readFile(certFile), key: await readFile(keyFile) }
  }
  const { generate } = await import('selfsigned')
  const pair = await generate([{ name: 'commonName', value: 'Kinetik LAN' }], {
    algorithm: 'sha256', keyType: 'ec', curve: 'P-256',
    notAfterDate: new Date(Date.now() + 86400000),
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: ips.map(ip => ({ type: 7, ip })) },
    ],
  })
  return { cert: pair.cert, key: pair.private }
}

function send(ws, message) {
  if (ws?.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > 512 * 1024) return ws.terminate()
  ws.send(JSON.stringify(message))
}

function budget(limit, interval) {
  let left = limit, stamp = Date.now()
  return (cost = 1) => {
    const now = Date.now()
    left = Math.min(limit, left + (now - stamp) * limit / interval)
    stamp = now
    if (left < cost) return false
    left -= cost
    return true
  }
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
}

export async function startServer({
  port = Number(process.env.PORT ?? 4173), lanPort = Number(process.env.LAN_PORT ?? 0),
  dist = fileURLToPath(new URL('./dist', import.meta.url)), interfaces = addresses,
  certFile = process.env.KINETIK_CERT, keyFile = process.env.KINETIK_KEY,
} = {}) {
  const root = await realpath(dist)
  const commentary=commentaryBank(process.env.GEMINI_API_KEY)
  const voice=voiceBank(process.env.GEMINI_API_KEY,commentary)
  const rooms = new Map()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 140000, perMessageDeflate: false })
  const attempts = budget(40, 60000)
  let lan, stopping = false

  function listen(ip, port, tls) {
    const server = tls ? https.createServer({ ...tls, handshakeTimeout: 5000 }) : http.createServer()
    const scheme = tls ? 'https' : 'http'
    server.maxConnections = 64
    server.setTimeout(15000)
    function allowed(req) {
      const { remoteAddress, localPort } = req.socket
      if (remoteAddress !== local && !privateIP(remoteAddress)) return false
      const suffix = localPort === (tls ? 443 : 80) ? '' : ':' + localPort
      const host = req.headers.host
      if (host !== ip + suffix && (tls || host !== 'localhost' + suffix)) return false
      return !stopping && (!req.headers.origin || req.headers.origin === `${scheme}://${host}`)
    }
    server.on('request', (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Frame-Options', 'DENY')
      if (!allowed(req) || req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate')
        return res.writeHead(403).end()
      const clip=/^\/api\/commentary\/([a-z]+)$/.exec(req.url)
      if((req.url==='/api/commentary'||clip)&&req.method==='GET'){
        if(req.headers['x-kinetik']!=='cricket')return res.writeHead(403).end()
        if(clip){
          void Promise.resolve(voice(clip[1],!tls)).then(pcm=>{
            if(!pcm)return res.writeHead(204).end()
            res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(pcm)
          })
          return
        }
        void commentary(!tls).then(lines=>{
          res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(lines))
        })
        return
      }
      void serve(root, req, res)
    })
    server.on('upgrade', (req, socket, head) => {
      if (!allowed(req) || !req.headers.origin || req.url !== '/room'
        || wss.clients.size >= 24 || !attempts()) return socket.destroy()
      socket.setTimeout(0)
      wss.handleUpgrade(req, socket, head, ws => connect(ws, !tls))
    })
    return new Promise((done, fail) => {
      server.once('error', fail)
      server.listen(port, ip, () => {
        const bound = server.address().port
        done({ server, origin: `${scheme}://${ip}${bound === (tls ? 443 : 80) ? '' : ':' + bound}` })
      })
    })
  }

  async function openLan() {
    try {
      const ips = interfaces().filter(ip => ip === local || privateIP(ip))
      if (!ips.length) return []
      const tls = await credentials(ips, certFile, keyFile)
      if (stopping || !rooms.size) return []
      const results = await Promise.allSettled(ips.map(ip => listen(ip, lanPort, tls)))
      for (const r of results) if (r.status === 'rejected') console.warn('LAN bind failed:', r.reason.message)
      return results.filter(r => r.status === 'fulfilled').map(r => r.value)
    } catch (error) {
      console.warn('LAN unavailable:', error.message)
      return []
    }
  }

  function shutdown({ server }) {
    return new Promise(done => {
      server.close(done)
      server.closeAllConnections()
    })
  }
  async function stopLan() {
    const pending = lan
    lan = undefined
    if (pending) await Promise.all((await pending).map(shutdown))
  }

  function connect(ws, canHost) {
    let room, seat, connecting = false
    const messages = budget(240, 1000), bytes = budget(2 ** 20, 1000), photos = budget(3, 10000)
    const timer = setTimeout(() => ws.terminate(), 10000)
    ws.on('error', () => ws.terminate())
    ws.on('pong', () => { ws.alive = true })
    ws.alive = true
    ws.on('close', () => {
      clearTimeout(timer)
      if (!room) return
      if (seat === 0) {
        rooms.delete(room.code)
        room.guest?.close(4000, 'Host left')
        if (!rooms.size) void stopLan()
      } else {
        room.guest = undefined
        send(room.host, { t: 'peer', present: false })
      }
    })
    ws.on('message', async (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (!messages() || !bytes(data.length)) return ws.close(1008, 'Rate limit')
      try {
        if (binary || connecting) throw Error()
        const p = JSON.parse(data.toString())
        if (!room) {
          if (p.t !== 'connect' || Object.keys(p).length !== 2) throw Error()
          connecting = true
          seat = p.code === null ? 0 : 1
          if (seat === 0) {
            if (!canHost || rooms.size >= 8) return ws.close(1008, 'Hosting unavailable')
            let code
            do { code = newCode() } while (rooms.has(code))
            room = { code, host: ws }
            rooms.set(code, room)
            room.links = (await (lan ??= openLan())).map(l => `${l.origin}/#join=${code}`)
            if (ws.readyState !== WebSocket.OPEN) return
          } else {
            if (typeof p.code !== 'string' || !/^[A-Z0-9]{6}$/.test(p.code)) throw Error()
            const target = rooms.get(p.code)
            if (!target?.links || target.guest || target.host.readyState !== WebSocket.OPEN)
              return ws.close(1008, 'Room unavailable or full')
            room = target
            room.guest = ws
          }
          clearTimeout(timer)
          connecting = false
          send(ws, { t: 'connected', seat, code: room.code, links: room.links,
            selfSigned: !!room.links.length && !certFile })
          if (seat === 1) {
            send(room.host, { t: 'peer', present: true })
            send(ws, { t: 'peer', present: true })
          }
          return
        }
        if (!validPacket(p, seat)) throw Error()
        if (p.t === 'profile' && p.profile.face && !photos()) return ws.close(1008, 'Still image limit')
        send(seat ? room.host : room.guest, p)
      } catch {
        ws.close(1008, 'Invalid packet')
      }
    })
  }

  const loopback = await listen(local, port)
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        ws.alive = false
        ws.ping()
      }
    }
  }, 15000)
  return {
    origin: loopback.origin,
    async close() {
      stopping = true
      clearInterval(heartbeat)
      for (const ws of wss.clients) ws.terminate()
      wss.close()
      await Promise.all([shutdown(loopback), stopLan()])
    },
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startServer()
  console.log(`Kinetik: ${server.origin}/`)
}
