import { language, t } from '../i18n'
import { gasName, isGridIndependent, isCore, items, machines, recipeById, type Recipe } from '../data/database'
import type { ProjectionIssue } from './projections'
import { laneKey, outletName, type Link, type Port } from '../network'
import { format, simulate } from '../simulation'
import { depotLimit, limitNames, type Technology } from '../technology'
import { position, type Building, type Point } from '../types'
import { withinBuildingBounds, outsideCell, type PlotSize } from '../plot'

type Stats = ReturnType<typeof simulate>
type Rates = Record<string,number>
type Action = 'add' | 'remove'
export type Finding = {
  target:string
  label:string
  text:string
  item?:string
  action?:Action
  critical?:boolean
  summary?:string
  port?:Port
  cell?:Point
}
export type Mark = {
  load?:number
  item?:string
  findings:Finding[]
  action?:Action
}
export const edgeId = (i:number) => 'edge:'+i
export const fluidWarning=(connected:boolean)=>t(connected?'noPipeFlow':'noWaterGasConnection')
export const projectionLabel=(issue:ProjectionIssue)=>t(issue==='overlap'?'forgeOverlap':'forgeFeed')
export function projectionHint(recipe:Recipe,issue:ProjectionIssue) {
  const feeds=new Set(recipe.inputs.filter(f=>items[f.itemId].phase==='solid').map(f=>items[f.itemId].name))
  return t(issue==='overlap'?'forgeOverlapHint':'forgeFeedHint')
    .replace('{count}',String(recipe.facilitiesPerRun??1)).replace('{items}',[...feeds].join(', '))
}
export function fluidDetail({item,connected}:{item:string;connected:boolean}) {
  return items[item].name+(connected?(' '+t('pipeFlowStopped0Min')):(' '+t('connectAPipeCarryingThisResource')))
}
const EPS = 1e-6
const sum = (rates:Rates, item:string, rate:number) => rates[item]=(rates[item]??0)+rate
const percent = (n:number) => format(100*n)+'%'

function totals(stats:Stats) {
  const result:Rates = {}
  for(const record of Object.values(stats.exports))
    for(const [item,rate] of Object.entries(record)) sum(result,item,rate)
  return result
}

export function netProducts(stats:Stats) {
  const net=totals(stats)
  for(const {item,rate} of stats.supplies) if(item && item in net) net[item]-=rate
  return net
}

function recipeGroups(buildings:Map<string,Building>, links:Link[], stats:Stats) {
  const groups = new Map<string,string[]>()
  const neighbors=new Map<string,Set<string>>()
  function adjacent(id:string) {
    if(!neighbors.has(id)) neighbors.set(id,new Set())
    return neighbors.get(id)!
  }
  for(const {from,to} of links) {
    if(!from.id || !to.id) continue
    const a=laneKey(from,buildings,stats.partners), b=laneKey(to,buildings,stats.partners)
    adjacent(a).add(b)
    adjacent(b).add(a)
  }
  const component=new Map<string,string>()
  for(const id of buildings.keys()) {
    if(component.has(id)) continue
    const connected=new Set([id])
    for(const node of connected) {
      component.set(node,id)
      for(const other of adjacent(node)) connected.add(other)
    }
  }
  for (const [id,n] of Object.entries(stats.nominal)) {
    const recipe=buildings.get(id)!.recipe!
    if (!n.active || n.maxLoad!==1 || !Object.keys(n.outputs).length) continue
    const key=component.get(id)+'/'+recipe
    const list=groups.get(key)??[]
    list.push(id)
    groups.set(key,list)
  }
  return [...groups.values()]
}

// Check the whole proposed removal set, including disconnected branches and
// the changed distribution at splitters. A sum of idle fractions is not proof.
function removable(buildings:Map<string,Building>, links:Link[], tech:Technology, stats:Stats, groups:string[][]) {
  const removed = new Set<string>()
  const baseline = netProducts(stats)
  if (stats.power>EPS || stats.approximate || !Object.values(baseline).some(v=>v>EPS)) return []
  const alternatives:{ids:string[],load:number}[]=[]
  for(const ids of groups) {
    const used=ids.reduce((s,id)=>s+(stats.loads[id]??0),0)
    if(used<EPS || ids.length-used<1-EPS) continue
    const spare:string[]=[]
    for(const id of ids.slice().reverse()) {
      if(spare.length>=ids.length-Math.ceil(used-EPS)) break
      if(stats.loads[id]>=1-EPS || stats.nodeIssues[id]?.some(v=>v.kind==='missingOutput')) continue
      removed.add(id)
      const trial=simulate(new Map([...buildings].filter(([key])=>!removed.has(key))),
        links.filter(l=>!removed.has(l.from.id)&&!removed.has(l.to.id)),tech,stats.plot,stats.rules)
      const after=netProducts(trial)
      if(!trial.approximate && trial.power<=EPS && Object.entries(baseline).every(([k,v])=>v<=EPS||(after[k]??0)>=v-EPS))
        spare.push(id)
      else removed.delete(id)
    }
    if(spare.length) alternatives.push({ids:spare,load:used/ids.length})
  }
  return alternatives
}

export function analyze(buildings:Map<string,Building>, links:Link[], tech:Technology, stats:Stats, plot:PlotSize=0) {
  const marks = new Map<string,Mark>()
  const findings:Finding[]=[]
  const inputs=stats.supplies.map(({id,item,port,rate})=>({
    id,item,rate,kind:machines[buildings.get(id)!.kind].name+(port?' · '+outletName(port):'')
  }))
  const byproducts=new Set<string>()
  const incoming=new Map<string,number[]>(), outgoing=new Map<string,number[]>()
  // The forecast can assign an extra copy to either of two equivalent
  // machines. Keep that choice in the plan, separate from live badges.
  const groups=recipeGroups(buildings,links,stats)
  const equivalent=new Set<string>()
  for(const ids of groups) {
    const first=new Map<number,string>()
    for(const id of ids) {
      const load=Math.round((stats.loads[id]??0)*100_000)
      const other=first.get(load)
      if(other) equivalent.add(other).add(id)
      else first.set(load,id)
    }
  }
  const forecast=stats.project()
  const plan=forecast.approximate ? stats : forecast
  const projected:Rates={}, actual=netProducts(stats), disposed:Rates={}, disposalPlan:Rates={}
  if(stats.eluate) projected.item_liquid_xiranite_poly=[...stats.gates].reduce((sum,i)=>sum+Math.min(120,plan.flow[i])/30,0)
  const hit=(target:string,label:string,text:string,details:Omit<Finding,'target'|'label'|'text'>={})=>{
    const issue={target,label,text,...details}
    findings.push(issue)
    const mark=marks.get(target)!
    mark.findings.push(issue)
    if(issue.action) mark.action=issue.action
  }
  const halted=stats.power>EPS
  const outside:Finding[]=[]
  function reportOutside(target:string,cell?:Point) {
    outside.push({target,label:t('outsideAic'),text:t('objectExtendsBeyondTheAicArea'),critical:true,cell})
  }
  let used=0, installed=0
  for(const [id,b] of buildings) {
    incoming.set(id,[])
    outgoing.set(id,[])
    const f=machines[b.kind], r=recipeById[b.recipe??'']
    const n=stats.nominal[id]
    const load=n ? (stats.loads[id]??0)/(n.maxLoad||1) : undefined
    if(n || f.recipes.length) {
      used+=load??0
      installed++
    }
    for(const m of r?.outputs.slice(1)??[]) if(items[m.itemId].phase!=='solid') byproducts.add(m.itemId)
    marks.set(id,{load,item:b.resource??r?.outputs[0]?.itemId??r?.inputs[0]?.itemId,findings:[]})
    if(!withinBuildingBounds(plot,position(id),b)) reportOutside(id)
    if(stats.depot.disconnected.has(id)) hit(id,t('depotDisconnected'),t('connectTheObjectToAnActive'),{critical:true})
    else if(!stats.covered.has(id)) hit(id,t('noPower'),t('placeAnElectricPylonCloserTo'),{critical:true})
    else if(halted && !isGridIndependent(b.kind) && b.kind!=='pylon')
      hit(id,t('noPower'),(t('equipmentStoppedPowerShortfallOf')+' ')+format(stats.power)+(' '+t('kwLabel')),{critical:true})
    else if(stats.restricted.has(id)) hit(id,'АПК / AIC',language==='ru'?'Проверьте регион, исследования и лимит зданий':'Check region, research and building limits',{critical:true})
    else if(n && !n.active && r.gasEnv) hit(id,t('gasEnvironment'),t('requiresGasEnvironment')+gasName(r.gasEnv!)+(' '+t('andAFullyLoadedGasDispersing')),{critical:true})
    else if(n && !n.maxLoad) hit(id,t('incompleteGroup'),(t('buildingsNeededWithThisRecipePer')+' ')+r.facilitiesPerRun,{action:'add',critical:true})
    else if(f.recipes.length && !r) hit(id,t('noRecipe'),t('chooseARecipeInTheBuilding'),{critical:true})
    else if(f.pipeDepot && !stats.partners.has(id)) hit(id,t('pipeUnpaired'),t('pipePairHint'),{critical:true})
    else if(f.role==='source' && !b.resource) hit(id,t('noRawMaterial'),t('chooseAResourceToSupply'),{critical:true})
    else if(stats.mixed.has(id)) hit(id,t('mixedResources'),t('routeDifferentResourcesThroughSeparateLines'),{critical:true})
    if(n && !r.outputs.length && (b.kind==='liquid_cleaner_1'||b.kind==='liquid_clean_gate_1')) {
      for(const [item,rate] of Object.entries(n.inputs)) {
        sum(disposed,item,stats.machineRates[id].inputs[item])
        sum(disposalPlan,item,rate*(plan.loads[id]??0))
      }
    }
  }

  links.forEach(({from,to},i)=>{
    if(links[i].reserve) return
    if(to.id) incoming.get(to.id)!.push(i)
    if(from.id) outgoing.get(from.id)!.push(i)
  })
  links.forEach(({from,to},i)=>{
    const c=stats.constraints[i], item=c.converted?.product??c.item, rate=stats.flow[i], potential=plan.flow[i]
    const target=edgeId(i)
    marks.set(target,{item,load:rate/c.max,findings:[]})
    const cell=outsideCell(plot,links[i],buildings)
    if(cell) reportOutside(target,cell)
    if(links[i].reserve) {
      hit(target,t('unusedTail'),t('unusedLineEndExtendOrRemove'))
      return
    }
    if(!from.id) {
      hit(target,t('noSource'),to.id?t('connectTheStartOfTheLine'):t('bothEndsOfTheLineAre'),
        {critical:true,cell:from})
      return
    }
    if(stats.gates.has(i)) {
      if(item!=='item_liquid_sewage') hit(target,t('wrongInput'),items.item_liquid_sewage.name,{critical:true})
      return
    }
    if(!to.id) {
      hit(target,t('deadEnd'),t('lineEndsBeforeReachingAConsumer'),
        {item,critical:true,summary:t('lineDoesNotReachAConsumer')})
      return
    }
    if(c.mixed) {
      hit(target,t('mixedResources'),c.materials.map(k=>items[k].name).join(' + '),{item:c.materials[0],critical:true})
      return
    }
    if(!item) {
      hit(target,t('noResource'),t('checkTheSourceAssignmentAndLine'),{critical:true})
      return
    }
    const kind=buildings.get(to.id)!.kind
    const dest=isCore(kind)?'sink':machines[kind].role
    if(dest==='sink') {
      sum(projected,item,potential)
      actual[item]??=0
    } else if(dest==='machine' && !stats.nominal[to.id]?.inputs[item]) {
      hit(target,t('wrongInput'),(t('recipeDoesNotAccept')+' ')+items[item].name+'.',{item,critical:true})
    }
    if(halted || (!c.bottleneck && potential<=c.max+EPS)) return
    const resource=items[item].name
    const ratio=(max:number)=>format(rate)+'/'+format(max)+(' '+t('unitsMin'))
    const expand=potential>c.max+EPS
    const goal=expand?(' '+t('linePotential')+' ')+format(potential)+(' '+t('unitsMinLabel')):''
    const action=expand?'add':undefined
    const {depotIn,depotOut,...transport}=c.limits
    for(const [max,port,name] of [[depotIn,to,machines.loader_1.name],[depotOut,from,machines.unloader_1.name]] as const) {
      if(max===undefined || (expand ? potential<=max+EPS : max!==c.max)) continue
      const count=Math.ceil(potential/max-EPS)
      const depot=machines[buildings.get(port.id)!.kind]
      const advice=isCore(depot.id) ? t('connectAnExtraPortOn')+depot.name+'».'
        :count>2 ? (t('requiredDepotPortsFor')+' ')+name+' · '+count+'.' : (t('addASecondDepot')+' «')+name+'».'
      hit(port.id,rate<max-EPS?t('afterExpansionDepotPort'):t('depotPortLimit'),
        resource+' · '+ratio(max)+'. '+advice+goal,
        {item,action:isCore(depot.id)?undefined:action,port,
          summary:ratio(max)+' · '+name+' ×'+Math.max(2,count)})
      if(expand) marks.get(target)!.action='add'
    }
    const max=Math.min(...Object.values(transport))
    if(expand ? potential<=max+EPS : max!==c.max) return
    const stage=transport[from.mode]===max
    const label=stage?t('stageLimit'):transport.limit===max?t('manualLimit'):t('lineTier')
    const branches=Math.max(2,Math.ceil(potential/max-EPS))
    const advice=stage && from.mode==='belt' ? t('adjustCustomBeltSpeed')
      : stage && transport.limit===undefined && transport.tier===undefined
      ? t('upgradeTheAicStage') : t('raiseTheLineLimits')
    const ending=branches%10, lastTwo=branches%100
    const noun=lastTwo>=11&&lastTwo<=14?t('branches'):ending===1?t('branch'):ending>=2&&ending<=4?t('branchesLabel'):t('branches')
    hit(target,rate<max-EPS?(t('afterExpansion')+' ')+label.toLowerCase():label,
      limitNames[from.mode]+' · '+resource+' · '+ratio(max)+'.'+goal+
      (' '+t('splitTheFlowInto')+' ')+branches+' '+noun+(' '+t('or')+' ')+advice+'.',
      {item,action,summary:ratio(max)+(expand?' → '+format(potential):'')})
  })

  // Follow the feed back to an already diagnosed cause. A bridge's
  // perpendicular lane and other ingredients must not suppress a warning.
  function explained(ports:number[]) {
    const seen=new Set(ports)
    for(const i of seen) {
      const {from}=links[i], id=from.id, c=stats.constraints[i]
      if(!id) return true
      const b=buildings.get(id)!, f=machines[b.kind], n=stats.nominal[id]
      if(c.bottleneck || c.mixed || !stats.covered.has(id)) return true
      if(f.role==='source' || isCore(b.kind)) {
        if(f.capacity && (stats.drawn[id]??0)>=f.capacity-EPS) return true
        continue
      }
      if(n) {
        if(!n.active || !n.maxLoad || (plan.loads[id]??0)>n.maxLoad+EPS || stats.nodeIssues[id]?.length) return true
        if((stats.loads[id]??0)>=n.maxLoad-EPS) continue
        if(Object.keys(n.inputs).some(k=>!incoming.get(id)!.some(j=>stats.constraints[j].item===k))) return true
      }
      const upstream=f.role==='outlet'?stats.partners.get(id):id
      if(!upstream) return true
      for(const j of incoming.get(upstream)!) {
        if(laneKey(links[j].to,buildings,stats.partners)!==laneKey(from,buildings,stats.partners)) continue
        if(n && !n.inputs[stats.constraints[j].item??'']) continue
        seen.add(j)
      }
    }
    return false
  }
  for(const [id,b] of buildings) {
    const mark=marks.get(id)!, f=machines[b.kind], n=stats.nominal[id]
    const ins=incoming.get(id)!, outs=outgoing.get(id)!
    if(f.role!=='machine') {
      const outputs=f.role==='source'||f.role==='outlet'
      const edges=outputs?outs:ins
      const flow=edges.reduce((s,i)=>s+stats.flow[i],0)
      const depot=depotLimit(b.kind,tech)
      const limit=f.pipeDepot ? f.pipeDepot*tech.pipe
        : f.capacity??edges.reduce((s,i)=>s+(depot??stats.constraints[i].max),0)
      mark.item??=stats.constraints[edges[0]]?.item
      if(limit) mark.load=flow/limit
      if(!mark.findings.length && (!edges.length || (f.role==='belt' && !outs.length)))
        hit(id,t('missingLine'),(t('connect')+' ')+(!ins.length&&!outputs?t('theInput'):t('theOutput')),{item:mark.item,critical:true})
      if(f.capacity) {
        const needed=outs.reduce((s,i)=>s+plan.flow[i],0)
        if(needed>f.capacity+EPS) hit(id,t('addPump'),(t('requiredFlowIs')+' ')+format(needed)+(' '+t('unitsMinPumpsToAdd')+' ')+
          (Math.ceil(needed/f.capacity-EPS)-1),{item:b.resource,action:'add'})
      }
    }
    if(!n || mark.findings.some(v=>v.critical)) continue
    const recipe=recipeById[b.recipe??'']
    if(recipe?.projector) {
      const issue=stats.projectionIssues.get(id)
      if(issue) hit(id,projectionLabel(issue),projectionHint(recipe,issue),{critical:true})
      else if(!stats.loads[id]) hit(id,t('inputShortage'),t('forgeStoppedHint'),{critical:true})
      continue
    }
    const load=stats.loads[id]??0
    if((plan.loads[id]??0)>n.maxLoad+EPS) {
      const copies=Math.ceil(plan.loads[id]/n.maxLoad-EPS)-1
      const text=f.name+(' '+t('duplicateThisMachineAdditionalUnitsNeeded')+' ')+copies+(' '+t('units'))
      if(equivalent.has(id)) findings.push({target:id,label:t('addMachines'),text,item:mark.item,action:'add'})
      else hit(id,t('addMachines'),text,{item:mark.item,action:'add',summary:(t('additionalUnitsNeeded')+' ')+copies+(' '+t('units'))})
    }
    if(load>=n.maxLoad-EPS) continue
    const issues=stats.nodeIssues[id]??[]
    const blocked=new Set(issues.filter(v=>v.kind!=='capacity').map(v=>v.item))
    for(const item of Object.keys(n.outputs)) {
      if(!blocked.has(item) && !outs.some(i=>stats.constraints[i].item===item && stats.constraints[i].bottleneck)) continue
      const side=recipeById[b.recipe!].outputs.slice(1).some(m=>m.itemId===item)
      hit(id,side?t('byproductJam'):t('outputLimited'),
        (side?(t('routeOrDisposeOf')+' '):(t('provideAnOutletFor')+' '))+items[item].name+'.',{item,critical:!load})
    }
    for(const [item,rate] of Object.entries(n.inputs)) {
      if(stats.missingFluids.get(id)?.some(v=>v.item===item)) continue
      const ports=ins.filter(i=>(stats.constraints[i].converted?.product??stats.constraints[i].item)===item)
      const received=stats.machineRates[id].inputs[item]??0
      if(ports.some(i=>stats.constraints[i].spare) || (ports.length && (issues.length || explained(ports)))) continue
      hit(id,t('inputShortage'),items[item].name+(' '+t('receiving')+' ')+format(received)+(t('minRequires')+' ')+
        format(rate*n.maxLoad)+t('minLabel'),{item,critical:!received,summary:format(received)+(' '+t('of')+' ')+format(rate*n.maxLoad)+(' '+t('unitsMin'))})
    }
  }
  for(const group of removable(buildings,links,tech,stats,groups)) {
    // A verified removal is one possible plan, not a fault on an arbitrary
    // member of a set of equally loaded machines.
    if(group.ids.some(id=>equivalent.has(id))) {
      const id=group.ids[0]
      const splitter=incoming.get(id)!.map(i=>links[i].from.id).find(s=>buildings.get(s)?.kind==='splitter')
      findings.push({target:splitter??id,label:t('excessMachines'),item:marks.get(id)!.item,action:'remove',
        text:machines[buildings.get(id)!.kind].name+(' '+t('groupLoad')+' ')+percent(group.load)+
          (t('toMaintainOutputRemove')+' ')+group.ids.map(k=>'['+k+']').join(', ')+'.'})
      continue
    }
    for(const id of group.ids) {
      const m=marks.get(id)!
      hit(id,t('excessMachines'),(t('groupLoadLabel')+' ')+percent(group.load)+(t('youCanMaintainCurrentOutputBy')+' ')+
        group.ids.length+(' '+t('unitsInsteadOfExpanding')),
        {item:m.item,action:'remove',summary:percent(group.load)+(' '+t('remove')+' ')+group.ids.length+(' '+t('units'))})
      for(const i of [...incoming.get(id)!,...outgoing.get(id)!]) marks.get(edgeId(i))!.action='remove'
    }
  }
  // Net external balance excludes warehouse transfers and internal circulation.
  links.forEach(({from},i)=>{
    if(!from.id) return
    const item=stats.constraints[i].item
    const kind=buildings.get(from.id)!.kind
    if(item && item in actual && (isCore(kind)||machines[kind].role==='source')) projected[item]-=plan.flow[i]
  })
  const outputs=Object.keys(actual).map(item=>({item,rate:Math.max(0,actual[item]),max:Math.max(0,projected[item]),
    waste:byproducts.has(item),disposed:false}))
    .filter(row=>row.rate>EPS||row.max>EPS||Object.values(stats.nominal).some(n=>n.outputs[row.item]))
    .sort((a,b)=>Number(a.waste)-Number(b.waste))
  for(const [item,rate] of Object.entries(disposed)) outputs.push({item,rate,max:disposalPlan[item],waste:true,disposed:true})
  const efficiency=installed?used/installed:undefined
  // Keep the underlying cause visible even if a stopped pipe is a side
  // effect of an offline plant, blocked output or another missing input.
  for(const [id,missing] of stats.missingFluids) {
    for(const input of missing)
      hit(id,fluidWarning(input.connected),fluidDetail(input),{item:input.item,critical:true})
  }
  // Plot warnings take display priority without suppressing flow diagnostics.
  for(const issue of outside) marks.get(issue.target)!.findings.unshift(issue)
  return {marks,findings:[...outside,...findings],inputs,outputs,efficiency,approximate:forecast.approximate}
}

export type Analysis = ReturnType<typeof analyze>
