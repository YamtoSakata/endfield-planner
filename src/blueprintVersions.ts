import { factoryName, newFactoryId, type Blueprint } from './blueprint'
import { blueprintJSON, compressBlueprint, inspectBlueprint } from './exchange'

export type Version={
  id:string; factoryId:string; factoryName:string; title:string; created:number
  buildings:number; lines:number; code:string
}

// A separate store keeps manual versions out of the editor's autosave quota.
// A write succeeds only after the transaction commits.
function transaction<T>(mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest<T>) {
  return new Promise<T>((resolve,reject)=>{
    const open=indexedDB.open('aic.blueprintVersions',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('versions',{keyPath:'id'})
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      try {
        const tx=db.transaction('versions',mode)
        tx.onabort=()=>reject(tx.error)
        const request=run(tx.objectStore('versions'))
        tx.oncomplete=()=>resolve(request.result)
      } catch(error) {reject(error)}
      finally {db.close()}
    }
  })
}

export async function saveVersion(factory:Blueprint,title:string) {
  const code=await compressBlueprint(blueprintJSON(factory))
  await inspectBlueprint(code)
  const version:Version={id:newFactoryId(),factoryId:factory.id,factoryName:factoryName(factory),
    title:title.trim(),created:Date.now(),buildings:factory.buildings.size,lines:factory.links.length,code}
  await transaction('readwrite',s=>s.add(version))
  return version
}
export async function listVersions() {
  const list=await transaction<Version[]>('readonly',s=>s.getAll())
  return list.sort((a,b)=>b.created-a.created)
}
export const removeVersion=(id:string)=>transaction('readwrite',s=>s.delete(id))
