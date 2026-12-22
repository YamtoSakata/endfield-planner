import assert from 'node:assert/strict'

// Cross-check the displayed lines, independently of the optimizer's matrix.
export async function testPlanner(server) {
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {plan}=await load('engine/planner')
  const {recipes}=await load('data/database')
  const {presets}=await load('technology')
  const {defaults}=await load('engine/region')
  const targets=new Set(recipes.flatMap(r=>r.outputs.map(f=>f.itemId)))
  const scenarios=[defaults('domain_2'),...['domain_1','domain_2'].map(id=>({...defaults(id),enabled:true}))]
  for(const rules of scenarios) {
    const name=rules.enabled?rules.domain:'sandbox'
    const missing=[]
    for(const id of targets) {
      const result=plan(id,30,rules,presets.II)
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
    console.log('Planner '+name+': '+(targets.size-missing.length)+' balanced, '+missing.length+' without a plan')
  }
}
