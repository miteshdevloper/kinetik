import * as CANNON from 'cannon-es'
import type { Fighter, Pair } from './contracts.ts'
import { BAGS, EDGE, GATE, ROPES, TERRACE, bound } from './world.ts'

/**
 * Deterministic 60 Hz rigid-body world (cannon-es). The simulation stays
 * host-authoritative: guests never step this world, they receive snapshots.
 * Fighters are frictionless spheres so gravity, jump arcs, dive trajectories,
 * knockback launches, rope stops, bag collisions and body-to-body contact all
 * come from the solver. A final hard-contact projection removes the residual
 * penetration a velocity solver allows, so the serialized positions are exact:
 * feet never sink, ring limits are never crossed and fighters never overlap.
 */
export const GRAVITY = 30
export const BODY_RADIUS = .34
export const FIXED_STEP = 1 / 60
/** Centre of a fighter's collision sphere above their feet. */
export const CENTER = BODY_RADIUS
/** Minimum centre distance between two grounded fighters (two radii + epsilon). */
export const MIN_SEPARATION = BODY_RADIUS * 2 + .0002
const REST_EPS = .0012

interface Snapshot {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
}

export class Physics {
  readonly world: CANNON.World
  readonly limit: number
  private bodies: CANNON.Body[] = []
  private last: Snapshot[] = []
  private readonly active: number

  constructor(readonly roam = false) {
    this.limit = roam ? TERRACE - .5 : EDGE
    const world = this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -GRAVITY, 0) })
    world.broadphase = new CANNON.SAPBroadphase(world)
    world.allowSleep = false
    world.defaultContactMaterial.friction = 0
    world.defaultContactMaterial.restitution = 0
    const solver = world.solver as CANNON.GSSolver
    solver.iterations = 16
    solver.tolerance = .0005
    this.floor()
    if (roam) {
      this.walls(TERRACE - .5)
      this.ropes()
    } else {
      this.walls(EDGE)
    }
    // Round padded bags: a slightly larger box keeps the fighter's sphere at
    // roughly the old .65 m clearance on the flats and corners.
    for (const bag of BAGS) this.box([bag.x, .95, bag.z], [.3, .95, .3])
    const count = this.active = roam ? 1 : 2
    for (let i = 0; i < count; i++) {
      const body = new CANNON.Body({
        mass: 1, fixedRotation: true, allowSleep: false,
        linearDamping: 0, angularDamping: 1,
        shape: new CANNON.Sphere(BODY_RADIUS),
      })
      body.updateMassProperties()
      body.position.set(i ? 1.35 : -1.35, CENTER, 0)
      body.previousPosition.copy(body.position)
      world.addBody(body)
      this.bodies.push(body)
      this.last.push({ x: NaN, y: NaN, z: NaN, vx: NaN, vy: NaN, vz: NaN })
    }
  }

  private floor() {
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() })
    body.quaternion.setFromEuler(-Math.PI / 2, 0, 0)
    this.world.addBody(body)
  }

  private box(position: [number, number, number], half: [number, number, number]) {
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(...half)) })
    body.position.set(...position)
    body.aabbNeedsUpdate = true
    this.world.addBody(body)
    return body
  }

  /** Invisible containment walls. Inner faces sit one radius outside the play limit. */
  private walls(limit: number) {
    const reach = limit + BODY_RADIUS, thick = .7, height = 9
    for (const side of [-1, 1]) {
      this.box([side * (reach + thick / 2), height / 2, 0], [thick / 2, height / 2, reach + thick])
      this.box([0, height / 2, side * (reach + thick / 2)], [reach + thick, height / 2, thick / 2])
    }
  }

  /** Solid rope pads on the four sides, open at the gates, matching the rendered ring. */
  private ropes() {
    const half = (ROPES - GATE) / 2, middle = (GATE + ROPES) / 2, height = 7, thick = .095
    for (const side of [-1, 1]) for (const dir of [-1, 1]) {
      this.box([dir * middle, height / 2, side * ROPES], [half, height / 2, thick])
      this.box([side * ROPES, height / 2, dir * middle], [thick, height / 2, half])
    }
  }

  /** Teleport both bodies to the authoritative state (round start, reset, constructor). */
  reset(fighters: Pair<Fighter>) {
    for (let i = 0; i < this.active; i++) {
      const f = fighters[i], body = this.bodies[i]
      const y = Math.max(0, f.y) + CENTER
      body.position.set(f.x, y, f.z)
      body.previousPosition.set(f.x, y, f.z)
      body.interpolatedPosition.set(f.x, y, f.z)
      body.velocity.set(0, 0, 0)
      body.force.set(0, 0, 0)
      body.torque.set(0, 0, 0)
      body.aabbNeedsUpdate = true
      f.vx = f.vy = f.vz = 0
      this.last[i] = { x: f.x, y, z: f.z, vx: 0, vy: 0, vz: 0 }
    }
  }

  /** Keep a horizontal position inside the play limit. Returns true if it was already legal. */
  private inside(x: number, z: number) {
    return Math.abs(x) <= this.limit && Math.abs(z) <= this.limit
  }

  private contain(s: Snapshot) {
    const lim = this.limit
    if (s.x > lim) { s.x = lim; if (s.vx > 0) s.vx = 0 }
    else if (s.x < -lim) { s.x = -lim; if (s.vx < 0) s.vx = 0 }
    if (s.z > lim) { s.z = lim; if (s.vz > 0) s.vz = 0 }
    else if (s.z < -lim) { s.z = -lim; if (s.vz < 0) s.vz = 0 }
  }

  /**
   * Strict sphere-vs-sphere separation. Only acts along the horizontal plane so
   * a jump can still clear an opponent once its centre is a full diameter higher.
   */
  private separate(a: Snapshot, b: Snapshot) {
    for (let iter = 0; iter < 8; iter++) {
      const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y
      if (Math.abs(dy) >= MIN_SEPARATION) return
      const need = Math.sqrt(MIN_SEPARATION * MIN_SEPARATION - dy * dy)
      let d = Math.hypot(dx, dz)
      let nx: number, nz: number
      if (d < 1e-9) { nx = 1; nz = 0; d = 0 } else { nx = dx / d; nz = dz / d }
      const overlap = need - d
      if (overlap <= 1e-7) return
      if (iter === 0) {
        // Inelastic contact: remove the closing speed along the contact normal.
        const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz
        if (closing < 0) {
          const share = closing / 2
          a.vx += nx * share; a.vz += nz * share
          b.vx -= nx * share; b.vz -= nz * share
        }
      }
      const ax = a.x - nx * overlap / 2, az = a.z - nz * overlap / 2
      const bx = b.x + nx * overlap / 2, bz = b.z + nz * overlap / 2
      const aFree = this.inside(ax, az), bFree = this.inside(bx, bz)
      if (aFree && bFree) {
        a.x = ax; a.z = az; b.x = bx; b.z = bz
      } else if (aFree) {
        // Opponent is pinned against the ropes: the free fighter yields fully.
        a.x -= nx * overlap; a.z -= nz * overlap
      } else if (bFree) {
        b.x += nx * overlap; b.z += nz * overlap
      } else {
        a.x = bound(ax, this.limit); a.z = bound(az, this.limit)
        b.x = bound(bx, this.limit); b.z = bound(bz, this.limit)
      }
    }
  }

  /** Advance one fixed 60 Hz step, reading and writing the serialized fighter fields. */
  step(fighters: Pair<Fighter>) {
    const n = this.active
    for (let i = 0; i < n; i++) {
      const f = fighters[i], body = this.bodies[i], seen = this.last[i]
      const cy = Math.max(0, f.y) + CENTER
      // Direct edits to the state (jump launches, knockback, tests, round resets)
      // win over the cache and teleport the body before the solver runs.
      if (Math.abs(f.x - seen.x) > 1e-9 || Math.abs(cy - seen.y) > 1e-9 || Math.abs(f.z - seen.z) > 1e-9) {
        body.position.set(f.x, cy, f.z)
        body.previousPosition.set(f.x, cy, f.z)
        body.interpolatedPosition.set(f.x, cy, f.z)
        body.aabbNeedsUpdate = true
      }
      if (Math.abs(f.vx - seen.vx) > 1e-9 || Math.abs(f.vy - seen.vy) > 1e-9 || Math.abs(f.vz - seen.vz) > 1e-9) {
        body.velocity.set(f.vx, f.vy, f.vz)
      }
    }

    this.world.step(FIXED_STEP)

    const st: Snapshot[] = []
    for (let i = 0; i < n; i++) {
      const body = this.bodies[i]
      let x = body.position.x, y = body.position.y - CENTER, z = body.position.z
      let vx = body.velocity.x, vy = body.velocity.y, vz = body.velocity.z
      if (!Number.isFinite(x + y + z + vx + vy + vz)) {
        x = Number.isFinite(x) ? bound(x, this.limit) : 0
        z = Number.isFinite(z) ? bound(z, this.limit) : 0
        y = 0; vx = vy = vz = 0
      }
      // Rest exactly on the floor, and never below it.
      if (y <= REST_EPS && vy <= .02) { y = 0; vy = 0 }
      else if (y < 0) { y = 0; if (vy < 0) vy = 0 }
      const s: Snapshot = { x, y, z, vx, vy, vz }
      this.contain(s)
      st.push(s)
    }
    if (n === 2) this.separate(st[0], st[1])

    for (let i = 0; i < n; i++) {
      const f = fighters[i], body = this.bodies[i], s = st[i]
      const cy = s.y + CENTER
      f.x = s.x; f.y = s.y; f.z = s.z
      f.vx = s.vx; f.vy = s.vy; f.vz = s.vz
      body.position.set(s.x, cy, s.z)
      body.velocity.set(s.vx, s.vy, s.vz)
      body.aabbNeedsUpdate = true
      this.last[i] = { x: s.x, y: cy, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz }
    }
  }
}
