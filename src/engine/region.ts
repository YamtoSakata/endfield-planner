import data from '../data/regions.json'
import { allowsOutside, machines } from '../data/database'
import { forgePoles, isForge } from './projections'
import type { Building } from '../types'

export const {nodes,regions}=data
export type Domain=keyof typeof regions
export type Rules={domain:Domain; enabled:boolean; unlocked:string[]; caps:Record<string,number>; gates:number}
export function defaults(domain:Domain):Rules {
  return {domain,enabled:false,unlocked:nodes.map(n=>n.id),caps:{...regions[domain].caps},gates:4}
}
export function loadRules(domain:Domain) {
  const rules=defaults(domain)
  if(typeof window==="undefined") return rules
  try {
    const saved=JSON.parse(window.localStorage.getItem('aic.rules.'+domain)??'null')
    if(saved && Array.isArray(saved.unlocked)) {
      rules.enabled=saved.enabled===true
      rules.unlocked=nodes.filter(n=>n.alreadyUnlocked||saved.unlocked.includes(n.id)).map(n=>n.id)
      if(Number.isInteger(saved.gates)&&saved.gates>=0&&saved.gates<=4) rules.gates=saved.gates
      for(const id in rules.caps) if(Number.isFinite(saved.caps?.[id])&&saved.caps[id]>=0) rules.caps[id]=saved.caps[id]
    }
  } catch { /* Defaults also work without browser storage. */ }
  return rules
}
export function research(r:Rules,id:string,open:boolean) {
  const set=new Set(r.unlocked)
  function change(key:string) {
    const n=nodes.find(x=>x.id===key)
    if(!n||set.has(key)===open) return
    if(open) {
      set.add(key)
      n.preNodes.forEach(change)
    } else if(!n.alreadyUnlocked) {
      set.delete(key)
      nodes.filter(x=>x.preNodes.includes(key)).forEach(x=>change(x.id))
    }
  }
  change(id)
  return {...r,unlocked:[...set]}
}
export function limits(r:Rules) {
  const locked=new Set<string>(),recipes=new Set<string>()
  const max:Record<string,number>={liquid_clean_gate_1:Math.min(3,r.gates)}
  for(const cap of data.facilityBaseCaps) if(cap.domainId===r.domain) max[cap.facilityId]=cap.base
  for(const m of Object.values(machines)) if(!allowsOutside(m.id)&&m.domains.length&&!m.domains.includes(r.domain)) locked.add(m.id)
  for(const n of nodes) {
    const a=n.action
    if(r.unlocked.includes(n.id)) {
      if(a.delta && a.domainId===r.domain) max[a.facilityId]+=a.delta
    } else {
      if(a.kind==='unlock') locked.add(a.facilityId)
      for(const f of n.additionalFacilities) locked.add(f)
      for(const recipe of n.recipes) recipes.add(recipe)
    }
  }
  for(const recipe of machines.liquid_clean_gate_1.recipes)
    if(Boolean(recipe.outputs.length)!==(r.gates===4)) recipes.add(recipe.id)
  // In regional mode the purification node is connected at the map edge.
  locked.add('liquid_clean_gate_1')
  return {locked,recipes,max}
}
export function forgeModes(r?:Rules) {
  const enabled=(mode:string)=>!r?.enabled || r.unlocked.includes('tech_jinlong_4_magic_spwaner_1_'+mode)
  return {turbid:enabled('hui'),equilibrium:enabled('heng')}
}
export function blocked(buildings:Map<string,Building>,r?:Rules) {
  const ids=new Set<string>()
  if(!r?.enabled) return ids
  const {locked,recipes,max}=limits(r)
  const {turbid}=forgeModes(r)
  for(const [id,b] of buildings) {
    if(locked.has(b.kind)|| (isForge(b.kind)?!turbid && forgePoles(b).includes('T'):b.recipe&&recipes.has(b.recipe)) ||
      (b.kind in max && --max[b.kind]<0)) ids.add(id)
  }
  return ids
}
