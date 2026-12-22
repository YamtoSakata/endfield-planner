import { regions, loadRules, limits, type Rules } from './engine/region'
import { t, localizeWarning, onLanguageChange } from './i18n'
import { branchAt, cutLine, isLine, junctionMode, lineAt, outletKey, outletResource, planPlacement, portKey, ports, route, directions, type LineSettings, type Link, type Port } from './network'
import { checkPlacement } from './engine/collision'
import { useSyncExternalStore } from 'react'
import { factoryName, newFactory, newFactoryId, openLibrary, type Blueprint } from './blueprint'
import { autoRecipes } from './engine/solver'
import { placeCore } from './core'
import { compatibleEnds, maxPipeDistance, newPipePair, pipeDistance, pipePartners } from './pipelines'
import { availableItems, isCore } from './data/database'
import { defaultLocation, externalSocket, locationIds, locations, insidePlot, isPlotSize, isWuling, outsideCell, outsideCount, type LocationId } from './plot'
import { at, key, position, size, type Building, type Point, type Tool } from './types'
import { simulate } from './simulation'
import { analyze, type Analysis, type Finding } from './engine/analysis'
import { presets, validSetting, type Stage, type Technology } from './technology'
import { blockOf, boxSelect, destinationBlock, placementError, selection, transform, type Block, type Selection } from './selection'

type BuildingMove={id:string; building:Building; offset:Point; group:Selection|null}
const library=openLibrary()
function regionalRules(plot:number) {
  return loadRules(plot===40||plot===70?'domain_1':'domain_2')
}
// Only the active design of each location draws from regional production.
function budget(rules:Rules,location:LocationId) {
  if(!rules.enabled) return rules
  const caps={...rules.caps}
  for(const region of Object.values(regions))
    for(const id of region.raw) if(!regions[rules.domain].raw.includes(id)) caps[id]=0
  for(const other of locationIds) {
    if(other===location) break
    const plot=locations[other].size
    if(!plot||((plot===40||plot===70)!==(rules.domain==='domain_1'))) continue
    const f=library.get(other).active
    if(!f.links.length) continue
    const tech=f.stage==='custom'?f.custom??presets.II:presets[f.stage]
    const resolved=autoRecipes(f.buildings,f.links,limits(rules).recipes)
    for(const s of simulate(resolved,f.links,tech,plot,{...rules,caps}).supplies)
      if(s.item&&s.item in caps) caps[s.item]=Math.max(0,caps[s.item]-s.rate)
  }
  return {...rules,caps}
}
export function evaluateFactory({stage,custom,plot,buildings,links,location}:Blueprint) {
  const tech=stage==='custom'?custom??presets.II:presets[stage]
  const rules=regionalRules(plot)
  if(!plot) rules.enabled=false
  const resolved=autoRecipes(buildings,links,rules.enabled?limits(rules).recipes:undefined)
  return {tech,rules,buildings:resolved,stats:simulate(resolved,links,tech,plot,budget(rules,location))}
}
function loadFactory(factory:Blueprint,factories:Blueprint[]) {
  const {id,stage,custom,plot,location,links}=factory
  return {
    factories,activeId:id,stage,custom,plot,location,trace:'',viewReset:{},
    notice:'', corePort:-1, analysis:null as Analysis|null, focus:null as Finding|null, group:null as Selection|null,
    moving:null as BuildingMove|null,
    links, line:null as Link|null, lineCell:null as Point|null, start:null as Port|null, hint:'', draft:{} as LineSettings,
    ...evaluateFactory(factory), tool:'select', selected:'', rotation:0, zoom:1,
  }
}
let state={...loadFactory(library.active,library.factories),saveError:library.saveError,report:false,layers:{power:true,gas:true,forge:true,belt:true,pipe:true,heat:false,output:true,motion:true,pairs:true}}
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function update(change: Partial<typeof state>,requireSaved=false) {
  if(state.moving && (change.buildings || change.links || change.tool)) change.moving=null
  if(change.line===null) change.lineCell=null
  const rules=change.rules??state.rules
  if (!change.stats && (change.buildings || change.links || change.rules))
    change.buildings=autoRecipes(change.buildings??state.buildings,change.links??state.links,rules.enabled?limits(rules).recipes:undefined)
  if(change.buildings && change.group?.mode==='selected') {
    const {block}=change.group
    const buildings=new Map([...block.buildings.keys()].map(id=>[id,change.buildings!.get(id)!]))
    change.group={...change.group,block:{...block,buildings}}
  }
  if (!change.stats && (change.buildings || change.links || change.tech))
    change.stats = simulate(change.buildings??state.buildings,change.links??state.links,change.tech??state.tech,change.plot??state.plot,budget(rules,state.location))
  if (state.analysis && !change.activeId && (change.stats || change.plot!==undefined)) {
    change.analysis=analyze(change.buildings??state.buildings,change.links??state.links,change.tech??state.tech,
      change.stats??state.stats,change.plot??state.plot)
    change.focus=null
  }
  const next = { ...state, ...change }
  if(change.stats || change.plot!==undefined || change.factories) {
    const {activeId,buildings,links,stage,custom}=next
    next.factories=next.factories.map(f=>f.id===activeId?{...f,buildings,links,stage,custom}:f)
    next.saveError=localizeWarning(library.save(next,requireSaved))
    if(requireSaved && next.saveError) return next.saveError
  }
  state=next
  listeners.forEach(fn => fn())
}
onLanguageChange(()=>{
  const {analysis,buildings,links,tech,stats,plot}=state
  update({analysis:analysis?analyze(buildings,links,tech,stats,plot):null,focus:null,
    notice:localizeWarning(state.notice),hint:localizeWarning(state.hint),saveError:localizeWarning(state.saveError)})
})
export const snapshot = () => state
export const useEditor = () => useSyncExternalStore(subscribe, snapshot)
export const toggleReport = () => update({report:!state.report})
export function showMachine(id:string) {
  if(state.buildings.has(id)) update({report:false,tool:'select',group:null,selected:id,start:null,line:null,
    focus:{target:id,label:'',text:''}})
}
export function setRules(rules:Rules) {
  try { localStorage.setItem('aic.rules.'+rules.domain,JSON.stringify(rules)) }
  catch { notify('⚠ localStorage') }
  update({rules})
}
export function toggleLayer(k:keyof typeof state.layers) {
  update({layers:{...state.layers,[k]:!state.layers[k]}})
}
export function traceItem(trace:string) { update({trace,report:false}) }
export function transportPreset() {
  applyStage('custom',{...state.tech,belt:30,pipe:120,depotIn:30,depotOut:30})
}
export function switchFactory(id:string) {
  const factory=state.factories.find(f=>f.id===id)
  if(factory && id!==state.activeId) update(loadFactory(factory,state.factories))
}
export function createFactory(copyId?:string) {
  const source=state.factories.find(f=>f.id===copyId)
  if(copyId && !source) return
  const base=source?factoryName(source)+(' '+t('copy')):t('factory')
  let name=source?base:base+' 1'
  let number=1
  while(state.factories.some(f=>factoryName(f)===name)) name=base+' '+(++number)
  const factory=newFactory(name,state.location)
  if(source) Object.assign(factory,structuredClone(source),{id:factory.id,name,autoNumber:undefined})
  else factory.autoNumber=number
  update(loadFactory(factory,[...state.factories,factory]))
}
export function importFactory(source:Blueprint) {
  const factories=source.location===state.location?state.factories:library.get(source.location).factories
  const names=new Set(factories.map(factoryName))
  let name=source.name
  for(let n=2;names.has(name);n++) name=source.name+' ('+n+')'
  const factory={...source,id:newFactoryId(),name}
  return update(loadFactory(factory,[...factories,factory]),true)
}
export function renameFactory(id:string,name:string) {
  if(!name.trim()) return
  update({factories:state.factories.map(f=>f.id===id?{...f,autoNumber:undefined,name:name.trim()}:f)})
}
export function deleteFactory(id:string) {
  const factories=state.factories.filter(f=>f.id!==id)
  if(!factories.length) factories.push({...newFactory(t('factory1'),state.location),autoNumber:1})
  update(state.activeId===id?loadFactory(factories[0],factories):{factories})
}
export function toggleAnalysis() {
  const {analysis,buildings,links,tech,stats,plot}=state
  update({analysis:analysis?null:analyze(buildings,links,tech,stats,plot),focus:null})
}
let noticeTimer:ReturnType<typeof setTimeout>
let coreNotice=t('singleCoreRequired')
onLanguageChange(()=>{ coreNotice=t('singleCoreRequired') })
function notify(notice:string) {
  clearTimeout(noticeTimer)
  update({notice})
  if(typeof window!=='undefined') noticeTimer=setTimeout(()=>update({notice:''}),3200)
}
export function moveCore(target:Point,rotation?:number) {
  if(rotation!==undefined && ![0,90,180,270].includes(rotation)) return
  if(!Number.isSafeInteger(target.x)||!Number.isSafeInteger(target.y)) return
  const layout=placeCore(state.buildings,state.links,state.plot,target,rotation)
  if(!layout) return notify(t('movingRequiresAFree99'))
  const detached=state.links.length-layout.links.length
  update({buildings:layout.buildings,links:layout.links,selected:layout.id,line:null,start:null,tool:'select',notice:''})
  if(detached) notify((t('beltsThatCouldNotBeRerouted')+' ')+detached+t('theyHaveBeenDisconnected'))
}
export function selectPlot(plot:number) {
  if(isPlotSize(plot)) selectLocation(defaultLocation(plot))
}
export function selectLocation(location:LocationId) {
  if(!Object.hasOwn(locations,location) || location===state.location) return
  const {active,factories}=library.get(location)
  update(loadFactory(active,factories))
}

export function copySources() {
  return locationIds.filter(id=>id!==state.location).flatMap(id=>{
    const {active,factories}=library.get(id)
    return [active,...factories.filter(f=>f!==active)].filter(f=>f.buildings.size>1 || f.links.length)
  })
}

export function prepareCopy(source:Blueprint) {
  const target=state.factories.find(f=>f.id===state.activeId)!
  if(source.location===target.location) return {error:t('chooseAnotherLocation')}
  const {buildings,links,stage,custom}=structuredClone(source)
  if(isWuling(target.plot) && [...buildings.values()].filter(b=>b.kind==='depot_port').length>1)
    return {error:t('wulingAllowsOneDepotBusPort')}
  const [id,core]=[...target.buildings].find(([,b])=>isCore(b.kind))!
  const sameRotation=buildings.get(id)?.rotation===core.rotation
  const layout=placeCore(buildings,links,target.plot,position(id),sameRotation?undefined:core.rotation)
  if(!layout || layout.links.length!==links.length)
    return {error:t('theLocalCoreOverlapsTheLayout')}
  const factory={...target,stage,custom,buildings:layout.buildings,links:layout.links}
  const outside=outsideCount(target.plot,factory.buildings,factory.links)
  return {source,target,factory,outside}
}

export function applyCopy(plan:ReturnType<typeof prepareCopy>) {
  if(!plan.factory) return plan.error
  const {source,target,factory}=plan
  if(state.activeId!==target.id || !state.factories.includes(target) || !library.get(source.location).factories.includes(source))
    return t('theLayoutChangedReopenTheCopy')
  return update(loadFactory(factory,state.factories),true)
}
export const focusFinding = (focus:Finding) => update({focus:{...focus}})
export function choose(tool:Tool) {
  const duplicate=isCore(tool)
  update({tool:duplicate?'select':tool,selected:'',corePort:-1,start:null,line:null,hint:'',draft:{},notice:'',group:null})
  if(duplicate) notify(coreNotice)
}
function applyStage(stage:Stage,tech:Technology) {
  update({stage,tech,custom:stage==='custom'?tech:state.custom})
}
export function selectStage(stage:Stage) {
  applyStage(stage,stage==='custom'?state.custom??state.tech:presets[stage])
}
export function customize<K extends keyof Technology>(field:K,value:Technology[K]) {
  if(!validSetting(field,value)) return
  const tech={...state.tech,[field]:value}
  applyStage('custom',tech)
}
export const setZoom = (zoom: number) => update({ zoom })

// Keep the clipboard across factory switches, independently of saved layouts.
let clipboard:Block|null=null
export function selectBox(a:Point,b:Point) {
  if(state.tool==='box') update({group:boxSelect(state,a,b),notice:''})
}
export function copyGroup(duplicate=false) {
  if(!state.group || state.group.mode!=='selected') return
  const block=structuredClone(state.group.block)
  if(duplicate) {
    pasteGroup(block)
    return notify(t('duplicateLeftClickAFreeSpace'))
  }
  clipboard=block
  notify(t('copiedPressCtrlVToPaste'))
}
export function pasteGroup(block=clipboard) {
  if(!block) return false
  const partners=pipePartners(block.buildings)
  const buildings=new Map(block.buildings)
  for(const [id,b] of buildings) if(b.pipePair) {
    const peer=partners.get(id)
    if(peer && id>peer) continue
    const pipePair=peer?newPipePair():undefined
    buildings.set(id,{...b,pipePair})
    if(peer) buildings.set(peer,{...buildings.get(peer)!,pipePair})
  }
  choose('box')
  update({group:selection({...block,buildings},state,'paste')})
  return true
}
export function moveGroup() {
  const group=state.group
  if(group?.mode==='selected') update({group:{...group,original:group.block,block:group.rejected??group.block,rejected:undefined,mode:'move'},notice:''})
}
export function deleteGroup() {
  const {group}=state
  if(!group) return
  if(group.mode!=='selected') return choose('box')
  const buildings=new Map(group.base.buildings)
  for(const id of group.block.buildings.keys()) freePartner(buildings,id)
  update({buildings,links:group.base.links,group:null,notice:''})
}
function commitGroup(group:Selection,block:Block,transformed=false) {
  const error=placementError(group,block,state.plot)
  if(error) {
    if(transformed) update({group:{...group,rejected:block}})
    return notify(error)
  }
  const buildings=new Map([...group.base.buildings,...block.buildings])
  const links=[...group.base.links,...block.links]
  update({buildings,links,group:{...group,block,rejected:undefined,original:undefined,mode:'selected'},notice:''})
}
export function beginBuildingMove(id:string,grab:Point) {
  const building=state.buildings.get(id)
  if(!building) return
  const origin=position(id)
  const offset={x:grab.x-origin.x,y:grab.y-origin.y}
  const group=isCore(building.kind)?null:boxSelect(state,grab,grab)
  update({moving:{id,building,offset,group}})
}
export function cancelBuildingMove() {
  if(state.moving) update({moving:null})
}
export function buildingDestination({building,offset}:BuildingMove,p:Point) {
  const target={x:Math.floor(p.x)-offset.x,y:Math.floor(p.y)-offset.y}
  return blockOf({buildings:new Map([[key(target),building]]),links:[]})
}
export function moveBuilding(p:Point) {
  const {moving}=state
  if(!moving) return
  const {id,building,group}=moving
  const block=buildingDestination(moving,p)
  const turned=building.rotation!==state.buildings.get(id)?.rotation
  if(isCore(building.kind)) return moveCore(block.origin,turned?building.rotation:undefined)
  if(!group || group.block.buildings.size!==1 || group.block.links.length) return
  const selected=key(block.origin)
  if(selected===id && !turned) return
  const error=placementError(group,block,state.plot)
  if(error) return notify(error)
  update({...group.base,buildings:new Map([...group.base.buildings,...block.buildings]),
    selected,tool:'select',line:null,lineCell:null,corePort:-1,notice:'',hint:''})
}
export function placeGroup(p:Point,grab?:Point) {
  const {group}=state
  if(!group) return
  const block=destinationBlock(group,p,grab)
  if(key(block.origin)===key(group.block.origin)) {
    if(grab && group.mode==='selected') return
    if(group.block===group.original) return update({group:{...group,original:undefined,mode:'selected'},notice:''})
  }
  commitGroup(group,block)
}
export function transformGroup(op:'rotate'|'flip') {
  const {group}=state
  if(!group) return
  const block=transform(group.rejected??group.block,op)
  if(group.mode==='selected') commitGroup(group,block,true)
  else update({group:{...group,block},notice:''})
}

export function visibleLineAt(cell:Point) {
  const {layers,links,tool}=state
  if(isLine(tool)) return lineAt(links,cell,tool)
  if(!layers.pipe && !layers.belt) return
  return lineAt(links,cell,!layers.pipe?'belt':!layers.belt?'pipe':undefined)
}
export function click(cell: Point) {
  const { buildings, tool, rotation } = state
  if(tool==='box') {
    if(state.group && state.group.mode!=='selected') return placeGroup(cell)
    return selectBox(cell,cell)
  }
  if(tool==='erase') return erase(cell)
  if(isLine(tool)) return
  const line=visibleLineAt(cell)??null
  const selected = at(buildings,cell)
  if (selected || tool==='select') {
    const b=buildings.get(selected)
    // Socket order stays local to the core through moves and rotations.
    const corePort=b && isCore(b.kind) ? ports(selected,b).findIndex(p=>key(p)===key(cell)) : -1
    return update({line,lineCell:line?cell:null,selected,tool:'select',hint:'',corePort})
  }
  const candidate={kind:tool,rotation}
  const {error,result}=planPlacement(buildings,state.links,cell,candidate,state.plot,state.stats.depot)
  if(result) update({notice:'',buildings:new Map(buildings).set(key(cell),result.building),links:result.links})
  else if(error) notify(error)
}
export const selectCorePort=(corePort:number)=>update({corePort})
export function pipePairError(a:string,b:string) {
  const {buildings,stats}=state
  if(!compatibleEnds(buildings.get(a),buildings.get(b))) return t('pipePairMismatch')
  if(pipeDistance(buildings,a,b)>maxPipeDistance) return t('pipeTooFar')
  if(stats.partners.has(a) || stats.partners.has(b)) return t('pipePairBusy')
}
export function pairPipes(a:string,b:string) {
  const error=pipePairError(a,b)
  if(error) return notify(error)
  const buildings=new Map(state.buildings), pipePair=newPipePair()
  for(const id of [a,b]) buildings.set(id,{...buildings.get(id)!,pipePair})
  update({buildings,notice:'',selected:'',line:null,tool:'select'})
}
function freePartner(buildings:Map<string,Building>,id:string) {
  const peer=state.stats.partners.get(id)
  if(peer && buildings.has(peer)) buildings.set(peer,{...buildings.get(peer)!,pipePair:undefined})
}
export function unpairPipe(id:string) {
  if(!state.stats.partners.has(id)) return
  const buildings=new Map(state.buildings)
  freePartner(buildings,id)
  buildings.set(id,{...buildings.get(id)!,pipePair:undefined})
  update({buildings,notice:''})
}
export function configureOutlet(port:Port,resource?:string) {
  const b=state.buildings.get(port.id)
  if(!b || !isCore(b.kind)) return
  const socket=ports(port.id,b).find(p=>p.out && portKey(p)===portKey(port))
  if(!socket) return
  if(resource!==undefined && !availableItems(b.kind).some(i=>i.id===resource)) return
  const portResources={...b.portResources}
  if(resource) portResources[outletKey(socket)]=resource
  else delete portResources[outletKey(socket)]
  update({buildings:new Map(state.buildings).set(port.id,{...b,portResources})})
}
export function configure(change: Partial<Pick<Building,'recipe'|'resource'|'rotation'|'poles'|'filters'>>) {
  const {buildings,selected} = state
  const item = buildings.get(selected)
  if (!item || (isCore(item.kind) && 'recipe' in change)) return
  if(isCore(item.kind) && 'resource' in change && state.corePort>=0) {
    const port=ports(selected,item)[state.corePort]
    if(port?.out) configureOutlet(port,change.resource)
    return
  }
  if(change.rotation!==undefined) {
    if(![0,90,180,270].includes(change.rotation)) return
    if(isCore(item.kind)) return moveCore(position(selected),change.rotation)
    const base=new Map(buildings)
    base.delete(selected)
    const block={buildings:new Map([[selected,{...item,...change}]]),links:[]}
    const {error}=checkPlacement({buildings:base,links:state.links},block,state.plot)
    if(error) return notify(error)
  }
  if(change.resource!==undefined && !availableItems(item.kind).some(i=>i.id===change.resource)) return
  const next = {...item,...change}
  if('recipe' in change) next.autoRecipe=undefined
  const links=change.rotation==null?state.links:detach(selected)
  update({buildings:new Map(buildings).set(selected,next),links})
}
export function rotate() {
  const {moving}=state
  if(moving) {
    const {building,offset}=moving
    // Keep the grabbed cell under the pointer as the footprint turns clockwise.
    const next={x:size(building).h-1-offset.y,y:offset.x}
    return update({moving:{...moving,offset:next,building:{...building,rotation:(building.rotation+90)%360}}})
  }
  if(state.tool==='box') return transformGroup('rotate')
  const item = state.buildings.get(state.selected)
  if(isLine(state.tool)||state.line||state.tool==='erase') return
  if (item) configure({rotation:(item.rotation+90)%360})
  else if(state.tool!=='select') update({rotation:(state.rotation+90)%360})
}
export function remove(id = state.selected) {
  if(state.tool==='box') return deleteGroup()
  if(isCore(state.buildings.get(id)?.kind)) return notify(coreNotice)
  if(!id&&state.line) return deleteLine(state.line,state.lineCell)
  const buildings = new Map(state.buildings)
  if (!buildings.delete(id)) return
  freePartner(buildings,id)
  update({buildings,line:null,links:detach(id),start:null,selected:id===state.selected?'':state.selected})
}
function detach(id:string) {
  return state.links.filter(l=>l.from.id!==id&&l.to.id!==id)
}
export function selectLine(line:Link) {
  update({line,lineCell:null,selected:'',corePort:-1,tool:'select',start:null,hint:'',group:null})
}
function deleteLine(line:Link,cell:Point|null) {
  const links=state.links.flatMap(l=>l!==line?[l]:cell?cutLine(l,cell):[])
  update({links,line:null,start:null,hint:''})
}
export function erase(p:Point) {
  if(state.tool==='box') return choose('box')
  const line=visibleLineAt(p)
  if(line) deleteLine(line,state.line===line && !state.lineCell?null:p)
  else {
    const id=at(state.buildings,p)
    if(id) remove(id)
  }
}
export function settings({tier,limit}:LineSettings) {
  if(limit!==undefined&&(!Number.isFinite(limit)||limit<=0)) return
  if(!state.line) return update({draft:{tier,limit}})
  const line={...state.line,tier,limit}
  update({line,links:state.links.map(l=>l===state.line?line:l)})
}
export function portAt(p:Point,out:boolean) {
  const cell={x:Math.floor(p.x),y:Math.floor(p.y)}
  const id=at(state.buildings,cell)
  if(!id) return
  const distance=(v:Port)=>Math.hypot(p.x-v.x-.5-directions[v.side].x*.34,p.y-v.y-.5-directions[v.side].y*.34)
  return ports(id,state.buildings.get(id)!,junctionMode(id,state.links,state.tool))
    .filter(v=>v.x===cell.x&&v.y===cell.y&&v.mode===state.tool&&v.out===out)
    .sort((a,b)=>distance(a)-distance(b))[0]
}
export function preview(p:Point) {
  const {start,buildings,links,draft}=state
  if(!start) return
  const cell={x:Math.floor(p.x),y:Math.floor(p.y)}
  const to=portAt(p,false)??(!at(buildings,cell) && {...cell,id:'',side:0,out:false,mode:start.mode})
  if(!to) return
  const cells=route(buildings,links,start,to,state.plot)
  if(!cells) return
  const prefix=start.id?undefined:lineAt(links,start,start.mode)
  const suffix=to.id?undefined:lineAt(links,to,to.mode)
  // The route omits the prefix tip and includes the first cell of the suffix.
  const settings=!prefix && suffix && !Object.keys(draft).length
    ? {tier:suffix.tier,limit:suffix.limit} : draft
  const path=[...cells,...(suffix?.cells.slice(1)??[])]
  const end=suffix?.to??to
  if(prefix && (prefix.to.id || key(prefix.to)!==key(start))) {
    const branch=branchAt(prefix,start,{from:start,to:end,cells:path,...settings})
    if(!branch) return
    const base={buildings,links:links.filter(l=>l!==prefix && l!==suffix)}
    if(checkPlacement(base,branch.block,state.plot).error) return
    return {prefix,suffix,line:branch.line,block:branch.block}
  }
  const line:Link={from:prefix?.from??start,to:end,cells:[...(prefix?.cells??[]),...path],...settings}
  if(prefix?.reserve && !end.id) line.reserve=true
  return {prefix,suffix,line}
}
export function connect(p:Point) {
  const {start,links,tool}=state
  if(!isLine(tool)) return
  const cell={x:Math.floor(p.x),y:Math.floor(p.y)}
  if(!start) {
    const tip=lineAt(links,cell,tool)
    if(tip && outsideCell(state.plot,tip,state.buildings)) return update({hint:t('lineExtendsBeyondTheAicArea')})
    if(tip)
      return update({start:{...cell,id:'',side:0,mode:tool,out:true},draft:{tier:tip.tier,limit:tip.limit},hint:''})
    const port=portAt(p,true)
    if(!insidePlot(state.plot,cell) && !(port && externalSocket(state.plot,port,state.buildings)))
      return update({hint:t('outsideTheAicArea')})
    if(port && !links.some(l=>portKey(l.from)===portKey(port))) return update({start:port,hint:''})
    return update({hint:t('chooseAFreeOutputOrA')})
  }
  const result=preview(p)
  if(!result) return update({hint:t('noRouteToTheCellOr')})
  const {line,prefix,suffix,block}=result
  const next=suffix?links.filter(l=>l!==suffix):links
  if(block) return update({
    buildings:new Map([...state.buildings,...block.buildings]),
    links:next.flatMap(l=>l===prefix?block.links:[l]),start:null,hint:'',draft:{}
  })
  const source=state.buildings.get(line.from.id)
  const assign=source && isCore(source.kind) && !outletResource(source,line.from)
  update({...(assign?{tool:'select',selected:line.from.id,
    corePort:ports(line.from.id,source).findIndex(p=>p.out && p.outlet===line.from.outlet)}:{}),
    links:prefix?next.map(l=>l===prefix?line:l):[...next,line],start:null,hint:'',draft:prefix?{}:state.draft})
}
