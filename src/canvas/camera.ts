import { CELL, type Camera, type Point } from '../types'

// Exact quarter turns avoid rounding errors at cell boundaries.
export function turn({x,y}:Point,angle:number):Point {
  switch(angle) {
    case 90: return {x:-y,y:x}
    case 180: return {x:-x,y:-y}
    case 270: return {x:y,y:-x}
    default: return {x,y}
  }
}
export function screen(cam:Camera,p:Point) {
  const q=turn(p,cam.angle), scale=CELL*cam.zoom
  return {x:cam.x+q.x*scale,y:cam.y+q.y*scale}
}
export function world(cam:Camera,p:Point) {
  const scale=CELL*cam.zoom
  return turn({x:(p.x-cam.x)/scale,y:(p.y-cam.y)/scale},360-cam.angle)
}
export function screenBox(cam:Camera,p:Point,w:number,h:number) {
  const a=screen(cam,p), b=screen(cam,{x:p.x+w,y:p.y+h})
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)}
}
export function rotateView(cam:Camera,pivot:Point) {
  const delta=turn({x:cam.x-pivot.x,y:cam.y-pivot.y},90)
  cam.x=pivot.x+delta.x
  cam.y=pivot.y+delta.y
  cam.angle=(cam.angle+90)%360
}
export function align(ctx:CanvasRenderingContext2D,cam:Camera,p:Point) {
  const q=screen(cam,p)
  ctx.translate(q.x,q.y)
  if(cam.angle) ctx.rotate(cam.angle*Math.PI/180)
}
