import type { snapshot } from '../store'
import { resourceReport } from './report'

type Sample={time:number; production:number; usage:number; gap:boolean}
type State=Pick<ReturnType<typeof snapshot>,'activeId'|'buildings'|'stats'>

// Record calculated rates on the moving factory clock. Never interpolate a
// suspended tab, a recording pause or the change to a different factory.
export class HistoryLog {
  item=''
  activeId=''
  recording=false
  points:Sample[]=[]
  private gap=true
  toggle(state:State,item:string,time:number) {
    if(item!==this.item||state.activeId!==this.activeId) {
      this.points=[]
      this.item=item
      this.activeId=state.activeId
      this.recording=false
    }
    this.recording=!this.recording
    this.gap=true
    this.sample(state,time)
  }
  sample(state:State,time:number) {
    if(!this.recording) return
    if(state.activeId!==this.activeId) {
      this.recording=false
      this.points=[]
      return
    }
    let last=this.points.at(-1)
    if(last&&time<last.time) {
      this.points=[]
      last=undefined
    }
    if(last&&!this.gap&&time-last.time<1) return
    const row=resourceReport(state.buildings,state.stats).find(r=>r.item.id===this.item)
    if(!row) {this.gap=true;this.recording=false;return}
    this.points.push({time,...row.current,gap:this.gap||!last||time-last.time>2})
    this.gap=false
    if(this.points.length>601) this.points.shift()
  }
}
export const historyLog=new HistoryLog()
