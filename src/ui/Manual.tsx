import { t } from '../i18n'
import { ArrowDownToLine, ArrowUpFromLine, Crosshair, ScanLine, X, Zap } from 'lucide-react'
import { items, machines } from '../data/database'
import type { Analysis } from '../engine/analysis'
import { format } from '../simulation'
import { focusFinding, toggleAnalysis, useEditor } from '../store'
import { Icon } from './Icon'

export function Manual({analysis}:{analysis:Analysis}) {
  const {stats,buildings,links,focus}=useEditor()
  const {efficiency,inputs,outputs,findings}=analysis
  const pct=efficiency===undefined?'—':format(efficiency*100)+'%'
  const energy=[...buildings.values()].reduce((s,b)=>s+machines[b.kind].powerConsumption,0)
  const unavailable=analysis.approximate||stats.power>1e-7
  return <aside id="manual" aria-label={t('manualAndOptimizationPlan')}
    className="fixed top-3 right-3 bottom-3 w-96 max-w-[94vw] flex flex-col bg-[#16191c] border border-white/15 text-xs text-zinc-200 shadow-2xl">
    <div className="flex items-center justify-between gap-2 p-3 border-b border-white/10">
      <h2 className="flex gap-2 items-center text-sm font-bold text-white"><ScanLine className="text-amber-400" size={20}/>{t('manualAndOptimizationPlan')}</h2>
      <button aria-label={t('closeManual')} onClick={toggleAnalysis}><X size={16}/></button>
    </div>
    <div className="px-4 pb-5 overflow-auto tabular-nums">
      <div className="flex items-center gap-3 mt-4">
        <div className="grow">
          <div className="flex items-baseline justify-between">{t('factoryEfficiency')}
            <strong className={'text-2xl '+(efficiency===1?'text-emerald-300':'text-amber-300')}>{pct}</strong>
          </div>
          <div className="mt-1 h-1.5 bg-zinc-700"><div className={efficiency===1?'h-full bg-emerald-400':'h-full bg-amber-400'} style={{width:100*(efficiency??0)+'%'}}/></div>
        </div>
        <div className="border-l pl-3 border-white/15">{t('consumption')}
          <div className="flex items-center gap-1 mt-1 text-base text-white font-bold"><Zap size={15} className="text-amber-400"/>{format(stats.demand)} {t('kw')}</div>
        </div>
      </div>
      <p className="text-zinc-400 mt-2">{efficiency===undefined?t('addProductionUnitsToCalculateEfficiency'):t('efficiencyIsTheAverageLoadOf')}</p>
      {energy!==stats.demand&&<p>{t('allBuildingsRequire')} {format(energy)} {t('kwLabel')}</p>}
      <p className={stats.power>0?'text-rose-300':'text-zinc-400'}>{t('generation')} {format(stats.generation)} {t('kw')}{stats.power>0?(' '+t('shortfall')+' ')+format(stats.power)+(' '+t('kw')):''}</p>
      <h3><ArrowDownToLine size={16}/>{t('inputRequirements')} <small>{t('unitsMin')}</small></h3>
      {inputs.map(({id,kind,item,rate})=><div key={id+kind} className="flex items-center gap-2 py-1">
        <Icon asset={items[item??'']??machines[buildings.get(id)!.kind]} size={28}/>
        <div className="grow">{items[item??'']?.name??t('unassignedLabel')}<div className="text-zinc-400 text-[11px]">{kind} [{id}]</div></div>
        <b>{format(rate)}</b>
      </div>)}
      {!inputs.length&&<p className="text-zinc-400">{t('noRawMaterialInputs')}</p>}
      <h3><ArrowUpFromLine size={16}/>{t('netOutputAndWaste')} <small>{t('unitsMin')}</small></h3>
      {outputs.length>0?<div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-2">
        <span className="text-zinc-400">{t('resource')}</span><span>{t('actual')}</span><span className="text-emerald-300">{t('max')}</span>
        {outputs.map(({item,rate,max,waste,disposed})=><div className="contents" key={item+disposed}>
          <div className="flex items-center gap-2"><Icon asset={items[item]} size={26}/>
            <div>{items[item].name}{waste&&<div className="text-amber-200 text-[11px]">{disposed?t('disposed'):t('byproduct')}</div>}</div>
          </div>
          <b className="text-right">{format(rate)}</b>
          <b className="text-right text-emerald-300">{unavailable?'—':format(max)}</b>
        </div>)}
      </div>:<p className="text-zinc-400">{t('noNetOutputOrDisposal')}</p>}
      {unavailable?<p className="mt-2 text-rose-300">{analysis.approximate?t('balanceDidNotConvergeForecastUnavailable'):t('restorePowerToCalculateTheForecast')}</p>:
        <details className="mt-3 text-zinc-400 leading-relaxed">
          <summary className="cursor-pointer hover:text-white">{t('howTheTheoreticalMaximumIsCalculated')}</summary>
          <p>{t('thePlanMaximizesMachineLoadsIdentifies')}</p>
          <p className="mt-1">{t('connectionsStayInPlaceInClosed')}</p>
        </details>}
      <h3><Crosshair size={16}/>{t('efficiencyPlan')} <small>{findings.length}</small></h3>
      <div className="flex gap-3 mb-3 text-zinc-300">
        <span className="border-b-2 border-dashed border-amber-400">{t('duplicateLabel')}</span>
        <span className="border-b-2 border-dashed border-sky-400">{t('removeToSaveResources')}</span>
      </div>
      {!findings.length&&<p>{buildings.size?t('noBottlenecksFound'):t('placeBuildingsOnTheLayout')}</p>}
      {findings.map((issue,i)=>{
        const {target,label,text,item,critical,action}=issue
        const b=buildings.get(target), link=links[Number(target.split(':')[1])]
        const asset=items[item??'']??(b&&machines[b.kind])
        const color=action==='remove'?'text-sky-300':critical?'text-rose-300':'text-amber-300'
        return <button key={i} className={'flex-row items-start justify-start gap-2 '+(focus?.target===target&&focus.text===text?'ring-1 ring-amber-400':'')}
          onClick={()=>focusFinding(issue)}>
          {asset?<Icon asset={asset} size={26}/>:<Crosshair size={20}/>}
          <span>
            <strong className={color}>{label}</strong>
            <span className="block my-1">{text}</span>
            <span className="text-zinc-400">{b?machines[b.kind].name+' ['+target+']':(link.from.id||'['+link.from.x+','+link.from.y+']')+' → '+(link.to.id||'['+link.to.x+','+link.to.y+']')}</span>
          </span>
        </button>
      })}
    </div>
  </aside>
}
