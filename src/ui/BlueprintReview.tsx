import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { factoryName, type Blueprint } from '../blueprint'
import { isCore, items } from '../data/database'
import { layoutDiff, type Change } from '../engine/layoutDiff'
import { area } from '../engine/metrics'
import { guideSummary } from '../guide'
import { language, t } from '../i18n'
import { linePath } from '../network'
import { locations } from '../plot'
import { blockOf } from '../selection'
import { format } from '../simulation'
import { copySources, evaluateFactory, snapshot } from '../store'
import { fields, stageNames, type Technology } from '../technology'
import { position, size } from '../types'

type Diff=ReturnType<typeof layoutDiff>
const colors={added:'#6be1ab',removed:'#ff8187',changed:'#ffc352',same:'#8293aa'}

export function LayoutMap({factory,diff}:{factory:Blueprint;diff?:Diff}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const {w,h,origin}=useMemo(()=>blockOf(factory),[factory])
  useLayoutEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')!
    const scale=Math.min((canvas.width-30)/w,(canvas.height-30)/h)
    const color=(status?:Change)=>status&&status!=='same'?colors[status]:undefined
    ctx.clearRect(0,0,canvas.width,canvas.height)
    ctx.save()
    ctx.translate((canvas.width-w*scale)/2-origin.x*scale,(canvas.height-h*scale)/2-origin.y*scale)
    ctx.scale(scale,scale)
    for(const l of factory.links) {
      ctx.strokeStyle=color(diff?.lines.get(l))??(l.from.mode==='pipe'?'#54cdf7':'#deb779')
      ctx.lineWidth=Math.max(.5,2/scale)
      ctx.lineCap='round'
      ctx.beginPath()
      for(const p of linePath(l)) ctx.lineTo(p.x+.5,p.y+.5)
      ctx.stroke()
    }
    for(const [id,b] of factory.buildings) {
      const p=position(id),box=size(b)
      ctx.fillStyle=color(diff?.buildings.get(id))??(isCore(b.kind)?'#a8a2ed':colors.same)
      ctx.fillRect(p.x+.055,p.y+.055,Math.max(box.w-.11,2/scale),Math.max(box.h-.11,2/scale))
    }
    ctx.restore()
  },[factory,diff,w,h,origin])
  return <figure>
    <canvas className="layout-map" ref={ref} width={760} height={368} aria-label={factoryName(factory)}/>
    <figcaption>{factoryName(factory)} · {w} × {h}</figcaption>
  </figure>
}

export function Conditions({factory,tech,regional}:{factory:Blueprint;tech:Technology;regional:boolean}) {
  const ru=language==='ru'
  return <details>
    <summary>{locations[factory.location].name} · {factory.plot?factory.plot+' × '+factory.plot:'∞'} · AIC {stageNames[factory.stage]}</summary>
    <p>{regional?(ru?'Действуют местные исследования и лимиты':'Local research and limits apply'):(ru?'Региональные ограничения выключены':'Regional limits off')}</p>
    {(Object.keys(fields) as (keyof Technology)[]).map(k=><div key={k}>{fields[k]} · {format(tech[k])} {k==='pac'||k==='subPac'?t('kw'):t('min')}</div>)}
  </details>
}

export function Comparison({a,b}:{a:Blueprint;b:Blueprint}) {
  const ru=language==='ru'
  const diff=useMemo(()=>layoutDiff(a,b),[a,b])
  const [before,after]=useMemo(()=>[a,b].map(factory=>{
    const {stats,tech,rules}=evaluateFactory(factory)
    return {factory,tech,rules,used:area(factory,factory.plot).used,summary:guideSummary(stats),power:stats.demand}
  }),[a,b])
  const titles={added:ru?'Добавлено':'Added',removed:ru?'Удалено':'Removed',changed:ru?'Изменено':'Changed'}
  const conditions=a.location!==b.location||a.stage!==b.stage||JSON.stringify(before.tech)!==JSON.stringify(after.tech)
  const row=(name:string,x:number,y:number,digits=3)=><tr key={name}>
    <td>{name}</td>{[x,y,y-x].map((q,i)=><td key={i}>{i===2&&q>0?'+':''}{q.toLocaleString(language,{maximumFractionDigits:digits})}</td>)}
  </tr>
  return <div className="layout-comparison">
    <div className="review-maps">{[a,b].map((f,i)=><div key={i}>
      <strong>{i?'B':'A'}</strong>
      <LayoutMap factory={f} diff={diff}/>
      <Conditions factory={f} tech={i?after.tech:before.tech} regional={(i?after:before).rules.enabled}/>
    </div>)}</div>
    {conditions&&<p className="text-amber-300">{ru?'Условия различаются. Откройте параметры под картами.':'Different conditions. Expand the settings below each map.'}</p>}
    <p>{ru?'Сравнение по координатам и портам. Перенос считается удалением и добавлением. Расчёт с текущими местными правилами.':
      'Matched by coordinates and ports. Moving counts as removal and addition. Uses current local rules.'}</p>
    {(Object.keys(titles) as (keyof typeof titles)[]).map(k=><div key={k} style={{color:colors[k]}}>{titles[k]} · {[...diff.buildings.values()].filter(s=>s===k).length} {ru?'зд.':'buildings'} · {diff.counts[k]} {ru?'лин.':'lines'}</div>)}
    <table><thead><tr><th>{ru?'Показатель':'Measure'}</th><th>A</th><th>B</th><th>Δ</th></tr></thead>
      <tbody>
        {row(ru?'Клетки на участке':'Occupied plot cells',before.used,after.used)}
        {row(t('consumption')+' · '+t('kw'),before.power,after.power)}
        {before.summary.sections.map(({label,rows},n)=>{
          const left=new Map(rows.map(r=>[r.item.id,r.rate]))
          const right=new Map(after.summary.sections[n].rows.map(r=>[r.item.id,r.rate]))
          const ids=[...new Set([...left.keys(),...right.keys()])]
          return ids.length>0&&<ResourceRows key={label} title={label}>{ids.flatMap(id=>{
            const x=left.get(id)??0,y=right.get(id)??0
            return [row(items[id].name,x,y),n===1&&before.used>0&&after.used>0&&row(items[id].name+(ru?' / клетку':' / tile'),x/before.used,y/after.used,6)]
          })}</ResourceRows>
        })}
      </tbody>
    </table>
    {[before,after].map((entry,i)=>entry.summary.warnings.map(w=><p key={i+w}>{i?'B':'A'} · {w}</p>))}
  </div>
}

function ResourceRows({title,children}:{title:string;children:React.ReactNode}) {
  return <><tr><th colSpan={4}>{title} · {t('unitsMin')}</th></tr>{children}</>
}

export function ComparePanel() {
  const ru=language==='ru'
  const [{a,others}]=useState(()=>{
    const {factories,activeId}=snapshot()
    return {a:factories.find(f=>f.id===activeId)!,others:[...factories.filter(f=>f.id!==activeId),...copySources()]}
  })
  const [index,setIndex]=useState(0)
  if(!others.length) return <p>{ru?'Для сравнения сохраните второй завод или откройте предпросмотр импорта.':'Save a second factory or compare in the import preview.'}</p>
  return <>
    <label>{ru?'Сравнить текущий завод с':'Compare current factory with'}
      <select value={index} onChange={e=>setIndex(+e.target.value)}>
        {others.map((f,i)=><option key={i} value={i}>{locations[f.location].name} · {factoryName(f)}</option>)}
      </select>
    </label>
    <Comparison a={a} b={others[index]}/>
  </>
}
