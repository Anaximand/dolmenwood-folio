import {modes,validate,type Mode,type Sheet} from './rules.ts'
import {decodeSheet,shortIds} from './compact.ts'
import type {Identity,Entry} from './sync.ts'
import {legacyRecord,localWrite,openVault,reconcile,visible,type Vault} from './vault.ts'
import {relay,type RelayApi} from './relay.ts'
type Metadata=Record<string,unknown>
export type RoomApi={
  getMetadata:()=>Promise<Metadata>
  setMetadata:(update:Metadata)=>Promise<void>
  onMetadataChange:(listener:(data:Metadata)=>void)=>()=>void
}
const prefix='com.dolmenwood.folio/test/'
const modeKey=prefix+'mode'
const sheetKey=prefix+'sheet-'

// The metadata key already contains the sheet ID. Leave ownership and revision
// outside the payload so players can skip other people's compressed sheets.
export function library(api:RoomApi,user:Identity,vault:Vault){
  const gm=user.role==='GM'
  const cache=new Map<string,{encoded:string,data:Promise<Sheet>}>()
  async function migrate(metadata:Metadata){
    const mode=metadata[modeKey] as Mode
    const sheets:Entry[]=[]
    let unreadable=0
    for(const id of cache.keys())if(!metadata[sheetKey+id])cache.delete(id)
    for(const [key,value] of Object.entries(metadata)){
      if(!key.startsWith(sheetKey)||!value)continue
      const id=key.slice(sheetKey.length)
      try{
        const compact=Array.isArray(value)
        const legacy=value as Entry
        const [version,owner,label,rev,payload]=compact
          ?value:[0,legacy.owner,legacy.label,legacy.rev,legacy.data]
        if(!gm&&owner!==user.player)continue
        if(typeof owner!=='string'||typeof label!=='string'||!Number.isInteger(rev))
          throw Error('Invalid sheet metadata')
        let data:Sheet
        if(compact){
          if(version!==1)throw Error('Unknown sheet format')
          const encoded=JSON.stringify(payload)
          let saved=cache.get(id)
          if(!saved||saved.encoded!==encoded){
            saved={encoded,data:decodeSheet(payload)}
            cache.set(id,saved)
          }
          data=await saved.data
        }else{
          if(legacy.id!==id||validate(legacy.data))throw Error('Invalid legacy sheet')
          data=shortIds(legacy.data)
        }
        sheets.push({id,owner,label,rev,data})
      }catch{
        // Never replace an unreadable character with a blank one.
        unreadable++
      }
    }
    const copies:Metadata={}
    for(const entry of sheets){
      await vault.update(entry.id,old=>{
        if(old&&old.owner!==entry.owner)throw Error('Legacy sheet has conflicting ownership.')
        return reconcile(old,legacyRecord(entry))
      })
      copies[sheetKey+entry.id]=metadata[sheetKey+entry.id]
    }
    return {unreadable,copies,mode:modes.includes(mode)?mode:'Slots' as Mode}
  }

  let mode:Mode='Slots',unreadable=0,copies:Metadata={}
  async function snapshot(){
    const sheets=(await vault.list()).filter(row=>visible(user,row)&&row.data)
      .map(({id,rev,owner,label,data})=>({id,rev,owner,label,data:data!}))
    return {gm,mode,sheets,unreadable,legacyCount:Object.keys(copies).length}
  }
  async function load(metadata:Metadata){
    const imported=await migrate(metadata)
    mode=imported.mode
    unreadable=imported.unreadable
    copies=imported.copies
    return snapshot()
  }
  async function write(message:Record<string,unknown>){
    const {type}=message
    let created:string|undefined
    if(type==='mode'&&gm&&modes.includes(message.mode as Mode)){
      await api.setMetadata({[modeKey]:message.mode})
      mode=message.mode as Mode
    }else if(type==='cleanup'&&gm){
      // Only remove unchanged legacy copies already committed to this GM's vault.
      const current=await api.getMetadata()
      const patch:Metadata={}
      for(const [key,value] of Object.entries(copies)){
        if(JSON.stringify(current[key])===JSON.stringify(value))patch[key]=undefined
      }
      if(Object.keys(patch).length)await api.setMetadata(patch)
      await load({...current,...patch})
    }else created=await localWrite(vault,user,message)
    return {...await snapshot(),created,ack:String(type)}
  }
  return {load,snapshot,write}
}

export type DeviceApi=RelayApi & {room:RoomApi}
export type Roster=Awaited<ReturnType<ReturnType<typeof library>['snapshot']>>

// The background page and action share IndexedDB. Elect one broadcaster so
// opening the panel never creates a second session for the same connection.
export function device(api:DeviceApi,user:Identity,
    refresh:(read:()=>Promise<Roster>)=>void,status:(text:string)=>void){
  const scope=JSON.stringify(['folio-sync',user.room,user.player,user.role])
  let vault:Vault|undefined,libraryApi:ReturnType<typeof library>|undefined
  let bus:BroadcastChannel|undefined,peer:Awaited<ReturnType<typeof relay>>|undefined
  let off:(()=>void)|undefined,release:(()=>void)|undefined,stopped=false
  const stopSignal=new AbortController()
  function show(text:string){
    if(stopped)return
    status(text)
    bus?.postMessage({status:text})
  }
  function notify(){
    if(stopped)return
    bus?.postMessage('changed')
    peer?.schedule()
  }
  async function lead(){
    if(stopped||!vault)return
    const worker=await relay(api,user,vault,()=>{
      if(stopped)return
      refresh(()=>libraryApi!.snapshot())
      bus?.postMessage('changed')
    },show)
    if(stopped){worker.stop();return}
    peer=worker
    await new Promise<void>(resolve=>{release=resolve})
  }
  async function start(){
    const db=await openVault(user)
    if(stopped){db.close();return}
    vault=db
    const lib=libraryApi=library(api.room,user,db)
    const roster=await lib.load(await api.room.getMetadata())
    if(stopped)return
    off=api.room.onMetadataChange(data=>refresh(()=>lib.load(data)))
    bus=new BroadcastChannel(scope)
    bus.onmessage=({data})=>{
      if(stopped)return
      if(data==='changed'){refresh(lib.snapshot);peer?.schedule()}
      else if(data==='check')void peer?.check()
      else if(typeof data?.status==='string')status(data.status)
    }
    const failure=()=>show('Saved locally · GM sync unavailable')
    if(navigator.locks){
      void navigator.locks.request(scope,{signal:stopSignal.signal},lead).catch(failure)
    }else if(location.pathname.endsWith('/background.html'))void lead().catch(failure)
    bus.postMessage('check')
    return roster
  }
  async function write(message:Record<string,unknown>){
    if(!libraryApi)throw Error('Local storage is unavailable.')
    const result=await libraryApi.write(message)
    notify()
    return result
  }
  function stop(){
    stopped=true
    stopSignal.abort()
    off?.();peer?.stop();release?.();bus?.close();vault?.close()
  }
  return {start,write,stop}
}
