import { gateLines } from './engine/gates'
import { blocked, forgeModes, type Rules } from './engine/region'
import { powered } from './engine/coverage'
import { language } from './i18n'
import { solveFactory } from './engine/solver'
import { depotNetwork } from './depot'
import { outsideCount, withinBuildingBounds, type PlotSize } from './plot'
import { isGridIndependent, machines } from './data/database'
import { position, type Building } from './types'
import { type Link } from './network'
import { presets, type Technology } from './technology'

export const format = (n:number) => n.toLocaleString(language,{maximumFractionDigits:3})

export function simulate(buildings:Map<string,Building>, links:Link[]=[], tech:Technology=presets.II,plot:PlotSize=0,rules?:Rules) {
  const all=[...buildings]
  const outside=outsideCount(plot,buildings,links)
  const depot=depotNetwork(buildings,plot)
  const pylons=all.filter(([,b])=>b.kind==='pylon').map(([id])=>position(id))
  const covered=new Set(all.filter(([id,b])=>{
    if(isGridIndependent(b.kind)) return withinBuildingBounds(plot,position(id),b)
    return withinBuildingBounds(plot,position(id),b) && pylons.some(p=>powered(p,id,b))
  }).map(([id])=>id))
  const restricted=blocked(buildings,rules)
  const enabled=new Set([...covered].filter(id=>!restricted.has(id)&&!depot.disconnected.has(id)))
  const active=all.filter(([id])=>enabled.has(id))
  const demand=active.reduce((s,[,b])=>s+machines[b.kind].powerConsumption,0)
  const generation=active.reduce((sum,[,b])=>sum+(b.kind==='pac'?tech.pac:b.kind==='sub_pac'?tech.subPac:0),0)
  const gates=gateLines(plot,links,rules)
  const solved=solveFactory(buildings,links,tech,enabled,generation,demand,rules?.enabled?rules.caps:undefined,gates,forgeModes(rules).equilibrium)
  const sewage=[...gates].reduce((sum,i)=>sum+solved.flow[i],0)
  const eluate=rules?.gates===4?sewage/30:0
  if(eluate) solved.exports.refinery={item_liquid_xiranite_poly:eluate}
  return {plot,outside,depot,covered,restricted,rules,gates,sewage,eluate,...solved}
}

