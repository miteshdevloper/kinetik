import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

export type Point = [number, number, number]
// Section of a shell, from bottom to top: height, x/z radii, forward offset, side offset, brightness.
export type Section = [number, number, number, number?, number?, number?]
const origin: Point = [0, 0, 0]
const up = new T.Vector3(0, 1, 0)
const axis = new T.Vector3()
const rot = new T.Quaternion()
const coord = new T.Vector3()
const c = new T.Color()
const mat4 = new T.Matrix4()
const one = new T.Vector3(1, 1, 1)

/** Surface codes are packed with vertex albedo, so a whole articulated part is one draw. */
export const S = { cloth: 0, soft: 1, enamel: 2, metal: 3, light: 4, lens: 5, scarf: 6, ink: 7 } as const

export class Mill {
  private positions: number[] = []
  private normals: number[] = []
  private colors: number[] = []
  private indices: number[] = []
  private matrix = new T.Matrix4()
  private stack: T.Matrix4[] = []

  transform(at: Point, angles: Point = origin, scale: Point = [1, 1, 1]) {
    this.stack.push(this.matrix.clone())
    this.matrix.multiply(mat4.compose(new T.Vector3(...at), rot.setFromEuler(new T.Euler(...angles)), new T.Vector3(...scale)))
    return this
  }

  end() {
    this.matrix = this.stack.pop()!
    return this
  }

  /** Submit a temporary part, flattening local transforms and packing the material channels. */
  part(g: T.BufferGeometry, color: string, kind: number, at: Point = origin, rotation: Point | T.Quaternion = origin, scale?: Point) {
    const q = rotation instanceof T.Quaternion ? rotation : rot.setFromEuler(new T.Euler(...rotation))
    mat4.compose(coord.set(...at), q, scale ? new T.Vector3(...scale) : one).premultiply(this.matrix)
    const mirrored = mat4.determinant() < 0
    if (!g.attributes.normal) g.computeVertexNormals()
    g.applyMatrix4(mat4)
    const p = g.attributes.position, n = g.attributes.normal, tint = g.attributes.tint
    const start = this.positions.length / 3
    c.set(color).convertLinearToSRGB()
    for (let i = 0; i < p.count; i++) {
      const a = tint ? tint.getX(i) : 1
      this.positions.push(p.getX(i), p.getY(i), p.getZ(i))
      this.normals.push(n.getX(i), n.getY(i), n.getZ(i))
      this.colors.push(a * c.r, a * c.g, a * c.b, kind)
    }
    const count = g.index?.count ?? p.count
    for (let i = 0; i < count; i += 3) {
      const a = g.index ? g.index.getX(i) : i
      const b = g.index ? g.index.getX(i + 1) : i + 1
      const d = g.index ? g.index.getX(i + 2) : i + 2
      this.indices.push(start + a, start + (mirrored ? d : b), start + (mirrored ? b : d))
    }
    g.dispose()
    return this
  }

  /** Lathed superellipse with individually bevelled section profiles, for cloth and armour. */
  shell(rings: Section[], color: string, kind: number = S.enamel, squareness = .78, sides = 16, facets = false) {
    const points = [], tint = [], idx = []
    const pow = (v: number) => Math.sign(v) * Math.pow(Math.abs(v) < 1e-7 ? 0 : Math.abs(v), squareness)
    for (const [y, rx, rz, oz = 0, ox = 0, a = 1] of rings) {
      for (let i = 0; i < sides; i++) {
        const u = i * Math.PI * 2 / sides
        points.push(ox + rx * pow(Math.sin(u)), y, oz + rz * pow(Math.cos(u)))
        tint.push(a)
      }
    }
    for (let j = 0; j < rings.length - 1; j++) {
      for (let i = 0; i < sides; i++) {
        const a = j * sides + i, b = j * sides + ((i + 1) % sides)
        idx.push(a, b, a + sides, b, b + sides, a + sides)
      }
    }
    const last = (rings.length - 1) * sides
    for (let i = 1; i < sides - 1; i++) idx.push(0, i + 1, i, last, last + i, last + i + 1)
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    g.setAttribute('tint', new T.Float32BufferAttribute(tint, 1))
    g.setIndex(idx)
    return this.part(facets ? g.toNonIndexed() : g, color, kind)
  }

  ball(at: Point, radius: Point, color: string, kind: number = S.soft, angles: Point = origin, detail = 14) {
    return this.part(new T.SphereGeometry(1, detail, Math.max(6, Math.floor(detail * .65))), color, kind, at, angles, radius)
  }

  box(at: Point, size: Point, color: string, kind: number = S.enamel, bevel = .005, angles: Point = origin) {
    const g = bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new T.BoxGeometry(...size)
    return this.part(g, color, kind, at, angles)
  }

  rod(a: Point, b: Point, r: number, color: string, kind: number = S.metal, endR = r, detail = 10) {
    const delta = axis.set(b[0]-a[0], b[1]-a[1], b[2]-a[2])
    const len = delta.length()
    const mid: Point = [a[0] + delta.x / 2, a[1] + delta.y / 2, a[2] + delta.z / 2]
    return this.part(new T.CylinderGeometry(endR, r, len, detail), color, kind, mid, rot.setFromUnitVectors(up, delta.normalize()))
  }

  line(path: Point[], r: number, color: string, kind: number = S.metal) {
    for (let i = 1; i < path.length; i++) this.rod(path[i - 1], path[i], r, color, kind, r, 6)
    return this
  }

  /** Join upper/lower contours into a double sided custom panel; contours run left to right. */
  panel(upper: Point[], lower: Point[], color: string, kind: number = S.enamel, flat = false) {
    const v = [], idx = []
    for (let i = 0; i < upper.length; i++) {
      const j = i * 2
      v.push(...upper[i], ...lower[i])
      if (i) idx.push(j - 2, j - 1, j, j - 1, j + 1, j)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3))
    g.setIndex(idx)
    return this.part(flat ? g.toNonIndexed() : g, color, kind)
  }

  /** Closed bevel plate, outer loop of 3D points, thickness directed inwards. */
  plate(loop: Point[], normal: Point, color: string, kind: number = S.enamel, inset = .07) {
    const center = [0, 0, 0]
    for (const p of loop) for (let i = 0; i < 3; i++) center[i] += p[i] / loop.length
    const vs = [], tint = [], idx = []
    const n = loop.length
    for (let k = 0; k < 3; k++) {
      for (const p of loop) {
        for (let i = 0; i < 3; i++)
          vs.push(k === 0 ? p[i] - normal[i] : k === 1 ? p[i] - normal[i] * .32 : T.MathUtils.lerp(p[i], center[i], inset))
        tint.push(k === 0 ? .45 : k === 1 ? .84 : 1)
      }
    }
    for (let i = 0; i < n; i++) {
      for (let r = 0; r < 2; r++) {
        const j = i + n * r, b = (i + 1) % n + n * r
        idx.push(j, b, j + n, b, b + n, j + n)
      }
    }
    for (let i = 1; i < n - 1; i++) idx.push(2*n, 2*n+i, 2*n+i+1, 0, i+1, i)
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(vs, 3))
    g.setAttribute('tint', new T.Float32BufferAttribute(tint, 1))
    g.setIndex(idx)
    return this.part(g.toNonIndexed(), color, kind)
  }

  mesh(material: T.Material, name = '') {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('pigment', new T.Float32BufferAttribute(this.colors, 4))
    g.setIndex(this.indices)
    const compact = mergeVertices(g, .00001)
    g.dispose()
    compact.computeBoundingSphere()
    const mesh = new T.Mesh(compact, material)
    mesh.name = name
    return mesh
  }
}

/** Painted metal and fibre microsurface. Generated once and shared by both rigs. */
let grain: T.DataTexture | undefined
function surfaceMap() {
  if (grain) return grain
  let state = 1337
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const size = 512, data = new Uint8Array(size * size * 4)
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % size, y = Math.floor(i / 4 / size)
    data[i] = random() * 255
    data[i + 1] = 0
    data[i + 2] = 90 + 70 * Math.sin((x + y) * Math.PI / 4) * Math.sin((x - y) * Math.PI / 4) + random() * 82
    data[i + 3] = 255
  }
  for (let i = 0; i < 580; i++) {
    const len = random() ** 4 * 108 + 2
    const x = random() * size, y = random() * size, a = random() * 3
    for (let j = 0; j < len; j++) {
      const off = (((Math.floor(y + Math.sin(a) * j) & 511) * size + (Math.floor(x + Math.cos(a) * j) & 511)) * 4)
      data[off + 1] = random() * 240 * (1 - j / len)
    }
  }
  grain = new T.DataTexture(data, size, size)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.minFilter = T.LinearMipmapLinearFilter
  grain.magFilter = T.LinearFilter
  grain.generateMipmaps = grain.needsUpdate = true
  return grain
}

export function armorMaterial(accent: string, side: number) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      grain: { value: surfaceMap() },
      edgeColor: { value: new T.Color(accent).convertLinearToSRGB() },
      side: { value: side },
      impact: { value: 0 },
      boost: { value: 0 },
      lobby: { value: 1 },
      chest: { value: new T.Vector3() },
      chin: { value: new T.Vector3() },
    },
    vertexShader: `
      attribute vec4 pigment;
      varying vec4 ink;
      varying vec3 at, nrm, local, view, ln;
      void main(){
        ink = pigment;
        local = position;
        ln = normal;
        at = (modelMatrix * vec4(position,1.)).xyz;
        nrm = normalize(normalMatrix*normal);
        vec4 p = modelViewMatrix * vec4(position,1.);
        view = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      uniform vec3 edgeColor, chest, chin;
      uniform float side, impact, boost, lobby;
      varying vec4 ink;
      varying vec3 at, nrm, local, view, ln;
      float pow2(float n) {return n*n;}
      float sat(float n) {return clamp(n,0.,1.);}
      void main(){
        vec3 N = normalize(nrm), V = normalize(view);
        N *= dot(N,V) > 0. ? 1. : -1.;
        float facing = sat(dot(N,V));
        float rim = pow(1.0-facing,2.2);
        float kind = floor(ink.a+.5);
        bool cloth = kind == 0. || kind == 6.;
        bool rubber = kind == 1.;
        bool steel = kind == 3.;
        bool lens = kind == 5.;
        float shine = cloth ? .18 : (rubber ? .37 : (steel ? 1.18 : (lens ? 1.3 : .78)));
        vec3 weight = abs(ln);
        weight *= weight; weight *= weight;
        weight /= max(.001, dot(weight,vec3(1.)));
        vec3 p = local * (cloth ? 3.2 : 2.4);
        vec3 tex = texture2D(grain,p.xy).rgb*weight.z + texture2D(grain,p.zy).rgb*weight.x + texture2D(grain,p.xz).rgb*weight.y;
        float grit = tex.r-.5;
        vec3 base = ink.rgb;
        base *= 1. + (cloth ? (tex.b-.51) * .58 + .29*grit : .104*grit);
        vec3 key = normalize(vec3(.64*side, .84, .59));
        vec3 sun = normalize(vec3(-.84*side, .3, -.54));
        vec3 cool = vec3(.73,.85,1.);
        float k = dot(N,key), back = sat(dot(N,sun));
        float sky = N.y*.5+.5;
        vec3 light = vec3(.063,.08,.125) + vec3(.22,.27,.33)*sky + vec3(.93,.9,.95)*sat(k*.79+.11);
        float under = sat(-N.y-.24);
        light += edgeColor*(under*.21 + back*.48);
        vec3 H = normalize(key+V);
        vec3 R = reflect(-V,N);
        float spec = pow(sat(dot(N,H)), cloth ? 12. : (steel ? 37. : 64.));
        float edge = smoothstep(.55, .96, dot(N,normalize(sun + V*.52)));
        float rake = smoothstep(.69,.93,dot(N, normalize(vec3(.93*side,.39,-.32))));
        float focus = sat(1.02 - .67*max(0.,chest.y-at.y-.28)*lobby);
        vec3 outCol = base * light;
        // Long soft boxes above the ring and the narrow key reflected in the edge of a plate.
        float panel = smoothstep(.54,.63,R.y) * (.31 + .69*pow2(1.-abs(R.x))) * .26;
        float strip = smoothstep(.81,.95,R.x*side+.16*R.y) * .18;
        float glint = pow(sat(dot(R,normalize(vec3(-.63*side,.88,.11)))),17.);
        float floorLight = .08*smoothstep(.52,.85,-R.y);
        vec3 specColor = mix(vec3(1.),base,steel?.39:.13);
        outCol += (cool*(panel+strip+glint*.38) + specColor*spec*.63 + edgeColor*floorLight)*shine;
        outCol += (.1+shine*.14)*vec3(.5,.62,.91)*pow(sat(k),4.);
        outCol += edgeColor * (back*.24 + edge*.71 + rim*(.68-.5*N.x*side)) * (.43+shine);
        outCol += cool * rake * (.22+.27*shine);
        outCol += vec3(.27,.36,.56)*rim*shine;
        outCol += edgeColor*(rim*.86+.17)*boost;
        float chestDist = length((at - chest)*vec3(.94,1.,1.37));
        float chinDist = length(at - chin);
        float ao = mix(.61,1.,smoothstep(.12,.3,chestDist)) * mix(.52,1.,smoothstep(.09,.21,chinDist));
        outCol *= ao*focus;
        outCol = mix(outCol, .65 + .4*(1. - exp(-max(vec3(0.),outCol-.65)*2.45)),step(.65,outCol));
        if(!cloth && !rubber && !lens) outCol += (grit*.052 + tex.g*.37) * (.34+sky);
        if(kind==7.) outCol = base*(.45+.65*sat(k));
        if(kind==4.) outCol = base*(1.32+.26*boost) + vec3(.08+.23*boost);
        outCol += impact*vec3(1.,.89,.68);
        gl_FragColor = vec4(max(vec3(.012,.013,.023),outCol),1.);
      }`,
  })
}
