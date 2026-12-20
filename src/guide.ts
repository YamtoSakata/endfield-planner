import { items } from './data/database'
import { netProducts } from './engine/analysis'
import { t } from './i18n'
import { format, type simulate } from './simulation'

export function guideSummary(stats:ReturnType<typeof simulate>) {
  const inputs:Record<string,number>={}
  for(const {item,rate} of stats.supplies) if(item) inputs[item]=(inputs[item]??0)+rate
  const rows=(rates:Record<string,number>)=>Object.entries(rates)
    .filter(([,rate])=>rate>1e-6)
    .sort((a,b)=>b[1]-a[1])
    .map(([id,rate])=>({item:items[id],rate}))
  const balance=stats.generation-stats.demand
  return {
    sections:[
      {label:t('inputRequirements'),rows:rows(inputs),color:'#ffca35'},
      {label:t('netOutput'),rows:rows(netProducts(stats)),color:'#73e5ba'},
    ],
    energy:[
      {label:t('generation'),value:format(stats.generation)},
      {label:t('consumption'),value:format(stats.demand)},
      {label:t('powerBalance'),value:(balance>0?'+':'')+format(balance)},
    ],
    warnings:[
      stats.outside && t('objectsOutsideTheArea')+' '+stats.outside,
      stats.depot.missing && t('wulingPlaceA44Depot'),
      stats.depot.disconnected.size && t('depotDisconnectedLabel')+' '+stats.depot.disconnected.size,
      stats.approximate && t('approximateRates'),
    ].filter((line):line is string=>!!line)
  }
}
