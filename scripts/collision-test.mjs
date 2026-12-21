import assert from 'node:assert/strict'

export async function testCollision(server) {
  const {checkPlacement,occupancy}=await server.ssrLoadModule('/src/engine/collision.ts')
  const {placement,ports,route}=await server.ssrLoadModule('/src/network.ts')
  const {placeCore}=await server.ssrLoadModule('/src/core.ts')
  const {position,key}=await server.ssrLoadModule('/src/types.ts')
  const unit=(kind,rotation=0)=>({kind,rotation})
  const layout=(buildings,links=[])=>({buildings:new Map(Object.entries(buildings)),links})
  const empty=layout({})
  const can=(base,id,kind,rotation=0,plot=0)=>!!placement(base.buildings,base.links,position(id),unit(kind,rotation),plot)
  const line=(ids,mode='belt')=>{
    const cells=ids.map(position)
    const end=(p,out)=>({...p,id:'',side:0,mode,out})
    return {from:end(cells[0],true),to:end(cells.at(-1),false),cells}
  }
  const obstacle=layout({'6,5':unit('bridge')},[line(['3,2','4,2','5,2']),line(['3,3','3,4'],'pipe')])
  const external=layout({'-6,0':unit('pump_1'),'1,0':unit('pipe_outlet')})
  const [pump]=ports('-6,0',external.buildings.get('-6,0'))
  const [outlet]=ports('1,0',external.buildings.get('1,0'))
  external.links.push({from:pump,to:outlet,cells:route(external.buildings,[],pump,outlet,40)})
  assert.ok(!checkPlacement(empty,external,40).error)
  assert.ok(!can(external,'-3,0','miner_1',0,40))
  external.buildings.set('-6,6',unit('furnance_1'))
  assert.ok(checkPlacement(empty,external,40).error)
  for(const kind of ['splitter','merger','bridge','pylon','pac','depot_section','depot_port','furnance_1']) {
    for(const id of ['3,2','4,2','5,2','3,4','6,5']) assert.ok(!can(obstacle,id,kind),kind+' '+id)
  }
  assert.ok(!can(obstacle,'1,0','furnance_1'))
  assert.ok(!placeCore(obstacle.buildings,obstacle.links,0,position('-5,-6')))
  assert.ok(placeCore(obstacle.buildings,obstacle.links,0,position('-8,-8')))
  const stamp=layout({'2,2':unit('furnance_1')},[line(['5,2','6,2']),line(['6,2','6,3'])])
  assert.deepEqual(checkPlacement(obstacle,stamp,0).cells,new Set(['3,2','4,2','3,3','3,4','5,2','6,2']))
  const source=layout({'0,0':unit('source')})
  assert.ok(!can(source,'1,2','pylon'))
  assert.ok(!can(layout({'1,2':unit('pylon')}),'0,0','source'))
  assert.ok(!can(source,'0,2','source',180))
  assert.ok(can(source,'0,3','source',180))
  assert.ok(can(source,'0,2','sink'))
  assert.ok(can(source,'0,2','furnance_1'))
  assert.ok(!can(layout({'0,0':unit('pac')}),'9,2','pylon'))
  assert.ok(can(layout({'0,0':unit('pac')}),'2,9','source',180)) // opposed core input
  assert.ok(!can(empty,'0,0','unloader_1'))
  const depot=layout({'0,0':unit('depot_port')})
  assert.ok(can(depot,'0,4','unloader_1'))
  assert.ok(can(depot,'0,4','loader_1',180))
  assert.ok(!can(depot,'0,4','unloader_1',180))
  assert.ok(!can(depot,'4,4','unloader_1'))
  assert.ok(!can({...depot,links:[line(['1,5','1,6'])]},'0,4','unloader_1'))

  for(const mode of ['belt','pipe']) {
    const horizontal=line(['3,2','4,2','5,2'],mode)
    const vertical=line(['4,1','4,2','4,3'],mode==='belt'?'pipe':'belt')
    const crossed=layout({},[horizontal,vertical])
    assert.equal(checkPlacement(empty,crossed,0).error,undefined)
    assert.equal(checkPlacement(layout({},[horizontal]),layout({},[vertical]),0).error,undefined)
    assert.ok(!can(crossed,'4,2','bridge'))
    assert.ok(checkPlacement(crossed,layout({},[line(['4,2'],mode)]),0).error)
    assert.ok(checkPlacement(empty,layout({},[...crossed.links,line(['4,2'],mode)]),0).error)
    assert.deepEqual(route(empty.buildings,[horizontal],vertical.from,vertical.to),vertical.cells)
    const map=layout({'0,0':unit('splitter'),'6,0':unit('merger'),'2,0':unit('splitter')},
      [line(['4,-1','4,0','4,1'],mode)])
    const from=ports('0,0',map.buildings.get('0,0'),mode)[0]
    const to=ports('6,0',map.buildings.get('6,0'),mode)[2]
    const cells=route(map.buildings,map.links,from,to)
    const occupied=occupancy(map)
    assert.ok(cells.length>5 && cells.every(p=>!occupied.has(key(p))))
    assert.equal(route(map.buildings,map.links,from,{...to,id:'',x:4}),null)
  }
  console.log('Footprints, route obstacles, facing ports, depot orientation and stamp conflicts passed')
}
