import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download, FileImage, FileJson, Upload, X } from 'lucide-react'
import { factoryName, schemaVersion, type Blueprint } from '../blueprint'
import { defaultGuide, renderGuide } from '../canvas/guide'
import { atLocation, blueprintJSON, compressBlueprint, maxBytes, inspectBlueprint } from '../exchange'
import { ComparePanel, Comparison, Conditions, LayoutMap } from './BlueprintReview'
import { listVersions, removeVersion, saveVersion, type Version } from '../blueprintVersions'
import { guideSummary } from '../guide'
import { language, t } from '../i18n'
import { locations } from '../plot'
import { format } from '../simulation'
import { evaluateFactory, importFactory, snapshot } from '../store'
import { stageNames } from '../technology'
import { Icon } from './Icon'
import './exchange.css'

export type ExchangeMode='export'|'import'|'compare'|'png'|'versions'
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
    <button onClick={()=>open('png')}>{language==='ru'?'Настроить PNG':'PNG options'}</button>
    <button onClick={()=>open('compare')}>{language==='ru'?'Сравнить заводы':'Compare factories'}</button>
    <button onClick={()=>open('versions')}>{language==='ru'?'Версии':'Versions'}</button>
    {error && <p role="alert">{error}</p>}
  </div>
}

function VersionPanel({close}:Close) {
  const ru=language==='ru'
  const [factory]=useState(activeFactory)
  const [title,setTitle]=useState('')
  const [list,setList]=useState<Version[]>([])
  const [all,setAll]=useState(false)
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const [remove,setRemove]=useState('')
  const [review,setReview]=useState<Awaited<ReturnType<typeof inspectBlueprint>>>()
  const failed=ru?'Не удалось открыть хранилище версий. Проверьте доступ и свободное место.':'Cannot access version history. Check permissions and storage space.'
  useEffect(()=>{
    let active=true
    listVersions().then(result=>{if(active)setList(result)},()=>{if(active)setError(failed)})
      .finally(()=>{if(active)setBusy(false)})
    return ()=>{active=false}
  },[failed])
  async function perform(task:()=>Promise<void>) {
    setBusy(true)
    setError('')
    try {await task()}
    catch {setError(ru?'Операция не выполнена. Проверьте схему, доступ к хранилищу и свободное место.':'Operation failed. Check the layout, storage access and available space.')}
    finally {setBusy(false)}
  }
  if(review) return <Preview source={review.factory} version={review.version} close={close} back={()=>setReview(undefined)} versionReview/>
  const visible=list.filter(v=>all||v.factoryId===factory.id)
  return <>
    <h3>{factoryName(factory)}</h3>
    <p>{ru?'Ручные версии сохраняются в этом браузере. При очистке данных сайта они исчезнут. Скачайте важные копии в JSON.':'Manual versions are stored in this browser. Clearing site data removes them. Download important copies as JSON.'}</p>
    <form className="version-form" onSubmit={e=>{
      e.preventDefault()
      if(!title.trim()||busy)return
      perform(async()=>{
        const saved=await saveVersion(factory,title)
        setList([saved,...list])
        setTitle('')
      })
    }}>
      <input maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder={ru?'Название версии':'Version name'} aria-label={ru?'Название версии':'Version name'}/>
      <button className="primary" disabled={busy||!title.trim()}>{ru?'Сохранить версию':'Save version'}</button>
    </form>
    <label><input type="checkbox" checked={all} onChange={()=>setAll(!all)}/> {ru?'Все заводы, включая удалённые':'All factories, including deleted ones'}</label>
    {error&&<p role="alert">{error}</p>}
    {!busy&&!error&&!visible.length&&<p>{ru?'Версий пока нет':'No versions yet'}</p>}
    {visible.map(v=><section className="version-row" key={v.id}>
      <strong>{v.title}</strong>
      <p>{v.factoryName} · {new Date(v.created).toLocaleString(language)}</p>
      <p>{ru?'Здания с АПК':'Buildings incl. core'} {v.buildings} · {t('lines')} {v.lines}</p>
      <div className="exchange-buttons">
        {remove===v.id?<><button onClick={()=>setRemove('')}>{t('cancel')}</button>
          <button disabled={busy} onClick={()=>perform(async()=>{
            await removeVersion(v.id)
            setList(list.filter(entry=>entry.id!==v.id))
            setRemove('')
          })}>{ru?'Удалить безвозвратно':'Delete permanently'}</button></>:<>
          <button disabled={busy} onClick={()=>setRemove(v.id)}>{t('deleteLabel')}</button>
          <button disabled={busy} onClick={()=>perform(async()=>{
            const {factory}=await inspectBlueprint(v.code)
            download(new Blob([blueprintJSON(factory)],{type:'application/json'}),v.title,'json')
          })}>JSON</button>
          <button disabled={busy} onClick={()=>perform(async()=>setReview(await inspectBlueprint(v.code)))}>{ru?'Просмотр и восстановление':'Preview and restore'}</button>
        </>}
      </div>
    </section>)}
  </>
}

function PNGPanel() {
  const ru=language==='ru'
  const [options,setOptions]=useState(defaultGuide)
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  const choices=ru?{crop:'Только область застройки',summary:'Инфографика всего завода',labels:'Подписи зданий',belt:'Ленты',pipe:'Трубы',zones:'Зоны газа и кузниц'}:
    {crop:'Crop to built area',summary:'Factory summary',labels:'Building labels',belt:'Belts',pipe:'Pipes',zones:'Gas and forge zones'}
  async function save() {
    setBusy(true)
    setFailed(false)
    try {
      const name=factoryName(activeFactory())
      download(await renderGuide(snapshot(),options),name,'png')
    } catch {setFailed(true)}
    finally {setBusy(false)}
  }
  return <>
    <label>{ru?'Масштаб':'Scale'}
      <select value={options.scale} onChange={e=>setOptions({...options,scale:+e.target.value})}>
        {[.5,1,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}
      </select>
    </label>
    {(Object.keys(choices) as (keyof typeof choices)[]).map(k=><label key={k}>
      <input type="checkbox" checked={options[k]} onChange={()=>setOptions({...options,[k]:!options[k]})}/> {choices[k]}
    </label>)}
    {failed&&<p role="alert">{t('pngFailed')}</p>}
    <div className="exchange-buttons"><button className="primary" disabled={busy} onClick={save}>{busy?t('preparingPNG'):t('downloadPNG')}</button></div>
  </>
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

function Preview({source,version,close,back,versionReview}:Close & {source:Blueprint;version:number;back:()=>void;versionReview?:boolean}) {
  const ru=language==='ru'
  const [compare,setCompare]=useState(false)
  const [active]=useState(activeFactory)
  const current=snapshot().location
  const [location,setLocation]=useState(source.location)
  const [error,setError]=useState('')
  const plan=useMemo(()=>{
    try {
      const factory=atLocation(source,location)
      const {stats,tech,rules}=evaluateFactory(factory)
      return {factory,summary:guideSummary(stats),tech,regional:rules.enabled}
    } catch(e) { return {error:e instanceof Error && e.message || t('invalidBlueprint')} }
  },[source,location])
  return <>
    <h3>{source.name}</h3>
    <p>{locations[source.location].name} · AIC {stageNames[source.stage]}</p>
    <p>{ru?'Формат':'Format'} v{version}{version!==schemaVersion&&' → v'+schemaVersion} · {ru?'Версия игровых данных не указана':'Game data version unspecified'}</p>
    {version<8&&<p>{ru?'Старый формат. Проверьте опоры и свяжите пары трубопровода вручную.':'Legacy format. Check pylons and reconnect pipe pairs manually.'}</p>}
    <p>{t('buildingsExcludingCore')} {source.buildings.size-1}　{t('lines')} {source.links.length}</p>
    {current!==source.location && <label>{t('importDestination')}
      <select value={location} onChange={e=>{setError('');setLocation(e.target.value===current?current:source.location)}}>
        <option value={source.location}>{locations[source.location].name}</option>
        <option value={current}>{locations[current].name} · {t('currentLocation')}</option>
      </select>
    </label>}
    {plan.summary && <>
      <LayoutMap factory={plan.factory}/>
      <Conditions factory={plan.factory} tech={plan.tech} regional={plan.regional}/>
      <details onToggle={e=>setCompare(e.currentTarget.open)}>
        <summary>{ru?'Сравнить с текущим заводом':'Compare with current factory'}</summary>
        {compare&&<Comparison a={active} b={plan.factory}/>}
      </details>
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
      <button onClick={back}>{versionReview?(ru?'К версиям':'Back to versions'):t('backToCode')}</button>
      <button disabled={!plan.factory} className="primary" onClick={()=>{
        const message=importFactory(plan.factory!)
        if(message) setError(message)
        else close()
      }}>{versionReview?(ru?'Восстановить в копию':'Restore as copy'):t('confirmImport')}</button>
    </div>
  </>
}

function ImportPanel({close}:Close) {
  const [code,setCode]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [source,setSource]=useState<Awaited<ReturnType<typeof inspectBlueprint>>>()
  const file=useRef<HTMLInputElement>(null)
  async function read(input:string|File) {
    setBusy(true)
    setError('')
    try {
      if(typeof input!=='string' && input.size>maxBytes) return setError(t('blueprintTooLarge'))
      setSource(await inspectBlueprint(typeof input==='string'?input:await input.text()))
    } catch(e) {
      const message=e instanceof Error?e.message:''
      setError([t('unsupportedBlueprint'),t('blueprintTooLarge')].includes(message)?message:t('invalidBlueprint'))
    } finally { setBusy(false) }
  }
  if(source) return <Preview source={source.factory} version={source.version} close={close} back={()=>setSource(undefined)}/>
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
  const ru=language==='ru'
  const titles={versions:ru?'Версии чертежей':'Blueprint versions',compare:ru?'Сравнение заводов':'Compare factories',
    png:t('downloadPNG'),import:t('importBlueprint'),export:t('exportBlueprint')}
  useLayoutEffect(()=>{dialog.current!.showModal()},[])
  return <dialog id="exchange" aria-labelledby="exchange-title" ref={dialog} onClose={close}>
    <h2 id="exchange-title">{titles[mode]}
      <button aria-label={t('close')} onClick={close}><X size={18}/></button>
    </h2>
    {mode==='versions'&&<VersionPanel close={close}/>}
    {mode==='compare'&&<ComparePanel/>}
    {mode==='png'&&<PNGPanel/>}
    {mode==='import'&&<ImportPanel close={close}/>}
    {mode==='export'&&<ExportPanel/>}
  </dialog>
}
