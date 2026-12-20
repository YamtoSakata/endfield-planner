import { t, onLanguageChange } from './i18n'
import { externalLinks, insidePlot, isWuling, type PlotSize } from './plot'
import { position, size, type Building, type Point } from './types'
import { outside, ports } from './ports'

export let dockingHint=t('connectOnlyToADepotBus')
onLanguageChange(()=>{ dockingHint=t('connectOnlyToADepotBus') })
export const isDock=(kind:string)=>['loader_1','unloader_1','source','sink'].includes(kind)
export const isWarehouseDock=(kind:string)=>kind==='loader_1'||kind==='unloader_1'
export const isDepotLink=(kind:string)=>kind==='depot_port'||kind==='depot_section'
type Box=Point & {w:number;h:number}
function adjacent(a:Box,b:Box) {
  return ((a.x+a.w===b.x || b.x+b.w===a.x) && a.y<b.y+b.h && b.y<a.y+a.h) ||
    ((a.y+a.h===b.y || b.y+b.h===a.y) && a.x<b.x+b.w && b.x<a.x+a.w)
}

// Only shared edges conduct a connection. A chain can branch or form a loop.
export function depotNetwork(buildings:Map<string,Building>,plot:PlotSize) {
  const active=new Map<string,Box>(), pending=new Map<string,Box>()
  const disconnected=new Set<string>()
  let port=false
  for(const [id,b] of buildings) {
    if(!isDepotLink(b.kind)) continue
    const p=position(id), box={...p,...size(b)}
    if(b.kind==='depot_port') port=true
    if(!plot) active.set(id,box)
    else if(!isWuling(plot) || !insidePlot(plot,p,b)) disconnected.add(id)
    else if(b.kind==='depot_port') active.set(id,box)
    else pending.set(id,box)
  }
  for(const box of active.values()) {
    for(const [id,section] of pending) if(adjacent(box,section)) {
      active.set(id,section)
      pending.delete(id)
    }
  }
  for(const id of pending.keys()) disconnected.add(id)
  const edges=externalLinks(plot)
  function docked(p:Point,b:Building) {
    const warehouse=isWarehouseDock(b.kind)
    if(!plot && !warehouse) return true
    if(!insidePlot(plot,p,b)) return false
    const face=warehouse?ports(p.x+','+p.y,b)[0]:undefined
    if(face && !insidePlot(plot,outside(face))) return false
    if(edges.top && p.y===0 && (!face || face.side===1)) return true
    if(edges.left && p.x===0 && (!face || face.side===0)) return true
    const box={...p,...size(b)}
    for(const link of active.values()) if(adjacent(box,link)) return true
    return false
  }
  // Keep old free-form sandbox factories operational. New construction
  // (including pasted blocks) always goes through docked().
  if(plot) for(const [id,b] of buildings) if(isDock(b.kind) && !docked(position(id),b)) disconnected.add(id)
  return {port,missing:isWuling(plot) && !active.size,disconnected,docked}
}

export function depotError(plot:PlotSize,network:ReturnType<typeof depotNetwork>,p:Point,b:Building) {
  if(isDock(b.kind) && !network.docked(p,b)) return dockingHint
  if(isDepotLink(b.kind) && plot && !isWuling(plot)) return t('depotBusesAreAvailableInWuling')
  if(b.kind==='depot_port' && network.port && isWuling(plot)) return t('onlyOneDepotBusPortIs')
}
