import { t } from '../i18n'
import { recipeById, resources } from '../data/database'
import type { simulate } from '../simulation'
import type { Building } from '../types'

type Rates = {production:number; usage:number}
type Totals = {current:Rates; theoretical:Rates}
export const categories = {
  get raw(){return t('rawMaterials')}, get intermediate(){return t('intermediates')}, get final(){return t('finishedGoods')}, get fluid(){return t('liquidsAndGases')},
}

// Count each transformation once. Storage deliveries and transport junctions
// move materials without consuming them.
export function resourceReport(buildings:Map<string,Building>, stats:ReturnType<typeof simulate>) {
  const totals=new Map<string,Totals>()
  const produced=new Set<string>()
  const consumed=new Set<string>()
  function add(item:string,field:keyof Rates,actual:number,max:number) {
    let row=totals.get(item)
    if(!row) {
      row={current:{production:0,usage:0},theoretical:{production:0,usage:0}}
      totals.set(item,row)
    }
    row.current[field]+=actual
    row.theoretical[field]+=max
  }
  if(stats.gates.size) {
    add('item_liquid_sewage','usage',stats.sewage,stats.gates.size*120)
    if(stats.rules?.gates===4) add('item_liquid_xiranite_poly','production',stats.eluate,stats.gates.size*4)
  }
  // Installed capacity assumes full power and complete multi-building runs.
  const counts=new Map<string,number>()
  for(const {recipe} of buildings.values()) if(recipe) counts.set(recipe,(counts.get(recipe)??0)+1)
  for(const {item,rate,limit} of stats.supplies) if(item) add(item,'production',rate,limit)
  for(const [id,b] of buildings) {
    if(!b.recipe && !stats.nominal[id]) continue
    const recipe=recipeById[b.recipe??'']
    const count=counts.get(b.recipe??'')??1
    const load=recipe?.projector?1:Math.floor(count/(recipe?.facilitiesPerRun??1))/count
    for(const side of ['inputs','outputs'] as const) {
      for(const [item,rate] of Object.entries(stats.nominal[id][side])) {
        if(side==='inputs') consumed.add(item)
        else produced.add(item)
        add(item,side==='inputs'?'usage':'production',stats.machineRates[id][side][item]??0,rate*load)
      }
    }
  }
  return resources.filter(i=>totals.has(i.id)).map(item=>{
    const {current,theoretical}=totals.get(item.id)!
    const delta=theoretical.production-theoretical.usage
    const category:keyof typeof categories=item.phase!=='solid'?'fluid'
      :item.sourceFacility || !produced.has(item.id)?'raw':consumed.has(item.id)?'intermediate':'final'
    return {item,category,current,theoretical,balance:Math.abs(delta)<1e-6?0:delta}
  })
}
