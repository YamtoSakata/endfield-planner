import assert from 'node:assert/strict'

export async function testLines(server) {
  const editor=await server.ssrLoadModule('/src/store.ts')
  const {choose,click,connect,erase,remove,selectLine,settings,snapshot,toggleAnalysis}=editor
  const {openLibrary}=await server.ssrLoadModule('/src/blueprint.ts')
  const {blueprintJSON,compressBlueprint,parseBlueprint}=await server.ssrLoadModule('/src/exchange.ts')
  const {simulate}=await server.ssrLoadModule('/src/simulation.ts')
  const {linePath}=await server.ssrLoadModule('/src/network.ts')
  const original=snapshot().activeId
  const build=(kind,x,y)=>{choose(kind);click({x,y})}
  const join=(mode,from,to)=>{choose(mode);connect(from);connect(to)}
  function checkRestore() {
    const {factories,activeId,links}=snapshot()
    const records=new Map(), win=globalThis.window
    try {
      globalThis.window={localStorage:{getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)}}
      assert.equal(openLibrary().save({factories,activeId}),'')
      const restored=openLibrary()
      assert.equal(restored.saveError,'')
      assert.equal(restored.active.id,activeId)
      assert.deepEqual(restored.active.links,JSON.parse(JSON.stringify(links)))
    } finally {
      if(win===undefined) delete globalThis.window
      else globalThis.window=win
    }
  }
  for(const mode of ['belt','pipe']) {
    editor.createFactory()
    const pipe=mode==='pipe'
    build('pylon',14,13)
    build('source',10,10)
    click({x:10,y:10})
    editor.configure({resource:pipe?'item_liquid_water':'item_iron_ore'})
    if(pipe) build('sink',20,10)
    else build('sink',10,19)
    join(mode,{x:pipe?12:11,y:11},{x:pipe?20:11,y:pipe?11:19})
    const {cells,from,to}=snapshot().links[0]
    assert.equal(cells.length,7)
    choose('select')
    click(cells[2])
    settings({tier:30,limit:17})
    assert.deepEqual(snapshot().stats.flow,[17])
    remove()
    const [left,right]=snapshot().links
    assert.deepEqual(linePath(left),[from,...cells.slice(0,2)])
    assert.deepEqual(linePath(right),[...cells.slice(3),to])
    assert.equal(left.to.id,'')
    assert.equal(right.from.id,'')
    assert.deepEqual(snapshot().stats.flow,[0,0])
    assert.ok(snapshot().links.every(l=>l.tier===30 && l.limit===17))
    choose('erase')
    click(cells[4])
    assert.deepEqual(snapshot().links.map(l=>l.cells.length),[2,1,2])
    assert.deepEqual(linePath(snapshot().links[1]),[cells[3]])
    toggleAnalysis()
    assert.ok(snapshot().analysis.findings.some(f=>f.target==='edge:1' && f.label==='Нет источника'))
    toggleAnalysis()
    checkRestore()
    join(mode,cells[3],cells[5])
    join(mode,cells[1],cells[3])
    assert.deepEqual(snapshot().links,[{from,to,cells,tier:30,limit:17}])
    assert.deepEqual(snapshot().stats.flow,[17])
    erase(cells[0])
    erase(cells[6])
    assert.deepEqual(linePath(snapshot().links[0]),cells.slice(1,6))
    join(mode,from,cells[1])
    join(mode,cells[5],to)
    assert.deepEqual(snapshot().links[0].cells,cells)
    assert.deepEqual(snapshot().stats.flow,[17])
    selectLine(snapshot().links[0])
    erase(cells[3])
    assert.equal(snapshot().links.length,0)
    editor.deleteFactory(snapshot().activeId)
  }
  for(const mode of ['belt','pipe']) {
    editor.createFactory()
    const pipe=mode==='pipe'
    build('pylon',6,6)
    build('pylon',pipe?19:13,pipe?13:19)
    build('source',10,10)
    click({x:10,y:10})
    editor.configure({resource:pipe?'item_liquid_water':'item_iron_ore'})
    build('sink',pipe?21:10,pipe?10:21)
    build('sink',17,17)
    join(mode,{x:pipe?12:11,y:11},{x:pipe?21:11,y:pipe?11:21})
    selectLine(snapshot().links[0])
    settings({tier:30,limit:18})
    const original=snapshot().links[0]
    const pivot=original.cells[3]
    const end=pipe?{x:17,y:18}:{x:18,y:17}
    choose(pipe?'belt':'pipe')
    connect(pivot)
    assert.equal(snapshot().start,null)
    choose(mode)
    connect(pivot)
    connect(original.cells[5])
    assert.equal(snapshot().links[0],original)
    assert.ok(editor.preview(end))
    choose('select')
    assert.equal(snapshot().links[0],original)
    join(mode,pivot,end)
    const [feed,branch,tail]=snapshot().links
    const id=pivot.x+','+pivot.y
    assert.equal(snapshot().buildings.get(id).kind,'splitter')
    assert.equal(feed.to.id,id)
    assert.equal(branch.from.id,id)
    assert.equal(tail.from.id,id)
    assert.deepEqual(feed.cells,original.cells.slice(0,3))
    assert.deepEqual(tail.cells,original.cells.slice(4))
    assert.equal(tail.reserve,true)
    assert.equal(tail.to.id,'')
    assert.ok(snapshot().links.every(l=>l.tier===30 && l.limit===18))
    assert.deepEqual(snapshot().stats.flow,[18,18,0])
    const saved=blueprintJSON(snapshot().factories.find(f=>f.id===snapshot().activeId))
    const shared=await parseBlueprint(await compressBlueprint(saved))
    assert.deepEqual(shared.links,JSON.parse(JSON.stringify(snapshot().links)))
    assert.deepEqual(editor.evaluateFactory(shared).stats.flow,[18,18,0])
    assert.equal(snapshot().stats.constraints[2].backedUp,false)
    const withoutTail=simulate(snapshot().buildings,[feed,branch],snapshot().tech)
    assert.deepEqual(snapshot().stats.backpressure,withoutTail.backpressure)
    assert.deepEqual(snapshot().stats.flow.slice(0,2),withoutTail.flow)
    toggleAnalysis()
    const issues=snapshot().analysis.marks.get('edge:2').findings
    assert.equal(issues.length,1)
    assert.equal(issues[0].text,'Неиспользуемый хвост линии (ожидает продолжения или удаления)')
    assert.ok(!issues[0].critical)
    toggleAnalysis()
    checkRestore()
    join(mode,tail.to,original.to)
    assert.deepEqual(snapshot().stats.flow,[18,9,9])
    assert.ok(!snapshot().links[2].reserve)
    // Branch once more, this time right next to the source. A direct
    // connection with no intermediate path cells must survive a save.
    const oldFeed=snapshot().links[0]
    join(mode,oldFeed.cells[0],pipe?{x:13,y:8}:{x:8,y:12})
    assert.equal(snapshot().links[0].cells.length,0)
    const spare=snapshot().links.find(l=>l.reserve)
    assert.deepEqual(spare.cells,oldFeed.cells.slice(1))
    checkRestore()
    selectLine(spare)
    remove()
    assert.ok(!snapshot().links.some(l=>l.reserve))
    editor.deleteFactory(snapshot().activeId)
  }
  editor.createFactory()
  build('source',10,10)
  click({x:10,y:10})
  editor.configure({resource:'item_iron_ore'})
  build('pylon',6,6)
  build('pylon',13,21)
  build('pylon',13,8)
  join('belt',{x:11,y:11},{x:11,y:15})
  join('belt',{x:11,y:15},{x:16,y:15})
  join('belt',{x:11,y:15},{x:11,y:18})
  const [trunk,active,reserve]=snapshot().links
  assert.equal(trunk.to.side,3)
  assert.equal(active.from.side,1)
  assert.equal(reserve.from.side,0)
  assert.ok(reserve.reserve)
  build('sink',10,19)
  assert.deepEqual(snapshot().stats.flow,[30,30,0])
  join('belt',reserve.to,{x:16,y:18})
  assert.ok(snapshot().links[2].reserve)
  build('sink',15,19)
  assert.deepEqual(snapshot().stats.flow,[30,15,15])
  checkRestore()
  editor.deleteFactory(snapshot().activeId)
  editor.createFactory()
  build('splitter',10,10)
  join('belt',{x:10.9,y:10.5},{x:15,y:14})
  join('belt',{x:10.5,y:10.9},{x:10,y:17})
  const [bend,neighbor]=snapshot().links
  assert.ok(bend.cells.length>4 && neighbor.cells.length)
  selectLine(bend)
  remove()
  assert.deepEqual(snapshot().links,[neighbor])
  assert.equal(snapshot().buildings.get('10,10').kind,'splitter')
  const id=snapshot().activeId
  editor.switchFactory(original)
  editor.deleteFactory(id)
  console.log('Belt and pipe cuts, open ends, branch selection, restore and repair passed')
}
