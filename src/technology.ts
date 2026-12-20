import { t } from './i18n'
import type { Link } from './network'
import type { Building } from './types'
import { isCore, machines } from './data/database'

export const stageNames = {
  get I(){return t('stageI')},
  get II(){return t('stageII')},
  get III(){return t('stageIII')},
  get IV(){return t('stageIV')},
  get custom(){return t('customPreset')},
}
export type Stage = keyof typeof stageNames
export const fields = {
  get pac(){return t('pacKw')}, get subPac(){return t('subPacKw')},
  get belt(){return t('belt')}, get pipe(){return t('pipe')},
  get depotIn(){return t('depotInput')}, get depotOut(){return t('depotOutputLabel')},
}
export type Technology = Record<keyof typeof fields,number>

const start:Technology = {
  pac:200, subPac:200, belt:30, pipe:30, depotIn:30, depotOut:30,
}
const development = {...start, belt:60, pipe:60}
const valley = {...development, belt:120, pipe:120, depotIn:60, depotOut:60}
export const presets = {I:start, II:development, III:valley, IV:{...valley}}

export function validSetting(field:keyof Technology,value:unknown) {
  if(typeof value!==typeof start[field]) return false
  return typeof value==='number' && Number.isFinite(value) &&
    (value>0 || (value===0 && (field==='pac'||field==='subPac')))
}

export function validTechnology(saved:unknown):saved is Technology {
  const keys=Object.keys(start) as (keyof Technology)[]
  return !!saved && keys.every(k=>validSetting(k,(saved as Technology)[k]))
}

// The solver applies this limit once per connected socket.
export function depotLimit(kind:string,tech:Technology) {
  const f=machines[kind]
  if(f.pipeDepot) return f.role==='source'?tech.depotOut:tech.depotIn
  if(kind==='source'||kind==='unloader_1') return tech.depotOut
  if(kind==='sink'||kind==='loader_1') return tech.depotIn
}

export const limitNames = {
  get belt(){return t('belt')}, get pipe(){return t('pipe')}, get depotIn(){return t('depotPortInput')}, get depotOut(){return t('depotPortOutput')},
  get tier(){return t('lineTier')}, get limit(){return t('manualLimit')},
}
export type LimitKey = keyof typeof limitNames

export function describeLimits(keys:LimitKey[],mode:Link['from']['mode']) {
  const names=keys.map(k=>limitNames[k])
  if (!keys.includes(mode) && (keys.includes('tier') || keys.includes('limit'))) names.unshift(limitNames[mode])
  return names.join(' · ')
}

// Each physical port accepts one connection, so its cap is local to that edge.
export function capacity(link:Link,buildings:Map<string,Building>,tech:Technology) {
  const limits:Partial<Record<LimitKey,number>> = {[link.from.mode]:tech[link.from.mode]}
  if(link.tier!==undefined) limits.tier=link.tier
  if(link.limit!==undefined) limits.limit=link.limit
  const from=buildings.get(link.from.id), to=buildings.get(link.to.id)
  const output=from && (isCore(from.kind)?tech.depotOut:depotLimit(from.kind,tech))
  const input=to && (isCore(to.kind)?tech.depotIn:depotLimit(to.kind,tech))
  if(output!==undefined) limits.depotOut=output
  if(input!==undefined) limits.depotIn=input
  const max=Math.min(...Object.values(limits))
  const binding=(Object.keys(limits) as LimitKey[]).filter(k=>limits[k]===max)
  return {max,limits,binding}
}
