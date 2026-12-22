import { factoryName } from '../blueprint'
import { language, t } from '../i18n'
import { ResourceTools } from './ResourceTools'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownWideNarrow, ChartNoAxesCombined, Search, X } from 'lucide-react'
import { categories, resourceReport } from '../engine/report'
import { format } from '../simulation'
import { traceItem, toggleReport, useEditor } from '../store'
import { Icon } from './Icon'
import './report.css'

type Row=ReturnType<typeof resourceReport>[number]

function Balance({row}:{row:Row}) {
  const {production,usage}=row.theoretical
  const share=Math.max(usage,production)?Math.min(usage,production)/Math.max(usage,production):0
  const surplus=row.balance>0
  return <div className="balance" data-sign={Math.sign(row.balance)}>
    <div><span>{surplus?t('surplus'):row.balance<0?t('deficit'):t('balance')}</span>
      <b>{surplus?'+':''}{format(row.balance)} {t('min')}</b>
    </div>
    <div className="meter" aria-hidden>
      <div style={{width:share*100+'%'}}/>
      {surplus && <svg preserveAspectRatio="none" viewBox="0 0 160 14" style={{width:(1-share)*100+'%'}}>
        <path d="M0 7 Q10 -3 20 7 T40 7 T60 7 T80 7 T100 7 T120 7 T140 7 T160 7 V14 H0Z"/>
      </svg>}
    </div>
  </div>
}

function Rates({values,deficit=false}:{values:Row['current'];deficit?:boolean}) {
  return <div className="rates" data-deficit={deficit}>
    <div>{t('production')} <b>{format(values.production)} {t('min')}</b></div>
    <div>{t('usage')} <b>{format(values.usage)} {t('min')}</b></div>
  </div>
}

export function Report() {
  const dialog=useRef<HTMLDialogElement>(null)
  const {buildings,stats,factories,activeId}=useEditor()
  const rows=useMemo(()=>resourceReport(buildings,stats),[buildings,stats])
  const [query,setQuery]=useState('')
  const [tools,setTools]=useState(false)
  const [filter,setFilter]=useState('all')
  const [sort,setSort]=useState('default')
  const normalize=(text:string)=>text.trim().toLowerCase().replaceAll('ё','е')
  const visible=rows.filter(r=>normalize(r.item.name).includes(normalize(query)) &&
    (filter==='all' || filter===r.category || (filter==='deficit' && r.balance<0)))
  if(sort==='production' || sort==='usage') visible.sort((a,b)=>b.current[sort]-a.current[sort])
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={dialog} className="report" aria-labelledby="report-title"
    onCancel={e=>{e.preventDefault();toggleReport()}}>
    <div className="report-title">
      <ChartNoAxesCombined size={30}/>
      <div>
        <div className="report-kicker">AIC　/　{factoryName(factories.find(f=>f.id===activeId)!)}</div>
        <h2 id="report-title"><span>//</span> {t('report')} <kbd className="text-sm text-zinc-400">F10</kbd></h2>
      </div>
      <div className="stripes flex-1 h-3"/>
      <button onClick={toggleReport} aria-label={t('closeReport')}><kbd>Esc</kbd><X size={20}/></button>
    </div>
    {tools&&rows.length?<ResourceTools rows={rows} back={()=>setTools(false)}/>:<>
    <div className="report-tools">
      <label><Search size={16}/><input autoFocus type="search" placeholder={t('searchByName')} aria-label={t('searchByName')}
        value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label={t('resourceType')} value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">{t('all')}</option>
        {Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        <option value="deficit">{t('deficitsOnly')}</option>
      </select>
      <label><ArrowDownWideNarrow size={16}/>
        <select aria-label={t('sort')} value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="default">{t('defaultLabel')}</option>
          <option value="production">{t('byProductionVolume')}</option>
          <option value="usage">{t('byConsumption')}</option>
        </select>
      </label>
      <button className="resource-open" disabled={!rows.length} onClick={()=>setTools(true)}>{language==='ru'?'Потоки и склад':'Flows and depot'} ↗</button>
    </div>
    <div className="report-list">
      <div className="report-columns report-head">
        <span>{t('resources')}　{visible.length} / {rows.length}</span><span>{t('balanceAt100')}</span>
        <span>{t('currentFigures')}</span><span>{t('theoreticalFigures')}</span>
      </div>
      {visible.map(row=><article className="report-columns" key={row.item.id}>
        <button className="report-item text-left hover:text-amber-300" onClick={()=>traceItem(row.item.id)}><Icon asset={row.item} size={52}/>
          <div><strong>{row.item.name}</strong><small>{categories[row.category]}</small></div>
        </button>
        <Balance row={row}/>
        <div><h3>{t('currentFigures')}</h3><Rates values={row.current}/>{row.theoretical.production>0&&<small>{format(row.current.production/row.theoretical.production*100)}%</small>}</div>
        <div><h3>{t('theoreticalFigures')}</h3><Rates values={row.theoretical} deficit={row.balance<0}/></div>
      </article>)}
      {!visible.length && <div className="report-empty">{rows.length?t('noMatchesForTheseFilters'):t('assignAnInputResourceOrSelect')}</div>}
    </div>
    <div className="report-note">{t('fullLoadBalanceIncludesRawMaterial')}</div>
    </>}
  </dialog>
}
