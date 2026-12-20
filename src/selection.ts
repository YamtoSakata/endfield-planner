import { isCore } from './data/database'
import { checkPlacement, occupancy, type Layout, type Occupancy } from './engine/collision'
import type { PlotSize } from './plot'
import { key, position, size, type Building, type Point } from './types'
import { ports, portKey, type Port } from './ports'

export { occupiedCells, type Layout } from './engine/collision'
export type Block = Layout & {origin:Point; w:number; h:number; count:number}
export type Selection = {
  block:Block
  original?:Block
  base:Layout
  occupied:Occupancy
  rejected?:Block
  mode:'selected'|'move'|'paste'
}

export function blockOf({buildings,links}:Layout):Block {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,count=buildings.size
  function include(p:Point,w=1,h=1) {
    left=Math.min(left,p.x)
    top=Math.min(top,p.y)
    right=Math.max(right,p.x+w)
    bottom=Math.max(bottom,p.y+h)
  }
  for(const [id,b] of buildings) include(position(id),size(b).w,size(b).h)
  for(const line of links) for(const p of line.cells) {
    include(p)
    count++
  }
  return {buildings,links,origin:{x:left,y:top},w:right-left,h:bottom-top,count}
}

export function selection(block:Block,{buildings,links}:Layout,mode:Selection['mode']):Selection {
  const base={buildings,links}
  return {base,block,occupied:occupancy(base),mode}
}

// Split each path into maximal runs. A socket stays connected only when its
// building and the neighbouring run are on the same side of the selection.
export function splitBox(layout:Layout,a:Point,b:Point) {
  const left=Math.floor(Math.min(a.x,b.x)), top=Math.floor(Math.min(a.y,b.y))
  const right=Math.floor(Math.max(a.x,b.x)), bottom=Math.floor(Math.max(a.y,b.y))
  function overlaps(p:Point,w=1,h=1) {
    return p.x<=right && p.y<=bottom && p.x+w>left && p.y+h>top
  }
  const picked:Layout={buildings:new Map(),links:[]}
  const base:Layout={buildings:new Map(),links:[]}
  for(const [id,item] of layout.buildings) {
    const {w,h}=size(item)
    const target=!isCore(item.kind) && overlaps(position(id),w,h)?picked:base
    target.buildings.set(id,item)
  }
  for(const line of layout.links) {
    const {from,to,cells}=line
    if(!cells.length) {
      // Adjacent buildings can have a direct connection without path cells.
      for(const part of [picked,base])
        if(part.buildings.has(from.id) && part.buildings.has(to.id)) part.links.push(line)
      continue
    }
    const open=(p:Point,out:boolean):Port=>({...p,id:'',side:0,out,mode:from.mode})
    for(let start=0,end=0;start<cells.length;start=end) {
      const inside=overlaps(cells[start])
      const part=inside?picked:base
      end=start+1
      while(end<cells.length && overlaps(cells[end])===inside) end++
      const head=start===0 && (!from.id || part.buildings.has(from.id))?from:open(cells[start],true)
      const tail=end===cells.length && (!to.id || part.buildings.has(to.id))?to:open(cells[end-1],false)
      part.links.push(head===from && tail===to?line:{...line,from:head,to:tail,cells:cells.slice(start,end)})
    }
  }
  const block=blockOf(picked)
  return block.count?{block,base}:null
}

export function boxSelect(layout:Layout,a:Point,b:Point) {
  const parts=splitBox(layout,a,b)
  return parts?selection(parts.block,parts.base,'selected'):null
}

export type Transform = 'rotate'|'flip'|Point
export function transform(block:Block,op:Transform):Block {
  const {origin,w,h}=block
  // Anchor the centre to a cell so four rotations also undo rounding for
  // footprints with one odd and one even dimension.
  const center={x:origin.x+Math.floor(w/2),y:origin.y+Math.floor(h/2)}
  const rotated={x:center.x-Math.floor(h/2),y:center.y-Math.floor(w/2)}
  function point(p:Point,width=1,height=1) {
    const x=p.x-origin.x,y=p.y-origin.y
    // The old bottom-left *corner* becomes the new top-left corner.
    if(op==='rotate') return {x:rotated.x+h-y-height,y:rotated.y+x}
    if(op==='flip') return {x:origin.x+w-x-width,y:p.y}
    return {x:p.x+op.x,y:p.y+op.y}
  }
  const ids=new Map<string,string>()
  const buildings=new Map<string,Building>()
  for(const [id,b] of block.buildings) {
    const next=key(point(position(id),size(b).w,size(b).h))
    ids.set(id,next)
    const item={...b}
    if(op==='rotate') item.rotation=(b.rotation+90)%360
    if(op==='flip') {
      item.rotation=(360-b.rotation)%360
      if(b.mirrored) delete item.mirrored
      else item.mirrored=true
    }
    buildings.set(next,item)
  }
  function port(p:Port):Port {
    if(!p.id) return {...p,...point(p)}
    const id=ids.get(p.id)!
    if(typeof op==='object') return {...p,...point(p),id}
    // Socket order is local to the building, including mirrored machines.
    const index=ports(p.id,block.buildings.get(p.id)!,p.mode).findIndex(v=>portKey(v)===portKey(p))
    return ports(id,buildings.get(id)!,p.mode)[index]
  }
  const links=block.links.map(line=>({...line,from:port(line.from),to:port(line.to),cells:line.cells.map(p=>point(p))}))
  return blockOf({buildings,links})
}

export function placementCheck(group:Selection,block:Block,plot:PlotSize) {
  return checkPlacement(group.base,block,plot,group.occupied)
}
export function placementError(group:Selection,block:Block,plot:PlotSize) {
  return placementCheck(group,block,plot).error
}

export function destinationBlock(group:Selection,p:Point,grab?:Point) {
  const {block}=group
  const anchor=grab??{x:block.origin.x+Math.floor(block.w/2),y:block.origin.y+Math.floor(block.h/2)}
  return transform(block,{x:Math.floor(p.x)-anchor.x,y:Math.floor(p.y)-anchor.y})
}
