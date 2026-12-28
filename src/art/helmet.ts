import * as T from 'three'
import { Mill, S, type Point } from './metal'
import { looks, paint as p } from './palette'

/** Local coordinates for the helmet parts are millimetres, visor looking along +Z. */
function halves(m: Mill, draw: () => void) {
  for (const sign of [-1, 1]) {
    m.transform([0,0,0], [0,0,0], [sign,1,1])
    draw()
    m.end()
  }
}

function cowl(id: number) {
  const a = looks[id], m = new Mill()
  const light = id === 1 || id === 3
  m.transform([0,0,0],[0,0,0],[.001,.001,.001])
  m.shell([
    [-163,58,84,-2,0,.38],[-149,84,103,-6],[-94,115,127,-10],[-41,135,144,-15],
    [25,139,143,-14],[82,133,138,-19],[120,115,124,-25],[151,83,95,-21],[166,40,50,-18],[169,5,12,-17],
  ], p.rubber, S.soft, .88, 24)
  m.shell([
    [43,137,151,-11],[59,143,158,-12],[92,137,150,-16],
    [135,111,126,-19],[160,72,91,-19],[171,36,62,-18],[174,7,24,-18],
  ], id === 2 ? p.ink : a.shell, S.enamel, .8, 24, false)
  // Rear occipital louvres and hinge stacks.
  for (let j=0;j<3;j++) {
    m.box([0,-75+j*32,-144-j*8],[137+j*20,28,34],j===1?p.iron:p.rubber,S.metal,8,[-.24,0,0])
    m.box([0,-78+j*32,-162-j*8],[110+j*18,5,6],p.ink,S.soft,1)
  }
  halves(m, () => {
    m.plate([[86,110,95],[121,101,50],[145,80,-12],[157,45,-132],[121,111,-129],[84,152,-62],[69,161,12]],
      [12,12,1], light?a.shell:p.iron)
    m.plate([[131,58,26],[149,49,-30],[163,53,-126],[137,-65,-143],[114,-122,-77],[124,-48,20]],
      [23,1,0], p.iron, S.metal)
    m.plate([[106,-37,76],[138,-44,27],[134,-110,-9],[77,-157,48],[55,-155,98]],
      [12,-6,1], a.dark)
    m.line([[117,-42,75],[128,-58,49],[121,-103,16],[87,-132,36]],5,p.ink,S.soft)
    m.line([[113,-57,78],[119,-69,62],[113,-98,46],[86,-124,53]],3,a.light,S.light)
    // Disc comms unit with concentric channels and a service lock.
    const disc = (x:number, x2:number, radius:number, color:string, s:number, detail=20) =>
      m.rod([x,-17,-18],[x2,-17,-18],radius,color,s,radius*.97,detail)
    disc(123,148,63,p.ink,S.soft)
    disc(146,154,55,p.steel,S.metal)
    disc(154,160,51,a.dark,S.enamel)
    disc(159,163,43,p.ink,S.soft)
    disc(163,165,39,a.light,S.light)
    disc(165,171,35,light?a.shell:p.iron,S.enamel,10)
    disc(171,173,22,p.rubber,S.metal,8)
    disc(173,175,14,p.iron,S.metal,6)
    disc(175,177,8,a.light,S.light,6)
    for (let i = 0;i<3;i++)
      m.box([151,-45-i*9,-80-i*9],[14,18,5],a.band,S.enamel,1,[-.5,0,0])
    // Forehead planes, continued into the narrow temple rim.
    m.plate([[0,60,158],[49,64,149],[99,74,125],[151,95,23],[154,67,2],
      [114,43,86],[99,45,124],[55,40,150],[0,28,163]], [0,10,14],a.trim)
    m.plate([[0,66,154],[47,70,147],[101,83,119],[122,116,61],[94,144,33],[35,166,35],[0,164,52]],
      [2,5,13], a.shell)
    m.line([[12,71,157],[28,100,140],[34,135,109],[38,158,60],[33,174,10],[26,176,-48]],3,p.rubber,S.soft)
    m.line([[52,78,145],[75,89,135],[107,103,103]],2.1,light?p.iron:a.trim)
    m.plate([[99,57,108],[135,74,59],[154,61,17],[150,4,21],[131,-34,43],[112,-36,88],[105,7,109]],
      [12,0,5],light?a.shell:p.iron)
    m.rod([135,40,65],[142,40,71],8,p.ink,S.metal,8,8)
    m.rod([142,40,71],[144,40,73],4,p.bolt,S.metal,4,6)
    if (id === 0) {
      // Staggered blade-like heat fins swept away from the face.
      for (let j=0;j<3;j++) {
        const x = 57+j*41, y = 132-j*22
        m.plate([[x-21,y+22,80-j*22],[x+8,y+32,37-j*10],[x+20,y+40,-67],
          [x+15,y+57-j*21,-202-j*22],[x+13,y-22,-145],[x+9,y-44,8]],
        [20,9,3],j===1?p.rubber:a.shell)
        m.line([[x+10,y+36,25-j*10],[x+22,y+44,-76],[x+15,y+57-j*21,-197-j*22]],
          3.6,j===0?a.trim:p.iron,S.metal)
      }
      m.plate([[94,70,116],[124,91,99],[153,108,67],[180,126,-65],[153,74,-30],[145,56,39]],
        [10,15,7], a.shell)
    } else if (id === 1) {
      m.plate([[111,60,90],[136,124,31],[142,171,-61],[125,198,-195],[121,131,-164],[116,82,-60]],
        [14,13,0], a.trim)
      m.plate([[141,52,39],[153,94,-18],[154,126,-78],[156,156,-175],[138,79,-115]],
        [13,8,1], a.dark)
      m.line([[151,62,20],[158,103,-50],[156,151,-169]],3.7,a.light,S.light)
      m.plate([[140,42,17],[156,55,5],[173,72,-28],[170,77,-173],[148,29,-83]], [14,3,2],a.shell)
      m.plate([[45,76,151],[75,101,129],[87,144,71],[64,167,27],[52,126,104]], [5,11,1],a.dark)
      m.line([[55,87,145],[71,109,123],[79,140,85]],3.1,a.light,S.light)
    } else if (id === 2) {
      m.rod([100,64,79],[170,144,96],45,a.trim,S.metal,32,8)
      m.rod([167,138,96],[181,218,78],33,a.trim,S.metal,20,8)
      m.rod([181,216,79],[157,285,20],20,a.trim,S.metal,1,8)
      m.rod([97,64,82],[133,98,91],48,p.ink,S.metal,45,10)
      m.plate([[94,45,130],[131,75,65],[205,81,-224],[180,14,-115],[144,-9,6]],[16,3,1],p.rubber)
      m.line([[94,45,131],[151,29,18],[184,19,-98],[205,81,-224]],4,a.trim)
    } else {
      for(let j=0;j<4;j++) {
        const y = 100-32*j
        m.plate([[120,y,48],[157,y+30,-29],[211-j*7,y+97,-148-j*17],[141,y-36,-98]],
          [18,10,2],j===0?a.trim:a.shell)
      }
    }
  })
  if (id === 3) {
    for (let j=0;j<6;j++) {
      const z = 96-j*42
      m.rod([0,120,z],[0,196 + Math.sin(.6*j)*50,z-64],29,a.shell,S.enamel,5,6)
      m.rod([0,160,z-28],[0,200 + Math.sin(.6*j)*50,z-64],13,a.light,S.light,3,6)
    }
  } else {
    m.panel([[-12,173,-5],[0,177,-6],[12,173,-5]],[[-7,68,157],[0,65,160],[7,68,157]],p.iron,S.metal,true)
    m.plate([[-14,80,157],[0,99,151],[14,80,157],[0,69,160]],[0,2,6],p.ink)
    m.line([[-7,81,159],[0,76,161],[8,85,158]],2.2,a.light,S.light)
  }
  return m.end()
}

function mask(id: number) {
  const a = looks[id], m = new Mill(), sleek = id===1 || id===3
  m.transform([0,0,0],[0,0,0],[.001,.001,.001])
  m.shell([[-155,60,81,39],[-134,71,103,35],[-55,108,121,26],[-7,126,132,22],[49,125,132,19],[67,104,112,10]],p.glass,S.lens,.77,22)
  halves(m, () => {
    const eye: Point[] = [[7,4,160],[35,15,158],[72,27,147],[100,36,125],[120,34,92]]
    const low: Point[] = [[7,1,160],[34,-8,158],[69,1,146],[98,16,124],[120,28,92]]
    if(sleek) {
      eye[0] = [0,17,160]; low[0] = [0,2,160]
      eye[1][1] = 19; low[1][1] = 3
      low[2][1] = 11
    }
    m.panel(eye,low,a.light,S.light)
    m.line(eye,1.7,p.white,S.light)
    m.plate([[0,28,165],[41,40,158],[95,48,139],[121,60,96],[118,36,104],
      [94,36,133],[65,28,154],[29,18,162],[0,9,166]], [1,2,7],sleek?a.shell:p.rubber)
    m.plate([[10,-28,163],[66,-13,151],[107,11,123],[124,21,81],[122,-33,66],
      [99,-59,88],[69,-49,130],[46,-43,151]], [10,0,7],sleek?a.shell:a.dark)
    m.line([[62,-19,151],[86,-7,136],[109,8,121]],3,a.trim)
    m.plate([[124,-18,87],[134,-23,52],[112,-97,41],[60,-153,110],[62,-98,123],[86,-66,113]],
      [15,0,7],a.shell)
    m.rod([114,-48,84],[121,-48,92],9,p.ink,S.metal,9,7)
    m.rod([121,-48,92],[124,-48,94],4,p.steel,S.metal,4,6)
    if(sleek) {
      m.plate([[0,-15,177],[33,-32,164],[81,-44,133],[66,-107,131],[30,-157,127],[0,-163,128]],
        [4,-3,13], a.shell)
      m.plate([[0,-26,180],[18,-39,172],[49,-56,157],[39,-100,152],[0,-135,149]],
        [1,1,9], p.iron)
      m.line([[4,-38,180],[18,-48,173],[28,-62,169],[18,-102,161]],3,a.light,S.light)
      for(let i=0;i<3;i++)
        m.line([[54+i*9,-58,155-i*6],[49+i*9,-83,150-i*6]],2.8,p.rubber,S.soft)
    } else {
      m.plate([[0,-16,185],[25,-28,178],[51,-43,156],[66,-120,128],[37,-152,133],[0,-156,140]],
        [3,0,17],p.rubber,S.soft)
      m.plate([[0,-109,164],[21,-114,161],[48,-116,148],[86,-84,115],[72,-125,120],[40,-160,128],[0,-168,133]],
        [7,-6,10],a.shell)
      m.plate([[0,-15,190],[19,-30,185],[41,-43,173],[86,-38,133],[65,-61,153],[27,-65,175],[0,-51,186]],
        [0,6,14],p.iron,S.metal)
      for(let j=0;j<4;j++) {
        const x = 6+j*16, z = 178-j*8, y = -59-j*2
        m.plate([[x,y,z],[x+13,y-4,z-4],[x+10,y-40+j*4,z-9],[x+4,y-46+j*4,z-8]],
          [4,1,6],j===3?a.trim:p.iron,S.metal)
        m.rod([x+2,y-5,z+1],[x+5,y-37+j*4,z-5],1.8,a.light,S.light,1.4,6)
      }
      m.plate([[66,-48,156],[90,-35,137],[77,-81,147],[63,-107,146]], [5,2,7],a.trim,S.metal)
    }
  })
  if (!sleek) m.plate([[-14,9,164],[0,0,170],[14,9,164],[8,-25,181],[0,-32,186],[-8,-25,181]],
    [0,0,10],p.iron,S.metal)
  return m.end()
}

/** A faceted helmet rim and fitted photo surface. The photo is not a floating billboard. */
function faceShape(scale: number, z: number) {
  const g = new T.PlaneGeometry(1,1,40,42), pos = g.attributes.position
  for (let i=0;i<pos.count;i++) {
    const u = pos.getX(i)*2, v = pos.getY(i)*2
    const x = u*Math.sqrt(1-.78*v*v)*(1+Math.min(v,0)*.21)
    const y = v*Math.sqrt(1-.17*u*u)
    const nose = Math.exp(-x*x*34 - (y+.13)*(y+.13)*15)*.023
    const bridge = Math.exp(-x*x*24 - (y-.04)*(y-.04)*6)*.009
    pos.setXYZ(i, x*.128*scale, -.037+y*.133*scale, z - .061*x*x - .027*y*y + nose + bridge)
    g.attributes.uv.setXY(i, (x*.94+1)/2, (y*.98+1)/2)
  }
  pos.needsUpdate = true
  g.computeVertexNormals()
  return g
}

export function helmet(id: number, material: T.ShaderMaterial) {
  const root = new T.Group()
  root.name = 'Helmet'
  root.add(cowl(id).mesh(material,'Crown'))
  const visor = mask(id).mesh(material,'Visor')
  const rim = new Mill().part(faceShape(1.08,.169),p.ink,S.soft).mesh(material,'Face seal')
  const screen = new T.Mesh(faceShape(1,.177), new T.MeshBasicMaterial({color:0xffffff}))
  screen.name = 'Custom face'
  rim.visible = screen.visible = false
  root.add(visor,rim,screen)
  let last = ''
  const setFace = (url: string|null) => {
    if ((url ?? '') === last) return
    last = url ?? ''
    const mat = screen.material
    mat.map?.dispose()
    mat.map = null
    visor.visible = true
    rim.visible = screen.visible = false
    if (!url) return
    new T.TextureLoader().load(url, tex => {
      if (last !== url) { tex.dispose(); return }
      tex.colorSpace = T.SRGBColorSpace
      tex.anisotropy = 4
      mat.map = tex
      mat.needsUpdate = true
      visor.visible = false
      rim.visible = screen.visible = true
    })
  }
  return { root, setFace, screen }
}
