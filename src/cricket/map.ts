import { BOUNDARY, MID_PITCH, fielders, type SuperOver } from './game'

/** Fixed pitch orientation, even when the broadcast camera cuts away. */
export function drawMap(canvas:HTMLCanvasElement,game:SuperOver) {
  const g=canvas.getContext('2d')!, shot=game.result
  const ball=game.position(), end=shot?.distance?game.destination:game.contact
  const radius=Math.max(BOUNDARY,Math.hypot(end.x,end.z-MID_PITCH))+5
  const scale=canvas.width/(2*radius)
  g.setTransform(1,0,0,1,0,0)
  g.clearRect(0,0,canvas.width,canvas.height)
  g.translate(canvas.width/2,canvas.height/2)
  g.scale(scale,scale)
  g.translate(0,-MID_PITCH)
  const dot=(x:number,z:number,r:number,color:string,edge='#091423')=>{
    g.beginPath();g.arc(x,z,r,0,Math.PI*2)
    g.fillStyle=color;g.fill()
    g.lineWidth=.7;g.strokeStyle=edge;g.stroke()
  }
  dot(0,MID_PITCH,BOUNDARY,'#143e39','#b6e5cd')
  g.setLineDash([2,2])
  dot(0,MID_PITCH,27,'#205247','#77ab95')
  g.setLineDash([])
  g.fillStyle='#dfbd86';g.fillRect(-2,MID_PITCH-10,4,20)
  const start=shot?game.contact:game.incoming(0)
  g.beginPath();g.moveTo(start.x,start.z);g.lineTo(end.x,end.z)
  g.strokeStyle='#ffefaa';g.lineWidth=1;g.setLineDash([2,1.5]);g.stroke();g.setLineDash([])
  if(shot?.distance) {
    g.beginPath();g.moveTo(start.x,start.z);g.lineTo(ball.x,ball.z)
    g.strokeStyle='#d3ff52';g.stroke()
    dot(end.x,end.z,2.6,'transparent','#fff')
  }
  for(const i of fielders.keys()) {
    const f=game.defender(i)
    dot(f.x,f.z,2.3,shot?.field?.index===i?'#ffbb46':'#79ceff')
  }
  dot(0,0,2.4,'#d3ff52')
  if(!shot)dot(game.bouncePoint.x,game.bouncePoint.z,2.3,'transparent','#d3ff52')
  dot(ball.x,ball.z,2.1,'#ff4524','#fff')
}
