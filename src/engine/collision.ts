import { t } from '../i18n'
import { isCore, machines } from '../data/database'
import { depotError, depotNetwork, isDepotLink, isDock, isWarehouseDock } from '../depot'
import type { Link } from '../network'
import { insidePlot, type PlotSize } from '../plot'
import { directions, outside, ports, type Mode } from '../ports'
import { key, position, size, type Building, type Point } from '../types'

export type Layout = {buildings:Map<string,Building>; links:Link[]}
// A bridge occupies its entire tile. Its two lanes connect at ports, never
// by sharing a path cell with a second line.
export type Occupancy = Map<string,string|Link>
export function* footprint(id:string,b:Building) {
  const {x,y}=position(id), {w,h}=size(b)
  for(let i=0;i<w;i++) for(let j=0;j<h;j++) yield {x:x+i,y:y+j}
}
function* entries(layout:Layout):Generator<[Point,string|Link]> {
  for(const [id,b] of layout.buildings) for(const p of footprint(id,b)) yield [p,id]
  for(const line of layout.links) for(const p of line.cells) yield [p,line]
}
export function* occupiedCells(layout:Layout) {
  for(const [p] of entries(layout)) yield p
}
export function occupancy(layout:Layout) {
  const map:Occupancy=new Map()
  for(const [p,owner] of entries(layout)) map.set(key(p),owner)
  return map
}

// Evaluate the whole stamp before mutating the layout. Only check contacts
// involving the stamp, so unrelated legacy layouts can still be edited.
export function checkPlacement(base:Layout,block:Layout,plot:PlotSize,occupied=occupancy(base),
  depot?:ReturnType<typeof depotNetwork>) {
  const cells=new Set<string>(), added:Occupancy=new Map()
  const neighbors=new Set<string>()
  let error:string|undefined
  function conflict(message:string,...points:Point[]) {
    error??=message
    for(const p of points) cells.add(key(p))
  }
  for(const [p,owner] of entries(block)) {
    const k=key(p)
    if(!insidePlot(plot,p)) conflict(t('blockExtendsBeyondTheBuildArea'),p)
    if(occupied.has(k) || added.has(k)) conflict(t('spaceOccupied'),p)
    added.set(k,owner)
    if(typeof owner!=='string') continue
    neighbors.add(owner)
    for(const d of directions) {
      const other=occupied.get(key({x:p.x+d.x,y:p.y+d.y}))
      if(typeof other==='string') neighbors.add(other)
    }
  }
  if(!neighbors.size) return {error,cells}
  const building=(id:string)=>block.buildings.get(id)??base.buildings.get(id)!
  const modes=new Map<string,Mode>()
  for(const links of [base.links,block.links]) for(const l of links) {
    if(l.from.id) modes.set(l.from.id,l.from.mode)
    if(l.to.id) modes.set(l.to.id,l.to.mode)
  }
  const occupant=(p:Point)=>added.get(key(p))??occupied.get(key(p))
  const flexible=(id:string)=>machines[building(id).kind].role==='belt' && !modes.has(id)
  for(const id of neighbors) {
    const b=building(id), placed=block.buildings.has(id)
    for(const port of ports(id,b,modes.get(id))) {
      const front=outside(port), other=occupant(front)
      if(isWarehouseDock(b.kind) && other && (placed || added.has(key(front)))) {
        const connected=typeof other!=='string' && (port.out?other.from:other.to).id===id
        if(!connected) conflict(t('depotPortMustFaceAFree'),port,front)
      }
      if(!port.out || typeof other!=='string' || (!placed && !block.buildings.has(other))) continue
      const accepts=ports(other,building(other),modes.get(other)).some(input=>
        !input.out && input.side===(port.side+2)%4 && key(input)===key(front) &&
        (input.mode===port.mode || flexible(id) || flexible(other)))
      if(!accepts) conflict(t('anOutputNeedsACompatibleInput'),port,front)
    }
  }
  for(const [id,b] of block.buildings) {
    if(isCore(b.kind) && [...base.buildings.values()].some(item=>isCore(item.kind)))
      conflict(t('thisAreaAlreadyHasACore'),...footprint(id,b))
    if(!isDock(b.kind) && !isDepotLink(b.kind)) continue
    if(!depot) {
      const buildings=new Map([...base.buildings,...block.buildings])
      const duplicate=[...buildings.values()].filter(item=>item.kind==='depot_port').length>1
      depot={...depotNetwork(buildings,plot),port:duplicate}
    }
    const message=depotError(plot,depot,position(id),b)
    if(message) {
      // Show the required warehouse attachment even over occupied tiles.
      if(isDock(b.kind)) error=message
      conflict(message,...footprint(id,b))
    }
  }
  return {error,cells}
}
