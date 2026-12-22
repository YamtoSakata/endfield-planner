import {createServer} from 'vite'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

// Exercise the real editor, canvas and inspector with routed, importable layouts.
// Run in a disposable Chrome profile so the local library stays untouched.
async function scenarios() {
  const ui=await import('/src/store.ts')
  const {newFactory}=await import('/src/blueprint.ts')
  const {parseBlueprint,blueprintJSON}=await import('/src/exchange.ts')
  const {ports,route}=await import('/src/network.ts')
  const {position}=await import('/src/types.ts')
  const {liveBelts}=await import('/src/engine/belts.ts')
  const wait=()=>new Promise(resolve=>setTimeout(resolve,100))
  const check=(test,msg)=>{if(!test) throw Error(msg)}
  const state=ui.snapshot
  const stats=()=>state().stats
  const text=()=>document.querySelector('aside')?.innerText??''
  const unit=(kind,rotation=0)=>({kind,rotation})
  const pump=(resource,rotation=0)=>({...unit('gas_pump_1',rotation),resource})
  const core='-10,-11',copper='item_copper_nugget',gas='item_gas_xiranite'
  function layout() {
    const f=newFactory('Gas scenario')
    f.buildings=new Map([[core,{...unit('pac'),resource:copper}]])
    function connect(a,b,mode='pipe',outSide,inSide,limit) {
      const socket=(id,out,side)=>ports(id,f.buildings.get(id),mode)
        .find(p=>p.out===out && p.mode===mode && (side===undefined||p.side===side))
      const from=socket(a,true,outSide),to=socket(b,false,inSide)
      const cells=route(f.buildings,f.links,from,to)
      check(cells,'route '+a+' → '+b)
      f.links.push({from,to,cells,limit})
    }
    async function open(id) {
      const parsed=await parseBlueprint(blueprintJSON(f))
      check(!ui.importFactory(parsed),'import')
      ui.choose('select')
      ui.click(position(id))
      await wait()
    }
    return {f,connect,open}
  }
  await wait()
  document.querySelector('.about-start')?.click()
  window.requestAnimationFrame=fn=>setTimeout(()=>fn(performance.now()),16)
  window.cancelAnimationFrame=clearTimeout
  const ctx=document.querySelector('canvas').getContext('2d')
  const outline=ctx.strokeRect.bind(ctx)
  const zones=new Set()
  ctx.strokeRect=(x,y,w,h)=>{
    if(w===h && [12,13].includes(w)) zones.add([x,y,w,ctx.getLineDash().length].join(','))
    outline(x,y,w,h)
  }
  const tab=async()=>{
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',code:'Tab',bubbles:true}))
    await wait()
  }
  const setLimit=async(index,limit)=>{
    ui.selectLine(state().links[index])
    ui.settings({limit})
    await wait()
  }
  {
    const {f,connect,open}=layout()
    f.buildings.set('0,0',{...unit('vaporizer_1'),recipe:'vaporize_item_gas_inert'})
    f.buildings.set('-5,0',pump('item_gas_inert'))
    f.buildings.set('3,2',{...unit('xiranite_oven_1'),recipe:'xiranite_oven_xiranite_powder_2'})
    f.buildings.set('3,8',unit('pylon'))
    connect('-5,0','0,0')
    await open('0,0')
    check(stats().flow[0]===6 && /Инерген/i.test(text()) && zones.has('-5,-5,13,0'),'gas 13×13 '+text()+' '+[...zones])
    check(zones.has('-1,4,12,0'),'pylon 12×12 '+[...zones])
    ui.click({x:3,y:8})
    await wait()
    check(text().includes('4×4'),'pylon inspector')
    const machine=id=>{
      check(stats().nominal[id],'missing '+id+' '+JSON.stringify([...state().buildings])+' '+state().notice)
      return stats().nominal[id]
    }
    check(machine('3,2').active,'inside')
    ui.beginBuildingMove('3,2',{x:3,y:2})
    ui.moveBuilding({x:4,y:2})
    await wait()
    check(!machine('4,2').active,'one tile beyond')
    await tab()
    check(document.querySelector('#manual') && state().analysis.marks.get('4,2').findings.some(m=>m.label==='Газовая среда'),'Tab gas diagnosis')
    await tab()
    ui.beginBuildingMove('4,2',{x:4,y:2})
    ui.moveBuilding({x:3,y:2})
    check(machine('3,2').active,'return inside')
    await setLimit(0,5)
    check(!machine('3,2').active && zones.has('-5,-5,13,2'),'inert gas below 6')
    await tab()
    check(state().analysis.marks.get('3,2').findings.some(m=>m.label==='Газовая среда'),'Tab low gas')
    await tab()
    // Repeat with full liquid and belt feeds and a real output to the PAC.
    f.buildings.get(core).resource='item_carbon_mtl'
    f.buildings.set('-4,3',{...unit('pump_1'),resource:'item_liquid_water'})
    f.buildings.set('-8,4',unit('pylon'))
    connect('-4,3','3,2')
    connect(core,'3,2','belt',0)
    connect('3,2',core,'belt',1,1)
    await open('3,2')
    check(stats().exports[core].item_xiranite_powder===30,'running oven '+stats().flow)
    await setLimit(0,5)
    check(!stats().exports[core].item_xiranite_powder,'oven below threshold')
    await setLimit(0,6)
    check(stats().exports[core].item_xiranite_powder===30,'oven restarted')
  }
  const origins=[['0,0',0,'-6,1'],['18,0',180,'26,1'],['9,-9',90,'10,-15'],['9,9',270,'10,15']]
  async function forge(types,loop=false) {
    const {f,connect,open}=layout()
    for(const [i,p] of types.entries()) {
      const [id,rotation,source]=origins[i]
      f.buildings.set(id,{...unit('magic_spawner_1',rotation),poles:[p]})
      f.buildings.set(source,pump(gas,rotation))
      connect(source,id)
    }
    f.buildings.set('13,-2',unit('merger',90))
    f.buildings.set('13,6',{...unit('splitter',90),filters:loop?{1:'item_copper_ming'}:undefined})
    connect('13,-2','13,6','belt')
    connect(core,'13,-2','belt',0,2)
    connect('13,6',core,'belt',2,1)
    if(loop) connect('13,6','13,-2','belt',0,0)
    await open('0,0')
  }
  await forge(['L'])
  document.querySelectorAll('aside .recipe-mode button[aria-pressed]')[1].click()
  await wait()
  check(stats().exports[core].item_copper_hui===6 && stats().exports[core][copper]===24 && text().includes('20%'),'T1 copper '+text())
  // Advance real motion in virtual time, force a success, then cut the gas.
  const sprites=new Set()
  const overlay=document.querySelector('canvas[aria-hidden]').getContext('2d')
  const image=overlay.drawImage.bind(overlay)
  overlay.drawImage=(img,...args)=>{sprites.add(img.src.split('/').pop());image(img,...args)}
  const random=liveBelts.random
  liveBelts.random=()=>0
  for(let i=0;i<650 && !sprites.has('item_copper_hui.png');i++) await wait()
  liveBelts.random=random
  const last=liveBelts.read().results.get('0,0')
  check(last?.checked>0 && last.converted===last.checked && sprites.has('item_copper_hui.png') &&
    text().includes('Преобразовано за импульс'),'pulse icon '+[...sprites]+' '+text())
  await setLimit(0,5)
  check(stats().flow[0]===0 && !stats().fields.size && stats().exports[core][copper]===30,'gas cutoff')
  let retained=false
  for(let i=0;i<150 && !retained;i++) {
    await wait()
    liveBelts.visit(state().links[3].from,item=>{if(item==='item_copper_hui') retained=true})
  }
  check(retained,'processed item lost after cutoff')
  await setLimit(0,6)
  check(stats().flow[0]===6 && stats().fields.size===25,'restored')
  for(const [types,kind,tier,chance] of [['LT','E',1,.4],['LTLT','E',2,.8],['LLLL','L',4,1]]) {
    await forge([...types])
    const field=stats().fields.get('11,2')
    check(field?.kind===kind && field.tier===tier && field.chance===chance && text().includes(chance*100+'%'),'stack '+types+' '+text())
  }
  await forge(['L'],true)
  check(stats().flow.join(',')==='6,30,6,6,24','loop '+stats().flow)
  {
    const {f,open,connect}=layout()
    f.buildings.set('0,0',{...unit('magic_spawner_2',90),poles:['L','T']})
    f.buildings.set('1,-5',pump(gas,90))
    connect('1,-5','0,0')
    await open('0,0')
    check(stats().flow[0]===6 && stats().fields.size===50 && stats().fields.get('0,9').kind==='L' && stats().fields.get('-9,0').kind==='T','rotated dual')
    document.querySelectorAll('aside .recipe-mode button[aria-pressed]')[2].click()
    await wait()
    check(stats().fields.get('-9,0').kind==='L' && stats().fields.get('0,9').kind==='L','side switch')
    ui.rotate()
    await wait()
    check(state().buildings.get('0,0').rotation===180 && text().includes('[-9,0]') &&
      text().includes('[0,-9]') && stats().fields.size===0,'both fields rotate and pipe detaches')
  }
  check(liveBelts.read().remaining<=10,'clock')
  document.querySelector('.settings-btn').click()
  await wait()
  document.querySelector('#technology > .planning-open').click()
  await wait()
  const planner=document.querySelector('#planning:popover-open')
  planner.querySelector('.planning-open').click()
  await wait()
  check(planner.innerText.includes('30/min · 5 kW') && planner.innerText.includes('2 / 0'),'iron plan')
  const input=planner.querySelector('details details')
  input.querySelector('summary').click()
  await wait()
  check(input.open && input.innerText.includes('30/min'),'iron input')
  planner.querySelector('input[type=checkbox]').click()
  await wait()
  check(planner.innerText.includes('30/min · 5 kW'),'power objective')
  const goal=planner.querySelector('select')
  goal.value='item_copper_enr_heng'
  goal.dispatchEvent(new Event('change',{bubbles:true}))
  await wait()
  check(/12\/min → Ксираген/.test(planner.innerText),'pair fuel '+planner.innerText)
  document.body.dataset.scenarios='passed'
}
const script='('+scenarios.toString()+')().catch(e=>document.body.dataset.failure=e.stack)'
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false,open:false},
  plugins:[{name:'gas-scenarios',transformIndexHtml(html){return html.replace('</body>','<script type="module">'+script+'</script></body>')}}]})
try {
  await server.listen()
  const {stdout}=await promisify(execFile)(join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),[
    '--headless','--disable-gpu','--no-first-run','--user-data-dir='+mkdtempSync(join(tmpdir(),'aic-gas-')),
    '--window-size=1440,900','--virtual-time-budget=100000','--dump-dom',server.resolvedUrls.local[0]
  ],{timeout:45000,maxBuffer:2**22})
  assert.ok(stdout.includes('data-scenarios="passed"'),stdout.match(/<body[^>]*>/)?.[0]??stdout.slice(0,500))
  console.log('Chrome: 12×12 power, 13×13 gas, Tab, pulse sprites, gas cutoff, E1/E2/L4, dual and return loop passed')
} finally {await server.close()}
