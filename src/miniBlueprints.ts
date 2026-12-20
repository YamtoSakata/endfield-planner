import { validGraph } from './blueprint'
import { isCore } from './data/database'
import { blockOf, occupiedCells, type Block, type Layout } from './selection'
import { key, type Building } from './types'

export type MiniBlueprint = {name:string; block:Block}
type StoredMini = {name:string; buildings:[string,Building][]; links:Layout['links']}
const storageKey='aic.miniBlueprints.v1'

export function readMinis():MiniBlueprint[] {
  const raw=window.localStorage.getItem(storageKey)
  if(raw===null) return []
  return JSON.parse(raw).map(({name,buildings,links}:StoredMini)=>{
    const layout={buildings:new Map(buildings),links}
    if(!name.trim() || layout.buildings.size!==buildings.length || !validGraph(layout.buildings,links) ||
       [...layout.buildings.values()].some(b=>isCore(b.kind))) throw Error()
    const seen=new Set<string>()
    for(const p of occupiedCells(layout)) {
      if(seen.has(key(p))) throw Error()
      seen.add(key(p))
    }
    const block=blockOf(layout)
    if(!block.count) throw Error()
    return {name,block}
  })
}

export function writeMinis(minis:MiniBlueprint[]) {
  window.localStorage.setItem(storageKey,JSON.stringify(minis.map(({name,block})=>({
    name,buildings:[...block.buildings],links:block.links
  }))))
}
