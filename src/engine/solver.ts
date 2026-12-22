import { beltFilter } from '../ports'
import { exposure, family, forgeRecipe, fuel, fuelRate, isForge, projections, resolveForgeSettings, type Exposure } from './projections'
import { solve, type Constraint } from 'yalps'
import { isGridIndependent, isCore, items, machines, recipeById, type Flow, type Recipe } from '../data/database'
import { laneKey, outletResource, type Link, type Port } from '../network'
import { capacity, presets, type LimitKey, type Technology } from '../technology'
import { gasCoverage } from './coverage'
import { pipePartners } from '../pipelines'
import { position, type Building } from '../types'

type Rates = Record<string, number>
type Node = {
  id: string
  building: Building
  incoming: number[]
  outgoing: number[]
  recipe?: Recipe
  inputs: Rates
  outputs: Rates
  maxLoad: number
  rawCaps?:Rates
  active: boolean
}
type Edge = {
  index: number
  from: Node
  to: Node
  link: Link
  cap: ReturnType<typeof capacity>
  materials: Set<string>
  gate?:boolean
  hits: Exposure[]
  yields: Map<string,Rates>
  results: Set<string>
  speed:number
  item?: string
}
const EPS = 1e-7
const role = (n: Node) => machines[n.building.kind].role
const mode = (item: string) => items[item].phase === 'solid' ? 'belt' : 'pipe'
const add = (r: Rates, id: string, value: number) => r[id] = (r[id] ?? 0) + value
function totals(flows: Flow[]) {
  const rates: Rates = {}
  for (const f of flows) add(rates, f.itemId, f.perMinute)
  return rates
}

function graph(buildings: Map<string,Building>, links: Link[], tech: Technology, active: Set<string>) {
  const nodes = new Map<string, Node>()
  const partners=pipePartners(buildings)
  const counts: Rates = {}
  function lane(p:Port) {
    const key=laneKey(p,buildings,partners)
    const b=buildings.get(p.id)!
    // Both ends share one conservation equation per local socket. A missing
    // partner leaves a closed end, never a warehouse withdrawal or delivery.
    if(machines[b.kind].pipeDepot && !nodes.has(key)) {
      const peer=partners.get(p.id)
      nodes.set(key,{id:p.out && peer?peer:p.id,building:{kind:'bridge',rotation:0},
        incoming:[],outgoing:[],inputs:{},outputs:{},maxLoad:1,
        active:!!peer && active.has(peer) && active.has(p.id)})
    }
    // A belt returning goods to the core must not create a feedback loop
    // with an unrelated withdrawal. Each connected socket is its own depot.
    if(isCore(b.kind) && !nodes.has(key)) {
      const building:Building={kind:p.out?'source':'sink',rotation:0,resource:p.out?outletResource(b,p):undefined}
      nodes.set(key,{id:p.id,building,incoming:[],outgoing:[],inputs:{},outputs:{},maxLoad:1,active:active.has(p.id)})
    }
    return nodes.get(key)!
  }
  for (const [id,building] of buildings) {
    if(isCore(building.kind) || machines[building.kind].pipeDepot) continue
    const recipe = isForge(building.kind)?forgeRecipe(building):recipeById[building.recipe ?? '']
    const inputs:Rates = recipe?.projector?{[fuel]:fuelRate}:totals(recipe?.inputs ?? [])
    const sustain = machines[building.kind].sustain
    if (recipe && sustain) add(inputs, sustain.itemId, sustain.ratePerMinute)
    if (recipe && active.has(id)) add(counts, recipe.id, 1)
    // The two axes of a bridge have independent material and balance equations.
    for (const key of building.kind === 'bridge' ? [id+'/0',id+'/1'] : [id]) {
      nodes.set(key, {id, building, incoming:[], outgoing:[], recipe, inputs,
        outputs:recipe?.projector?{}:totals(recipe?.outputs ?? []), maxLoad:1, active:active.has(id)})
    }
  }
  for (const n of nodes.values()) {
    if (!n.recipe || !n.active) continue
    const count = counts[n.recipe.id]
    if(n.recipe.projector) continue
    n.maxLoad = Math.floor(count / (n.recipe.facilitiesPerRun ?? 1)) / count
  }
  // Keep open edges in the results, but never connect unrelated cut ends
  // through a common node or count them as real supplies and deliveries.
  const end:Node = {id:'',building:{kind:'sink',rotation:0},incoming:[],outgoing:[],
    inputs:{},outputs:{},maxLoad:0,active:false}
  const start:Node = {...end,building:{kind:'source',rotation:0}}
  const edges: Edge[] = links.map((link,index) => {
    // A parked run occupies its path, but has no material, demand or
    // backpressure until it is connected to a consumer again.
    const from = link.from.id && !link.reserve ? lane(link.from) : start
    const to = link.to.id && !link.reserve ? lane(link.to) : end
    if (from.id) from.outgoing.push(index)
    if (to.id) to.incoming.push(index)
    return {index, from, to, link, cap:capacity(link, buildings, tech), materials:new Set(),hits:[],yields:new Map(),results:new Set(),speed:tech.belt}
  })
  return {nodes:[...nodes.values()], edges, partners}
}

// Trace product types independently of numeric flow. A blocked merger must still
// report a conflict, and an unrelated branch before the merger can keep working.
function assignMaterials(nodes: Node[], edges: Edge[],running=new Set<string>(),equilibrium=true) {
  const projection=projections(nodes,running,equilibrium)
  const {fields,issues}=projection
  for(const edge of edges) {
    edge.materials.clear()
    edge.results.clear()
    edge.yields.clear()
    edge.hits=[]
    edge.item=undefined
  }
  function downstream(start: number) {
    const seen = new Set([start])
    for (const i of seen) {
      const {to,link} = edges[i]
      if (role(to) === 'belt') for (const j of to.outgoing) {
        if (edges[j].link.from.mode === link.from.mode) seen.add(j)
      }
    }
    return seen
  }
  for (const n of nodes) {
    if (role(n) === 'belt') continue
    const products = n.building.resource ? [n.building.resource] : Object.keys(n.outputs)
    const outlets = n.outgoing.map(i => {
      const path = downstream(i)
      const possible = products.filter(item => mode(item) === edges[i].link.from.mode)
      const wanted = possible.filter(item => [...path].some(j => edges[j].to.inputs[item]))
      return {path, start:i, choices:wanted.length ? wanted : possible}
    })
    // Route specific consumers first, then assign distinct co-products to free ports.
    const used = new Set<string>()
    for (const {path,start,choices} of outlets.sort((a,b) => a.choices.length-b.choices.length)) {
      const item = choices.find(id => !used.has(id)) ?? choices[0]
      if (!item) continue
      used.add(item)
      const pending:[number,string][]=[[start,item]]
      for(const [i,input] of pending) {
        const edge=edges[i]
        if(edge.materials.has(input)) continue
        edge.materials.add(input)
        const yields:Rates={}
        const hits=fields.size && edge.link.from.mode==='belt'
          ? exposure(role(edge.to)==='belt'?[...edge.link.cells,edge.link.to]:edge.link.cells,fields,input,edge.speed):[]
        let unchanged=1
        for(const hit of hits) {
          unchanged-=hit.fraction
          add(yields,hit.product,hit.fraction)
          if(edge.to.id) for(const id of hit.field.ids) issues.delete(id)
        }
        if(unchanged>EPS) yields[input]=unchanged
        if(hits.length) edge.hits=hits
        edge.yields.set(input,yields)
        for(const result of Object.keys(yields)) {
          edge.results.add(result)
          if(role(edge.to)!=='belt') continue
          const next=edge.to.outgoing.filter(j=>path.has(j))
          const filter=(j:number)=>beltFilter(edge.to.building,edges[j].link.from)
          const matches=next.filter(j=>filter(j)===result)
          for(const j of matches.length?matches:next.filter(j=>!filter(j))) pending.push([j,result])
        }
      }
    }
  }
  for(const e of edges) {
    const [item]=e.materials
    if(e.materials.size===1 || (family.has(item) && [...e.materials].every(m=>family.get(m)===family.get(item)))) e.item=item
  }
  return projection
}

export function compatibleRecipes(kind:string, supplied:Set<string>,excluded?:Set<string>) {
  const {recipes,sustain}=machines[kind]
  if(!supplied.size) return []
  // Prefer complete recipes that actually use the connected inputs. A first
  // belt or pipe can also identify a recipe before its other feeds arrive.
  const candidates=recipes.filter(r=>!excluded?.has(r.id)).map(recipe=>{
    const needed=new Set(recipe.inputs.map(f=>f.itemId))
    if(sustain) needed.add(sustain.itemId)
    const matches=[...needed].filter(item=>supplied.has(item)).length
    return {recipe,matches,missing:needed.size-matches}
  }).filter(c=>c.matches && (!c.missing || c.matches===supplied.size))
  return candidates.sort((a,b)=>a.missing-b.missing || b.matches-a.matches).map(c=>c.recipe)
}

// Resolve types before solving for rates. Rebuild from pinned recipes so a
// detached cycle cannot keep itself configured using yesterday's outputs.
export function autoRecipes(buildings:Map<string,Building>, links:Link[],excluded?:Set<string>) {
  const result=new Map(buildings)
  resolveForgeSettings(result)
  const automatic:string[]=[]
  for(const [id,b] of result) {
    if(!machines[b.kind].recipes.length || (b.recipe && !b.autoRecipe)) continue
    automatic.push(id)
    if(b.recipe) result.set(id,{...b,recipe:undefined,autoRecipe:undefined})
  }
  if(!links.length || !automatic.length) return result
  const seen=new Set<string>()
  // A pass advances at least one stage in an acyclic chain. Feedback through
  // a mixed merger can oscillate, so leave unstable choices to manual control.
  for(let pass=0;pass<=2*automatic.length;pass++) {
    const {nodes,edges}=graph(result,links,presets.II,new Set(result.keys()))
    assignMaterials(nodes,edges)
    const suppliedForges=nodes.filter(n=>n.recipe?.projector && n.incoming.some(i=>edges[i].item===fuel))
    if(suppliedForges.length) assignMaterials(nodes,edges,new Set(suppliedForges.map(n=>n.id)))
    const changes=new Map<string,string|undefined>()
    for(const n of nodes) {
      const b=n.building
      if(!machines[b.kind].recipes.length || (b.recipe && !b.autoRecipe)) continue
      const supplied=new Set(n.incoming.flatMap(i=>edges[i].item?[...edges[i].results]:[]))
      const recipe=compatibleRecipes(b.kind,supplied,excluded)[0]?.id
      if(recipe!==b.recipe) changes.set(n.id,recipe)
    }
    if(!changes.size) break
    const signature=JSON.stringify([...changes])
    const unstable=seen.has(signature) || pass===2*automatic.length
    for(const [id,choice] of changes) {
      const recipe=unstable?undefined:choice
      result.set(id,{...result.get(id)!,recipe,autoRecipe:recipe?true:undefined})
    }
    if(unstable) break
    seen.add(signature)
  }
  return result
}

function accepts(e: Edge) {
  if(e.gate) return e.item==='item_liquid_sewage' && e.from.active
  return !!e.item && e.from.active && e.to.active && e.link.from.mode === e.link.to.mode &&
    (role(e.to) === 'sink' || role(e.to) === 'belt' || [...e.results].every(m=>!!e.to.inputs[m]))
}

// Each material has its own balance. Unused duplicate sockets are optional,
// but an empty group for a required product forces utilization to zero.
function balances(n: Node, edges: Edge[]) {
  const groups = (rates: Rates, indices: number[]) => Object.entries(rates).map(([item,rate]) =>
    ({item,rate,ports:indices.filter(i => indices===n.incoming?edges[i].results.has(item):edges[i].item===item)}))
  return [...groups(n.inputs,n.incoming), ...groups(n.outputs,n.outgoing)]
}

// Start with physical upper bounds, not zero: a closed return path may already
// contain bottles or water. Require an external feed into the production network,
// but do not require a separate source for each recirculated ingredient.
function settleBounds(nodes: Node[], edges: Edge[], measureOffers=false) {
  const fed = new Set(nodes.filter(n => n.active && role(n) === 'source'))
  for (const n of fed) for (const i of n.outgoing) if (accepts(edges[i])) fed.add(edges[i].to)
  const upper = edges.map(e => fed.has(e.from) && accepts(e) ? e.cap.max : 0)
  const groups = new Map(nodes.map(n => [n,balances(n,edges)]))
  let pending = new Set(fed)
  let iterations = 0
  // Only tighter bounds are propagated. In slowly converging loops the LP
  // below still solves the simultaneous equalities exactly within its tolerance.
  const maxPasses = 2*nodes.length + 32
  while (pending.size && iterations < maxPasses) {
    iterations++
    const current = pending
    pending = new Set()
    for (const n of current) {
      function tighten(i: number, max: number) {
        if (upper[i] <= max+EPS) return
        upper[i] = max
        pending.add(edges[i].from === n ? edges[i].to : edges[i].from)
      }
      const total = (ports: number[]) => ports.reduce((sum,i) => sum+upper[i],0)
      if (role(n) === 'belt') {
        const max = Math.min(total(n.incoming),total(n.outgoing))
        // Measure the independent offers before the shared outlet throttles
        // them. E.g. 90 + 30 into a 60 line must retain the 3:1 ratio.
        if (!measureOffers || n.building.kind!=='merger' || !max)
          for (const i of n.incoming) tighten(i,max)
        for (const i of n.outgoing) tighten(i,max)
      } else if (n.recipe) {
        const io = groups.get(n)!
        const load = Math.min(n.maxLoad,...io.map(g => total(g.ports)/g.rate))
        for (const {ports,rate} of io) for (const i of ports) tighten(i,rate*load)
      } else if (role(n) === 'source') {
        for (const i of n.outgoing) tighten(i,machines[n.building.kind].capacity ?? Infinity)
      }
    }
  }
  return {upper,groups,iterations}
}

// Find strongly connected components without recursion. Keep recirculation
// in the physical balances, but never reward it as an extra useful branch.
function cycleEdges(nodes: Node[], edges: Edge[]) {
  const seen = new Set<Node>(), order: Node[] = []
  for (const root of nodes) {
    if (seen.has(root)) continue
    const stack = [{node:root,next:0}]
    seen.add(root)
    while (stack.length) {
      const top = stack[stack.length-1]
      if (top.next === top.node.outgoing.length) {
        order.push(top.node)
        stack.pop()
        continue
      }
      const {to} = edges[top.node.outgoing[top.next++]]
      if (!seen.has(to)) {
        seen.add(to)
        stack.push({node:to,next:0})
      }
    }
  }
  const component = new Map<Node,Node>()
  for (const root of order.reverse()) {
    if (component.has(root)) continue
    const queue = new Set([root])
    for (const n of queue) {
      component.set(n,root)
      for (const i of n.incoming) if (edges[i].from.id && !component.has(edges[i].from)) queue.add(edges[i].from)
    }
  }
  return new Set(edges.filter(e => e.from.id && e.to.id && component.get(e.from) === component.get(e.to)).map(e => e.index))
}

// Prioritize equal shares at the trunk before dividing a nested branch.
function branchGroups(nodes: Node[], edges: Edge[], cyclic: Set<number>, split: boolean) {
  const external = (i: number) => !!edges[i].from.id && !!edges[i].to.id && !cyclic.has(i)
  const before = (n: Node) => (split ? n.incoming : n.outgoing).filter(external)
  const after = (n: Node) => (split ? n.outgoing : n.incoming).filter(external)
  const pending = new Map(nodes.map(n => [n,before(n).length]))
  const queue = nodes.filter(n => !pending.get(n))
  const depth = new Map<Node,number>()
  const groups: {branches:number[], level:number}[] = []
  for (const n of queue) {
    const level = depth.get(n) ?? 0
    const branches = after(n)
    const junction = n.building.kind === (split ? 'splitter' : 'merger') && branches.length > 1
    if (junction) groups.push({branches,level})
    for (const i of branches) {
      const next = split ? edges[i].to : edges[i].from
      depth.set(next, Math.max(depth.get(next) ?? 0, level + Number(junction)))
      pending.set(next,pending.get(next)!-1)
      if (!pending.get(next)) queue.push(next)
    }
  }
  return groups.sort((a,b)=>a.level-b.level)
}

// Forward pass over the acyclic branches. Bounds alone overestimate the
// offer of a branch sharing a feed with other splitter outputs.
function mergerOffers(nodes:Node[], edges:Edge[], cyclic:Set<number>) {
  const {upper:offer,groups}=settleBounds(nodes,edges,true)
  const pending=new Map(nodes.map(n=>[n,n.incoming.filter(i=>edges[i].from.id && !cyclic.has(i)).length]))
  const queue=nodes.filter(n=>!pending.get(n))
  const total=(ports:number[])=>ports.reduce((s,i)=>s+offer[i],0)
  for(const n of queue) {
    if(role(n)==='belt') {
      let remaining=total(n.incoming)
      // Fill the smallest demand first and divide the rest equally.
      const outlets=[...n.outgoing].sort((a,b)=>offer[a]-offer[b])
      for(const [j,i] of outlets.entries()) {
        offer[i]=Math.min(offer[i],remaining/(outlets.length-j))
        remaining-=offer[i]
      }
    } else if(n.recipe) {
      const io=groups.get(n)!
      const load=Math.min(n.maxLoad,...io.map(g=>total(g.ports)/g.rate))
      for(const i of n.outgoing) if(edges[i].item)
        offer[i]=Math.min(offer[i],n.outputs[edges[i].item!]*load)
    }
    for(const i of n.outgoing) {
      const {to}=edges[i]
      if(cyclic.has(i)||!to.id) continue
      pending.set(to,pending.get(to)!-1)
      if(!pending.get(to)) queue.push(to)
    }
  }
  return offer
}

type Projection = { flow:number[]; loads:Rates; streams:{received:Rates}[] }

function optimize(nodes: Node[], edges: Edge[], plan?:Projection, poweredForges?:Set<string>) {
  const {upper,groups,iterations} = settleBounds(nodes,edges)
  const cyclic = cycleEdges(nodes,edges)
  const variables: Record<string,Rates> = {}
  const constraints: Record<string,Constraint> = {}
  const flow: Rates[] = edges.map(e => variables['edge'+e.index] = {})
  const jobs: Node[] = []
  let row = 0
  function bound(limit: Constraint, terms: [Rates,number][]) {
    const key = 'r'+row++
    constraints[key] = limit
    for (const [v,k] of terms) add(v,key,k)
  }
  // In the manual, lift transport limits but keep connectivity, material
  // assignment and conservation. Prefer paths that need fewer upgrades.
  // A junction can carry both a raw material and its processed forms.
  // Keep the existing single variable for ordinary lines.
  type Terms=[Rates,number][]
  const portions=edges.map(e=>{
    const parts=new Map<string,Rates>()
    if(!e.item) return parts
    if(e.materials.size===1) parts.set(e.item,flow[e.index])
    else {
      const terms:Terms=[[flow[e.index],-1]]
      for(const m of e.materials) {
        const part=variables['part'+e.index+m]={}
        parts.set(m,part)
        terms.push([part,1])
      }
      bound({equal:0},terms)
    }
    return parts
  })
  function received(i:number,item:string):Terms {
    const terms:Terms=[]
    for(const [feed,v] of portions[i]) {
      const share=edges[i].yields.get(feed)?.[item]
      if(share) terms.push([v,share])
    }
    return terms
  }
  const products = new Set(plan ? nodes.flatMap(n=>Object.keys(n.outputs)) : [])
  const deliveries = new Map<string,number[]>(), withdrawals = new Map<string,number[]>()
  function collect(groups:Map<string,number[]>,item:string,index:number) {
    const group=groups.get(item)??[]
    group.push(index)
    groups.set(item,group)
  }
  for (const {index,from,to,item,cap} of edges) {
    if (!plan || !upper[index]) bound({max:upper[index]}, [[flow[index],1]])
    else {
      const excess = variables['excess'+index] = {upgrade:-1/cap.max}
      bound({max:cap.max},[[flow[index],1],[excess,-1]])
    }
    flow[index].travel = -1
    if (to.active && role(to) === 'sink') flow[index].delivery = 1
    if (!plan || !item) continue
    if (to.active && role(to)==='sink') for(const product of edges[index].results) collect(deliveries,product,index)
    if (role(from)==='source') collect(withdrawals,item,index)
  }
  if (plan) for (const [item,indices] of deliveries) {
    const shipped=indices.reduce((s,i)=>s+(plan.streams[i].received[item]??0),0)
    const terms=indices.flatMap(i=>received(i,item))
    bound({min:shipped},terms)
    // Keep existing net products, including items also pulled from storage.
    // A depot-to-depot transfer cannot increase the production objective.
    if (!products.has(item)) continue
    const sources=withdrawals.get(item)??[]
    const net=shipped-sources.reduce((s,i)=>s+plan.flow[i],0)
    for (const i of sources) terms.push([flow[i],-1])
    if (net>EPS) bound({min:net},terms)
    for (const [v,k] of terms) add(v,'production',k)
  }
  for (const n of nodes) {
    if (role(n) === 'belt') {
      const materials=new Set(n.incoming.flatMap(i=>[...edges[i].results]))
      for(const item of materials) {
        const terms=n.incoming.flatMap(i=>received(i,item))
        for(const i of n.outgoing) {
          const part=portions[i].get(item)
          if(part) terms.push([part,-1])
        }
        if(terms.length) bound({equal:0},terms)
      }
    } else if (role(n) === 'source') {
      const cap = machines[n.building.kind].capacity
      if (cap) {
        const terms:[Rates,number][] = n.outgoing.map(i => [flow[i],1])
        if (plan) terms.push([variables['pump'+n.id]={copies:-1/cap},-1])
        bound({max:cap},terms)
      }
    } else if (n.recipe && n.active) {
      const load: Rates = {}
      variables['load'+n.id] = load
      jobs.push(n)
      if(n.recipe.projector) {
        if(poweredForges) bound({equal:Number(poweredForges.has(n.id))},[[load,1]])
        else load.forges=1
      } else if (plan && n.maxLoad > 0) {
        // Only installed capacity earns utilization. Extra runs are allowed
        // to balance adjacent stages, then minimized to prevent unlimited
        // expansion. Keep return loops bounded by their installed machines.
        const installed = variables['installed'+n.id] = {utilization:1/n.maxLoad}
        bound({max:n.maxLoad},[[installed,1]])
        bound({max:0},[[installed,1],[load,-1]])
        if (n.incoming.some(i=>cyclic.has(i)) || n.recipe.powerGeneration || n.recipe.environment)
          bound({max:n.maxLoad},[[load,1]])
        else load.copies = -1/n.maxLoad
        if (!n.recipe.outputs.length) bound({min:plan.loads[n.id]??0},[[load,1]])
      } else bound({max:n.maxLoad},[[load,1]])
      // One load for every ingredient, product, by-product and catalyst.
      for (const {ports,rate,item} of groups.get(n)!) {
        const terms:Terms=ports.flatMap(i=>edges[i].to===n?received(i,item):[[flow[i],1] as [Rates,number]])
        bound({equal:0},[...terms,[load,-rate]])
      }
      if (!n.recipe.outputs.length) load.delivery = Object.values(n.inputs).reduce((a,b) => a+b,0)
    }
  }
  const caps=nodes.find(n=>n.rawCaps)?.rawCaps
  if(caps) for(const [item,max] of Object.entries(caps)) {
    const sources=edges.filter(e=>role(e.from)==='source'&&e.item===item)
    if(sources.length) bound({max},sources.map(e=>[flow[e.index],1]))
  }
  // Choose whole forges before balancing branches. A shared gas supply of
  // 9/min can run one building, never two half-strength projections.
  const switches=poweredForges?[]:jobs.filter(n=>n.recipe?.projector).map(n=>'load'+n.id)
  const objectives:string[]=switches.length?['forges']:[]
  function balance(branches:number[],objective:string,weights?:number[]) {
    if(!objectives.includes(objective)) objectives.push(objective)
    // Keep the objective in items/min. Otherwise the LP tolerance on a
    // fraction gets amplified by the full line rate in the next pass.
    const scale=weights ? Math.max(...branches.map(i=>weights[i])) : 1
    // Maximize pairwise minima of absolute rates at splitters, and of
    // accepted fractions at mergers. A capped third arm drops out naturally.
    for (const [j,a] of branches.entries()) for (const b of branches.slice(j+1)) {
      const share = variables['share'+row] = {[objective]:1}
      if(weights) bound({max:scale},[[share,1]])
      for (const i of [a,b]) bound({max:0},[[share,weights?weights[i]/scale:1],[flow[i],-1]])
    }
  }
  if(!plan) {
    const mergers=branchGroups(nodes,edges,cyclic,false)
    if(mergers.length) {
      const offer=mergerOffers(nodes,edges,cyclic)
      for(const {branches,level} of mergers) {
        const inputs=branches.filter(i=>offer[i]>EPS)
        // A later merger may impose pressure even when this trunk alone
        // would have enough capacity for all offers.
        if(inputs.length>1) balance(inputs,'merge'+level,offer)
      }
    }
    for(const {branches,level} of branchGroups(nodes,edges,cyclic,true)) {
      balance(branches,'split'+level)
      // Within equal branch totals, divide each material fairly as well.
      // Otherwise the solver could sort a mixed belt with no filter installed.
      for(const [j,a] of branches.entries()) for(const b of branches.slice(j+1)) {
        if(portions[a].size<2) continue
        for(const [item,part] of portions[a]) {
          const peer=portions[b].get(item)
          if(!peer) continue
          const share=variables['portion'+row]={distribution:1}
          bound({max:0},[[share,1],[part,-1]])
          bound({max:0},[[share,1],[peer,-1]])
        }
      }
    }
  }
  if (plan) objectives.push('utilization','copies','production','upgrade','travel')
  else objectives.push('delivery','travel')
  if(edges.some(e=>e.materials.size>1 && e.from.building.kind==='splitter')) objectives.splice(-1,0,'distribution')
  let values = new Map<string,number>()
  const optima = new Map<string,number>()
  let approximate = false
  for (const objective of objectives) {
    const model = {variables,constraints,objective,binaries:objective==='forges'?switches:undefined}
    let result = solve(model,{precision:1e-10})
    // YALPS rounds the objective. Fixing a rounded-up optimum as an exact
    // equality can make a later pass infeasible for fractional capacities.
    if (result.status !== 'optimal') {
      for (const [key,value] of optima) constraints[key] = {min:value-EPS}
      result = solve(model,{precision:1e-9})
    }
    if (result.status !== 'optimal') {
      // Retain the last feasible balance if a subsequent optimization cycles.
      approximate = true
      break
    }
    values = new Map(result.variables)
    if(objective==='forges') for(const id of switches)
      bound({equal:Math.round(values.get(id)??0)},[[variables[id],1]])
    optima.set(objective,result.result)
    constraints[objective] = {equal:result.result}
  }
  const streams=edges.map(e=>{
    const sent:Rates={},received:Rates={}
    let changes=0
    for(const [feed] of portions[e.index]) {
      const rate=Math.max(0,values.get(e.materials.size===1?'edge'+e.index:'part'+e.index+feed)??0)
      sent[feed]=rate
      for(const [item,share] of Object.entries(e.yields.get(feed)!)) {
        if(rate*share>EPS) add(received,item,Math.round(rate*share*1e10)/1e10)
        if(item!==feed) changes+=rate*share
      }
    }
    return {sent,received,changes}
  })
  return {
    approximate, iterations, cyclic,streams,
    changes:streams.map((v,i)=>edges[i].hits.length?v.changes:undefined),
    flow:edges.map(e => Math.min(plan?Infinity:e.cap.max,Math.max(0,values.get('edge'+e.index) ?? 0))),
    loads:Object.fromEntries(jobs.flatMap(n => {
      const value = values.get('load'+n.id)
      return value ? [[n.id,plan?value:Math.min(n.maxLoad,value)]] : []
    })) as Rates
  }
}

export type NodeIssue =
  | {kind:'capacity'; item:string; edge:number; limits:LimitKey[]}
  | {kind:'missingOutput'|'blockedOutput'; item:string}

function diagnostics(nodes: Node[], edges: Edge[], flow: number[], loads: Rates, cyclic: Set<number>) {
  const saturated = edges.map(e => flow[e.index] > 0 && flow[e.index] >= e.cap.max-EPS)
  const belowMax = (n: Node) => n.active && (loads[n.id] ?? 0) < n.maxLoad-EPS
  const nodeIssues: Record<string,NodeIssue[]> = {}
  function report(n: Node, issue: NodeIssue) {
    const list = nodeIssues[n.id] ??= []
    list.push(issue)
  }
  // Propagate spare supply, stopping at full lines. At a merger any additional
  // feed suffices. At a machine every ingredient must have headroom.
  // Start with full headroom and remove unreachable increments. This retains
  // spare capacity when a reusable ingredient is supplied by the loop itself.
  const spare = new Set(nodes.filter(belowMax))
  const suppliers = new Set(spare)
  const extra = (i: number) => accepts(edges[i]) && !saturated[i] && spare.has(edges[i].from)
  for (const n of suppliers) {
    suppliers.delete(n)
    if (!spare.has(n)) continue
    const available = role(n) === 'source'
      ? n.outgoing.reduce((sum,i) => sum + flow[i],0) < (machines[n.building.kind].capacity ?? Infinity)-EPS
      : role(n) === 'belt' ? n.incoming.some(extra)
      : n.recipe && Object.keys(n.inputs).every(k => n.incoming.some(i => edges[i].item === k && extra(i)))
    if (available) continue
    spare.delete(n)
    for (const i of n.outgoing) suppliers.add(edges[i].to)
  }
  const pressure = new Set<Node>()
  // Follow unmet demand even through consecutive full segments. Spare supply
  // stops at the first full segment, so only the upstream choke point is marked.
  const demand = new Set(nodes.filter(n => n.active &&
    (role(n) === 'sink' || (n.recipe && (loads[n.id] ?? 0) < n.maxLoad-EPS))))
  for (const n of demand) for (const i of n.incoming) {
    const {from,item} = edges[i]
    if (item && from.active && role(from) === 'belt' &&
      (!n.recipe || n.inputs[item])) demand.add(from)
  }
  const constraints = edges.map(({from,to,cap,index,materials,item}) => {
    // On a return path the bottleneck can itself be the reason no extra
    // feed reaches the supplier. Check the operating headroom in that loop.
    const bottleneck = saturated[index] && demand.has(to) &&
      (spare.has(from) || (cyclic.has(index) && belowMax(from)))
    const reasons = bottleneck ? cap.binding : []
    if (bottleneck && item) {
      const affected = new Set([from])
      for (const n of affected) {
        pressure.add(n)
        report(n,{kind:'capacity',item,edge:index,limits:reasons})
        for (const i of n.incoming) {
          const previous = edges[i].from
          if (flow[i] > 0 && belowMax(previous) && (spare.has(previous) || cyclic.has(i))) affected.add(previous)
        }
      }
    }
    const conversion=edges[index].hits[0]
    return {...cap,results:[...edges[index].results],converted:conversion && {index:conversion.index,product:conversion.product},saturated:saturated[index],bottleneck,reasons,item,mixed:materials.size>1&&!item,materials:[...materials],
      spare:extra(index),backedUp:!!item && !flow[index] && spare.has(from)}
  })

  // A machine's outlet ends at the next consumer. A shortage of another
  // ingredient there, or a full machine further along, is not a full line.
  function reachesConsumer(checkCapacity:boolean) {
    const reachable=new Set(nodes.filter(n=>role(n)!=='belt'))
    for(const n of reachable) for(const i of n.incoming) {
      if(checkCapacity && saturated[i]) continue
      if(role(edges[i].from)==='belt') reachable.add(edges[i].from)
    }
    return reachable
  }
  const connected=reachesConsumer(false), free=reachesConsumer(true)
  for (const n of nodes) {
    if (!n.recipe || !belowMax(n)) continue
    for (const item of Object.keys(n.outputs)) {
      const ports = n.outgoing.filter(i => edges[i].item === item)
      const dead=!ports.some(i=>connected.has(edges[i].to))
      const full=spare.has(n) && !ports.some(i=>!saturated[i] && free.has(edges[i].to))
      if(!dead && !full) continue
      if (!ports.length) report(n,{kind:'missingOutput',item})
      else if (!ports.some(i => constraints[i].bottleneck)) report(n,{kind:'blockedOutput',item})
      pressure.add(n)
    }
  }
  const mixed = new Set(nodes.filter(n => n.building.kind === 'merger' &&
    n.outgoing.some(i=>edges[i].materials.size>1 && !edges[i].item)).map(n => n.id))
  return {constraints, nodeIssues, mixed, backpressure:new Set([...pressure].map(n => n.id))}
}

export function solveFactory(buildings: Map<string,Building>, links: Link[], tech: Technology = presets.II,
  active = new Set(buildings.keys()),
  baseGeneration = 0, demand = 0, rawCaps?:Rates,gates=new Set<number>(),equilibrium=true) {
  const {nodes,edges,partners} = graph(buildings,links,tech,active)
  for(const i of gates) {
    const edge=edges[i]
    edge.gate=true
    edge.cap.max=Math.min(120,edge.cap.max)
    edge.to={...edge.to,active:true,incoming:[i]}
  }
  for(const n of nodes) n.rawCaps=rawCaps
  const jobs = nodes.filter(n => n.recipe && n.active)
  const forges=jobs.filter(n=>n.recipe!.projector)
  function resolve(network={nodes,edges}) {
    const {nodes,edges}=network
    const initial=assignMaterials(nodes,edges)
    const supply=optimize(nodes,edges)
    const running=new Set(forges.filter(n=>supply.loads[n.id]>=1-EPS).map(n=>n.id))
    if(!running.size) return {...initial,...supply}
    const projection=assignMaterials(nodes,edges,running,equilibrium)
    return {...projection,...optimize(nodes,edges,undefined,running)}
  }
  let {flow,loads,changes,approximate,iterations,cyclic,fields,issues:projectionIssues,streams}=resolve()
  // A reactor cannot run unless a matching vaporizer is running at full load.
  const emitters=jobs.filter(n=>n.recipe!.environment)
  // Recheck after each shutdown, since a stopped consumer can change fuel flow.
  for (;;) {
    const running=emitters.filter(n=>loads[n.id]>=1-EPS)
    const stopped=jobs.filter(n=>n.active && n.recipe!.gasEnv && !running.some(v=>
      v.recipe!.environment===n.recipe!.gasEnv && gasCoverage(position(v.id),n.id,n.building)==='full'))
    if(!stopped.length) break
    for(const n of stopped) n.active=false
    ;({flow,loads,changes,approximate,iterations,cyclic,fields,issues:projectionIssues,streams}=resolve())
  }
  const generation = jobs.reduce((sum,n) => sum + (n.recipe!.powerGeneration ?? 0)*(loads[n.id] ?? 0),baseGeneration)
  const power = demand-generation
  if (power > EPS) {
    // A splitter can redirect a stopped machine's share to a warehouse.
    // Rebalance the connected depots and belt junctions without powered loads.
    const passive=new Set([...active].filter(id=>isGridIndependent(buildings.get(id)!.kind)))
    const backup=graph(buildings,links,tech,passive)
    for(const n of backup.nodes) n.rawCaps=rawCaps
    const result=resolve(backup)
    flow=result.flow
    changes=result.changes
    loads=result.loads
    fields=result.fields
    projectionIssues=result.issues
    streams=result.streams
    assignMaterials(nodes,edges,new Set(forges.filter(n=>loads[n.id]).map(n=>n.id)),equilibrium)
    approximate ||= result.approximate
    iterations+=result.iterations
  }
  const supplies:{id:string; item?:string; port?:Port; rate:number; limit:number}[]=[]
  const drawn: Rates = {}, sourceLimits: Rates = {}
  const exports: Record<string,Rates> = {}
  const missingFluids = new Map<string,{item:string; connected:boolean}[]>()
  const machineRates: Record<string,{inputs:Rates, outputs:Rates}> = {}
  const nominal: Record<string,{inputs:Rates, outputs:Rates, maxLoad:number, active:boolean}> = {}
  for (const n of nodes) {
    if (role(n) === 'source') {
      const connected = n.outgoing.reduce((sum,i) => sum + (edges[i].item ? edges[i].cap.max : 0),0)
      const limit=Math.min(connected,machines[n.building.kind].capacity ?? Infinity)
      add(sourceLimits,n.id,limit)
      const rate=n.outgoing.reduce((sum,i)=>sum+flow[i],0)
      const port=isCore(buildings.get(n.id)?.kind)?edges[n.outgoing[0]].link.from:undefined
      supplies.push({id:n.id,item:n.building.resource,port,rate,limit})
    }
    if (role(n) === 'sink') exports[n.id] ??= {}
    if (n.recipe) {
      // Check each required material (including sustain) after power and
      // environment shutdowns. A matching pipe can still carry zero flow.
      const missing = []
      for (const item of Object.keys(n.inputs)) {
        if (mode(item) !== 'pipe') continue
        const pipes = n.incoming.filter(i => edges[i].link.to.mode === 'pipe' && edges[i].item === item)
        if (!pipes.some(i => flow[i] > EPS)) missing.push({item,connected:pipes.length > 0})
      }
      if (missing.length) missingFluids.set(n.id,missing)
      nominal[n.id] = {inputs:{...n.inputs}, outputs:{...n.outputs}, maxLoad:n.maxLoad, active:n.active}
      const actual = (r: Rates) => Object.fromEntries(Object.entries(r).map(([k,v]) => [k,v*(loads[n.id] ?? 0)]))
      machineRates[n.id] = {inputs:actual(n.inputs), outputs:actual(n.outputs)}
    }
  }
  for (const {from,to,item,index,hits} of edges) {
    const rate = flow[index]
    if (!item || !rate) continue
    for(const {product,field,fraction} of hits) {
      const feed=family.get(product)!
      const share=(streams[index].sent[feed]??0)*fraction/field.ids.length
      for(const id of field.ids) {
        add(machineRates[id].inputs,feed,share)
        add(machineRates[id].outputs,product,share)
        const max=edges[index].cap.max*fraction/field.ids.length
        add(nominal[id].inputs,feed,max)
        add(nominal[id].outputs,product,max)
      }
    }
    if (role(from) === 'source') add(drawn,from.id,rate)
    const {link}=edges[index]
    for(const p of [link.from,link.to]) if(partners.has(p.id)) add(drawn,p.id,rate)
    if (role(to) === 'sink' && !gates.has(index)) {
      for(const [m,value] of Object.entries(streams[index].received)) add(exports[to.id],m,value)
      if(!isCore(buildings.get(to.id)?.kind)) add(drawn,to.id,rate)
    }
  }
  function project() {
    if (power > EPS || approximate) return {flow,loads,streams,approximate}
    return optimize(nodes,edges,{flow,loads,streams},new Set(forges.filter(n=>loads[n.id]).map(n=>n.id)))
  }
  return {flow, changes, streams, fields, loads, drawn, sourceLimits, supplies, exports, machineRates, nominal, missingFluids, projectionIssues, project, generation, demand, power, approximate, iterations, partners,
    ...diagnostics(nodes,edges,flow,loads,cyclic)}
}
