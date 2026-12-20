import assert from 'node:assert/strict'

export async function testExchange(server) {
  const {blueprintJSON,compressBlueprint,parseBlueprint,atLocation}=await server.ssrLoadModule('/src/exchange.ts')
  const {newFactory}=await server.ssrLoadModule('/src/blueprint.ts')
  const {locationIds}=await server.ssrLoadModule('/src/plot.ts')
  const {guideSummary}=await server.ssrLoadModule('/src/guide.ts')
  const {evaluateFactory}=await server.ssrLoadModule('/src/store.ts')
  const {ports,route}=await server.ssrLoadModule('/src/network.ts')
  const {presets}=await server.ssrLoadModule('/src/technology.ts')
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
  put('10,8','pylon')
  const connect=(a,b,limit)=>{
    const from=ports(a,buildings.get(a)).find(p=>p.out && p.mode==='belt')
    const to=ports(b,buildings.get(b)).find(p=>!p.out && p.mode==='belt')
    const cells=route(buildings,links,from,to,f.plot)
    assert.ok(cells)
    links.push({from,to,cells,tier:30,limit})
  }
  connect('6,4','6,8',17.5)
  connect('6,8','9,14',22)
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
