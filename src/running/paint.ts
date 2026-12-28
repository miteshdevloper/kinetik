import * as T from 'three'

export const laneWidth=3.15
export const sides=[-1,1] as const
export function seed(state:number){
  return ()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
}

// Reuse the same primitives when painting the entire course. Each section and
// each independently animated part becomes a single indexed, vertex-coloured mesh.
const shapes={
  box:new T.BoxGeometry(),
  oval:new T.SphereGeometry(1,12,8),
  tuft:new T.IcosahedronGeometry(1,0),
  leaf:new T.DodecahedronGeometry(1,0),
  post:new T.CylinderGeometry(1,1,1,8),
  peak:new T.ConeGeometry(1,1,8),
}
const finish=new T.MeshLambertMaterial({vertexColors:true})
const pos=new T.Vector3(),scale=new T.Vector3(),point=new T.Vector3()
const rot=new T.Quaternion(),euler=new T.Euler(),up=new T.Vector3(0,1,0)
const model=new T.Matrix4(),normal=new T.Matrix3(),tint=new T.Color()
type XYZ=[number,number,number]

export class Paint {
  private positions:number[]=[]
  private normals:number[]=[]
  private colors:number[]=[]
  private indices:number[]=[]
  private frame=new T.Matrix4()

  at(x:number,y:number,z:number,yaw:number,size:number,draw:()=>void){
    const parent=this.frame
    this.frame=parent.clone().multiply(model.compose(pos.set(x,y,z),
      rot.setFromAxisAngle(up,yaw),scale.setScalar(size)))
    draw()
    this.frame=parent
  }
  shape(kind:keyof typeof shapes,at:XYZ,radii:XYZ,color:number,angles:XYZ=[0,0,0]){
    rot.setFromEuler(euler.set(...angles,'YXZ'))
    this.paint(shapes[kind],at,radii,color)
  }
  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,angle=0){
    this.shape('box',[x,y,z],[w,h,d],color,[0,0,angle])
  }
  beam(from:XYZ,to:XYZ,width:number,depth:number,color:number){
    point.set(...to).sub(pos.set(...from))
    const length=point.length()
    rot.setFromUnitVectors(up,point.normalize())
    this.paint(shapes.box,[(to[0]+from[0])/2,(to[1]+from[1])/2,(to[2]+from[2])/2],
      [width,length,depth],color)
  }
  private paint(g:T.BufferGeometry,at:XYZ,size:XYZ,color:number){
    const {position:p,normal:n}=g.attributes
    const offset=this.positions.length/3
    model.compose(pos.set(...at),rot,scale.set(...size)).premultiply(this.frame)
    normal.getNormalMatrix(model)
    tint.setHex(color)
    for(let i=0;i<p.count;i++){
      point.fromBufferAttribute(p,i).applyMatrix4(model)
      this.positions.push(point.x,point.y,point.z)
      point.fromBufferAttribute(n,i).applyNormalMatrix(normal)
      this.normals.push(point.x,point.y,point.z)
      // A little bounced light on top and occlusion near the base of a form.
      const light=.91+.09*T.MathUtils.clamp(p.getY(i),-1,1)
      this.colors.push(tint.r*light,tint.g*light,tint.b*light)
    }
    const count=g.index?.count??p.count
    for(let i=0;i<count;i++)this.indices.push(offset+(g.index?g.index.getX(i):i))
  }
  mesh(name:string){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(this.normals,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    g.setIndex(this.indices)
    g.computeBoundingSphere()
    const mesh=new T.Mesh(g,finish)
    mesh.name=name
    return mesh
  }
}

export function texture(width:number,height:number,draw:(c:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  draw(canvas.getContext('2d')!)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return map
}
