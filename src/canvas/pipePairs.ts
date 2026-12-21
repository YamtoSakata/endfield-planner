import { machines } from '../data/database'
import { t } from '../i18n'
import { maxPipeDistance, pipeCenter, pipeHandle } from '../pipelines'
import { format } from '../simulation'
import { pipePairError, type snapshot } from '../store'
import { CELL, type Camera, type Point } from '../types'
import { screen } from './camera'

export function drawPipePairs(ctx:CanvasRenderingContext2D,cam:Camera,state:ReturnType<typeof snapshot>,
  print:boolean,wire:string|undefined,pointer:Point|null,pointed:string) {
  const {buildings,stats,layers}=state
  const radius=Math.max(2,Math.min(11,CELL*cam.zoom*.21))
  const handles=new Map<string,Point>()
  for(const [id,b] of buildings) if(machines[b.kind].pipeDepot)
    handles.set(id,screen(cam,pipeHandle(id,b)))
  if(!handles.size) return
  function line(a:Point,b:Point,color:string) {
    ctx.save()
    ctx.translate(a.x,a.y)
    ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x))
    const length=Math.hypot(b.x-a.x,b.y-a.y)
    ctx.beginPath()
    ctx.moveTo(0,0)
    ctx.lineTo(length,0)
    ctx.strokeStyle='#091418b0'
    ctx.lineWidth=4
    ctx.stroke()
    ctx.setLineDash([8,5])
    ctx.lineWidth=2
    ctx.strokeStyle=color
    ctx.stroke()
    if(length>2*radius+12) {
      ctx.translate(length/2,0)
      ctx.beginPath()
      ctx.moveTo(7,0)
      ctx.lineTo(-5,-6)
      ctx.lineTo(-5,6)
      ctx.fillStyle=color
      ctx.fill()
    }
    ctx.restore()
  }
  ctx.save()
  if(layers.pairs) for(const [id,peer] of stats.partners) {
    if(machines[buildings.get(id)!.kind].role!=='inlet') continue
    const focus=!print && [id,peer].some(end=>end===state.selected || end===pointed)
    line(handles.get(id)!,handles.get(peer)!,focus?'#fff5b0':'#5eead4')
  }
  const start=wire && handles.get(wire)
  if(start && wire && pointer) {
    const origin=buildings.get(wire)!, center=pipeCenter(wire,origin)
    const target=pointed!==wire && handles.has(pointed)
    const dest=target?pipeCenter(pointed,buildings.get(pointed)!):pointer
    const distance=Math.hypot(dest.x-center.x,dest.y-center.y)
    const error=target?pipePairError(wire,pointed):distance>maxPipeDistance?t('pipeTooFar'):''
    const cursor=screen(cam,pointer), end=target?handles.get(pointed)!:cursor
    const color=error?'#ff7185':target?'#6efcaf':'#5eead4'
    if(machines[origin.kind].role==='inlet') line(start,end,color)
    else line(end,start,color)
    const label=format(distance)+' / '+maxPipeDistance+' '+t('metres')+(error?' · '+error:'')
    ctx.font='600 13px "Segoe UI",sans-serif'
    const width=Math.min(ctx.canvas.clientWidth-16,ctx.measureText(label).width+20)
    const x=Math.max(8,Math.min(cursor.x+16,ctx.canvas.clientWidth-width-8))
    const y=cursor.y<155?cursor.y+24:cursor.y-46
    ctx.fillStyle='#0c161ef5'
    ctx.fillRect(x,y,width,28)
    ctx.textBaseline='middle'
    ctx.fillStyle=color
    ctx.fillText(label,x+10,y+14,width-20)
  }
  if(layers.pairs || wire || (!print && state.tool==='select' && !state.analysis))
    for(const [id,p] of handles) {
      ctx.beginPath()
      ctx.arc(p.x,p.y,radius,0,Math.PI*2)
      ctx.fillStyle='#0d2028'
      ctx.fill()
      ctx.strokeStyle=stats.partners.has(id)?'#5eead4':'#ffbf60'
      ctx.lineWidth=2
      ctx.stroke()
      if(stats.partners.has(id)) {
        ctx.beginPath()
        ctx.arc(p.x,p.y,radius*.48,0,Math.PI*2)
        ctx.fillStyle='#5eead4'
        ctx.fill()
      }
    }
  ctx.restore()
}
