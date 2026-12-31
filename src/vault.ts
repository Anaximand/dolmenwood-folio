import {validate,type Sheet} from './rules.ts'
import type {Identity,Entry} from './sync.ts'

export type RecordData=Omit<Entry,'data'> & {
  data:Sheet|null
  clock:Record<string,number>
  stamp:string
}
type Change={row:RecordData,copy?:RecordData}
export type Vault={
  actor:string
  list:()=>Promise<RecordData[]>
  update:(id:string,fn:(old?:RecordData)=>Change|undefined)=>Promise<boolean>
  close:()=>void
}

// Separate the player and GM caches even when they share a browser profile.
// Transactions finish before the UI or the other device is told about a save.
export async function openVault(user:Identity):Promise<Vault>{
  const name=JSON.stringify(['dolmenwood-folio',user.room,user.player])
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(name,1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('sheets',{keyPath:'id'})
      req.result.createObjectStore('settings').put(crypto.randomUUID(),'actor')
    }
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
  db.onversionchange=()=>db.close()
  const actor=await new Promise<string>((resolve,reject)=>{
    const req=db.transaction('settings').objectStore('settings').get('actor')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
  return {
    actor,close:()=>db.close(),
    list:()=>new Promise((resolve,reject)=>{
      const req=db.transaction('sheets').objectStore('sheets').getAll()
      req.onerror=()=>reject(req.error)
      req.onsuccess=()=>resolve(req.result)
    }),
    update:(id,fn)=>new Promise((resolve,reject)=>{
      const tx=db.transaction('sheets','readwrite')
      const store=tx.objectStore('sheets')
      let changed=false
      tx.oncomplete=()=>resolve(changed)
      tx.onabort=()=>reject(tx.error??Error('Local save interrupted.'))
      const req=store.get(id)
      req.onsuccess=()=>{
        try{
          const result=fn(req.result)
          if(!result)return
          const {row,copy}=result
          store.put(row)
          if(copy){
            const exists=store.getKey(copy.id)
            exists.onsuccess=()=>{if(exists.result===undefined)store.put(copy)}
          }
          changed=true
        }catch(error){tx.abort();reject(error)}
      }
    })
  }
}

export function visible(user:Identity,row:{owner:string}){
  return user.role==='GM'||user.player===row.owner
}
export function legacyRecord(entry:Entry):RecordData{
  return {...entry,stamp:'legacy-'+entry.rev,clock:{legacy:entry.rev}}
}
export async function localWrite(vault:Vault,user:Identity,m:Record<string,unknown>){
  const creating=m.type==='create'
  const id=creating?crypto.randomUUID():m.id
  if(typeof id!=='string'||(!creating&&m.type!=='save'&&m.type!=='delete'))throw Error('Unknown sheet action.')
  const data=m.type==='delete'?null:m.data as Sheet
  if(m.type!=='delete'){
    const reason=validate(data as Sheet)
    if(reason)throw Error(reason)
  }
  await vault.update(id,old=>{
    if(creating?old:(!old?.data||!visible(user,old)||m.rev!==old.rev))
      throw Error('This sheet changed elsewhere. Keep a copy or reload the saved version.')
    const owner=old?.owner??user.player
    const clock={...old?.clock,[vault.actor]:(old?.clock[vault.actor]??0)+1}
    return {row:{id,owner,label:old&&owner!==user.player?old.label:user.name,
      data,clock,rev:(old?.rev??0)+1,stamp:crypto.randomUUID()}}
  })
  return creating?id:undefined
}

export function validRecord(row:RecordData){
  return row&&typeof row.id==='string'&&row.id.length>0&&row.id.length<512&&
    typeof row.owner==='string'&&typeof row.label==='string'&&
    typeof row.stamp==='string'&&/^[a-z0-9-]{1,64}$/.test(row.stamp)&&
    row.clock&&typeof row.clock==='object'&&!Array.isArray(row.clock)&&
    Object.keys(row.clock).length>0&&Object.entries(row.clock).every(([key,v])=>
      /^[a-z0-9-]{1,64}$/.test(key)&&Number.isSafeInteger(v)&&v>0)&&
    (row.data===null||!validate(row.data))
}
function covers(a:RecordData,b:RecordData){
  return Object.entries(b.clock).every(([actor,n])=>Object.hasOwn(a.clock,actor)&&a.clock[actor]>=n)
}

// Causal counters work offline without relying on device clocks. A deletion
// remains as a tombstone. Concurrent edits preserve both versions on disk.
export function reconcile(old:RecordData|undefined,incoming:RecordData):Change|undefined{
  if(!old)return {row:{...incoming,rev:1}}
  if(old.owner!==incoming.owner||covers(old,incoming))return
  const rev=old.rev+1
  if(covers(incoming,old))return {row:{...incoming,rev}}
  const clock={...old.clock}
  for(const [actor,n] of Object.entries(incoming.clock))clock[actor]=Math.max(clock[actor]??0,n)
  const keepOld=!!old.data===!!incoming.data?old.stamp>incoming.stamp:!old.data
  const [winner,other]=keepOld?[old,incoming]:[incoming,old]
  const row={...winner,clock,rev}
  if(!other.data||JSON.stringify(other.data)===JSON.stringify(winner.data))return {row}
  const copy={...other,id:other.id+'~'+other.stamp,rev:1,
    data:{...other.data,name:other.data.name+' (conflict copy)'}}
  return {row,copy}
}
