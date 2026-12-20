import { useState } from 'react'

type Asset = {iconUrl?:string; color?:string; name:string}

export function Icon({asset,size=24}:{asset:Asset; size?:number}) {
  const [failed,setFailed] = useState<string>()
  const style = {width:size,height:size}
  if (!asset.iconUrl || failed===asset.iconUrl)
    return <span aria-hidden className="shrink-0 rounded-full border-4 border-black/30"
      style={{...style,backgroundColor:asset.color ?? '#ffba22'}} />
  return <img alt="" title={asset.name} className="shrink-0 object-contain" style={style}
    src={asset.iconUrl} onError={()=>setFailed(asset.iconUrl)} />
}
