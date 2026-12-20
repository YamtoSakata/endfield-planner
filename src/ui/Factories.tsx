import { factoryName } from '../blueprint'
import { t } from '../i18n'
import { useRef, useState } from 'react'
import { Check, ChevronDown, Copy, Factory, Pencil, Plus, Trash2, X } from 'lucide-react'
import { applyCopy, copySources, createFactory, deleteFactory, prepareCopy, renameFactory, switchFactory, useEditor } from '../store'
import { locations } from '../plot'
import type { Blueprint } from '../blueprint'
import { Exchange, ExchangeActions, type ExchangeMode } from './Exchange'

export function CopyFactory() {
  const panel=useRef<HTMLDivElement>(null)
  const [sources,setSources]=useState<Blueprint[]>([])
  const [plan,setPlan]=useState<ReturnType<typeof prepareCopy>>()
  const [error,setError]=useState('')
  const label=t('copyFromLocation')
  const close=()=>panel.current?.hidePopover()
  return <>
    <button className="copy-location" aria-label={label} title={label} aria-controls="copy-location"
      popoverTarget="copy-location" onClick={e=>{
        const x=e.currentTarget.getBoundingClientRect().left
        panel.current!.style.left=Math.max(10,Math.min(x,window.innerWidth-406))+'px'
        setSources(copySources())
        setPlan(undefined)
        setError('')
      }}>
      <Copy size={17}/><span>{t('copyLabel')}<br/>{t('fromLocation')}</span><ChevronDown size={14}/>
    </button>
    <div ref={panel} id="copy-location" className="hud-panel" popover="auto" aria-label={t('copyFactoryFromAnotherLocation')}>
      <h3>{t('copyFactoryFromAnotherLocation')}<button aria-label={t('close')} onClick={close}><X size={16}/></button></h3>
      {!plan && !sources.length && <p className="text-zinc-400">{t('otherAreasHaveNoBuildingsOr')}</p>}
      {!plan && sources.map(f=>
        <button key={f.location+f.id} data-source={f.location} className="copy-source" onClick={()=>setPlan(prepareCopy(f))}>
          <b>{locations[f.location].name}</b>
          <span className="truncate max-w-full">{factoryName(f)}</span>
          <span className="text-zinc-400">{t('buildingsExcludingCore')} {f.buildings.size-1}　{t('lines')} {f.links.length}</span>
        </button>)}
      {plan?.factory && <>
        <p>{t('replace')}{factoryName(plan.target)}{t('at')} <b>{locations[plan.target.location].name}</b> {t('withLayout')}{factoryName(plan.source)}{t('from')} <b>{locations[plan.source.location].name}</b>?</p>
        <p className="text-zinc-400">{t('buildingsLinesAndSettingsWillBe')}</p>
        {plan.outside>0 && <p className="text-amber-300">{t('objectsOutsideTheArea')} {plan.outside}{t('theyWillRemainOnTheLayout')}</p>}
      </>}
      {(error || plan?.error) && <p role="alert" className="text-rose-300">{error || plan?.error}</p>}
      {plan && <div className="flex justify-end gap-2 mt-4">
        <button className="h-9" onClick={close}>{t('cancel')}</button>
        {plan.factory && <button className="h-9 px-3 text-amber-300" data-confirm onClick={()=>{
          const message=applyCopy(plan)
          if(message) setError(message)
          else close()
        }}>{t('copyAndReplace')}</button>}
      </div>}
    </div>
  </>
}

export function Factories() {
  const {activeId,factories,saveError}=useEditor()
  const menu=useRef<HTMLDivElement>(null)
  const [edit,setEdit]=useState<{id:string;name:string}>()
  const [remove,setRemove]=useState('')
  const [open,setOpen]=useState(false)
  const [exchange,setExchange]=useState<ExchangeMode>()
  const close=()=>menu.current?.hidePopover()
  return <>
    {exchange && <Exchange mode={exchange} close={()=>setExchange(undefined)}/>}
    <button className="factories-btn" aria-expanded={open} aria-controls="factories" popoverTarget="factories">
      <Factory size={19}/><span><small>{t('myFactories')}</small>
        <h1>{factoryName(factories.find(f=>f.id===activeId)!)}</h1></span><ChevronDown size={14}/>
    </button>
    <div id="factories" popover="auto" ref={menu} onToggle={e=>{
      setOpen(e.newState==='open')
      if(e.newState==='closed') {
        setRemove('')
        setEdit(undefined)
      }
    }}>
      <div className="flex items-center justify-between mb-2 px-1">
        <b>{t('myFactoriesLabel')}　{factories.length}</b>
        <span className={saveError?'text-rose-300':'text-zinc-400'}>{saveError?t('unsaved'):t('autosave')}</span>
      </div>
      <ExchangeActions open={mode=>{close();setExchange(mode)}}/>
      {factories.map(f=><div key={f.id} className="factory-row" data-current={activeId===f.id}>
        {edit?.id===f.id?<form className="flex w-full gap-1" onSubmit={e=>{
          e.preventDefault()
          renameFactory(f.id,edit.name)
          setEdit(undefined)
        }}>
          <input autoFocus aria-label={t('factoryName')} value={edit.name} onFocus={e=>e.target.select()}
            onChange={e=>setEdit({...edit,name:e.target.value})}/>
          <button type="submit" disabled={!edit.name.trim()} aria-label={t('saveName')}><Check size={16}/></button>
          <button type="button" aria-label={t('cancelRename')} onClick={()=>setEdit(undefined)}><X size={16}/></button>
        </form>:remove===f.id?<>
          <span className="flex-1 break-all">{t('delete')}{factoryName(f)}»?</span>
          <button className="text-rose-300" onClick={()=>{deleteFactory(f.id);setRemove('')}}>{t('deleteLabel')}</button>
          <button onClick={()=>setRemove('')}>{t('cancel')}</button>
        </>:<>
          <button className="factory-name" aria-current={f.id===activeId} onClick={()=>{switchFactory(f.id);close()}}>
            <b className="truncate max-w-full">{factoryName(f)}</b>
            <small>AIC · {f.stage}　{t('objects')} {f.buildings.size}</small>
          </button>
          <button title={t('rename')} aria-label={(t('rename')+' ')+factoryName(f)}
            onClick={()=>{setRemove('');setEdit({id:f.id,name:factoryName(f)})}}><Pencil size={15}/></button>
          <button title={t('duplicate')} aria-label={(t('duplicate')+' ')+factoryName(f)}
            onClick={()=>{createFactory(f.id);close()}}><Copy size={15}/></button>
          <button title={t('deleteLabel')} aria-label={(t('deleteLabel')+' ')+factoryName(f)}
            onClick={()=>{setEdit(undefined);setRemove(f.id)}}><Trash2 size={15}/></button>
        </>}
      </div>)}
      <button className="new-factory" onClick={()=>{createFactory();close()}}><Plus size={16}/>{t('newFactory')}</button>
    </div>
  </>
}
