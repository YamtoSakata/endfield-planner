import { coreSize, isCore, machines } from './data/database'
import { key, position, type Building, type Point } from './types'

export type Mode = 'belt'|'pipe'
export type Port = Point & {id:string; side:number; out:boolean; mode:Mode; outlet?:string}
export const directions = [{x:1,y:0},{x:0,y:1},{x:-1,y:0},{x:0,y:-1}]
export const portKey = (p:Port)=>key(p)+'/'+p.side
export function localSide(b:Building,p:Port) {
  const side=(p.side-b.rotation/90+4)%4
  return b.mirrored?(6-side)%4:side
}
export const beltFilter=(b:Building,p:Port)=>p.mode==='belt'?b.filters?.[localSide(b,p)]:undefined
export function ports(id:string,b:Building,junction:Mode='belt') {
  const f=machines[b.kind], origin=position(id)
  const result:Port[]=[]
  function put(x:number,y:number,side:number,out:boolean,mode:Mode) {
    const outlet=isCore(b.kind)&&out?side+'-'+y/2:undefined
    let h=f.footprint.depth,w=f.footprint.width
    // Reflect in local coordinates before rotating. This also handles
    // asymmetric machines with liquid ports on only one side.
    if(b.mirrored) {
      x=w-1-x
      side=(2-side+4)%4
    }
    for(let i=0;i<b.rotation;i+=90) {
      [x,y]=[h-1-y,x]
      ;[w,h]=[h,w]
      side=(side+1)%4
    }
    result.push({id,x:x+origin.x,y:y+origin.y,side,out,mode,...(outlet?{outlet}:{})})
  }
  if(isCore(b.kind)) {
    const last=coreSize-1
    for(let i=1;i<last;i++) {
      put(i,0,3,false,'belt')
      put(i,last,1,false,'belt')
    }
    for(const i of [2,4,6]) {
      put(last,i,0,true,'belt')
      put(0,i,2,true,'belt')
    }
  } else if(f.role==='belt') {
    for(let d=0;d<4;d++) put(0,0,d,b.kind==='splitter'?d!==2:b.kind==='bridge'?d<2:d===0,junction)
  } else {
    const {width:w,depth:h}=f.footprint
    for(const out of [false,true]) for(const mode of ['belt','pipe'] as const) {
      const n=(out?f.buffersOut:f.buffersIn)[mode].reduce((s,v)=>s+v.ports,0)
      for(let i=0;i<n;i++) {
        const t=(i+.5)/n
        if(mode==='belt') put(Math.floor(w*t),out?h-1:0,out?1:3,out,mode)
        else put(out?w-1:0,Math.floor(h*t),out?0:2,out,mode)
      }
    }
  }
  return result
}
export function outside(p:Port) {
  const d=directions[p.side]
  return {x:p.x+d.x,y:p.y+d.y}
}
