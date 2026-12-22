import { t, onLanguageChange } from './i18n'
import { pipePartners } from './pipelines'
import { centeredCore, coreKind, placeCore } from './core'
import { isCore, items, machines, recipeById } from './data/database'
import { clear, isLine, outletKey, ports, route, type Link, type Port } from './network'
import { defaultLocation, insidePlot, isPlotSize, isWuling, locationIds, locations, type LocationId, type PlotSize } from './plot'
import { stageNames, validTechnology, type Stage, type Technology } from './technology'
import { fits, key, position, size, type Building, type Point } from './types'

export type Blueprint = {
  id:string
  name:string
  autoNumber?:number
  custom:Technology|null
  location:LocationId
  plot:PlotSize
  stage:Stage
  buildings:Map<string,Building>
  links:Link[]
}

type Library = {factories:Blueprint[]; activeId:string}
export const schemaVersion=8
// Old sources were called inlets. Preserve their physical sockets and paths,
// dropping the obsolete stock selection without guessing remote partners.
export function upgradePipelines(buildings:Map<string,Building>) {
  for(const b of buildings.values()) if(machines[b.kind]?.pipeDepot) {
    b.kind=b.kind.includes('inlet')?b.kind.replace('inlet','outlet'):b.kind.replace('outlet','inlet')
    delete b.resource
    delete b.pipePair
  }
}
const activeKey='aic.activeLocation'
const storageKey=(location:LocationId)=>'aic.factories.'+location
export function factoryName(f:Blueprint) {
  return f.autoNumber ? t('factory')+' '+f.autoNumber : f.name
}
export const newFactoryId=()=>crypto.getRandomValues(new Uint32Array(4)).join('-')
export function newFactory(name:string,zone:LocationId|PlotSize='sandbox'):Blueprint {
  const location=typeof zone==='number'?defaultLocation(zone):zone
  const plot=locations[location].size
  const id=newFactoryId()
  const buildings=new Map([[key(centeredCore(plot)),{kind:coreKind(plot),rotation:0}]])
  return {id,name,custom:null,stage:'II',plot,location,buildings,links:[]}
}
const cell=(p:Point)=>Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y)

// Validate the physical graph independently of the current plot. Shrinking
// the plot is allowed to leave existing buildings and lines outside it.
export function validGraph(buildings:Blueprint['buildings'],links:Link[]) {
  const partners=pipePartners(buildings)
  for(const [id,b] of buildings) {
    const p=position(id)
    if(!cell(p) || key(p)!==id || typeof b.kind!=='string' || !Object.hasOwn(machines,b.kind) || ![0,90,180,270].includes(b.rotation)) return false
    if(b.mirrored!==undefined && (typeof b.mirrored!=='boolean' || isCore(b.kind))) return false
    if(b.pipePair!==undefined && (typeof b.pipePair!=='string' || !partners.has(id))) return false
    if(machines[b.kind].pipeDepot && b.resource!==undefined) return false
    if(b.resource!==undefined && (typeof b.resource!=='string' || !Object.hasOwn(items,b.resource))) return false
    if(isCore(b.kind) && b.resource && items[b.resource].phase!=='solid') return false
    if(b.portResources!==undefined) {
      if(!isCore(b.kind) || !b.portResources || typeof b.portResources!=='object' || Array.isArray(b.portResources)) return false
      const keys=ports(id,b).filter(p=>p.out).map(outletKey)
      for(const [k,item] of Object.entries(b.portResources))
        if(!keys.includes(k) || typeof item!=='string' || items[item]?.phase!=='solid') return false
    }
    if(b.recipe!==undefined && (typeof b.recipe!=='string' || recipeById[b.recipe]?.facilityId!==b.kind)) return false
    if(b.autoRecipe!==undefined && typeof b.autoRecipe!=='boolean') return false
    if(b.poles!==undefined && (!Array.isArray(b.poles) || !b.poles.length ||
      b.poles.length!==(b.kind==='magic_spawner_1'?1:b.kind==='magic_spawner_2'?2:0) ||
      b.poles.some(p=>p!=='L' && p!=='T'))) return false
    if(b.filters!==undefined && (b.kind!=='splitter' || !b.filters || typeof b.filters!=='object' ||
      Array.isArray(b.filters) || Object.entries(b.filters).some(([side,item])=>
        !['0','1','3'].includes(side) || typeof item!=='string' || items[item]?.phase!=='solid'))) return false
  }
  function socket(p:Port,out:boolean,tip?:Point) {
    if(p.id==='') return !!tip && cell(p) && key(tip)===key(p) && p.out===out && isLine(p.mode)
    const b=buildings.get(p.id)
    return b && p.out===out && isLine(p.mode) && ports(p.id,b,p.mode).some(v=>
      v.outlet===p.outlet && v.side===p.side && v.mode===p.mode && v.out===out && v.x===p.x && v.y===p.y)
  }
  return links.every(({from,to,cells,tier,limit,reserve})=>
    (reserve===undefined || (typeof reserve==='boolean' && !to.id)) &&
    Array.isArray(cells) && cells.every(cell) && from.mode===to.mode &&
    socket(from,true,cells[0]) && socket(to,false,cells.at(-1)) &&
    (tier===undefined || [30,60,120].includes(tier)) &&
    (limit===undefined || (Number.isFinite(limit) && limit>0)))
}

type Stored = Omit<Blueprint,'buildings'> & {buildings:[string,Building][]}
// Version 2 had eight outputs. Assign connected outlets first, preferring
// the closest available socket. The original library is backed up before saving.
function upgradeSockets(buildings:Blueprint['buildings'],links:Link[],plot:PlotSize) {
  const routed=links.filter(l=>!isCore(buildings.get(l.from.id)?.kind) && !isCore(buildings.get(l.to.id)?.kind))
  for(const [id,b] of buildings) {
    if(!isCore(b.kind)) continue
    const free=ports(id,b), resources:Record<string,string>={}
    const origin=position(id)
    const assignments=new Map<string,Port>()
    function assign(p:Port) {
      const offset=p.side%2?p.x-origin.x:p.y-origin.y
      const oldKey=p.side+'-'+(offset<4.5?1:2)
      const distance=(v:Port)=>Math.abs(v.x-p.x)+Math.abs(v.y-p.y)
      const slot=free.filter(v=>v.out===p.out).sort((a,b)=>distance(a)-distance(b))[0]
      if(!slot) return
      free.splice(free.indexOf(slot),1)
      if(p.out) assignments.set(oldKey,slot)
      return slot
    }
    for(const l of links) {
      if(l.from.id!==id && l.to.id!==id) continue
      const from=l.from.id===id?assign(l.from):l.from, to=l.to.id===id?assign(l.to):l.to
      if(!from||!to) continue
      const cells=route(buildings,routed,from,to,plot)??route(buildings,routed,from,to)
      if(cells) routed.push({...l,from,to,cells})
    }
    for(const [k,item] of Object.entries(b.portResources??{})) {
      const slot=assignments.get(k)??free.find(p=>p.out && outletKey(p)===k)??free.find(p=>p.out)
      if(slot) {
        if(!assignments.has(k)) free.splice(free.indexOf(slot),1)
        resources[outletKey(slot)]=item
      }
    }
    if(b.portResources) b.portResources=resources
  }
  return routed
}
// The old 3×3 distributors had sockets at offsets 0 and 2. Growing one
// cell at each end keeps both sockets and their existing paths in place.
function expandPipeDepots(buildings:Blueprint['buildings'],links:Link[],plot:PlotSize) {
  const shifts=new Map<string,Point & {id:string}>()
  for(const [id,b] of [...buildings]) {
    if(machines[b.kind].pipeDepot!==2) continue
    const origin=position(id)
    if(!cell(origin)) throw Error()
    const horizontal=b.rotation%180!==0
    const center={x:origin.x-(horizontal?1:0),y:origin.y-(horizontal?0:1)}
    // At a boundary or obstruction try nearby free space, leaving other
    // buildings and unrelated lines untouched.
    function findSpace(bounds:PlotSize):Point|undefined {
      for(let r=0;!bounds || r<=2*bounds;r++) {
        for(let across=0;across<=r;across++) {
          const along=r-across
          for(const a of along?[along,-along]:[0]) for(const c of across?[across,-across]:[0]) {
            const p={x:center.x+(horizontal?a:c),y:center.y+(horizontal?c:a)}
            if(insidePlot(bounds,p,b) && fits(buildings,p,b,id) && clear(links,p,b)) return p
          }
        }
      }
    }
    const target=findSpace(insidePlot(plot,origin)?plot:0)??findSpace(0)!
    buildings.delete(id)
    buildings.set(key(target),b)
    shifts.set(id,{id:key(target),x:target.x-center.x,y:target.y-center.y})
  }
  if(!shifts.size) return links
  function move(p:Port) {
    const shift=shifts.get(p.id)
    if(!shift) return p
    return {...p,id:shift.id,x:p.x+shift.x,y:p.y+shift.y}
  }
  const routed:Link[]=[], changed:Link[]=[]
  for(const l of links) {
    const from=move(l.from), to=move(l.to)
    const fixed=key(from)===key(l.from) && key(to)===key(l.to)
    ;(fixed?routed:changed).push({...l,from,to})
  }
  for(const l of changed) {
    const cells=route(buildings,routed,l.from,l.to,plot)??route(buildings,routed,l.from,l.to)
    if(cells) routed.push({...l,cells})
  }
  return routed
}
// Older poles occupied one tile. Keep the original anchor when it fits.
// Never remove equipment or reroute belts to make room for a larger pole.
export function expandPoles(buildings:Map<string,Building>,links:Link[],plot:PlotSize) {
  const poles=[...buildings].filter(([,b])=>b.kind==='pylon')
  const occupied=new Set(links.flatMap(l=>l.cells.map(key)))
  for(const [id,b] of buildings) {
    if(b.kind==='pylon') continue
    const {w,h}=size(b),p=position(id)
    for(let i=0;i<w;i++) for(let j=0;j<h;j++) occupied.add(key({x:p.x+i,y:p.y+j}))
  }
  for(const [id] of poles) buildings.delete(id)
  for(const [id,b] of poles) {
    const origin=position(id)
    const free=(p:Point)=>{
      for(let i=0;i<4;i++) for(let j=0;j<4;j++) if(occupied.has(key({x:p.x+i,y:p.y+j}))) return false
      return true
    }
    const bounded=insidePlot(plot,origin)&&plot
    const x=bounded?Math.min(origin.x,bounded-4):origin.x
    const y=bounded?Math.min(origin.y,bounded-4):origin.y
    let dest:Point|undefined
    for(let radius=0;!dest&&radius<=(bounded?2*bounded:80);radius++) {
      for(let dx=-radius;dx<=radius&&!dest;dx++) {
        const dy=radius-Math.abs(dx)
        for(const v of [dy,-dy]) {
          const p={x:x+dx,y:y+v}
          if(insidePlot(bounded||0,p,b)&&free(p)) {dest=p;break}
        }
      }
    }
    if(!dest) {
      dest={x:plot||0,y:0}
      while(!free(dest)) dest.x+=4
    }
    buildings.set(key(dest),b)
    for(let i=0;i<4;i++) for(let j=0;j<4;j++) occupied.add(key({x:dest.x+i,y:dest.y+j}))
  }
}
function decode(data:Stored,version:number):Blueprint|null {
  try {
    const legacy=version===2
    if(typeof data.id!=='string' || !data.id || typeof data.name!=='string' || !data.name.trim() ||
      !Array.isArray(data.buildings) || !Array.isArray(data.links) || !isPlotSize(data.plot) ||
      !Object.hasOwn(stageNames,data.stage) || (data.custom!==null && !validTechnology(data.custom))) return null
    const location=legacy?defaultLocation(data.plot):data.location
    if(!Object.hasOwn(locations,location) || locations[location].size!==data.plot) return null
    const buildings=new Map<string,Building>(data.buildings)
    if(version<8) upgradePipelines(buildings)
    const oldPoles=version<4?[...buildings].filter(([,b])=>b.kind==='pylon'):[]
    for(const [id] of oldPoles) buildings.delete(id)
    const original=legacy?upgradeSockets(buildings,data.links,data.plot):data.links
    const links=version<4?expandPipeDepots(buildings,original,data.plot):original
    for(const [id,pole] of oldPoles) {
      let p=position(id)
      while(buildings.has(key(p))) p={...p,x:p.x+1}
      buildings.set(key(p),pole)
    }
    if(buildings.size!==data.buildings.length || !validGraph(buildings,links)) return null
    if(version<7) expandPoles(buildings,links,data.plot)
    if(isWuling(data.plot) && [...buildings.values()].filter(b=>b.kind==='depot_port').length>1) return null
    const layout=placeCore(buildings,links,data.plot)
    // A dense old plot may have no room at all. Keep its contents accessible.
    const normalized=layout??placeCore(buildings,links,0)
    if(!normalized) return null
    return {...data,location:layout?location:'sandbox',plot:layout?data.plot:0,buildings:normalized.buildings,links:normalized.links}
  } catch { return null }
}

// The original single graph and preset remain intact as a migration backup.
function migrate(old:string|null) {
  const data=old===null?{buildings:[],links:[]}:JSON.parse(old)
  if(data.schemaVersion!==undefined && data.schemaVersion!==1) throw Error()
  let custom:unknown
  const preset=window.localStorage.getItem('aic.custom.v1')
  try { custom=JSON.parse(preset??'null') } catch { /* A broken preset should not hide the graph. */ }
  const factory={...data,id:'initial',name:t('factory1'),autoNumber:1,custom:validTechnology(custom)?custom:null,
    plot:data.plot===32||data.plot===60||isPlotSize(data.plot)?data.plot:0,stage:Object.hasOwn(stageNames,data.stage)?data.stage:'II'}
  return {schemaVersion:2,activeId:factory.id,factories:[factory]}
}

let invalid=t('someDataCouldNotBeRead')
onLanguageChange(()=>{ invalid=t('someDataCouldNotBeRead') })
let writeError=t('couldNotSaveFactoriesCheckBrowser')
onLanguageChange(()=>{ writeError=t('couldNotSaveFactoriesCheckBrowser') })
type Shelf={factories:Blueprint[];active:Blueprint;saveError:string}

function readFactories(data:{schemaVersion:number;factories:Stored[];activeId:string},location?:LocationId) {
  const version=data.schemaVersion
  if(location ? ![6,7,schemaVersion].includes(version) : ![2,3,4,5].includes(version)) throw Error()
  const factories:Blueprint[]=[]
  let warning=''
  let damaged=false
  for(const entry of data.factories) {
    if(!entry || typeof entry!=='object') {
      damaged=true
      continue
    }
    const size:number=entry.plot
    if(version===2 && size===32) entry.plot=40
    if(version<5 && size===60 && (version===2 || entry.location==='wuling')) entry.plot=locations.wuling.size
    const factory=decode(entry,version)
    if(!factory || (location && factory.location!==location) || factories.some(f=>f.id===factory.id)) {
      damaged=true
      continue
    }
    if(factory.plot!==entry.plot)
      warning=t('sandboxWarningStart')+factory.name+t('openedInTheSandbox')
    if(factory.links.length<entry.links.length)
      warning=t('someOldLinesCouldNotBe')
    factories.push(factory)
  }
  if(!factories.length) throw Error()
  return {factories,active:factories.find(f=>f.id===data.activeId)??factories[0],saveError:damaged?invalid:warning,damaged}
}

function encode({factories,activeId}:Library) {
  return JSON.stringify({schemaVersion,activeId,factories:factories.map(f=>({...f,buildings:[...f.buildings]}))})
}

export function openLibrary() {
  const shelves=new Map<LocationId,Shelf>()
  const previous=new Map<LocationId,string|null>()
  const blocked=new Set<LocationId>()
  let initial:LocationId='sandbox'
  let migrationError=''

  // Keep the shared library intact as a backup. Write the active location
  // last, so an interrupted migration can resume without replacing any saves.
  if(typeof window!=='undefined') {
    try {
      const storage=window.localStorage
      const current=storage.getItem(activeKey)
      if(current && Object.hasOwn(locations,current)) initial=current as LocationId
      else {
        const raw=storage.getItem('aic.factories')
        const old=raw===null?storage.getItem('aic.blueprint.v1'):null
        if(raw!==null || old!==null) {
          const legacy=readFactories(raw===null?migrate(old):JSON.parse(raw))
          initial=legacy.active.location
          for(const location of locationIds) {
            const factories=legacy.factories.filter(f=>f.location===location)
            if(!factories.length || storage.getItem(storageKey(location))!==null) continue
            const active=location===initial?legacy.active:factories.at(-1)!
            shelves.set(location,{factories,active,saveError:legacy.saveError})
          }
          if(legacy.damaged) migrationError=invalid
          else try {
            for(const [location,{factories,active}] of shelves) {
              const next=encode({factories,activeId:active.id})
              storage.setItem(storageKey(location),next)
              previous.set(location,next)
            }
            storage.setItem(activeKey,initial)
          } catch { migrationError=writeError }
        }
      }
    } catch { migrationError=invalid }
  }

  function get(location:LocationId):Shelf {
    const cached=shelves.get(location)
    if(cached && (typeof window==='undefined' || cached.saveError || migrationError)) return cached
    let shelf:Shelf|undefined
    if(typeof window!=='undefined') {
      try {
        const raw=window.localStorage.getItem(storageKey(location))
        if(cached && raw===previous.get(location)) return cached
        previous.set(location,raw)
        if(raw!==null) {
          const saved=readFactories(JSON.parse(raw),location)
          if(saved.damaged) blocked.add(location)
          shelf=saved
        }
      } catch { blocked.add(location) }
    }
    if(!shelf) {
      const active={...newFactory(t('factory1'),location),autoNumber:1}
      shelf={active,factories:[active],saveError:blocked.has(location)?invalid:migrationError}
    }
    shelves.set(location,shelf)
    return shelf
  }

  function save({factories,activeId}:Library,requireSaved=false) {
    const active=factories.find(f=>f.id===activeId)
    if(!active || factories.some(f=>f.location!==active.location || f.plot!==locations[active.location].size)) return invalid
    const location=active.location
    const shelf={factories,active,saveError:blocked.has(location)?invalid:migrationError}
    // Keep unsaved edits accessible when storage is unavailable or full.
    if(!requireSaved || typeof window==='undefined') shelves.set(location,shelf)
    if(shelf.saveError || typeof window==='undefined') return shelf.saveError
    try {
      const key=storageKey(location)
      if(window.localStorage.getItem(key)!==(previous.get(location)??null))
        return shelf.saveError=t('factoriesChangedInAnotherTabEdits')
      const next=encode({factories,activeId})
      const storage=window.localStorage
      const raw=previous.get(location)
      if(raw && JSON.parse(raw).schemaVersion===6 && !storage.getItem(key+'.v6'))
        storage.setItem(key+'.v6',raw)
      const oldLocation=storage.getItem(activeKey)
      storage.setItem(activeKey,location)
      try { storage.setItem(key,next) }
      catch {
        // A failed cross-location import must also leave reload on the old plot.
        if(oldLocation===null) storage.removeItem(activeKey)
        else storage.setItem(activeKey,oldLocation)
        return shelf.saveError=writeError
      }
      previous.set(location,next)
      shelves.set(location,shelf)
    } catch { shelf.saveError=writeError }
    return shelf.saveError
  }
  const shelf=get(initial)
  return {...shelf,get,save,saveError:migrationError || shelf.saveError}
}
