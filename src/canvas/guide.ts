import { factoryName } from '../blueprint'
import { items, machines } from '../data/database'
import { guideSummary } from '../guide'
import { t } from '../i18n'
import { locations } from '../plot'
import { blockOf } from '../selection'
import { format } from '../simulation'
import type { snapshot } from '../store'
import { stageNames } from '../technology'
import { CELL } from '../types'
import { bitmap, draw, preloadIcons } from './draw'
import { drawIcon } from './indicators'

type State=ReturnType<typeof snapshot>
type Summary=ReturnType<typeof guideSummary>
const cardWidth=510

function card(ctx:CanvasRenderingContext2D,state:State,summary:Summary,height:number) {
  const {sections,energy,warnings}=summary
  const white='#f4f6fa', muted='#b5c2d0', gold='#ffca35'
  function text(label:string,x:number,y:number,size:number,color=white,width=446,bold=false,right=false) {
    ctx.fillStyle=color
    ctx.textAlign=right?'right':'left'
    ctx.textBaseline='middle'
    ctx.font=(bold?'700 ':'500 ')+size+'px "Segoe UI", Arial, sans-serif'
    ctx.fillText(label,x,y,width)
  }
  ctx.fillStyle='#151a20'
  ctx.fillRect(0,0,cardWidth,height)
  ctx.fillStyle=gold
  ctx.fillRect(0,0,cardWidth,6)
  text('AIC   /   '+t('factoryLayout').toUpperCase(),32,39,16,gold,300,true)
  if(state.plot) text(state.plot+' × '+state.plot,478,39,16,muted,110,true,true)
  text(factoryName(state.factories.find(f=>f.id===state.activeId)!),32,84,31,white,446,true)
  text(locations[state.location].name,32,126,21)
  text('AIC  '+stageNames[state.stage],32,156,17,muted)
  ctx.fillStyle='#232b34'
  ctx.fillRect(24,190,462,88)
  energy.forEach(({label,value},i)=>{
    const x=38+152*i
    text(label,x,215,15,muted,132)
    text(value+' '+t('kw'),x,248,22,i!==2?white:state.stats.power>0?'#ff8b93':'#73e5ba',132,true)
  })
  let y=302
  for(const {label,color,rows} of sections) {
    text(label,32,y+16,20,color,310,true)
    text(t('unitsMin'),478,y+16,16,muted,115,false,true)
    y+=46
    if(!rows.length) text('—',32,y+22,20,muted)
    rows.forEach(({item,rate},index)=>{
      const top=y+index*46
      ctx.fillStyle=index%2?'#1a2027':'#20272f'
      ctx.fillRect(24,top,462,44)
      const image=bitmap(item.iconUrl)
      if(image) drawIcon(ctx,image,52,top+22,36)
      text(item.name,80,top+22,17,white,292)
      text(format(rate),470,top+22,18,color,90,true,true)
    })
    y+=Math.max(1,rows.length)*46+22
  }
  for(const warning of warnings) {
    text(warning,32,y+14,16,'#ffb18e')
    y+=30
  }
  for(const [index,color] of ['#fbbf24','#38bdf8','#929ba6'].entries()) {
    const x=32+index*156
    ctx.fillStyle=color
    ctx.fillRect(x,height-34,20,5)
    text([t('conveyor'),t('pipe'),t('reserveLabel')][index],x+28,height-32,15,muted,104)
  }
}

export type GuideOptions={scale:number;crop:boolean;summary:boolean;labels:boolean;belt:boolean;pipe:boolean;zones:boolean}
export const defaultGuide:GuideOptions={scale:1,crop:false,summary:true,labels:true,belt:true,pipe:true,zones:true}

export async function renderGuide(state:State,options=defaultGuide) {
  const {plot,buildings,stats}=state
  const summary=guideSummary(stats)
  // Include off-screen machines, PAC slot choices and every co-product.
  const urls=new Set<string>()
  const add=(url?:string)=>{if(url) urls.add(url)}
  const material=(id?:string)=>{if(id) add(items[id].iconUrl)}
  for(const [id,b] of buildings) {
    add(machines[b.kind].iconUrl)
    material(b.resource)
    Object.values(b.portResources??{}).forEach(material)
    Object.keys(stats.nominal[id]?.outputs??{}).forEach(material)
  }
  for(const {item} of stats.constraints) material(item)
  for(const {rows} of summary.sections) for(const {item} of rows) add(item.iconUrl)
  await preloadIcons(urls)

  const {origin,w,h}=blockOf(state)
  const frame=options.crop?0:plot
  const left=frame?Math.min(origin.x,0):origin.x, top=frame?Math.min(origin.y,0):origin.y
  const width=(frame?Math.max(frame,origin.x+w):origin.x+w)-left
  const height=(frame?Math.max(frame,origin.y+h):origin.y+h)-top
  const cell=Math.min(56,2680/Math.max(width,height))
  const mapWidth=Math.max(options.summary?760:1,Math.ceil(width*cell)+88)
  const rows=summary.sections.reduce((sum,s)=>sum+Math.max(1,s.rows.length),0)
  const cardHeight=506+46*rows+30*summary.warnings.length
  const scale=Math.min(2,Math.max(1,Math.max(width,height)*cell/1250),3200/cardHeight)
  const mapHeight=Math.max(Math.ceil(height*cell)+88,options.summary?Math.ceil(cardHeight*scale):0)
  const canvas=document.createElement('canvas')
  const pixels=mapWidth+(options.summary?Math.ceil(cardWidth*scale):0)
  canvas.width=Math.ceil(pixels*options.scale)
  canvas.height=Math.ceil(mapHeight*options.scale)
  const ctx=canvas.getContext('2d')!
  ctx.scale(options.scale,options.scale)
  ctx.fillStyle='#1c2025'
  ctx.fillRect(0,0,mapWidth,mapHeight)
  const x=(mapWidth-width*cell)/2, y=(mapHeight-height*cell)/2
  const cam={x:x-left*cell,y:y-top*cell,angle:0,zoom:cell/CELL}
  ctx.save()
  ctx.beginPath()
  ctx.rect(0,0,mapWidth,mapHeight)
  ctx.clip()
  draw(ctx,cam,null,()=>{},undefined,{state,width:mapWidth,height:mapHeight,options})
  if(!plot) {
    ctx.strokeStyle='#ffca35'
    ctx.lineWidth=2
    ctx.strokeRect(x-14,y-14,width*cell+28,height*cell+28)
  }
  ctx.restore()
  ctx.translate(mapWidth,0)
  ctx.scale(scale,scale)
  if(options.summary) card(ctx,state,summary,mapHeight/scale)
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),'image/png'))
}
