import { limits } from '../engine/region'
import { traceItem } from '../store'
import { t, language, setLanguage } from '../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { Globe, Check, Boxes, ChartNoAxesCombined, ChevronLeft, ChevronRight, ChevronsRight, CircuitBoard,
  Droplets, Factory, Hammer, Layers3, MousePointer2, PackageOpen, Pickaxe, RotateCw, ScanLine,
  SquareDashedMousePointer, Trash2, Warehouse, Waypoints, Zap } from 'lucide-react'
import { isLine, outletName } from '../network'
import { Icon } from './Icon'
import { LocationPicker, Technology, LinePanel } from './Technology'
import { choose, remove, rotate, toggleAnalysis, toggleReport, useEditor } from '../store'
import { CopyFactory, Factories } from './Factories'
import { Report } from './Report'
import { Manual } from './Manual'
import { isCore, items, machines } from '../data/database'
import { format } from '../simulation'
import { Inspector } from './Inspector'
import { SelectionBar } from './SelectionBar'
import { About } from './About'
import './hud.css'

export const groups = [
  ['logistics', Waypoints, ['belt','pipe','splitter','merger','bridge']],
  ['resourceGathering', Pickaxe, ['miner_1','miner_2','miner_3','pump_1','pump_2','gas_pump_1']],
  ['depotAccess', Warehouse, ['unloader_1','loader_1','depot_port','depot_section','pipe_inlet','pipe_outlet','pipe_inlet_dual','pipe_outlet_dual']],
  ['productionI', Factory, ['furnance_1','grinder_1','winder_1','component_mc_1','shaper_1','filling_powder_mc_1','tools_assebling_mc_1','liquid_cleaner_1']],
  ['productionIi', CircuitBoard, ['seedcollector_1','planter_1','thickener_1','dismantler_1','mix_pool_1','mix_pool_2','liquid_purifier_1','xiranite_oven_1','vaporizer_1','transmuter_1','transmuter_2','gas_reactor_1','magic_spawner_1','magic_spawner_2','magic_balancer_1']],
  ['power', Zap, ['pac','sub_pac','pylon','power_station_1']],
  ['miscellaneous', Boxes, ['wonder_supply_port_1']],
] as const

const tools = [
  ['select', 'select', MousePointer2, 'Escape'],
  ['box', 'boxSelect', SquareDashedMousePointer, 'X'],
  ['belt', 'conveyor', ChevronsRight, 'E'],
  ['pipe','pipe',Droplets, 'Q'],
] as const

function Dock({category,setCategory}:{category:number;setCategory:(n:number)=>void}) {
  const {tool,rotation,selected,buildings,line,lineCell,zoom,tech,group,rules,moving}=useEditor()
  const blocked=rules.enabled?limits(rules).locked:undefined
  const strip=useRef<HTMLDivElement>(null)
  const [scroll,setScroll]=useState({left:false,right:false})
  useLayoutEffect(()=>{
    const el=strip.current!
    el.closest('footer')?.querySelector('.tabs [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
    const check=()=>setScroll({left:el.scrollLeft>1,right:el.scrollWidth-el.scrollLeft-el.clientWidth>1})
    el.scrollLeft=0
    const resize=new ResizeObserver(check)
    resize.observe(el)
    el.addEventListener('scroll',check)
    return ()=>{resize.disconnect();el.removeEventListener('scroll',check)}
  },[category])
  const shift=(d:number)=>strip.current!.scrollBy({left:d*strip.current!.clientWidth*.8,behavior:'smooth'})
  const selectedKind=buildings.get(selected)?.kind
  const angle=moving?.building.rotation??buildings.get(selected)?.rotation??rotation
  const current=moving?machines[moving.building.kind]:machines[tool]??machines[selectedKind??'']
  const canDelete=selected || line || group?.mode==='selected'
  return <footer className="dock">
    <div className="dock-status">
      <span><Hammer size={14}/>{current?.name??(tool==='box'?t('boxSelection'):tool==='erase'?t('deleteMode'):tool==='pipe'?t('layPipes'):tool==='belt'?t('layConveyors'):t('build'))}</span>
      <span className="instructions">{line && !lineCell?t('deleteRmbRemoveBranch')
        :tool==='box'?(group && group.mode!=='selected'?t('lmbPlaceBlock'):t('lmbSelectOrDragCtrlC'))
        :tool==='select'?t('rmbRemoveCellOrBuildingDouble')
        :tool==='erase'?t('lmbRmbRemoveCellOrBuilding')
        :t('lmbPlaceRmbRemove')}　 {t('mmbRmbPanEscCancel')}</span>
      <span><Layers3 size={14}/>{Math.round(zoom*100)}%　{angle}°</span>
    </div>
    <div className="dock-tabs">
      <nav className="tabs" aria-label={t('buildingCategories')}>
        {groups.map(([name,Symbol],i)=><button key={name} data-category={i} aria-pressed={i===category}
          onClick={()=>{
            setCategory(i)
            if(machines[tool] && category!==i) choose('select')
          }}><Symbol size={17}/>{t(name)}</button>)}
      </nav>
      <SelectionBar/>
    </div>
    <div className="dock-body">
      <nav className="quick" aria-label={t('tools')}>
        {tools.map(([id,label,Symbol,shortcut])=><button key={id} data-tool={id} aria-pressed={tool===id}
          title={id==='box'?t('massSelection')+' · X':t(label)} aria-keyshortcuts={shortcut} onClick={()=>choose(id)}>
          <Symbol size={23}/>{t(label)}<kbd>{shortcut==='Escape'?'ESC':shortcut}</kbd>
        </button>)}
        <button aria-keyshortcuts="R" onClick={rotate} disabled={!moving && (!!line||isLine(tool)||tool==='erase'||(tool==='select'&&!selected)||(tool==='box'&&!group))}>
          <RotateCw size={22}/>{t('rotateLabel')}<kbd>R</kbd>
        </button>
        <button data-tool="erase" aria-pressed={tool==='erase'} aria-keyshortcuts="Delete"
          title={canDelete?t('deleteSelection'):t('deleteModeEscToExit')}
          onClick={()=>canDelete?remove():choose(tool==='erase'?'select':'erase')}><Trash2 size={21}/>{t('deleteMode')}<kbd>{t('deleteShortcut')}</kbd></button>
      </nav>
      <div className="catalog">
        <div ref={strip} className="cards" onWheel={e=>{
          if(Math.abs(e.deltaY)>Math.abs(e.deltaX)) e.currentTarget.scrollLeft+=e.deltaY
        }}>
          {groups[category][2].map(id=>{
            if(isLine(id)) {
              const [,label,Symbol,shortcut]=tools.find(([tool])=>tool===id)!
              return <button key={id} data-tool={id} aria-pressed={tool===id} onClick={()=>choose(id)}>
                <small>{shortcut}</small><Symbol size={44} color={id==='pipe'?'#38bdf8':'#fbbf24'}/><span>{t(label)}</span>
              </button>
            }
            const f=machines[id]
            const power=id==='pac'?tech.pac:id==='sub_pac'?tech.subPac:f.powerConsumption
            const spec=f.footprint.width+'×'+f.footprint.depth
            return <button disabled={blocked?.has(id)} className="disabled:opacity-30" key={id} data-tool={id} data-kind={id} data-tier={f.tier}
              title={f.name+' · '+spec+' · '+(isCore(id)?(t('generation')+' '):'')+power+(' '+t('kw'))} aria-pressed={tool===id} onClick={()=>choose(id)}>
              <small>{spec}</small><Icon asset={f} size={66}/><span>{f.name}</span>
            </button>
          })}
        </div>
        {scroll.left && <button className="prev" aria-label={t('previousBuildings')} onClick={()=>shift(-1)}><ChevronLeft/></button>}
        {scroll.right && <button className="next" aria-label={t('nextBuildings')} onClick={()=>shift(1)}><ChevronRight/></button>}
      </div>
    </div>
  </footer>
}

export function Toolbar() {
  const state=useEditor()
  const [category,setCategory]=useState(3)
  const {buildings,selected,stats,analysis,saveError}=state
  const sources=stats.supplies
  const offline=buildings.size-stats.covered.size
  return <>
    {state.trace && <button className="fixed top-20 left-1/2 -translate-x-1/2 z-30 bg-zinc-900 text-amber-300 px-4 py-2" onClick={()=>traceItem('')}>{items[state.trace].name}　×</button>}
    {state.report && <Report/>}
    <header className="hud">
      <div className="brand" aria-label="AIC">
        <svg viewBox="0 0 42 36" width="38" aria-hidden="true">
          <path fill="currentColor" d="M1 34 19 2h7L8 34Zm11 0L28 6l13 28H23l4-7h4l-4-7-8 14Z"/>
        </svg>
        AIC
      </div>
      <Factories/>
      <LocationPicker/>
      <CopyFactory key={state.activeId}/>
      <button className="energy" popoverTarget="supply" data-short={stats.power>0}
        title={t('powerBalanceAndResourceDraw')}>
        <Zap size={21} fill="currentColor"/>
        <span><small>{t('powerBalance')}</small><b>{format(stats.generation)} / {format(stats.demand)} {t('kw')}</b></span>
      </button>
      <div id="supply" popover="auto" className="hud-panel">
        <strong>{t('generationConsumption')} {format(stats.generation)} / {format(stats.demand)} {t('kw')}</strong>
        <p>{buildings.size} {t('objectsOutsidePowerCoverage')} {offline}</p>
        <h3><PackageOpen size={16}/>{t('resourceDrawUnitsMin')}</h3>
        {sources.map(({id,port,item,rate,limit})=><div key={id+(port?outletName(port):'')} className="supply-row">
          <Icon asset={items[item??'']??machines[buildings.get(id)!.kind]}/>
          <span>{items[item??'']?.name??t('input')} {port && outletName(port)} [{id}]</span>
          <b>{format(rate)} / {format(limit)}</b>
        </div>)}
        <p>{t('total')} {format(sources.reduce((sum,s)=>sum+s.rate,0))} {t('unitsMin')}</p>
      </div>
      <Technology/>
      <button className="analysis-btn" aria-pressed={!!analysis} aria-keyshortcuts="Tab" onClick={toggleAnalysis}>
        <ScanLine size={18}/>{t('analysis')}<kbd>Tab</kbd>
      </button>
      <button className="report-btn" aria-keyshortcuts="F10" aria-haspopup="dialog" onClick={toggleReport}>
        <ChartNoAxesCombined size={18}/>{t('reportLabel')}<kbd>F10</kbd>
      </button>
      <About/>
      <button className="language-btn" popoverTarget="languages" aria-label={t('language')} title={t('language')}>
        <Globe size={17}/>{language.toUpperCase()}
      </button>
      <div id="languages" className="hud-panel" popover="auto" role="group" aria-label={t('language')}>
        {(['ru','en'] as const).map(code=><button key={code} lang={code} aria-pressed={language===code}
          popoverTarget="languages" popoverTargetAction="hide" onClick={()=>setLanguage(code)}>
          {code==='ru'?'Русский':'English'}{language===code&&<Check size={16}/>}
        </button>)}
      </div>
    </header>
    {(stats.restricted.size>0||stats.outside>0||stats.depot.missing||stats.depot.disconnected.size>0||state.notice||saveError||stats.power>0||offline>0) && <div className="notices" role="status">
      {stats.restricted.size>0&&<p>{language==='ru'?'Ограничения АПК · отключено':'AIC restrictions · disabled'} {stats.restricted.size}</p>}
      {state.notice&&<p className="core-notice">{state.notice}</p>}
      {stats.outside>0&&<p>{t('objectsOutsideTheArea')} {stats.outside} {t('seeAnalysisTab')}</p>}
      {stats.depot.missing&&<p>{t('wulingPlaceA44Depot')}</p>}
      {stats.depot.disconnected.size>0&&<p>{t('depotDisconnectedLabel')} {stats.depot.disconnected.size}</p>}
      {saveError&&<p>{saveError}</p>}
      {stats.power>0&&<p>{t('equipmentOfflinePowerShortfall')} {format(stats.power)} {t('kw')}</p>}
      {offline>0&&<p>{t('outsidePowerCoverage')} {offline}</p>}
    </div>}
    {analysis?<Manual analysis={analysis}/>:<>
      {selected && <Inspector key={selected+'/'+state.corePort}/>}
      <LinePanel/>
      <Dock category={category} setCategory={setCategory}/>
    </>}
  </>
}
