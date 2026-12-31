import {roomStorage,RoomFullError,type RoomApi} from './pages.ts'
import {validate,type Sheet,type Mode} from './rules.ts'
export type Entry={id:string,owner:string,label:string,rev:number,data:Sheet}
type Room={gm:boolean,mode:Mode,sheets:Entry[],usedBytes?:number,unreadable?:number}
export type Identity={room:string,player:string,name:string,role:'GM'|'PLAYER'}
export function connect(identity:Identity,refresh:()=>void,denied:()=>void,api?:RoomApi){
  const user={...identity}
  const storage=api?roomStorage(api,user):undefined
  let unsubscribe:(()=>void)|undefined
  let socket:WebSocket|undefined
  let stopped=false, online=false
  // Keep slow decompression from delivering an older roster after a newer one.
  let retryAfterEdit=false
  let events=Promise.resolve()
  function enqueue(read:()=>Promise<Room>){
    events=events.then(async()=>{
      if(!stopped)receive(await read())
    }).catch(err=>{
      if(stopped)return
      sent=undefined
      state.busy=false
      retryAfterEdit=err instanceof RoomFullError
      state.error=err instanceof Error?err.message:'Could not access room storage.'
      refresh()
    })
  }
  let pending:Entry|undefined, sent:Entry|undefined
  let timeout:number
  const state={
    roster:undefined as Room|undefined,selected:'',error:'',busy:false,
    rename(name:string){
      if(user.name===name)return
      user.name=name
      if(socket?.readyState===1)socket.send(JSON.stringify({type:'rename',name}))
    },
    get sheet(){return pending??state.roster?.sheets.find(e=>e.id===state.selected)},
    get switching(){return state.busy&&!sent},
    get dirty(){return !!pending},
    get status(){return !online?'Reconnecting…':pending?'Unsaved changes':state.busy?'Saving…':'Synced'},
    select(id:string){if(!pending&&!state.busy){state.selected=id;state.error='';refresh()}},
    edit(patch:Partial<Sheet>){
      const entry=state.sheet
      if(!entry||state.switching)return
      if(retryAfterEdit){state.error='';retryAfterEdit=false}
      pending={...entry,data:{...entry.data,...patch}}
      clearTimeout(timeout)
      timeout=window.setTimeout(flush,250)
      refresh()
    },
    discard(){
      if(sent)return
      pending=undefined
      retryAfterEdit=false
      state.error=''
      choose()
      refresh()
    },
    send(message:Record<string,unknown>){
      if(state.busy||!online||(!storage&&socket?.readyState!==1)){state.error='Wait for synchronization and retry.';refresh();return}
      const raw=JSON.stringify(message)
      if(new Blob([raw]).size>500000){state.error='Sheet too large. Reduce to under 500 KB.';refresh();return}
      state.busy=true
      if(storage)enqueue(()=>storage.write(message))
      else socket?.send(raw)
      refresh()
    },
    stop(){stopped=true;clearTimeout(timeout);unsubscribe?.();socket?.close()}
  }
  function choose(){
    if(!pending&&!state.roster?.sheets.some(e=>e.id===state.selected))
      state.selected=state.roster?.sheets[0]?.id??''
  }
  function flush(){
    if(!pending||sent||state.busy||!online||state.error)return
    const err=validate(pending.data)
    if(err){state.error=err;refresh();return}
    const {id,rev,data}=pending
    sent=pending
    state.send({type:'save',id,rev,data})
    if(!state.busy)sent=undefined
  }
  function receive(msg:Room & {ack?:string,created?:string,error?:string}){
    if(stopped)return
    online=true
    if(msg.ack||msg.error)state.busy=false
    if(msg.error){state.error=msg.error;sent=undefined}
    if(msg.sheets){
      state.roster=msg
      if(msg.ack==='save'&&sent){
        if(sent===pending)pending=undefined
        else if(pending)pending={...pending,rev:sent.rev+1}
        sent=undefined
      }
      if(msg.created){state.selected=msg.created;pending=undefined;state.error=''}
      choose()
      if(pending&&!sent){
        const current=state.roster?.sheets.find(e=>e.id===pending?.id)
        if(current?.rev!==pending.rev){
          if(JSON.stringify(current?.data)===JSON.stringify(pending.data))pending=undefined
          else state.error='This sheet changed elsewhere. Keep a copy or reload the server version.'
        }
      }
    }
    refresh()
    flush()
  }
  function start(){
    if(stopped)return
    if(api&&storage){
      let updated=false
      unsubscribe=api.onMetadataChange(data=>{
        updated=true
        enqueue(()=>storage.snapshot(data))
      })
      api.getMetadata().then(data=>{
        if(!updated)enqueue(()=>storage.snapshot(data))
      }).catch(()=>{if(!updated&&!stopped)denied()})
      return
    }
    socket=new WebSocket(location.origin.replace(/^http/,'ws')+'/sync')
    socket.onopen=()=>socket?.send(JSON.stringify(user))
    socket.onmessage=event=>receive(JSON.parse(event.data))
    socket.onclose=e=>{
      if(stopped)return
      if(e.code===4001){denied();return}
      online=false;sent=undefined;state.busy=false
      refresh()
      window.setTimeout(start,2000)
    }
  }
  start()
  return state
}
