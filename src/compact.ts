import {blank,validate,type Sheet,type Item} from './rules.ts'

// Format 1. Keep this order, the default values, and the enum indexes stable.
// A new format version must still decode sheets written with these defaults.
const defaults=blank()
const fields=[
  'name','portrait','kindred','profession','level','alignment','xp','hp','maxHp',
  'STR','DEX','CON','INT','WIS','CHA','primes','baseAC','shield','acBonus',
  'attack','melee','missile','damage','resistance','Doom','Ray','Hold','Blast',
  'Spell','weapons','skills','traits','magic','prepared','languages','story',
  'notes','armour','significant','simple','pounds','speedBonus','bags','dropped'
] as const
const locations=['Equipped','Backpack','Sack 1','Sack 2','Zero slots','Left behind'] as const
const kinds=['Gear','Arms','Treasure','cp','sp','gp','pp'] as const
const itemDefaults=[0,1,1,0,1,0,'']
const limit=500_000
const encoder=new TextEncoder()

// IDs are internal to a single sheet. Retain short IDs and replace old UUIDs
// deterministically, reserving any IDs already present in a mixed import.
export function shortIds(sheet:Sheet):Sheet{
  const used=new Set(sheet.items.map(i=>i.id))
  let next=0
  const items=sheet.items.map(item=>{
    if(item.id.length<=8)return item
    while(used.has(next.toString(36)))next++
    return {...item,id:(next++).toString(36)}
  })
  return {...sheet,items}
}

function packItem(i:Item){
  const values=[locations.indexOf(i.place),i.qty,i.slots,i.weight,i.bundle,kinds.indexOf(i.category),i.notes]
  let mask=0
  const delta=values.filter((value,n)=>{
    if(value===itemDefaults[n])return false
    mask|=1<<n
    return true
  })
  return mask?[i.id,i.name,mask,...delta]:[i.id,i.name]
}
function unpackItem(row:unknown):Item{
  if(!Array.isArray(row))throw Error('Invalid item')
  const [id,name,mask=0,...delta]=row
  if(!Number.isInteger(mask)||mask<0||mask>127)throw Error('Invalid item flags')
  let pos=0
  const values=itemDefaults.map((v,n)=>mask&(1<<n)?delta[pos++]:v)
  if(pos!==delta.length)throw Error('Invalid item length')
  const [place,qty,slots,weight,bundle,category,notes]=values
  return {id,name,place:locations[place],qty,slots,weight,bundle,category:kinds[category],notes}
}

export async function encodeSheet(sheet:Sheet){
  const changes:unknown[]=[]
  fields.forEach((key,n)=>{
    if(JSON.stringify(sheet[key])!==JSON.stringify(defaults[key]))changes.push(n,sheet[key])
  })
  const raw=[changes,sheet.items.map(packItem)]
  const json=JSON.stringify(raw)
  const size=encoder.encode(json).length
  if(size>limit)throw Error('Character exceeds the sheet size limit.')
  if(size<64||typeof CompressionStream==='undefined')return raw
  const stream=new Blob([json]).stream().pipeThrough(new CompressionStream('deflate'))
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
  // The relay splits large messages into packets. Avoid a single huge
  // function call when converting the compressed payload to base64.
  if(4*Math.ceil(bytes.length/3)+2>=size)return raw
  let binary=''
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(binary)
}

async function inflate(encoded:string){
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let size=0,json=''
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>limit)throw Error('Stored sheet is too large.')
      json+=decoder.decode(value,{stream:true})
    }
    return JSON.parse(json+decoder.decode())
  }finally{await reader.cancel()}
}

export async function decodeSheet(payload:unknown):Promise<Sheet>{
  const raw=typeof payload==='string'?await inflate(payload):payload
  if(!Array.isArray(raw)||raw.length!==2)throw Error('Invalid sheet payload')
  const [changes,items]=raw
  if(!Array.isArray(changes)||changes.length%2||!Array.isArray(items))throw Error('Invalid sheet fields')
  const sheet=blank()
  for(let i=0;i<changes.length;i+=2){
    const n=changes[i]
    if(!Number.isInteger(n)||!fields[n])throw Error('Unknown field')
    Object.assign(sheet,{[fields[n]]:changes[i+1]})
  }
  sheet.items=items.map(unpackItem)
  const error=validate(sheet)
  if(error)throw Error(error)
  return sheet
}
