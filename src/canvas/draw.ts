import { forgePoles, fieldColors, fieldLetter } from '../engine/projections'
import { BeltMotion } from '../engine/belts'
import { gateCells } from '../engine/gates'
import { field, gasCoverage, powered } from '../engine/coverage'
import { t } from '../i18n'
import {isLine,junctionMode,corePortLine,outletResource,ports,lineAt,linePath,planPlacement,forEachLayer,type Link,type Port} from '../network'
import { align, screen, screenBox } from './camera'
import { isDepotLink } from '../depot'
import { CELL, at, key, size, position, type Camera, type Point, type Building } from '../types'
import { buildingDestination, preview, snapshot, visibleLineAt } from '../store'
import { isGridIndependent, isCore, items, machines, recipeById } from '../data/database'
import { placeCore } from '../core'
import { format } from '../simulation'
import { drawAnalysis } from './analysis'
import { drawPipePairs } from './pipePairs'
import { drawIcon, drawProducts } from './indicators'
import { insidePlot, outsideCell, withinBuildingBounds } from '../plot'
import { drawFields, drawForgeZones, drawPerimeter, drawExternalLinks } from './zones'
import { splitBox, destinationBlock, placementCheck, type Block } from '../selection'

const images = new Map<string,HTMLImageElement>()
function imageFor(url:string) {
  let image = images.get(url)
  if (!image) {
    image = new Image()
    images.set(url,image)
    image.src = url
  }
  return image
}
export function bitmap(url:string | undefined, repaint?:()=>void) {
  if (!url) return
  const image=imageFor(url)
  if(!image.complete && repaint) image.onload=image.onerror=repaint
  if (image.complete && image.naturalWidth) return image
}

export async function preloadIcons(urls:Set<string>) {
  await Promise.all([...urls].map(url=>imageFor(url).decode()))
}

type PrintView={state:ReturnType<typeof snapshot>; width:number; height:number; options:import('./guide').GuideOptions}
export function draw(ctx: CanvasRenderingContext2D, cam: Camera, pointer: Point | null, repaint:()=>void,
  drag?:{box?:Point;grab?:Point;wire?:string}, print?:PrintView) {
  const state=print?.state??snapshot()
  const { buildings, stats, rotation, plot, links, lineCell, tech } = state
  const analysis=print?null:state.analysis
  const selected=analysis || print?'':state.selected, tool=analysis || print?'select':state.tool
  const w = print?.width??ctx.canvas.clientWidth, h = print?.height??ctx.canvas.clientHeight
  const sizePx = CELL * cam.zoom
  if(!print) ctx.clearRect(0, 0, w, h)
  // An unbounded sandbox can span many more cells than the image has pixels.
  const grid=print?sizePx*Math.max(1,Math.ceil(5/sizePx)):sizePx
  for (const step of [1, 5]) {
    ctx.beginPath()
    for (let x = cam.x % (grid * step); x < w; x += grid * step) {
      const px = Math.floor(x) + .5
      ctx.moveTo(px, 0)
      ctx.lineTo(px, h)
    }
    for (let y = cam.y % (grid * step); y < h; y += grid * step) {
      const py = Math.floor(y) + .5
      ctx.moveTo(0, py)
      ctx.lineTo(w, py)
    }
    ctx.strokeStyle = step === 1 ? '#78889826' : '#8999aa42'
    ctx.stroke()
  }
  ctx.fillStyle = '#60656a'
  for (let x = cam.x % (grid*5); x < w; x += grid*5)
    for (let y = cam.y % (grid*5); y < h; y += grid*5) {
      ctx.fillRect(x-3, y, 7, 1)
      ctx.fillRect(x, y-3, 1, 7)
    }

  if(plot) {
    const edge=screenBox(cam,{x:0,y:0},plot,plot)
    ctx.beginPath()
    ctx.rect(0,0,w,h)
    ctx.rect(edge.x,edge.y,edge.width,edge.height)
    ctx.fillStyle='#04060999'
    ctx.fill('evenodd')
    drawExternalLinks(ctx,cam,plot)
  }
  const hover=pointer&&{x:Math.floor(pointer.x),y:Math.floor(pointer.y)}
  const pointed = hover ? at(buildings,hover) : ''
  const target=buildings.get(pointed)
  const wire=drag?.wire??(!print && state.moving && state.moving.id!==pointed && target &&
    machines[target.kind].pipeDepot && machines[state.moving.building.kind].pipeDepot?state.moving.id:undefined)
  const moving=print||wire?null:state.moving
  const placing=!moving && hover && !pointed && machines[tool]
  const group=moving?.group??(tool==='box'?state.group:null)
  const stamp=moving && pointer?buildingDestination(moving,pointer):
    group && pointer && (drag?.grab || group.mode!=='selected')?destinationBlock(group,pointer,drag?.grab):group?.rejected
  const check=group && stamp?placementCheck(group,stamp,plot):undefined
  const movingCore=moving && isCore(moving.building.kind)
  const blockedCore=movingCore && stamp && !placeCore(buildings,links,plot,stamp.origin,moving.building.rotation)
  const plan=placing?planPlacement(buildings,links,hover,{kind:tool,rotation},plot,stats.depot):undefined
  const error=blockedCore?t('movingRequiresAFree99'):check?.error??plan?.error
  const ghost=plan?.result
  const line=!analysis&&!print&&state.line, start=!analysis&&!print&&state.start
  ctx.save()
  align(ctx,cam,{x:.5,y:.5})
  ctx.scale(sizePx,sizePx)
  const layers=state.layers
  const accents=new Map<string,string>()
  const traced=new Set<number>()
  if(state.trace&&!print) {
    // Follow inputs upstream and products downstream without crossing unrelated core ports.
    const input=new Map<string,number[]>(),output=new Map<string,number[]>()
    links.forEach((l,i)=>{
      for(const [map,id] of [[input,l.to.id],[output,l.from.id]] as const) {
        if(id && !isCore(buildings.get(id)?.kind)) {
          const group=map.get(id)??[]
          group.push(i)
          map.set(id,group)
        }
      }
    })
    for(const [map,end] of [[input,'from'],[output,'to']] as const) {
      const path=new Set<number>()
      stats.constraints.forEach((c,i)=>{
        if(c.item===state.trace||c.converted?.product===state.trace||stats.streams[i].received[state.trace]) path.add(i)
      })
      for(const i of path) {
        traced.add(i)
        const l=links[i]
        for(const port of [l.from,l.to]) if(port.id) accents.set(port.id,'#ffde55')
        const id=l[end].id
        for(const j of map.get(id)??[]) {
          if(buildings.get(id)?.kind!=='bridge'||links[j][end==='to'?'from':'to'].side%2===l[end].side%2) path.add(j)
        }
      }
    }
  }
  const removing=tool==='erase'?pointed:''
  const poles=[...buildings].filter(([id,b])=>b.kind==='pylon'&&id!==removing&&!group?.block.buildings.has(id))
  const proposed:Point[]=[]
  function coverage(p:Point,b:Building,preview=false,focus=false) {
    const gas=b.kind==='vaporizer_1'
    if(!gas && b.kind!=='pylon') return
    if(print?!gas||!print.options.zones:!preview&&!focus&&!(gas?layers.gas:layers.power)) return
    const {x,y,side}=field(p,gas)
    const env=recipeById[b.recipe??'']?.environment
    const color=gas?['#8ad6ff','#79e5df','#60a5fa','#d5ed65','#c391ff'][env??0]:'#34d399'
    ctx.save()
    ctx.fillStyle=color+(gas?(focus||preview?'44':'26'):(focus||preview?'29':'11'))
    ctx.strokeStyle=color+(focus||preview?'ff':gas?'cc':'88')
    ctx.lineWidth=Math.max((focus||preview) ? .08 : .04,1/sizePx)
    if(preview) ctx.setLineDash([.24,.12])
    else if(gas && (stats.loads[key(p)]??0)<.9999999) ctx.setLineDash([.55,.18])
    ctx.fillRect(x,y,side,side)
    ctx.strokeRect(x,y,side,side)
    if(gas) {
      ctx.setLineDash([])
      ctx.lineWidth=Math.max(.08,2/sizePx)
      ctx.beginPath()
      for(const dx of [0,side]) for(const dy of [0,side]) {
        ctx.moveTo(x+dx+(dx?-1:1),y+dy)
        ctx.lineTo(x+dx,y+dy)
        ctx.lineTo(x+dx,y+dy+(dy?-1:1))
      }
      ctx.stroke()
    }
    ctx.restore()
    if(preview&&!gas) proposed.push(p)
    if(gas && (preview||focus)) buildings.forEach((consumer,id)=>{
      const need=recipeById[consumer.recipe??'']?.gasEnv
      if(!need) return
      const hit=gasCoverage(p,id,consumer)
      if(hit!=='none') accents.set(id,hit==='full'&&(!env||env===need)?'#4ade80':'#fb7185')
    })
  }
  ctx.save()
  ctx.translate(-.5,-.5)
  buildings.forEach((b,id)=>{
    if(!withinBuildingBounds(plot,position(id),b)) return
    if(id===removing || stamp&&group?.block.buildings.has(id)) return
    const focus=id===selected||id===pointed
    coverage(position(id),b,false,focus)
    if(print?print.options.zones:layers.forge||focus) drawForgeZones(ctx,position(id),b,false,!!stats.loads[id])
  })
  if((print?print.options.zones:layers.forge) && !moving) drawFields(ctx,stats.fields,cam.angle)
  if(placing) {
    coverage(hover,{kind:tool,rotation},true)
    drawForgeZones(ctx,hover,{kind:tool,rotation},true)
  }
  stamp?.buildings.forEach((b,id)=>coverage(position(id),b,true))
  if(proposed.length || buildings.get(removing)?.kind==='pylon') buildings.forEach((b,id)=>{
    if(isGridIndependent(b.kind)||b.kind==='pylon'||!withinBuildingBounds(plot,position(id),b)) return
    const next=proposed.some(p=>powered(p,id,b))||poles.some(([pole])=>powered(position(pole),id,b))
    if(next!==stats.covered.has(id)) accents.set(id,next?'#4ade80':'#fb7185')
  })
  ctx.restore()
  function path(points:Point[],color:string,outline='#101214',pipe=false) {
    ctx.beginPath()
    ctx.lineJoin='round'
    for(const p of points) ctx.lineTo(p.x,p.y)
    ctx.strokeStyle=outline
    ctx.lineWidth=pipe ? pipeWidth : .62
    ctx.stroke()
    ctx.strokeStyle=color
    ctx.lineWidth=pipe ? .26 : .48
    ctx.stroke()
    points.slice(1,-1).forEach((p,i)=>{
      const next=points[i+2]
      ctx.save()
      ctx.translate(p.x,p.y)
      ctx.rotate(Math.atan2(next.y-p.y,next.x-p.x))
      ctx.fillStyle='#101214'
      ctx.beginPath()
      ctx.moveTo(.12,0)
      ctx.lineTo(-.08,.12)
      ctx.lineTo(-.08,-.12)
      ctx.fill()
      ctx.restore()
    })
  }
  function drawLink(l:Link,stroke:string,outline?:string) {
    path(linePath(l),stroke,outline,l.from.mode==='pipe')
    for(const tip of [l.from,l.to]) {
      if(tip.id) continue
      ctx.beginPath()
      ctx.arc(tip.x,tip.y,tip.out ? .31 : .23,0,Math.PI*2)
      ctx.fillStyle=tip.out?'#101214':analysis&&!l.reserve?'#ff7285':stroke
      ctx.fill()
      ctx.lineWidth=.09
      ctx.strokeStyle=tip.out?stroke:'#101214'
      ctx.stroke()
    }
  }
  const eraseTarget=tool==='erase' && hover && visibleLineAt(hover)
  forEachLayer(links,(l,i)=>{
    if(print?!print.options[l.from.mode]:!layers[l.from.mode]&&tool!==l.from.mode) return
    const c=stats.constraints[i]
    const color=stats.gates.has(i)?'#67ead7':l.reserve?(analysis?'#ffc044':'#929ba6'):c.mixed?'#fb7185':l.from.mode==='pipe'?'#38bdf8':'#fbbf24'
    const invalid=outsideCell(plot,l,buildings)
    const stroke=line===l && !lineCell?'white':state.trace && !print ? (traced.has(i)?'#ffde55':'#40464b'):
      layers.heat && !print && !l.reserve && !c.mixed ? (c.saturated?'#ff754c':stats.flow[i]?'#34d399':'#64748b'):color
    drawLink(l,stroke,invalid?'#ff4458':c.mixed?'#be123c':c.bottleneck?'#f43f5e':undefined)
    const deleting=eraseTarget===l
    const mark=deleting?hover:line===l?lineCell:null
    if(mark) {
      ctx.fillStyle=deleting?'#ff445855':'#ffffff33'
      ctx.fillRect(mark.x-.5,mark.y-.5,1,1)
      ctx.strokeStyle=deleting?'#ff4458':'white'
      ctx.lineWidth=Math.max(.08,1.5/sizePx)
      ctx.strokeRect(mark.x-.46,mark.y-.46,.92,.92)
    }
  })
  if(isLine(tool) && hover) {
    const anchor=start??(lineAt(links,hover,tool)?hover:null)
    if(anchor) {
      ctx.strokeStyle='#4ade80'
      ctx.lineWidth=Math.max(.07,1.5/sizePx)
      ctx.strokeRect(anchor.x-.45,anchor.y-.45,.9,.9)
    }
  }
  if(start&&pointer&&hover) {
    const result=preview(pointer)
    if(result?.block) {
      const tail=result.block.links.find(l=>l.reserve)
      if(tail) drawLink(tail,'#929ba6')
    }
    ctx.globalAlpha=.75
    if(result) path(linePath(result.line),'#4ade80',undefined,start.mode==='pipe')
    else path([start,{x:hover.x,y:start.y},hover],'#f87171')
  }
  ctx.restore()
  function tile(p:Point,b:Building,id='') {
    const footprint=size(b)
    const box=screenBox(cam,p,footprint.w,footprint.h)
    const {x,y}=box
    let {width,height}=box
    if (x+width<0 || y+height<0 || x>w || y>h) return
    const f = machines[b.kind], r = recipeById[b.recipe ?? '']
    const core=isCore(b.kind)
    const resource = core||r?.projector?undefined:items[b.resource ?? r?.outputs[0]?.itemId ?? '']
    const missing=stats.nodeIssues[id]?.some(issue=>issue.kind==='missingOutput')
    const offline=stats.depot.disconnected.has(id)
    const invalid=!withinBuildingBounds(plot,p,b) || offline || (!id && (stamp?!!error:!ghost))
    if(id && state.trace && !print && (b.resource===state.trace||stats.nominal[id]?.inputs[state.trace]||stats.nominal[id]?.outputs[state.trace])) accents.set(id,'#ffde55')
    const accent = accents.get(id) ?? (stats.restricted.has(id)||invalid || tool==='erase' && id===pointed ? '#ff4458' : missing ? '#f87171' :
      stats.mixed.has(id)?'#fb7185':!id || id===selected || id===pointed ? '#ffba22' :
      stats.backpressure.has(id)?'#fb923c':core?'#6ee7b7':isDepotLink(b.kind)?'#72d7ec':resource?.color ?? '#90979e')
    ctx.save()
    ctx.translate(x+width/2,y+height/2)
    if (!id) ctx.globalAlpha=.7
    ctx.fillStyle=offline?'#47232b':core?'#1c3030':isDepotLink(b.kind)?'#162f39':'#25292c'
    ctx.fillRect(-width/2+2,-height/2+2,width-4,height-4)
    ctx.strokeStyle=accent
    ctx.lineWidth=accents.has(id)?4:invalid?3:2
    ctx.strokeRect(-width/2+2,-height/2+2,width-4,height-4)
    if(core) {
      ctx.lineWidth=1
      ctx.strokeStyle='#6ee7b74d'
      ctx.strokeRect(-width*.39,-height*.39,width*.78,height*.78)
    }
    ctx.save()
    ctx.rotate((b.rotation+cam.angle)*Math.PI/180)
    ctx.fillStyle=accent

    ctx.textAlign='center'
    ctx.textBaseline='middle'
    const poleImage=b.kind==='pylon'?bitmap(f.iconUrl,repaint):undefined
    if(poleImage) drawIcon(ctx,poleImage,0,0,width*.78)
    else if (f.role==='belt'||b.kind==='pylon') {
      if(b.mirrored) ctx.scale(-1,1)
      ctx.font='bold '+sizePx*(b.kind==='pylon'?1.85:.65)+'px sans-serif'
      ctx.fillText(stats.mixed.has(id)?'!':({splitter:'⑂',merger:'⋗',bridge:'╪'} as Record<string,string>)[b.kind]??'ϟ',0,0)
    }
    ctx.restore()
    if (f.role!=='belt'&&b.kind!=='pylon') {
      // Keep the rate legible when a one-cell-wide depot is rotated.
      if ((width<=sizePx+1e-6 || isDepotLink(b.kind)) && height>width+1) {
        ctx.rotate(-Math.PI/2)
        ;[width,height]=[height,width]
      }
      const font = Math.min(16,Math.max(7,12*cam.zoom),height*.33)
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.font='bold '+font+'px sans-serif'
      ctx.fillStyle='#f4f4f5'
      const external = f.role==='source'||f.role==='sink'||!!f.pipeDepot
      const asset = f.role==='source' && resource ? resource : f
      const image = bitmap(asset.iconUrl,repaint)
      const compact = height < font*5 && width>height
      const multiple=r?.outputs.length>1
      const badge=!!(r || (f.capacity && b.resource))
      const overview=width<65 || height<26 || (print&&!print.options.labels)
      const side = Math.min(width*(multiple ? .28 : overview ? .62 : .42),height*(overview ? .78 : .51),core?140:72)
      const cx = overview ? 0 : compact ? -width/2+side/2+6 : multiple ? -width*.28 : badge ? -width*.09 : 0
      const cy = compact || overview ? 0 : -height*.18
      if (image) drawIcon(ctx,image,cx,cy,side)
      else {
        ctx.fillStyle=resource?.color ?? accent
        ctx.beginPath()
        ctx.arc(cx,cy,side*.3,0,Math.PI*2)
        ctx.fill()
      }
      if(r?.projector) {
        const poles=forgePoles(b)
        for(const [i,pole] of poles.entries()) {
          ctx.fillStyle=fieldColors[pole]
          ctx.fillRect(-width*.36+i*width*.72/poles.length,-height*.42,width*.72/poles.length-1,Math.max(2,height*.023))
        }
      }
      if(id && badge) {
        const products=r?Object.keys(stats.nominal[id].outputs):[b.resource!]
        const active=(r?stats.loads[id]:stats.drawn[id])>0
        drawProducts(ctx,products,active,width,height,sizePx,url=>bitmap(url,repaint))
      }
      if(!overview) {
        ctx.translate(compact ? side/2 : 0,compact ? 0 : height*.25)
        const textWidth = Math.max(1,width-14-(compact ? side : 0))
        const depotName=f.pipeDepot && (f.role==='inlet'?t('inlet'):t('outlet'))+(f.pipeDepot===2?' ×2':'')
        ctx.fillStyle='#f4f4f5'
        ctx.fillText(resource?.name ?? depotName ?? f.name,0,external||r||core ? -font*.65 : 0,core?width*.72:textWidth)
        ctx.fillStyle=accent
        if(core) {
          ctx.fillText('⚡ '+format(b.kind==='pac'?tech.pac:tech.subPac)+(' '+t('kw')),0,font*.65,width*.68)
        }
        else if (f.role==='source') ctx.fillText(format(stats.drawn[id]??0)+' / '+format(stats.sourceLimits[id]??0)+(' '+t('unitsMin')),0,font*.65,textWidth)
        else if (f.pipeDepot && !b.pipePair) {
          ctx.fillStyle='#ffbf60'
          ctx.fillText(t('pipeUnpaired'),0,font*.65,textWidth)
        }
        else if (external) ctx.fillText((f.role==='outlet'?'↑ ':'↓ ')+format(stats.drawn[id]??0)+t('min'),0,font*.65,textWidth)
        else if (r?.projector && id) {
          const poles=forgePoles(b)
          const status=stats.projectionIssues.get(id)
          const output=Object.values(stats.machineRates[id].outputs).reduce((a,b)=>a+b,0)
          ctx.fillStyle=stats.loads[id]?fieldColors[poles[0]]:'#ffad75'
          ctx.fillText(poles.map(fieldLetter).join(' / ')+' · '+(status?t('forgeFeed'):
            stats.loads[id]?'≈ '+format(output)+t('min'):t('noPipeFlow')),0,font*.65,textWidth)
        }
        else if (r) {
          const output=stats.machineRates[id]?.outputs[r.outputs[0]?.itemId]
          const label=layers.output&&output!==undefined?format(output)+t('min'):f.name
          const issue=stats.restricted.has(id)?'⊘ ':r.gasEnv && !stats.nominal[id]?.active?'◌ ':missing?'↗ ':stats.backpressure.has(id)?'Ⅱ ':''
          ctx.fillText(issue+(missing?t('noOutlet0'):label+' · '+format((stats.loads[id]??0)*(r.facilitiesPerRun??1)*100)+'%'),0,font*.65,textWidth)
        }
      }
    }
    ctx.restore()
    ctx.save()
    align(ctx,cam,p)
    ctx.scale(sizePx,sizePx)
    if(id&&(!stats.covered.has(id)||stats.power>0)&&!isGridIndependent(b.kind)&&b.kind!=='pylon') {
      ctx.fillStyle='#fb7185'
      ctx.font='bold .45px sans-serif'
      ctx.fillText('ϟ',.14,.55)
    }
    const transport=f.role==='belt'?junctionMode(key(p),id?links:stamp?.links??ghost?.links??links,tool):'belt'
    for(const [index,v] of ports(p.x+','+p.y,b,transport).entries()) {
      ctx.save()
      ctx.translate(v.x-p.x+.5,v.y-p.y+.5)
      if(core) {
        const focused=id && id===selected && state.corePort===index
        ctx.fillStyle=v.out?(focused?'#ffba2255':'#53452b'):(focused?'#41df9b88':'#234749')
        ctx.fillRect(-.44,-.44,.88,.88)
        const item=v.out?outletResource(b,v):stats.constraints[corePortLine(links,v)]?.item
        const image=item && bitmap(items[item]?.iconUrl,repaint)
        if(image) {
          ctx.save()
          ctx.rotate(-cam.angle*Math.PI/180)
          drawIcon(ctx,image,0,0,.62)
          ctx.restore()
        }
      }
      ctx.rotate(v.side*Math.PI/2)
      ctx.translate(core ? .24 : .36,0)
      if(!v.out) ctx.rotate(Math.PI)
      ctx.globalAlpha=isLine(tool)&&tool!==v.mode ? .3:1
      if(core) ctx.scale(1.55,1.55)
      ctx.fillStyle=core && !v.out?'#6ee7b7':v.mode==='pipe'?'#38bdf8':'#fbbf24'
      ctx.strokeStyle='#111'
      ctx.lineWidth=.04
      ctx.beginPath()
      ctx.moveTo(.17,0)
      ctx.lineTo(-.13,-.17)
      ctx.lineTo(-.13,.17)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
  }
  buildings.forEach((b,id)=>tile(position(id),b,id))
  if(plot) {
    ctx.save()
    const extent=plot*sizePx
    const edge=screenBox(cam,{x:0,y:0},plot,plot)
    drawPerimeter(ctx,edge.x,edge.y,extent)
    for(const p of gateCells(plot,stats.rules)) {
      ctx.save()
      align(ctx,cam,p)
      ctx.scale(sizePx,sizePx)
      ctx.fillStyle='#67ead7'
      ctx.fillRect(.1,.1,.8,.8)
      ctx.fillStyle='#173336'
      ctx.font='bold .65px sans-serif'
      ctx.fillText('→',.16,.68)
      ctx.restore()
    }
    if(hover && tool==='belt' && !insidePlot(plot,hover)) {
      ctx.strokeStyle='#ff4458'
      const cell=screenBox(cam,hover,1,1)
      ctx.strokeRect(cell.x,cell.y,sizePx,sizePx)
    }
    ctx.restore()
  }
  if(!print||print.options.pipe) drawPipePairs(ctx,cam,state,!!print,wire,pointer,pointed)
  if(analysis) drawAnalysis(ctx,cam,hover,url=>bitmap(url,repaint))
  if (placing) tile(hover,ghost?.building??{kind:tool,rotation})
  function highlight(block:Block,color:string) {
    ctx.save()
    align(ctx,cam,{x:0,y:0})
    ctx.scale(sizePx,sizePx)
    ctx.strokeStyle=color
    ctx.fillStyle=color+'24'
    ctx.lineWidth=2.5/sizePx
    ctx.lineJoin='round'
    ctx.beginPath()
    for(const [id,b] of block.buildings) {
      const {x,y}=position(id), {w,h}=size(b)
      ctx.rect(x,y,w,h)
      ctx.fillRect(x,y,w,h)
    }
    // Trace only the outer edges of consecutive selected cells.
    const cells=new Set(block.links.flatMap(l=>l.cells.map(key)))
    for(const line of block.links) for(const {x,y} of line.cells) {
      ctx.fillRect(x,y,1,1)
      function edge(dx:number,dy:number) {
        if(cells.has(key({x:x+dx,y:y+dy}))) return
        const cx=x+.5+dx*.5,cy=y+.5+dy*.5
        ctx.moveTo(cx+dy*.5,cy-dx*.5)
        ctx.lineTo(cx-dy*.5,cy+dx*.5)
      }
      edge(1,0)
      edge(-1,0)
      edge(0,1)
      edge(0,-1)
    }
    ctx.stroke()
    ctx.restore()
  }
  if(tool==='box' && drag?.box && pointer) {
    const picked=splitBox(state,drag.box,pointer)
    if(picked) highlight(picked.block,'#ffde55')
    const a=screen(cam,drag.box),b=screen(cam,pointer)
    ctx.save()
    ctx.fillStyle='#ffae192e'
    ctx.strokeStyle='#ffbd29'
    ctx.lineWidth=2
    ctx.fillRect(a.x,a.y,b.x-a.x,b.y-a.y)
    ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y)
    ctx.restore()
  } else if(stamp) {
    if(group && group.mode!=='paste') {
      ctx.save()
      align(ctx,cam,{x:0,y:0})
      ctx.scale(sizePx,sizePx)
      ctx.fillStyle='#101316aa'
      const source=group.original??group.block
      source.buildings.forEach((b,id)=>{
        const {x,y}=position(id)
        ctx.fillRect(x,y,size(b).w,size(b).h)
      })
      for(const line of source.links) for(const p of line.cells) ctx.fillRect(p.x,p.y,1,1)
      ctx.restore()
    }
    ctx.save()
    align(ctx,cam,{x:0,y:0})
    ctx.scale(sizePx,sizePx)
    stamp.buildings.forEach((b,id)=>drawForgeZones(ctx,position(id),b,true))
    ctx.translate(.5,.5)
    forEachLayer(stamp.links,l=>drawLink(l,l.from.mode==='pipe'?'#65d6ff':'#ffce57'))
    ctx.restore()
    stamp.buildings.forEach((b,id)=>tile(position(id),b))
    highlight(stamp,error?'#ff4458':movingCore?'#6ee7b7':'#ffde55')
    if(check?.cells.size) {
      ctx.save()
      ctx.fillStyle='#ff253a99'
      ctx.strokeStyle='#ff4458'
      ctx.lineWidth=2
      for(const id of check.cells) {
        const {x,y,width,height}=screenBox(cam,position(id),1,1)
        ctx.fillRect(x,y,width,height)
        ctx.strokeRect(x,y,width,height)
      }
      ctx.restore()
    }
  } else if(group?.mode==='selected') highlight(group.block,'#ffde55')
  if(error && pointer) {
    const p=screen(cam,pointer)
    ctx.save()
    ctx.font='600 12px "Segoe UI",sans-serif'
    const width=Math.min(w-16,ctx.measureText(error).width+22)
    const x=Math.max(8,Math.min(w-width-8,p.x-width/2))
    const y=p.y<155?p.y+24:p.y-46
    ctx.fillStyle='#321b20f5'
    ctx.fillRect(x,y,width,28)
    ctx.fillStyle='#ff9da8'
    ctx.fillText(error,x+11,y+18,width-22)
    ctx.restore()
  }
}

export function particleMotion(belts=new BeltMotion()) {
  return {belts,pipes:new WeakMap<Port,{item:string;time:number;distance:number}>()}
}
const pipeWidth=.37
const pipeMasks=new WeakMap<Link[],Path2D>()
// Items travel on a separate canvas. Cut out the upper level before drawing
// fluid particles, including where a pipe follows a belt for several cells.
function maskPipes(ctx:CanvasRenderingContext2D,links:Link[]) {
  let mask=pipeMasks.get(links)
  if(!mask) {
    mask=new Path2D()
    for(const l of links) if(l.from.mode==='pipe') {
      mask.moveTo(l.from.x,l.from.y)
      for(const p of l.cells) mask.lineTo(p.x,p.y)
      mask.lineTo(l.to.x,l.to.y)
    }
    pipeMasks.set(links,mask)
  }
  ctx.save()
  ctx.globalCompositeOperation='destination-out'
  ctx.lineWidth=pipeWidth
  ctx.lineCap=ctx.lineJoin='round'
  ctx.stroke(mask)
  ctx.restore()
}

// Each adjacent pair of points is one cell apart, including the two ports.
// Density (particles/cell) × speed (cells/s) = rate / 60.
export function drawParticles(ctx:CanvasRenderingContext2D,cam:Camera,timeMs:number,motion=particleMotion(),repaint=()=>{}) {
  const state=snapshot()
  const {links,stats,layers,tool}=state
  motion.belts.advance(state,timeMs)
  const scale=CELL*cam.zoom
  ctx.clearRect(0,0,ctx.canvas.clientWidth,ctx.canvas.clientHeight)
  ctx.save()
  align(ctx,cam,{x:.5,y:.5})
  ctx.scale(scale,scale)
  ctx.lineWidth=.055
  ctx.strokeStyle='#101214'
  let hasBeltItems=false
  forEachLayer(links,({from,cells,to},i)=>{
    if(hasBeltItems && from.mode==='pipe' && (layers.pipe || tool==='pipe')) {
      maskPipes(ctx,links)
      hasBeltItems=false
    }
    if(!layers[from.mode]||!layers.motion) return
    function point(d:number) {
      const j=Math.floor(d), t=d-j
      const a=cells[j-1]??from, b=cells[j]??to
      const x=a.x+(b.x-a.x)*t, y=a.y+(b.y-a.y)*t
      const {x:px,y:py}=screen(cam,{x:x+.5,y:y+.5})
      if(px < -scale || px>ctx.canvas.clientWidth+scale || py < -scale || py>ctx.canvas.clientHeight+scale) return
      return {x,y}
    }
    if(from.mode==='belt') {
      motion.belts.visit(from,(item,d,flash)=>{
        const p=point(d)
        if(!p) return
        const image=bitmap(items[item].iconUrl,repaint)
        if(!image) return
        hasBeltItems=true
        ctx.fillStyle='#101418ed'
        ctx.beginPath()
        ctx.arc(p.x,p.y,.32,0,2*Math.PI)
        ctx.fill()
        if(flash) {
          ctx.save()
          ctx.globalAlpha=flash
          ctx.strokeStyle='#fff9bb'
          ctx.lineWidth=.07
          ctx.stroke()
          ctx.restore()
        }
        drawIcon(ctx,image,p.x,p.y,.6)
      })
      return
    }
    const {item}=stats.constraints[i]
    const rate=stats.flow[i]/60
    if(!item || !rate) {
      motion.pipes.delete(from)
      return
    }
    const last=motion.pipes.get(from)
    const previous=last?.item===item?last:undefined
    const elapsed=(timeMs-(previous?.time??0))/1000
    const spacing=1/Math.min(3,Math.sqrt(rate))
    const distance=((previous?.distance??0)+elapsed*rate*spacing)%spacing
    motion.pipes.set(from,{item,time:timeMs,distance})
    ctx.fillStyle=items[item].color
    for(let d=distance;d<cells.length+Number(!!to.id)-.28;d+=spacing) {
      if(d<.28) continue
      const p=point(d)
      if(!p) continue
      ctx.beginPath()
      ctx.arc(p.x,p.y,.115,0,2*Math.PI)
      ctx.fill()
      ctx.stroke()
    }
  })
  ctx.restore()
}
