import type { Rules } from './region'
import type { Link } from '../network'
import type { PlotSize } from '../plot'

export function gateCells(plot:PlotSize,rules?:Rules) {
  if(!plot||!rules?.enabled||rules.domain!=='domain_2') return []
  return Array.from({length:Math.min(3,rules.gates)},(_,i)=>({x:plot-1,y:Math.floor(plot*(i+1)/4)}))
}
export function gateLines(plot:PlotSize,links:Link[],rules?:Rules) {
  const cells=gateCells(plot,rules)
  const indices=new Set<number>()
  links.forEach(({from,to,reserve},i)=>{
    if(!reserve&&from.id&&!to.id&&to.mode==='pipe'&&cells.some(p=>p.x===to.x&&p.y===to.y)) indices.add(i)
  })
  return indices
}
