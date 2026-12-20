import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download, FileImage, FileJson, Upload, X } from 'lucide-react'
import { factoryName, type Blueprint } from '../blueprint'
import { renderGuide } from '../canvas/guide'
import { atLocation, blueprintJSON, compressBlueprint, maxBytes, parseBlueprint } from '../exchange'
import { guideSummary } from '../guide'
import { t } from '../i18n'
import { locations } from '../plot'
import { format } from '../simulation'
import { evaluateFactory, importFactory, snapshot } from '../store'
import { stageNames } from '../technology'
import { Icon } from './Icon'
import './exchange.css'

export type ExchangeMode='export'|'import'
type Close={close:()=>void}

function activeFactory() {
  const {factories,activeId,buildings,links}=snapshot()
  return {...factories.find(f=>f.id===activeId)!,buildings,links}
}

function download(blob:Blob,name:string,extension:string) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download=name.replace(/[\\/:*?"<>|]/g,'_').slice(0,100)+'.'+extension
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

export function ExchangeActions({open}:{open:(mode:ExchangeMode)=>void}) {
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function savePNG() {
    setBusy(true)
    setError('')
    try {
      const name=factoryName(activeFactory())
      download(await renderGuide(snapshot()),name,'png')
    } catch { setError(t('pngFailed')) }
    finally { setBusy(false) }
  }
  return <div className="exchange-actions">
    <button onClick={()=>open('export')}><Download size={16}/>{t('exportBlueprint')}</button>
    <button onClick={()=>open('import')}><Upload size={16}/>{t('importBlueprint')}</button>
    <button disabled={busy} onClick={savePNG}><FileImage size={16}/>{busy?t('preparingPNG'):t('downloadPNG')}</button>
    {error && <p role="alert">{error}</p>}
  </div>
}

function ExportPanel() {
  const [factory]=useState(activeFactory)
  const json=useMemo(()=>blueprintJSON(factory),[factory])
  const [code,setCode]=useState('')
  const [message,setMessage]=useState('')
  const field=useRef<HTMLTextAreaElement>(null)
  useEffect(()=>{
    compressBlueprint(json).then(setCode,()=>setMessage(t('compressionFailed')))
  },[json])
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setMessage(t('codeCopied'))
    } catch {
      field.current?.select()
      setMessage(t('copyManually'))
    }
  }
  return <>
    <h3>{factoryName(factory)}</h3>
    <p>{locations[factory.location].name} · AIC {stageNames[factory.stage]}</p>
    <textarea readOnly ref={field} aria-label={t('blueprintCode')} value={code} onFocus={e=>e.target.select()}/>
    {message && <p role="status">{message}</p>}
    <div className="exchange-buttons">
      <button onClick={()=>download(new Blob([json],{type:'application/json'}),factoryName(factory),'json')}>
        <FileJson size={17}/>{t('downloadJSON')}</button>
      <button className="primary" disabled={!code} onClick={copy}><Copy size={17}/>{t('copyCode')}</button>
    </div>
  </>
}

function Preview({source,close,back}:Close & {source:Blueprint;back:()=>void}) {
  const current=snapshot().location
  const [location,setLocation]=useState(source.location)
  const [error,setError]=useState('')
  const plan=useMemo(()=>{
    try {
      const factory=atLocation(source,location)
      const {stats}=evaluateFactory(factory)
      return {factory,summary:guideSummary(stats)}
    } catch(e) { return {error:e instanceof Error && e.message || t('invalidBlueprint')} }
  },[source,location])
  return <>
    <h3>{source.name}</h3>
    <p>{locations[source.location].name} · AIC {stageNames[source.stage]}</p>
    <p>{t('buildingsExcludingCore')} {source.buildings.size-1}　{t('lines')} {source.links.length}</p>
    {current!==source.location && <label>{t('importDestination')}
      <select value={location} onChange={e=>{setError('');setLocation(e.target.value===current?current:source.location)}}>
        <option value={source.location}>{locations[source.location].name}</option>
        <option value={current}>{locations[current].name} · {t('currentLocation')}</option>
      </select>
    </label>}
    {plan.summary && <>
      <div className="exchange-energy">{plan.summary.energy.map(({label,value})=>
        <div key={label}>{label}<b>{value} {t('kw')}</b></div>)}</div>
      {plan.summary.sections.map(({label,rows,color})=><section key={label}>
        <h4 style={{color}}>{label} · {t('unitsMin')}</h4>
        {!rows.length && <p>—</p>}
        {rows.map(({item,rate})=><div key={item.id} className="supply-row">
          <Icon asset={item} size={30}/><span>{item.name}</span><b>{format(rate)}</b>
        </div>)}
      </section>)}
      {plan.summary.warnings.map(line=><p className="text-amber-300" key={line}>{line}</p>)}
      <p>{t('importAsNew')} <strong>{locations[location].name}</strong></p>
    </>}
    {(error || plan.error) && <p role="alert">{error || plan.error}</p>}
    <div className="exchange-buttons">
      <button onClick={back}>{t('backToCode')}</button>
      <button disabled={!plan.factory} className="primary" onClick={()=>{
        const message=importFactory(plan.factory!)
        if(message) setError(message)
        else close()
      }}>{t('confirmImport')}</button>
    </div>
  </>
}

function ImportPanel({close}:Close) {
  const [code,setCode]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [source,setSource]=useState<Blueprint>()
  const file=useRef<HTMLInputElement>(null)
  async function read(input:string|File) {
    setBusy(true)
    setError('')
    try {
      if(typeof input!=='string' && input.size>maxBytes) return setError(t('blueprintTooLarge'))
      setSource(await parseBlueprint(typeof input==='string'?input:await input.text()))
    } catch(e) {
      const message=e instanceof Error?e.message:''
      setError([t('unsupportedBlueprint'),t('blueprintTooLarge')].includes(message)?message:t('invalidBlueprint'))
    } finally { setBusy(false) }
  }
  if(source) return <Preview source={source} close={close} back={()=>setSource(undefined)}/>
  return <>
    <p>{t('pasteOrUpload')}</p>
    <textarea disabled={busy} aria-label={t('blueprintCode')} placeholder="AIC:…" value={code}
      onChange={e=>{setCode(e.target.value);setError('')}}
      onPaste={e=>{
        const value=e.clipboardData.getData('text')
        if(!value) return
        e.preventDefault()
        setCode(value)
        read(value)
      }}/>
    <input hidden ref={file} type="file" accept=".json,application/json" onChange={e=>{
      const selected=e.target.files?.[0]
      if(selected) read(selected)
      e.target.value=''
    }}/>
    {error && <p role="alert">{error}</p>}
    <div className="exchange-buttons">
      <button disabled={busy} onClick={()=>file.current?.click()}><FileJson size={17}/>{t('uploadJSON')}</button>
      <button disabled={busy || !code.trim()} className="primary" onClick={()=>read(code)}>{t('previewBlueprint')}</button>
    </div>
  </>
}

export function Exchange({mode,close}:Close & {mode:ExchangeMode}) {
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{dialog.current!.showModal()},[])
  return <dialog id="exchange" aria-labelledby="exchange-title" ref={dialog} onClose={close}>
    <h2 id="exchange-title">{mode==='import'?t('importBlueprint'):t('exportBlueprint')}
      <button aria-label={t('close')} onClick={close}><X size={18}/></button>
    </h2>
    {mode==='import'?<ImportPanel close={close}/>:<ExportPanel/>}
  </dialog>
}
