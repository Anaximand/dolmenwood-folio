import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pagesManifest} from '../scripts/pages.mjs'
import {library} from '../src/pages.ts'
import {localWrite,reconcile} from '../src/vault.ts'
import {relay} from '../src/relay.ts'
import {encodeSheet} from '../src/compact.ts'
import {blank} from '../src/rules.ts'

test('manifest keeps the project path for icons and the action',()=>{
  const base='https://example.github.io/dolmenwood-folio'
  const original=JSON.parse(readFileSync('public/manifest.json','utf8'))
  for(const url of [base,base+'/']){
    const result=pagesManifest(original,url)
    assert.equal(result.name,'Dolmenwood Folio')
    assert.equal(result.description,'Dolmenwood character sheets')
    assert.equal(result.action.title,result.name)
    assert.equal(result.action.popover,base+'/')
    assert.equal(result.action.icon,base+'/icon.svg')
    assert.equal(result.background_url,base+'/background.html')
    assert.equal(result.icon,result.action.icon)
  }
  assert.equal(original.action.popover,'/')
})

function mockRoom(){
  const data={other:1}, listeners=new Set()
  return {data,listeners,
    async getMetadata(){return {...data}},
    async setMetadata(patch){
      Object.assign(data,patch)
      for(const listener of listeners)listener({...data})
    },
    onMetadataChange(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
  }
}
const a={room:'room',player:'one',role:'PLAYER',name:'A'}
const b={...a,player:'two',name:'B'}
const gm={...a,player:'gm',role:'GM'}
function example(count){
  const sheet=blank()
  sheet.items=Array.from({length:count},(_,i)=>({
    id:crypto.randomUUID(),name:['Lantern','Longsword','Torches','Rope','Rations'][i%5],
    place:i<10?'Backpack':'Equipped',qty:1,slots:1,bundle:1,weight:10,category:'Gear',notes:''
  }))
  return sheet
}
function memory(){
  const rows=new Map()
  return {actor:crypto.randomUUID(),
    async list(){return structuredClone([...rows.values()])},
    async update(id,fn){
      const update=fn(structuredClone(rows.get(id)))
      if(!update)return false
      rows.set(id,structuredClone(update.row))
      if(update.copy&&!rows.has(update.copy.id))rows.set(update.copy.id,structuredClone(update.copy))
      return true
    },close(){}
  }
}
const create=(vault,user,data=blank())=>localWrite(vault,user,{type:'create',data})
const edit=(vault,user,row,hp)=>localWrite(vault,user,{type:'save',id:row.id,rev:row.rev,data:{...row.data,hp}})
const get=async(db,id)=>(await db.list()).find(r=>r.id===id)

test('import both room formats without deleting anything, then clean only verified copies as GM',async()=>{
  const room=mockRoom(),prefix='com.dolmenwood.folio/test/sheet-'
  const legacy=example(10),compact=example(20)
  room.data[prefix+'first']={id:'first',owner:a.player,label:a.name,rev:4,data:legacy}
  room.data[prefix+'second']=[1,b.player,b.name,7,await encodeSheet(compact)]
  room.data[prefix+'bad']=[1,a.player,a.name,8,'invalid deflate']
  const before=JSON.stringify(room.data)
  const one=library(room,a,memory()),ref=library(room,gm,memory())
  const player=await one.load(room.data)
  assert.equal(player.sheets.length,1)
  assert.equal(player.sheets[0].data.items.length,10)
  assert.equal(player.unreadable,1)
  const roster=await ref.load(room.data)
  assert.deepEqual(roster.sheets[1].data,compact)
  assert.equal(roster.legacyCount,2)
  assert.equal(JSON.stringify(room.data),before)
  await assert.rejects(one.write({type:'cleanup'}))
  await assert.rejects(one.write({type:'mode',mode:'Basic'}))
  await ref.write({type:'mode',mode:'Basic'})
  assert.equal((await one.load(room.data)).mode,'Basic')
  await ref.write({type:'cleanup'})
  assert.equal(room.data[prefix+'first'],undefined)
  assert.equal(room.data[prefix+'second'],undefined)
  assert.ok(room.data[prefix+'bad'])
  assert.equal(room.data.other,1)
  assert.equal((await ref.snapshot()).sheets.length,2)
})

test('autosave works beyond the room limit and old metadata cannot undo local edits or deletion',async()=>{
  const room=mockRoom(),vault=memory(),lib=library(room,a,vault)
  room.data['com.dolmenwood.folio/test/sheet-first']={id:'first',owner:a.player,label:a.name,rev:1,data:blank()}
  const original=JSON.stringify(room.data)
  const {sheets:[entry]}=await lib.load(room.data)
  const data={...entry.data,notes:'🌲'.repeat(10000)}
  const saved=await lib.write({type:'save',id:'first',rev:entry.rev,data})
  assert.equal(saved.sheets[0].data.notes,data.notes)
  assert.deepEqual((await lib.load(room.data)).sheets,saved.sheets)
  await assert.rejects(lib.write({type:'save',id:'first',rev:entry.rev,data}))
  await lib.write({type:'delete',id:'first',rev:saved.sheets[0].rev})
  assert.equal((await lib.load(room.data)).sheets.length,0)
  assert.equal(JSON.stringify(room.data),original)
})

test('offline changes converge without dropping either revision or reviving deleted originals',async()=>{
  const owner=memory(),ref=memory()
  const id=await create(owner,a)
  async function merge(from,to){
    for(const row of await from.list())await to.update(row.id,old=>reconcile(old,row))
  }
  await merge(owner,ref)
  await edit(owner,a,await get(owner,id),11)
  await edit(ref,gm,await get(ref,id),22)
  await merge(ref,owner)
  await merge(owner,ref)
  await merge(ref,owner)
  for(const db of [owner,ref]){
    const all=await db.list()
    assert.equal(all.length,2)
    assert.deepEqual(all.map(r=>r.data.hp).sort(),[11,22])
    assert.match(all[1].data.name,/conflict copy/)
  }
  await localWrite(ref,gm,{type:'delete',id,rev:(await get(ref,id)).rev})
  await merge(ref,owner)
  assert.equal((await get(owner,id)).data,null)
})

function network(t){
  const online=new Map(),wire=[]
  t.after(()=>{for(const peer of online.values())peer.stop()})
  async function join(user,db){
    const who={id:user.player,role:user.role,connectionId:crypto.randomUUID()}
    const state={who,status:'',stop(){worker.stop();online.delete(who.connectionId)}}
    const api={
      party:{async getPlayers(){return [...online.values()].map(peer=>peer.who).filter(p=>p!==who)}},
      broadcast:{
        onMessage(channel,fn){state.listener=fn;return ()=>{}},
        async sendMessage(channel,data){
          wire.push(JSON.stringify(data))
          for(const peer of online.values())if(peer!==state)peer.listener({connectionId:who.connectionId,data:structuredClone(data)})
        }
      }
    }
    const worker=await relay(api,user,db,()=>{},text=>state.status=text)
    online.set(who.connectionId,state)
    return Object.assign(state,worker,{stop(){worker.stop();online.delete(who.connectionId)}})
  }
  return {join,wire}
}
async function until(test){
  for(let i=0;i<300;i++){
    if(await test())return
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  assert.fail('Timed out waiting for synchronization')
}
test('multi-chunk GM backups, offline GM change, fresh device recovery and deletion',async t=>{
  const {join,wire}=network(t)
  const one=memory(),two=memory(),ref=memory()
  const journal='🌳'+Array.from({length:1500},()=>crypto.randomUUID()).join(' ')
  const id=await create(one,a,{...example(20),notes:journal})
  await create(two,b)
  const first=await join(a,one)
  await join(b,two)
  const master=await join(gm,ref)
  await until(async()=>first.status==='GM backup confirmed'&&(await ref.list()).length===2)
  assert.equal((await get(ref,id)).data.notes,journal)
  assert.equal((await two.list()).length,1)
  assert.equal((await one.list()).length,1)
  assert.ok(wire.every(raw=>Buffer.byteLength(raw)<16000))
  assert.ok(wire.some(raw=>JSON.parse(raw).total>1))
  first.stop()
  await edit(ref,gm,await get(ref,id),17)
  const fresh=memory()
  const returning=await join(a,fresh)
  await until(async()=>(await get(fresh,id))?.data.hp===17)
  assert.equal((await fresh.list()).length,1)
  const row=await get(fresh,id)
  await edit(fresh,a,row,9)
  returning.schedule()
  await until(async()=>(await get(ref,id)).data.hp===9)
  await localWrite(ref,gm,{type:'delete',id,rev:(await get(ref,id)).rev})
  master.schedule()
  await until(async()=>(await get(fresh,id)).data===null)
  assert.equal((await two.list()).length,1)
})
