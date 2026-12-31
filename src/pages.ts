import {modes,validate,type Mode,type Sheet} from './rules.ts'
import {encodeSheet,decodeSheet,shortIds} from './compact.ts'
import type {Identity,Entry} from './sync.ts'

export class RoomFullError extends Error {}
type Metadata=Record<string,unknown>
export type RoomApi={
  getMetadata:()=>Promise<Metadata>
  setMetadata:(update:Metadata)=>Promise<void>
  onMetadataChange:(listener:(data:Metadata)=>void)=>()=>void
}
const prefix='com.dolmenwood.folio/test/'
const modeKey=prefix+'mode'
const sheetKey=prefix+'sheet-'
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length

// The metadata key already contains the sheet ID. Leave ownership and revision
// outside the payload so players can skip other people's compressed sheets.
export function roomStorage(api:RoomApi,user:Identity){
  const gm=user.role==='GM'
  const cache=new Map<string,{encoded:string,data:Promise<Sheet>}>()
  async function snapshot(metadata:Metadata){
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
    return {gm,mode:modes.includes(mode)?mode:'Slots' as Mode,sheets,usedBytes:bytes(metadata),unreadable}
  }
  async function write(message:Record<string,unknown>){
    const {type,id,rev}=message
    let created:string|undefined
    const patch:Metadata={}
    let payload:unknown
    if(type==='create'||type==='save'){
      const data=message.data as Sheet
      const error=validate(data)
      if(error)throw Error(error)
      payload=await encodeSheet(shortIds(data))
    }
    // Read after compression to check the latest revision and room usage.
    const metadata=await api.getMetadata()
    if(type==='mode'&&gm&&modes.includes(message.mode as Mode))patch[modeKey]=message.mode
    else if(type==='create'){
      created=crypto.randomUUID()
      patch[sheetKey+created]=[1,user.player,user.name,1,payload]
    }else if(type==='save'||type==='delete'){
      const prev=(await snapshot(metadata)).sheets.find(e=>e.id===id)
      if(!prev||prev.rev!==rev)throw Error('Sheet changed or unavailable. Reload or save a copy.')
      const label=prev.owner===user.player?user.name:prev.label
      patch[sheetKey+prev.id]=type==='delete'?undefined:[1,prev.owner,label,prev.rev+1,payload]
    }else throw Error('Action unavailable')
    const next={...metadata,...patch}
    if(type!=='delete'&&bytes(next)>=16000)
      throw new RoomFullError('Room storage full. Shorten this sheet to retry, or export and remove unused sheets.')
    await api.setMetadata(patch)
    return {...await snapshot(next),created,ack:String(type)}
  }
  return {snapshot,write}
}
