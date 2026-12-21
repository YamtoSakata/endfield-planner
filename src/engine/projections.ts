import { directions } from '../ports'
import { position, size, type Building, type Point } from '../types'
import type { Recipe } from '../data/database'

export function forgeZones(origin:Point,b:Building) {
  const count=b.kind==='magic_spawner_2'?2:b.kind==='magic_spawner_1'?1:0
  if(!count) return []
  const {w,h}=size(b)
  const gap=4 // Empty grid cells between the forge and each projected zone.
  return Array.from({length:count},(_,i)=>{
    const dir=directions[(b.rotation/90+(b.mirrored?2-i:i))%4]
    return {x:origin.x+dir.x*(w+gap),y:origin.y+dir.y*(h+gap),w,h,dir}
  })
}

type Forge={id:string; building:Building; recipe?:Recipe; active:boolean}
export function projections<T extends Forge>(nodes:T[]) {
  const tiles=new Map<string,{node:T;zone:number}[]>()
  for(const n of nodes) if(n.active && n.recipe?.projector) {
    for(const [zone,z] of forgeZones(position(n.id),n.building).entries()) {
      for(let x=z.x;x<z.x+z.w;x++) for(let y=z.y;y<z.y+z.h;y++) {
        const key=x+','+y
        const list=tiles.get(key)??[]
        list.push({node:n,zone})
        tiles.set(key,list)
      }
    }
  }
  return (cells:Point[],item:string,wanted:Record<string,number>)=>{
    for(const [index,p] of cells.entries()) {
      const group=tiles.get(p.x+','+p.y)
      if(!group) continue
      for(const {node:first,zone} of group) {
        const r=first.recipe!, count=r.facilitiesPerRun??1
        const participants=group.map(x=>x.node).filter(n=>n.recipe===r).slice(0,count)
        if(participants.length<count) continue
        const projector=r.projector!
        const groups='lanes' in projector?projector.lanes.map(l=>l.group):[0]
        const choices=r.outputs.map((output,i)=>({output,group:groups[i],input:r.inputs[i]}))
          .filter(c=>c.input.itemId===item)
        const lane=choices.find(c=>wanted[c.output.itemId])??choices.find(c=>c.group===zone)??choices[0]
        if(!lane) continue
        return {index,participants,feed:item,product:lane.output.itemId,rate:lane.output.perMinute,group:lane.group}
      }
    }
  }
}