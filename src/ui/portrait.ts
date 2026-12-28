import type { Joint } from '../contracts'

/** Fit a still in the visor. Only the 320 px crop of an accepted still can leave this editor. */
export class Portrait {
  canvas=document.createElement('canvas')
  private source=document.createElement('canvas')
  private center={x:.5,y:.5}
  private side=0
  private start:{id:number,x:number,y:number,cx:number,cy:number}|null=null
  private refresh=0
  private last=0
  private zoom=1
  constructor(private changed:(url:string)=>void) {
    this.canvas.width=this.canvas.height=320
    this.canvas.className='crop'
    this.canvas.tabIndex=0
    this.canvas.setAttribute('aria-label','Drag to position face, or use the arrow keys')
    this.canvas.addEventListener('pointerdown',e=>{
      e.preventDefault()
      this.canvas.setPointerCapture(e.pointerId)
      this.start={id:e.pointerId,x:e.clientX,y:e.clientY,cx:this.center.x,cy:this.center.y}
    })
    this.canvas.addEventListener('pointermove',e=>{
      if(!this.start||this.start.id!==e.pointerId)return
      const ratio=this.side/this.canvas.clientWidth
      this.center.x=this.start.cx-(e.clientX-this.start.x)*ratio
      this.center.y=this.start.cy-(e.clientY-this.start.y)*ratio
      this.draw()
    })
    this.canvas.addEventListener('lostpointercapture',()=>this.start=null)
    this.canvas.addEventListener('keydown',e=>{
      if(!e.key.startsWith('Arrow'))return
      e.preventDefault()
      this.center.x+=(e.key==='ArrowRight'?-1:e.key==='ArrowLeft'?1:0)*this.side*.022
      this.center.y+=(e.key==='ArrowDown'?-1:e.key==='ArrowUp'?1:0)*this.side*.022
      this.draw()
    })
  }
  load(img:HTMLVideoElement|HTMLImageElement|ImageBitmap,joints?:Joint[]|null) {
    const mirror=img instanceof HTMLVideoElement
    const width=mirror?img.videoWidth:img instanceof HTMLImageElement?img.naturalWidth:img.width
    const height=mirror?img.videoHeight:img instanceof HTMLImageElement?img.naturalHeight:img.height
    if(!width||!height)throw Error('No image available. Try another photo.')
    const scale=Math.min(1,2048/Math.max(width,height))
    const w=this.source.width=Math.round(width*scale), h=this.source.height=Math.round(height*scale)
    const ctx=this.source.getContext('2d')!
    if(mirror){ctx.translate(w,0);ctx.scale(-1,1)}
    ctx.drawImage(img,0,0,w,h)
    this.center={x:w/2,y:h/2}
    let zoom=1
    if(mirror && joints && Math.min(joints[2].visibility,joints[5].visibility)>.45) {
      const eyeDistance=Math.hypot((joints[2].x-joints[5].x)*w,(joints[2].y-joints[5].y)*h)
      if(eyeDistance>3) {
        this.center={x:w*(1-(joints[2].x+joints[5].x)*.5),y:h*(joints[2].y+joints[5].y)*.5+eyeDistance*.4}
        zoom=Math.min(10,Math.min(w,h)/(eyeDistance*3.57))
      }
    }
    this.setZoom(Math.max(1,zoom))
    return this.zoom
  }
  setZoom(zoom:number) {
    this.zoom=zoom
    this.side=Math.min(this.source.width,this.source.height)/zoom
    this.draw()
  }
  photo() {
    const jpeg=this.canvas.toDataURL('image/jpeg',.88)
    return jpeg.length<130000?jpeg:this.canvas.toDataURL('image/jpeg',.66)
  }
  private draw() {
    const {side:s,center:c,source:img}=this
    c.x=Math.max(s*.5,Math.min(img.width-s*.5,c.x))
    c.y=Math.max(s*.5,Math.min(img.height-s*.5,c.y))
    const ctx=this.canvas.getContext('2d')!
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(img,c.x-s*.5,c.y-s*.5,s,s,0,0,320,320)
    clearTimeout(this.refresh)
    this.refresh=window.setTimeout(()=>{this.changed(this.photo());this.last=performance.now()},Math.max(0,64-(performance.now()-this.last)))
  }
  dispose() {
    this.canvas.remove()
    clearTimeout(this.refresh)
    this.source.width=this.source.height=0
    this.canvas.width=this.canvas.height=0
  }
}
