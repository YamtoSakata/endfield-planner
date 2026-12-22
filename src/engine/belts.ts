import { machines } from '../data/database'
import { laneKey, type Link, type Port } from '../network'
import { beltFilter } from '../ports'
import type { simulate } from '../simulation'
import { key, type Building } from '../types'
import { productFor, pulseSeconds } from './projections'

type Network={
  activeId:string
  links:Link[]
  buildings:Map<string,Building>
  tech:{belt:number}
  stats:Pick<ReturnType<typeof simulate>,'fields'|'flow'|'streams'|'constraints'|'partners'>
}
type Cargo={item:string;cell:number;changed?:number}
type PulseResult={checked:number;converted:number}
type Lane={
  link:Link;index:number;rate:number;feed:string;cargo:Cargo[];phase:number
  credit:number;shares:Record<string,number>;input?:string;output?:string;filter?:string
}
const EPS=1e-8

// Each tick moves the same objects between cell centres. The fractional
// distance is used both for rendering and for locating items at a pulse.
export class BeltMotion {
  private factory=''
  private last?:number
  private lanes=new Map<Port,Lane>()
  private junctions=new Map<string,Lane[]>()
  private queues=new Map<string,Cargo[]>()
  private stats?:Network['stats']
  private phase=0
  private elapsed=0
  get seconds(){return this.elapsed}
  private pulse=0
  private results=new Map<string,PulseResult>()
  private listeners=new Set<()=>void>()
  private reading={remaining:pulseSeconds,results:this.results}
  read=()=>this.reading
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify)
    return ()=>{this.listeners.delete(notify)}
  }
  constructor(private random=Math.random) {}

  private connect({activeId,links,stats,buildings}:Network) {
    if(this.factory!==activeId) {
      this.factory=activeId
      this.last=undefined
      this.lanes.clear()
      this.queues.clear()
      this.stats=undefined
      this.elapsed=this.phase=0
    }
    if(!this.stats?.fields.size) this.pulse=0
    this.results=new Map()
    this.stats=stats
    const previous=this.lanes
    this.lanes=new Map()
    this.junctions.clear()
    function junction(p:Port) {
      const b=buildings.get(p.id)
      if(b && machines[b.kind].role==='belt') return laneKey(p,buildings,stats.partners)
    }
    links.forEach((link,index)=>{
      if(link.from.mode!=='belt') return
      const {item,backedUp}=stats.constraints[index]
      const rate=stats.flow[index]
      const last=previous.get(link.from)
      const input=junction(link.from),output=junction(link.to)
      const keep=last && (last.feed===item || input)
      if(!item || (!rate && (!backedUp || !keep))) return
      const lane:Lane={link,index,rate,input,output,feed:item,
        filter:input?beltFilter(buildings.get(link.from.id)!,link.from):undefined,
        cargo:keep?last.cargo.filter(c=>c.cell<=link.cells.length):[],
        phase:rate?this.phase:last?.phase??0,credit:keep?last.credit:0,shares:keep?last.shares:{}}
      if(!keep && rate && !input) lane.cargo.push({cell:0,item})
      this.lanes.set(link.from,lane)
      if(input && rate) {
        const branches=this.junctions.get(input)??[]
        branches.push(lane)
        this.junctions.set(input,branches)
      }
    })
    for(const id of this.queues.keys()) if(!this.junctions.has(id)) this.queues.delete(id)
  }

  private step(speed:number) {
    for(const lane of this.lanes.values()) {
      if(!lane.rate) continue
      const {link,output,cargo}=lane
      for(const token of cargo) token.cell++
      if(cargo.length && cargo[0].cell>link.cells.length) {
        const token=cargo.shift()!
        if(output) {
          token.cell=0
          const queue=this.queues.get(output)??[]
          queue.push(token)
          this.queues.set(output,queue)
        }
      }
      if(!lane.input) {
        lane.credit+=lane.rate/speed
        if(lane.credit>=1-EPS) {
          cargo.push({cell:0,item:lane.feed})
          lane.credit-=1
        }
      }
    }
  }

  private dispatch() {
    for(const [id,queue] of this.queues) {
      if(!queue.length) continue
      const token=queue[0]
      let chosen:Lane|undefined, total=0
      const branches=this.junctions.get(id)??[]
      // Items already in flight can outlive a change of gas or polarity.
      // Route those by the current filters even if their forecast is now zero.
      const planned=branches.some(b=>this.stats!.streams[b.index].sent[token.item])
      const match=branches.some(b=>b.filter===token.item)
      for(const branch of branches) {
        const weight=planned?this.stats!.streams[branch.index].sent[token.item]
          :branch.filter===(match?token.item:undefined)?branch.rate:0
        if(!weight) continue
        total+=weight
        const share=branch.shares[token.item]=(branch.shares[token.item]??0)+weight
        if(!chosen || share>chosen.shares[token.item]) chosen=branch
      }
      if(chosen) {
        chosen.shares[token.item]-=total
        chosen.cargo.push(token)
        queue.shift()
      }
    }
  }

  private fire() {
    const {fields}=this.stats!
    if(!fields.size) return
    this.results=new Map()
    for(const f of fields.values()) for(const id of f.ids)
      if(!this.results.has(id)) this.results.set(id,{checked:0,converted:0})
    const apply=(token:Cargo,id:string)=>{
      const field=fields.get(id)
      if(!field) return
      const product=productFor(token.item,field.kind)
      if(!product) return
      const success=this.random()<field.chance
      for(const forge of field.ids) {
        const result=this.results.get(forge)!
        result.checked++
        if(success) result.converted++
      }
      if(success) {
        token.item=product
        token.changed=this.elapsed
      }
    }
    for(const {cargo,link,rate,input,output} of this.lanes.values()) {
      if(!rate) continue
      for(const token of cargo) {
        const cell=Math.floor(token.cell+this.phase+.5)
        const p=link.cells[cell-1]??(cell===0?input&&link.from:output&&link.to)
        if(p) apply(token,key(p))
      }
    }
    for(const [id,queue] of this.queues) for(const token of queue) apply(token,id.split('/')[0])
  }

  advance(network:Network,timeMs:number) {
    if(this.stats!==network.stats) {
      this.connect(network)
      this.last=timeMs
    }
    const speed=network.tech.belt
    // Bound catch-up work after a suspended tab or an extreme custom speed.
    let seconds=Math.min(Math.max(0,timeMs-(this.last??timeMs))/1000,3600,10000*60/speed)
    this.last=timeMs
    // Process crossed boundaries in chronological order, even after skipped frames.
    while(seconds>EPS) {
      const dt=Math.min(seconds,(1-this.phase)*60/speed,pulseSeconds-this.pulse)
      this.phase+=dt*speed/60
      this.elapsed+=dt
      this.pulse+=dt
      seconds-=dt
      const moved=this.phase>=1-EPS
      if(moved) {
        this.phase=0
        this.step(speed)
      }
      if(this.pulse>=pulseSeconds-EPS) {
        this.pulse=0
        this.fire()
      }
      if(moved) this.dispatch()
    }
    for(const lane of this.lanes.values()) if(lane.rate) lane.phase=this.phase
    const remaining=Math.ceil(pulseSeconds-this.pulse)
    if(this.reading.remaining!==remaining || this.reading.results!==this.results) {
      this.reading={remaining,results:this.results}
      this.listeners.forEach(notify=>notify())
    }
  }

  visit(port:Port,draw:(item:string,distance:number,flash:number)=>void) {
    const lane=this.lanes.get(port)
    if(!lane) return
    for(const token of lane.cargo)
      draw(token.item,token.cell+lane.phase,token.changed===undefined?0:Math.max(0,1-(this.elapsed-token.changed)/.65))
  }
}

export const liveBelts=new BeltMotion()
