import {device,type DeviceApi} from './pages.ts'
import {validate,type Sheet,type Mode} from './rules.ts'
export type Entry={id:string,owner:string,label:string,rev:number,data:Sheet}
type Room={gm:boolean,mode:Mode,sheets:Entry[],legacyCount?:number,unreadable?:number}
export type Identity={room:string,player:string,name:string,role:'GM'|'PLAYER'}
export function connect(identity:Identity,refresh:()=>void,denied:()=>void,api?:DeviceApi){
  const user={...identity}
  const storage=api?device(api,user,enqueue,text=>{
    state.backup=text
    refresh()
  }):undefined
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
      retryAfterEdit=!!storage
      state.error=err instanceof Error?err.message:'Could not access room storage.'
      refresh()
    })
  }
  let pending:Entry|undefined, sent:Entry|undefined
  let timeout:number
  const state={
    roster:undefined as Room|undefined,selected:'',error:'',backup:api?'Checking for GM…':'',busy:false,
    rename(name:string){
      if(user.name===name)return
      user.name=name
      if(socket?.readyState===1)socket.send(JSON.stringify({type:'rename',name}))
    },
    get sheet(){return pending??state.roster?.sheets.find(e=>e.id===state.selected)},
    get switching(){return state.busy&&!sent},
    get dirty(){return !!pending},
    get status(){return state.error?'Check save status':!online?(storage?'Opening local sheets…':'Reconnecting…'):pending?'Unsaved changes':state.busy?'Saving…':storage?'Saved locally':'Synced'},
    select(id:string){if(!pending&&!state.busy){state.selected=id;state.error='';refresh()}},
    edit(patch:Partial<Sheet>){
      const entry=state.sheet
      if(!entry||state.switching)return
      if(retryAfterEdit){state.error='';retryAfterEdit=false}
      pending={...entry,data:{...entry.data,...patch}}
      clearTimeout(timeout)
      if(storage)flush()
      else timeout=window.setTimeout(flush,250)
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
      if(storage){
        if(!state.roster?.gm)state.backup='GM backup pending'
        enqueue(()=>storage.write(message))
      }
      else socket?.send(raw)
      refresh()
    },
    stop(){stopped=true;clearTimeout(timeout);storage?.stop();socket?.close()}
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
    if(storage){
      storage.start().then(roster=>{
        if(roster)receive(roster)
      }).catch(()=>{
        if(stopped)return
        storage.stop()
        state.error='Unable to open local sheets. Allow site storage for this extension and reopen it.'
        refresh()
      })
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
