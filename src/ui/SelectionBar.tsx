import { t } from '../i18n'
import { useRef, useState } from 'react'
import { BookmarkPlus, ChevronUp, Copy, Files, FlipHorizontal2, Library, Move, RotateCw, Trash2, X } from 'lucide-react'
import { choose, copyGroup, deleteGroup, moveGroup, pasteGroup, transformGroup, useEditor } from '../store'
import { readMinis, writeMinis, type MiniBlueprint } from '../miniBlueprints'

export function SelectionBar() {
  const {group,tool}=useEditor()
  const panel=useRef<HTMLDivElement>(null)
  const [minis,setMinis]=useState<MiniBlueprint[]>([])
  const [error,setError]=useState('')
  const [name,setName]=useState('')
  const selected=group?.mode==='selected'
  function open(save:boolean) {
    try {
      const list=readMinis()
      setMinis(list)
      setName((t('blueprint')+' ')+(list.length+1))
      setError('')
    } catch {
      setError(t('couldNotReadMiniBlueprintsCheck'))
    }
    panel.current!.showPopover()
    if(save) requestAnimationFrame(()=>panel.current?.querySelector('input')?.select())
  }
  function persist(list:MiniBlueprint[]) {
    try {
      writeMinis(list)
      setMinis(list)
      return true
    } catch {
      setError(t('couldNotSaveChangesCheckBrowser'))
      return false
    }
  }
  return <>
    <button className="templates" aria-controls="mini-blueprints" title={t('myTemplates')} aria-label={t('myTemplates')}
      onClick={()=>open(false)}><Library size={16}/><span>{t('myTemplates')}</span><ChevronUp size={14}/></button>
    {tool==='box' && <div className="selection-bar" role="toolbar" aria-label={t('selectionActions')}>
      {group && <>
        <strong title={t('buildingsBeltAndPipeCells')}>
          {selected?t('selected'):group.mode==='move'?t('moving'):t('pasting')} · {group.block.count}
        </strong>
        {selected && <button title={t('move')} aria-label={t('move')} onClick={moveGroup}><Move/><span>{t('move')}</span></button>}
        <button title={t('rotateR')} aria-label={t('rotate')} aria-keyshortcuts="R" onClick={()=>transformGroup('rotate')}><RotateCw/><span>{t('rotate')}</span><kbd>R</kbd></button>
        <button title={t('flipF')} aria-label={t('flip')} aria-keyshortcuts="F" onClick={()=>transformGroup('flip')}><FlipHorizontal2/><span>{t('flip')}</span><kbd>F</kbd></button>
        {selected && <>
          <button title={t('copyCtrlC')} aria-label={t('copyAction')} aria-keyshortcuts="Control+C" onClick={()=>copyGroup()}><Copy/></button>
          <button title={t('duplicateCtrlD')} aria-label={t('duplicate')} aria-keyshortcuts="Control+D" onClick={()=>copyGroup(true)}><Files/><span>{t('duplicate')}</span><kbd>Ctrl+D</kbd></button>
          <button title={t('saveAsMiniBlueprint')} aria-label={t('saveAsMiniBlueprint')} onClick={()=>open(true)}><BookmarkPlus/><span>{t('save')}</span></button>
          <button className="danger" title={t('deleteDel')} aria-label={t('deleteLabel')} aria-keyshortcuts="Delete Backspace" onClick={deleteGroup}><Trash2/><span>{t('deleteLabel')}</span><kbd>Del</kbd></button>
        </>}
        {!selected && <button title={t('cancelEsc')} aria-label={t('cancelLabel')} onClick={()=>choose('select')}><X/><kbd>Esc</kbd></button>}
      </>}
      {(!group || selected) && <button title={t('miniBlueprints')} aria-label={t('miniBlueprints')} onClick={()=>open(false)}><Library/>{!group && t('miniBlueprints')}</button>}
    </div>}
    <div id="mini-blueprints" className="hud-panel" popover="auto" ref={panel}>
      <h3><Library size={17}/>{t('myTemplates')}<button popoverTarget="mini-blueprints" aria-label={t('close')}><X size={16}/></button></h3>
      {error?<p role="alert">{error}</p>:<>
        {selected && <form onSubmit={e=>{
          e.preventDefault()
          if(name.trim() && persist([{name:name.trim(),block:group.block},...minis])) setName((t('blueprint')+' ')+(minis.length+2))
        }}>
          <input aria-label={t('miniBlueprintName')} value={name} onChange={e=>setName(e.target.value)} maxLength={70}/>
          <button disabled={!name.trim()}>{t('save')}</button>
        </form>}
        <p>{minis.length?t('chooseABlueprintToPasteInto'):t('selectABlockWithTheBox')}</p>
        {minis.map(({name,block},i)=><div className="mini-row" key={i}>
          <button onClick={()=>{panel.current!.hidePopover();pasteGroup(block)}}>
            <span>{name}</span><small>{block.w}×{block.h} · {block.count} {t('elements')}</small>
          </button>
          <button className="danger" aria-label={t('deleteMiniBlueprint')+name+'»'} onClick={()=>persist(minis.filter((_,j)=>j!==i))}><Trash2 size={16}/></button>
        </div>)}
      </>}
    </div>
  </>
}
