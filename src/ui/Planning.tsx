import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { language } from '../i18n'
import { setRules, useEditor } from '../store'
import { defaults, limits, nodes, research } from '../engine/region'
import { plan } from '../engine/planner'
import { items, machines, recipes, resources } from '../data/database'
import { format } from '../simulation'
import { occupiedCells } from '../engine/collision'
import { insidePlot } from '../plot'
import { key } from '../types'
import ruTree from '../../public/locales/ru/aic.json'
import enTree from '../../public/locales/en/aic.json'
import { Icon } from './Icon'
import './planning.css'

const targets=new Set(recipes.flatMap(r=>r.outputs.map(f=>f.itemId)))
export function Planning() {
  const {rules,stats,tech,plot,buildings,links}=useEditor()
  const ru=language==='ru'
  const tree:Record<string,{name:string}>=(ru?ruTree:enTree).nodes
  const [target,setTarget]=useState('item_iron_nugget')
  const [rate,setRate]=useState('30')
  const [power,setPower]=useState(false)
  const [show,setShow]=useState(false)
  const result=useMemo(()=>show?plan(target,Number(rate),stats.rules??rules,tech,power):null,[show,target,rate,rules,stats.rules,tech,power])
  const used=useMemo(()=>new Set([...occupiedCells({buildings,links})].filter(p=>insidePlot(plot,p)).map(key)).size,[buildings,links,plot])
  const valley=rules.domain==='domain_1'
  const cap=limits(rules).max
  const expanded=new Set<string>()
  return <>
    <button className="planning-open" popoverTarget="planning">{ru?'Планировщик и исследования':'Planner and research'} ↗</button>
    <div popover="auto" id="planning" className="hud-panel">
      <h3>{ru?'План производства':'Production plan'}<button popoverTarget="planning" aria-label="Close"><X size={16}/></button></h3>
      <p>{ru?'Занято клеток':'Cells used'}　{used}{!!plot&&' / '+plot*plot+' · '+format(100*used/(plot*plot))+'%'}</p>
      <select value={target} onChange={e=>setTarget(e.target.value)}>
        {resources.filter(i=>targets.has(i.id)).sort((a,b)=>a.name.localeCompare(b.name,language)).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
      </select>
      <label>{ru?'Цель в минуту · 0 для максимума':'Target per minute · 0 for maximum'}<input type="number" min="0" value={rate} onChange={e=>setRate(e.target.value)}/></label>
      <label><input type="checkbox" checked={power} onChange={()=>setPower(!power)}/>{ru?'Минимизировать мощность вместо числа зданий':'Minimize power instead of machines'}</label>
      <button className="planning-open" disabled={rate===''||Number(rate)<0} onClick={()=>setShow(!show)}>{show?(ru?'Свернуть':'Collapse'):(ru?'Рассчитать':'Calculate')}</button>
      {result && ('error' in result?<p>{result.error==='unbounded'?(ru?'Нет верхней границы. Укажите цель.':'Unbounded. Set a target.'):(ru?'Нет доступной цепочки':'No feasible route')}</p>:<>
        <h3>{format(result.rate)}/min · {result.kw} kW · {ru?'ленты / трубы':'belts / pipes'}　{result.belt} / {result.pipe}</h3>
        <p>{ru?'Оценка без трассировки и сбыта избытков. Нажмите на продукт, чтобы раскрыть цепочку.':'Estimate excludes routing and surplus disposal. Expand a product to trace its dependencies.'}</p>
        {result.lines.some(l=>l.r?.projector) && <p>{ru
          ?'Кузницы рассчитаны на отдельные поля с возвратом сырья. Выпуск зависит от заполнения всех 25 клеток.'
          :'Separate fields with feed recirculation. Throughput depends on occupancy of all 25 tiles.'}</p>}
        {result.extraEluate>0 && <p>{ru?'Из лишних стоков можно получить элюат':'Extra eluate from spare sewage'} · {format(result.extraEluate)}/min</p>}
        {result.lines.filter(l=>l.r?.environment).map(l=>
          <p key={l.id}>{l.count} × {l.m.name} · {items[l.inputs[0].item].name} {format(l.inputs[0].rate)}/min
            <br/>{ru?'До 4 станков на зону 13×13':'Up to 4 machines per 13×13 zone'}</p>)}
        {function branch(id:string,seen:string[],depth:number):React.ReactNode {
          if(depth>12||seen.includes(id)) return <small>↩ {items[id].name}</small>
          if(expanded.has(id)) return <small>↩ {items[id].name}</small>
          expanded.add(id)
          return result.lines.filter(l=>l.outputs.some(f=>f.item===id)).map(l=>
            <details key={l.id} open={depth===0}>
              <summary>{items[id].name} · {format(l.outputs.find(f=>f.item===id)!.rate)}/min</summary>
              <p>{l.count} × {l.m.name} · {l.r?.name}</p>
              {l.inputs.map((f,i)=><div key={i}>{format(f.rate)}/min → {items[f.item].name}{branch(f.item,[...seen,id],depth+1)}</div>)}
            </details>)
        }(target,[],0)}
      </>)}
      {plot>0&&<>
        <h3>{valley?(ru?'Долина IV':'Valley IV'):(ru?'Улин':'Wuling')}</h3>
        <label><input type="checkbox" checked={rules.enabled} onChange={()=>setRules({...rules,enabled:!rules.enabled})}/>{ru?'Учитывать исследования и лимиты':'Apply research and limits'}</label>
        {rules.enabled&&<>
          <p>{ru?'Общий расход до этой локации включительно / лимит в минуту. Приоритет по порядку локаций.':'Total draw through this location / cap per minute. Priority follows location order.'}</p>
          {Object.entries(rules.caps).map(([id,max])=>{
            const used=stats.supplies.reduce((sum,s)=>sum+(s.item===id?s.rate:0),max-(stats.rules?.caps[id]??max))
            return <label key={id}><Icon asset={items[id]}/>{items[id].name}
              <b className={used>=max?'text-amber-300':''}>{format(used)} /</b>
              <input type="number" min="0" value={max} onChange={e=>{const v=e.target.valueAsNumber
                if(Number.isFinite(v)&&v>=0)setRules({...rules,caps:{...rules.caps,[id]:v}})}}/>
            </label>
          })}
          {!valley&&<>
            <label>{ru?'Узел рафинирования':'Purification node'}
              <select value={rules.gates} onChange={e=>setRules({...rules,gates:Number(e.target.value)})}>
                {[0,1,2,3,4].map(n=><option value={n} key={n}>{Math.min(3,n)} × 120/min{n===4?' + '+items.item_liquid_xiranite_poly.name:''}</option>)}
              </select>
            </label>
            <p>{ru?'Доведите трубы со стоками до бирюзовых стрелок на правом краю.':'End sewage pipes at the turquoise arrows on the right edge.'}</p>
            <p>{items.item_liquid_sewage.name} · {format(stats.sewage)}/min → {items.item_liquid_xiranite_poly.name} · {format(stats.eluate)}/min</p>
            <p>{machines.xiranite_oven_1.name} ≤ {cap.xiranite_oven_1}</p>
          </>}
          <button className="planning-open" onClick={()=>setRules({...defaults(rules.domain),enabled:true})}>{ru?'Открыть всё и сбросить лимиты':'Unlock all and reset caps'}</button>
          <button className="planning-open" onClick={()=>setRules({...rules,unlocked:nodes.filter(n=>n.alreadyUnlocked).map(n=>n.id)})}>{ru?'Начальные исследования':'Starting research'}</button>
          {['tech_group_tundra',...valley?[]:['tech_group_jinlong']].map(group=><details key={group}>
            <summary>{(ru?ruTree:enTree).groups[group as keyof typeof ruTree.groups].name}</summary>
            {nodes.filter(n=>n.groupId===group).reverse().map(n=><label key={n.id}>
              <input type="checkbox" disabled={n.alreadyUnlocked} checked={rules.unlocked.includes(n.id)} onChange={e=>setRules(research(rules,n.id,e.target.checked))}/>
              <span>{tree[n.id]?.name??n.id}<small>{machines[n.action.facilityId]?.name} {n.preNodes.map(id=>' ← '+tree[id]?.name).join('')}</small></span>
            </label>)}
          </details>)}
        </>}
      </>}
    </div>
  </>
}
