import assert from 'node:assert/strict'

export async function testFactories(server) {
  const {autoRecipes,compatibleRecipes}=await server.ssrLoadModule('/src/engine/solver.ts')
  const {resourceReport}=await server.ssrLoadModule('/src/engine/report.ts')
  const {simulate}=await server.ssrLoadModule('/src/simulation.ts')
  const {openLibrary,newFactory}=await server.ssrLoadModule('/src/blueprint.ts')
  const {locationIds}=await server.ssrLoadModule('/src/plot.ts')
  const {ports}=await server.ssrLoadModule('/src/network.ts')
  const {presets}=await server.ssrLoadModule('/src/technology.ts')
  const unit=(kind,resource)=>({kind,rotation:0,resource})
  const factory=new Map([
    ['0,0',unit('source','item_iron_ore')],['0,3',unit('furnance_1')],
    ['0,7',unit('grinder_1')],['0,11',unit('sink')],
    ['-4,5',unit('pylon')],['5,0',unit('pac')]
  ])
  const port=(id,out,mode,n)=>ports(id,factory.get(id),mode).filter(p=>p.mode===mode && p.out===out)[n]
  const edge=(from,to,mode='belt',n=0)=>({from:port(from,true,mode,0),to:port(to,false,mode,n),cells:[]})
  const links=[edge('0,0','0,3'),edge('0,3','0,7'),edge('0,7','0,11')]
  links[0].limit=12
  const auto=autoRecipes(factory,links)
  assert.equal(auto.get('0,3').recipe,'furnance_iron_nugget_1')
  assert.equal(auto.get('0,7').recipe,'grinder_iron_powder_1')
  assert.equal(autoRecipes(auto,links.slice(1)).get('0,7').recipe,undefined)
  const report=map=>Object.fromEntries(resourceReport(map,simulate(map,links)).map(r=>[r.item.id,r]))
  const rows=report(auto)
  assert.deepEqual(rows.item_iron_ore.current,{production:12,usage:12})
  assert.deepEqual(rows.item_iron_ore.theoretical,{production:12,usage:30})
  assert.equal(rows.item_iron_ore.balance,-18)
  assert.equal(rows.item_iron_ore.category,'raw')
  assert.equal(rows.item_iron_nugget.category,'intermediate')
  assert.equal(rows.item_iron_nugget.balance,0)
  assert.equal(rows.item_iron_powder.category,'final')
  assert.deepEqual(rows.item_iron_powder.current,{production:12,usage:0})
  assert.equal(rows.item_iron_powder.balance,30)
  const idle=new Map(auto)
  idle.delete('5,0')
  assert.deepEqual(report(idle).item_iron_powder.current,{production:0,usage:0})
  assert.equal(report(idle).item_iron_powder.theoretical.production,30)
  factory.set('0,0',unit('source','item_copper_powder'))
  factory.set('0,3',unit('mix_pool_1'))
  factory.set('-6,3',unit('source','item_liquid_acid'))
  const belt=edge('0,0','0,3'), pipe=edge('-6,3','0,3','pipe')
  for(const partial of [[pipe],[belt]]) {
    const pending=autoRecipes(factory,partial)
    assert.equal(pending.get('0,3').recipe,'pool_liquid_copper_1')
    assert.equal(pending.get('0,3').autoRecipe,true)
    assert.deepEqual(simulate(pending,partial).flow,[0])
    if(partial[0]===belt) assert.ok(simulate(pending,partial).missingFluids.has('0,3'))
  }
  const pool=autoRecipes(factory,[pipe,belt])
  assert.equal(pool.get('0,3').recipe,'pool_liquid_copper_1')
  assert.equal(resourceReport(pool,simulate(pool,[pipe,belt])).filter(r=>r.category==='fluid').length,2)
  factory.set('0,0',unit('source','item_copper_nugget'))
  factory.set('0,3',unit('shaper_1'))
  assert.equal(compatibleRecipes('shaper_1',new Set(['item_copper_nugget']))[0].id,'shaper_copper_bottle_1')
  factory.set('-6,3',unit('source','item_gas_inert'))
  const choices=compatibleRecipes('shaper_1',new Set(['item_copper_nugget','item_gas_inert']))
  assert.deepEqual(choices.map(c=>c.id),['shaper_gas_copper_jar_1','shaper_copper_bottle_1'])
  assert.equal(autoRecipes(factory,[edge('0,0','0,3'),edge('-6,3','0,3','pipe')]).get('0,3').recipe,choices[0].id)
  assert.equal(compatibleRecipes('transmuter_1',new Set(['item_liquid_acid']))[0].id,'liquid_transmuter_1_gas_gas_acid_1')
  assert.ok(compatibleRecipes('transmuter_1',new Set(['item_liquid_acid','item_liquid_xiranite']))
    .some(r=>r.id==='liquid_transmuter_1_gas_gas_acid_1'))
  factory.set('0,0',unit('source','item_iron_ore'))
  factory.set('0,3',unit('merger'))
  factory.set('-6,3',unit('source','item_copper_ore'))
  factory.set('0,7',unit('furnance_1'))
  const merged=[edge('0,0','0,3'),edge('0,3','0,7')]
  assert.equal(autoRecipes(factory,merged).get('0,7').recipe,'furnance_iron_nugget_1')
  assert.equal(autoRecipes(factory,[...merged,edge('-6,3','0,3','belt',1)]).get('0,7').recipe,undefined)

  const legacy=JSON.stringify({stage:'custom',plot:32,links,buildings:[...auto].map(([id,b])=>[id,{...b,autoRecipe:undefined}])})
  const values=new Map([['aic.blueprint.v1',legacy],['aic.custom.v1',JSON.stringify({...presets.II,belt:77})]])
  const key='aic.factories.pass'
  const original=globalThis.window
  try {
    globalThis.window={localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}}
    const migrated=openLibrary()
    assert.equal(migrated.saveError,'')
    assert.equal(migrated.active.custom.belt,77)
    assert.equal(migrated.active.plot,40)
    assert.deepEqual(migrated.active.links,links)
    assert.equal(autoRecipes(migrated.active.buildings,[]).get('0,3').recipe,'furnance_iron_nugget_1')
    assert.equal(values.get('aic.blueprint.v1'),legacy)
    const valid=JSON.parse(values.get(key))
    assert.equal(valid.schemaVersion,8)
    const data={activeId:migrated.active.id,factories:migrated.factories}
    const v6=JSON.stringify({...valid,schemaVersion:6})
    values.set(key,v6)
    const previous=openLibrary()
    assert.equal(previous.save({activeId:previous.active.id,factories:previous.factories}),'')
    assert.equal(values.get(key+'.v6'),v6)
    assert.equal(JSON.parse(values.get(key)).schemaVersion,8)
    for(const broken of ['{',JSON.stringify({...valid,schemaVersion:999}),JSON.stringify({...valid,factories:[...valid.factories,null]})]) {
      values.set(key,broken)
      const protectedStore=openLibrary()
      assert.ok(protectedStore.saveError && protectedStore.save(data))
      assert.equal(values.get(key),broken)
    }
    assert.ok(migrated.save(data).includes('вкладке'))
    const wuling={...valid.factories[0],plot:60,location:'wuling'}
    const rawWuling=JSON.stringify({...valid,schemaVersion:4,factories:[wuling]})
    values.clear()
    values.set('aic.factories',rawWuling)
    const upgraded=openLibrary()
    assert.equal(upgraded.saveError,'')
    assert.equal(upgraded.active.location,'wuling')
    assert.equal(upgraded.active.plot,80)
    assert.ok([...upgraded.active.buildings.values()].some(b=>b.kind==='pac'))
    assert.deepEqual(upgraded.active.links,wuling.links)
    assert.equal(upgraded.save({factories:upgraded.factories,activeId:wuling.id}),'')
    assert.equal(values.get('aic.factories'),rawWuling)
    assert.equal(openLibrary().active.plot,80)
    // Both ends of the old 3×3 distributors were on the corner cells.
    // At the plot edge they must move inwards and the pipes must follow.
    for(const y of [0,5]) {
      const from='0,'+y, to='7,'+y
      const old={...valid.factories[0],buildings:[
        [from,unit('pipe_inlet_dual','item_gas_inert')],[to,unit('pipe_outlet_dual')],['4,6',unit('pylon')]
      ],links:[y,y+2].map(row=>({
        from:{id:from,x:2,y:row,side:0,mode:'pipe',out:true},
        to:{id:to,x:7,y:row,side:2,mode:'pipe',out:false},
        cells:[3,4,5,6].map(x=>({x,y:row})),limit:18
      }))}
      const raw=JSON.stringify({...valid,schemaVersion:3,factories:[old]})
      values.clear()
      values.set('aic.factories',raw)
      const library=openLibrary()
      assert.equal(library.saveError,'')
      const plan=library.active
      assert.deepEqual(plan.links.map(l=>l.from.y),y?[5,7]:[1,3])
      assert.deepEqual(simulate(plan.buildings,plan.links).flow,[0,0])
      assert.equal(plan.buildings.get(plan.links[0].from.id).kind,'pipe_outlet_dual')
      assert.equal(plan.buildings.get(plan.links[0].to.id).kind,'pipe_inlet_dual')
      assert.equal(library.save({factories:library.factories,activeId:plan.id}),'')
      assert.equal(values.get('aic.factories'),raw)
      assert.deepEqual(openLibrary().active.links,plan.links)
    }
    values.set(key,JSON.stringify(valid))
    const reopened=openLibrary()
    assert.equal(reopened.active.buildings.size,auto.size)
    values.clear()
    const records=locationIds.map((location,i)=>{
      const f=newFactory('Test '+i,location)
      f.stage='custom'
      f.custom={...presets.II,belt:70+i}
      f.buildings.set(i+',0',unit('pylon'))
      return {...f,buildings:[...f.buildings]}
    })
    const other={...records[2],id:'other',name:'Second'}
    const oldLibrary=JSON.stringify({schemaVersion:5,activeId:records[2].id,factories:[...records,other]})
    values.set('aic.factories',oldLibrary)
    const migratedLocations=openLibrary()
    assert.equal(migratedLocations.active.location,'infra')
    assert.equal(migratedLocations.active.id,records[2].id)
    assert.equal(migratedLocations.factories.length,2)
    assert.equal(values.get('aic.factories'),oldLibrary)
    for(const [i,location] of locationIds.entries()) {
      const shelf=migratedLocations.get(location)
      assert.equal(shelf.active.id,records[i].id)
      assert.equal(shelf.active.custom.belt,70+i)
      assert.ok(shelf.active.buildings.has(i+',0'))
      assert.ok(shelf.factories.every(f=>f.location===location))
      assert.ok(values.has('aic.factories.'+location))
    }
    const pass=values.get(key)
    assert.equal(migratedLocations.save({factories:migratedLocations.factories,activeId:other.id}),'')
    assert.equal(openLibrary().get('infra').active.id,other.id)
    assert.equal(values.get(key),pass)
    assert.ok(migratedLocations.save({factories:[...migratedLocations.factories,migratedLocations.get('pass').active],activeId:other.id}))
    const infra=values.get('aic.factories.infra')
    values.set(key,'bad save')
    const isolated=openLibrary()
    assert.ok(isolated.get('pass').saveError)
    assert.equal(isolated.active.id,other.id)
    assert.equal(isolated.save({factories:isolated.factories,activeId:other.id}),'')
    assert.equal(values.get(key),'bad save')
    const activeLocation=values.get('aic.activeLocation')
    const target=isolated.get('wuling')
    window.localStorage.setItem=(k,v)=>{
      if(k==='aic.factories.wuling') throw Error('quota')
      values.set(k,v)
    }
    assert.ok(isolated.save({factories:target.factories,activeId:target.active.id},true))
    assert.equal(values.get('aic.activeLocation'),activeLocation)
    window.localStorage.setItem=()=>{throw Error('quota')}
    assert.ok(isolated.save({factories:isolated.factories,activeId:records[2].id},true))
    assert.equal(isolated.get('infra').active.id,other.id)
    assert.equal(values.get('aic.factories.infra'),infra)
  } finally {
    if(original===undefined) delete globalThis.window
    else globalThis.window=original
  }
  console.log('Auto recipes, reports, legacy migration and storage failure handling passed')
}
