import { t } from '../i18n'
import { directions } from '../network'
import { CELL, size, type Building, type Camera, type Point } from '../types'
import { externalLinks, type PlotSize } from '../plot'
import { align } from './camera'

export function drawExternalLinks(ctx:CanvasRenderingContext2D,cam:Camera,plot:PlotSize) {
  const {top,left}=externalLinks(plot)
  const cell=CELL*cam.zoom, length=cell*plot, depth=Math.min(28,Math.max(14,cell))
  function strip(angle:number) {
    ctx.fillStyle='#13222d'
    ctx.fillRect(0,-depth,length,depth)
    for(let i=0;i<plot;i++) {
      ctx.fillStyle=i%5?'#34657a':'#478aa1'
      ctx.fillRect(i*cell+.5,2-depth,cell-1,depth-5)
      ctx.fillStyle='#9beafa'
      ctx.fillRect((i+.24)*cell,-6,cell*.52,3)
    }
    ctx.fillStyle='#78d7ee'
    ctx.fillRect(0,-2,length,2)
    if(length>160) {
      ctx.fillStyle='#13222d'
      ctx.fillRect(length/2-65,-depth,130,depth-2)
      ctx.fillStyle='#9beafa'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.font='bold 10px "Segoe UI",sans-serif'
      ctx.save()
      ctx.translate(length/2,-depth/2-1)
      if(angle===180 || angle===90) ctx.rotate(Math.PI)
      ctx.fillText((t('depotBus')+'  ')+plot,0,0)
      ctx.restore()
    }
  }
  if(!top) return
  ctx.save()
  align(ctx,cam,{x:0,y:0})
  strip(cam.angle)
  if(left) {
    ctx.translate(0,length)
    ctx.rotate(-Math.PI/2)
    strip((cam.angle+270)%360)
  }
  ctx.restore()
}

export { forgeZones } from '../engine/projections'
import { fieldColors, fieldLetter, forgePoles, forgeZones, type Field } from '../engine/projections'

// Grid coordinates. The second projection turns with the first one.
export function drawForgeZones(ctx:CanvasRenderingContext2D,p:Point,b:Building,preview=false,active=false) {
  forgeZones(p,b).forEach(({x,y,w,h,dir},i)=>{
    ctx.save()
    ctx.translate(x+w/2,y+h/2)
    ctx.rotate(Math.atan2(dir.y,dir.x))
    ctx.translate(-w/2,-h/2)
    const color=fieldColors[forgePoles(b)[i]]
    if(!active && !preview) ctx.globalAlpha=.48
    const light=ctx.createLinearGradient(0,0,w,0)
    light.addColorStop(0,color+(preview?'77':active?'66':'33'))
    light.addColorStop(1,color+'12')
    ctx.fillStyle=light
    ctx.fillRect(0,0,w,h)
    ctx.strokeStyle=color
    ctx.lineWidth=.045
    if(preview) ctx.setLineDash([.22,.13])
    ctx.strokeRect(0,0,w,h)
    ctx.setLineDash([])
    ctx.lineWidth=.09
    ctx.beginPath()
    for(const n of [1,2,3,4]) {
      ctx.moveTo(.04,n)
      ctx.lineTo(.32,n)
    }
    for(const u of [w/2-.35,w/2+.1]) {
      ctx.moveTo(u,h/2-.36)
      ctx.lineTo(u+.32,h/2)
      ctx.lineTo(u,h/2+.36)
    }
    ctx.stroke()
    ctx.restore()
  })
}

// Resolve the overlap per tile so partially shared fields retain their edges.
export function drawFields(ctx:CanvasRenderingContext2D,fields:Map<string,Field>,angle:number) {
  const visited=new Set<string>()
  for(const [id,f] of fields) {
    const [x,y]=id.split(',').map(Number)
    const color=fieldColors[f.kind]
    if(f.ids.length>1) {
      ctx.fillStyle=color+'60'
      ctx.fillRect(x,y,1,1)
    }
    const group=f.ids.join('/')+f.kind+f.tier
    if(visited.has(group)) continue
    visited.add(group)
    ctx.save()
    ctx.translate(x+.5,y+.5)
    ctx.rotate(-angle*Math.PI/180)
    ctx.fillStyle='#14171cef'
    ctx.fillRect(-.46,-.3,.92,.6)
    ctx.font='bold .32px "Segoe UI",sans-serif'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillStyle=color
    ctx.fillText(fieldLetter(f.kind)+' T'+f.tier,0,0,.84)
    ctx.restore()
  }
}

export function drawPerimeter(ctx:CanvasRenderingContext2D,x:number,y:number,extent:number) {
  const thickness=10
  ctx.save()
  ctx.beginPath()
  ctx.rect(x-thickness,y-thickness,extent+2*thickness,extent+2*thickness)
  ctx.rect(x,y,extent,extent)
  ctx.clip('evenodd')
  ctx.fillStyle='#111316'
  ctx.fillRect(x-thickness,y-thickness,extent+2*thickness,extent+2*thickness)
  ctx.beginPath()
  for(let offset=-2*thickness;offset<=2*(extent+thickness);offset+=20) {
    ctx.moveTo(x+offset+thickness,y-thickness)
    ctx.lineTo(x+offset-extent-thickness,y+extent+thickness)
  }
  ctx.strokeStyle='#ffcb32'
  ctx.lineWidth=7
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle='#ffb523'
  ctx.lineWidth=2
  ctx.strokeRect(x,y,extent,extent)
}
