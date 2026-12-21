import assert from 'node:assert/strict'

export async function testCore(server) {
  const {newFactory,openLibrary}=await server.ssrLoadModule('/src/blueprint.ts')
  const {isCore,availableItems,resources}=await server.ssrLoadModule('/src/data/database.ts')
  const {ports,placement,outletResource,route,corePortLine}=await server.ssrLoadModule('/src/network.ts')
  const {size,fits,position}=await server.ssrLoadModule('/src/types.ts')
  const {simulate}=await server.ssrLoadModule('/src/simulation.ts')
  const {resourceReport}=await server.ssrLoadModule('/src/engine/report.ts')
  const editor=await server.ssrLoadModule('/src/store.ts')
  const {snapshot,selectPlot,moveCore,choose,click,connect,configureOutlet,customize}=editor
  const original=snapshot().activeId
  const core=(factory=snapshot())=>{
    const cores=[...factory.buildings].filter(([,b])=>isCore(b.kind))
    assert.equal(cores.length,1)
    const [id,b]=cores[0]
    assert.deepEqual(size(b),{w:9,h:9})
    assert.equal(b.kind,[40,50,65].includes(factory.plot)?'sub_pac':'pac')
    assert.ok(fits(factory.buildings,position(id),b,id))
    return id
  }
  const solids=resources.filter(i=>i.phase==='solid')
  for(const kind of ['unloader_1','pac','sub_pac']) assert.deepEqual(availableItems(kind),solids)
  for(const [plot,x] of [[0,-4],[40,15],[50,20],[65,28],[70,30],[80,35]]) {
    const factory=newFactory('Test',plot)
    const id=core(factory)
    assert.equal(id,x+','+x)
    const b=factory.buildings.get(id)
    for(const rotation of [0,90,180,270]) {
      const sockets=ports(id,{...b,rotation})
      assert.equal(sockets.length,20)
      for(const side of [0,1,2,3]) {
        const out=(side+rotation/90)%2===0
        assert.equal(sockets.filter(p=>p.side===side&&p.out===out&&p.mode==='belt').length,out?3:7)
      }
      assert.equal(new Set(sockets.filter(p=>p.out).map(p=>p.outlet)).size,6)
    }
    assert.equal(placement(factory.buildings,[],{x:0,y:0},b,plot),undefined)
  }
  for(const plot of [0,40]) {
    selectPlot(plot)
    editor.createFactory()
    const id=core(), b=snapshot().buildings.get(id)
    const sockets=()=>ports(core(),snapshot().buildings.get(core()))
    const east=sockets().find(p=>p.out && p.side===0)
    const north=sockets().filter(p=>p.side===3).at(-1)
    const west=sockets().filter(p=>p.out && p.side===2).at(-1)
    const south=sockets().find(p=>p.side===1)
    const cell=p=>({x:p.x,y:p.y})
    choose('select')
    click(cell(east))
    assert.deepEqual(sockets()[snapshot().corePort],east)
    editor.configure({resource:'item_iron_ore'})
    assert.equal(outletResource(snapshot().buildings.get(id),west),undefined)
    choose('belt')
    connect(east)
    connect(north)
    assert.equal(snapshot().links.length,1)
    assert.deepEqual(snapshot().stats.flow,[30])
    assert.equal(route(snapshot().buildings,snapshot().links,west,north,plot),null)
    assert.equal(route(snapshot().buildings,snapshot().links,east,south,plot),null)
    assert.equal(route(snapshot().buildings,[],north,east,plot),null)
    assert.equal(route(new Map([[id,{...b,kind:'furnance_1'}]]),[],east,north,plot),null)
    // Continue an open belt from a second outlet to a different return socket.
    const tip={x:west.x-1,y:west.y}
    configureOutlet(west,'item_copper_ore')
    connect(west)
    connect(tip)
    connect(tip)
    connect(south)
    customize('depotOut',24)
    customize('depotIn',20)
    choose('select')
    click(cell(north))
    editor.configure({resource:'item_quartz_sand'})
    assert.equal(snapshot().buildings.get(id).resource,undefined)
    for(let turn=0;turn<4;turn++) {
      const {links,stats,corePort}=snapshot()
      assert.equal(corePortLine(links,sockets()[corePort]),0)
      assert.deepEqual(stats.flow,[20,20])
      assert.equal(stats.drawn[core()],40)
      assert.deepEqual(stats.exports[core()],{item_iron_ore:20,item_copper_ore:20})
      for(const l of links) {
        assert.equal(l.from.id,core())
        assert.equal(l.to.id,core())
        assert.ok(l.cells.length && l.cells.every(p=>fits(snapshot().buildings,p,{kind:'splitter',rotation:0})))
      }
      editor.rotate()
    }
    moveCore({x:position(id).x+1,y:position(id).y+1})
    assert.deepEqual(snapshot().stats.flow,[20,20])
    editor.toggleAnalysis()
    assert.deepEqual(snapshot().analysis.outputs,[])
    assert.equal(snapshot().analysis.inputs.length,2)
    editor.toggleAnalysis()
    const temporary=snapshot().activeId
    editor.deleteFactory(temporary)
    selectPlot(0)
    editor.switchFactory(original)
  }
  editor.createFactory()
  assert.equal(core(),'-4,-4')
  const coreOutputs=()=>ports(core(),snapshot().buildings.get(core())).filter(p=>p.out)
  const initial=coreOutputs()
  initial.forEach((p,i)=>configureOutlet(p,solids[i].id))
  choose('select')
  click({x:0,y:0})
  for(let turn=1;turn<=4;turn++) {
    editor.rotate()
    const b=snapshot().buildings.get(core())
    assert.equal(b.rotation,turn*90%360)
    for(const [i,p] of coreOutputs().entries()) {
      assert.equal(p.side,(initial[i].side+turn)%4)
      assert.equal(outletResource(b,p),solids[i].id)
    }
  }
  coreOutputs().forEach(p=>configureOutlet(p))
  selectPlot(70)
  assert.equal(core(),'30,30')
  selectPlot(40)
  moveCore({x:31,y:31})
  assert.equal(core(),'31,31')
  for(const x of [-1,32]) {
    moveCore({x,y:0})
    assert.equal(core(),'31,31')
  }
  moveCore({x:23,y:23})
  for(const [plot,expected] of [[40,23],[50,20],[65,28],[80,35],[70,30],[0,-4],[40,23],[80,35]]) {
    selectPlot(plot)
    assert.equal(core(),expected+','+expected)
  }
  moveCore({x:23,y:23})
  const protect=()=>{
    assert.equal(snapshot().notice,'На площадке должен находиться один ПБА / Суб-ПБА')
    assert.equal(core(),'23,23')
  }
  editor.remove()
  protect()
  choose('erase')
  click({x:31,y:31})
  protect()
  for(const kind of ['pac','sub_pac']) {
    choose(kind)
    click({x:1,y:1})
    protect()
  }
  moveCore({x:11,y:11})
  const build=(kind,x,y)=>{choose(kind);click({x,y})}
  build('pylon',19,19)
  assert.equal(snapshot().buildings.size,1)
  choose('select')
  click({x:15,y:15})
  editor.rotate()
  build('furnance_1',12,22)
  build('depot_port',19,22)
  build('loader_1',16,22)
  build('pylon',15,25)
  moveCore({x:11,y:14})
  assert.equal(core(),'11,11')
  const belt=(x,y,u,v)=>{
    choose('belt')
    connect({x,y})
    connect({x:u,y:v})
  }
  belt(13,19,13,22)
  const first=snapshot().links[0].from
  configureOutlet(first,'item_liquid_water')
  assert.equal(snapshot().stats.constraints[0].item,undefined)
  configureOutlet(first,'item_iron_ore')
  assert.equal(snapshot().buildings.get('12,22').recipe,'furnance_iron_nugget_1')
  belt(13,24,11,17)
  belt(17,19,17,22)
  configureOutlet(snapshot().links[2].from,'item_copper_ore')
  assert.deepEqual(snapshot().stats.flow,[30,30,30])
  editor.selectStage('III')
  assert.deepEqual(snapshot().stats.flow,[30,30,30])
  customize('belt',60)
  assert.deepEqual(snapshot().stats.flow,[30,30,60])
  customize('subPac',111)
  customize('pac',123)
  customize('depotIn',20)
  customize('depotOut',24)
  const {stats,buildings,links}=snapshot()
  assert.equal(stats.generation,123)
  assert.equal(stats.demand,5)
  assert.deepEqual(stats.flow,[20,20,20])
  assert.equal(stats.constraints[0].max,24)
  assert.equal(stats.constraints[1].max,20)
  assert.deepEqual(stats.exports[core()],{item_iron_nugget:20})
  assert.equal(stats.drawn[core()],40)
  assert.equal(stats.sourceLimits[core()],44)
  assert.equal(resourceReport(buildings,stats).find(r=>r.item.id==='item_iron_ore').current.production,20)
  editor.toggleAnalysis()
  const {inputs,outputs,findings}=snapshot().analysis
  assert.equal(inputs.length,2)
  assert.deepEqual(outputs.map(o=>[o.item,o.rate]),[['item_iron_nugget',20]])
  assert.ok(!findings.some(f=>f.label==='Неверный вход'))
  editor.toggleAnalysis()
  selectPlot(0)
  assert.equal(snapshot().links.length,0)
  moveCore({x:11,y:11},90)
  const plan=editor.prepareCopy(editor.copySources().find(f=>f.location==='wuling'))
  assert.equal(editor.applyCopy(plan),undefined)
  assert.equal(core(),'11,11')
  assert.equal(snapshot().stats.generation,123)
  assert.deepEqual(snapshot().links,links)
  assert.notEqual(snapshot().links,links)
  moveCore({x:11,y:10})
  assert.equal(core(),'11,10')
  assert.deepEqual(snapshot().stats.flow,stats.flow)
  assert.equal(snapshot().links[1].to.id,core())
  assert.equal(outletResource(snapshot().buildings.get(core()),snapshot().links[0].from),'item_iron_ore')

  const unit=kind=>({kind,rotation:0})
  const coverage=simulate(new Map([['0,0',unit('pac')],['17,2',unit('furnance_1')],
    ['18,5',unit('furnance_1')],['16,16',unit('furnance_1')]]))
  assert.deepEqual([...coverage.covered],['0,0'])
  const distantGrid=simulate(new Map([['0,0',unit('sub_pac')],['9,2',unit('furnance_1')],
    ['48,48',unit('pylon')],['49,49',unit('furnance_1')]]))
  assert.deepEqual([...distantGrid.covered],['0,0','48,48','49,49'])

  const current=snapshot().factories.find(f=>f.id===snapshot().activeId)
  const stored={...current,buildings:[...current.buildings]}
  const missing={...stored,id:'missing',plot:40,location:'hq',buildings:[['11,11',unit('pylon')]],links:[]}
  const multiple={...missing,id:'multiple',buildings:[...missing.buildings,['10,10',unit('pac')],['30,30',unit('pac')]]}
  const win=globalThis.window
  try {
    const saved=new Map([['aic.factories',JSON.stringify({schemaVersion:3,activeId:stored.id,factories:[stored,missing,multiple]})]])
    globalThis.window={localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)}}
    const library=openLibrary()
    assert.equal(library.saveError,'')
    assert.equal(library.factories.length,1)
    const hq=library.get('hq')
    assert.equal(hq.factories.length,2)
    for(const factory of hq.factories) {
      core(factory)
      assert.equal(factory.buildings.size,2)
    }
    assert.deepEqual(library.active.links,snapshot().links)
    assert.deepEqual(library.active.buildings.get(core()),snapshot().buildings.get(core()))
    const old={...stored,plot:32,buildings:[
      ['11,11',{...unit('sub_pac'),portResources:{'1-1':'item_iron_ore'}}],['13,22',unit('furnance_1')]
    ],links:[{
      from:{id:'11,11',x:14,y:19,side:1,out:true,mode:'belt'},
      to:{id:'13,22',x:14,y:22,side:3,out:false,mode:'belt'},
      cells:[{x:14,y:20},{x:14,y:21}]
    }]}
    const raw=JSON.stringify({schemaVersion:2,activeId:old.id,factories:[old]})
    const records=new Map([['aic.factories',raw]])
    window.localStorage={getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)}
    const upgraded=openLibrary()
    assert.equal(upgraded.saveError,'')
    assert.equal(upgraded.active.location,'pass')
    const port=upgraded.active.links[0].from
    assert.equal(outletResource(upgraded.active.buildings.get(port.id),port),'item_iron_ore')
    assert.equal(upgraded.save({factories:upgraded.factories,activeId:old.id}),'')
    assert.equal(records.get('aic.factories'),raw)
    assert.deepEqual(openLibrary().active.links,upgraded.active.links)
  } finally {
    if(win===undefined) delete globalThis.window
    else globalThis.window=win
  }
  // A connected building outside a smaller frame stays on the plan.
  editor.createFactory()
  const distant=snapshot().activeId
  selectPlot(70)
  moveCore({x:48,y:48})
  choose('loader_1')
  editor.rotate()
  click({x:0,y:50})
  belt(48,50,0,51)
  configureOutlet(snapshot().links[0].from,'item_iron_ore')
  selectPlot(40)
  editor.createFactory()
  assert.equal(editor.applyCopy(editor.prepareCopy(editor.copySources().find(f=>f.location==='center'))),undefined)
  assert.equal(core(),'15,15')
  assert.equal(snapshot().links[0].from.id,core())
  assert.equal(snapshot().links[0].to.id,'0,50')
  assert.ok(snapshot().buildings.has('0,50'))
  assert.equal(outletResource(snapshot().buildings.get(core()),snapshot().links[0].from),'item_iron_ore')
  selectPlot(0)
  editor.switchFactory(original)
  editor.deleteFactory(distant)
  editor.deleteFactory(current.id)
  console.log('PAC: zones, protection, moves, coverage, depot flows and restoration passed')
}
