import { useLayoutEffect, useRef, useState } from 'react'
import { CircleHelp, LayoutGrid, ScanLine, Share2, X } from 'lucide-react'
import { t } from '../i18n'

const seenKey='aic.about.seen'
const points=[
  [LayoutGrid,'aboutSandbox','aboutSites'],
  [ScanLine,'aboutAnalysis','aboutBalance'],
  [Share2,'aboutSharing','aboutExport'],
] as const

function firstVisit() {
  try { return !localStorage.getItem(seenKey) }
  catch { return true }
}

export function About() {
  const [open,setOpen]=useState(firstVisit)
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    if(!open) return
    dialog.current!.showModal()
    try { localStorage.setItem(seenKey,'1') }
    catch { /* The dialog still works without persistent storage. */ }
  },[open])
  function close() {
    dialog.current?.close()
    setOpen(false)
  }
  return <>
    <button className="about-btn" title={t('aboutPlanner')} aria-label={t('aboutPlanner')}
      aria-haspopup="dialog" onClick={()=>setOpen(true)}><CircleHelp size={20}/></button>
    {open && <dialog id="about" ref={dialog} aria-labelledby="about-title" onCancel={close}>
      <button className="about-close" aria-label={t('close')} onClick={close}><X size={18}/></button>
      <h2 id="about-title">{t('whyPlanner')}</h2>
      <ul>{points.map(([Symbol,title,description])=>
        <li key={title}>
          <Symbol size={22} aria-hidden="true"/>
          <div><strong>{t(title)}</strong>
            <p>{t(description).split(/(Tab|F10)/).map((part,i)=>i%2?<kbd key={i}>{part}</kbd>:part)}</p>
          </div>
        </li>
      )}</ul>
      <button className="about-start" onClick={close} autoFocus>{t('startPlanning')}</button>
    </dialog>}
  </>
}
