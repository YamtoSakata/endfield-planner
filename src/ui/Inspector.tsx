import { limits } from '../engine/region'
import { gasName } from '../data/database'
import { language, t } from '../i18n'
import { Icon } from './Icon'
import { useState } from 'react'
import { DropletOff, Lock, WandSparkles, X } from 'lucide-react'
import { fluidDetail, fluidWarning, projectionHint } from '../engine/analysis'
import { compatibleRecipes } from '../engine/solver'
import { isDepotLink } from '../depot'
import { availableItems, isGridIndependent, isCore, items, machines, recipeById, type Ports, type Flow } from '../data/database'
import { pipeDistance } from '../pipelines'
import { unpairPipe, selectCorePort, selectLine, choose, configure, useEditor } from '../store'
import { format } from '../simulation'
import { depotLimit, describeLimits } from '../technology'
import { size } from '../types'
import { corePortLine, junctionMode, outletKey, outletName, outletResource, ports as sockets } from '../network'

function ports(p:Ports) {
  const count = (k:keyof Ports) => p[k].reduce((n,b)=>n+b.ports,0)
  return count('belt')+(' '+t('belts')+' ')+count('pipe')+(' '+t('pipes'))
}
function Item({id}:{id:string}) {
  const i = items[id]
  return <span className="inline-flex items-center gap-2"><Icon asset={i}/>{i.name}</span>
}
function Flows({title,flows,load,actual}:{title:string; flows:Flow[]; load:number;actual?:Record<string,number>}) {
  return <section>
    <h3>{title} {t('perCycleActualMaxPerMinute')}</h3>
    {flows.map((f,index)=><div key={index} className="flex justify-between gap-2">
      <Item id={f.itemId}/><b className="whitespace-nowrap">{format(f.amount)} / {format(actual?(actual[f.itemId]??0):f.perMinute*load)} / {format(f.perMinute)}</b>
    </div>)}
    {!flows.length && '—'}
  </section>
}

export function Inspector() {
  const [query,search] = useState('')
  const {buildings,selected,stats,links,tech,corePort,rules} = useEditor()
  const excluded=rules.enabled?limits(rules).recipes:undefined
  const b = buildings.get(selected)!
  const f = machines[b.kind], r = recipeById[b.recipe ?? '']
  const {w,h} = size(b)
  const peer=stats.partners.get(selected)
  const source = f.role==='source'
  const core=isCore(b.kind)
  const terminals=core?sockets(selected,b):[]
  const outputs=terminals.filter(p=>p.out).sort((a,b)=>a.side-b.side || a.x-b.x || a.y-b.y)
  const port=terminals[corePort]
  const inlet=port && !port.out
  const portLine=port?corePortLine(links,port):-1
  const resource=inlet?stats.constraints[portLine]?.item:port?outletResource(b,port):b.resource
  const picker=source || (core && !inlet)
  const load=stats.loads[selected]??0
  const junction=f.role==='belt'
  const supplied=new Set<string>()
  links.forEach((l,i)=>{
    const item=stats.constraints[i].converted?.product??stats.constraints[i].item
    if(l.to.id===selected && item) supplied.add(item)
  })
  const compatible=compatibleRecipes(b.kind,supplied,excluded)
  const rates=stats.machineRates[selected]
  const waiting=r && [...new Set([...r.inputs.map(i=>i.itemId),...(f.sustain?[f.sustain.itemId]:[])])].filter(id=>!supplied.has(id)&&(!r.projector||!rates?.inputs[id]))
  const pinned=!!r && !b.autoRecipe
  const missing=stats.missingFluids.get(selected)
  const projection=stats.projectionIssues.get(selected)
  const depot=depotLimit(b.kind,tech)
  const matches = (text:string)=>text.toLowerCase().includes(query.trim().toLowerCase())
  const options = availableItems(b.kind).filter(i=>matches(i.id+' '+i.name))
  const recipes = f.recipes.filter(r=>!excluded?.has(r.id)&&matches(r.name+' '+r.id+' '+[...r.inputs,...r.outputs].map(m=>m.itemId+' '+items[m.itemId].name).join(' ')))
  return <aside className="inspector fixed right-4 w-90 max-w-[94vw] overflow-auto bg-[#191b1e] border border-white/20 shadow-xl p-4 text-sm">
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-bold flex items-center gap-2"><Icon asset={f} size={36}/>{f.name}</h2>
      <button aria-label={t('close')} onClick={()=>choose('select')}><X size={18}/></button>
    </div>
    <div className="text-zinc-400 my-2">
      [{selected}] · {w}×{h} · {core?(t('generation')+' ')+format(b.kind==='pac'?tech.pac:tech.subPac)+(' '+t('kw')):f.powerConsumption+(' '+t('kwSeparator')+' ')+b.rotation+'°'}<br/>
      {b.kind==='bridge' && <>{t('straightThroughOnTwoIndependentAxes')}<br/></>}
      {junction ? (links.some(l=>l.from.id===selected||l.to.id===selected)
        ? junctionMode(selected,links)==='pipe'?t('pipesLabel'):t('beltsLabel')
        : t('theFirstLineSetsAllPorts'))
        : core ? <>{t('powersAllPylonsInTheArea')}<br/>{t('leftClickMoveRRotate')}{b.rotation}°)<br/>{t('beltsWithoutAValidRouteWill')}</>
        : b.kind.startsWith('miner_') ? t('miningScope')
        : isDepotLink(b.kind) ? <>{t('joinSectionsEdgeToEdgeStarting')}</>
        : <>{t('inputs')} {ports(f.buffersIn)}<br/>{t('outputs')} {ports(f.buffersOut)}</>}
    </div>
    {stats.restricted.has(selected)&&<p className="text-rose-300">{language==='ru'?'Заблокировано регионом, лимитом или исследованием':'Region, cap or research restriction'}</p>}
    {r?.projector && projection && <div className="text-amber-300">
      {supplied.has(r.projector.fuel.itemId) && <p className="text-teal-300">{t('forgeFuelConnected')}</p>}
      <p>{projectionHint(r,projection)}</p>
    </div>}
    {r?.projector && !projection && !load && stats.nominal[selected]?.active && <p className="text-amber-300">{t('forgeStoppedHint')}</p>}
    {stats.depot.disconnected.has(selected) && <p className="text-rose-300">{t('depotDisconnected')}</p>}
    {!stats.covered.has(selected) && <p className="text-rose-300">{t('noPowerPlaceAPylonWithin')} 12×12 {t('cellsOfTheBuildingCenter')}</p>}
    {inlet && <div className="recipe-mode">
      <strong className="text-emerald-300">{t('toDepot')} {outletName(port)} · {format(stats.flow[portLine]??0)} / {format(tech.depotIn)} {t('unitsMin')}</strong>
      <div>{resource?<Item id={resource}/>:portLine<0?t('connectABeltToTheGreen'):t('noResourceOnTheBelt')}</div>
      <p className="text-zinc-400">{t('theInputAutomaticallyAcceptsTheBelt')}</p>
    </div>}
    {core && !inlet && <div className="recipe-mode">
      <strong className="text-emerald-300">{t('toDepot14InputsAt')} {format(tech.depotIn)} {t('unitsMin')}</strong>
      {Object.entries(stats.exports[selected]??{}).map(([id,n])=><div key={id}><Item id={id}/> · {format(n)}</div>)}
      <strong className="block text-amber-400 mt-2">{t('fromDepot6OutputsAt')} {format(tech.depotOut)} {t('unitsMin')}</strong>
      <p className="text-zinc-400 my-1">{t('clickAYellowArrowToSelect')}</p>
      <select aria-label={t('depotOutputLabel')} className="w-full bg-zinc-800 border border-white/20 p-1.5" value={port?.outlet??''}
        onChange={e=>selectCorePort(terminals.findIndex(p=>p.outlet===e.target.value))}>
        <option value="">{t('default')} {items[b.resource??'']?.name??t('unassigned')}</option>
        {outputs.map(p=><option key={outletKey(p)} value={outletKey(p)}>
          {outletName(p)} · {items[outletResource(b,p)??'']?.name??t('unassigned')}
        </option>)}
      </select>
      <p className="mt-1">{resource?<Item id={resource}/>:port?t('selectARawMaterialBelow'):t('forAllOutputsWithoutASpecific')}</p>
      {port && <p>{t('supply')} {format(stats.flow[portLine]??0)} / {format(tech.depotOut)} {t('unitsMin')}</p>}
    </div>}
    {source && <div className="recipe-mode">
      <strong className="text-amber-400">{f.capacity ? t('pumpSupply') : t('depotDraw')} · {format(stats.drawn[selected]??0)} {t('unitsMin')}</strong>
      <div>{b.resource?<Item id={b.resource}/>:t('selectAResource')}</div>
      {t('connectedLineLimit')} {format(stats.sourceLimits[selected])} {t('unitsMin')}
    </div>}
    {f.role==='sink' && <div className="recipe-mode"><strong className="text-amber-400">{t('toDepot')} {format(stats.drawn[selected]??0)} {t('unitsMin')}</strong>
      {Object.entries(stats.exports[selected]??{}).map(([id,n])=><div key={id}><Item id={id}/> · {format(n)}</div>)}
    </div>}
    {!!f.recipes.length && <div className="recipe-mode">
      <div className="flex items-center justify-between gap-2">
        <strong className="flex gap-2 items-center text-amber-400">
          {pinned?<Lock size={15}/>:<WandSparkles size={15}/>}{pinned?t('manuallyPinned'):t('autoSelect')}
        </strong>
        {pinned?<button onClick={()=>configure({recipe:undefined})}>{t('useAuto')}</button>
          :r && <button onClick={()=>configure({recipe:r.id})}>{t('pin')}</button>}
      </div>
      <p className="my-1">{r?.name??(supplied.size?t('insufficientMatchingIngredients'):t('connectInputLines'))}</p>
      {!!waiting?.length && <p className="text-orange-300">{t('waitingFor')} {waiting.map(id=>items[id].name).join(', ')}</p>}
      {compatible.length>0 && (compatible.length>1 || pinned) &&
        <label>{t('compatibleRecipes')} {compatible.length}
          <select className="w-full bg-zinc-800 border border-white/20 mt-1 p-1.5" value={compatible.some(c=>c.id===r?.id)?r.id:''}
            onChange={e=>configure({recipe:e.target.value})}>
            <option value="" disabled>{t('selectAndPin')}</option>
            {compatible.map(c=><option key={c.id} value={c.id}>{c.name} · {c.craftingTime} {t('s')}</option>)}
          </select>
        </label>}
      {pinned && !compatible.includes(r) && <p className="text-orange-300">{t('checkTheInputMix')}</p>}
    </div>}
    {missing && <div role="status" className="mb-3 border-l-2 border-sky-400 bg-black/25 p-2 text-xs">
      <strong className="flex items-center gap-2 text-rose-300"><DropletOff size={16} className="text-sky-400"/>{fluidWarning(missing.every(input=>input.connected))}</strong>
      {missing.map(input=><p className="mt-1" key={input.item}>{fluidDetail(input)}</p>)}
    </div>}
    {stats.mixed.has(selected)&&<p className="text-rose-300 mb-2">{t('mixedResourcesConnectASingleResource')}</p>}
    {!core && !source && stats.nodeIssues[selected]?.map((issue,i)=>
      issue.kind==='capacity' ?
        <p key={i} className="text-orange-300 mb-2">{t('backpressure')} {items[issue.item].name}<br/>
          {describeLimits(issue.limits,links[issue.edge].from.mode)} · {format(stats.constraints[issue.edge].max)} {t('unitsMin')}
          {' '}[{links[issue.edge].from.id} → {links[issue.edge].to.id}]
        </p>
        : <p key={i} className="text-rose-300 mb-2">{issue.kind==='missingOutput'
          ? t('noOutlet') : load>0 ? t('outletRestricted') : t('outputBlocked')} · {items[issue.item].name}</p>)}
    {depot!==undefined&&<p>{t('depotPort')} {format(depot)} {t('unitsMin')}</p>}
    {f.capacity&&<p>{t('maximumSupply')} {f.capacity} {t('unitsMin')}</p>}
    {f.pipeDepot && <div className="recipe-mode">
      {peer ? <>
        <strong className="text-teal-300">{machines[buildings.get(peer)!.kind].name} [{peer}] · {format(pipeDistance(buildings,selected,peer))} {t('metres')}</strong>
        <p>{format(stats.drawn[selected]??0)} / {format(f.pipeDepot*tech.pipe)} {t('unitsMin')}</p>
        <button onClick={()=>unpairPipe(selected)}>{t('pipeUnlink')}</button>
      </> : <strong className="text-amber-300">{t('pipeUnpaired')}</strong>}
      <p className="text-zinc-400 mt-1">{t('pipePairHint')}</p>
    </div>}
    {links.map((l,i)=>(port?i===portLine:l.from.id===selected||l.to.id===selected)&&
      <button key={i} onClick={()=>selectLine(l)}>{l.from.mode==='pipe'?t('pipe'):t('belt')} · {core&&l.from.id===selected?outletName(l.from):l.from.id||t('noSourceLabel')} → {core&&l.to.id===selected?outletName(l.to):l.to.id||t('deadEndLabel')} · {format(stats.flow[i])}/{format(stats.constraints[i].max)}
        {stats.constraints[i].bottleneck&&<span className="text-rose-300">{t('bottleneck')} {describeLimits(stats.constraints[i].reasons,l.from.mode)}</span>}
        {stats.constraints[i].mixed&&<span className="text-rose-300">{t('mixedResourcesLabel')}</span>}
      </button>)}
    {r && <>
      <h3>{r.name}</h3>
      <h3>{t('cycle')} {r.craftingTime} {t('sLabel')} {format(r.cyclesPerMinute)} {t('cyclesMin')}</h3>
      {t('load')} {format(load*(r.facilitiesPerRun??1)*100)}%
      {r.gasEnv && <p>{t('requiresGasEnvironment')}{gasName(r.gasEnv)}</p>}
      {r.environment && <p>{t('gasEnvironmentLabel')}{gasName(r.environment)} · 13×13</p>}
      {r.facilitiesPerRun && <p>{t('buildingsPerCycle')} {r.facilitiesPerRun}</p>}
      {r.powerGeneration && <p>{t('generationLabel')} {format(r.powerGeneration*load)} / {r.powerGeneration} {t('kw')}</p>}
      <Flows title={t('input')} flows={r.inputs} load={load} actual={r.projector?rates?.inputs:undefined}/>
      {f.sustain && <p>{t('catalyst')} <Item id={f.sustain.itemId}/> · {format(f.sustain.ratePerMinute*load)} / {f.sustain.ratePerMinute} {t('unitsMin')}</p>}
      <Flows title={t('output')} flows={r.outputs} load={load} actual={r.projector?rates?.outputs:undefined}/>
    </>}
    {(picker || !!f.recipes.length) && <>
      <h3>{picker?t('resource'):t('recipes')} · {picker?options.length:recipes.length}</h3>
      <input type="search" value={query} onChange={e=>search(e.target.value)}
        placeholder={t('searchByNameOrId')} className="w-full p-2 mb-2 bg-black/40 border border-white/15"/>
      {picker?<button onClick={()=>configure({resource:undefined})}>{port?t('restoreDefaultResource'):t('unassigned')}</button>
        :<p className="text-xs mb-2 text-zinc-400">{t('manualSelectionKeepsTheRecipePinned')}</p>}
      {picker ? options.map(i=><button key={i.id} title={i.id} aria-pressed={resource===i.id}
        onClick={()=>configure({resource:i.id})}><Item id={i.id}/></button>) :
        recipes.map(recipe=><button key={recipe.id} title={recipe.id} aria-pressed={r?.id===recipe.id}
          onClick={()=>configure({recipe:recipe.id})}>
          <strong>{recipe.name} · {recipe.craftingTime} {t('s')}</strong>
          <span className="flex flex-wrap gap-1 items-center">
            {recipe.inputs.map((m,i)=><Icon key={i} asset={items[m.itemId]} size={30}/>)}
            →
            {recipe.outputs.length ? recipe.outputs.map((m,i)=><Icon key={i} asset={items[m.itemId]} size={30}/>) : t('consumed')}
          </span>
          <small>{recipe.inputs.map(m=>items[m.itemId].name).join(' + ')} → {recipe.outputs.map(m=>items[m.itemId].name).join(' + ') || t('consumed')}</small>
        </button>)}
    </>}
    {!core && <p className="text-xs text-zinc-400 mt-4">{f.pipeDepot?t('pipeRotate'):t('rotationDisconnectsAttachedLines')} {isGridIndependent(b.kind)
      ? t('noPowerOrPylonRequired') : <>{t('aPylonCovers')} 12×12 {t('cellsToTheBuildingCenter')}</>}</p>}
  </aside>
}
