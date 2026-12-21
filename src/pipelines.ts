import { machines } from './data/database'
import { directions, ports } from './ports'
import { position, size, type Building } from './types'

export const maxPipeDistance=300
export function pipeCenter(id:string,b:Building) {
  const {x,y}=position(id), {w,h}=size(b)
  return {x:x+w/2,y:y+h/2}
}

export function pipeDistance(buildings:Map<string,Building>,a:string,b:string) {
  const start=pipeCenter(a,buildings.get(a)!), end=pipeCenter(b,buildings.get(b)!)
  return Math.hypot(start.x-end.x,start.y-end.y)
}

export function compatibleEnds(a?:Building,b?:Building) {
  const first=a && machines[a.kind], second=b && machines[b.kind]
  return !!first?.pipeDepot && first.pipeDepot===second?.pipeDepot && first.role!==second.role
}

// Pair identity travels with the buildings through moves, rotations and flips.
// Only complete, unambiguous pairs may carry a flow.
export function pipePartners(buildings:Map<string,Building>,checkDistance=true) {
  const groups=new Map<string,string[]>()
  for(const [id,b] of buildings) if(b.pipePair) {
    const ids=groups.get(b.pipePair)??[]
    ids.push(id)
    groups.set(b.pipePair,ids)
  }
  const partners=new Map<string,string>()
  for(const ids of groups.values()) {
    const [a,b]=ids
    if(ids.length===2 && compatibleEnds(buildings.get(a),buildings.get(b)) &&
       (!checkDistance || pipeDistance(buildings,a,b)<=maxPipeDistance)) {
      partners.set(a,b)
      partners.set(b,a)
    }
  }
  return partners
}

export function newPipePair() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

// The handle sits opposite the physical pipe sockets, including after a flip.
export function pipeHandle(id:string,b:Building) {
  const {x,y}=position(id), {w,h}=size(b)
  const d=directions[ports(id,b)[0].side]
  return {x:x+w/2-d.x*(w/2-.18),y:y+h/2-d.y*(h/2-.18)}
}
