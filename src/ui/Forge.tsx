import { useSyncExternalStore } from 'react'
import { liveBelts } from '../engine/belts'
import { forgeModes } from '../engine/region'
import { items, resources } from '../data/database'
import { fieldColors, forgePoles, forgeZones, fuel, fuelRate, pulseSeconds, fieldLetter } from '../engine/projections'
import { language, t } from '../i18n'
import { localSide, ports } from '../ports'
import { format } from '../simulation'
import { configure, useEditor } from '../store'
import { position, type Pole } from '../types'
import { Icon } from './Icon'

const names=()=>language==='ru'?{L:'Световое',T:'Мутное',E:'Равновесное'}:{L:'Luminous',T:'Turbid',E:'Equilibrium'}

export function ForgeControls() {
  const {stats,buildings,selected,layers,rules}=useEditor()
  const modes=forgeModes(rules)
  const {remaining,results}=useSyncExternalStore(liveBelts.subscribe,liveBelts.read)
  const last=results.get(selected)
  const b=buildings.get(selected)!
  const poles=forgePoles(b)
  const ru=language==='ru'
  const active=!!stats.loads[selected]
  const rates=stats.machineRates[selected]
  const zones=forgeZones(position(selected),b)
  function change(index:number,p:Pole) {
    configure({poles:poles.map((v,i)=>i===index?p:v)})
  }
  return <section className="recipe-mode">
    <div className="flex items-center gap-2">
      <Icon asset={items[fuel]}/>{items[fuel].name}
      <strong className={'ml-auto '+(active?'text-teal-300':'text-rose-300')}>
        {format(rates.inputs[fuel])} / {fuelRate} {t('unitsMin')}
      </strong>
    </div>
    {active && layers.motion && <div className="mt-2 tabular-nums">
      <div className="flex justify-between"><span>{ru?'До импульса':'Next pulse'}</span><b>{remaining} {t('s')}</b></div>
      {last && <div className="flex justify-between text-zinc-300">
        <span>{ru?'Преобразовано за импульс':'Converted last pulse'}</span>
        <b>{last.converted} / {last.checked}</b>
      </div>}
    </div>}
    <div className="flex gap-0.5 mt-3">{poles.map((p,i)=>
      <div key={i} className="h-1.5 flex-1" style={{background:fieldColors[p]+'55'}}>
        <div className="h-full" style={{background:fieldColors[p],width:
          (active && layers.motion?100*(1-remaining/pulseSeconds):100)+'%'}}/>
      </div>)}</div>
    {zones.map((z,i)=>{
      const levels=new Map<string,string>()
      for(let x=z.x;x<z.x+z.w;x++) for(let y=z.y;y<z.y+z.h;y++) {
        const f=stats.fields.get(x+','+y)
        if(f?.ids.includes(selected))
          levels.set(fieldLetter(f.kind)+' · T'+f.tier+' · '+format(100*f.chance)+'%',fieldColors[f.kind])
      }
      return <div key={i} className="mt-3">
        <div className="flex justify-between mb-1">
          <strong>{ru?i?'Боковое поле':'Переднее поле':i?'Side field':'Front field'}</strong>
          <span className="text-zinc-400">[{z.x},{z.y}] · {z.w}×{z.h}</span>
        </div>
        <div className="flex gap-1">{(['L','T'] as const).map(p=>
          <button key={p} className="flex-1" disabled={p==='T'&&!modes.turbid} aria-pressed={p===poles[i]} onClick={()=>change(i,p)}
            style={p===poles[i]?{background:fieldColors[p]}:{color:fieldColors[p]}}>
            {fieldLetter(p)} · {names()[p]}
          </button>)}</div>
        <div className="flex flex-wrap gap-x-3 mt-1">{[...levels].map(([label,color])=>
          <b key={label} style={{color}}>{label}</b>)}</div>
      </div>
    })}
    <p className="mt-3 text-zinc-300">{ru
      ?'Импульс каждые '+pulseSeconds+' с. Для усиления или создания Р из С и М совместите все 25 клеток полей.'
      :'Pulse every '+pulseSeconds+' s. Align all 25 tiles to stack fields or combine L and T into E.'}</p>
    {!modes.equilibrium && <p className="text-amber-300">{ru?'Для Р-поля изучите С/М-наложение.':'Research L/T Stacking to unlock E.'}</p>}
    <p className="mt-1 text-zinc-400">{ru
      ?'Разделитель с фильтром позволяет вернуть непреобразованное сырьё на ленту.'
      :'Use a filtered splitter to return unprocessed material to the belt.'}</p>
    {Object.keys(rates.outputs).length>0 && <>
      <h3>{ru?'Средний выпуск этой кузницы':'Expected contribution'}</h3>
      {Object.entries(rates.outputs).map(([id,value])=>
        <div key={id} className="flex items-center gap-2"><Icon asset={items[id]}/>{items[id].name}
          <b className="ml-auto">≈ {format(value)} {t('unitsMin')}</b></div>)}
    </>}
  </section>
}

export function SplitterFilters() {
  const {buildings,selected,links,stats}=useEditor()
  const b=buildings.get(selected)!
  const ru=language==='ru'
  const current=new Set(links.flatMap((l,i)=>l.to.id===selected?Object.keys(stats.streams[i].received):[]))
  const options=resources.filter(i=>i.phase==='solid').sort((a,b)=>
    Number(current.has(b.id))-Number(current.has(a.id)) || a.name.localeCompare(b.name,language))
  return <section className="recipe-mode">
    <strong>{ru?'Фильтры выходов':'Output filters'}</strong>
    {ports(selected,b).filter(p=>p.out).map(p=>{
      const side=localSide(b,p)
      return <label key={side} className="flex items-center gap-2 mt-1">
        <span className="w-16">{t((['east','south','west','north'] as const)[p.side])}</span>
        <select className="bg-zinc-800 border border-white/20 p-1 flex-1 min-w-0"
          value={b.filters?.[side]??''} onChange={e=>{
            const filters={...b.filters}
            if(e.target.value) filters[side]=e.target.value
            else delete filters[side]
            configure({filters:Object.keys(filters).length?filters:undefined})
          }}>
          <option value="">{ru?'Остальные предметы':'Other items'}</option>
          {options.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
      </label>
    })}
    <p className="mt-2 text-zinc-400">{ru?'Подключённые выходы с фильтром получают выбранный предмет. Остальное идёт на свободные выходы.'
      :'Connected filtered outputs take the selected item. Remaining items use unfiltered outputs.'}</p>
  </section>
}
