import { useMemo, useState } from 'react'
import { items, recipes } from '../data/database'
import { plan, type Goal } from '../engine/planner'
import type { Rules } from '../engine/region'
import { language } from '../i18n'
import { format } from '../simulation'
import type { Technology } from '../technology'

export function planError(error:string) {
  const ru=language==='ru'
  if(error==='unbounded') return ru?'Нет верхней границы. Укажите цель.':'Unbounded. Set a target.'
  if(error==='unknown') return ru?'Расчёт не завершён. Достижимость неизвестна.':'Incomplete calculation. Feasibility unknown.'
  if(error==='invalid') return ru?'Проверьте значения целей и повторы.':'Check target rates and duplicates.'
  return ru?'Нет доступной цепочки в модели с этими ограничениями.':'No feasible route under these model constraints.'
}

type Props={target:string; rate:number; rules:Rules; tech:Technology; power:boolean; reserved:Goal[]}

export function RecipeComparison({target,rate,rules,tech,power,reserved}:Props) {
  const ru=language==='ru'
  const [open,setOpen]=useState(false)
  const [sort,setSort]=useState<'kw'|'units'|'equipment'|'transport'>('kw')
  const candidates=useMemo(()=>recipes.filter(r=>r.outputs.some(f=>f.itemId===target)),[target])
  const entries=useMemo(()=>open?candidates.map(r=>{
    const p=plan(target,rate,rules,tech,power,{reserved,recipe:r.id})
    return {r,p,score:p.error?Infinity:sort==='transport'?p.belt+p.pipe:p[sort]}
  }).sort((a,b)=>Number((b.p.rate??0)+1e-6>=rate)-Number((a.p.rate??0)+1e-6>=rate)||a.score-b.score):[],
    [open,candidates,target,rate,rules,tech,power,reserved,sort])
  if(candidates.length<2) return null
  return <details onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{ru?'Сравнить рецепты':'Compare recipes'} · {candidates.length}</summary>
    <p>{ru?'По одному способу выпуска целевого продукта. Полная цель идёт первой.':'One output recipe at a time. Plans meeting the target appear first.'}</p>
    <label>{ru?'Сортировка':'Sort by'}
      <select value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>
        <option value="kw">{ru?'Мощность':'Power'}</option>
        <option value="units">{ru?'Здания':'Buildings'}</option>
        <option value="equipment">{ru?'Площадь':'Area'}</option>
        <option value="transport">{ru?'Линии':'Lines'}</option>
      </select>
    </label>
    {entries.map(({r,p})=><details key={r.id}>
      <summary>{r.inputs.map(f=>items[f.itemId].name).join(' + ')} → {r.name}
        {!p.error&&<small>{format(p.rate)}/min · {format(p.kw)} kW · {p.units} {ru?'зд.':'units'} · {p.equipment} {ru?'кл.':'cells'} · {p.belt} / {p.pipe}</small>}
      </summary>
      {p.error?<p>{planError(p.error)}</p>:<>
        {p.lines.map(l=><p key={l.id}>{l.count} × {l.m.name} · {l.outputs.map(f=>items[f.item].name+' '+format(f.rate)+'/min').join(', ')}</p>)}
        <small>{ru?'Избыток':'Surplus'} · {p.surplus.map(([id,q])=>items[id].name+' '+format(q)+'/min').join(', ')||'—'}</small>
      </>}
    </details>)}
  </details>
}
