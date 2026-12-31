import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pagesManifest} from '../scripts/pages.mjs'
import {connect} from '../src/sync.ts'
import {roomStorage} from '../src/pages.ts'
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
test('Pages room storage filters sheets, supports GM changes and guards capacity',async()=>{
  const api=mockRoom()
  const [first,second,ref]=[a,b,gm].map(user=>roomStorage(api,user))
  const {created}=await first.write({type:'create',data:blank()})
  await second.write({type:'create',data:blank()})
  assert.equal((await ref.snapshot(api.data)).sheets.length,2)
  assert.equal((await first.snapshot(api.data)).sheets.length,1)
  const save={type:'save',id:created,rev:1,data:{...blank(),hp:6}}
  await assert.rejects(second.write(save))
  await ref.write(save)
  await assert.rejects(first.write(save))
  assert.equal((await first.snapshot(api.data)).sheets[0].data.hp,6)
  await assert.rejects(first.write({type:'mode',mode:'Basic'}))
  await ref.write({type:'mode',mode:'Basic'})
  assert.equal((await second.snapshot(api.data)).mode,'Basic')
  await first.write({...save,rev:2,data:{...blank(),notes:'a'.repeat(16000)}})
  assert.equal((await first.snapshot(api.data)).sheets[0].data.notes.length,16000)
  api.data.other='a'.repeat(15900)
  await assert.rejects(first.write({...save,rev:3}),/storage full/)
  api.data.other=1
  await first.write({type:'delete',rev:3,id:created})
  assert.equal((await first.snapshot(api.data)).sheets.length,0)
  assert.equal(api.data.other,1)
})
test('Pages session opens without WebSockets and propagates changes',async()=>{
  const api=mockRoom()
  const open=id=>connect(id,()=>{},()=>assert.fail(),api)
  const player=open(a),ref=open(gm)
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  await tick()
  player.send({type:'create',data:blank()})
  await tick()
  assert.equal(ref.sheet.id,player.sheet.id)
  assert.equal(player.busy,false)
  ref.send({type:'mode',mode:'Weight'})
  await tick()
  assert.equal(player.roster.mode,'Weight')
  player.stop();ref.stop()
  assert.equal(api.listeners.size,0)
})

function example(count){
  const sheet=blank()
  sheet.items=Array.from({length:count},(_,i)=>({
    id:crypto.randomUUID(),name:['Lantern','Longsword','Torches','Rope','Rations'][i%5],
    place:i<10?'Backpack':'Equipped',qty:1,slots:1,bundle:1,weight:10,category:'Gear',notes:''
  }))
  return sheet
}
test('legacy sheets migrate individually with stable short IDs, ownership and revision',async()=>{
  const api=mockRoom()
  const key='com.dolmenwood.folio/test/sheet-old'
  const original=example(20)
  original.items[1].id='0'
  const entry={id:'old',owner:a.player,label:a.name,rev:7,data:original}
  api.data[key]=entry
  const player=roomStorage(api,a),ref=roomStorage(api,gm)
  const {created}=await player.write({type:'create',data:blank()})
  assert.equal(api.data[key],entry)
  const first=(await ref.snapshot(api.data)).sheets.find(e=>e.id==='old')
  assert.equal(first.data.items[1].id,'0')
  assert.equal(new Set(first.data.items.map(i=>i.id)).size,20)
  assert.ok(first.data.items.every(i=>i.id.length<=2))
  const fields=items=>items.map(({id,...rest})=>rest)
  assert.deepEqual(fields(first.data.items),fields(original.items))
  await ref.write({type:'save',id:first.id,rev:7,data:first.data})
  assert.equal(api.data[key][0],1)
  assert.equal(typeof api.data[key][4],'string')
  const after=(await player.snapshot(api.data)).sheets
  assert.ok(after.some(e=>e.id===created))
  assert.deepEqual(after.find(e=>e.id==='old'),{...first,rev:8})
  assert.ok(JSON.stringify(api.data[key]).length<JSON.stringify(entry).length/3)
})
test('all sheet fields and item properties survive compact storage and readable export',async()=>{
  const api=mockRoom()
  const s=example(7)
  const locations=['Equipped','Backpack','Sack 1','Sack 2','Zero slots','Left behind','Equipped']
  const types=['Gear','Arms','Treasure','cp','sp','gp','pp']
  s.items=s.items.map((item,n)=>({...item,id:n.toString(36),place:locations[n],
    category:types[n],qty:n+1,weight:0.125*n,slots:n%2,bundle:n+1,notes:'Łódź 🌲 '+n}))
  for(const [k,v] of Object.entries(s)){
    if(typeof v==='number')s[k]=14
    if(typeof v==='string')s[k]='Zażółć gęślą jaźń 🌿 '+k
    if(typeof v==='boolean')s[k]=true
  }
  Object.assign(s,{bags:['Backpack','Sack 1','Sack 2'],dropped:['Sack 2'],armour:'Medium',primes:['STR','CHA']})
  await roomStorage(api,a).write({type:'create',data:s})
  const loaded=(await roomStorage(api,a).snapshot(api.data)).sheets[0].data
  assert.deepEqual(JSON.parse(JSON.stringify(loaded)),s)
})
test('unreadable sheets are isolated and never replaced on save',async()=>{
  const api=mockRoom(),player=roomStorage(api,a)
  const bad='com.dolmenwood.folio/test/sheet-bad'
  api.data[bad]=[1,a.player,a.name,1,'bad deflate']
  const result=await player.write({type:'create',data:blank()})
  assert.equal(result.unreadable,1)
  assert.equal(result.sheets.length,1)
  await assert.rejects(player.write({type:'save',id:'bad',rev:1,data:blank()}))
  assert.equal(api.data[bad][4],'bad deflate')
})
test('a full room preserves the draft and retries after a smaller edit',async t=>{
  const api=mockRoom()
  await roomStorage(api,a).write({type:'create',data:blank()})
  const original=JSON.stringify(api.data)
  const oldWindow=globalThis.window
  globalThis.window={setTimeout:fn=>setTimeout(fn,0)}
  const session=connect(a,()=>{},()=>assert.fail(),api)
  t.after(()=>{session.stop();globalThis.window=oldWindow})
  async function until(predicate){
    for(let i=0;i<200;i++){
      if(predicate())return
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.fail('Timed out waiting for storage')
  }
  await until(()=>session.sheet)
  const notes=Array.from({length:1000},()=>crypto.randomUUID()).join(' ')
  session.edit({notes})
  await until(()=>session.error)
  assert.match(session.error,/storage full/)
  assert.equal(session.sheet.data.notes,notes)
  assert.equal(JSON.stringify(api.data),original)
  const shorter='A hidden door behind the well. '.repeat(60)
  session.edit({notes:shorter})
  await until(()=>!session.dirty&&!session.busy)
  assert.equal(session.error,'')
  assert.equal(session.sheet.data.notes,shorter)
  const restored=await roomStorage(api,gm).snapshot(api.data)
  assert.equal(restored.sheets[0].data.notes,shorter)
  assert.equal(restored.usedBytes,Buffer.byteLength(JSON.stringify(api.data)))
})
