import { expandPoles, factoryName, newFactoryId, schemaVersion, upgradePipelines, validGraph, type Blueprint } from './blueprint'
import { coreKind } from './core'
import { isCore, machines } from './data/database'
import { checkPlacement, validOccupancy } from './engine/collision'
import { t } from './i18n'
import { linePath, portKey } from './network'
import { insidePlot, isWuling, locations, type LocationId } from './plot'
import { outside } from './ports'
import { blockOf, transform } from './selection'
import { stageNames, validTechnology } from './technology'
import { key, position, type Building } from './types'

export const maxBytes=5*1024*1024
const prefix='AIC:'

export function blueprintJSON(f:Blueprint) {
  const {location,plot,stage,custom,buildings,links}=f
  return JSON.stringify({schemaVersion,name:factoryName(f),location,plot,stage,custom,buildings:[...buildings],links})
}

export async function compressBlueprint(json:string) {
  const blob=new Blob([json])
  if(blob.size>maxBytes) throw Error(t('blueprintTooLarge'))
  const stream=blob.stream().pipeThrough(new CompressionStream('gzip'))
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
  let binary=''
  for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return prefix+btoa(binary)
}

async function decompress(code:string) {
  const bytes=Uint8Array.from(atob(code.slice(prefix.length)),c=>c.charCodeAt(0))
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,json=''
  // Bound the expanded stream before accumulating the entire payload.
  while(true) {
    const {value,done}=await reader.read()
    if(done) return json+decoder.decode()
    if((size+=value.length)>maxBytes) {
      await reader.cancel()
      throw Error(t('blueprintTooLarge'))
    }
    json+=decoder.decode(value,{stream:true})
  }
}

// Unlike local migrations, sharing must never silently relocate a core,
// discard an invalid edge or join two branches using the same socket.
function validLayout(f:Blueprint) {
  const {buildings,links,plot}=f
  if(!validGraph(buildings,links)) return false
  const cores=[...buildings].filter(([,b])=>isCore(b.kind))
  if(cores.length!==1 || cores[0][1].kind!==coreKind(plot) || !insidePlot(plot,position(cores[0][0]),cores[0][1])) return false
  if(isWuling(plot) && [...buildings.values()].filter(b=>b.kind==='depot_port').length>1) return false
  if(!validOccupancy(f)) return false
  const sockets=new Set<string>(), modes=new Map<string,string>()
  for(const l of links) {
    const path=linePath(l)
    for(let i=1;i<path.length;i++)
      if(Math.abs(path[i].x-path[i-1].x)+Math.abs(path[i].y-path[i-1].y)!==1) return false
    for(const p of [l.from,l.to]) {
      if(!p.id) continue
      if(sockets.has(portKey(p)) || key(outside(p))!==key(p.out?path[1]:path.at(-2)!)) return false
      sockets.add(portKey(p))
      if(machines[buildings.get(p.id)!.kind].role==='belt') {
        if(modes.has(p.id) && modes.get(p.id)!==p.mode) return false
        modes.set(p.id,p.mode)
      }
    }
  }
  return true
}

export async function inspectBlueprint(text:string) {
  const code=text.trim()
  if(code.length>maxBytes*1.5) throw Error(t('blueprintTooLarge'))
  const json=code.startsWith(prefix)?await decompress(code):code
  if(new Blob([json]).size>maxBytes) throw Error(t('blueprintTooLarge'))
  const data=JSON.parse(json)
  if(![6,7,schemaVersion].includes(data?.schemaVersion)) throw Error(t('unsupportedBlueprint'))
  const {name,location,plot,stage,custom,buildings,links}=data
  if(typeof name!=='string' || !name.trim() || typeof location!=='string' || !Object.hasOwn(locations,location)
    || locations[location as LocationId].size!==plot || typeof stage!=='string' || !Object.hasOwn(stageNames,stage)
    || !(custom===null && stage!=='custom' || validTechnology(custom))
    || !Array.isArray(buildings) || !buildings.every(pair=>Array.isArray(pair) && pair.length===2)
    || !Array.isArray(links)) throw Error()
  const map=new Map<string,Building>(buildings)
  if(data.schemaVersion<8) upgradePipelines(map)
  const f:Blueprint={id:newFactoryId(),name,location:data.location,plot,stage:data.stage,custom,buildings:map,links}
  if(data.schemaVersion===6) {
    if(!validGraph(map,links)) throw Error()
    expandPoles(map,links,plot)
  }
  if(map.size!==buildings.length || !validLayout(f)) throw Error()
  return {factory:f,version:Number(data.schemaVersion)}
}

export async function parseBlueprint(text:string):Promise<Blueprint> {
  return (await inspectBlueprint(text)).factory
}

// Preserve absolute coordinates when possible. Otherwise move the entire
// graph by the minimum offset, including open ends and local PAC outlets.
export function atLocation(source:Blueprint,location:LocationId):Blueprint {
  if(source.location===location) return source
  const plot=locations[location].size
  const block=blockOf(source)
  if(plot && Math.max(block.w,block.h)>plot) throw Error(t('blockExtendsBeyondTheBuildArea'))
  const shift=(origin:number,size:number)=>plot?Math.max(-origin,Math.min(0,plot-size-origin)):0
  const {buildings,links}=transform(block,{x:shift(block.origin.x,block.w),y:shift(block.origin.y,block.h)})
  for(const b of buildings.values()) if(isCore(b.kind)) b.kind=coreKind(plot)
  const factory={...source,location,plot,buildings,links}
  const {error}=checkPlacement({buildings:new Map(),links:[]},factory,plot)
  if(error) throw Error(error)
  return factory
}
