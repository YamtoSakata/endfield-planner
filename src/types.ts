import { machines } from './data/database'
export type Point = { x: number; y: number }
export type Camera = Point & { zoom: number; angle:number }
// A recipe without this flag is pinned, including recipes in legacy saves.
export type Pole = 'L'|'T'
export type Building = { kind: string; rotation: number; mirrored?: boolean; recipe?: string; autoRecipe?: boolean; resource?: string; portResources?: Record<string,string>; pipePair?: string
  poles?:Pole[]; filters?:Record<string,string>
}
export type Tool = string
export const CELL = 40
export const key = ({ x, y }: Point) => x + ',' + y
export function position(id:string) {
  const [x,y] = id.split(',').map(Number)
  return {x,y}
}
export function size(b:Building) {
  const {width,depth} = machines[b.kind].footprint
  return b.rotation % 180 ? {w:depth,h:width} : {w:width,h:depth}
}
export function at(buildings:Map<string,Building>, cell:Point) {
  for (const [id,b] of buildings) {
    const {x,y} = position(id), {w,h} = size(b)
    if (cell.x>=x && cell.x<x+w && cell.y>=y && cell.y<y+h) return id
  }
  return ''
}
export function fits(buildings:Map<string,Building>, p:Point, b:Building, ignore='') {
  const box = size(b)
  for (const [id,item] of buildings) {
    if (id===ignore) continue
    const {x,y} = position(id), {w,h} = size(item)
    if (p.x<x+w && p.y<y+h && x<p.x+box.w && y<p.y+box.h) return false
  }
  return true
}
