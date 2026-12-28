import * as T from 'three'
import type { Match } from '../contracts'
import { BAGS, ROPES, TERRACE } from '../world'
import { Mill, S } from './metal'
import { canvasPrint, venueMaterial } from './ring'
import { asset } from '../asset'

const names=['district','shrine','foundry']
const palettes=[
  ['#ff5428','#37c6ff','#202539','#f06f65'],
  ['#ff8944','#70e3ff','#253449','#88ceff'],
  ['#ffc052','#ff451b','#302129','#ff602a'],
]
const srgb=(s:string)=>new T.Color(s).convertLinearToSRGB()
const loader=new T.TextureLoader(), textures:T.Texture[]=[]
export function panorama(i:number) {
  return textures[i]??=loader.load(asset(`scenes/${names[i]}.webp`))
}
const {PI,sin,cos}=Math
const steel='#384256', frame='#131826'

/** Real geometry outside the ropes gives parallax when the player orbits or explores. */
function perimeter(index:number) {
  const [warm,cold]=palettes[index],m=new Mill()
  let seed=1942
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(let side=0;side<4;side++) {
    const a=side*PI/2, rgb=side%2?cold:warm
    m.transform([0,0,0],[0,a,0])
    const z=-TERRACE
    m.box([0,.09,z],[30.2,.18,.23],frame,S.metal,0)
    m.box([0,.171,z+.12],[29.8,.024,.023],rgb,S.light,0)
    for(const y of [.39,.69,.98])m.box([0,y,z],[30,.026,.042],steel,S.metal,0)
    for(let k=-10;k<=10;k++){
      m.box([k*1.5,.53,z],[.07,1.04,.087],steel,S.metal,0)
      m.box([k*1.5,1.044,z],[.073,.08,.09],k%3?frame:rgb,k%3?S.metal:S.light,0)
    }
    for(const x of [-9,9]){
      m.transform([x,0,z-.39])
      for(const d of [-1,1])m.box([d*.31,2.7,0],[.074,5.4,.14],steel,S.metal,0)
      for(let k=0;k<8;k++)m.box([0,.32+k*.612,0],[.04,.876,.089],steel,S.metal,0,[0,0,k%2?-.79:.79])
      m.box([0,5.43,.12],[2.38,1,.17],frame,S.metal,.03)
      for(let row=0;row<2;row++)for(let col=0;col<6;col++){
        const x=(col-2.5)*.373,y=5.21+row*.434
        m.box([x,y,.207],[.34,.375,.029],steel,S.metal,0)
        m.box([x,y,.23],[.277,.306,.027],side%2?'#9de7ff':'#ffdeb4',S.light,0)
      }
      m.end()
    }
    if(index===1) {
      for(const x of [-4,4]){
        m.box([x,1.63,z-.1],[.205,3.26,.25],'#631b24',S.soft,0)
        for(const y of [2.4,3.1])m.box([x,y,z-.1],[1.7,.12,.31],'#612d28',S.soft,0)
        m.ball([x+.47,2.77,z],[.15,.29,.15],'#f6531c',S.light)
      }
      m.box([0,3.34,z-.1],[10,.23,.55],frame,S.metal,0)
      m.box([0,3.46,z-.1],[10,.07,.58],'#b8dbeb',S.soft,0)
    }
    m.end()
  }
  for(let k=0;k<54;k++){
    const t=(k+rand()*.5)*PI/27
    const dist=25+rand()*9
    const h=rand()**2*6+.4
    const w=1.1+rand()*1.79,lit=rand()<.5?warm:cold
    m.transform([sin(t)*dist,0,cos(t)*dist],[0,t+PI,0])
    if(index===1) {
      for(let i=0;i<4;i++) m.rod([0,h*.22*i-2,0],[0,h*.22*i+h*.52,0],w*(.65-i*.12),'#152438',S.soft,.01,7)
    }else if(index===2){
      m.rod([0,-6,0],[0,h,0],w*.35,'#361f28',S.metal,w*.26)
      m.rod([0,h,0],[0,h+.15,0],w*.3,lit,S.light)
      m.box([1,h*.5-1,0],[2,.28,.28],steel,S.metal,0)
      m.rod([.7,-4,0],[.7,h+.68,0],.099,steel)
    }else{
      m.box([0,h*.5-4,0],[w,h+8,1.7],'#17192e',S.soft,0)
      m.box([-.19,h+.2,0],[w*.51,.41,.87],frame,S.soft,0)
      m.box([w*.415,h-1.7,.868],[.047,3.4,.053],lit,S.light,0)
      if(k%3===0){
        m.box([.18,h+.84,0],[.053,1.53,.033],steel,S.metal,0)
        m.box([.18,h+1.61,0],[.067,.112,.067],warm,S.light,0)
      }
      for(let i=0;i<10;i++)if(rand()>.23)
        m.box([-.15,h-.18-i*.46,.856],[w*rand()*.64,.037,.016],rand()>.77?lit:'#4d6384',S.ink,0)
    }
    m.end()
  }
  return m.mesh(venueMaterial(),'Rooftop skyline')
}

function horizon(){
  const sky=new T.Mesh(new T.SphereGeometry(58,64,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{sceneMap:{value:null},sun:{value:new T.Color()}},
    vertexShader:`varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec3 ray;
      uniform sampler2D sceneMap;
      uniform vec3 sun;
      void main(){
        vec3 d=normalize(ray);
        float a=atan(d.x,-d.z)-.72;
        float w=atan(sin(a),cos(a))/1.73;
        float r=abs(w);
        // Fold only the outer skyline, leaving one sun on the horizon.
        float u=.5+sign(w)*(r<.5?r:.25+abs(mod(r-.5,.5)-.25));
        float v=clamp(.60+asin(d.y)*1.03,.001,.999);
        vec3 sky=texture2D(sceneMap,vec2(u,v)).rgb;
        sky=mix(sky,vec3(.11,.14,.23),smoothstep(.8,1.96,r)*.39);
        sky=mix(sky,vec3(.075,.104,.185),smoothstep(1.57,1.81,r));
        sky+=sun*.065*exp(-abs(d.y)*8.);
        gl_FragColor=vec4(mix(sky,vec3(.035,.048,.097),smoothstep(.26,.67,d.y)),1.);
      }`,
  }))
  sky.renderOrder=-100
  return sky
}

function floorMap(mirror:T.Texture){
  const u={
    sky:{value:null as T.Texture|null},mirror:{value:mirror},canvasMap:{value:canvasPrint()},
    size:{value:new T.Vector2()},leftLight:{value:new T.Color()},rightLight:{value:new T.Color()},
    tone:{value:new T.Color()},halo:{value:new T.Color()},reflects:{value:1},
    foot0:{value:new T.Vector3()},foot1:{value:new T.Vector3()},roam:{value:0},
    ringSize:{value:ROPES},limit:{value:TERRACE},target:{value:new T.Vector2(BAGS[0].x,BAGS[0].z)},
  }
  const mesh=new T.Mesh(new T.PlaneGeometry(TERRACE*2+.2,TERRACE*2+.2),new T.ShaderMaterial({
    uniforms:u,
    vertexShader:`varying vec3 at;
      void main(){at=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);}`,
    fragmentShader:`varying vec3 at;
      uniform sampler2D mirror,canvasMap,sky;
      uniform vec3 leftLight,rightLight,tone,halo,foot0,foot1;
      uniform vec2 size,target;
      uniform float reflects,ringSize,limit,roam;
      float noise(vec2 p){
        vec3 v = fract(vec3(p.xyx)*.1031);
        v += dot(v, v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float stripe(float value,float width){
        float w=max(.001,fwidth(value)*.55);
        return 1.-smoothstep(width-w,width+w,abs(value));
      }
      float shadow(vec3 p){
        vec2 d=at.xz-p.xz;
        float r=dot(d,d);
        return (.43*exp(-r*1.86)+.53*exp(-r*6.1))*(1.-.55*p.y);
      }
      void main(){
        vec2 p=at.xz;
        vec2 frag=gl_FragCoord.xy/size;
        float edge=max(abs(p.x),abs(p.y));
        float grain=noise(floor(p*410.));
        float tint=smoothstep(-.85,.85,p.x+.1*p.y);
        vec3 lights=mix(leftLight,rightLight,tint);
        float border=ringSize+.22;
        vec3 base;
        if(edge<=border){
          base=texture2D(canvasMap,p*vec2(1.,-1.)/(2.*border)+.5).rgb;
          base*=.81+.22*grain+.21*exp(-dot(p,p)*.11);
          base+=lights*.15*exp(-abs(edge-ringSize)*1.6);
          base+=halo*.052*exp(-abs(p.x)*.81);
          base*=1.-.35*stripe(edge-ringSize,.052);
          base+=lights*.38*stripe(edge-ringSize-.134,.019);
        }else{
          vec2 tile=abs(fract(p*.5)-.5);
          base=tone*(.71+.31*grain+.27*noise(floor(p*.5)));
          base+=texture2D(sky,vec2(frag.x,.48+fract(p.x*.01)*.24)).rgb*.16;
          base*=1.-.74*stripe(max(tile.x,tile.y)-.5,.005);
          base+=.083*stripe(max(tile.x,tile.y)-.486,.003);
          base+=lights*(stripe(edge-border-.12,.037)+.19*exp(-abs(edge-border)*1.5));
          base+=lights*(.7*stripe(edge-limit+.41,.045)+.09*exp(-abs(edge-limit)*1.3));
          base+=.185*stripe(edge-10.5,.024)*step(.34,fract((p.x+p.y)*.5));
          if(roam>.5){
            float bag=length(abs(p)-abs(target));
            base*=1.-.76*exp(-bag*bag*3.);
            base+=lights*(.78*stripe(bag-1.38,.03)+.22*stripe(bag-1.52,.019));
            base+=lights*.41*stripe(min(abs(p.x),abs(p.y))-1.37,.025)*step(.23,fract(edge*1.3));
          }
        }
        if(reflects>.5) {
          vec4 image=texture2D(mirror,frag+vec2(.012,.015)*(grain-.5));
          base=mix(base,image.rgb,image.a*(edge<border?.145:.31));
        }
        float ao=max(shadow(foot0),roam>.5?0.:shadow(foot1));
        gl_FragColor=vec4(base*(1.-ao),1.);
      }`,
  }))
  mesh.rotation.x=-Math.PI/2
  return mesh
}

export class Arena {
  root=new T.Group()
  private index=-1
  private mirror=new T.WebGLRenderTarget(640,328,{depthBuffer:true})
  private sky=horizon()
  private deck=floorMap(this.mirror.texture)
  private skyline:T.Mesh|null=null
  constructor(){
    this.root.add(this.sky,this.deck)
  }
  setStage(id:number){
    if(this.index===id)return
    this.index=id
    const u=this.deck.material.uniforms
    const [left,right,tone,halo]=palettes[id].map(srgb)
    u.leftLight.value=left;u.rightLight.value=right;u.tone.value=tone;u.halo.value=halo
    this.sky.material.uniforms.sceneMap.value=u.sky.value=panorama(id)
    this.sky.material.uniforms.sun.value=halo
    if(this.skyline){
      this.skyline.removeFromParent()
      this.skyline.geometry.dispose()
      ;(this.skyline.material as T.Material).dispose()
    }
    this.skyline=perimeter(id)
    this.root.add(this.skyline)
  }
  update(game:Match,actors:T.Group,renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,reflect:boolean,roam:boolean) {
    this.sky.position.copy(camera.position)
    const u=this.deck.material.uniforms,[a,b]=game.fighters
    u.foot0.value.set(a.x,a.y,a.z);u.foot1.value.set(b.x,b.y,b.z)
    u.roam.value=roam?1:0
    u.reflects.value=reflect?1:0
    renderer.getDrawingBufferSize(u.size.value)
    if(reflect){
      this.mirror.setSize(Math.min(1024,Math.round(328*camera.aspect)),328)
      // The ring is a child of root, so it cannot obstruct the reflection pass.
      this.root.visible=false
      actors.scale.y=-1
      renderer.setRenderTarget(this.mirror)
      renderer.render(scene,camera)
      renderer.setRenderTarget(null)
      actors.scale.y=1
      this.root.visible=true
    }
  }
}
