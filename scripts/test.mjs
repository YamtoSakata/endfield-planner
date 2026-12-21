import {testUpdate} from './update-test.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {testSolver} from './solver-test.mjs'
import {testAnalysis} from './analysis-test.mjs'
import {testPlot} from './plot-test.mjs'
import {testFactories} from './factories-test.mjs'
import {testCore} from './core-test.mjs'
import {testLocations} from './location-test.mjs'
import {testLines} from './line-test.mjs'
import {testSelection} from './selection-test.mjs'
import {testCollision} from './collision-test.mjs'
import {testExchange} from './exchange-test.mjs'

const server = await createServer({server:{middlewareMode:true,hmr:false}})
try {
  await testUpdate(server)
  await testSolver(server)
  await testAnalysis(server)
  await testCore(server)
  await testPlot(server)
  await testLocations(server)
  await testCollision(server)
  await testLines(server)
  await testSelection(server)
  await testFactories(server)
  await testExchange(server)
  const {simulate} = await server.ssrLoadModule('/src/simulation.ts')
  const {presets} = await server.ssrLoadModule('/src/technology.ts')
  const {recipes,resources,facilities,availableItems} = await server.ssrLoadModule('/src/data/database.ts')
  const {setLanguage}=await server.ssrLoadModule('/src/i18n.ts')
  const {machines}=await server.ssrLoadModule('/src/data/database.ts')
  for(const lang of ['en','ru']) {
    setLanguage(lang)
    for(const entry of [...resources,...facilities,...recipes]) {
      assert.ok(entry.name && entry.name!==entry.id,entry.id)
      if(lang==='en') assert.doesNotMatch(entry.name,/[а-яё]/i)
    }
    assert.equal(machines.pac.name,lang==='en'?'PAC':'ПБА')
    assert.equal(machines.pipe_inlet_dual.name,lang==='en'?'Distribution Pipeline Inlet':'Распределяющий подвод трубопровода')
  }
  assert.equal(resources.length,267)
  assert.equal(facilities.length,45)
  const {groups}=await server.ssrLoadModule('/src/ui/Toolbar.tsx')
  assert.equal(groups.length,7)
  assert.deepEqual(groups.flatMap(g=>g[2]).sort(),[...facilities.map(f=>f.id),'pipe','belt'].sort())
  assert.deepEqual(groups[0][2],['belt','pipe','splitter','merger','bridge'])
  assert.deepEqual(groups[1][2],['miner_1','miner_2','miner_3','pump_1','pump_2','gas_pump_1'])
  assert.deepEqual(groups[2][2].filter(id=>id.startsWith('pipe_')),['pipe_inlet','pipe_outlet','pipe_inlet_dual','pipe_outlet_dual'])
  for(const kind of ['planter_1','seedcollector_1','vaporizer_1','magic_spawner_1','magic_spawner_2','gas_reactor_1'])
    assert.ok(groups[4][2].includes(kind))
  assert.deepEqual(groups[6][2],['wonder_supply_port_1'])
  for(const kind of ['source','sink','liquid_clean_gate_1']) assert.ok(!facilities.some(f=>f.id===kind))
  const liquids=availableItems('pump_1')
  assert.ok(liquids.some(i=>i.id==='item_liquid_sewage'))
  assert.deepEqual(liquids,resources.filter(i=>i.phase==='liquid'))
  for(const kind of ['pipe_inlet','pipe_inlet_dual'])
    assert.deepEqual(availableItems(kind),resources.filter(i=>i.phase!=='solid'))
  assert.deepEqual(Object.values(presets).map(t=>[t.pac,t.belt,t.pipe,t.depotIn,t.depotOut]),[
    [200,30,30,30,30],[200,60,60,30,30],[200,120,120,60,60],[200,120,120,60,60]
  ])
  for(const preset of Object.values(presets)) assert.ok(Object.values(preset).every(Number.isFinite))
  assert.equal(recipes.length,473)
  assert.ok(!recipes.some(r=>r.facilityId==='liquid_clean_gate_1'))
  for(const r of recipes) {
    for(const f of [...r.inputs,...r.outputs])
      assert.ok(Math.abs(f.perMinute*r.craftingTime-60*f.amount)<1e-8)
  }
  const input = resource=>({kind:'source',resource,rotation:0})
  const {ports,route,portKey}=await server.ssrLoadModule('/src/network.ts')
  const {size}=await server.ssrLoadModule('/src/types.ts')
  const {analyze}=await server.ssrLoadModule('/src/engine/analysis.ts')
  const {resourceReport}=await server.ssrLoadModule('/src/engine/report.ts')
  const unit=kind=>({kind,rotation:0})
  const rigs=new Map([['0,0',unit('miner_1')],['10,0',unit('miner_2')],['13,0',unit('miner_3')]])
  assert.deepEqual([...simulate(rigs).covered],['0,0'])
  rigs.set('10,3',unit('pylon'))
  assert.equal(simulate(rigs).demand,15)
  for(const suffix of ['','_dual']) {
    const source={...unit('pipe_inlet'+suffix),resource:suffix?'item_gas_inert':'item_liquid_water'}
    const sink=unit('pipe_outlet'+suffix)
    const depth=suffix?5:3, offsets=suffix?[1,3]:[1]
    for(const node of [source,sink]) for(const rotation of [0,90,180,270]) {
      const b={...node,rotation}, out=node===source
      const {w,h}=size(b)
      assert.deepEqual([w,h],rotation%180?[depth,3]:[3,depth])
      const side=((out?0:2)+rotation/90)%4
      const ps=ports('0,0',b)
      assert.deepEqual(ps.map(p=>[p.mode,p.side,p.out]),offsets.map(()=>['pipe',side,out]))
      assert.deepEqual(ps.map(p=>side%2?p.x:p.y).sort(),offsets)
      for(const p of ps) assert.equal(side%2?p.y:p.x,[w-1,h-1,0,0][side])
    }
    const plan=new Map([['0,0',source],['7,0',sink],['4,4',unit('pylon')]])
    const outs=ports('0,0',source), ins=ports('7,0',sink)
    assert.equal(outs.length,suffix?2:1)
    assert.equal(ins.length,outs.length)
    const pipes=[]
    outs.forEach((from,i)=>{
      const to=ins[i]
      const cells=route(plan,pipes,from,to)
      assert.equal(cells.length,4)
      pipes.push({from,to,cells})
    })
    for(const tech of [...Object.values(presets),{...presets.II,pipe:10}]) {
      for(let count=1;count<=pipes.length;count++) {
        const lines=pipes.slice(0,count)
        const supplied=simulate(plan,lines,tech)
        const rate=Math.min(tech.pipe,tech.depotIn,tech.depotOut)
        assert.deepEqual(supplied.flow,lines.map(()=>rate))
        assert.equal(supplied.drawn['0,0'],count*rate)
        assert.equal(supplied.sourceLimits['0,0'],count*rate)
        assert.equal(supplied.exports['7,0'][source.resource],count*rate)
        const analysis=analyze(plan,lines,tech,supplied)
        for(const id of ['0,0','7,0']) assert.equal(analysis.marks.get(id).load,count/pipes.length)
        assert.equal(analysis.inputs[0].rate,count*rate)
        assert.deepEqual(analysis.outputs,[])
        const [row]=resourceReport(plan,supplied)
        assert.equal(row.category,'fluid')
        assert.equal(row.current.production,count*rate)
        assert.equal(row.theoretical.production,count*rate)
      }
    }
    pipes[0].limit=12.375
    assert.equal(simulate(plan,pipes).drawn['0,0'],suffix?42.375:12.375)
    for(const field of ['depotIn','depotOut'])
      assert.deepEqual(simulate(plan,pipes,{...presets.II,[field]:4}).flow,pipes.map(()=>4))
  }
  for(const f of facilities) for(const rotation of [0,90,180,270]) {
    const ps=ports('0,0',{kind:f.id,rotation})
    assert.equal(new Set(ps.map(portKey)).size,ps.length)
  }
  const factory=new Map([
    ['0,0',input('item_iron_ore')],['3,5',{...unit('furnance_1'),recipe:'furnance_iron_nugget_1'}],
    ['2,5',unit('pylon')],['6,12',unit('pac')],['3,10',unit('sink')]
  ])
  const port=(id,side,mode='belt')=>ports(id,factory.get(id)).find(p=>p.side===side&&p.mode===mode)
  const link=(from,to,limit=60)=>({from,to,limit,tier:60,cells:[]})
  const a=link(port('0,0',1),port('3,5',3),15)
  const b=link(port('3,5',1),port('3,10',3))
  assert.equal(route(factory,[],a.from,port('3,5',2,'pipe')),null)
  a.cells=route(factory,[],a.from,a.to)
  assert.ok(a.cells.length>3)
  assert.equal(route(factory,[a],a.from,a.to),null)
  const distant={...a.to,id:'',x:401,y:2}
  assert.equal(route(factory,[],a.from,distant).length,401)
  assert.deepEqual(simulate(factory).loads,{})
  assert.deepEqual(simulate(factory,[a,b]).flow,[15,15])
  factory.delete('6,12')
  assert.deepEqual(simulate(factory,[a,b]).flow,[0,0])
  factory.set('6,0',input('item_proc_battery_1'))
  factory.set('6,4',{...unit('power_station_1'),recipe:'burn_item_proc_battery_1'})
  const fuel=link(port('6,0',1),port('6,4',3))
  assert.equal(simulate(factory,[a,b,fuel]).generation,220)
  assert.equal(simulate(factory,[a,b,fuel],presets.I).generation,220)
  factory.delete('2,5')
  assert.equal(simulate(factory,[a,b,fuel]).generation,0)
  factory.clear()
  factory.set('0,0',unit('pylon'))
  factory.set('1,1',unit('bridge'))
  factory.set('-4,0',input('item_iron_ore'))
  factory.set('0,-4',input('item_copper_bottle'))
  factory.set('3,1',unit('sink'))
  factory.set('0,4',unit('sink'))
  const edge=(from,d,to,e)=>link(port(from,d),port(to,e))
  const cross=[edge('-4,0',1,'1,1',2),edge('0,-4',1,'1,1',3),edge('1,1',0,'3,1',3),edge('1,1',1,'0,4',3)]
  assert.deepEqual(simulate(factory,cross,presets.III).exports,{'3,1':{item_iron_ore:60},'0,4':{item_copper_bottle:60}})
  factory.set('1,1',unit('splitter'))
  const split=[cross[0],...cross.slice(2)]
  assert.deepEqual(simulate(factory,split,presets.III).flow,[60,30,30])
  assert.deepEqual(simulate(factory,split,presets.I).flow,[30,15,15])
  factory.set('1,1',unit('merger'))
  const merged=[cross[0],cross[1],{...cross[2],tier:120,limit:120}]
  const conflict=simulate(factory,merged,{...presets.III,depotIn:120})
  assert.deepEqual(conflict.flow,[0,0,0])
  assert.ok(conflict.mixed.has('1,1') && conflict.constraints[2].mixed)
  factory.set('0,-4',input('item_iron_ore'))
  assert.deepEqual(simulate(factory,merged,{...presets.III,depotIn:120}).flow,[60,60,120])
  assert.deepEqual(simulate(factory,merged,presets.III).flow,[30,30,60])
  factory.clear()
  factory.set('0,0',input('item_liquid_water'))
  factory.set('6,0',unit('sink'))
  factory.set('4,2',unit('pylon'))
  const pipe=link(port('0,0',0,'pipe'),port('6,0',2,'pipe'),42)
  assert.equal(route(factory,[],pipe.from,pipe.to).length,3)
  assert.deepEqual(simulate(factory,[pipe],presets.III).flow,[42])
  assert.deepEqual(simulate(factory,[pipe],presets.II).flow,[30])
  const autoPipe={from:pipe.from,to:pipe.to,cells:[]}
  const highPorts={...presets.IV,depotIn:150,depotOut:130}
  for(const tech of Object.values(presets)) {
    const stats=simulate(factory,[autoPipe],{...tech,depotIn:150,depotOut:130})
    assert.equal(stats.flow[0],tech.pipe)
    assert.deepEqual(stats.constraints[0].binding,['pipe'])
    assert.ok(stats.constraints[0].saturated)
  }
  factory.set('0,0',input('item_gas_inert'))
  assert.equal(simulate(factory,[autoPipe],presets.III).flow[0],60)
  assert.equal(simulate(factory,[autoPipe],highPorts).flow[0],120)
  factory.set('0,0',input('item_liquid_acid'))
  assert.equal(simulate(factory,[autoPipe],presets.III).flow[0],60)
  assert.equal(simulate(factory,[autoPipe],highPorts).flow[0],120)
  assert.deepEqual(simulate(factory,[edge('0,0',1,'6,0',3)]).flow,[0])
  factory.set('0,0',input('item_iron_ore'))
  assert.deepEqual(simulate(factory,[pipe]).flow,[0])
  factory.set('0,0',{...unit('unloader_1'),resource:'item_iron_ore'})
  factory.set('6,0',unit('loader_1'))
  const depot=[{from:port('0,0',1),to:port('6,0',3),cells:[]}]
  assert.deepEqual(simulate(factory,depot,presets.III).flow,[60])
  assert.deepEqual(simulate(factory,depot,{...highPorts,depotOut:48}).flow,[48])
  assert.deepEqual(simulate(factory,depot,{...highPorts,depotIn:27}).flow,[27])
  assert.deepEqual(simulate(factory,depot,{...highPorts,belt:95}).flow,[95])
  factory.set('3,4',unit('pac'))
  factory.set('6,4',unit('sub_pac'))
  assert.equal(simulate(factory,depot,presets.II).generation,400)
  assert.equal(simulate(factory,depot,presets.III).generation,400)
  assert.equal(simulate(factory,depot,{...highPorts,pac:88,subPac:99}).generation,187)
  const editor = await server.ssrLoadModule('/src/store.ts')
  const cell = (x,y)=>editor.click({x,y})
  const connect = (x,y)=>editor.connect({x,y})
  const state=editor.snapshot
  editor.moveCore({x:50,y:50})
  for(const stage of ['I','II']) {
    editor.selectStage(stage)
    for(const f of facilities) {
      editor.choose(f.id)
      if(f.id==='pac'||f.id==='sub_pac') assert.equal(state().notice,'На площадке должен находиться один ПБА / Суб-ПБА')
      else assert.equal(state().tool,f.id)
    }
  }
  // Stubs occupy cells, never deliver goods and survive cancellation.
  editor.choose('source')
  cell(0,0)
  cell(0,0)
  editor.configure({resource:'item_iron_ore'})
  editor.choose('pylon')
  cell(5,1)
  editor.choose('belt')
  editor.settings({tier:30,limit:17})
  connect(1,1)
  connect(1,3)
  const stub=state().links[0]
  assert.deepEqual(stub.cells,[{x:1,y:2},{x:1,y:3}])
  assert.deepEqual(state().stats.flow,[0])
  assert.deepEqual(state().stats.exports,{})
  editor.toggleAnalysis()
  const dead=state().analysis.findings.find(f=>f.text==='Линия не доведена до потребителя (тупик)')
  assert.equal(dead.target,'edge:0')
  const {targetCenter}=await server.ssrLoadModule('/src/canvas/analysis.ts')
  assert.deepEqual(targetCenter(dead),{x:1.5,y:3.5})
  editor.toggleAnalysis()
  editor.choose('pipe')
  connect(1,3)
  assert.equal(state().start,null)
  editor.choose('belt')
  connect(1,2)
  assert.equal(state().start.y,2)
  editor.choose('belt')
  connect(1,3)
  editor.choose('select')
  assert.equal(state().links[0],stub)
  editor.choose('belt')
  connect(1,3)
  editor.selectStage('III')
  connect(4,3)
  assert.deepEqual(state().links[0].cells,[...stub.cells,{x:2,y:3},{x:3,y:3},{x:4,y:3}])
  editor.choose('sink')
  cell(3,6)
  editor.choose('belt')
  connect(4,3)
  connect(4,6)
  assert.equal(state().links.length,1)
  assert.equal(state().links[0].tier,30)
  assert.deepEqual(state().stats.flow,[17])
  editor.toggleAnalysis()
  assert.ok(!state().analysis.findings.some(f=>f.label==='Тупик'))
  editor.toggleAnalysis()
  const reset=()=>{
    editor.choose('select')
    for(const id of state().buildings.keys()) editor.remove(id)
    assert.equal(state().links.length,0)
    editor.selectStage('II')
  }
  reset()
  for(const kind of ['splitter','merger','bridge','sink']) {
    editor.choose('source')
    cell(0,0)
    editor.choose('pipe')
    connect(2,1)
    connect(4,1)
    editor.choose(kind)
    cell(4,kind==='sink'?0:1)
    assert.equal(state().links[0].to.id,'')
    assert.equal(state().links[0].cells.length,2)
    cell(5,kind==='sink'?0:1)
    assert.equal(state().links[0].to.id,kind==='sink'?'5,0':'5,1')
    assert.equal(state().links[0].to.mode,'pipe')
    assert.deepEqual(state().links[0].cells,[{x:3,y:1},{x:4,y:1}])
    reset()
  }
  editor.choose('source')
  cell(0,0)
  editor.choose('belt')
  connect(1,1)
  connect(1,3)
  editor.choose('furnance_1')
  cell(0,4)
  assert.equal(state().links[0].to.id,'0,4')
  reset()
  function place(kind,x,y,configuration) {
    editor.choose(kind)
    cell(x,y)
    if(configuration) {
      cell(x,y)
      editor.configure(configuration)
    }
  }
  editor.selectStage('I')
  place('source',0,4,{resource:'item_liquid_acid'})
  place('source',5,0,{resource:'item_gas_inert',rotation:90})
  place('sink',9,4)
  place('sink',5,8,{rotation:90})
  place('pylon',0,0)
  place('pylon',8,6)
  editor.choose('pipe')
  connect(2,5)
  connect(3,5)
  editor.choose('select')
  editor.choose('pipe')
  connect(3,5)
  connect(4,5)
  place('bridge',5,5)
  editor.choose('pipe')
  connect(5.5,2.9)
  connect(5.5,5.1)
  connect(5.9,5.5)
  connect(9.1,5.5)
  connect(5.5,5.9)
  connect(5.5,8.1)
  assert.deepEqual(state().stats.exports,{'9,4':{item_liquid_acid:30},'5,8':{item_gas_inert:30}})
  reset()
  // Check the actual canvas labels too. Collision avoidance must not hide
  // one of two equal loads behind a recommendation on a nearby edge.
  place('source',12,1,{resource:'item_iron_ore'})
  place('pylon',6,6)
  place('pylon',18,4)
  place('splitter',13,4,{rotation:90})
  for(const x of [10,14]) {
    place('furnance_1',x,6,{recipe:'furnance_iron_nugget_1'})
    place('sink',x,10)
  }
  editor.choose('belt')
  connect(13,2)
  connect(13.5,4.1)
  for(const x of [10,14]) {
    connect(x===10?13.1:13.9,4.5)
    connect(x+1,6)
    connect(x+1,8)
    connect(x+1,10)
  }
  editor.toggleAnalysis()
  const {drawAnalysis}=await server.ssrLoadModule('/src/canvas/analysis.ts')
  const labels=[]
  const context=new Proxy({
    canvas:{clientWidth:1000,clientHeight:800},
    measureText:text=>({width:text.length*7}),
    fillText(text,x,y){labels.push({text,color:this.fillStyle,x,y})}
  },{get:(target,key)=>target[key]??(()=>{})})
  drawAnalysis(context,{x:0,y:0,zoom:1},null,()=>undefined)
  const half=labels.filter(l=>l.text==='50%' && l.y>180 && l.y<240)
  assert.equal(half.length,2,JSON.stringify(labels))
  assert.equal(half[0].color,half[1].color)
  assert.equal(half[0].y,half[1].y)
  editor.toggleAnalysis()
  reset()
  editor.choose('source')
  cell(0,0)
  cell(2,1)
  editor.configure({resource:'item_iron_ore'})
  editor.choose('furnance_1')
  cell(-2,0)
  assert.equal(editor.snapshot().buildings.size,2)
  cell(-3,0)
  assert.equal(editor.snapshot().buildings.size,2) // Fluid output against a wall
  cell(-4,0)
  cell(-2,2)
  editor.configure({recipe:'furnance_iron_nugget_1'})
  assert.deepEqual(editor.snapshot().stats.drawn,{})
  editor.remove()
  editor.choose('sink')
  cell(5,5)
  editor.choose('pipe')
  editor.connect({x:1,y:1})
  assert.equal(editor.snapshot().start,null)
  editor.choose('belt')
  editor.connect({x:1,y:1})
  editor.connect({x:6,y:5})
  assert.equal(editor.snapshot().links.length,1)
  editor.choose('pylon')
  cell(4,-4)
  place('pylon',8,3)
  editor.selectLine(editor.snapshot().links[0])
  assert.equal(state().stats.flow[0],30)
  assert.equal(state().stats.constraints[0].limits.belt,60)
  editor.selectStage('III')
  assert.equal(state().stats.constraints[0].limits.belt,120)
  assert.equal(state().stats.flow[0],60)
  editor.settings({limit:47})
  editor.selectStage('I')
  assert.equal(state().line.limit,47)
  assert.equal(state().stats.flow[0],30)
  editor.selectStage('III')
  assert.equal(state().stats.flow[0],47)
  assert.deepEqual(state().stats.constraints[0].binding,['limit'])
  editor.settings({})
  assert.equal(state().stats.flow[0],60)
  editor.customize('depotIn',39)
  assert.equal(state().stage,'custom')
  assert.equal(state().stats.flow[0],39)
  editor.selectStage('I')
  editor.choose('splitter')
  assert.equal(state().tool,'splitter')
  editor.selectStage('custom')
  assert.equal(state().tech.depotIn,39)
  editor.customize('depotIn',-1)
  assert.equal(state().tech.depotIn,39)
  editor.choose('select')
  cell(0,0)
  editor.rotate()
  assert.equal(state().buildings.get('0,0').rotation,0)
  assert.equal(editor.snapshot().links.length,1)
  editor.selectLine(state().links[0])
  editor.remove()
  editor.choose('select')
  cell(0,0)
  editor.rotate()
  assert.equal(state().buildings.get('0,0').rotation,90)
  editor.selectStage('III')
  // Connect real pipe ports through the editor, including mode locking.
  for(const y of [0,5]) {
    editor.choose('source')
    cell(20,y)
    cell(20,y)
    editor.configure({resource:'item_liquid_water'})
  }
  editor.choose('merger')
  cell(26,1)
  editor.choose('sink')
  cell(32,0)
  editor.choose('pylon')
  cell(25,7)
  place('pylon',20,-4)
  place('pylon',16,4)
  place('pylon',31,4)
  editor.choose('pipe')
  editor.connect({x:22.9,y:1.5})
  editor.connect({x:26.1,y:1.5})
  editor.choose('belt')
  assert.equal(editor.portAt({x:26.9,y:1.5},true),undefined)
  editor.choose('pipe')
  editor.connect({x:22.9,y:6.5})
  editor.connect({x:26.5,y:1.9})
  editor.connect({x:26.9,y:1.5})
  editor.connect({x:32.1,y:1.5})
  assert.deepEqual(state().stats.flow,[30,30,60])
  const {drawParticles}=await server.ssrLoadModule('/src/canvas/draw.ts')
  function sample(time,motion) {
    const points=[]
    const noop=()=>{}
    drawParticles({canvas:{},clearRect:noop,save:noop,restore:noop,translate:noop,scale:noop,
      beginPath:noop,fill:noop,stroke:noop,arc:(x,y)=>points.push({x,y})},{x:0,y:0,zoom:1},time,motion)
    return points.filter(p=>p.x>26 && p.y===1)
  }
  const initial=sample(0)
  assert.equal(initial.length,5)
  assert.ok(Math.abs(sample(100)[0].x-initial[0].x-.1)<1e-8)
  const motion=new WeakMap()
  const before=sample(1500,motion)
  editor.selectLine(state().links[2])
  editor.settings({limit:15})
  assert.ok(Math.abs(sample(1600,motion)[0].x-before[0].x-.05)<1e-8)
  const slower=sample(0)
  assert.equal(slower.length,2)
  assert.ok(Math.abs(sample(100)[0].x-slower[0].x-.05)<1e-8)
  editor.choose('select')
  cell(20,5)
  editor.configure({resource:'item_liquid_sewage'})
  assert.ok(state().stats.constraints[2].mixed)
  assert.deepEqual(sample(100),[])
  reset()
  place('source',0,0,{resource:'item_iron_ore'})
  place('sink',0,12)
  place('pylon',4,4)
  place('pylon',4,12)
  editor.selectStage('III')
  editor.choose('belt')
  connect(1,1)
  connect(1,12)
  const belt=state().links[0]
  const originalImage=globalThis.Image
  try {
    globalThis.Image=class { complete=true; naturalWidth=80; naturalHeight=100 }
    const sampleBelt=(time,motion)=>{
      const positions=[]
      const ctx=new Proxy({
        canvas:{clientWidth:800,clientHeight:800},
        drawImage(image,x,y,w,h){
          assert.ok(image.src.endsWith('/images/items/item_iron_ore.png'))
          assert.equal(w/h,.8)
          positions.push(y+h/2)
        }
      },{get:(target,key)=>target[key]??(()=>{})})
      drawParticles(ctx,{x:0,y:0,zoom:1},time,motion)
      return positions
    }
    editor.selectLine(belt)
    for(const limit of [60,30,15]) {
      editor.settings({limit})
      const first=sampleBelt(0)
      const density=1/(first[1]-first[0])
      const speed=(sampleBelt(100)[0]-first[0])/.1
      assert.ok(Math.abs(density*speed*60-limit)<1e-8)
    }
    const moving=new WeakMap()
    const last=sampleBelt(1200,moving)
    assert.ok(last.length>0)
    editor.customize('pac',0)
    place('furnance_1',8,6)
    assert.ok(state().stats.power>0)
    assert.deepEqual(sampleBelt(2000,moving),last)
    editor.remove('8,6')
    assert.deepEqual(sampleBelt(4000,moving),last)
    assert.notDeepEqual(sampleBelt(4100,moving),last)
    editor.remove('0,12')
    assert.deepEqual(sampleBelt(5000,moving),[])
  } finally {
    if(originalImage===undefined) delete globalThis.Image
    else globalThis.Image=originalImage
  }
  console.log('Database, routing, throughput, power and editor tests passed')
} finally { await server.close() }
