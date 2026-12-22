import assert from 'node:assert/strict'

export async function testPipelines(server) {
  const editor=await server.ssrLoadModule('/src/store.ts')
  const {snapshot,choose,click,createFactory,pairPipes,unpairPipe,selectBox,remove}=editor
  const {blueprintJSON,parseBlueprint}=await server.ssrLoadModule('/src/exchange.ts')
  const {placementError}=await server.ssrLoadModule('/src/selection.ts')
  const {simulate}=await server.ssrLoadModule('/src/simulation.ts')
  const {presets}=await server.ssrLoadModule('/src/technology.ts')
  const {ports,route}=await server.ssrLoadModule('/src/network.ts')
  const {autoRecipes}=await server.ssrLoadModule('/src/engine/solver.ts')
  const {analyze}=await server.ssrLoadModule('/src/engine/analysis.ts')
  const {resourceReport}=await server.ssrLoadModule('/src/engine/report.ts')
  const original=snapshot().activeId
  createFactory()
  const build=(kind,x,y)=>{choose(kind);click({x,y})}
  build('pipe_inlet',10,10)
  build('pipe_outlet',190,250)
  build('pipe_outlet',310,11)
  build('pipe_outlet_dual',30,10)
  build('pipe_inlet_dual',50,10)
  build('pipe_inlet',70,10)
  for(const [a,b] of [['10,10','310,11'],['30,10','10,10'],['50,10','190,250'],['10,10','70,10']]) {
    pairPipes(a,b)
    assert.equal(snapshot().stats.partners.size,0)
    assert.ok(snapshot().notice)
  }
  pairPipes('190,250','10,10') // 180² + 240² = 300²
  pairPipes('50,10','30,10')
  assert.equal(snapshot().links.length,0)
  assert.equal(snapshot().stats.partners.size,4)
  assert.equal(snapshot().stats.covered.size,snapshot().buildings.size)
  assert.equal(snapshot().stats.demand,0)
  editor.beginBuildingMove('190,250',{x:190,y:250})
  const {moving}=snapshot()
  assert.ok(placementError(moving.group,editor.buildingDestination(moving,{x:191,y:250}),0))
  editor.moveBuilding({x:191,y:250})
  editor.cancelBuildingMove()
  assert.ok(snapshot().buildings.has('190,250'))
  const json=blueprintJSON(snapshot().factories.find(f=>f.id===snapshot().activeId))
  assert.equal(blueprintJSON(await parseBlueprint(json)),json)
  const legacy=JSON.parse(json)
  legacy.schemaVersion=7
  for(const [,b] of legacy.buildings) delete b.pipePair
  const old=legacy.buildings.find(([id])=>id==='10,10')[1]
  old.resource='item_liquid_water'
  legacy.links=[{from:ports('10,10',{...old,kind:'pipe_outlet'})[0],
    cells:[{x:13,y:11}],to:{id:'',x:13,y:11,mode:'pipe',side:0,out:false}}]
  const migrated=await parseBlueprint(JSON.stringify(legacy))
  assert.equal(migrated.buildings.get('10,10').kind,'pipe_outlet')
  assert.equal(migrated.buildings.get('10,10').resource,undefined)
  assert.deepEqual(migrated.links,legacy.links)
  const broken=JSON.parse(json)
  broken.buildings.find(([id])=>id==='190,250')[0]='191,250'
  await assert.rejects(parseBlueprint(JSON.stringify(broken)))
  const mixed=JSON.parse(json)
  mixed.buildings.find(([id])=>id==='190,250')[1].kind='pipe_outlet_dual'
  await assert.rejects(parseBlueprint(JSON.stringify(mixed)))
  editor.beginBuildingMove('190,250',{x:190,y:250})
  editor.moveBuilding({x:180,y:250})
  assert.equal(snapshot().stats.partners.get('10,10'),'180,250')
  unpairPipe('10,10')
  assert.equal(snapshot().stats.partners.size,2)
  choose('box')
  selectBox({x:30,y:10},{x:52,y:14})
  editor.copyGroup(true)
  editor.placeGroup({x:41,y:30})
  assert.equal(snapshot().stats.partners.size,4)
  choose('select')
  remove('30,10')
  assert.equal(snapshot().buildings.get('50,10').pipePair,undefined)
  assert.equal(snapshot().stats.partners.size,2)
  choose('box')
  selectBox({x:30,y:28},{x:30,y:28})
  editor.deleteGroup()
  assert.equal(snapshot().buildings.get('50,28').pipePair,undefined)
  assert.equal(snapshot().stats.partners.size,0)
  editor.deleteFactory(snapshot().activeId)
  editor.switchFactory(original)

  for(const suffix of ['','_dual']) {
    const node=kind=>({kind,rotation:0})
    const buildings=new Map([
      ['0,0',{...node('pipe_inlet'+suffix),pipePair:'test'}],
      ['100,0',{...node('pipe_outlet'+suffix),pipePair:'test',rotation:180}],
      ['-12,3',node('pylon')],['88,3',node('pylon')]
    ])
    const pipes=[], materials=['item_liquid_sewage','item_gas_inert']
    const sockets=id=>ports(id,buildings.get(id)).filter(p=>p.mode==='pipe')
    for(const [i,to] of sockets('0,0').entries()) {
      const source='-10,'+i*3, sink='90,'+i*3
      buildings.set(source,{...node('source'),resource:materials[i]})
      buildings.set(sink,node('sink'))
      pipes.push({from:sockets(source)[0],to,cells:[],limit:i?19:12.375},
        {from:sockets('100,0')[i],to:sockets(sink)[0],cells:[]})
    }
    const stats=simulate(buildings,pipes)
    assert.deepEqual(stats.flow,suffix?[12.375,12.375,19,19]:[12.375,12.375])
    assert.deepEqual(stats.constraints.map(c=>c.item),pipes.map((_,i)=>materials[i>>1]))
    assert.equal(stats.drawn['0,0'],stats.drawn['100,0'])
    assert.equal(stats.supplies.length,pipes.length/2)
    assert.equal(stats.exports['0,0'],undefined)
    const report=resourceReport(buildings,stats)
    assert.equal(report.length,stats.supplies.length)
    for(const row of report)
      assert.equal(row.current.production,stats.supplies.find(s=>s.item===row.item.id).rate)
    const analysis=analyze(buildings,pipes,presets.II,stats)
    for(const id of ['0,0','100,0']) assert.equal(analysis.marks.get(id).load,stats.drawn[id]/(suffix?120:60))
    assert.deepEqual(simulate(buildings,pipes,{...presets.II,pipe:8}).flow,pipes.map(()=>8))
    assert.deepEqual(simulate(buildings,pipes.slice(0,1)).flow,[0])
    buildings.set('90,0',node('liquid_cleaner_1'))
    assert.ok(autoRecipes(buildings,pipes).get('90,0').recipe)
    delete buildings.get('0,0').pipePair
    assert.equal(autoRecipes(buildings,pipes).get('90,0').recipe,undefined)
    assert.deepEqual(simulate(buildings,pipes).flow,pipes.map(()=>0))
  }
  // An external extractor feeds a rotated forge across the plot boundary.
  const recipe='formation_magic_ming_item_copper_ming_1'
  const pump={kind:'gas_pump_1',rotation:270,resource:'item_gas_xiranite'}
  const forge={kind:'magic_spawner_1',rotation:270,recipe}
  const pole={kind:'pylon',rotation:0}
  const buildings=new Map([
    ['38,84',pump],['33,85',pole],['38,80',{kind:'pipe_inlet',rotation:270,pipePair:'gas'}],
    ['33,53',{kind:'pipe_outlet',rotation:270,pipePair:'gas'}],['32,47',forge],['27,47',pole]
  ])
  const links=[]
  function connect(a,b,y) {
    const from=ports(a,buildings.get(a)).find(p=>p.out && (y===undefined || p.y===y && p.side===0))
    const to=ports(b,buildings.get(b)).find(p=>!p.out && (y===undefined || p.y===y && p.side===2))
    const cells=route(buildings,links,from,to,80)
    assert.ok(cells)
    links.push({from,to,cells})
  }
  connect('38,84','38,80')
  connect('33,53','32,47')
  const run=()=>simulate(buildings,links,presets.II,80)
  const idle=run()
  assert.deepEqual(idle.constraints.map(c=>c.item),[pump.resource,pump.resource])
  assert.deepEqual(idle.flow,[6,6])
  assert.equal(idle.missingFluids.size,0)
  const findings=stats=>analyze(buildings,links,presets.II,stats,80).marks.get('32,47').findings
  assert.deepEqual(findings(idle).map(f=>f.label),['Нужна лента'])
  assert.match(findings(idle)[0].text,/Куприй/)
  buildings.set('38,84',{...pump,resource:'item_gas_inert'})
  assert.deepEqual(run().missingFluids.get('32,47'),[{item:pump.resource,connected:false}])
  buildings.set('38,84',pump)
  buildings.set('32,29',{...forge,rotation:90,poles:['T']})
  buildings.set('33,25',{...pump,rotation:90})
  buildings.set('28,26',pole)
  connect('33,25','32,29')
  const noBelt=run()
  assert.equal(noBelt.missingFluids.size,0)
  assert.deepEqual(findings(noBelt).map(f=>f.label),['Нужна лента'])
  buildings.set('20,38',{kind:'pac',rotation:0,resource:'item_copper_nugget'})
  buildings.set('39,37',{kind:'sub_pac',rotation:90})
  connect('20,38','39,37',40)
  const working=run()
  assert.deepEqual(working.flow,[6,6,6,30])
  assert.deepEqual(working.exports['39,37'],{item_copper_enr_heng:12,item_copper_nugget:18})
  assert.equal(working.missingFluids.size,0)
  assert.equal(working.projectionIssues.size,0)
  assert.deepEqual(findings(working),[])
  console.log('Pipelines: pairing, range, movement, copy, migration, channel balance and flow passed')
}
