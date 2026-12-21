import assert from 'node:assert/strict'

export async function testSelection(server) {
  const {boxSelect,selection,blockOf,transform,placementError}=await server.ssrLoadModule('/src/selection.ts')
  const {validGraph}=await server.ssrLoadModule('/src/blueprint.ts')
  const {ports}=await server.ssrLoadModule('/src/network.ts')
  const {facilities,isCore}=await server.ssrLoadModule('/src/data/database.ts')
  const {size}=await server.ssrLoadModule('/src/types.ts')
  const {checkPlacement}=await server.ssrLoadModule('/src/engine/collision.ts')
  const editor=await server.ssrLoadModule('/src/store.ts')
  const {snapshot,choose,click,configure,connect,selectBox,placeGroup,copyGroup,deleteGroup}=editor
  const p=(x,y)=>({x,y})
  const unit=(kind,rotation=0)=>({kind,rotation})
  const empty={buildings:new Map(),links:[]}
  const valid=layout=>assert.ok(validGraph(layout.buildings,layout.links))

  // All machine sockets, including asymmetric fluid ports and junctions.
  for(const {id:kind} of facilities) for(const angle of [0,90,180,270]) {
    if(isCore(kind)) continue
    const b=unit(kind,angle)
    const block=blockOf({buildings:new Map([['0,0',b]]),links:[]})
    const {w}=size(b)
    const mirror=transform(block,'flip')
    assert.deepEqual(ports('0,0',mirror.buildings.get('0,0')),ports('0,0',b).map(v=>({...v,x:w-1-v.x,side:(6-v.side)%4})))
    assert.deepEqual(transform(mirror,'flip'),block)
    let turned=mirror
    for(let i=0;i<4;i++) turned=transform(turned,'rotate')
    assert.deepEqual(turned,mirror)
  }
  const adjacent=new Map([['0,0',unit('splitter')],['1,0',unit('merger')]])
  const direct={from:ports('0,0',adjacent.get('0,0'))[0],to:ports('1,0',adjacent.get('1,0'))[2],cells:[]}
  const pair={buildings:adjacent,links:[direct]}
  const both=boxSelect(pair,p(0,0),p(1,0))
  assert.equal(both.block.links.length,1)
  valid(transform(both.block,'flip'))
  assert.equal(boxSelect(pair,p(0,0),p(0,0)).base.links.length,0)
  // One path can leave and re-enter a narrow rectangle.
  const bend=[p(0,0),p(1,0),p(2,0),p(2,1),p(2,2),p(1,2),p(0,2)]
  const tip=(cell,out)=>({...cell,id:'',side:0,mode:'pipe',out})
  const pipe={cells:bend,from:tip(bend[0],true),to:tip(bend.at(-1),false)}
  const split=boxSelect({...empty,links:[pipe]},p(1,0),p(1,2))
  assert.deepEqual(split.block.links.map(l=>l.cells.length),[1,1])
  assert.deepEqual(split.base.links.map(l=>l.cells.length),[1,3,1])
  valid(split.base)
  valid(transform(split.block,'rotate'))
  assert.ok(placementError(both,transform(both.block,p(39,0)),40))
  assert.ok(placementError(both,transform(both.block,p(0,-1)),40))
  assert.equal(placementError(both,transform(both.block,p(38,39)),40),undefined)
  const depot=blockOf({buildings:new Map([['0,0',unit('depot_port')]]),links:[]})
  const paste=selection(depot,depot,'paste')
  assert.ok(placementError(paste,transform(depot,p(10,10)),80))
  assert.equal(placementError(paste,transform(depot,p(10,10)),0),undefined)
  const dock=blockOf({buildings:new Map([['0,0',unit('unloader_1')]]),links:[]})
  assert.ok(placementError(selection(dock,empty,'paste'),transform(dock,p(8,8)),40))

  const original=snapshot().activeId
  editor.createFactory()
  const build=(kind,x,y)=>{choose(kind);click(p(x,y))}
  build('source',10,10)
  build('sink',10,20)
  build('pipe_inlet_dual',16,10)
  build('pipe_outlet_dual',23,10)
  choose('belt')
  connect(p(11,11))
  connect(p(11,20))
  choose('pipe')
  connect(p(18,11))
  connect(p(23,11))
  connect(p(20,11))
  connect(p(20,16))
  choose('box')
  selectBox(p(10,10),p(25,21))
  const mixed=snapshot().group.block
  assert.deepEqual([mixed.w,mixed.h],[16,12])
  assert.ok(mixed.links.some(l=>l.reserve))
  editor.rotate()
  const turned=snapshot().group.block
  assert.deepEqual(turned.origin,p(12,8))
  assert.deepEqual([turned.w,turned.h],[12,16])
  assert.equal(turned.buildings.get('22,8').kind,'source')
  assert.equal(turned.buildings.get('19,14').kind,'pipe_inlet_dual')
  assert.equal(turned.buildings.get('22,18').kind,'splitter')
  for(const [i,l] of mixed.links.entries()) {
    const result=turned.links[i]
    assert.deepEqual(result.cells,l.cells.map(c=>p(33-c.y,c.x-2)))
    for(const k of ['from','to']) if(l[k].id) assert.equal(result[k].side,(l[k].side+1)%4)
  }
  valid(snapshot())
  for(let turn=0;turn<3;turn++) editor.rotate()
  assert.deepEqual(snapshot().group.block,mixed)
  const mixedId=snapshot().activeId
  editor.switchFactory(original)
  editor.deleteFactory(mixedId)

  editor.createFactory()
  build('pipe_outlet_dual',10,10)
  build('pylon',6,9)
  choose('box')
  selectBox(p(10,10),p(12,14))
  const beforeRotation=snapshot()
  editor.rotate()
  assert.equal(snapshot().buildings,beforeRotation.buildings)
  const rejected=snapshot().group.rejected
  assert.deepEqual(checkPlacement(snapshot().group.base,rejected,0).cells,new Set(['9,11','9,12']))
  editor.rotate()
  assert.equal(snapshot().buildings.get('10,10').rotation,180)
  assert.ok(!snapshot().group.rejected)
  const blockedId=snapshot().activeId
  editor.switchFactory(original)
  editor.deleteFactory(blockedId)

  for(const mode of ['belt','pipe']) {
    editor.createFactory()
    const pipe=mode==='pipe'
    const place=(kind,x,y,options)=>{
      choose(kind)
      click(p(x,y))
      if(options) {
        click(p(x,y))
        configure(options)
      }
    }
    const resource=pipe?'item_liquid_water':'item_iron_ore'
    place('source',10,10,{resource})
    place('sink',pipe?20:10,pipe?10:19)
    place('furnance_1',18,16,{recipe:'furnance_iron_nugget_1'})
    place('pylon',14,13)
    choose(mode)
    connect(p(pipe?12:11,11))
    connect(p(pipe?20:11,pipe?11:19))
    const {cells}=snapshot().links[0]
    editor.selectLine(snapshot().links[0])
    editor.settings({tier:60,limit:13})
    choose('box')
    selectBox(p(-6,-6),p(6,6))
    assert.equal(snapshot().group,null)
    selectBox(cells[4],cells[2])
    const cut=snapshot().group
    assert.deepEqual(cut.base.links.map(l=>l.cells.length),[2,2])
    assert.equal(cut.block.count,3)
    valid(cut.base)
    valid(cut.block)
    const before=snapshot()
    placeGroup(cells[0],cells[2])
    assert.equal(snapshot().links,before.links)
    assert.equal(snapshot().buildings,before.buildings)
    selectBox(p(30,30),p(-20,-20))
    const all=snapshot().group
    assert.equal(all.block.count,11)
    assert.equal(all.base.buildings.size,1)
    assert.equal(snapshot().stats.flow[0],13)
    copyGroup()
    editor.rotate()
    editor.transformGroup('flip')
    valid(snapshot())
    assert.equal(snapshot().stats.flow[0],13)
    editor.pasteGroup()
    click(p(45,45))
    valid(snapshot())
    assert.deepEqual(snapshot().stats.flow,[13,13])
    assert.equal(snapshot().buildings.get(snapshot().links[1].from.id).resource,resource)
    assert.equal(snapshot().links[1].tier,60)
    assert.equal([...snapshot().buildings.values()].filter(b=>b.recipe==='furnance_iron_nugget_1').length,2)
    deleteGroup()
    assert.equal(snapshot().links.length,1)
    const line=snapshot().links[0]
    selectBox(line.cells[2],line.cells[4])
    deleteGroup()
    valid(snapshot())
    assert.deepEqual(snapshot().links.map(l=>l.cells.length),[2,2])
    assert.ok(snapshot().links.every(l=>l.limit===13))
    const id=snapshot().activeId
    editor.switchFactory(original)
    editor.deleteFactory(id)
  }
  console.log('Box selection, partial paths, collisions, copy, rotations and mirrored ports passed')
}
