import { t } from '../i18n'
import { liveBelts } from '../engine/belts'
import { historyLog } from '../engine/historyLog'
import {isLine, lineAt, ports} from '../network'
import {isCore, machines} from '../data/database'
import { pipeHandle } from '../pipelines'
import { pairPipes } from '../store'
import { RotateCw } from 'lucide-react'
import { rotateView, screen, world } from './camera'
import { useEffect, useRef, useState } from 'react'
import { beginBuildingMove, cancelBuildingMove, connect, moveBuilding, erase, choose, click, remove, selectLine, rotate, setZoom, snapshot, toggleAnalysis, toggleReport, useEditor, visibleLineAt } from '../store'
import { copyGroup, deleteGroup, moveGroup, pasteGroup, placeGroup, selectBox, transformGroup } from '../store'
import { targetCenter } from './analysis'
import type { Finding } from '../engine/analysis'
import { CELL, at, key, position, size, type Point } from '../types'
import { draw, drawParticles, particleMotion } from './draw'
import { drawFluidWarnings } from './indicators'

export function Editor() {
  const ref = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const state = useEditor()
  const [angle,setAngle]=useState(0)
  const turnView=useRef(()=>{})
  const refresh = useRef(() => {})
  const framePlot = useRef(() => {})
  const center=useRef((target:Finding|null)=>{})
  useEffect(()=>center.current(state.focus),[state.focus])
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const particles = overlay.current!.getContext('2d')!
    const cam = { x: 0, y: 0, zoom: snapshot().zoom, angle:0 }
    let hover: Point | null = null
    let deleteHeld=false
    let drag: { start: PointerEvent; origin: Point; moved: boolean; finishing:boolean; deleting:boolean; pan:boolean; building?:{id:string;grab:Point}; wire?:string; outlet?:Point; box?:Point; grab?:Point } | null = null
    function handleAt(p:Point) {
      const {buildings}=snapshot()
      const id=at(buildings,p), b=buildings.get(id)
      if(!b || !machines[b.kind].pipeDepot) return
      const handle=pipeHandle(id,b)
      if(Math.hypot(p.x-handle.x,p.y-handle.y)<=.5) return id
    }
    function inGroup(p:Point) {
      const group=snapshot().group
      return group?.mode==='selected' && (at(group.block.buildings,p) || lineAt(group.block.links,p))
    }
    let frame = 0
    let animation = 0
    let blink = 0
    let hudBottom=0
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)')
    let flight=0
    const motion=particleMotion(liveBelts)
    function animate(time:number) {
      clearTimeout(blink)
      animation=0
      const {analysis,report,stats}=snapshot()
      if(analysis || report) {
        particles.clearRect(0,0,canvas.clientWidth,canvas.clientHeight)
        return
      }
      drawParticles(particles,cam,time,motion,paint)
      historyLog.sample(snapshot(),liveBelts.seconds)
      const alerts=stats.missingFluids.size>0
      if(alerts) drawFluidWarnings(particles,cam,hover,reducedMotion.matches || time%1200<600,hudBottom)
      if(snapshot().layers.motion && stats.flow.some(n=>n>0)) animation=requestAnimationFrame(animate)
      else if(alerts && !reducedMotion.matches) {
        // A stopped factory only needs a repaint when the warning changes.
        blink=window.setTimeout(paintOverlay,600-time%600)
      }
    }
    function paintOverlay() {
      if(!animation) animation=requestAnimationFrame(animate)
    }
    function paint() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(time => {
        draw(ctx, cam, hover, paint, drag?.moved?drag:undefined)
        if(!animation) animate(time)
      })
    }
    refresh.current = paint
    // Fit only when selecting or restoring a plot. Normal edits, analysis
    // and resizing the window should not undo the user's pan and zoom.
    function viewport() {
      const header=document.querySelector('header')!.getBoundingClientRect()
      const footer=document.querySelector('footer')?.getBoundingClientRect()
      const manual=document.getElementById('manual')?.getBoundingClientRect()
      const narrow=window.matchMedia('(max-width: 800px)').matches
      const left=0
      const right=!narrow && manual?manual.left:canvas.clientWidth
      const top=header.bottom
      const bottom=narrow && manual?manual.top:footer?.top??canvas.clientHeight
      return {left,right,top,bottom}
    }
    turnView.current=()=>{
      if(drag || snapshot().report) return
      cancelAnimationFrame(flight)
      const {left,right,top,bottom}=viewport()
      const pointer=hover && screen(cam,hover)
      rotateView(cam,{x:(left+right)/2,y:(top+bottom)/2})
      hover=pointer && world(cam,pointer)
      setAngle(cam.angle)
      paint()
    }
    framePlot.current=()=>{
      const {plot,buildings,links}=snapshot()
      cancelAnimationFrame(flight)
      hover=null
      const {left,right,top,bottom}=viewport()
      let x=0,y=0,w=plot as number,h=plot as number
      if(!plot) {
        x=y=Infinity
        w=h=-Infinity
        function include(p:Point,width=1,height=1) {
          x=Math.min(x,p.x)
          y=Math.min(y,p.y)
          w=Math.max(w,p.x+width)
          h=Math.max(h,p.y+height)
        }
        for(const [id,b] of buildings) include(position(id),size(b).w,size(b).h)
        for(const l of links) for(const p of l.cells) include(p)
        w-=x
        h-=y
      }
      const swap=cam.angle%180
      const pad=plot?64:40
      cam.zoom=Math.max(.025,Math.min(1,(right-left-pad)/(CELL*(swap?h:w)),(bottom-top-pad)/(CELL*(swap?w:h))))
      const center=screen({...cam,x:0,y:0},{x:x+w/2,y:y+h/2})
      cam.x=Math.round((left+right)/2-center.x)
      cam.y=Math.round((top+bottom)/2-center.y)
      setZoom(cam.zoom)
      paint()
    }
    center.current=target=>{
      cancelAnimationFrame(flight)
      if(!target) return
      hover=null
      const panel=document.getElementById('manual')
      const narrow=window.matchMedia('(max-width: 800px)').matches
      const w=narrow||!panel?canvas.clientWidth:panel.offsetLeft
      const h=narrow&&panel?panel.offsetTop:canvas.clientHeight
      const c=screen(cam,targetCenter(target))
      const dx=w/2-c.x
      const dy=(h+document.querySelector('header')!.getBoundingClientRect().bottom)/2-c.y
      const start=performance.now(), origin={...cam}
      const reduced=reducedMotion.matches
      function move(time:number) {
        const t=reduced?1:Math.min(1,Math.max(0,(time-start)/380))
        const k=1-(1-t)**3
        cam.x=origin.x+dx*k
        cam.y=origin.y+dy*k
        paint()
        if(t<1) flight=requestAnimationFrame(move)
      }
      flight=requestAnimationFrame(move)
    }
    function resize() {
      hudBottom=document.querySelector('header')!.getBoundingClientRect().bottom
      const ratio = window.devicePixelRatio
      canvas.width = Math.round(canvas.clientWidth * ratio)
      canvas.height = Math.round(canvas.clientHeight * ratio)
      ctx.setTransform(ratio,0,0,ratio,0,0)
      particles.canvas.width = canvas.width
      particles.canvas.height = canvas.height
      particles.setTransform(ratio,0,0,ratio,0,0)
      paint()
    }
    function point(e:MouseEvent) {
      return world(cam,{x:e.clientX,y:e.clientY})
    }
    function cell(e: MouseEvent) {
      const p=point(e)
      return {x:Math.floor(p.x),y:Math.floor(p.y)}
    }
    function startDrag() {
      if(!drag || drag.moved) return
      drag.moved=true
      if(drag.building) beginBuildingMove(drag.building.id,drag.building.grab)
    }
    canvas.oncontextmenu = e => e.preventDefault()
    canvas.ondblclick = e => {
      const {analysis,report,tool}=snapshot()
      if(e.button!==0 || analysis || report || tool==='erase' || tool==='box' || deleteHeld) return
      const line=visibleLineAt(cell(e))
      if(line) selectLine(line)
    }
    canvas.onpointerdown = e => {
      if (drag || e.button > 2) return
      e.preventDefault()
      canvas.focus({preventScroll:true})
      cancelAnimationFrame(flight)
      canvas.setPointerCapture(e.pointerId)
      const finishing=!!snapshot().start
      if(!deleteHeld&&!snapshot().analysis&&e.button===0&&isLine(snapshot().tool)&&!finishing) connect(point(e))
      const {buildings,tool,analysis,group}=snapshot()
      drag = { start:e, origin:{...cam}, moved:false,finishing,deleting:deleteHeld,pan:e.button!==0 || !!analysis }
      if(e.button===0 && tool==='box' && !analysis) {
        drag.deleting=false
        if(inGroup(cell(e))) drag.grab=cell(e)
        else if(!group || group.mode==='selected') drag.box=point(e)
      }
      if(e.button===0 && tool!=='box' && tool!=='erase' && !isLine(tool) && !analysis && !deleteHeld) {
        const p=cell(e), id=at(buildings,p)
        const b=buildings.get(id)
        if(b && isCore(b.kind) && ports(id,b).some(v=>v.out && key(v)===key(p))) drag.outlet=p
        else if(b && handleAt(point(e))) drag.wire=id
        else if(b) {
          drag.building={id,grab:p}
          hover=point(e)
        }
        else if(tool==='select' && !visibleLineAt(p)) drag.pan=true
      }
    }
    canvas.onpointermove = e => {
      if (drag) {
        const { start, origin } = drag
        if(e.pointerId!==start.pointerId) return
        const dx = e.clientX - start.clientX, dy = e.clientY - start.clientY
        if (Math.hypot(dx,dy) >= 4) startDrag()
        if(drag.moved && drag.outlet && snapshot().tool==='select') {
          choose('belt')
          connect(drag.outlet)
        }
        if (drag.moved && drag.pan) {
          canvas.style.cursor = 'grabbing'
          cam.x = origin.x + dx
          cam.y = origin.y + dy
        }
      }
      hover = point(e)
      if(!drag) {
        const {buildings,tool,analysis}=snapshot()
        canvas.style.cursor=!analysis && tool==='select' && handleAt(hover)?'crosshair':!analysis && (tool==='box'?inGroup(cell(e)):
          tool!=='erase' && !isLine(tool) && at(buildings,cell(e)))?'grab':''
      } else if((drag.building || drag.grab) && drag.moved) canvas.style.cursor='grabbing'
      paint()
    }
    function release() {
      cancelBuildingMove()
      drag = null
      canvas.style.cursor = ''
      paint()
    }
    canvas.onpointercancel = e => { if(drag?.start.pointerId===e.pointerId) release() }
    canvas.onpointerup = e => {
      if (!drag || drag.start.pointerId!==e.pointerId) return
      if(snapshot().analysis || drag.pan && drag.moved) return release()
      if(snapshot().tool==='box' && drag.start.button===0) {
        if(drag.grab) {
          if(drag.moved) placeGroup(point(e),drag.grab)
        } else if(drag.box) selectBox(drag.moved?drag.box:point(e),point(e))
        else click(cell(e))
      } else if(drag.deleting && drag.start.button===0) {
        if(!drag.moved) erase(cell(e))
      } else if(drag.moved && drag.wire) {
        const target=at(snapshot().buildings,cell(e))
        if(target && target!==drag.wire) pairPipes(drag.wire,target)
      } else if(drag.moved && drag.building) {
        const {buildings}=snapshot(), target=at(buildings,cell(e))
        const a=buildings.get(drag.building.id), b=buildings.get(target)
        if(target!==drag.building.id && a && b && machines[a.kind].pipeDepot && machines[b.kind].pipeDepot)
          pairPipes(drag.building.id,target)
        else moveBuilding(point(e))
      }
      else if(drag.start.button===0&&isLine(snapshot().tool)) {
        if(snapshot().start&&(drag.finishing||drag.moved)) {
          connect(point(e))
          // A shortcut drag should leave the next socket clickable.
          if(drag.outlet && !snapshot().start && snapshot().tool==='belt') choose('select')
        }
      } else if (!drag.moved) {
        if (drag.start.button === 0) click(cell(e))
        if (drag.start.button === 2) erase(cell(e))
      }
      release()
    }
    canvas.onpointerleave = () => { hover = null; paint() }
    canvas.onwheel = e => {
      e.preventDefault()
      cancelAnimationFrame(flight)
      if (drag && !drag.building && !drag.grab && !drag.wire) return
      const delta = e.deltaY * (e.deltaMode ? 16 : 1)
      const zoom = Math.min(4, Math.max(.025, cam.zoom * Math.exp(-delta * .0015)))
      cam.x = e.clientX - (e.clientX - cam.x) * zoom / cam.zoom
      cam.y = e.clientY - (e.clientY - cam.y) * zoom / cam.zoom
      cam.zoom = zoom
      hover = point(e)
      setZoom(zoom)
    }
    const panKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight'])
    const movementKey=(e:KeyboardEvent)=>e.code || (e.key.length===1?'Key'+e.key.toUpperCase():e.key)
    const editing=(target:EventTarget|null)=>target instanceof HTMLElement &&
      (target.matches('input,select,textarea') || target.isContentEditable)
    const held=new Set<string>()
    let panFrame=0, lastPan=0
    function stopPan() {
      held.clear()
      cancelAnimationFrame(panFrame)
      panFrame=0
    }
    function pan(time:number) {
      if(!held.size || editing(document.activeElement) || snapshot().report ||
         document.querySelector('dialog[open],:popover-open')) return stopPan()
      const dt=Math.max(0,Math.min(time-lastPan,50))
      lastPan=time
      const down=(key:string,arrow:string)=>Number(held.has(key)||held.has(arrow))
      const dx=down('KeyA','ArrowLeft')-down('KeyD','ArrowRight')
      const dy=down('KeyW','ArrowUp')-down('KeyS','ArrowDown')
      if(!drag?.pan && (dx||dy)) {
        cancelAnimationFrame(flight)
        const pointer=hover && screen(cam,hover)
        const step=dt*.65/Math.hypot(dx,dy)
        cam.x+=dx*step
        cam.y+=dy*step
        hover=pointer && world(cam,pointer)
        paint()
      }
      panFrame=requestAnimationFrame(pan)
    }
    function keyboard(e: KeyboardEvent) {
      if(document.querySelector('#exchange[open],#about[open]')) return
      const r=e.code==='KeyR'||e.key.toLowerCase()==='r'
      if(r && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        if(!e.repeat) turnView.current()
        return
      }
      if(e.key==='F10' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        if(!e.repeat && !drag) {
          document.querySelector<HTMLElement>(':popover-open')?.hidePopover()
          toggleReport()
        }
        return
      }
      if(snapshot().report || document.querySelector(':popover-open')) return
      if(editing(e.target)) return
      const shortcut=(letter:string)=>e.code==='Key'+letter || e.key.toUpperCase()===letter
      // Claim the browser's bookmark shortcut only for a live selection.
      const duplicate=shortcut('D') || e.key.toLowerCase()==='в'
      if(!drag && !snapshot().analysis && !e.shiftKey && !e.altKey && (e.ctrlKey || e.metaKey)) {
        if(duplicate && snapshot().group?.mode==='selected') {
          e.preventDefault()
          e.stopPropagation()
          if(!e.repeat) copyGroup(true)
          return
        }
        if(shortcut('V')) {
          if(!e.repeat && pasteGroup()) e.preventDefault()
        } else if(snapshot().group?.mode==='selected' && shortcut('C')) {
          e.preventDefault()
          if(!e.repeat) copyGroup()
        }
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const code=movementKey(e)
      if(panKeys.has(code)) {
        e.preventDefault()
        held.add(code)
        if(!panFrame) {
          lastPan=performance.now()
          panFrame=requestAnimationFrame(pan)
        }
        return
      }
      if(e.key==='Tab'&&!e.shiftKey) {
        e.preventDefault()
        if(!e.repeat&&!drag) toggleAnalysis()
        return
      }
      if(e.repeat) return
      if(snapshot().analysis) {
        if(e.key==='Escape') toggleAnalysis()
        return
      }
      if(drag?.wire) {
        if(e.key==='Escape') release()
        return
      }
      if(drag?.building) {
        if(r && !e.shiftKey) {
          e.preventDefault()
          startDrag()
          rotate()
        }
        if(e.key==='Escape') release()
        return
      }
      if(!drag && !e.shiftKey && shortcut('X')) {
        e.preventDefault()
        choose('box')
        return
      }
      if(snapshot().tool==='box') {
        if(e.key==='Escape') {
          release()
          choose('select')
          return
        }
        const flip=shortcut('F') || e.key.toLowerCase()==='а'
        if((r || flip) && !e.shiftKey && (!drag || drag.grab)) {
          e.preventDefault()
          if(drag?.grab) {
            moveGroup()
            drag.moved=true
          }
          transformGroup(flip?'flip':'rotate')
          return
        }
        if(drag) return
        if(e.key==='Delete' || e.key==='Backspace') {
          e.preventDefault()
          deleteGroup()
          return
        }
      }
      if (r && !e.shiftKey) rotate()
      if (!drag && !e.shiftKey) {
        if (e.code==='KeyE' || e.key.toLowerCase()==='e') choose('belt')
        if (e.code==='KeyQ' || e.key.toLowerCase()==='q') choose('pipe')
      }
      if (e.key === 'Escape') choose('select')
      if (e.key === 'Delete') {
        e.preventDefault()
        deleteHeld=true
        if(snapshot().selected||snapshot().line) remove()
        else if(hover) erase({x:Math.floor(hover.x),y:Math.floor(hover.y)})
      }
    }
    function releaseKeys(e:Event) {
      if(e instanceof KeyboardEvent) held.delete(movementKey(e))
      if(e.type==='blur' || !held.size) stopPan()
      if(e.type==='blur' && drag) release()
      if(e.type==='blur' || (e instanceof KeyboardEvent && e.key==='Delete')) deleteHeld=false
    }
    window.addEventListener('keyup', releaseKeys,true)
    window.addEventListener('blur', releaseKeys)
    window.addEventListener('keydown', keyboard, true)
    window.addEventListener('resize', resize)
    reducedMotion.addEventListener('change',paintOverlay)
    resize()
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(animation)
      clearTimeout(blink)
      cancelAnimationFrame(flight)
      reducedMotion.removeEventListener('change',paintOverlay)
      stopPan()
      window.removeEventListener('keyup', releaseKeys,true)
      window.removeEventListener('blur', releaseKeys)
      window.removeEventListener('keydown', keyboard, true)
      window.removeEventListener('resize', resize)
    }
  }, [])
  useEffect(() => framePlot.current(), [state.viewReset])
  useEffect(() => refresh.current(), [state])
  return <>
    <canvas ref={ref} tabIndex={-1} aria-label={t('factoryLayout')} className={'fixed inset-0 w-full h-full touch-none outline-none '+(state.analysis?'cursor-grab':'cursor-crosshair')} />
    <canvas ref={overlay} aria-hidden="true" className="fixed inset-0 w-full h-full pointer-events-none" />
    <button className="view-turn" aria-label={t('rotateViewClockwise')} title={t('rotateViewCtrlR')}
      aria-keyshortcuts="Control+R" onClick={()=>turnView.current()}><RotateCw size={17}/>{angle}°</button>
  </>
}
