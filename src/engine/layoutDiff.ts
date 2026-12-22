import type { Layout } from './collision'
import type { Link, Port } from '../network'
import { key, type Building } from '../types'
import { pipePartners } from '../pipelines'

export type Change='added'|'removed'|'changed'|'same'
function settings(b:Building,peer?:string) {
  const sorted=(o?:Record<string,string>)=>Object.entries(o??{}).sort(([a],[b])=>a.localeCompare(b))
  return JSON.stringify([b.kind,b.rotation,!!b.mirrored,b.recipe,!!b.autoRecipe,b.resource,
    sorted(b.portResources),peer,b.poles,sorted(b.filters)])
}
const socket=(p:Port)=>[p.id,key(p),p.side,p.mode,p.outlet]
const ends=(l:Link)=>JSON.stringify([socket(l.from),socket(l.to)])
const path=(l:Link)=>JSON.stringify([l.cells.map(key),l.tier,l.limit,!!l.reserve])

// Coordinates and directed ports survive copies. Generated IDs of pipe pairs do not.
export function layoutDiff(a:Layout,b:Layout) {
  const left=pipePartners(a.buildings,false),right=pipePartners(b.buildings,false)
  const buildings=new Map<string,Change>()
  for(const [id,old] of a.buildings) {
    const next=b.buildings.get(id)
    buildings.set(id,!next?'removed':settings(old,left.get(id))===settings(next,right.get(id))?'same':'changed')
  }
  for(const id of b.buildings.keys()) if(!a.buildings.has(id)) buildings.set(id,'added')
  const oldLines=new Map(a.links.map(l=>[ends(l),l]))
  const lines=new Map<Link,Change>()
  const counts={added:0,removed:0,changed:0,same:0}
  for(const l of b.links) {
    const old=oldLines.get(ends(l))
    const status=!old?'added':path(old)===path(l)?'same':'changed'
    counts[status]++
    lines.set(l,status)
    if(old) {
      lines.set(old,status)
      oldLines.delete(ends(l))
    }
  }
  for(const l of oldLines.values()) {
    lines.set(l,'removed')
    counts.removed++
  }
  return {buildings,lines,counts}
}
