import { language } from '../i18n'
import { directions } from '../ports'
import { key, position, size, type Pole, type Building, type Point } from '../types'
import { recipeById, type Recipe } from '../data/database'

export function forgeZones(origin:Point,b:Building) {
  const count=b.kind==='magic_spawner_2'?2:b.kind==='magic_spawner_1'?1:0
  if(!count) return []
  const {w,h}=size(b)
  const gap=4 // Empty grid cells between the forge and each projected zone.
  return Array.from({length:count},(_,i)=>{
    const dir=directions[(b.rotation/90+(b.mirrored?2-i:i))%4]
    return {x:origin.x+dir.x*(w+gap),y:origin.y+dir.y*(h+gap),w,h,dir}
  })
}

export const fuel='item_gas_xiranite'
export const fuelRate=6
export const pulseSeconds=10
export const fieldColors={L:'#ffe180',T:'#b8a2ff',E:'#54eed5'}
export type FieldKind=Pole|'E'
export const fieldLetter=(type:FieldKind)=>language==='ru'?({L:'С',T:'М',E:'Р'})[type]:type
export type Field={kind:FieldKind;tier:number;chance:number;ids:string[]}
export type ProjectionIssue='belt'
export const isForge=(kind:string)=>kind==='magic_spawner_1'||kind==='magic_spawner_2'

// Keep a catalogue reference for research checks and existing blueprints.
// The selected field applies to every compatible solid on the belt.
export function forgeRecipe(b:Building) {
  return recipeById[b.recipe??'']??recipeById['formation_magic_ming_item_xiranite_ming_1'+(b.kind==='magic_spawner_2'?'_magic_spawner_2':'')]
}
export function forgePoles(b:Building):Pole[] {
  if(b.poles) return b.poles
  const recipe=recipeById[b.recipe??'']
  const types=new Set(recipe?.outputs.map(o=>o.itemId.endsWith('_ming')?'L' as const:o.itemId.endsWith('_hui')?'T' as const:undefined))
  types.delete(undefined)
  const [front='L',side=types.size?front:'T']=[...types]
  return b.kind==='magic_spawner_2'?[front,side]:[front]
}

// Older blueprints pinned the equilibrium product on every participant.
// Alternate the poles of those overlapping projections once, on load.
export function resolveForgeSettings(buildings:Map<string,Building>) {
  const legacy=new Map<string,number>()
  for(const [id,b] of buildings) {
    if(!isForge(b.kind) || (b.poles && b.recipe && !b.autoRecipe)) continue
    const saved=b.autoRecipe?{...b,recipe:undefined}:b
    const recipe=forgeRecipe(saved)
    const poles=forgePoles(saved)
    if(!b.poles && saved.recipe && recipe.outputs.every(o=>o.itemId.endsWith('_enr_heng'))) {
      for(const [i,z] of forgeZones(position(id),b).entries()) {
        const balance=legacy.get(key(z))??0
        if(balance) poles[i]=balance>0?'T':'L'
        legacy.set(key(z),balance+(poles[i]==='L'?1:-1))
      }
    }
    buildings.set(id,{...b,poles,recipe:recipe.id,autoRecipe:undefined})
  }
}
const products:Record<string,Record<FieldKind,string>>={
  item_copper_nugget:{L:'item_copper_ming',T:'item_copper_hui',E:'item_copper_enr_heng'},
  item_xiranite_powder:{L:'item_xiranite_ming',T:'item_xiranite_hui',E:'item_xiranite_enr_heng'}
}
export const productFor=(feed:string,kind:FieldKind)=>products[feed]?.[kind]
export const family=new Map(Object.entries(products).flatMap(([feed,forms])=>[feed,...Object.values(forms)].map(id=>[id,feed] as const)))

// The catalogue lists 5/10/15/25 and 10/20 conversions per 25 occupied tiles.
export function fieldAt(light:string[],turbid:string[]):Field {
  const pairs=Math.min(light.length,turbid.length)
  const kind=pairs?'E':light.length?'L':'T'
  const tier=pairs?Math.min(2,pairs):Math.min(4,light.length+turbid.length)
  const chance=kind==='E'?[.4,.8][tier-1]:[.2,.4,.6,1][tier-1]
  return {kind,tier,chance,ids:[...light,...turbid]}
}

type Forge={id:string;building:Building;recipe?:Recipe;active:boolean}
export function projections(nodes:Forge[],running:Set<string>,equilibrium=true) {
  // Arrays stack only when their entire 5×5 footprints coincide.
  const groups=new Map<string,{zone:Point & {w:number;h:number};L:string[];T:string[]}>()
  const issues=new Map<string,ProjectionIssue>()
  for(const n of nodes) if(n.active && n.recipe?.projector && running.has(n.id)) {
    const poles=forgePoles(n.building)
    issues.set(n.id,'belt')
    for(const [i,zone] of forgeZones(position(n.id),n.building).entries()) {
      const group=groups.get(key(zone))??{zone,L:[],T:[]}
      group[poles[i]].push(n.id)
      groups.set(key(zone),group)
    }
  }
  const fields=new Map<string,Field>()
  // A partial overlap grants no bonus. Prefer the stronger array and break
  // ties in map order, independently of the order in which buildings were added.
  const sorted=[...groups.values()].sort((a,b)=>a.zone.y-b.zone.y||a.zone.x-b.zone.x)
  for(const {zone:z,L,T} of sorted) {
    const field=equilibrium?fieldAt(L,T):L.length>=T.length?fieldAt(L,[]):fieldAt([],T)
    for(let x=z.x;x<z.x+z.w;x++) for(let y=z.y;y<z.y+z.h;y++) {
      const id=x+','+y
      if((fields.get(id)?.chance??0)<field.chance) fields.set(id,field)
    }
  }
  return {fields,issues}
}

export type Exposure={index:number;field:Field;product:string;fraction:number}
// Average over entry times within a pulse. A successful item is no longer
// eligible. Failed items can get another attempt five cells further on.
export function exposure(cells:Point[],fields:Map<string,Field>,feed:string,speed:number) {
  const hits:Exposure[]=[]
  if(!products[feed] || !fields.size) return hits
  const period=speed*pulseSeconds/60
  const phases=new Set([0,period])
  const covered=new Map<number,Field>()
  for(const [i,p] of cells.entries()) {
    const field=fields.get(key(p))
    if(!field) continue
    covered.set(i,field)
    phases.add(i%period)
    phases.add((i+1)%period)
  }
  if(!covered.size) return hits
  const boundaries=[...phases].sort((a,b)=>a-b)
  const totals=new Map<number,number>()
  for(let j=1;j<boundaries.length;j++) {
    const phase=(boundaries[j-1]+boundaries[j])/2
    let remaining=(boundaries[j]-boundaries[j-1])/period
    for(const [index,field] of covered) {
      const pulses=Math.ceil((index+1-phase)/period)-Math.ceil((index-phase)/period)
      if(!pulses) continue
      const amount=remaining*(1-(1-field.chance)**pulses)
      totals.set(index,(totals.get(index)??0)+amount)
      remaining-=amount
      if(remaining<=1e-12) break
    }
  }
  for(const [index,field] of covered) {
    const fraction=totals.get(index)
    if(fraction) hits.push({index,field,product:products[feed][field.kind],fraction})
  }
  return hits
}
