import { solve, type Constraint } from 'yalps'
import { items, machines, recipes, recipeById } from '../data/database'
import { limits, regions, type Rules } from './region'
import type { Technology } from '../technology'

type Rates=Record<string,number>
// Continuous material balance. Round only when reporting physical machines.
export function plan(target:string,rate:number,rules:Rules,tech:Technology,power=false) {
  const constraints:Record<string,Constraint>={}
  const variables:Record<string,Rates>={}
  const region=regions[rules.domain]
  const {locked,recipes:excluded,max}=limits(rules)
  const raw=rules.enabled?region.raw:[...new Set(Object.values(regions).flatMap(r=>r.raw))]
  const needed=new Set([target])
  const add=(v:Rates,k:string,q:number)=>v[k]=(v[k]??0)+q
  for(const id of needed) {
    constraints[id]={min:0}
    if(raw.includes(id)&&id!==target) {
      variables['raw:'+id]={[id]:1,cost:-.0001}
      if(rules.enabled && id in rules.caps) {
        constraints['cap:'+id]={max:rules.caps[id]}
        variables['raw:'+id]['cap:'+id]=1
      }
    }
    for(const r of recipes) {
      if(variables[r.id]||!r.outputs.some(f=>f.itemId===id)) continue
      const m=machines[r.facilityId]
      if(rules.enabled && (locked.has(m.id)||excluded.has(r.id))) continue
      const count=r.facilitiesPerRun??1
      const v:Rates={cost:-count*(power?m.powerConsumption+.01:1)}
      for(const f of r.outputs) add(v,f.itemId,f.perMinute)
      for(const f of r.inputs) {
        add(v,f.itemId,-f.perMinute)
        needed.add(f.itemId)
      }
      if(m.sustain) {
        add(v,m.sustain.itemId,-m.sustain.ratePerMinute*count)
        needed.add(m.sustain.itemId)
      }
      if(rules.enabled && m.id in max) {
        v['limit:'+m.id]=count
        constraints['limit:'+m.id]={max:max[m.id]}
      }
      variables[r.id]=v
    }
  }
  variables.goal={[target]:-1,goal:1}
  if(rate>0) constraints.goal={max:rate}
  const best=solve({variables,constraints,objective:'goal'})
  if(best.status!=='optimal'||best.result<1e-7) return {error:best.status==='unbounded'?'unbounded':'missing'} as const
  constraints.goal={equal:best.result}
  const result=solve({variables,constraints,objective:'cost'})
  if(result.status!=='optimal') return {error:'missing'} as const
  const lines=result.variables.flatMap(([id,value])=>{
    if(value<1e-7||id==='goal') return []
    const r=recipeById[id]
    const item=r?undefined:items[id.slice(4)]
    const m=machines[r?.facilityId??item?.sourceFacility??'unloader_1']
    const count=r?Math.ceil(value-1e-7)*(r.facilitiesPerRun??1):Math.ceil(value/(m.capacity??Math.min(tech.belt,tech.depotOut))-1e-7)
    const inputs=r?.inputs.map(f=>({item:f.itemId,rate:f.perMinute*value}))??[]
    if(r&&m.sustain) inputs.push({item:m.sustain.itemId,rate:value*m.sustain.ratePerMinute*(r.facilitiesPerRun??1)})
    const outputs=r?r.outputs.map(f=>({item:f.itemId,rate:f.perMinute*value})):[{item:item!.id,rate:value}]
    return [{id,r,item,m,count,inputs,outputs}]
  })
  let kw=0,belt=0,pipe=0
  for(const line of lines) {
    kw+=line.count*line.m.powerConsumption
    for(const f of line.outputs) {
      if(items[f.item].phase==='solid') belt+=Math.ceil(f.rate/tech.belt-1e-7)
      else pipe+=Math.ceil(f.rate/tech.pipe-1e-7)
    }
  }
  return {lines,kw,belt,pipe,rate:best.result}
}
