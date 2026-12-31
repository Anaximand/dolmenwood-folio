import {encodeSheet,decodeSheet} from './compact.ts'
import {reconcile,validRecord,visible,type Vault,type RecordData} from './vault.ts'
import type {Identity} from './sync.ts'

type PeerIdentity={id:string,role:'PLAYER'|'GM',connectionId:string}
export type RelayApi={
  party:{getPlayers:()=>Promise<PeerIdentity[]>}
  broadcast:{
    sendMessage:(channel:string,data:unknown)=>Promise<void>
    onMessage:(channel:string,cb:(event:{connectionId:string,data:unknown})=>void)=>()=>void
  }
}
type Packet={from:string,to?:string,hello?:boolean,transfer?:string,n:number,total:number,body:string}
type Message={list:[string,string][]}|{want:string[]}|{sheet:Omit<RecordData,'data'> & {data:unknown}}
type Peer={session:string,player:PeerIdentity,confirmed:Map<string,string>}
const channel='com.dolmenwood.folio/backup-v1'
// Chunk by UTF-16 units with room for UTF-8 conversion and JSON escaping.
const chunkSize=3000
const tag=(r:RecordData)=>r.stamp+':'+JSON.stringify(Object.entries(r.clock).sort())
const allowed=(user:Identity,p:PeerIdentity)=>user.role==='GM'||p.role==='GM'
const share=(peer:Peer,row:{owner:string})=>peer.player.role==='GM'||peer.player.id===row.owner

// Broadcasts are room-wide. Routing and role checks filter the UI only.
// Resolve the sender from Owlbear's connection ID, never a self-reported role.
export async function relay(api:RelayApi,user:Identity,vault:Vault,
    changed:()=>void,status:(text:string)=>void){
  const session=crypto.randomUUID()
  const peers=new Map<string,Peer>()
  const chunks=new Map<string,{parts:string[],received:number,expires:number}>()
  let stopped=false,chain=Promise.resolve()
  const fail=()=>status('Local storage active · GM sync interrupted, retrying')
  function queue(task:()=>Promise<void>){
    chain=chain.then(async()=>{if(!stopped)await task()}).catch(fail)
    return chain
  }
  const post=(data:unknown)=>api.broadcast.sendMessage(channel,data)
  async function send(peer:Peer,message:Message){
    const transfer=crypto.randomUUID()
    const raw=JSON.stringify(message)
    const total=Math.ceil(raw.length/chunkSize)
    if(total>200)throw Error('Transfer too large')
    for(let n=0;n<total&&!stopped;n++){
      await post({from:session,to:peer.session,transfer,n,total,body:raw.slice(n*chunkSize,(n+1)*chunkSize)})
    }
  }
  async function report(){
    if(user.role==='GM'){
      status('GM backups on this device')
      return
    }
    const mine=(await vault.list()).filter(r=>r.owner===user.player)
    const backed=mine.filter(r=>[...peers.values()].some(p=>p.confirmed.get(r.id)===tag(r))).length
    status(!peers.size?'Waiting for GM backup':backed===mine.length?
      (mine.length?'GM backup confirmed':'GM connected'):'Syncing with GM…')
  }
  async function announce(peer:Peer){
    const rows=(await vault.list()).filter(r=>visible(user,r)&&share(peer,r))
    await send(peer,{list:rows.map(r=>[r.id,tag(r)])})
  }
  async function handle(peer:Peer,message:Message){
    if('sheet' in message){
      const {id,owner,label,rev,clock,stamp,data}=message.sheet
      if(!visible(user,{owner})||!share(peer,{owner}))return
      const row={id,owner,label,rev,clock,stamp,data:data===null?null:await decodeSheet(data)}
      if(!validRecord(row))return
      if(await vault.update(row.id,old=>reconcile(old,row))){
        changed()
        schedule()
      }
    }else if('want' in message){
      const ids=new Set(message.want)
      for(const row of await vault.list()){
        if(ids.has(row.id)&&visible(user,row)&&share(peer,row))await send(peer,{sheet:{...row,data:row.data?await encodeSheet(row.data):null}})
      }
    }else if('list' in message){
      peer.confirmed=new Map(message.list)
      const local=new Map((await vault.list()).filter(r=>visible(user,r)&&share(peer,r)).map(r=>[r.id,tag(r)]))
      const want=message.list.filter(([id,v])=>local.get(id)!==v).map(([id])=>id)
      if(want.length)await send(peer,{want})
      await report()
    }
  }
  async function receive(connection:string,m:Packet){
    if(!m||typeof m.from!=='string'||m.from.length!==36||m.from===session||(m.to&&m.to!==session))return
    const player=(await api.party.getPlayers()).find(p=>p.connectionId===connection)
    if(!player||!allowed(user,player))return
    let peer=peers.get(connection)
    if(m.hello){
      if(!peer||peer.session!==m.from||peer.player.id!==player.id||peer.player.role!==player.role){
        peer={session:m.from,player,confirmed:new Map()}
        peers.set(connection,peer)
      }
      if(!m.to)await post({from:session,to:m.from,hello:true})
      await announce(peer)
      return
    }
    if(!peer||peer.session!==m.from||peer.player.id!==player.id||peer.player.role!==player.role||
       m.to!==session||typeof m.transfer!=='string'||m.transfer.length!==36||
       !Number.isInteger(m.total)||m.total<1||m.total>200||!Number.isInteger(m.n)||m.n<0||m.n>=m.total||
       typeof m.body!=='string'||!m.body||m.body.length>chunkSize)return
    const id=connection+':'+m.transfer
    if(!chunks.has(id)){
      if(chunks.size>=24)return
      chunks.set(id,{parts:Array(m.total),received:0,expires:Date.now()+60000})
    }
    const pending=chunks.get(id)!
    if(pending.parts.length!==m.total||pending.parts[m.n])return
    pending.parts[m.n]=m.body
    if(++pending.received!==m.total)return
    chunks.delete(id)
    if(!stopped)await handle(peer,JSON.parse(pending.parts.join('')))
  }
  async function prune(){
    const party=await api.party.getPlayers()
    for(const [id,p] of peers){
      if(!party.some(v=>v.connectionId===id&&v.id===p.player.id&&v.role===p.player.role))peers.delete(id)
    }
    for(const [id,part] of chunks)if(part.expires<Date.now())chunks.delete(id)
  }
  let timer:ReturnType<typeof setTimeout>
  function schedule(){
    clearTimeout(timer)
    timer=setTimeout(()=>queue(async()=>{
      await prune()
      for(const peer of peers.values())await announce(peer)
      await report()
    }),300)
  }
  const check=()=>queue(async()=>{
    await prune()
    await post({from:session,hello:true})
    await report()
  })
  const off=api.broadcast.onMessage(channel,e=>{void queue(()=>receive(e.connectionId,e.data as Packet))})
  const interval=setInterval(check,30000)
  void check()
  return {schedule,check,stop(){
    stopped=true;off();clearInterval(interval);clearTimeout(timer);chunks.clear();peers.clear()
  }}
}
