import assert from 'node:assert/strict'

export async function testExchange(server) {
  const {blueprintJSON,compressBlueprint,parseBlueprint,atLocation}=await server.ssrLoadModule('/src/exchange.ts')
  const {newFactory}=await server.ssrLoadModule('/src/blueprint.ts')
  const {locationIds}=await server.ssrLoadModule('/src/plot.ts')
  const {guideSummary}=await server.ssrLoadModule('/src/guide.ts')
  const {evaluateFactory}=await server.ssrLoadModule('/src/store.ts')
  const {ports,route}=await server.ssrLoadModule('/src/network.ts')
  const {presets}=await server.ssrLoadModule('/src/technology.ts')
  const {area,forecast,outputPerCell,warehouseFlow}=await server.ssrLoadModule('/src/engine/metrics.ts')
  const {layoutDiff}=await server.ssrLoadModule('/src/engine/layoutDiff.ts')
  const {HistoryLog}=await server.ssrLoadModule('/src/engine/historyLog.ts')
  const empty={buildings:new Map(),links:[]}
  assert.deepEqual(area(empty,40),{used:0,free:1600})
  const cross={buildings:new Map(),links:[{cells:[{x:2,y:2},{x:1,y:2}]},{cells:[{x:1,y:2},{x:1,y:3}]}]}
  assert.deepEqual(area(cross,0),{used:3,free:null})
  assert.equal(forecast(5,20,3).minutes,5)
  assert.equal(forecast(0,20,-5).minutes,0)
  assert.equal(forecast(20,20,5).minutes,0)
  assert.equal(forecast(4,null,-2).minutes,2)
  assert.equal(forecast(4,null,2).status,'unlimited')
  assert.equal(forecast(4,4,0).status,'stable')
  assert.equal(forecast(5,4,0).status,'invalid')
  assert.equal(forecast(NaN,4,2).status,'invalid')
  for(const id of locationIds) {
    const f=newFactory('Схема · '+id,id)
    const json=blueprintJSON(f)
    const restored=await parseBlueprint(await compressBlueprint(json))
    assert.equal(blueprintJSON(restored),json)
    assert.notEqual(restored.id,f.id)
  }
  const f=newFactory('Феррий 17,5','wuling')
  const {buildings,links}=f
  f.stage='custom'
  f.custom={...presets.IV,pac:221,pipe:66}
  buildings.clear()
  const put=(id,kind,extra)=>buildings.set(id,{kind,rotation:0,...extra})
  put('22,22','pac',{rotation:270,portResources:{'0-1':'item_iron_ore'}})
  put('0,0','depot_port')
  put('4,0','depot_section')
  put('12,0','depot_section',{rotation:90})
  put('12,8','depot_section',{rotation:90})
  put('6,4','unloader_1',{resource:'item_iron_ore'})
  put('6,8','furnance_1',{recipe:'furnance_iron_nugget_1'})
  put('9,14','loader_1')
  put('2,7','pylon')
  const connect=(a,b,limit)=>{
    const from=ports(a,buildings.get(a)).find(p=>p.out && p.mode==='belt')
    const to=ports(b,buildings.get(b)).find(p=>!p.out && p.mode==='belt')
    const cells=route(buildings,links,from,to,f.plot)
    assert.ok(cells)
    links.push({from,to,cells,tier:30,limit})
  }
  connect('6,4','6,8',17.5)
  connect('6,8','9,14',22)
  const modified=structuredClone(f)
  modified.links.reverse()
  modified.links[0].limit=12
  modified.buildings.get('6,8').rotation=90
  modified.buildings.delete('2,7')
  modified.buildings.set('0,60',{kind:'pylon',rotation:0})
  const diff=layoutDiff(f,modified)
  assert.deepEqual(diff.counts,{added:0,removed:0,changed:1,same:1})
  assert.equal(diff.buildings.get('6,8'),'changed')
  assert.equal(diff.buildings.get('2,7'),'removed')
  assert.equal(diff.buildings.get('0,60'),'added')
  const state={...evaluateFactory(f),activeId:f.id}
  const iron='item_iron_nugget'
  assert.equal(warehouseFlow(state.stats,iron,buildings),17.5)
  assert.equal(warehouseFlow(state.stats,'item_iron_ore',buildings),-17.5)
  assert.equal(outputPerCell(empty,state.stats,iron,0).density,null)
  const single={buildings:new Map([['6,8',buildings.get('6,8')]]),links:[]}
  assert.ok(Math.abs(outputPerCell(single,state.stats,iron,area(single,80).used).density-17.5/9)<1e-7)
  const history=new HistoryLog()
  history.toggle(state,iron,0)
  for(let n=1;n<650;n++) history.sample(state,n)
  assert.equal(history.points.length,601)
  assert.ok(Math.abs(history.points.at(-1).production-17.5)<1e-7)
  history.toggle(state,iron,650)
  history.sample(state,660)
  assert.equal(history.points.at(-1).time,649)
  history.toggle(state,iron,665)
  assert.equal(history.points.at(-1).gap,true)
  history.sample({...state,activeId:'other'},670)
  assert.equal(history.points.length,0)
  const json=blueprintJSON(f)
  for(const text of [json,await compressBlueprint(json)]) {
    const copy=await parseBlueprint(text)
    assert.equal(blueprintJSON(copy),json)
    const {stats}=evaluateFactory(copy)
    assert.equal(stats.depot.disconnected.size,0)
    assert.deepEqual(stats.flow,[17.5,17.5])
    const guide=guideSummary(stats)
    assert.deepEqual(guide.sections.map(s=>s.rows.map(r=>[r.item.id,r.rate])),
      [[['item_iron_ore',17.5]],[['item_iron_nugget',17.5]]])
    assert.deepEqual(guide.energy.map(e=>e.value),['221','5','+216'])
    assert.throws(()=>atLocation(copy,'pass'))
  }
  const fromSandbox=newFactory('Участок','sandbox')
  const converted=atLocation(fromSandbox,'pass')
  assert.equal(converted.buildings.get('0,0').kind,'sub_pac')
  assert.equal(fromSandbox.buildings.get('-4,-4').kind,'pac')
  for(const edit of [
    d=>d.schemaVersion++, d=>d.location='center', d=>d.stage='invalid', d=>d.custom.pipe=0,
    d=>d.buildings.shift(), d=>d.buildings.push(['42,42',{kind:'pac',rotation:0}]),
    d=>d.buildings.push(['23,23',{kind:'pylon',rotation:0}]),
    d=>d.buildings.push(['42,42',{kind:'depot_port',rotation:0}]),
    d=>d.buildings[0][1].rotation=45, d=>d.buildings[0][1].portResources={'9-9':'item_iron_ore'},
    d=>d.links[0].limit=-5, d=>d.links[1].cells[0].x+=6, d=>d.links[0].to.id='99,99'
  ]) {
    const data=JSON.parse(json)
    edit(data)
    await assert.rejects(parseBlueprint(JSON.stringify(data)))
  }
  await assert.rejects(parseBlueprint('AIC:broken'))
  console.log('Blueprints: JSON, gzip, locations, PAC, Wuling, rates, power and malformed input passed')
}
