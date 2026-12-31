import test from 'node:test'
import assert from 'node:assert/strict'
import {connect} from '../src/sync.ts'
import {blank} from '../src/rules.ts'

test('autosave serializes edits, reconnects and preserves conflicting changes', t=>{
  const sockets=[],timers=new Map()
  class Socket {
    readyState=1
    sent=[]
    constructor(url){this.url=url;sockets.push(this)}
    send(s){this.sent.push(JSON.parse(s))}
    receive(data){this.onmessage({data:JSON.stringify(data)})}
    close(){this.onclose({code:1006})}
  }
  const saved=new Map()
  for(const [name,value] of Object.entries({
    WebSocket:Socket,location:{origin:'https://test.local'},
    window:{setTimeout(fn){timers.set(fn,fn);return fn}},
    clearTimeout(id){timers.delete(id)}
  })){
    saved.set(name,globalThis[name])
    globalThis[name]=value
  }
  t.after(()=>{for(const [k,v] of saved)globalThis[k]=v})
  function tick(){const calls=[...timers.values()];timers.clear();calls.forEach(fn=>fn())}
  const identity={room:'room',player:'abc',role:'PLAYER',name:'Amy'}
  const s=connect(identity,()=>{},()=>assert.fail())
  let ws=sockets[0]
  const receive=(rev,hp,ack)=>ws.receive({mode:'Slots',gm:false,ack,sheets:[{id:'one',rev,data:{...blank(),hp}}]})
  ws.onopen()
  assert.equal(ws.url,'wss://test.local/sync')
  assert.deepEqual(ws.sent[0],identity)
  receive(1,1)
  s.edit({hp:2});tick()
  assert.equal(ws.sent[1].rev,1)
  s.edit({hp:3});tick()
  assert.equal(ws.sent.length,2)
  receive(2,2,'save')
  assert.equal(ws.sent[2].rev,2)
  assert.equal(ws.sent[2].data.hp,3)
  receive(3,3,'save')
  assert.equal(s.dirty,false)
  s.rename('Anne')
  assert.deepEqual(ws.sent.at(-1),{type:'rename',name:'Anne'})
  ws.close()
  s.edit({hp:4});tick()
  ws=sockets[1]
  ws.onopen();receive(3,3)
  assert.deepEqual(ws.sent[0],{...identity,name:'Anne'})
  assert.equal(ws.sent[1].data.hp,4)
  receive(4,4,'save')
  s.edit({hp:5})
  receive(5,9);tick()
  assert.match(s.error,/changed/)
  assert.equal(s.sheet.data.hp,5)
  s.discard()
  assert.equal(s.sheet.data.hp,9)
  s.stop()
})
