import { t } from './i18n'
import { isCore, machines } from './data/database'
import { key, position, size, type Building, type Point } from './types'
import { insidePlot, lineBounds, outsideCell, type PlotSize } from './plot'
import { depotNetwork } from './depot'
import { directions, outside, portKey, ports, type Mode, type Port } from './ports'
import { checkPlacement, occupancy } from './engine/collision'
export { directions, portKey, ports, type Mode, type Port } from './ports'

// Unset values follow the current technology preset.
export type LineSettings = {tier?:30|60|120; limit?:number}
// An open end has no building id and points to a cell already in the path.
export type Link = {from:Port; to:Port; cells:Point[]; reserve?:boolean} & LineSettings
export const linePath = (l:Link)=>[...(l.from.id?[l.from]:[]),...l.cells,...(l.to.id?[l.to]:[])]
export function cutLine(line:Link,cell:Point):Link[] {
  const i=line.cells.findIndex(p=>key(p)===key(cell))
  if(i<0) return [line]
  const before=line.cells.slice(0,i), after=line.cells.slice(i+1)
  const open=(p:Point,out:boolean):Port=>({...p,id:'',out,side:0,mode:line.from.mode})
  const parts:Link[]=[]
  if(before.length) parts.push({...line,cells:before,to:open(before.at(-1)!,false)})
  if(after.length) parts.push({...line,cells:after,from:open(after[0],true)})
  return parts
}

export const isLine = (tool:string):tool is Mode => tool==='belt'||tool==='pipe'
export function corePortLine(links:Link[],port:Port) {
  return links.findIndex(l=>{
    const end=port.out?l.from:l.to
    return end.id===port.id && portKey(end)===portKey(port)
  })
}
// Warehouse sockets and the two axes of a bridge are independent flow nodes.
export function laneKey(p:Port,buildings:Map<string,Building>,partners:Map<string,string>) {
  const kind=buildings.get(p.id)?.kind
  if(isCore(kind)) return p.id+'/'+portKey(p)
  if(kind && machines[kind].pipeDepot) {
    const index=ports(p.id,buildings.get(p.id)!).findIndex(v=>portKey(v)===portKey(p))
    return (p.out?partners.get(p.id)??p.id:p.id)+'/pipe/'+index
  }
  return kind==='bridge'?p.id+'/'+(p.side%2):p.id
}
// Physical outlet identity stays local to the core even when the side changes.
export const outletKey=(p:Port)=>p.outlet!
export function outletName(p:Port) {
  const origin=position(p.id)
  const offset=p.side%2?p.x-origin.x:p.y-origin.y
  return [t('east'),t('south'),t('west'),t('north')][p.side]+' '+(p.out?offset/2:offset)
}
export const outletResource=(b:Building,p:Port)=>b.portResources?.[outletKey(p)]??b.resource
// Junctions adopt the transport mode of the first connected line.
export function junctionMode(id:string,links:Link[],tool='belt'):Mode {
  return links.find(l=>l.from.id===id||l.to.id===id)?.from.mode ?? (tool==='pipe'?'pipe':'belt')
}
export function lineAt(links:Link[],p:Point,mode?:Mode) {
  let belt:Link|undefined
  for(const l of links) {
    if(mode && l.from.mode!==mode) continue
    if(!l.cells.some(c=>c.x===p.x && c.y===p.y)) continue
    if(mode || l.from.mode==='pipe') return l
    belt=l
  }
  return belt
}
// Preserve simulation indices while painting pipes above belts.
export function forEachLayer(links:Link[],draw:(l:Link,index:number)=>void) {
  for(const mode of ['belt','pipe']) links.forEach((l,i)=>{
    if(l.from.mode===mode) draw(l,i)
  })
}
// Convert exactly one path cell into a splitter. The old downstream run
// keeps its geometry and limits, but releases its former consumer socket.
export function branchAt(prefix:Link,start:Point,branch:Link) {
  const id=key(start), index=prefix.cells.findIndex(p=>key(p)===id)
  if(index<0) return
  const before=prefix.cells.slice(0,index), after=prefix.cells.slice(index+1)
  const prev=before.at(-1)??(prefix.from.id?prefix.from:undefined)
  const side=(p:Point)=>directions.findIndex(d=>start.x+d.x===p.x && start.y+d.y===p.y)
  const active=side(branch.cells[0]??branch.to)
  const tail=after.length?side(after[0]):-1
  // At the head of a cut run, leave a free input for future repair.
  const input=prev?side(prev):directions.findIndex((_,i)=>i!==active && i!==tail)
  if(input<0 || active<0 || active===input || active===tail) return
  const splitter={kind:'splitter',rotation:((input+2)%4)*90}
  const sockets=ports(id,splitter,prefix.from.mode)
  const socket=(side:number)=>sockets.find(v=>v.side===side)!
  const links:Link[]=[]
  const {tier,limit}=prefix
  if(prev) links.push({from:prefix.from,to:socket(input),cells:before,tier,limit})
  const line={...branch,from:socket(active)}
  links.push(line)
  if(after.length) {
    const to:Port={...after.at(-1)!,id:'',side:0,out:false,mode:prefix.from.mode}
    links.push({from:socket(tail),to,cells:after,tier,limit,reserve:true})
  }
  return {line,block:{buildings:new Map([[id,splitter]]),links}}
}
export function clear(links:Link[],p:Point,b:Building) {
  const {w,h}=size(b)
  return !links.some(l=>l.cells.some(c=>c.x>=p.x&&c.x<p.x+w&&c.y>=p.y&&c.y<p.y+h))
}
// Snap to a facing open end only from the adjacent, empty footprint.
export function planPlacement(buildings:Map<string,Building>,links:Link[],p:Point,b:Building,plot:PlotSize=0,
  depot=depotNetwork(buildings,plot)) {
  const id=key(p), next=links.slice()
  for(const [i,l] of links.entries()) {
    if(l.to.id || outsideCell(plot,l,buildings)) continue
    const input=ports(id,b,junctionMode(id,next,l.from.mode)).find(v=>
      !v.out && v.mode===l.from.mode && key(outside(v))===key(l.to) &&
      !next.some(a=>a.to.id===id && portKey(a.to)===portKey(v)))
    if(input) {
      const {reserve,...line}=l
      next[i]={...line,to:input}
    }
  }
  const block={buildings:new Map([[id,b]]),links:[]}
  const {error}=checkPlacement({buildings,links:next},block,plot,undefined,depot)
  return {error,result:error?undefined:{building:b,links:next}}
}
export function placement(...args:Parameters<typeof planPlacement>) {
  return planPlacement(...args).result
}
export function route(buildings:Map<string,Building>,links:Link[],from:Port,to:Port,plot:PlotSize=0):Point[]|null {
  const prefix=from.id?undefined:lineAt(links,from,from.mode)
  if(prefix && (outsideCell(plot,prefix,buildings) || prefix.from.mode!==from.mode)) return null
  const suffix=to.id?undefined:lineAt(links,to,to.mode)
  if(suffix && (suffix===prefix || suffix.from.id || key(suffix.from)!==key(to) ||
    suffix.from.mode!==to.mode || outsideCell(plot,suffix,buildings))) return null
  const source=prefix?.from??from
  const target=suffix?.to??to
  const bounds=lineBounds(plot,source,target,buildings)
  if(!insidePlot(bounds,from) || !insidePlot(bounds,to)) return null
  // Core outputs withdraw from storage independently of its return belts.
  if(source.id && source.id===target.id && !(isCore(buildings.get(source.id)?.kind) && source.mode==='belt' && portKey(source)!==portKey(target))) return null
  if(!from.out||to.out||from.mode!==to.mode||
    links.some(l=>(from.id&&portKey(l.from)===portKey(from))||(to.id&&l.to.id&&portKey(l.to)===portKey(to)))) return null
  for(const p of [from,to]) {
    if(!p.id) continue
    const b=buildings.get(p.id)
    if(!b || !ports(p.id,b,p.mode).some(v=>v.mode===p.mode && v.out===p.out && portKey(v)===portKey(p))) return null
    if(machines[b.kind].role==='belt' && junctionMode(p.id,links,p.mode)!==p.mode) return null
  }
  const start=from.id?outside(from):{x:from.x,y:from.y}, end=to.id?outside(to):{x:to.x,y:to.y}
  if(!insidePlot(bounds,start) || !insidePlot(bounds,end)) return null
  if(from.id && to.id && key(start)===key(to)&&key(end)===key(from)) return []
  const blocked=occupancy({buildings,links},from.mode)
  let left=Math.min(start.x,end.x),right=Math.max(start.x,end.x)
  let top=Math.min(start.y,end.y),bottom=Math.max(start.y,end.y)
  for(const id of blocked.keys()) {
    const p=position(id)
    left=Math.min(left,p.x)
    right=Math.max(right,p.x)
    top=Math.min(top,p.y)
    bottom=Math.max(bottom,p.y)
  }
  if(suffix) blocked.delete(key(end))
  if(prefix && to.id && key(start)===key(end)) return []
  if((!prefix && blocked.has(key(start)))||blocked.has(key(end))) return null
  // Every step away from the destination adds two cells to the shortest
  // possible path. Explore by detour count, with a one-cell margin around
  // all obstacles to bound searches for completely enclosed destinations.
  const distance=(p:Point)=>Math.abs(p.x-end.x)+Math.abs(p.y-end.y)
  type Step={point:Point; parent:Point|null}
  let near:Step[]=[{point:start,parent:null}], far:Step[]=[]
  const prev=new Map<string,Point|null>()
  while(near.length || far.length) {
    if(!near.length) [near,far]=[far,[]]
    const {point:p,parent}=near.pop()!
    if(prev.has(key(p))) continue
    prev.set(key(p),parent)
    if(key(p)===key(end)) {
      const path=[]
      for(let c:Point|null=p;c;c=prev.get(key(c))!) path.push(c)
      if(prefix) path.pop()
      return path.reverse()
    }
    for(let i=directions.length-1;i>=0;i--) {
      const d=directions[i]
      const q={x:p.x+d.x,y:p.y+d.y}, k=key(q)
      if(q.x<left-1 || q.x>right+1 || q.y<top-1 || q.y>bottom+1) continue
      if(!insidePlot(bounds,q)||blocked.has(k)||prev.has(k)) continue
      const queue=distance(q)<distance(p)?near:far
      queue.push({point:q,parent:p})
    }
  }
  return null
}
