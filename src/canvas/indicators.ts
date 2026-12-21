import { t } from '../i18n'
import { screenBox } from './camera'
import { items } from '../data/database'
import { fluidWarning } from '../engine/analysis'
import { snapshot } from '../store'
import { position, size, type Camera, type Point } from '../types'

export function drawIcon(ctx:CanvasRenderingContext2D,image:HTMLImageElement,x:number,y:number,side:number) {
  const scale=side/Math.max(image.naturalWidth,image.naturalHeight)
  const w=image.naturalWidth*scale, h=image.naturalHeight*scale
  ctx.drawImage(image,x-w/2,y-h/2,w,h)
}

// Draw in screen coordinates so the badge stays upright on rotated machines.
export function drawProducts(ctx:CanvasRenderingContext2D,products:string[],active:boolean,
  width:number,height:number,cell:number,bitmap:(url?:string)=>HTMLImageElement|undefined) {
  if(!products.length) return
  const inset=cell*.29
  // Leave the left third of the roof for the facility image on multi-output jobs.
  const space=products.length>1 ? width*.62-inset : width-2*inset
  const side=Math.min(58,cell*.84,height*.24,space/products.length)
  const w=side*products.length
  ctx.save()
  ctx.translate(width/2-inset-w,-height/2+inset)
  ctx.beginPath()
  ctx.roundRect(0,0,w,side,side*.18)
  ctx.fillStyle=active?'#27251b':'#15191e'
  ctx.strokeStyle=active?'#ffcd51':'#747e88'
  ctx.lineWidth=Math.min(2,side*.055)
  if(active) {
    ctx.shadowColor='#ffad25'
    ctx.shadowBlur=side*.38
  }
  ctx.fill()
  ctx.stroke()
  ctx.shadowBlur=0
  if(!active) ctx.globalAlpha=.58
  products.forEach((item,i)=>{
    const image=bitmap(items[item].iconUrl)
    if(image) drawIcon(ctx,image,side*(i+.5),side/2,side*.9)
  })
  ctx.restore()
}

function crossedDrop(ctx:CanvasRenderingContext2D,x:number,y:number,side:number,red:boolean) {
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(side/24,side/24)
  ctx.beginPath()
  ctx.moveTo(0,-10)
  ctx.bezierCurveTo(-3,-5,-8,0,-8,3)
  ctx.bezierCurveTo(-8,13,8,13,8,3)
  ctx.bezierCurveTo(8,0,3,-5,0,-10)
  ctx.fillStyle=red?'#ff6076':'#58ceff'
  ctx.fill()
  ctx.lineCap='round'
  ctx.beginPath()
  ctx.moveTo(-9,-9)
  ctx.lineTo(9,9)
  ctx.strokeStyle='#10151c'
  ctx.lineWidth=5
  ctx.stroke()
  ctx.strokeStyle=red?'#58ceff':'#ff6076'
  ctx.lineWidth=2.6
  ctx.stroke()
  ctx.restore()
}

export function drawFluidWarnings(ctx:CanvasRenderingContext2D,cam:Camera,hover:Point|null,red:boolean,hudBottom=0) {
  const {stats,buildings}=snapshot()
  ctx.save()
  ctx.textBaseline='middle'
  ctx.textAlign='left'
  for(const [id,missing] of stats.missingFluids) {
    const p=position(id), {w,h}=size(buildings.get(id)!)
    const box=screenBox(cam,p,w,h)
    const x=box.x+box.width/2
    if(x < -120 || x>ctx.canvas.clientWidth+120 || box.y>ctx.canvas.clientHeight+40 || box.y+box.height<hudBottom) continue
    const pointed=hover && hover.x>=p.x && hover.x<p.x+w && hover.y>=p.y && hover.y<p.y+h
    const wide=box.width>=216
    // At overview zoom keep adjacent alerts distinct until hovered.
    const compact=box.width<91 && !pointed
    const width=compact?Math.min(26,box.width):wide?204:Math.min(132,Math.max(104,box.width-10))
    const height=compact?width:wide?30:34
    const y=Math.max(hudBottom+height/2+3,box.y-height/2-4)
    const left=x-width/2
    ctx.beginPath()
    ctx.roundRect(left,y-height/2,width,height,4)
    ctx.fillStyle='#0c131df7'
    ctx.fill()
    ctx.lineWidth=1.5
    ctx.strokeStyle=red?'#ff6076':'#58ceff'
    ctx.stroke()
    crossedDrop(ctx,left+(compact?width/2:15),y,compact?width*.87:23,red)
    if(compact) continue
    ctx.font='bold '+(wide?12:11)+'px sans-serif'
    ctx.fillStyle='#f8fafc'
    const connected=missing.every(input=>input.connected)
    if(wide || connected) ctx.fillText(fluidWarning(connected),left+30,y,width-36)
    else {
      ctx.fillText(t('noWaterGas'),left+29,y-6,width-34)
      ctx.fillText(t('connection'),left+29,y+7,width-34)
    }
  }
  ctx.restore()
}
