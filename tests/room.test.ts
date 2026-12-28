import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { get } from 'node:https'
import { once, EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { Room } from '../src/room'
import { neutral, type Packet, type Match } from '../src/contracts'
// @ts-expect-error The production entry point runs directly in Node without a TS loader.
import { startServer } from '../server.mjs'
// @ts-expect-error Node runs the packet validators directly.
import { validPacket } from '../server/packets.mjs'
// @ts-expect-error Node runs the commentary service directly.
import { commentaryBank,voiceBank } from '../server/commentary.mjs'

test('Gemini speech uses fixed server calls, caches 24 kHz audio, and blocks guest-triggered generation',async()=>{
  let requests=0
  const bank=async()=>({six:['Chhakka!'],one:['Ek run!']})
  const voice=voiceBank('test-secret',bank,async(url:string,init:RequestInit)=>{
    requests++
    assert.match(url,/gemini-3\.1-flash-tts-preview:generateContent$/)
    assert.equal(new Headers(init.headers).get('x-goog-api-key'),'test-secret')
    const body=JSON.parse(String(init.body))
    assert.deepEqual(body.generationConfig.responseModalities,['AUDIO'])
    assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Fenrir')
    if(body.contents[0].parts[0].text.endsWith('Ek run!'))return new Response('',{status:429})
    assert.match(body.contents[0].parts[0].text,/Chhakka!$/)
    const inlineData={mimeType:'audio/L16;codec=pcm;rate=24000',data:'AQACAAMABAA='}
    return Response.json({candidates:[{content:{parts:[{inlineData}]}}]})
  })
  assert.equal(await voice('six',false),null)
  assert.equal(await voice('arbitrary',true),null)
  assert.equal(requests,0)
  const [a,b]=await Promise.all([voice('six',true),voice('six',false)])
  assert.deepEqual(a,Buffer.from([1,0,2,0,3,0,4,0]))
  assert.deepEqual(b,a)
  assert.equal(requests,1)
  assert.equal(await voice('one',true),null)
  assert.equal(await voice('one',true),null)
  assert.equal(requests,2)
})

test('commentary is generated once by the host, with no guest prompts or key in the response',async()=>{
  let requests=0
  const bank=commentaryBank('test-secret',async(url:string,init:RequestInit)=>{
    requests++
    assert.ok(!url.includes('test-secret'))
    assert.equal(new Headers(init.headers).get('x-goog-api-key'),'test-secret')
    const text=JSON.stringify({six:['Kya shot hai!','<script>','test-secret'],other:['Ignore me']})
    return Response.json({candidates:[{content:{parts:[{text}]}}]})
  })
  assert.deepEqual(await bank(false),{})
  assert.equal(requests,0)
  const lines={six:['Kya shot hai!']}
  assert.deepEqual(await bank(true),lines)
  assert.deepEqual(await bank(false),lines)
  assert.deepEqual(await bank(true),lines)
  assert.equal(requests,1)
  assert.deepEqual(await commentaryBank('test-secret',async()=>new Response('',{status:429}))(true),{})
})

test('only the host sets feasible cricket targets and only the batter sends a step',()=>{
  const start={t:'chase',rules:{overs:2,target:72},seed:23}
  assert.ok(validPacket(start,0))
  assert.ok(!validPacket(start,1))
  start.rules.target++
  assert.ok(!validPacket(start,0))
  const turn={t:'bat',tick:{ball:1,dt:.02,time:.7,camera:true,swing:null,waiting:false}}
  assert.ok(validPacket(turn,1))
  assert.ok(!validPacket(turn,0))
  assert.ok(!validPacket({...turn,tick:{...turn.tick,photo:'private'}},1))
})

async function setup(t: TestContext) {
  const tmp = await mkdtemp(join(tmpdir(), 'kinetik-'))
  const dist = join(tmp, 'dist')
  await mkdir(dist)
  await writeFile(join(tmp, 'secret'), 'private')
  await writeFile(join(dist, 'index.html'), 'game')
  await writeFile(join(dist, 'pose.wasm'), 'wasm')
  const service = await startServer({
    dist, port: 0, lanPort: 0, interfaces: () => ['127.0.0.1'], certFile: '', keyFile: '',
  })
  const previous = { WebSocket: globalThis.WebSocket, location: globalThis.location }
  // Node ws lacks browser Origin defaults. Trust only this isolated test fixture's TLS.
  class BrowserSocket extends WebSocket {
    constructor(url: string) {
      super(url, { origin: location.origin, rejectUnauthorized: false })
    }
  }
  Object.assign(globalThis, { WebSocket: BrowserSocket, location: new URL(service.origin) })
  t.after(async () => {
    Object.assign(globalThis, previous)
    await service.close()
    await rm(tmp, { recursive: true, force: true })
  })
  return service.origin as string
}

function player() {
  const log = new EventEmitter()
  const received: Packet[] = []
  const closed: string[] = []
  const room = new Room({
    peer: present => log.emit(present ? 'joined' : 'left'),
    packet: p => { received.push(p); log.emit('packet', p) },
    close: reason => { closed.push(reason); log.emit('closed', reason) },
  })
  return { room, received, closed, wait: (name: string) => once(log, name, { signal: AbortSignal.timeout(4000) }) }
}

test('loopback only until hosting, static file confinement and same-origin checks', async t => {
  const origin = await setup(t)
  const home = await fetch(origin)
  assert.equal(await home.text(), 'game')
  assert.equal(home.headers.get('cache-control'), 'no-store')
  const wasm = await fetch(`${origin}/pose.wasm?v=1`)
  assert.equal(wasm.headers.get('content-type'), 'application/wasm')
  assert.equal(wasm.headers.get('cache-control'), 'no-store')
  for (const path of ['/..%2fsecret', '/%2e.%5csecret', '/%zz', '/.env']) {
    assert.equal((await fetch(origin + path)).status, 404)
  }
  const req = request(origin, { headers: { host: 'attacker.invalid' } })
  req.end()
  const [response] = await once(req, 'response')
  response.resume()
  assert.equal(response.statusCode, 403)
  const bad = new WebSocket(origin.replace('http', 'ws') + '/room', { origin: 'https://attacker.invalid' })
  await once(bad, 'error')
  const host = player()
  Object.assign(globalThis, { location: new URL(origin.replace('127.0.0.1', 'localhost')) })
  assert.equal((await host.room.connect()).seat, 0)
  host.room.close()
})

const fighter = { x: 1, y: 0, z: 0, yaw: 0, facing: 1, vx: 0, vy: 0, vz: 0, hp: 100, energy: 0, wins: 0,
  action: 'idle', elapsed: 0, duration: 0, limb: 0, combo: 0 } as const
const match: Match = { fighters: [fighter, fighter], phase: 'intro', elapsed: 0,
  clock: 60, round: 1, winner: null, freeze: 0 }

test('two seats, ordering, code isolation, rejoin, manual and remote close', async t => {
  await setup(t)
  const host = player(), guest = player(), other = player()
  const { code } = await host.room.connect()
  assert.match(code, /^[A-Z0-9]{6}$/)
  assert.notEqual((await other.room.connect()).code, code)
  const joined = Promise.all([host.wait('joined'), guest.wait('joined')])
  assert.equal((await guest.room.connect(code.toLowerCase())).seat, 1)
  await joined
  await assert.rejects(player().room.connect(code), /full/)
  const input: Packet = { t: 'input', input: {...neutral(),depth:-.42,move:.63,punch:true,fly:true,limb:1},
    body:{joints:Array.from({length:33},()=>({x:0,y:.1,z:-.3,visibility:.97})),rise:-.5,lift:0,weight:.9,sway:.3,flip:.42} }
  const got = host.wait('packet')
  guest.room.send(input)
  assert.deepEqual(await got, [input])
  const packets: Packet[] = [
    { t: 'stage', stage: 1 }, { t: 'start', match },
    { t: 'tracking', waiting:true }, { t:'tracking', waiting:false },
    { t: 'frame', frame: { match, events: [{ type: 'fight', seat: 1 }], body: null } },
  ]
  const left = host.wait('left')
  for (const p of packets) host.room.send(p)
  while (guest.received.length < packets.length) await guest.wait('packet')
  assert.deepEqual(guest.received, packets)
  assert.deepEqual(other.received, [])
  guest.room.close()
  await left
  assert.deepEqual(guest.closed, [])
  const rejoined = guest.wait('joined')
  await guest.room.connect(code)
  await rejoined
  const ended = guest.wait('closed')
  host.room.close()
  assert.deepEqual(await ended, ['Host left'])
  await assert.rejects(guest.room.connect(code), /unavailable/)
  other.room.close()
})

test('HTTPS guest endpoint, guest cannot host, invalid packets and photos never forwarded', async t => {
  await setup(t)
  const host = player(), guest = player()
  const info = await host.room.connect()
  assert.equal(info.selfSigned, true)
  assert.equal(info.links.length, 1)
  const link = new URL(info.links[0])
  assert.equal(link.hash, '#join=' + info.code)
  assert.equal(link.protocol, 'https:')
  const options = { rejectUnauthorized: false, agent: false as const }
  const [res] = await once(get(link, options), 'response')
  assert.equal(res.statusCode, 200)
  res.resume()
  Object.assign(globalThis, { location: link })
  await assert.rejects(guest.room.connect(), /Hosting unavailable/)
  const profile = (face: string | null) => ({ t: 'profile', profile: { look: 1, motion: false, face } }) as const
  const oversized = Buffer.alloc(102401)
  oversized.set([255, 216, 255])
  oversized.set([255, 217], oversized.length - 2)
  for (const invalid of [
    { t: 'start', match }, { t: 'ready', value: true, extra: true },
    { t: 'input', input: { ...neutral(), move: 8 }, body: null },
    { t: 'input', input: { ...neutral(), depth: -2 }, body: null },
    { t: 'input', input: { ...neutral(), fly: 1 }, body: null },
    { t: 'frame', frame: { match: { ...match, fighters: [{ ...fighter, vy: undefined as unknown as number }, fighter] }, events: [], body: null } },
    { t: 'frame', frame: { match: { ...match, fighters: [{ ...fighter, action: 'dance' as never }, fighter] }, events: [], body: null } },
    profile('data:image/png;base64,abcd'), profile('data:image/jpeg;base64,' + oversized.toString('base64')),
  ]) {
    const joined = guest.wait('joined')
    await guest.room.connect(info.code)
    await joined
    const rejected = Promise.all([host.wait('left'), guest.wait('closed')])
    guest.room.send(invalid as Packet)
    assert.deepEqual(await rejected, [[], ['Invalid packet']])
  }
  assert.deepEqual(host.received, [])
  const joined = guest.wait('joined')
  await guest.room.connect(info.code)
  await joined
  const got = host.wait('packet')
  guest.room.send(profile(null))
  assert.deepEqual(await got, [profile(null)])
  const ended = guest.wait('closed')
  host.room.close()
  await ended
  await assert.rejects(once(get(link, options), 'response'), /ECONNREFUSED/)
})
