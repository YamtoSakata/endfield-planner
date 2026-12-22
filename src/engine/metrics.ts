import { insidePlot, type PlotSize } from '../plot'
import { isCore } from '../data/database'
import type { simulate } from '../simulation'
import { key } from '../types'
import { occupiedCells, type Layout } from './collision'

type Stats=ReturnType<typeof simulate>

export function area(layout:Layout,plot:PlotSize) {
  const tiles=new Set<string>()
  for(const p of occupiedCells(layout)) if(insidePlot(plot,p)) tiles.add(key(p))
  return {used:tiles.size,free:plot?plot*plot-tiles.size:null}
}

// Use the running factory's loads, including inputs coming from outside the selection.
export function outputPerCell(layout:Layout,stats:Stats,item:string,used:number) {
  let rate=0
  for(const id of layout.buildings.keys()) rate+=stats.machineRates[id]?.outputs[item]??0
  return {rate,density:used?rate/used:null}
}

export function warehouseFlow(stats:Stats,item:string,buildings:Layout['buildings']) {
  let net=0
  for(const row of Object.values(stats.exports)) net+=row[item]??0
  for(const s of stats.supplies) {
    const kind=buildings.get(s.id)?.kind
    if(s.item===item&&kind&&(isCore(kind)||kind==='unloader_1'||kind==='source')) net-=s.rate
  }
  return Math.abs(net)<1e-6?0:net
}

export function forecast(stock:number,capacity:number|null,flow:number) {
  if(!Number.isFinite(flow)||!Number.isFinite(stock)||stock<0||
    (capacity!==null&&(!Number.isFinite(capacity)||capacity<=0||stock>capacity))) return {status:'invalid'} as const
  if(!flow) return {status:'stable'} as const
  if(flow<0) return {status:'empty',minutes:stock/-flow} as const
  if(capacity===null) return {status:'unlimited'} as const
  return {status:'full',minutes:(capacity-stock)/flow} as const
}
