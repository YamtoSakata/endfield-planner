import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const files = new Map(fs.readdirSync('raw_data').filter(n => n.endsWith('.ts')).map(n =>
  [n.slice(0,-3), fs.readFileSync('raw_data/'+n, 'utf8')]))
const modules = new Map()
function load(path) {
  const name = path.split('/').pop()
  if (modules.has(name)) return modules.get(name)
  const source = name === 'facility-icons'
    ? 'export const facilityIconUrl=()=>undefined, isMonochromeFacilityIcon=()=>undefined'
    : files.get(name).replaceAll('import.meta.env','({})')
  const js = stripTypeScriptTypes(source).replace(/from "([^"]+)"/g, (_,dep)=>'from "'+load(dep)+'"')
  const url = 'data:text/javascript;base64,'+Buffer.from(js).toString('base64')
  modules.set(name,url)
  return url
}
const {items, facilities, recipes, powerFuels, rawMaterialSources} = await import(load('index'))
const {aicNodes, recipesByTech,facilityBaseCaps}=await import(load('aic-plans'))
const {rawAvailabilityByDomain,defaultRawCapsByDomain}=await import(load('index'))
const regions=Object.fromEntries([...rawAvailabilityByDomain].map(([id,raw])=>[id,{
  raw:[...raw],caps:Object.fromEntries(defaultRawCapsByDomain.get(id)??[])
}]))
fs.writeFileSync('src/data/regions.json',JSON.stringify({regions,facilityBaseCaps,
  nodes:aicNodes.map(n=>({...n,recipes:recipesByTech.get(n.id)??[]}))},null,2)+'\n')
const {itemIconColors} = await import(load('item-colors'))
const {facilitySustainDrains, vaporizerEnvs} = await import(load('gas-sustain'))
function localize(kind, rows) {
  const dictionary = lang => JSON.parse(fs.readFileSync('public/locales/'+lang+'/'+kind+'.json','utf8'))
  const ru = dictionary('ru'), en = dictionary('en')
  const folder = kind === 'item' ? 'items' : 'facilities'
  const icons = new Set(fs.readdirSync('public/images/'+folder))
  for (const row of rows) {
    row.name = ru[row.id]?.trim() || en[row.id]?.trim()
    const png = row.id+'.png'
    if (kind !== 'recipe' && icons.has(png)) row.image = 'images/'+folder+'/'+png
  }
}
const data = {
  items: items.map(i => ({...i, ...itemIconColors[i.id], ...rawMaterialSources.get(i.id)})),
  facilities: facilities.map(f => ({...f, sustain:facilitySustainDrains.get(f.id)})),
  recipes: [...recipes,
    {id:'burn_item_originium_ore',facilityId:'power_station_1',craftingTime:8,powerGeneration:50,
      inputs:[{itemId:'item_originium_ore',amount:1}],outputs:[]}, ...powerFuels.map(f=>({...f.recipe,powerGeneration:f.powerGeneration})),
    ...Array.from(vaporizerEnvs, ([environment, v])=>({...v.recipe, environment}))],
}
localize('item',data.items)
localize('facility',data.facilities)
localize('recipe',data.recipes)
for (const list of Object.values(data)) {
  if (new Set(list.map(x=>x.id)).size !== list.length) throw Error('Duplicate id')
}
for (const r of data.recipes) {
  if (!(r.craftingTime>0) || !facilities.some(f=>f.id===r.facilityId)) throw Error(r.id)
  for (const flow of [...r.inputs,...r.outputs]) {
    if (!(flow.amount>0) || !items.some(i=>i.id===flow.itemId)) throw Error(JSON.stringify(flow))
  }
}
console.log(files.size,items.length,facilities.length,data.recipes.length,data.items.filter(i=>i.h==null).length)
console.log(facilities.map(f=>f.id+' '+data.recipes.filter(r=>r.facilityId===f.id).length))
fs.mkdirSync('src/data',{recursive:true})
const json = Object.entries(data).map(([k,rows])=> '  "'+k+'": [\n    '+rows.map(r=>JSON.stringify(r)).join(',\n    ')+'\n  ]')
fs.writeFileSync('src/data/catalog.json','{\n'+json.join(',\n')+'\n}\n')
