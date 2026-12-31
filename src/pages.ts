import {modes,validate,type Mode,type Sheet} from './rules.ts'
import type {Identity,Entry} from './sync.ts'

type Metadata=Record<string,unknown>
export type RoomApi={
  getMetadata:()=>Promise<Metadata>
  setMetadata:(update:Metadata)=>Promise<void>
  onMetadataChange:(listener:(data:Metadata)=>void)=>()=>void
}
const prefix='com.dolmenwood.folio/test/'
const modeKey=prefix+'mode'
const sheetKey=prefix+'sheet-'

// Keep the original key prefix for existing characters. Metadata is shared with the whole room.
// Separate top-level keys let unrelated sheets be updated independently.
export function roomStorage(api:RoomApi,user:Identity){
  const gm=user.role==='GM'
  function snapshot(metadata:Metadata){
    const mode=metadata[modeKey] as Mode
    const sheets:Entry[]=[]
    for(const [key,value] of Object.entries(metadata)){
      if(!key.startsWith(sheetKey)||!value)continue
      const entry=value as Entry
      if(typeof entry.id!=='string'||key!==sheetKey+entry.id||
         typeof entry.owner!=='string'||typeof entry.label!=='string'||
         !Number.isInteger(entry.rev)||(!gm&&entry.owner!==user.player)||validate(entry.data))continue
      sheets.push(entry)
    }
    return {gm,mode:modes.includes(mode)?mode:'Slots' as Mode,sheets}
  }
  async function write(message:Record<string,unknown>){
    const metadata=await api.getMetadata()
    const {type,id,rev}=message
    let created:string|undefined
    const patch:Metadata={}
    if(type==='mode'&&gm&&modes.includes(message.mode as Mode))patch[modeKey]=message.mode
    else if(type==='create'||type==='save'||type==='delete'){
      const data=message.data as Sheet
      if(type!=='delete'){
        const error=validate(data)
        if(error)throw Error(error)
      }
      if(type==='create'){
        created=crypto.randomUUID()
        patch[sheetKey+created]={id:created,owner:user.player,label:user.name,rev:1,data}
      }else{
        const prev=snapshot(metadata).sheets.find(e=>e.id===id)
        if(!prev||prev.rev!==rev)throw Error('Sheet changed or unavailable. Reload or save a copy.')
        patch[sheetKey+prev.id]=type==='delete'?undefined:{
          ...prev,label:prev.owner===user.player?user.name:prev.label,rev:prev.rev+1,data}
      }
    }else throw Error('Action unavailable')
    const next={...metadata,...patch}
    if(type!=='delete'&&new Blob([JSON.stringify(next)]).size>=16000)
      throw Error('Room storage full. Export your draft and remove unused sheets.')
    await api.setMetadata(patch)
    return {...snapshot(next),created,ack:String(type)}
  }
  return {snapshot,write}
}
