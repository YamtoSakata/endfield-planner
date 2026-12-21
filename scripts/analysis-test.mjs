import assert from 'node:assert/strict'

export async function testAnalysis(server) {
  const {simulate}=await server.ssrLoadModule('/src/simulation.ts')
  const {analyze}=await server.ssrLoadModule('/src/engine/analysis.ts')
  const {presets}=await server.ssrLoadModule('/src/technology.ts')
  const unit=(kind,recipe)=>({kind,rotation:0,recipe})
  const source=resource=>({...unit('source'),resource})
  const sink=unit('sink'), ore=source('item_iron_ore')
  const furnace=unit('furnance_1','furnance_iron_nugget_1')
  const belt=(from,to,limit,mode='belt')=>({from:{id:from,mode},to:{id:to,mode},limit,cells:[]})
  const pipe=(a,b,cap)=>belt(a,b,cap,'pipe')
  const tech={...presets.IV,belt:120,depotIn:120,depotOut:120}
  function scan(factory,links,stage=tech) {
    const buildings=new Map(Object.entries({'-1,0':unit('pylon'),'0,-5':unit('pac'),...factory}))
    const stats=simulate(buildings,links,stage)
    const result=analyze(buildings,links,stage,stats)
    assert.equal(result.approximate,false)
    return result
  }
  const lines=[belt('0,-3','1,1'),belt('1,1','1,5')]
  const simple={'0,-3':ore,'1,1':furnace,'1,5':sink}
  const full=scan(simple,lines,presets.II)
  assert.equal(full.efficiency,1)
  assert.equal(full.inputs[0].rate,30)
  assert.equal(full.outputs[0].max,30)
  assert.deepEqual(full.findings,[])
  const stage=scan({...simple,'0,-3':source('item_plant_moss_powder_3'),
    '1,1':unit('furnance_1','furnance_carbon_powder_3')},lines,{...tech,belt:60})
  assert.ok(stage.findings.some(f=>f.target==='edge:0'&&f.text.includes('60/60')&&f.text.includes('90 ед./мин')))
  assert.ok(!stage.findings.some(f=>f.label.includes('Нехватка')))
  assert.equal(stage.outputs[0].max,60)
  assert.equal(stage.outputs[0].rate,40)
  const stacked=scan({...simple,'0,-3':source('item_plant_moss_powder_3'),
    '1,1':unit('furnance_1','furnance_carbon_powder_3')},lines,presets.II)
  assert.ok(stacked.findings.some(f=>f.target==='0,-3' && f.text.includes('30/30') && f.text.includes('Узел разгрузки склада')))
  assert.ok(stacked.findings.some(f=>f.target==='edge:0' && f.text.includes('30/30') && f.text.includes('90 ед./мин') && f.text.includes('своём пресете')))
  assert.equal(stacked.outputs[0].max,60)
  const port=scan({...simple,'0,-3':source('item_plant_grass_1'),
    '1,1':unit('furnance_1','furnance_carbon_material_5')},lines,presets.II)
  assert.ok(port.findings.some(f=>f.target==='1,5'&&f.text.includes('30/30')&&f.text.includes('Узел загрузки склада')))
  assert.ok(!port.findings.some(f=>f.label.includes('Нехватка')))
  assert.equal(port.inputs[0].rate,15)
  assert.equal(port.outputs[0].max,60)
  assert.equal(port.efficiency,.5)
  const extra=scan({...simple,'1,5':unit('shaper_1','shaper_iron_bottle_1'),'4,5':sink},[...lines,belt('1,5','4,5')])
  assert.ok(extra.findings.some(f=>f.target==='1,1'&&f.action==='add'))
  assert.equal(extra.outputs[0].max,2*extra.outputs[0].rate)
  const downstream=scan({...simple,'0,-3':source('item_plant_grass_1'),
    '1,1':unit('furnance_1','furnance_carbon_material_5'),
    '1,5':unit('grinder_1','grinder_carbon_powder_1'),'4,5':sink},[...lines,belt('1,5','4,5')])
  assert.ok(downstream.findings.some(f=>f.target==='1,5'&&f.action==='add'))
  assert.equal(downstream.outputs[0].max,120)
  const independent=scan({...simple,'-4,-3':ore,'-4,1':furnace,'-4,5':sink},
    [belt('0,-3','1,1',15),lines[1],belt('-4,-3','-4,1',15),belt('-4,1','-4,5')])
  assert.ok(!independent.findings.some(f=>f.action==='remove'))
  const split=scan({...simple,'0,-1':unit('splitter'),'-4,1':furnace,'-4,5':sink},
    [belt('0,-3','0,-1'),belt('0,-1','1,1'),belt('0,-1','-4,1'),lines[1],belt('-4,1','-4,5')],presets.II)
  assert.equal(split.findings.filter(f=>f.action==='remove').length,1)
  assert.equal(split.marks.get('edge:2').action,undefined)
  assert.deepEqual(split.marks.get('1,1'),split.marks.get('-4,1'))
  assert.equal(split.marks.get('1,1').load,.5)
  assert.deepEqual(split.marks.get('1,1').findings,[])
  assert.equal(split.outputs[0].max,60)
  assert.ok(split.findings.some(f=>f.text.includes('Узел разгрузки склада')))
  // The forecast may place extra copies on either parallel branch.
  // The current load badges must be independent of that choice.
  const parallel=scan({'0,-3':ore,'0,-1':unit('splitter'),'1,1':furnace,'-4,1':furnace,
    '0,3':unit('merger'),'0,4':unit('splitter'),'1,5':unit('shaper_1','shaper_iron_bottle_1'),
    '-4,5':unit('grinder_1','grinder_iron_powder_1'),'4,5':sink,'-6,5':sink},[
    belt('0,-3','0,-1'),belt('0,-1','1,1'),belt('0,-1','-4,1'),belt('1,1','0,3'),belt('-4,1','0,3'),
    belt('0,3','0,4'),belt('0,4','1,5'),belt('0,4','-4,5'),belt('1,5','4,5'),belt('-4,5','-6,5')
  ],presets.II)
  assert.deepEqual(parallel.marks.get('1,1'),parallel.marks.get('-4,1'))
  assert.ok(parallel.findings.some(f=>f.label==='Добавить станки'))
  const chain=scan({...simple,'0,-3':{...ore,kind:'unloader_1'},'1,5':unit('grinder_1','grinder_iron_powder_1'),'4,5':sink},
    [...lines,belt('1,5','4,5')],{...tech,depotOut:15})
  assert.ok(chain.findings.some(f=>f.target==='0,-3' && f.text.includes('Узел разгрузки склада')))
  for(const id of ['1,1','1,5']) {
    assert.equal(chain.marks.get(id).load,.5)
    assert.deepEqual(chain.marks.get(id).findings,[])
  }
  const open=scan(simple,[lines[0],belt('1,1','')])
  assert.ok(open.findings.some(f=>f.target==='edge:1' && f.label==='Тупик'))
  assert.ok(open.findings.some(f=>f.target==='1,1' && f.label==='Выход ограничен'))
  assert.ok(!open.outputs.length)
  const starved=scan(simple,[lines[1]])
  assert.deepEqual(starved.marks.get('1,1').findings.map(f=>f.label),['Нехватка сырья на входе'])
  const filler={...simple,'0,-3':source('item_copper_bottle'),
    '1,1':unit('filling_powder_mc_1','filling_bottled_copper_water'),'-4,1':source('item_liquid_water')}
  const supply=pipe('-4,1','1,1',3)
  const warnings=result=>result.findings.filter(f=>f.label==='Нет подключения воды/газа')
  const dry=warnings(scan(filler,lines))
  assert.equal(dry.length,1)
  assert.equal(dry[0].target,'1,1')
  assert.equal(dry[0].item,'item_liquid_water')
  assert.ok(dry[0].critical && dry[0].text.includes('подключите трубу'))
  const wrong=scan({...filler,'-4,1':source('item_liquid_acid')},[...lines,supply])
  assert.deepEqual(warnings(wrong),dry)
  const stopped=scan(filler,[...lines,supply],{...tech,pac:0})
  const noFlow=result=>result.findings.filter(f=>f.label==='Нет потока в трубе')
  assert.deepEqual(warnings(stopped),[])
  assert.ok(noFlow(stopped)[0].text.includes('0 /мин'))
  assert.ok(stopped.findings.some(f=>f.label==='Нет питания'))
  const blocked=scan(filler,[lines[0],supply])
  assert.deepEqual(warnings(blocked),[])
  assert.ok(noFlow(blocked)[0].text.includes('0 /мин'))
  assert.ok(blocked.findings.some(f=>f.label==='Выход ограничен'))
  const running=scan(filler,[...lines,supply])
  assert.deepEqual(warnings(running),[])
  assert.equal(running.outputs[0].rate,3)
  const gas={'1,1':unit('vaporizer_1','vaporize_item_gas_inert'),'-4,1':source('item_gas_inert')}
  assert.equal(warnings(scan(gas,[]))[0].item,'item_gas_inert')
  assert.deepEqual(warnings(scan(gas,[supply])),[])
  const transmuter={'1,1':unit('transmuter_1','liquid_transmuter_1_gas_gas_acid_1')}
  assert.deepEqual(warnings(scan(transmuter,[])).map(f=>f.item),['item_liquid_acid','item_liquid_xiranite'])
  assert.deepEqual(warnings(full),[])
  const fullConsumer=scan({...simple,'0,-3':source('item_plant_grass_1'),
    '1,1':unit('furnance_1','furnance_carbon_material_5'),
    '1,5':unit('grinder_1','grinder_carbon_powder_1'),'4,5':sink},[...lines,belt('1,5','4,5')],{...tech,depotOut:15})
  assert.ok(!fullConsumer.findings.some(f=>f.target==='1,1' && f.label==='Выход ограничен'))
  const mix={'-3,-3':source('item_iron_powder'),'1,-3':source('item_liquid_copper_enr'),
    '1,1':unit('mix_pool_1','pool_copper_enr_1'),'1,5':sink,
    '-3,1':unit('liquid_cleaner_1','fluid_consume_liquid_cleaner_1_item_liquid_sewage')}
  const mixing=[belt('-3,-3','1,1'),pipe('1,-3','1,1'),lines[1]]
  const missing=scan(mix,mixing)
  assert.ok(missing.findings.some(f=>f.label.includes('побочном')&&f.item==='item_liquid_sewage'))
  assert.ok(!missing.findings.some(f=>f.target==='1,1'&&f.label.includes('Нехватка')))
  assert.equal(missing.outputs[0].max,0)
  const cleaned=scan(mix,[...mixing,pipe('1,1','-3,1',12)])
  assert.deepEqual(cleaned.outputs.map(r=>[r.rate,r.max,r.disposed]),[[12,30,false],[12,30,true]])
  assert.ok(cleaned.findings.some(f=>f.target==='edge:3'&&f.action==='add'))
  const recycled=scan({'-3,-3':source('item_liquid_sewage'),'0,-1':unit('merger'),
    '1,-3':source('item_liquid_xiranite'),'1,1':unit('mix_pool_1','pool_liquid_xiranite_poly_1'),
    '-3,1':unit('mix_pool_1','pool_xiranite_poly_1'),'-5,-3':source('item_iron_powder'),
    '-3,5':sink,'1,5':sink},[pipe('-3,-3','0,-1',6),pipe('0,-1','1,1'),pipe('1,-3','1,1'),
      pipe('1,1','-3,1'),pipe('1,1','1,5'),belt('-5,-3','-3,1'),belt('-3,1','-3,5'),pipe('-3,1','0,-1')])
  assert.equal(recycled.inputs[0].rate,6)
  assert.deepEqual(recycled.outputs.map(r=>[r.waste,r.rate,r.max]),[[false,6,15],[true,12,30]])
  assert.ok(!recycled.outputs.some(r=>r.item==='item_liquid_sewage'))
  assert.ok(scan(simple,lines,{...tech,pac:0}).findings.some(f=>f.text.includes('5 кВт')))
  assert.ok(scan({'20,20':furnace},[]).findings.some(f=>f.text.includes('электроопору')))
  assert.deepEqual(scan({'1,1':ore,'1,5':sink},[lines[1]]).outputs,[])
  assert.equal(scan({},[]).efficiency,undefined)
  console.log('Manual: throughput, duplication, safe removal, waste and power passed')
}
