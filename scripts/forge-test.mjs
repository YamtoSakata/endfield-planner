import assert from 'node:assert/strict'

export async function testForges(server) {
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {solveFactory,autoRecipes}=await load('engine/solver')
  const {simulate}=await load('simulation')
  const {defaults,blocked,research}=await load('engine/region')
  const {BeltMotion}=await load('engine/belts')
  const {exposure,fieldAt,forgeZones,forgePoles,fuel}=await load('engine/projections')
  const {resourceReport}=await load('engine/report')
  const {presets}=await load('technology')
  const {validGraph}=await load('blueprint')
  const {localSide,ports}=await load('ports')
  const tech=presets.II
  const raw='item_xiranite_powder',light='item_xiranite_ming',dark='item_xiranite_hui',equal='item_xiranite_enr_heng'
  const source=resource=>({kind:'source',resource,rotation:0})
  const unit=kind=>({kind,rotation:0})
  const link=(from,to,cells=[],side=0,mode='belt')=>{
    const port=(id,out)=>({id,out,mode,side,x:0,y:-1})
    return {from:port(from,true),to:port(to,false),cells}
  }
  const pipe=(a,b)=>link(a,b,[],0,'pipe')
  const row=Array.from({length:5},(_,i)=>({x:9+i,y:2}))
  const zone=Array.from({length:5},(_,i)=>({x:2,y:9+i}))
  const origins=[['0,0',0],['18,0',180],['9,9',270],['9,-9',90]]
  const run=(types,limit=6)=>{
    const buildings=new Map([['a',source(raw)],['b',unit('sink')]])
    const links=[link('a','b',row)]
    types.forEach((type,i)=>{
      const [id,rotation]=origins[i]
      buildings.set(id,{...unit('magic_spawner_1'),rotation,poles:[type]})
      buildings.set('gas'+i,source(fuel))
      links.push({...pipe('gas'+i,id),limit})
    })
    return {activeId:'test',buildings,links,tech,stats:solveFactory(buildings,links)}
  }
  for(const [types,product,rate] of [
    [['L'],light,6],[['T','T'],dark,12],[['L','L','L'],light,18],[['T','T','T','T'],dark,30],
    [['T','L'],equal,12],[['T','L','L','T'],equal,24]
  ]) {
    const {stats,buildings}=run(types)
    assert.equal(stats.exports.b[product],rate)
    assert.equal(stats.exports.b[raw]??0,30-rate)
    assert.equal(stats.fields.size,25)
    assert.deepEqual(stats.flow.slice(1),types.map(()=>6))
    const report=resourceReport(buildings,{...stats,gates:new Set()})
    assert.ok(Math.abs(report.find(r=>r.item.id===product).current.production-rate)<1e-6)
    assert.equal(report.find(r=>r.item.id===fuel).current.usage,6*types.length)
  }
  assert.equal(fieldAt(['a','b','c','d','e'],[]).tier,4)
  assert.equal(fieldAt(['a','b','c'],['d','e','f']).tier,2)
  const starved=run(['T'],5.99)
  assert.equal(starved.stats.fields.size,0)
  assert.deepEqual(starved.stats.flow,[30,0])
  assert.deepEqual(starved.stats.exports.b,{[raw]:30})
  const {buildings,links}=run(['L','T'])
  const shifted=new Map(buildings)
  shifted.set('18,1',shifted.get('18,0'))
  shifted.delete('18,0')
  const partial=solveFactory(shifted,[links[0],links[1],pipe('gas1','18,1')])
  assert.equal(partial.fields.size,30)
  assert.ok([...partial.fields.values()].every(f=>f.tier===1 && f.kind!=='E'))
  const fullResearch={...defaults('domain_2'),enabled:true}
  const noT=research(fullResearch,'tech_jinlong_4_magic_spwaner_1_hui',false)
  assert.ok(blocked(buildings,noT).has('18,0'))
  const noE=research(fullResearch,'tech_jinlong_4_magic_spwaner_1_heng',false)
  const independent=new Map(buildings)
  for(const id of ['gas0','gas1']) independent.set(id,{...unit('gas_pump_1'),resource:fuel})
  assert.notEqual(simulate(independent,links,tech,0,noE).fields.get('9,0').kind,'E')
  assert.equal(simulate(independent,links,tech,0,fullResearch).fields.get('9,0').kind,'E')
  buildings.set('junction',unit('splitter'))
  const limited=solveFactory(buildings,[links[0],{...pipe('gas0','junction'),limit:9},pipe('junction','0,0'),pipe('junction','18,0')])
  assert.equal(limited.flow[1],6)
  assert.equal(limited.fields.get('9,0').tier,1)
  assert.notEqual(limited.fields.get('9,0').kind,'E')
  const dual={...unit('magic_spawner_2'),poles:['L','T']}
  buildings.set('0,0',dual)
  buildings.delete('18,0')
  buildings.set('c',source(raw))
  buildings.set('d',unit('sink'))
  const both=solveFactory(buildings,[links[0],links[1],link('c','d',zone)])
  assert.deepEqual(both.flow,[30,6,30])
  assert.equal(both.exports.b[light],6)
  assert.equal(both.exports.d[dark],6)
  assert.equal(both.fields.size,50)
  assert.deepEqual(forgePoles(autoRecipes(new Map([['0,0',unit('magic_spawner_2')]]),[]).get('0,0')),['L','T'])
  const old={...unit('magic_spawner_1'),recipe:'formation_magic_heng_item_copper_enr_heng_1'}
  const migrated=autoRecipes(new Map([['0,0',old],['18,0',{...old,rotation:180}]]),[])
  assert.deepEqual([...migrated.values()].map(b=>b.poles[0]),['L','T'])
  assert.deepEqual(forgeZones({x:0,y:0},{...dual,mirrored:true}).map(z=>[z.x,z.y]),[[-9,0],[0,9]])
  assert.ok(validGraph(new Map([['0,0',dual]]),[]))
  assert.ok(!validGraph(new Map([['0,0',{...dual,poles:['E','L']}]]),[]))
  const hits=exposure([...row,...zone],both.fields,raw,30)
  const total=id=>hits.filter(h=>h.product===id).reduce((sum,h)=>sum+h.fraction,0)
  assert.ok(Math.abs(total(light)-.2)<1e-6 && Math.abs(total(dark)-.16)<1e-6)
  assert.ok(Math.abs(exposure([row[0]],both.fields,raw,30)[0].fraction-.04)<1e-6)
  assert.deepEqual(exposure(row,both.fields,'item_iron_ore',30),[])

  const network=run(['L'])
  const belt=network.links[0]
  const motion=new BeltMotion(()=>0)
  const at=(time,port=belt.from)=>{
    motion.advance(network,time)
    const cargo=[]
    motion.visit(port,(item,d)=>cargo.push([item,d]))
    return cargo
  }
  assert.deepEqual(at(0),[[raw,0]])
  assert.deepEqual(at(1000),[[raw,.5]])
  assert.deepEqual(at(2000),[[raw,1],[raw,0]])
  assert.ok(at(9999).every(([item])=>item===raw))
  const pulse=at(10000)
  assert.deepEqual(motion.read().results.get('0,0'),{checked:5,converted:5})
  assert.equal(pulse.filter(([item])=>item===light).length,5)
  assert.deepEqual(at(10000),pulse)
  assert.equal(at(11000)[0][0],light)
  const fail=new BeltMotion(()=>.95)
  fail.advance(network,0)
  fail.advance(network,10000)
  assert.deepEqual(fail.read().results.get('0,0'),{checked:5,converted:0})
  fail.visit(belt.from,item=>assert.equal(item,raw))

  const splitter={...unit('splitter'),filters:{0:light}}
  network.buildings.set('split',splitter)
  network.buildings.set('reject',unit('sink'))
  network.links[0]=link('a','split',row)
  network.links.push(link('split','b'),link('split','reject',[],1))
  const solve=()=>network.stats=solveFactory(network.buildings,network.links)
  assert.deepEqual(solve().flow,[30,6,6,24])
  assert.deepEqual(network.stats.exports.b,{[light]:6})
  assert.deepEqual(network.stats.exports.reject,{[raw]:24})
  const filtered=new BeltMotion(()=>0)
  filtered.advance(network,0)
  filtered.advance(network,12000)
  const arrived=[]
  filtered.visit(network.links[2].from,item=>arrived.push(item))
  assert.deepEqual(arrived,[light])
  filtered.visit(network.links[3].from,()=>assert.fail('wrong filter'))
  network.buildings.set('split',unit('splitter'))
  assert.deepEqual(solve().flow,[30,6,15,15])
  for(const id of ['b','reject']) assert.deepEqual(network.stats.exports[id],{[light]:3,[raw]:12})
  network.buildings.set('split',splitter)
  const mirrored={...splitter,mirrored:true,rotation:90}
  assert.deepEqual(ports('1,1',mirrored).filter(p=>p.out).map(p=>localSide(mirrored,p)),[0,1,3])
  network.buildings.set('merge',unit('merger'))
  network.links[0]=link('merge','split',row)
  network.links[3]=link('split','merge',[],1)
  network.links.push(link('a','merge'))
  assert.deepEqual(solve().flow,[30,6,6,24,6])
  assert.deepEqual(network.stats.exports.b,{[light]:6})
  console.log('Forges: pulses, gas threshold, overlapping zones, mixed belts, filters and return loop passed')
}
