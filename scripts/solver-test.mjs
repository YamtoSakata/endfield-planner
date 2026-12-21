import assert from 'node:assert/strict'

export async function testSolver(server) {
  const {solveFactory}=await server.ssrLoadModule('/src/engine/solver.ts')
  const {presets}=await server.ssrLoadModule('/src/technology.ts')
  const tech={...presets.IV,belt:120,depotIn:120,depotOut:60}
  const unit=(kind,recipe)=>({kind,rotation:0,recipe})
  const source=(resource,kind='source')=>({...unit(kind),resource})
  const sink=unit('sink'), split=unit('splitter'), merge=unit('merger')
  const line=(from,to,limit,mode='belt')=>({
    from:{id:from,mode,out:true},to:{id:to,mode,out:false},cells:[],limit
  })
  const pipe=(a,b,cap)=>line(a,b,cap,'pipe')
  function run(factory,lines,stage=tech) {
    const result=solveFactory(new Map(Object.entries(factory)),lines,stage)
    assert.equal(result.approximate,false)
    result.flow.forEach((v,i)=>assert.ok(v>=0 && v<=result.constraints[i].max))
    for (const [id,b] of Object.entries(factory)) {
      if (!['merger','splitter'].includes(b.kind)) continue
      const net=lines.reduce((s,l,i)=>s+result.flow[i]*((l.to.id===id)-(l.from.id===id)),0)
      assert.ok(Math.abs(net)<1e-7)
    }
    return result
  }
  const ore=source('item_iron_ore','unloader_1')
  const furnace=unit('furnance_1','furnance_iron_nugget_1')
  const feed={ore,s:split,a:furnace,b:furnace,outA:sink,outB:sink}
  const lines=[line('ore','s'),line('s','a'),line('s','b',15)]
  const drains=[line('a','outA'),line('b','outB')]
  const withBypass=new Map(Object.entries({ore,s:split,a:furnace,outA:unit('loader_1'),return:unit('loader_1')}))
  const returnBelts=[lines[0],lines[1],drains[0],line('s','return')]
  assert.deepEqual(solveFactory(withBypass,returnBelts,tech).flow,[60,30,30,30])
  const outage=solveFactory(withBypass,returnBelts,tech,undefined,0,5)
  assert.deepEqual(outage.flow,[60,0,0,60])
  assert.deepEqual(outage.exports.return,{item_iron_ore:60})
  assert.deepEqual(outage.loads,{})
  const partial=run(feed,[...lines,...drains])
  assert.deepEqual(partial.flow,[45,30,15,30,15])
  assert.equal(partial.sourceLimits.ore,60)
  assert.equal(partial.drawn.ore,45)
  assert.deepEqual(partial.machineRates.b,{inputs:{item_iron_ore:15},outputs:{item_iron_nugget:15}})
  assert.equal(partial.constraints[0].bottleneck,false)
  assert.equal(partial.constraints[2].bottleneck,true)
  assert.deepEqual(run({ore,s:split,a:sink,b:sink,c:sink},[...lines,line('s','c')]).flow,[60,22.5,15,22.5])
  assert.deepEqual(run({ore,s:split,a:sink,b:sink,c:sink},[
    line('ore','s'),line('s','a'),line('s','b'),line('s','c')]).flow,[60,20,20,20])
  assert.deepEqual(run({ore,s:split,a:sink,b:sink},[
    line('ore','s'),line('s','a'),line('s','b'),line('s','')]).flow,[60,30,30,0])
  assert.deepEqual(run({ore,s:split,a:sink,b:split,c:sink,d:sink},[
    line('ore','s'),line('s','a'),line('s','b'),line('b','c'),line('b','d')
  ]).flow,[60,30,30,15,15])
  const fractional=run({ore,s:split,a:sink,b:sink},[
    line('ore','s',31.11111111116),line('s','a'),line('s','b')
  ])
  assert.ok(Math.abs(fractional.flow[1]-31.11111111116/2)<1e-6)
  const matched=run(feed,[
    line('ore','s',60),line('s','a'),line('s','b'),...drains
  ])
  assert.ok(matched.constraints[0].saturated && !matched.constraints[0].bottleneck)
  const disconnected=run(feed,[...lines,drains[0]])
  assert.deepEqual(disconnected.flow,[30,30,0,30])
  assert.deepEqual(disconnected.nodeIssues.b,[{kind:'missingOutput',item:'item_iron_nugget'}])
  assert.ok(disconnected.backpressure.has('b'))

  // Two 2:1 producers can offer 40 each, but only 60 can leave the merger.
  const grass=source('item_plant_grass_1')
  const carbon=unit('furnance_1','furnance_carbon_material_5')
  const depotChain={grass,carbon,out:unit('loader_1')}
  const delivery=[line('grass','carbon'),line('carbon','out')]
  const early=run(depotChain,delivery,presets.II)
  assert.deepEqual(early.flow,[15,30])
  assert.deepEqual(early.constraints[1].reasons,['belt','depotIn'])
  assert.deepEqual(early.nodeIssues.carbon[0].limits,['belt','depotIn'])
  assert.deepEqual(early.nodeIssues.grass[0].limits,['belt','depotIn'])
  const upgraded=run(depotChain,delivery,presets.III)
  assert.deepEqual(upgraded.flow,[15,30])
  assert.deepEqual(upgraded.constraints[1].reasons,['belt'])
  const custom=run(depotChain,delivery,{...presets.III,belt:60})
  assert.deepEqual(custom.flow,[30,60])
  assert.deepEqual(custom.constraints[1].reasons,[])
  assert.ok(!custom.backpressure.has('carbon'))
  const lowFeed=run(depotChain,delivery,{...tech,depotOut:11})
  assert.deepEqual(lowFeed.flow,[11,22])
  assert.deepEqual(lowFeed.constraints[0].reasons,['depotOut'])
  assert.deepEqual(run(depotChain,delivery,{...tech,belt:45}).constraints[1].reasons,['belt'])
  const factory={x:grass,y:grass,a:carbon,b:carbon,m:merge,out:sink}
  const belts=[line('x','a',20),line('y','b',20),line('a','m'),line('b','m'),line('m','out',60)]
  const limited=run(factory,belts)
  assert.deepEqual(limited.flow,[15,15,30,30,60])
  assert.deepEqual(limited.loads,{a:0.5,b:0.5})
  assert.ok(limited.backpressure.has('a') && limited.backpressure.has('b'))
  assert.deepEqual(limited.constraints.map(c=>c.bottleneck),[false,false,false,false,true])
  assert.deepEqual(run(factory,belts.toReversed()).flow,limited.flow.toReversed())
  const series=run({...factory,s:split},[...belts.slice(0,4),line('m','s',60),line('s','out',60)])
  assert.deepEqual(series.flow,[15,15,30,30,60,60])
  assert.deepEqual(series.constraints.slice(-2).map(c=>c.bottleneck),[true,false])
  assert.deepEqual(run(factory,[...belts.slice(0,4),line('m','out',90)]).flow,[20,20,40,40,80])
  assert.deepEqual(run(factory,belts.slice(0,4)).flow,[0,0,0,0])
  const chain=run({ore,a:furnace,b:unit('grinder_1','grinder_iron_powder_1'),out:sink},
    [line('ore','a'),line('a','b'),line('b','out',12)])
  assert.deepEqual(chain.flow,[12,12,12])
  assert.ok(chain.backpressure.has('a') && chain.backpressure.has('b'))
  const recipe={a:source('item_crystal_shell'),b:source('item_quartz_glass'),
    c:unit('winder_1','winder_equip_script_1'),out:sink}
  const inputs=[line('a','c'),line('b','c',20),line('c','out',3)]
  assert.deepEqual(run(recipe,inputs).flow,[15,15,3])
  assert.deepEqual(run(recipe,inputs.slice(1)).flow,[0,0])

  const water=source('item_liquid_water')
  const sewage='item_liquid_sewage'
  const crossing={a:water,b:source('item_gas_inert'),cross:unit('bridge'),x:sink,y:sink}
  const pipesAcross=[pipe('a','cross'),pipe('b','cross'),pipe('cross','x'),pipe('cross','y')]
  pipesAcross[0].to.side=2
  pipesAcross[1].to.side=3
  pipesAcross[2].from.side=0
  pipesAcross[3].from.side=1
  const crossingResult=run(crossing,pipesAcross,{...tech,depotOut:120})
  assert.deepEqual(crossingResult.flow,[120,120,120,120])
  assert.deepEqual(crossingResult.exports,{x:{item_liquid_water:120},y:{item_gas_inert:120}})
  assert.deepEqual(run(crossing,pipesAcross.slice(0,3)).flow,[60,0,60])
  const copper={mix:unit('mix_pool_1','pool_copper_enr_1'),powder:source('item_iron_powder'),
    liquid:source('item_liquid_copper_enr'),out:sink,waste:unit('liquid_cleaner_1','fluid_consume_liquid_cleaner_1_item_liquid_sewage')}
  const mixing=[line('powder','mix'),pipe('liquid','mix'),line('mix','out')]
  const missing=run(copper,mixing)
  assert.deepEqual(missing.flow,[0,0,0])
  assert.deepEqual(missing.nodeIssues.mix,[{kind:'missingOutput',item:sewage}])
  const withWaste=[...mixing,pipe('mix','waste')]
  const wasteLimited=run(copper,[...mixing,pipe('mix','waste',12)])
  assert.deepEqual(wasteLimited.flow,[12,24,12,12])
  assert.equal(wasteLimited.nodeIssues.mix[0].item,sewage)
  assert.equal(wasteLimited.loads.mix,.4)
  assert.deepEqual(run(copper,withWaste).flow,[30,60,30,30])
  const dangling=run({...copper,waste:split},withWaste)
  assert.deepEqual(dangling.flow,[0,0,0,0])
  assert.equal(dangling.nodeIssues.mix[0].kind,'blockedOutput')
  const loop={water,fill:unit('filling_powder_mc_1','filling_bottled_copper_water'),
    empty:unit('dismantler_1','dismantler_copper_water_1'),out:sink}
  const loopLines=[pipe('water','fill'),line('fill','empty'),line('empty','fill'),pipe('empty','out')]
  const recycled=run(loop,loopLines)
  assert.deepEqual(recycled.flow,[30,30,30,30])
  assert.deepEqual(recycled.drawn,{water:30,out:30})
  const narrowReturn=run(loop,[...loopLines.slice(0,2),line('empty','fill',9),loopLines[3]])
  assert.deepEqual(narrowReturn.flow,[9,9,9,9])
  assert.ok(narrowReturn.iterations>1 && narrowReturn.constraints[2].bottleneck)
  assert.deepEqual(run(loop,loopLines.slice(0,3)).flow,[0,0,0])
  const narrowPipe=run(loop,loopLines,{...tech,pipe:14})
  assert.deepEqual(narrowPipe.flow,[14,14,14,14])
  assert.deepEqual(narrowPipe.constraints[0].reasons,['pipe'])
  const bottlePort=run(loop,loopLines,{...tech,depotIn:10})
  assert.deepEqual(bottlePort.flow,[10,10,10,10])
  assert.deepEqual(bottlePort.constraints[3].reasons,['depotIn'])
  const reactor={a:source('item_gas_copper_enr_heng'),b:source('item_gas_xiranite_enr_heng'),
    gas:unit('gas_reactor_1','gas_reactor_gas_copper_bright_clear_1'),out:sink,
    vent:unit('liquid_cleaner_1','fluid_consume_liquid_cleaner_1_item_gas_copper_bright_turbid')}
  const gasLines=[pipe('a','gas'),pipe('b','gas'),pipe('gas','out')]
  const trapped=run(reactor,gasLines)
  assert.deepEqual(trapped.flow,[0,0,0])
  assert.equal(trapped.nodeIssues.gas[0].item,'item_gas_copper_bright_turbid')
  const vented=run(reactor,[...gasLines,pipe('gas','vent',18)])
  assert.deepEqual(vented.flow,[18,18,18,18])
  assert.equal(vented.constraints[3].item,'item_gas_copper_bright_turbid')
  for(const stage of Object.values(presets))
    assert.deepEqual(run(reactor,[...gasLines,pipe('gas','vent',18)],stage).flow,[18,18,18,18])
  // Half of the sewage feed is recovered. A limit on fresh input constrains
  // the two coupled recipes, even with no limits on the recycling pipes.
  const recovery={water:source(sewage),m:merge,x:source('item_liquid_xiranite'),
    a:unit('mix_pool_1','pool_liquid_xiranite_poly_1'),b:unit('mix_pool_1','pool_xiranite_poly_1'),
    iron:source('item_iron_powder'),out:sink,waste:sink}
  const recycleLines=[pipe('water','m',6),pipe('m','a'),pipe('x','a'),pipe('a','b'),
    pipe('a','waste'),line('iron','b'),line('b','out'),pipe('b','m')]
  const recoveryResult=run(recovery,recycleLines)
  assert.deepEqual(recoveryResult.flow,[6,12,12,12,12,6,6,6])
  assert.equal(recoveryResult.drawn.water,6)
  assert.deepEqual(run(recovery,recycleLines.toReversed()).flow,recoveryResult.flow.toReversed())
  const fluids={a:water,b:water,m:merge,out:sink}
  const pipes=[pipe('a','m',40),pipe('b','m',40),pipe('m','out',60)]
  const full=run(fluids,pipes)
  assert.deepEqual(full.flow,[30,30,60])
  assert.ok(full.constraints[2].bottleneck)
  const skewed=run(fluids,[pipe('a','m',10),pipe('b','m'),pipes[2]])
  assert.ok(Math.abs(skewed.flow[0]-60/7)<1e-7 && Math.abs(skewed.flow[1]-360/7)<1e-7)
  const wide={...tech,depotOut:120}
  const uneven=[pipe('a','m',90),pipe('b','m',30),pipes[2]]
  assert.deepEqual(run(fluids,uneven,wide).flow,[45,15,60])
  assert.deepEqual(run(fluids,uneven.toReversed(),wide).flow,[60,15,45])
  assert.deepEqual(run({...fluids,c:water},[...uneven,pipe('c','m',60)],wide).flow,[30,10,60,20])
  assert.deepEqual(run({...fluids,c:water,n:merge},[pipe('a','m',30),pipe('b','m',30),
    pipe('m','n',60),pipe('c','n',60),pipe('n','out',60)],wide).flow,[15,15,30,30,60])
  assert.deepEqual(run({...fluids,s:split,other:sink},[pipe('a','s',60),pipe('s','m'),
    pipe('s','other'),pipe('b','m',60),pipe('m','out',60)],wide).flow,[60,20,40,40,60])
  assert.deepEqual(run(factory,[line('x','a',10),line('y','b',30),...belts.slice(2)]).flow,[7.5,22.5,15,45,60])
  const mixed=run({...fluids,a:source('item_liquid_sewage')},pipes)
  assert.deepEqual(mixed.flow,[0,0,0])
  assert.ok(mixed.constraints[2].mixed && mixed.mixed.has('m'))
  const bypass=run({...fluids,a:source('item_liquid_sewage'),s:split,other:sink},
    [pipe('a','s'),pipe('s','m'),pipe('s','other'),pipes[1],pipes[2]])
  assert.deepEqual(bypass.flow,[60,0,60,0,0])
  const pool=run({x:source('item_liquid_xiranite'),y:source('item_liquid_sewage'),
    p:unit('mix_pool_1','pool_liquid_xiranite_poly_1'),a:sink,b:sink},[
    pipe('x','p'),pipe('y','p'),pipe('p','a'),pipe('p','b',12)
  ])
  assert.deepEqual(pool.flow,[12,12,12,12])
  assert.notEqual(pool.constraints[2].item,pool.constraints[3].item)
  // No phantom circulation or perpetual production in unseeded loops.
  assert.deepEqual(run({ore,m:merge,s:split,out:sink},[
    line('ore','m'),line('m','s'),line('s','m'),line('s','out',20)
  ]).flow,[20,20,0,20])
  assert.deepEqual(run({ore,m:merge,s:split,a:sink,b:sink},[
    line('ore','m'),line('m','s'),line('s','m'),line('s','a'),line('s','b')
  ]).flow,[60,60,0,30,30])
  assert.deepEqual(run({a:unit('grinder_1','grinder_iron_powder_1'),b:unit('furnance_1','furnance_iron_nugget_2')},
    [line('a','b'),line('b','a')]).flow,[0,0])
}
