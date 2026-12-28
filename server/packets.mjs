// Runtime mirror of src/contracts.ts. Only JSON.parse results enter these checks.
const flag = x => typeof x === 'boolean'
const number = x => Number.isFinite(x) && Math.abs(x) <= 1e6
const count = x => number(x) && Number.isInteger(x) && x >= 0
const index = x => count(x) && x <= 255
const unit = x => number(x) && x >= 0 && x <= 1
const oneOf = (...choices) => x => choices.includes(x)
const seat = oneOf(0, 1)
const nullable = check => x => x === null || check(x)
const array = (check, min, max = min) => x =>
  Array.isArray(x) && x.length >= min && x.length <= max && x.every(check)

function record(required, optional = {}) {
  const fields = Object.entries(required)
  return x => x !== null && typeof x === 'object' && !Array.isArray(x)
    && fields.every(([key, check]) => Object.hasOwn(x, key) && check(x[key]))
    && Object.keys(x).every(key => Object.hasOwn(required, key)
      || (Object.hasOwn(optional, key) && optional[key](x[key])))
}

const attack = ['punch', 'kick', 'back', 'fly', 'burst']
const fighter = record({
  x: number, y: number, z: number, yaw: number, facing: oneOf(-1, 1), vx: number, vy: number, vz: number, hp: number, energy: number,
  wins: count, elapsed: number, duration: number, limb: seat, combo: count,
  action: oneOf(...attack, 'idle', 'walk', 'guard', 'roll', 'jump', 'hit', 'down', 'win'),
})
const match = record({
  fighters: array(fighter, 2), phase: oneOf('intro', 'fight', 'roundOver', 'over'),
  elapsed: number, clock: number, round: x => count(x) && x > 0,
  winner: nullable(seat), freeze: number,
})
const event = record({
  type: oneOf('swing', 'hit', 'block', 'roll', 'jump', 'land', 'ready', 'fight',
    'ko', 'timeout', 'end', 'charged'),
  seat,
}, { attack: oneOf(...attack), damage: number, technique: oneOf('perfect','counter') })
const joint = record({ x: number, y: number, z: number, visibility: unit })
const signedUnit = x => number(x) && Math.abs(x) <= 1
const body = nullable(record({ joints: array(joint, 33), weight: unit, rise: signedUnit, lift: unit, sway: signedUnit, flip: signedUnit }))
const input = record({
  move: signedUnit, depth: signedUnit, limb: nullable(seat),
  guard: flag, jump: flag, punch: flag, kick: flag, backKick: flag, fly: flag, roll: flag, burst: flag, assist: flag,
})

function jpeg(url) {
  const prefix = 'data:image/jpeg;base64,'
  if (typeof url !== 'string' || !url.startsWith(prefix)) return false
  const data = url.slice(prefix.length)
  if (data.length > 136536 || data.length % 4 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data)) return false
  const bytes = Buffer.from(data, 'base64')
  return bytes.length <= 100 * 1024 && bytes.toString('base64') === data
    && bytes.at(-2) === 255 && bytes.at(-1) === 217
}

const rules = new Map()
function packet(t, fields, sender) {
  const valid = record({ t: oneOf(t), ...fields })
  rules.set(t, (p, from) => (sender === undefined || sender === from) && valid(p))
}
packet('profile', { profile: record({ look: index, face: nullable(jpeg), motion: flag }) })
packet('gear', { look: index, motion: flag })
packet('stage', { stage: index }, 0)
const ruleset=record({overs:x=>count(x)&&x>=1&&x<=20,target:x=>count(x)&&x<=720})
packet('chase',{rules:x=>ruleset(x)&&x.target<=36*x.overs,seed:nullable(count)},0)
const swing=record({power:unit,aim:x=>number(x)&&Math.abs(x)<=Math.PI,delay:unit})
const tick=record({ball:x=>count(x)&&x<120,time:x=>number(x)&&x>=-7&&x<=9,
  dt:x=>unit(x)&&x<=.25,camera:flag,swing:nullable(swing),waiting:flag})
rules.set('bat',(p,from)=>record({t:oneOf('bat'),tick})(p)&&p.tick.ball%2===from)
packet('ready', { value: flag })
packet('start', { match }, 0)
packet('input', { input, body }, 1)
packet('frame', { frame: record({ match, events: array(event, 0, 128), body }) }, 0)
packet('pause', { value: flag })
packet('tracking', { waiting: flag })
packet('lobby', {})

/** @param {unknown} p @returns {p is import('../src/contracts.ts').Packet} */
export function validPacket(p, from) {
  return rules.get(p?.t)?.(p, from) === true
}
