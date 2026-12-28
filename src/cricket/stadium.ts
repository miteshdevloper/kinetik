import * as T from 'three'
import { Mill, S } from '../art/metal'
import { venueMaterial } from '../art/ring'
import { BOUNDARY, MID_PITCH, type SuperOver } from './game'

const {sin,cos,PI} = Math
const TAU = PI*2
const navy='#10192b', beam='#26364c', trim='#487587', lime='#d3ff52'

function randomSource(seed:number) {
  return () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296
}

export function print(w:number,h:number,draw:(ctx:CanvasRenderingContext2D)=>void) {
  const c=document.createElement('canvas')
  c.width=w; c.height=h
  draw(c.getContext('2d')!)
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=4
  return tex
}

export function monogram(g:CanvasRenderingContext2D,x:number,y:number,size:number,color:string) {
  g.save()
  g.translate(x,y); g.scale(size/62,size/62)
  g.fillStyle=color
  g.fill(new Path2D('M13 3h12L12 45H0zM29 3h10L26 45H16zM47 3h15L40 23l11 22H37L27 24z'))
  g.restore()
}

function noiseMap() {
  const data=new Uint8Array(256*256*4)
  const rand=randomSource(613)
  for(let i=0;i<data.length;i++) data[i]=Math.floor(rand()*256)
  const tex=new T.DataTexture(data,256,256)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.generateMipmaps=tex.needsUpdate=true
  return tex
}

const vertexShader=`
  varying vec3 world;
  void main(){
    vec4 pos=modelMatrix*vec4(position,1.);
    world=pos.xyz;
    gl_Position=projectionMatrix*viewMatrix*pos;
  }`

function sky(noise:T.DataTexture) {
  return new T.Mesh(new T.SphereGeometry(116,32,18),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{noiseMap:{value:noise}},vertexShader,
    fragmentShader:`
      varying vec3 world;
      uniform sampler2D noiseMap;
      void main(){
        vec3 d=normalize(world-cameraPosition);
        float h=max(.001,d.y);
        vec3 color=mix(vec3(.99,.48,.36),vec3(.28,.29,.58),smoothstep(.02,.27,h));
        color=mix(color,vec3(.035,.08,.21),smoothstep(.16,.59,h));
        color=mix(color,vec3(.01,.03,.09),smoothstep(.55,.95,h));
        float sunset=smoothstep(-.35,.95,-d.x)*exp(-h*6.);
        color+=sunset*vec3(.86,.44,.19);
        vec2 p=d.xz/(h+.066)*vec2(.019,.031);
        vec4 a=texture2D(noiseMap,p), b=texture2D(noiseMap,p*3.1), c=texture2D(noiseMap,p*9.6);
        float f=.58*a.r+.27*b.g+.15*c.b;
        float veil=smoothstep(.42,.8,f)*(1.-smoothstep(.12,.7,h));
        color=mix(color,vec3(.65,.48,.69)+vec3(.4,.32,.08)*sunset,veil*.47);
        color+=vec3(.51,.62,.96)*pow(c.a,30.)*smoothstep(.23,.55,h);
        gl_FragColor=vec4(color,1.);
      }`,
  }))
}

/** The strip and outfield share a single surface. All markings, dirt,
 * footprints and shadows are in metres, so the two views agree. */
function ground(noise:T.DataTexture) {
  const mesh=new T.Mesh(new T.PlaneGeometry(160,160),new T.ShaderMaterial({
    uniforms:{
      noiseMap:{value:noise}, ball:{value:new T.Vector3()}, player:{value:new T.Vector3()},
      landing:{value:new T.Vector2(100,100)},
      bowler:{value:new T.Vector3()}, mid:{value:MID_PITCH}, rope:{value:BOUNDARY},
    },vertexShader,
    fragmentShader:`
      varying vec3 world;
      uniform sampler2D noiseMap;
      uniform vec3 ball, player, bowler;
      uniform vec2 landing;
      uniform float mid, rope;
      float line(float d,float width) {
        float aa=max(.001,fwidth(d)*.62);
        return 1.-smoothstep(width-aa,width+aa,abs(d));
      }
      float shade(vec2 p,vec2 a,vec2 size) {
        vec2 v=(p-a)*size;
        return exp(-dot(v,v));
      }
      float human(vec2 p,vec2 foot) {
        vec2 v=p-foot;
        float spread=shade(p,foot,vec2(1.54,1.94));
        float left=shade(v,vec2(-.42,.22),vec2(1.,2.4));
        float right=shade(v,vec2(.56,.24),vec2(.96,2.2));
        return .47*spread+.18*max(left,right);
      }
      void main(){
        vec2 p=world.xz;
        vec2 q=p-vec2(0.,mid);
        float r=length(q);
        vec4 broad=texture2D(noiseMap,q*.0037);
        vec4 coarse=texture2D(noiseMap,q*.033);
        vec4 grit=texture2D(noiseMap,q*.45);
        vec4 grass=texture2D(noiseMap,q*vec2(.67,.19));
        vec4 dust=texture2D(noiseMap,q*1.07);
        float edge=max(abs(p.x)-1.57,abs(q.y)-11.6);
        float mow=sin((q.y+.37*q.x)*.82);
        float other=sin((q.x-.37*q.y)*.82);
        float stripe=.041*smoothstep(-.07,.07,mow)+.023*smoothstep(-.07,.07,other);
        vec3 turf=mix(vec3(.087,.35,.25),vec3(.27,.585,.31),broad.r*.4+.42);
        turf+=vec3(.7,1.,.34)*(stripe+.25*(grass.r-.5)+.2*(grit.b-.5)+.087*(coarse.g-.5));
        turf*=.91+.16*broad.a-.18*smoothstep(36.,54.,r);
        turf+=vec3(.03,.07,.011)*step(abs(p.x),3.9)*step(abs(q.y),12.);
        float circle=line(r-27.,.05)*step(.34,fract(atan(q.y,q.x)*24.03));
        turf=mix(turf,vec3(.96,1.,.97),.82*max(circle,line(r-rope,.047)));
        float wear=1.-smoothstep(0.,1.68,abs(abs(q.y)-8.8));
        float scuff=wear*(1.-smoothstep(.03,1.42,abs(p.x)))*(.4+coarse.b);
        vec3 clay=mix(vec3(.7,.55,.365),vec3(.93,.799,.529),broad.b*.41+coarse.g*.19+.24);
        float spots=smoothstep(.48,.77,grit.g*.42+coarse.a*.37+dust.r*.21);
        clay+=vec3(.92,.82,.61)*(.24*(grit.g-.5)+.18*(dust.a-.5)+.09*(coarse.r-.5));
        clay-=vec3(.12,.13,.096)*spots*(.59+scuff*1.4);
        clay-=vec3(.047,.063,.073)*scuff;
        clay+=.027*texture2D(noiseMap,p*vec2(.55,.01)).r;
        float border=smoothstep(-.014,.026,edge+.033*(grass.b-.5));
        vec3 base=mix(clay,turf,border);
        float z=abs(q.y);
        float crease=max(line(z-8.89,.032)*step(abs(p.x),1.935),
          max(line(z-10.11,.03)*step(abs(p.x),1.32),line(abs(p.x)-1.32,.028)*step(8.86,z)*step(z,11.58)));
        crease=max(crease,line(abs(p.x)-.275,.023)*step(8.61,z)*step(z,8.89));
        base=mix(base,vec3(.998,.99,.925),crease*(.81+.18*grit.a));
        float light=1.-.23*smoothstep(26.,60.,r);
        base*=light;
        float shadow=max(human(p,player.xz),human(p,bowler.xz));
        shadow=max(shadow,.5*shade(vec2(p.x,z),vec2(0.,10.11),vec2(2.9,7.)));
        float contact=shade(p,ball.xz,vec2(9.,12.)/(1.+ball.y*1.3));
        shadow=max(shadow,(.61/(1.+ball.y*1.8))*contact);
        base*=1.-shadow*vec3(1.,.94,.81);
        float spot=length(p-landing);
        float ring=max(line(spot-.48,.065),line(spot,.10));
        base=mix(base,vec3(.025,.08,.08),.82*(1.-smoothstep(.54,.65,spot)));
        base=mix(base,vec3(.82,1.,.17),ring);
        gl_FragColor=vec4(base,1.);
      }`,
  }))
  mesh.rotation.x=-PI/2
  mesh.position.z=MID_PITCH
  return mesh
}

function stands() {
  const rand=randomSource(282)
  const crowd=print(2048,384,g=>{
    g.fillStyle='#10152b';g.fillRect(0,0,2048,384)
    const colors=['#b1cef6','#42659b','#e75c39','#1c92b2','#c8d570','#596c92','#ffb36b','#63b4e5','#b495da','#f4f4e5']
    for(let r=0;r<20;r++) {
      const y=r*19+11
      g.fillStyle='#263049'
      g.fillRect(0,y+3,2048,3)
      for(let j=0;j<142;j++) {
        const x=j*14.45+rand()*6
        if((j%47)<3) {
          g.fillStyle=r%2?'#3d536e':'#243850'
          g.fillRect(x-3,y,16,8)
          continue
        }
        if(rand()<.065)continue
        g.globalAlpha=rand()*.6+.37
        g.fillStyle=colors[Math.floor(rand()*colors.length)]
        g.beginPath();g.ellipse(x,y+rand()*3,6.1,8.7,0,0,TAU);g.fill()
        g.fillStyle=rand()<.4?'#171e32':rand()<.6?'#e7b083':'#785249'
        g.beginPath();g.arc(x,y-6,4,0,TAU);g.fill()
        if(rand()<.037){
          g.fillStyle='#eefeff';g.fillRect(x+5,y-6,3,3)
        }
      }
      g.globalAlpha=1
      g.fillStyle='#070b1d73';g.fillRect(0,y+4,2048,8)
    }
    const shade=g.createLinearGradient(0,0,0,384)
    shade.addColorStop(0,'#020b24c9');shade.addColorStop(.7,'#07203c27');shade.addColorStop(1,'#09112940')
    g.fillStyle=shade;g.fillRect(0,0,2048,384)
  })
  const led=print(2048,96,g=>{
    g.fillStyle='#101a29';g.fillRect(0,0,2048,96)
    const signs=['KINETIK','SUPER OVER','KINETIK','PLAY BIG']
    for(let i=0;i<4;i++){
      g.save()
      g.translate(i*512+256,48);g.transform(1,0,-.21,1,0,0)
      if(i%2) {
        g.fillStyle=i===1?lime:'#ff622e'
        g.fillRect(-236,-48,472,96)
      } else monogram(g,-194,-32,78,lime)
      g.fillStyle=i%2?navy:'white'
      g.font='900 62px Arial, sans-serif'
      g.textAlign='center';g.textBaseline='middle'
      g.fillText(signs[i],i%2?0:38,3,415)
      g.restore()
    }
  })
  const rows=new T.Group()
  rows.position.z=MID_PITCH
  const band=(r:number,end:number,bottom:number,height:number,tex:T.Texture,repeats:number)=>{
    const m=tex.clone()
    m.wrapS=T.RepeatWrapping
    m.repeat.x=-repeats
    m.needsUpdate=true
    const mesh=new T.Mesh(new T.CylinderGeometry(end,r,height,144,1,true),new T.MeshBasicMaterial({map:m,side:T.BackSide}))
    mesh.position.y=bottom+height/2
    rows.add(mesh)
  }
  band(56.3,56.3,0,1.24,led,13)
  band(57,63,1.17,4.86,crowd,9)
  band(61.5,61.5,5.96,1.03,led,17)
  band(62,70,6.98,5.56,crowd,10)
  const m=new Mill()
  const ring=(radius:number,bottom:number,h:number,color:string,lit=false)=>{
    m.part(new T.CylinderGeometry(radius,radius,h,120,1,true),color,lit?S.light:S.soft,[0,bottom+h/2,0])
  }
  ring(56.4,1.22,.14,'#74beff',true)
  ring(62,5.57,.5,navy);ring(61.4,5.92,.08,'#6eacff',true)
  ring(61.4,6.98,.06,'#d2ecff',true)
  ring(69.6,12.15,.69,navy)
  ring(69.35,12.35,.07,'#a9dede',true)
  // The rope and segmented cushion sit on the outfield in front of the wall.
  for(let i=0;i<112;i++) {
    m.transform([0,0,0],[0,i*TAU/112,0])
    m.box([0,.09,-BOUNDARY],[2.67,.18,.22],i%2?'#dcff56':'#f6f8ed',S.soft,0)
    m.end()
  }
  const count=40
  for(let i=0;i<count;i++) {
    const x=60*Math.tan(PI/count), step=i*TAU/count
    m.transform([0,0,0],[0,step,0])
    m.rod([0,5.62,-63],[0,13.48,-70],.18,beam)
    m.rod([0,10.04,-68],[0,14.58,-62],.13,trim)
    const a=14.16+.99*Math.sin(step*4)
    m.panel([[-x,a,-60],[0,a+.8,-60],[x,a,-60]],
      [[-x*1.2,12.65,-72],[0,13.09,-72],[x*1.2,12.65,-72]],i%2?'#355175':'#263c61',S.enamel,true)
    m.line([[-x,a,-60],[0,a+.8,-60],[x,a,-60]],.129,'#6ecbff',S.light)
    m.rod([0,13.05,-72],[0,a+.75,-60],.11,beam)
    m.rod([0,a+.8,-60],[0,a+2.38,-65],.045,trim)
    m.rod([0,a+2.38,-65],[0,12.82,-72],.045,trim)
    m.rod([0,12.18,-66],[0,a+2.52,-65],.096,beam)
    m.box([0,a+2.62,-65],[.19,.16,.19],'#ff573a',S.light,0)
    // Flag poles, aisle lamps and entrance tunnels break up the repeating tiers.
    if(i%2) {
      m.rod([0,6.98,-61.8],[0,9.36,-61.8],.042,'#b3d4ff')
      m.panel([[0,9.39,-61.8],[.86,9.58,-61.53],[1.71,9.37,-61.65]],
        [[0,8.41,-61.8],[.86,8.58,-61.53],[1.66,8.37,-61.65]],i%4===1?'#ff7135':lime)
    }
    m.box([0,2.16,-57.9],[3,1.87,1.84],navy,S.soft,0)
    m.box([0,2.98,-56.92],[2.77,.073,.08],'#bddfff',S.light,0)
    m.end()
  }
  const bank=print(512,208,g=>{
    g.fillStyle='#345382';g.fillRect(0,0,512,208)
    g.shadowBlur=17;g.shadowColor='#a7e2ff'
    for(let i=0;i<12;i++)for(let k=0;k<5;k++){
      g.fillStyle='#efffff'
      g.beginPath();g.arc(24+i*42,22+k*41,17,0,TAU);g.fill()
    }
  })
  const glow=print(256,256,g=>{
    const bloom=g.createRadialGradient(128,128,0,128,128,128)
    for(const [r,c] of [[0,'#f8ffff'],[.1,'#c5eaffac'],[.21,'#88cfff55'],[.52,'#4987fa1e'],[1,'#4675fc00']] as const)bloom.addColorStop(r,c)
    g.fillStyle=bloom;g.fillRect(0,0,256,256)
  })
  const glare=new T.SpriteMaterial({map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending})
  const panel=new T.Mesh(new T.PlaneGeometry(10.6,4.38),new T.MeshBasicMaterial({map:bank}))
  for(let i=0;i<6;i++) {
    const a=(i+.5)*TAU/6, y=19.2
    m.transform([0,0,0],[0,a,0])
    m.box([0,y,-67.45],[11,4.73,.55],beam,S.enamel,0)
    for(const s of [-1,1]) {
      m.rod([s*2.35,9,-67],[s*1.72,y,-67],.15,beam)
      m.rod([s*2,12,-67],[-s*1.7,y,-67],.086,trim)
    }
    m.end()
    const lights=panel.clone(), halo=new T.Sprite(glare)
    lights.position.set(-sin(a)*67,y,-cos(a)*67)
    lights.rotation.y=a
    halo.scale.set(36,27,1)
    halo.position.set(-sin(a)*65.84,y,-cos(a)*65.84)
    rows.add(lights,halo)
  }
  // A dark sight screen directly behind the bowler keeps the seam visible.
  m.box([0,3.5,-54.8],[12.5,7.05,.27],navy,S.soft,0)
  for(const d of [-1,1])m.box([6.18*d,3.55,-54.6],[.082,7.1,.17],lime,S.light,0)
  m.box([0,9,-55],[13.44,4.61,.73],'#090e1c',S.soft,0)
  m.box([0,11.31,-55],[13.51,.085,.77],lime,S.light,0)
  rows.add(m.mesh(venueMaterial(),'Floodlit stands'))
  return rows
}

function screen() {
  const tex=print(768,240,()=>{})
  const board=new T.Mesh(new T.PlaneGeometry(13.05,4.16),new T.MeshBasicMaterial({map:tex}))
  board.position.set(0,9,MID_PITCH-54.54)
  const g=(tex.image as HTMLCanvasElement).getContext('2d')!
  let last=''
  return {
    board,
    update(game:SuperOver|null) {
      const boundary=game?.result?.runs
      const prompt=boundary===6?'SIX!':boundary===4?'FOUR!':game?`${game.runs} RUN${game.runs===1?'':'S'}`:'SUPER OVER'
      const sub=game?`BALL  ${game.index+1} / ${game.balls.length}`:'KINETIK'
      if(last===prompt+sub)return
      last=prompt+sub
      g.fillStyle='#0a1020';g.fillRect(0,0,768,240)
      monogram(g,35,63,147,lime)
      g.textAlign='center'
      g.fillStyle=lime;g.font='900 54px Arial'
      g.fillText(sub,466,82)
      g.fillStyle='white';g.font='900 104px Arial'
      g.fillText(prompt,466,190,538)
      tex.needsUpdate=true
    },
  }
}

export class Stadium {
  readonly root=new T.Scene()
  private noise=noiseMap()
  private grass=ground(this.noise)
  private stands=stands()
  private screen=screen()
  constructor() {
    this.root.add(sky(this.noise),this.grass,this.stands,this.screen.board)
  }
  update(game:SuperOver|null,ball:T.Vector3,player:T.Vector3,bowler:T.Vector3) {
    const u=this.grass.material.uniforms
    if(game&&!game.walkIn&&!game.reviewing&&game.time<=game.delivery.bounce){
      const p=game.bouncePoint
      u.landing.value.set(p.x,p.z)
    }else u.landing.value.set(100,100)
    u.ball.value.copy(ball)
    u.player.value.copy(player)
    u.bowler.value.copy(bowler)
    this.stands.rotation.y=game?0:.83
    this.screen.board.visible=!!game
    this.screen.update(game)
  }
}

/** Keep the character in focus on the setup screens. The distant stands
 * only need to be photographed again when the framing changes. */
export class StadiumPreview {
  private buffer=new T.WebGLRenderTarget(1,1)
  private aspect=0
  private studio=false
  readonly mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{sceneMap:{value:this.buffer.texture}},
    depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,1.,1.); }`,
    fragmentShader:`
      varying vec2 v;
      uniform sampler2D sceneMap;
      void main() {
        vec2 s=1.4/vec2(textureSize(sceneMap,0));
        vec3 color=texture2D(sceneMap,v).rgb*.2;
        for (int i=0;i<8;i++) {
          float a=6.283185*float(i)/8.;
          color+=.1*texture2D(sceneMap,v+s*vec2(cos(a),sin(a))).rgb;
        }
        color=color*vec3(.68,.74,.84)+vec3(.002,.012,.024);
        gl_FragColor=vec4(color,1.);
      }`,
  }))
  constructor() {
    this.mesh.renderOrder=-100
    this.mesh.frustumCulled=false
  }
  invalidate() { this.aspect=0 }
  capture(renderer:T.WebGLRenderer,field:Stadium,camera:T.PerspectiveCamera,studio:boolean) {
    if(this.aspect===camera.aspect&&this.studio===studio)return
    this.aspect=camera.aspect
    this.studio=studio
    const h=Math.min(342,Math.round(684/this.aspect))
    this.buffer.setSize(Math.max(1,Math.round(h*this.aspect)),Math.max(1,h))
    const last=renderer.getRenderTarget()
    renderer.setRenderTarget(this.buffer)
    renderer.render(field.root,camera)
    renderer.setRenderTarget(last)
  }
}
