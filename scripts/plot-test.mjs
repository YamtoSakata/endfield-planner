import assert from 'node:assert/strict'

export async function testPlot(server) {
  const {insidePlot,locations}=await server.ssrLoadModule('/src/plot.ts')
  const {route,ports}=await server.ssrLoadModule('/src/network.ts')
  const {snapshot,selectPlot,selectStage,click,choose,rotate,connect,toggleAnalysis,remove,createFactory,applyCopy,prepareCopy,copySources}=await server.ssrLoadModule('/src/store.ts')
  const copyFrom=location=>assert.equal(applyCopy(prepareCopy(copySources().find(f=>f.location===location))),undefined)
  const {targetCenter}=await server.ssrLoadModule('/src/canvas/analysis.ts')
  const {forgeZones}=await server.ssrLoadModule('/src/canvas/zones.ts')
  const origin={x:5,y:5}
  const positions=[[14,5],[5,14],[-4,5],[5,-4]]
  for(const [i,rotation] of [0,90,180,270].entries()) {
    for(const n of [1,2]) {
      const zones=forgeZones(origin,{kind:'magic_spawner_'+n,rotation})
      assert.equal(zones.length,n)
      zones.forEach(({x,y,w,h},j)=>assert.deepEqual([x,y,w,h],[...positions[(i+j)%4],5,5]))
    }
  }
  const build=(kind,x,y)=>{choose(kind);click({x,y})}
  const reset=()=>{
    choose('select')
    for(const id of snapshot().buildings.keys()) remove(id)
    selectPlot(0)
  }
  assert.deepEqual(Object.values(locations).map(({size})=>size),[70,40,40,40,80,50,50,65,0])
  assert.ok(insidePlot(0,{x:-100,y:900}))
  for(const n of [40,50,65,70,80]) {
    selectPlot(n)
    createFactory()
    build('pylon',-1,0)
    build('pylon',0,-1)
    build('pylon',0,n)
    build('pylon',n,0)
    build('source',n-2,0)
    build('source',0,n-1)
    assert.equal(snapshot().buildings.size,1)
    build('pylon',n-1,n-1)
    assert.equal(snapshot().buildings.size,1)
    build('pylon',n-4,n-4)
    build('furnance_1',4,n-3)
    assert.equal(snapshot().buildings.size,3)
    if(n===70) {
      build('source',0,n-2)
      choose('select')
      click({x:0,y:n-2})
      rotate()
      assert.equal(snapshot().buildings.get('0,'+(n-2)).rotation,0)
    }
    reset()
  }
  for(const tool of ['belt','pipe']) {
    const from={x:tool==='belt'?1:2,y:1}
    selectPlot(40)
    createFactory()
    build('source',0,0)
    choose(tool)
    connect(from)
    connect({x:40,y:3})
    assert.equal(snapshot().links.length,0)
    connect({x:39,y:3})
    assert.equal(snapshot().links.length,1)
    const old=snapshot().links[0]
    connect({x:39,y:3})
    connect({x:39,y:-1})
    assert.equal(snapshot().links[0],old)
    selectPlot(70)
    assert.equal(snapshot().start,null)
    assert.equal(snapshot().links.length,0)
    copyFrom('pass')
    choose(tool)
    connect({x:39,y:3})
    connect({x:45,y:3})
    build('furnance_1',38,8)
    selectStage('I')
    assert.equal(snapshot().plot,70)
    const {buildings,links,stats}=snapshot()
    selectPlot(40)
    assert.equal(snapshot().stats.outside,0)
    copyFrom('center')
    toggleAnalysis()
    const warnings=()=>snapshot().analysis.findings.filter(f=>f.text==='Объект выходит за пределы площадки AIC')
    assert.equal(snapshot().stats.outside,2)
    assert.deepEqual(warnings().map(f=>f.target),['38,8','edge:0'])
    assert.ok(snapshot().analysis.findings.some(f=>f.target==='edge:0' && f.label==='Тупик'))
    assert.deepEqual(targetCenter(warnings()[1]),{x:40.5,y:3.5})
    assert.equal([...buildings.values()].find(b=>b.kind==='pac')?.kind,'pac')
    assert.equal([...snapshot().buildings.values()].filter(b=>b.kind==='sub_pac').length,1)
    assert.deepEqual(snapshot().links,links)
    assert.equal(snapshot().stats.generation,stats.generation)
    selectPlot(0)
    toggleAnalysis()
    assert.equal(snapshot().stats.outside,0)
    assert.equal(warnings().length,0)
    toggleAnalysis()
    selectPlot(70)
    reset()
  }
  // Both ends are legal. The only possible detour goes outside the plot.
  const wall=new Map([['1,0',{kind:'source',rotation:0}]])
  const from=ports('1,0',wall.get('1,0')).find(p=>p.mode==='belt')
  const end={...from,id:'',out:false,x:6,y:3}
  for(let y=0;y<32;y++) wall.set('4,'+y,{kind:'splitter',rotation:0})
  assert.ok(route(wall,[],from,end).some(p=>p.y<0))
  assert.equal(route(wall,[],from,end,32),null)
  wall.delete('4,28')
  const path=route(wall,[],from,end,32)
  assert.ok(path.every(p=>insidePlot(32,p)) && path.some(p=>p.x===4&&p.y===28))
  const boundary=new Map([['0,30',{kind:'source',rotation:0}]])
  const port=ports('0,30',boundary.get('0,30')).find(p=>p.mode==='belt')
  assert.equal(route(boundary,[],port,end,32),null)
  selectStage('II')
  console.log('AIC plots: footprints, rotation, routing, resizing and Tab passed')
}
