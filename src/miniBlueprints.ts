import { schemaVersion, upgradePipelines, validGraph } from './blueprint'
import { pipePartners } from './pipelines'
import { isCore } from './data/database'
import { validOccupancy } from './engine/collision'
import { blockOf, type Block, type Layout } from './selection'
import type { Building } from './types'

export type MiniBlueprint = {name:string; block:Block}
type StoredMini = {version?:number; name:string; buildings:[string,Building][]; links:Layout['links']}
const storageKey='aic.miniBlueprints.v1'

export function readMinis():MiniBlueprint[] {
  const raw=window.localStorage.getItem(storageKey)
  if(raw===null) return []
  return JSON.parse(raw).map(({version,name,buildings,links}:StoredMini)=>{
    const layout={buildings:new Map(buildings),links}
    if(!version) upgradePipelines(layout.buildings)
    if(!name.trim() || layout.buildings.size!==buildings.length || !validGraph(layout.buildings,links) ||
       [...layout.buildings.values()].some(b=>isCore(b.kind))) throw Error()
    if(!validOccupancy(layout)) throw Error()
    const block=blockOf(layout)
    if(!block.count) throw Error()
    return {name,block}
  })
}

export function writeMinis(minis:MiniBlueprint[]) {
  window.localStorage.setItem(storageKey,JSON.stringify(minis.map(({name,block})=>{
    const partners=pipePartners(block.buildings)
    const buildings=[...block.buildings].map(([id,b])=>[id,partners.has(id)?b:{...b,pipePair:undefined}])
    return {version:schemaVersion,name,buildings,links:block.links}
  })))
}
