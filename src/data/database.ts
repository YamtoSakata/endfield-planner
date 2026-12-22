import { t, language, type Message } from '../i18n'
import ruItems from '../../public/locales/ru/item.json'
import enItems from '../../public/locales/en/item.json'
import ruFacilities from '../../public/locales/ru/facility.json'
import enFacilities from '../../public/locales/en/facility.json'
import ruRecipes from '../../public/locales/ru/recipe.json'
import enRecipes from '../../public/locales/en/recipe.json'
import catalog from './catalog.json'

type Names = Record<string,string>
const translations:Record<'ru'|'en',{items:Names; facilities:Names; recipes:Names}> = {
  ru:{items:ruItems,facilities:ruFacilities,recipes:ruRecipes},
  en:{items:enItems,facilities:enFacilities,recipes:enRecipes},
}

type Material = {itemId: string; amount: number}
export type Flow = Material & {perMinute: number}
type Projector = {fuel: Material} & (
  {mode: string; feeds: Material[]; products: Material[]} |
  {mode: string; lanes: {feed: Material; product: Material; group: number}[]}
)
export interface Recipe {
  name: string
  id: string
  facilityId: string
  craftingTime: number
  cyclesPerMinute: number
  inputs: Flow[]
  outputs: Flow[]
  gasEnv?: number
  environment?: number
  facilitiesPerRun?: number
  powerGeneration?: number
  projector?: Projector
  chainEndLoadLoss?: number
  chainEndpointLoads?: number[]
  coveredByLayout?: string
}
export type Ports = {belt: {ports:number}[]; pipe: {ports:number}[]}
export interface Facility {
  iconUrl?: string
  id: string
  name: string
  tier: number
  category: number
  powerConsumption: number
  footprint: {width:number; depth:number}
  buffersIn: Ports
  buffersOut: Ports
  domains: string[]
  cacheSlots?: number
  sustain?: {itemId:string; ratePerMinute:number}
  recipes: Recipe[]
  role: 'source' | 'sink' | 'machine' | 'belt' | 'inlet' | 'outlet'
  capacity?: number
  pipeDepot?: 1 | 2
}
export type Phase = 'solid' | 'liquid' | 'gas'
export interface Resource {
  id: string
  tier: number
  phase: Phase
  color: string
  iconUrl?: string
  name: string
  sourceFacility?: string
  ratePerMinute?: number
}
const imageUrl = (row:{image?:string}) => row.image ? import.meta.env.BASE_URL + row.image : undefined
export const resources: Resource[] = catalog.items.map(i => ({
  ...i, phase:i.isGas ? 'gas' : i.isLiquid ? 'liquid' : 'solid',
  iconUrl:imageUrl(i), get name(){return translations[language].items[i.id] || i.name || i.id},
  color:'oklch(78% '+i.c*.18+' '+i.h+')',
}))
export const items: Record<string,Resource> = Object.fromEntries(resources.map(i=>[i.id,i]))

const allRecipes: Recipe[] = catalog.recipes.map(r => {
  const cyclesPerMinute = 60 / r.craftingTime
  const flow = (m:Material) => ({...m, perMinute:m.amount * cyclesPerMinute})
  function name(){return translations[language].recipes[r.id] || (r.facilityId==='liquid_cleaner_1'
    ? (t('disposal')+' ')+items[r.inputs[0].itemId].name : r.name || r.id)}
  return {...r, get name(){return name()}, cyclesPerMinute, inputs:r.inputs.map(flow), outputs:r.outputs.map(flow)}
})
// Keep old blueprints readable without offering the retired inlet in new plans.
const retiredInlet='liquid_clean_gate_1'
export const recipes=allRecipes.filter(r=>r.facilityId!==retiredInlet)
export const recipeById: Record<string,Recipe> = Object.fromEntries(allRecipes.map(r=>[r.id,r]))

export function gasName(env:number) {
  const gas=recipes.find(r=>r.environment===env)?.inputs[0]
  return gas?items[gas.itemId].name:String(env)
}

const capacities:Record<string,number> = {pump_1:60, pump_2:60, gas_pump_1:20}
const imported: Facility[] = catalog.facilities.map(f=>({
  ...f, iconUrl:imageUrl(f), get name(){return translations[language].facilities[f.id] || f.name || f.id}, recipes:allRecipes.filter(r=>r.facilityId===f.id),
  role:capacities[f.id] || f.id==='unloader_1' ? 'source' : f.id==='loader_1' ? 'sink' : 'machine',
  capacity:capacities[f.id],
}))
export const facilities=imported.filter(f=>f.id!==retiredInlet)
const empty = {belt:[],pipe:[]}
const both = {belt:[{ports:1}],pipe:[{ports:1}]}
function special(id:string,name:Message,role:Facility['role'],buffersIn:Ports,buffersOut:Ports): Facility {
  const alias = id==='source' ? 'unloader_1' : id==='sink' ? 'loader_1' : ''
  const iconUrl = facilities.find(f=>f.id===alias)?.iconUrl ?? imageUrl({image:'images/facilities/'+id+'.png'})
  return {id,get name(){return t(name)},iconUrl,role,buffersIn,buffersOut,footprint:{width:role==='belt'?1:3,depth:role==='belt'?1:2},
    tier:0,category:0,powerConsumption:0,domains:[],recipes:[]}
}
facilities.push(special('pylon','electricPylon','machine',empty,empty))
// Mining sites have no belt sockets. The planner tracks footprint and power.
for(const [id,name,tier,powerConsumption] of [
  ['miner_1','portableRig',1,0],['miner_2','electricRig',2,5],['miner_3','electricRigMkII',3,10]
] as const) {
  facilities.push(Object.assign(special(id,name,'machine',empty,empty),{
    iconUrl:import.meta.env.BASE_URL+'images/facilities/'+id+'.svg',
    tier,powerConsumption,footprint:{width:3,depth:3}}))
}
const belts=(ports:number)=>({belt:[{ports}],pipe:[]})
export const coreSize=9
export const isCore=(kind?:string)=>kind==='pac'||kind==='sub_pac'
export const isBeltDepot=(kind:string)=>isCore(kind)||kind==='loader_1'||kind==='unloader_1'
for(const [id,name] of [['pac','pac'],['sub_pac','subPac']] as const) {
  facilities.push(Object.assign(special(id,name,'machine',belts(14),belts(6)),{footprint:{width:coreSize,depth:coreSize}}))
}
for(const [id,name,width] of [
  ['depot_port','depotBusPort',4],['depot_section','depotBusSection',8]
] as const) {
  facilities.push(Object.assign(special(id,name,'machine',empty,empty),{footprint:{width,depth:4},
    iconUrl:import.meta.env.BASE_URL+'images/facilities/'+id+'.svg'}))
}
for(const [id,name,role,ports,image] of [
  ['pipe_inlet','pipelineInlet','inlet',1,'images/pipe_inlet.png'],
  ['pipe_outlet','pipelineOutlet','outlet',1,'images/pipe_outlet.png'],
  ['pipe_inlet_dual','distributionPipelineInlet','inlet',2,'images/pipe_dist_inlet.png'],
  ['pipe_outlet_dual','distributionPipelineOutlet','outlet',2,'images/pipe_dist_outlet.png'],
] as const) {
  const pipe={belt:[],pipe:[{ports}]}
  const node=special(id,name,role,role==='inlet'?pipe:empty,role==='outlet'?pipe:empty)
  facilities.push(Object.assign(node,{iconUrl:imageUrl({image}),pipeDepot:ports,tier:ports===1?2:4,
    footprint:{width:3,depth:ports===1?3:5}}))
}
for(const [id,name,n,m] of [
  ['splitter','splitter',1,3],['merger','merger',3,1],['bridge','bridge',2,2]
] as const) facilities.push(special(id,name,'belt',belts(n),belts(m)))
// The solver also uses source/sink internally for individual PAC sockets.
const internal=[imported.find(f=>f.id===retiredInlet)!,
  special('source','rawMaterialInput','source',empty,both),special('sink','depotOutput','sink',both,empty)]
export const machines: Record<string,Facility> = Object.fromEntries([...facilities,...internal].map(f=>[f.id,f]))
machines.pylon.footprint={width:4,depth:4}
const fieldEquipment=new Set(['pylon','miner_1','miner_2','miner_3','pump_1','pump_2','gas_pump_1'])
export const allowsOutside=(kind:string)=>fieldEquipment.has(kind)||!!machines[kind]?.pipeDepot
export const isGridIndependent=(kind:string)=>isBeltDepot(kind)||kind==='depot_port'||kind==='depot_section'||
  kind==='magic_spawner_1'||kind==='magic_spawner_2'||kind==='vaporizer_1'||kind==='gas_pump_1'||
  kind==='miner_1'||!!machines[kind].pipeDepot||machines[kind].role==='belt'

export function availableItems(kind:string) {
  if(machines[kind].pipeDepot) return []
  if(kind==='pump_1') return resources.filter(i=>i.phase==='liquid')
  if(kind==='unloader_1'||isCore(kind)) return resources.filter(i=>i.phase==='solid')
  return resources.filter(i=>kind==='source' || i.sourceFacility===kind)
}

