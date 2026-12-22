import { Planning } from './Planning'
import { toggleLayer, transportPreset } from '../store'
import { language, t } from '../i18n'
import { useRef, useState } from 'react'
import { ChevronDown, SlidersHorizontal, Scan, Cpu, X } from 'lucide-react'
import { customize, selectLocation, selectStage, settings, useEditor } from '../store'
import { locations, locationIds, type LocationId } from '../plot'
import { describeLimits, fields, stageNames, type Stage } from '../technology'
import { format } from '../simulation'
import { isLine } from '../network'
import { items } from '../data/database'

function NumberField({value,max,allowZero=false,onEdit}:{value:number;max?:number;allowZero?:boolean;onEdit:(n:number)=>void}) {
  const [text,setText]=useState<string>()
  return <input type="number" step="any" min={allowZero?0:0.001} max={max} value={text??value}
    className="w-16 border border-white/15 bg-black/40 px-1.5 py-1 text-right tabular-nums text-white"
    onChange={e=>{
      setText(e.target.value)
      if(e.target.validity.valid && e.target.value!=='') onEdit(e.target.valueAsNumber)
    }}
    onBlur={()=>setText(undefined)}
    onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur()}}/>
}

export function LocationPicker() {
  const {location,plot}=useEditor()
  return <label className="hud-select plot">
    <Scan size={19}/><span><small>{t('locationBase')} {plot? '· '+plot+'×'+plot:''}</small>
      <b title={locations[location].name}>{locations[location].name}</b></span><ChevronDown size={14}/>
    <select value={location} name="plot" aria-label={t('locationBase')}
      onChange={e=>{selectLocation(e.currentTarget.value as LocationId);e.currentTarget.blur()}}>
      {locationIds.map(id=>{
        const {name,size}=locations[id]
        return <option key={id} value={id}>{name} · {size?size+'×'+size:t('unbounded')}</option>
      })}
    </select>
  </label>
}

export function Technology() {
  const {stage,tech,stats,layers}=useEditor()
  const ru=language==='ru'
  const labels=ru?['Электросеть','Газ','Проекции','Конвейеры','Трубы','Загрузка линий','Выпуск','Движение']:['Power','Gas','Projections','Belts','Pipes','Line use','Output','Motion']
  const settingsPanel=useRef<HTMLDivElement>(null)
  const saturated=stats.constraints.filter(c=>c.saturated&&c.binding.some(k=>k!=='limit'&&k!=='tier')).length
  const bottlenecks=stats.constraints.filter(c=>c.bottleneck).length
  const disconnected=Object.values(stats.nodeIssues).filter(list=>list.some(i=>i.kind==='missingOutput')).length
  return <>
    <label className="hud-select stage">
      <Cpu size={18}/><span><small>{t('aicStage')}</small>
      <b>{stageNames[stage].split(' (')[0]}</b></span><ChevronDown size={14}/>
      <select name="stage" aria-label={t('aicStage')} value={stage}
        onChange={e=>{
          selectStage(e.target.value as Stage)
          e.currentTarget.blur()
          if(e.target.value==='custom') settingsPanel.current?.showPopover()
        }}>
        {Object.entries(stageNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    <button className="settings-btn" aria-label={t('configureTechnology')} title={t('configureTechnology')} popoverTarget="technology"><SlidersHorizontal size={17}/></button>
    <div id="technology" ref={settingsPanel} className="hud-panel" popover="auto">
      <h3>{t('aicTechnology')}<button aria-label={t('closeSettings')} popoverTarget="technology"><X size={16}/></button></h3>
      <Planning/>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {(Object.keys(fields) as (keyof typeof fields)[]).map(k=>
          <label key={k} className="flex items-center justify-between gap-1">{fields[k]}
            <NumberField value={tech[k]} allowZero={k==='pac'||k==='subPac'} onEdit={v=>customize(k,v)}/>
          </label>)}
      </div>
    <p className="text-zinc-400">{t('depotInputLabel')} {tech.depotIn} {t('outputLabel')} {tech.depotOut} {t('unitsMinPerPort')}</p>
    <button className="my-2 text-amber-300" onClick={transportPreset}>{ru?'Транспорт Endfield Calc · ленты 30, трубы 120':'Endfield Calc · belts 30, pipes 120'}</button>
    <h3>{ru?'Слои карты':'Map layers'}</h3>
    <div className="grid grid-cols-2 gap-1">
      {(Object.keys(layers) as (keyof typeof layers)[]).map((k,i)=><label key={k} className="flex items-center gap-2">
        <input type="checkbox" className="accent-amber-400" checked={layers[k]} onChange={()=>toggleLayer(k)}/>{k==='pairs'?t('pipePairLayer'):labels[i]}
      </label>)}
    </div>
    {stats.approximate&&<p className="text-rose-300">{t('flowCalculationDidNotConvergeShowing')}</p>}
    {!!saturated&&<p className="text-amber-300">{t('linesAtStageLimit')} {saturated}</p>}
    {!!bottlenecks&&<p className="text-rose-300">{t('capacityBottlenecks')} {bottlenecks}</p>}
    {!!disconnected&&<p className="text-rose-300">{t('machinesWithoutAnOutlet')} {disconnected}</p>}
    {!!stats.mixed.size&&<p className="text-rose-300">{t('mixedResourcesDetail')} {[...stats.mixed].join(' · ')}</p>}
    </div>
  </>
}

export function LinePanel() {
  const {tool,line,lineCell,hint,start,links,stats,draft,tech,stage}=useEditor()
  const mode=line?.from.mode??tool
  if(!isLine(mode)) return null
  const i=line?links.indexOf(line):-1
  const {tier,limit}=line??draft
  const cap=tech[mode]
  const fixedBelt=mode==='belt' && stage!=='custom'
  const constraint=stats.constraints[i]
  return <section className="line-panel fixed right-4 bg-zinc-900 p-3 border border-white/20 text-xs">
    {line && <p className="mb-2 text-amber-300">{lineCell?t('deleteRemoveCell'):t('entireBranchSelectedDeleteOrRight')}</p>}
    <p className="mb-2">{line? (t('flow')+' ')+format(stats.flow[i])+' / '+format(constraint.max)+(' '+t('lineUnits')):hint||(start?t('leftClickAnInputSegmentStart'):t('leftClickAnOutputOrLine'))}</p>
    {lineCell && <p className="mb-2 text-zinc-400">{t('doubleClickSelectEntireBranch')}</p>}
    {line && !line.from.id && <p className="mb-2 text-amber-300">{t('extendTheLineToTheHollow')}</p>}
    {line?.reserve && <p className="mb-2 text-amber-300">{t('spareLineExtendToAnInput')}</p>}
    {line && !line.reserve && !line.to.id && <p className="mb-2 text-amber-300">{t('deadEndExtendFromTheLast')}</p>}
    {constraint?.item && (Object.keys(stats.streams[i].received).length>1 || constraint.converted
      ? <div className="mb-2 max-w-72"><b>{language==='ru'?'Средний поток на выходе':'Expected output'}</b>
          {Object.entries(stats.streams[i].received).map(([id,value])=>
            <p key={id} className="flex justify-between gap-2"><span>{items[id].name}</span>{format(value)} {t('unitsMin')}</p>)}
        </div>
      : <p className="mb-2">{items[constraint.item].name}</p>)}
    {constraint?.mixed&&<p className="mb-2 max-w-80 text-rose-300">{t('mixedResourcesDetail')} {constraint.materials.map(k=>items[k].name).join(' + ')}</p>}
    {constraint?.bottleneck&&<p className="mb-2 text-rose-300">{t('capacityBottleneck')}<br/>
      {describeLimits(constraint.reasons,mode)} · {format(constraint.max)} {t('unitsMin')}</p>}
    <label>{t('tier')} <select value={tier??'auto'} className="bg-zinc-800 py-1"
      onChange={e=>settings({tier:e.target.value==='auto'?undefined:+e.target.value as 30|60|120,limit})}>
      <option value="auto">{t('auto')} {cap}</option>
      <option value="30">I · 30</option>
      <option value="60" disabled={fixedBelt}>II · 60</option>
      <option value="120" disabled={fixedBelt}>{t('iiiWuling120')}</option>
    </select></label>
    <label>　{t('limit')} <NumberField key={mode+i} max={fixedBelt?cap:undefined}
      value={fixedBelt?Math.min(limit??cap,cap):limit??Math.min(tier??cap,cap)} onEdit={v=>settings({tier,limit:v})}/> {t('lineUnits')}</label>
    <div className="mt-2 flex items-center justify-between gap-3 text-zinc-400">
      {tier===undefined&&limit===undefined?t('preset'):t('manualSettings')}
      <button className="min-w-0 h-auto px-2 py-1 text-amber-400" disabled={tier===undefined&&limit===undefined}
        onClick={()=>settings({})}>{t('resetToAuto')}</button>
    </div>
    {constraint&&<div className="mt-2 border-t border-white/10 pt-2">
      {Object.entries(constraint.limits).map(([key,value])=>
        <p key={key} className={'flex justify-between '+(value===constraint.max?'text-amber-300':'text-zinc-400')}>
          <span>{describeLimits([key as keyof typeof constraint.limits],mode)}</span><span>{format(value)} {t('unitsMin')}</span>
        </p>)}
    </div>}
  </section>
}
