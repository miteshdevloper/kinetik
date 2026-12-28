import type { Fighter, Input } from './contracts.ts'

/** Simulation, camera and geometry share one floor plan, in metres. */
export const EDGE = 3.6
export const ROPES = 4.08
export const TERRACE = 15
export const GATE = 1.48
export const BAGS = [
  { x: -8, z: -7 }, { x: 8, z: -7 }, { x: 8, z: 7 }, { x: -8, z: 7 },
] as const
export const bound = (x:number,r:number)=>Math.min(r,Math.max(-r,x))
export const wrap = (a:number)=>Math.atan2(Math.sin(a),Math.cos(a))

/** Convert local controls into a unit disc before the authoritative 60 Hz tick. */
export function direct(input:Input, forwardX:number, forwardZ:number) {
  const {move,depth}=input
  const n=Math.max(1,Math.hypot(move,depth))*(Math.hypot(forwardX,forwardZ)||1)
  input.move=bound((depth*forwardX-move*forwardZ)/n,1)
  input.depth=bound((depth*forwardZ+move*forwardX)/n,1)
  return input
}

function keepOut(f:Fighter,x:number,z:number,r:number) {
  const dx=f.x-x,dz=f.z-z
  const d=Math.hypot(dx,dz)
  if(d>=r)return
  f.x=x+(d?dx/d:1)*r
  f.z=z+(d?dz/d:0)*r
}

/** Four gates open in solo mode. Collide with the same rope segments as the renderer. */
export function constrainTerrace(f:Fighter) {
  f.x=bound(f.x,TERRACE-.5)
  f.z=bound(f.z,TERRACE-.5)
  for(const side of [-1,1]) {
    for(const half of [-1,1]) {
      const near=(n:number)=>half*Math.min(ROPES,Math.max(GATE,half*n))
      keepOut(f,near(f.x),side*ROPES,.39)
      keepOut(f,side*ROPES,near(f.z),.39)
    }
  }
  for(const bag of BAGS)keepOut(f,bag.x,bag.z,.65)
}
