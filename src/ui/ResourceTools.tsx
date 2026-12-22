import { useMemo, useState } from 'react'
import { items, machines } from '../data/database'
import { liveBelts } from '../engine/belts'
import { historyLog } from '../engine/historyLog'
import { area, forecast, outputPerCell, warehouseFlow } from '../engine/metrics'
import type { resourceReport } from '../engine/report'
import { language } from '../i18n'
import { format } from '../simulation'
import { showMachine, useEditor } from '../store'
import { Icon } from './Icon'
import './resourceTools.css'

type Rows=ReturnType<typeof resourceReport>
function RateHistory({item}:{item:string}) {
  const state=useEditor()
  const ru=language==='ru'
  const [period,setPeriod]=useState(60)
  const [unit,setUnit]=useState(1)
  const [,refresh]=useState(0)
  const current=historyLog.item===item&&historyLog.activeId===state.activeId
  const end=liveBelts.seconds
  const points=current?historyLog.points.filter(p=>p.time>=end-period):[]
  const max=Math.max(...points.flatMap(p=>[p.production,p.usage]))||1
  const labels=ru?['Выпуск','Расход','Баланс']:['Production','Usage','Balance']
  return <section>
    <div className="resource-controls">
      <strong>{ru?'История потоков':'Rate history'}</strong>
      <button onClick={()=>{historyLog.toggle(state,item,end);refresh(n=>n+1)}}>
        {current&&historyLog.recording?(ru?'Пауза':'Pause'):(ru?'Записывать':'Record')}
      </button>
      <select aria-label={ru?'Период':'Period'} value={period} onChange={e=>setPeriod(+e.target.value)}>
        {[60,300,600].map(p=><option key={p} value={p}>{p/60} min</option>)}
      </select>
      <select aria-label={ru?'Единица':'Unit'} value={unit} onChange={e=>setUnit(+e.target.value)}>
        <option value="1">/min</option><option value="60">/h</option>
      </select>
    </div>
    <p>{ru?'Средние скорости модели по времени симуляции. Закройте F10 для записи. В памяти до 601 точки для одного ресурса. Смена записи заменит историю.':
      'Model rates over simulation time. Close F10 to record. Up to 601 samples in memory for one resource. Recording another replaces the series.'}</p>
    {points.length>0&&<>
      <svg viewBox="0 0 640 148" role="img" aria-label={labels.join(', ')}>
        <path stroke="#515862" d="M66 10H628 M66 68H628 M66 126H628"/>
        {[max,0,-max].map((v,i)=><text key={i} x="2" y={14+i*58} fill="#c6ced8" fontSize="11">{format(v*unit)}</text>)}
        {[0,1,2].map(n=><path key={n} stroke={['#70dbb5','#ffbd58','#9ab7fa'][n]} fill="none" strokeWidth="2" strokeDasharray={n===2?'5 3':undefined}
          d={points.map((p,i)=>(p.gap||!i?'M':'L')+(628-562*(end-p.time)/period)+' '+(68-58*[p.production,p.usage,p.production-p.usage][n]/max)+'h.1').join(' ')}/>)}
        <text x="66" y="144" fill="#c6ced8" fontSize="11">−{period} s</text>
        <text x="628" y="144" textAnchor="end" fill="#c6ced8" fontSize="11">0 s</text>
      </svg>
      <div className="resource-controls">{labels.map((v,i)=><span key={v} style={{color:['#70dbb5','#ffbd58','#9ab7fa'][i]}}>{v}</span>)}</div>
    </>}
  </section>
}

function FlowGraph({item,rows,pick}:{item:string;rows:Rows;pick:(id:string)=>void}) {
  const {stats,buildings}=useEditor()
  const ru=language==='ru'
  const [zoom,setZoom]=useState(1)
  const [expanded,setExpanded]=useState(new Set([item]))
  const deficits=new Set(rows.filter(r=>r.balance<0).map(r=>r.item.id))
  const nodes=useMemo(()=>{
    const list=Object.entries(stats.machineRates).map(([id,m])=>({id,...m}))
    for(const s of stats.supplies) if(s.item) list.push({id:s.id,inputs:{},outputs:{[s.item]:s.rate}})
    for(const [id,inputs] of Object.entries(stats.exports)) if(buildings.has(id)) list.push({id,inputs,outputs:{}})
    const filter=[...expanded]
    return list.filter(m=>filter.some(i=>i in m.inputs||i in m.outputs))
  },[buildings,stats,expanded])
  function resources(rates:Record<string,number>) {
    return <div>{Object.entries(rates).map(([id,q])=><button key={id} disabled={item===id}
      className={deficits.has(id)?'short':expanded.has(id)?'active':''} aria-pressed={expanded.has(id)}
      onClick={()=>{const next=new Set(expanded); if(next.has(id)) next.delete(id); else next.add(id); setExpanded(next)}}>
      {id!==item&&(expanded.has(id)?'− ':'+ ')}{items[id].name} · {format(q)}
    </button>)}</div>
  }
  return <section>
    <div className="resource-controls"><strong>{ru?'Граф потоков':'Flow graph'} · /min</strong>
      <button disabled={zoom<=.6} onClick={()=>setZoom(Math.max(.6,zoom-.2))}>−</button>
      <button onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
      <button disabled={zoom>=2} onClick={()=>setZoom(Math.min(2,zoom+.2))}>+</button>
      <button onClick={()=>setExpanded(new Set([item]))}>{ru?'Свернуть ветви':'Collapse branches'}</button>
    </div>
    <p>{ru?'Ресурс раскрывает смежные потоки. Здание открывает карту. Красный цвет означает дефицит при полной нагрузке.':'Select resources to expand flows, or buildings to locate them. Red indicates a deficit at full load.'}</p>
    <div className="flow-scroll">
      <div style={{zoom}}>
        {nodes.map(({id,inputs,outputs},i)=><div className="flow-node" key={id+'-'+i}>
          {resources(inputs)}<span>{Object.keys(inputs).length?'→':''}</span>
          <button onClick={()=>showMachine(id)}>{machines[buildings.get(id)!.kind].name} ↗<br/>{id}</button>
          <span>{Object.keys(outputs).length?'→':''}</span>{resources(outputs)}
        </div>)}
        {!nodes.length&&<p>—</p>}
      </div>
    </div>
    {expanded.size>1&&<div className="resource-controls">{[...expanded].filter(id=>id!==item&&rows.some(r=>r.item.id===id)).map(id=>
      <button key={id} onClick={()=>pick(id)}>◎ {items[id].name}</button>)}</div>}
  </section>
}

export function ResourceTools({rows,back}:{rows:Rows;back:()=>void}) {
  const state=useEditor()
  const {buildings,links,plot,group,stats}=state
  const ru=language==='ru'
  const [id,setId]=useState(()=>rows.find(r=>r.item.id===historyLog.item)?.item.id??rows.find(r=>r.category==='final')?.item.id??rows[0].item.id)
  const [stock,setStock]=useState('')
  const [capacity,setCapacity]=useState('')
  const [unlimited,setUnlimited]=useState(false)
  const select=(value:string)=>{setId(value);setStock('');setCapacity('');setUnlimited(false)}
  const block=group?.mode==='selected'?group.block:null
  const scopes=useMemo(()=>[state,...block?[block]:[]].map(layout=>{
    const {used}=area(layout,plot)
    return {used,...outputPerCell(layout,stats,id,used)}
  }),[buildings,links,block,plot,stats,id])
  const flow=warehouseFlow(stats,id,buildings)
  const estimate=forecast(stock===''?NaN:+stock,unlimited?null:+capacity,flow)
  const messages=ru?{stable:'Запас постоянен',invalid:'Укажите запас и допустимую вместимость',empty:'До исчерпания',full:'До заполнения',unlimited:'Без ограничения вместимости'}:
    {stable:'Stable stock',invalid:'Enter valid stock and capacity',empty:'Time to empty',full:'Time to full',unlimited:'Unlimited capacity'}
  return <div className="resource-tools">
    <div className="resource-controls">
      <button onClick={back}>← {ru?'Все ресурсы':'All resources'}</button>
      <Icon asset={items[id]}/><select aria-label={ru?'Ресурс':'Resource'} value={id} onChange={e=>select(e.target.value)}>
        {rows.map(r=><option key={r.item.id} value={r.item.id}>{r.item.name}</option>)}
      </select>
    </div>
    <div className="resource-grid">
      <section>
        <strong>{ru?'Выпуск станков на клетку':'Machine output per tile'}</strong>
        {scopes.map(({used,rate,density},n)=><p key={n}>{n?(ru?'Выделение':'Selection'):(ru?'Завод':'Factory')} · {format(rate)}/min ÷ {used} = <b>{density===null?'—':format(density)}</b></p>)}
        <p>{ru?'Учитываем занятые клетки в пределах площадки один раз. Для группы выделите рамкой X до открытия отчёта.':'Occupied tiles within the plot count once. Use X to select a group before opening the report.'}</p>
        <strong>{ru?'Склад':'Depot'} · {flow>0?'+':''}{format(flow)}/min</strong>
        <div className="resource-controls">
          <label>{ru?'Запас':'Stock'} <input type="number" min="0" value={stock} onChange={e=>setStock(e.target.value)}/></label>
          {!unlimited&&<label>{ru?'Лимит':'Capacity'} <input type="number" min="0" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label>}
          <label><input type="checkbox" checked={unlimited} onChange={()=>setUnlimited(!unlimited)}/> {ru?'Без лимита':'Unlimited'}</label>
        </div>
        <b>{messages[estimate.status]} {estimate.minutes!==undefined&&'· '+format(estimate.minutes)+' min'}</b>
        <p>{ru?'При постоянном потоке. Учитываются возвраты на склад и выдача из АПК, выгрузчиков и источников песочницы. Насосы исключены.':'Assumes steady flows. Includes returns and withdrawals from cores, unloaders and sandbox sources. Excludes pumps.'}</p>
      </section>
      <RateHistory item={id}/>
    </div>
    <FlowGraph key={id} item={id} rows={rows} pick={select}/>
  </div>
}
