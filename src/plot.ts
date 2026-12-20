import { t } from './i18n'
import type { Link } from './network'
import { position, size, type Building, type Point } from './types'

export const locations = {
  center: {get name(){return t('valleyIvHubFullyUpgraded')}, size:70},
  pass: {get name(){return t('valleyIvPass')}, size:40},
  infra: {get name(){return t('valleyIvInfraStation')}, size:40},
  hq: {get name(){return t('valleyIvReconstructionHq')}, size:40},
  wuling: {get name(){return t('wulingWulingBase')}, size:80},
  boundary: {get name(){return t('boundaryStone')}, size:50},
  yinlun: {get name(){return t('yinglunOutpost')}, size:50},
  dam: {get name(){return t('oldDam')}, size:65},
  sandbox: {get name(){return t('openSandbox')}, size:0},
} as const
export type LocationId = keyof typeof locations
export type PlotSize = typeof locations[LocationId]['size']
export const locationIds = Object.keys(locations) as LocationId[]
export const isPlotSize = (value:unknown):value is PlotSize => locationIds.some(id=>locations[id].size===value)
export const defaultLocation = (plot:PlotSize)=>locationIds.find(id=>locations[id].size===plot)!
export const isWuling=(plot:PlotSize)=>plot===locations.wuling.size
export function externalLinks(plot:PlotSize) {
  const left=plot===locations.center.size
  return {top:left || plot===locations.pass.size,left}
}

// The border is on grid lines 0 and N. The final usable cell is N-1.
export function insidePlot(n:PlotSize,p:Point,building?:Building) {
  if(!n) return true
  const {w,h}=building?size(building):{w:1,h:1}
  return p.x>=0 && p.y>=0 && p.x+w<=n && p.y+h<=n
}

export function outsideCell(n:PlotSize,line:Link) {
  if(!n) return
  if(!insidePlot(n,line.from)) return line.from
  return line.cells.find(p=>!insidePlot(n,p)) ?? (insidePlot(n,line.to)?undefined:line.to)
}

export function outsideCount(plot:PlotSize,buildings:Map<string,Building>,links:Link[]) {
  if(!plot) return 0
  let count=0
  for(const [id,b] of buildings) if(!insidePlot(plot,position(id),b)) count++
  for(const line of links) if(outsideCell(plot,line)) count++
  return count
}
