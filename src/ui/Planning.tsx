import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { language } from '../i18n'
import { setRules, useEditor } from '../store'
import { defaults, limits, nodes, research } from '../engine/region'
import { plan, type Goal } from '../engine/planner'
import { area } from '../engine/metrics'
import { planError, RecipeComparison } from './RecipeComparison'
import { items, machines, recipes, resources } from '../data/database'
import { format } from '../simulation'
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
  const [opened,setOpened]=useState(false)
  const [reserved,setReserved]=useState<Goal[]>([])
  const [extra,setExtra]=useState('')
  const valid=rate!==''&&Number.isFinite(+rate)&&+rate>=0&&reserved.every(g=>g.rate>0&&Number.isFinite(g.rate))
  const result=useMemo(()=>opened&&show&&valid?plan(target,+rate,stats.rules??rules,tech,power,{reserved}):null,[opened,show,valid,target,rate,rules,stats.rules,tech,power,reserved])
  const {used,free}=useMemo(()=>area({buildings,links},plot),[buildings,links,plot])
  const options=resources.filter(i=>targets.has(i.id)).sort((a,b)=>a.name.localeCompare(b.name,language))
  const spare=options.find(i=>i.id!==target&&!reserved.some(g=>g.item===i.id))
  const amend=(n:number,change:Partial<Goal>)=>setReserved(reserved.map((g,i)=>i===n?{...g,...change}:g))
  const valley=rules.domain==='domain_1'
  const cap=limits(rules).max
  const expanded=new Set<string>()
  return <>
    <button className="planning-open" popoverTarget="planning">{ru?'Планировщик и исследования':'Planner and research'} ↗</button>
    <div popover="auto" id="planning" className="hud-panel" onToggle={e=>{
      if(e.target===e.currentTarget) setOpened(e.newState==='open')
    }}>
      <h3>{ru?'План производства':'Production plan'}<button popoverTarget="planning" aria-label="Close"><X size={16}/></button></h3>
      <p>{ru?'Занято клеток':'Cells used'}　{used}{!!plot&&' / '+plot*plot+' · '+format(100*used/(plot*plot))+'%'} · {ru?'Свободно':'Free'} {free??'∞'}</p>
      <select aria-label={ru?'Основной продукт':'Primary product'} value={target} onChange={e=>setTarget(e.target.value)}>
        {options.map(i=><option disabled={reserved.some(g=>g.item===i.id)} key={i.id} value={i.id}>{i.name}</option>)}
      </select>
      <label>{ru?'Цель в минуту · 0 для максимума':'Target per minute · 0 for maximum'}<input type="number" min="0" value={rate} onChange={e=>setRate(e.target.value)}/></label>
      <label><input type="checkbox" checked={power} onChange={()=>setPower(!power)}/>{ru?'Минимизировать мощность вместо числа зданий':'Minimize power instead of machines'}</label>
      {!!reserved.length&&<small>{ru?'Сначала резервируем указанный выпуск для дополнительных целей. Основная цель использует остаток.':'Reserve extra targets first. The primary target uses the remaining budget.'}</small>}
      {reserved.map((g,n)=><div className="plan-goal" key={n}>
        <select aria-label={ru?'Дополнительный продукт':'Additional product'} value={g.item} onChange={e=>amend(n,{item:e.target.value})}>
          {options.map(i=><option key={i.id} value={i.id} disabled={i.id===target||reserved.some((v,j)=>j!==n&&v.item===i.id)}>{i.name}</option>)}
        </select>
        <input aria-label={items[g.item].name} type="number" min="0" step="any" value={Number.isFinite(g.rate)?g.rate:''} onChange={e=>amend(n,{rate:e.target.valueAsNumber})}/>/min
        <button aria-label={ru?'Удалить цель':'Remove target'} onClick={()=>setReserved(reserved.filter((_,i)=>i!==n))}><X size={15}/></button>
      </div>)}
      <button className="plan-add" disabled={!spare} onClick={()=>spare&&setReserved([...reserved,{item:spare.id,rate:1}])}>+ {ru?'Дополнительная цель':'Additional target'}</button>
      {!valid&&<p role="alert">{ru?'Основная цель от 0, дополнительные строго больше 0.':'Use zero or more for the primary target and positive extra targets.'}</p>}
      <button className="planning-open" disabled={!valid&&!show} onClick={()=>setShow(!show)}>{show?(ru?'Свернуть':'Collapse'):(ru?'Рассчитать':'Calculate')}</button>
      {result && (result.error?<p>{planError(result.error)}</p>:<>
        <h3>{format(result.rate)}/min · {result.kw} kW · {ru?'ленты / трубы':'belts / pipes'}　{result.belt} / {result.pipe}</h3>
        <p className="plan-status">{result.rate+1e-6<+rate?
          (ru?'Цель недостижима в модели. Не хватает ':'Model shortfall ')+format(+rate-result.rate)+'/min':
          (ru?'Теоретически достижимо':'Theoretically feasible')}</p>
        <p>{ru?'Здания':'Buildings'} {result.units} · {ru?'Под оборудование':'Equipment footprint'} {result.equipment} {ru?'кл.':'cells'}</p>
        <label>{ru?'Запас на трассы, опоры и узлы, клеток':'Allowance for routes, pylons and junctions in cells'}
          <input type="number" min="0" step="1" value={extra} placeholder="—" onChange={e=>setExtra(e.target.value)}/>
        </label>
        {extra!==''&&Number.isSafeInteger(+extra)&&+extra>=0&&<p>{ru?'Оценка с запасом':'Area with allowance'} · {result.equipment+(+extra)} {ru?'кл.':'cells'}</p>}
        <small>{ru?'Сумма оснований и вашего запаса. Размещение и питание на карте не проверены.':'Footprints plus your allowance. Placement and power coverage are unverified.'}</small>
        <p>{ru?'Оценка без трассировки и сбыта избытков. Нажмите на продукт, чтобы раскрыть цепочку.':'Estimate excludes routing and surplus disposal. Expand a product to trace its dependencies.'}</p>
        {result.lines.some(l=>l.r?.projector) && <p>{ru
          ?'Кузницы рассчитаны на отдельные поля с возвратом сырья. Выпуск зависит от заполнения всех 25 клеток.'
          :'Separate fields with feed recirculation. Throughput depends on occupancy of all 25 tiles.'}</p>}
        {result.extraEluate>0 && <p>{ru?'Из лишних стоков можно получить элюат':'Extra eluate from spare sewage'} · {format(result.extraEluate)}/min</p>}
        {result.lines.filter(l=>l.r?.environment).map(l=>
          <p key={l.id}>{l.count} × {l.m.name} · {items[l.inputs[0].item].name} {format(l.inputs[0].rate)}/min
            <br/>{ru?'До 4 станков на зону 13×13':'Up to 4 machines per 13×13 zone'}</p>)}
        {[target,...reserved.map(g=>g.item)].map(goal=><div key={goal}>
        {!!reserved.length&&<b>{items[goal].name} · {format(goal===target?result.rate:reserved.find(g=>g.item===goal)!.rate)}/min</b>}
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
        }(goal,[],0)}</div>)}
        {result.surplus.map(([id,q])=><p key={id}>{ru?'Избыток':'Surplus'} · {items[id].name} +{format(q)}/min</p>)}
        <RecipeComparison target={target} rate={+rate||result.rate} rules={stats.rules??rules} tech={tech} power={power} reserved={reserved}/>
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
