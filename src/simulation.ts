import { language } from './i18n'
import { solveFactory } from './engine/solver'
import { depotNetwork, isDepotLink } from './depot'
import { insidePlot, outsideCount, type PlotSize } from './plot'
import { isBeltDepot, machines } from './data/database'
import { position, size, type Building } from './types'
import { radius, type Link } from './network'
import { presets, type Technology } from './technology'

export const format = (n:number) => n.toLocaleString(language,{maximumFractionDigits:3})

function center(id:string,b:Building) {
  const {x,y}=position(id), {w,h}=size(b)
  return {x:x+w/2,y:y+h/2}
}
export function simulate(buildings:Map<string,Building>, links:Link[]=[], tech:Technology=presets.II,plot:PlotSize=0) {
  const all=[...buildings]
  const outside=outsideCount(plot,buildings,links)
  const depot=depotNetwork(buildings,plot)
  const pylons=all.filter(([id,b])=>b.kind==='pylon' && insidePlot(plot,position(id))).map(([id,b])=>center(id,b))
  const covered=new Set(all.filter(([id,b])=>{
    if(isBeltDepot(b.kind)||isDepotLink(b.kind)||machines[b.kind].role==='belt') return true
    const c=center(id,b)
    return insidePlot(plot,position(id),b) && pylons.some(p=>Math.hypot(p.x-c.x,p.y-c.y)<=radius)
  }).map(([id])=>id))
  const enabled=new Set([...covered].filter(id=>!depot.disconnected.has(id)))
  const active=all.filter(([id])=>enabled.has(id))
  const demand=active.reduce((s,[,b])=>s+machines[b.kind].powerConsumption,0)
  const generation=active.reduce((sum,[,b])=>sum+(b.kind==='pac'?tech.pac:b.kind==='sub_pac'?tech.subPac:0),0)
  return {plot,outside,depot,covered,...solveFactory(buildings,links,tech,enabled,generation,demand)}
}

