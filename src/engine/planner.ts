import { fuelRate } from './projections'
import { solve, type Constraint } from 'yalps'
import { items, machines, recipes, recipeById } from '../data/database'
import { limits, regions, type Rules } from './region'
import type { Technology } from '../technology'

type Rates=Record<string,number>
export type Goal={item:string;rate:number}
type Options={reserved?:Goal[];recipe?:string}
// Other equipment may throttle its inputs. Projectors and dispersers need
// whole installed groups with a continuous gas feed, even at partial load.
export function plan(target:string,rate:number,rules:Rules,tech:Technology,power=false,{reserved=[],recipe}:Options={}) {
  const demand=new Map(reserved.map(g=>[g.item,g.rate]))
  if(demand.size!==reserved.length || demand.has(target) || !Number.isFinite(rate) || rate<0 ||
    reserved.some(g=>!Number.isFinite(g.rate)||g.rate<=0||!items[g.item])) return {error:'invalid'} as const
  const constraints:Record<string,Constraint>={}
  const variables:Record<string,Rates>={}
  const region=regions[rules.domain]
  const {locked,recipes:excluded,max}=limits(rules)
  const raw=rules.enabled?region.raw:[...new Set(Object.values(regions).flatMap(r=>r.raw))]
  const needed=new Set([target,...demand.keys()])
  const integers=new Set<string>()
  const gate=rules.enabled && rules.domain==='domain_2' && rules.gates===4
    ? recipeById.liquid_clean_gate_1_byproduct : undefined
  const candidates=gate?[...recipes,gate]:recipes
  const group=(id:string)=>'installed:'+id
  // raw_data/check/src/lib/sustain-constants.ts assumes optimal packing.
  const machinesPerDisperser=4
  const add=(v:Rates,k:string,q:number)=>v[k]=(v[k]??0)+q
  for(const id of needed) {
    constraints[id]={min:demand.get(id)??0}
    // A pump can supply the goal directly, including gases that are also
    // recipe outputs when a filled container is unpacked.
    if(raw.includes(id) && ((id!==target&&!demand.has(id)) || (items[id].sourceFacility && !(recipe&&id===target)))) {
      variables['raw:'+id]={[id]:1,cost:-.0001}
      if(rules.enabled && id in rules.caps) {
        constraints['cap:'+id]={max:rules.caps[id]}
        variables['raw:'+id]['cap:'+id]=1
      }
    }
    for(const r of candidates) {
      if(variables[r.id]||!r.outputs.some(f=>f.itemId===id)) continue
      if(recipe && r.id!==recipe && r.outputs.some(f=>f.itemId===target)) continue
      const m=machines[r.facilityId]
      if(rules.enabled && r!==gate && (locked.has(m.id)||excluded.has(r.id))) continue
      // Composite layouts share tiles and partial lanes. For a target without
      // a drawn layout use dedicated, single-material projected fields.
      if(r.projector && (r.projector.mode!=='proportional'||tech.pipe<fuelRate)) continue
      if(r.gasEnv && (tech.pipe<fuelRate || (rules.enabled && locked.has('vaporizer_1')))) continue
      const count=r.facilitiesPerRun??1
      const cost=r===gate?0:-count*(power?m.powerConsumption+.01:1)
      const v:Rates={}
      let installed=v
      if(r.projector || r.gasEnv) {
        const name=group(r.id)
        integers.add(name)
        installed=variables[name]={[name]:1}
        v[name]=-1
        constraints[name]={min:0}
      }
      installed.cost=cost
      if(r.gasEnv) {
        const env='env:'+r.gasEnv
        const emitter=recipes.find(e=>e.environment===r.gasEnv)!
        installed[env]=-count
        if(!variables[emitter.id]) {
          constraints[env]={min:0}
          integers.add(emitter.id)
          const gas=emitter.inputs[0]
          needed.add(gas.itemId)
          variables[emitter.id]={[env]:machinesPerDisperser,[gas.itemId]:-gas.perMinute,cost:power?-.01:-1}
        }
      }
      for(const f of r.outputs) add(v,f.itemId,f.perMinute)
      for(const f of r.inputs) {
        if(r.projector?.fuel.itemId===f.itemId) add(installed,f.itemId,-count*fuelRate)
        else add(v,f.itemId,-f.perMinute)
        needed.add(f.itemId)
      }
      if(m.sustain) {
        add(v,m.sustain.itemId,-m.sustain.ratePerMinute*count)
        needed.add(m.sustain.itemId)
      }
      if(rules.enabled && m.id in max) {
        installed['limit:'+m.id]=count
        constraints['limit:'+m.id]={max:max[m.id]}
      }
      if(r===gate) {
        constraints.gateFlow={max:Math.min(3,rules.gates)*Math.min(tech.pipe,120)}
        v.gateFlow=r.inputs[0].perMinute
      }
      variables[r.id]=v
    }
  }
  variables.goal={[target]:-1,goal:1}
  if(rate>0) constraints.goal={max:rate}
  const best=solve({variables,constraints,integers,objective:'goal'})
  if(best.status==='unbounded') return {error:'unbounded'} as const
  if(best.status==='infeasible'||(best.status==='optimal'&&best.result<1e-7)) return {error:'missing'} as const
  if(best.status!=='optimal') return {error:'unknown'} as const
  constraints.goal={equal:best.result}
  const result=solve({variables,constraints,integers,objective:'cost'})
  if(result.status!=='optimal') return {error:'unknown'} as const
  const values=new Map(result.variables)
  const lines=result.variables.flatMap(([id,value])=>{
    if(value<1e-7||id==='goal'||id.startsWith('installed:')) return []
    const r=recipeById[id]
    const item=r?undefined:items[id.slice(4)]
    const m=machines[r?.facilityId??item?.sourceFacility??'unloader_1']
    const runs=values.get(group(id))??Math.ceil(value-1e-7)
    const count=r && r===gate ? Math.ceil(value*r.inputs[0].perMinute/Math.min(120,tech.pipe)-1e-7)
      :r ? runs*(r.facilitiesPerRun??1)
      :Math.ceil(value/(m.capacity?Math.min(m.capacity,tech.pipe):Math.min(tech.belt,tech.depotOut))-1e-7)
    const inputs=r?.inputs.map(f=>({item:f.itemId,rate:r.projector?.fuel.itemId===f.itemId?count*fuelRate:f.perMinute*value}))??[]
    if(r&&m.sustain) inputs.push({item:m.sustain.itemId,rate:value*m.sustain.ratePerMinute*(r.facilitiesPerRun??1)})
    const outputs=r?r.outputs.map(f=>({item:f.itemId,rate:f.perMinute*value})):[{item:item!.id,rate:value}]
    return [{id,r,item,m,count,inputs,outputs}]
  })
  let kw=0,belt=0,pipe=0,sewage=0,equipment=0,units=0
  const balance:Rates={[target]:-best.result}
  for(const g of reserved) balance[g.item]=-g.rate
  for(const line of lines) {
    kw+=line.count*line.m.powerConsumption
    units+=line.count
    equipment+=line.count*line.m.footprint.width*line.m.footprint.depth
    for(const f of line.inputs) add(balance,f.item,-f.rate)
    for(const f of line.inputs) if(f.item==='item_liquid_sewage') sewage-=f.rate
    for(const f of line.outputs) {
      add(balance,f.item,f.rate)
      if(f.item==='item_liquid_sewage') sewage+=f.rate
      if(items[f.item].phase==='solid') belt+=Math.ceil(f.rate/tech.belt-1e-7)
      else pipe+=line.item && line.m.capacity?line.count:Math.ceil(f.rate/tech.pipe-1e-7)
    }
  }
  // Only uncommitted sewage can earn extra eluate. Output already required
  // by a production chain is accounted for in the gate recipe above.
  const gateUse=gate?values.get(gate.id)??0:0
  const room=gate?3*Math.min(120,tech.pipe)-gateUse*gate.inputs[0].perMinute:0
  const extraEluate=Math.max(0,Math.min(sewage,room))/30
  const surplus=Object.entries(balance).filter(([,q])=>q>1e-6)
  return {lines,kw,belt,pipe,rate:best.result,extraEluate,equipment,units,surplus}
}
