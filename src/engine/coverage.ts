import { position, size, type Building, type Point } from '../types'

// Both squares extend equally beyond their footprint.
export function field(p:Point, gas=false) {
  const margin=gas?5:4
  return {x:p.x-margin,y:p.y-margin,side:gas?13:12}
}
export function powered(p:Point,id:string,b:Building) {
  const box=field(p), origin=position(id), {w,h}=size(b)
  const x=origin.x+w/2-box.x, y=origin.y+h/2-box.y
  return x>=0 && y>=0 && x<box.side && y<box.side
}
export function gasCoverage(p:Point,id:string,b:Building) {
  const box=field(p,true), origin=position(id), {w,h}=size(b)
  const x=origin.x-box.x,y=origin.y-box.y
  if(x>=0 && y>=0 && x+w<=box.side && y+h<=box.side) return 'full'
  return x+w>0 && y+h>0 && x<box.side && y<box.side?'partial':'none'
}
