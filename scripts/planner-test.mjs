import assert from 'node:assert/strict'

// Cross-check the displayed lines, independently of the optimizer's matrix.
export async function testPlanner(server) {
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {plan}=await load('engine/planner')
  const {recipes}=await load('data/database')
  const {presets}=await load('technology')
  const {defaults}=await load('engine/region')
  const rules={...defaults('domain_1'),enabled:true}
  rules.caps.item_iron_ore=15
  const iron='item_iron_nugget'
  const reserve=rate=>({reserved:[{item:'item_iron_cmpt',rate}]})
  const combined=plan(iron,30,rules,presets.II,false,reserve(6))
  assert.equal(combined.rate,9)
  assert.equal(combined.lines.find(l=>l.item?.id==='item_iron_ore').outputs[0].rate,15)
  assert.equal(combined.lines.find(l=>l.id==='component_iron_cmpt_1').outputs[0].rate,6)
  assert.ok(combined.equipment>=18)
  assert.equal(plan(iron,0,rules,presets.II,true,reserve(6)).rate,9)
  assert.equal(plan(iron,30,rules,presets.II,false,reserve(16)).error,'missing')
  assert.equal(plan(iron,30,rules,presets.II,false,reserve(0)).error,'invalid')
  assert.equal(plan(iron,30,rules,presets.II,false,{recipe:'furnance_iron_nugget_2'}).error,'missing')
  assert.equal(plan(iron,30,rules,presets.II,false,{recipe:'furnance_iron_nugget_1'}).rate,15)
  const targets=new Set(recipes.flatMap(r=>r.outputs.map(f=>f.itemId)))
  const scenarios=[defaults('domain_2'),...['domain_1','domain_2'].map(id=>({...defaults(id),enabled:true}))]
  for(const rules of scenarios) {
    const name=rules.enabled?rules.domain:'sandbox'
    const missing=[]
    const unknown=[]
    for(const id of targets) {
      const result=plan(id,30,rules,presets.II)
      if(result.error==='unknown') {
        unknown.push(id)
        continue
      }
      if(result.error) {
        assert.equal(result.error,'missing')
        missing.push(id)
        continue
      }
      const balance={[id]:-result.rate}
      assert.ok(result.rate>0 && result.rate<=30+1e-6,id)
      for(const line of result.lines) {
        assert.ok(Number.isInteger(line.count) && line.count>=1,id+' '+line.id)
        for(const [list,sign] of [[line.inputs,-1],[line.outputs,1]]) for(const f of list) {
          balance[f.item]=(balance[f.item]??0)+sign*f.rate
          const cap=rules.caps[f.item]
          if(rules.enabled && line.item && cap!==undefined) assert.ok(f.rate<=cap+1e-5,id+' '+f.item)
        }
        if(line.r?.projector) {
          const gas=line.inputs.find(f=>f.item==='item_gas_xiranite')
          assert.equal(gas.rate,6*line.count)
        }
      }
      for(const [item,q] of Object.entries(balance))
        assert.ok(q>=-1e-5,[name,id,item,q].join(' '))
    }
    assert.ok(missing.length<targets.size && !missing.includes('item_iron_nugget'))
    assert.deepEqual(unknown,name==='domain_1'?['item_proc_battery_3']:[])
    console.log('Planner '+name+': '+(targets.size-missing.length-unknown.length)+' balanced, '+missing.length+' without a plan, '+unknown.length+' unresolved')
  }
}
