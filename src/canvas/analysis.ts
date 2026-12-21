import { screen, screenBox } from './camera'
import { items, machines } from '../data/database'
import { edgeId, type Finding, type Mark } from '../engine/analysis'
import { directions, forEachLayer, lineAt, linePath, type Link, type Port } from '../network'
import { format } from '../simulation'
import { snapshot } from '../store'
import { at, CELL, position, size, type Camera, type Point } from '../types'

function midpoint({from,to,cells}:Link) {
  const p=to.id?cells[Math.floor(cells.length/2)]:to
  return p?{x:p.x+.5,y:p.y+.5}:{x:(from.x+to.x+1)/2,y:(from.y+to.y+1)/2}
}

function socket(p:Port) {
  const d=directions[p.side]
  return {x:p.x+.5+d.x*.36,y:p.y+.5+d.y*.36}
}

export function targetCenter({target,port,cell}:Finding) {
  if(cell) return {x:cell.x+.5,y:cell.y+.5}
  if(port) return socket(port)
  const {buildings,links}=snapshot()
  const b=buildings.get(target)
  if(!b) return midpoint(links[Number(target.split(':')[1])])
  const p=position(target), {w,h}=size(b)
  return {x:p.x+w/2,y:p.y+h/2}
}

function color(mark:Mark) {
  if(mark.findings.some(v=>v.critical)) return '#ff7285'
  if(mark.findings.length || mark.action==='add') return '#ffc044'
  if(mark.load===undefined) return '#97a1ae'
  return mark.load>=.999999?'#54e7ac':mark.load>0?'#99b3c9':'#ff7285'
}

// Trace both sides of the route, including the turns and adjoining ports.
function contour(ctx:CanvasRenderingContext2D,path:Point[],offset:number) {
  if(path.length===1) {
    ctx.strokeRect(path[0].x-offset,path[0].y-offset,offset*2,offset*2)
    return
  }
  const normals=path.slice(1).map((p,i)=>{
    const dx=p.x-path[i].x, dy=p.y-path[i].y
    const scale=offset/Math.hypot(dx,dy)
    return {x:-dy*scale,y:dx*scale}
  })
  ctx.beginPath()
  for(const sign of [1,-1]) for(let j=0;j<path.length;j++) {
    const i=sign===1?j:path.length-1-j, p=path[i]
    const a=normals[i-1]??normals[i], b=normals[i]??a
    ctx.lineTo(p.x+sign*(a.x===b.x?a.x:a.x+b.x),p.y+sign*(a.y===b.y?a.y:a.y+b.y))
  }
  ctx.closePath()
  ctx.stroke()
}

export function drawAnalysis(ctx:CanvasRenderingContext2D,cam:Camera,hover:Point|null,
  bitmap:(url?:string)=>HTMLImageElement|undefined) {
  const {analysis,focus,buildings,links,stats}=snapshot()
  if(!analysis) return
  const scale=CELL*cam.zoom
  const px=(p:Point)=>screen(cam,p)
  const hoveredLine=hover&&lineAt(links,hover)
  const pointed=hoveredLine?edgeId(links.indexOf(hoveredLine)):hover&&at(buildings,hover)
  const selected=pointed||focus?.target
  const badges:{target:string,mark:Mark,x:number,y:number}[]=[]
  const width=ctx.canvas.clientWidth, height=ctx.canvas.clientHeight
  const dash=(mark:Mark)=>{
    ctx.strokeStyle=mark.action==='remove'?'#65cbff':'#ffc044'
    ctx.lineWidth=2.5
    ctx.setLineDash([7,5])
  }
  ctx.save()
  ctx.lineJoin='round'
  forEachLayer(links,(l,i)=>{
    const target=edgeId(i), mark=analysis.marks.get(target)!
    const path=linePath(l).map(p=>px({x:p.x+.5,y:p.y+.5}))
    const active=target===selected
    ctx.beginPath()
    for(const p of path) ctx.lineTo(p.x,p.y)
    ctx.lineWidth=scale*.36
    ctx.strokeStyle=color(mark)+'aa'
    ctx.stroke()
    if(mark.action||active) {
      ctx.save()
      ctx.strokeStyle='#fff'
      ctx.lineWidth=2
      if(mark.action) dash(mark)
      contour(ctx,path,scale*.33+1)
      ctx.restore()
    }
    const cell=mark.findings[0]?.cell
    const p=px(cell?{x:cell.x+.5,y:cell.y+.5}:midpoint(l))
    if(p.x<0||p.y<0||p.x>width||p.y>height) return
    if(active||mark.findings.length||mark.action||mark.load!>=.999999)
      badges.push({target,mark,x:p.x,y:p.y-scale*.32})
  })
  for(const [target,b] of buildings) {
    const mark=analysis.marks.get(target)!
    if(mark.load===undefined && !mark.findings.length) continue
    const {w,h}=size(b), {x,y,width:dx,height:dy}=screenBox(cam,position(target),w,h)
    if(x+dx<0||y+dy<0||x>width||y>height) continue
    ctx.save()
    ctx.strokeStyle=color(mark)
    ctx.fillStyle=color(mark)+'18'
    ctx.lineWidth=3
    ctx.fillRect(x+2,y+2,dx-4,dy-4)
    ctx.strokeRect(x+2,y+2,dx-4,dy-4)
    if(mark.action||target===selected) {
      ctx.strokeStyle='white'
      if(mark.action) dash(mark)
      ctx.strokeRect(x-3,y-3,dx+6,dy+6)
    }
    for(const issue of mark.findings) if(issue.port) {
      const p=px(socket(issue.port))
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(p.x,p.y,Math.max(6,scale*.26),0,Math.PI*2)
      ctx.strokeStyle='#14171a'
      ctx.lineWidth=5
      ctx.stroke()
      ctx.strokeStyle=target===selected?'#fff':'#ffc044'
      ctx.lineWidth=2.5
      ctx.stroke()
    }
    ctx.restore()
    badges.push({target,mark,x:x+dx/2,y})
  }
  ctx.textBaseline='middle'
  ctx.font='600 12px system-ui'
  const boxes:{x:number,y:number,w:number,h:number}[]=[]
  const priority=(b:typeof badges[number])=>b.target===selected?4:stats.nominal[b.target]?3:b.mark.findings.length?2:b.mark.action?1:0
  for(const {target,mark,x,y} of badges.sort((a,b)=>priority(b)-priority(a))) {
    if(x<0||x>width||y>height+40) continue
    const active=target===selected
    const issue=active && focus?.target===target?focus:mark.findings.find(v=>v.critical)??mark.findings[0]
    const b=buildings.get(target)
    const facility=b&&machines[b.kind]
    const asset=facility?.pipeDepot ? facility : items[issue?.item??mark.item??'']??facility
    const image=bitmap(asset?.iconUrl)
    const action=issue?.critical?undefined:issue?.action??mark.action
    const prefix=action==='remove'?'− ':action==='add'?'+ ':''
    const pct=format((mark.load??0)*100)+'%'
    const title=prefix+(issue?.label??pct)+(issue && (b?.recipe || facility?.pipeDepot)?' · '+pct:'')
    const lines=[title]
    if(active&&issue) {
      let line=''
      for(const word of issue.text.split(' ')) {
        if(line && ctx.measureText(line+' '+word).width>252) {
          lines.push(line)
          line=''
        }
        line+=(line?' ':'')+word
      }
      lines.push(line)
    } else if(issue && cam.zoom>=.7) {
      const summary=issue.summary??(issue.item?items[issue.item].name:issue.text)
      if(ctx.measureText(summary).width<=240) lines.push(summary)
    }
    const inset=image?31:9
    const w=Math.min(width-8,Math.max(...lines.map(s=>ctx.measureText(s).width))+inset+10),h=lines.length*16+10
    const left=Math.max(4,Math.min(x-w/2,width-w-4))
    let top=Math.max(4,Math.min(y-h-6,height-h-4))
    const overlaps=()=>boxes.some(r=>left<r.x+r.w+3&&left+w+3>r.x&&top<r.y+r.h+3&&top+h+3>r.y)
    if(overlaps()&&!active) {
      if(!issue&&!mark.action&&!b?.recipe) continue
      const initial=top
      const offset=[-1,1,-2,2,-3,3].find(step=>{
        top=initial+step*(h+4)
        return top>=4 && top+h<=height-4 && !overlaps()
      })
      if(!offset) continue
    }
    boxes.push({x:left,y:top,w,h})
    ctx.beginPath()
    ctx.roundRect(left,top,w,h,4)
    ctx.fillStyle='#101418f7'
    ctx.fill()
    const accent=action==='remove'?'#65cbff':color(mark)
    ctx.lineWidth=active?2:1
    ctx.strokeStyle=accent
    ctx.stroke()
    if(image) ctx.drawImage(image,left+5,top+3,20,20)
    lines.forEach((s,j)=>{
      ctx.fillStyle=j?'#f4f4f5':accent
      ctx.fillText(s,left+inset,top+13+j*16,w-inset-5)
    })
  }
  ctx.restore()
}
