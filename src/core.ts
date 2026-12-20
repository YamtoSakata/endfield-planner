import { coreSize, isCore } from './data/database'
import { clear, ports, portKey, route, type Link, type Port } from './network'
import { locations, insidePlot, isWuling, type PlotSize } from './plot'
import { checkPlacement, occupancy } from './engine/collision'
import { fits, key, position, type Building, type Point } from './types'

export function coreKind(plot:PlotSize) {
  return !plot || plot===locations.center.size || isWuling(plot)?'pac':'sub_pac'
}

export function centeredCore(plot:PlotSize) {
  const start=plot?Math.floor((plot-coreSize)/2):-Math.floor(coreSize/2)
  return {x:start,y:start}
}

// Search outwards only when the centre is occupied, e.g. by a legacy factory.
function* candidates(plot:PlotSize) {
  const {x,y}=centeredCore(plot)
  yield {x,y}
  for(let r=1;!plot || r<=plot-coreSize-x;r++) {
    for(let i=-r;i<r;i++) {
      yield {x:x+i,y:y-r}
      yield {x:x+r,y:y+i}
      yield {x:x-i,y:y+r}
      yield {x:x-r,y:y-i}
    }
  }
}

// A manual drag has one candidate. A zone change or load prefers the old
// position, even if the centre of the new plot is elsewhere.
export function placeCore(original:Map<string,Building>,lines:Link[],plot:PlotSize,target?:Point,rotation?:number) {
  const buildings=new Map(original)
  const ids=new Set<string>()
  for(const [id,b] of original) if(isCore(b.kind)) {
    ids.add(id)
    buildings.delete(id)
  }
  const oldId=ids.values().next().value
  const old=oldId?original.get(oldId):undefined
  const core:Building={...old,rotation:rotation??old?.rotation??0,kind:coreKind(plot)}
  const links=ids.size>1?lines.filter(l=>
    (!ids.has(l.from.id)||l.from.id===oldId) && (!ids.has(l.to.id)||l.to.id===oldId)):lines
  // Don't relocate a legacy core on load because of an old neighbour.
  if(oldId && rotation===undefined && !target && insidePlot(plot,position(oldId),core)
    && fits(buildings,position(oldId),core) && clear(links,position(oldId),core)) {
    buildings.set(oldId,core)
    return {buildings,links,id:oldId}
  }
  const fixed=oldId?links.filter(l=>l.from.id!==oldId && l.to.id!==oldId):links
  const base={buildings,links:target?links:fixed}, occupied=occupancy(base)
  search: for(const p of target?[target]:candidates(plot)) {
    const id=key(p)
    if(checkPlacement(base,{buildings:new Map([[id,core]]),links:[]},plot,occupied).error) continue
    buildings.set(id,core)
    if(id===oldId && rotation===undefined) return {buildings,links,id}
    if(!oldId || fixed.length===links.length) return {buildings,links,id}
    const before=ports(oldId,old!), after=ports(id,core)
    const shift=(v:Port)=>v.id!==oldId?v:after[before.findIndex(a=>portKey(a)===portKey(v))]
    const next:Link[]=[]
    const routed=[...fixed]
    for(const l of links) {
      if(l.from.id!==oldId && l.to.id!==oldId) {
        next.push(l)
        continue
      }
      const from=shift(l.from), to=shift(l.to)
      // Shrinking a plot may leave the far end of an existing belt outside.
      // Keep that belt visible to the same boundary checks as other lines.
      const farEnd=l.from.id===oldId?to:from
      const bounds=!insidePlot(plot,farEnd)?0:plot
      const cells=route(buildings,routed,from,to,bounds)
      if(!cells) {
        if(target) continue
        if(!plot) return
        buildings.delete(id)
        continue search
      }
      const link={...l,from,to,cells}
      next.push(link)
      routed.push(link)
    }
    return {buildings,links:next,id}
  }
}
