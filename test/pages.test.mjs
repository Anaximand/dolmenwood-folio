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
  assert.equal(ref.snapshot(api.data).sheets.length,2)
  assert.equal(first.snapshot(api.data).sheets.length,1)
  const save={type:'save',id:created,rev:1,data:{...blank(),hp:6}}
  await assert.rejects(second.write(save))
  await ref.write(save)
  await assert.rejects(first.write(save))
  assert.equal(first.snapshot(api.data).sheets[0].data.hp,6)
  await assert.rejects(first.write({type:'mode',mode:'Basic'}))
  await ref.write({type:'mode',mode:'Basic'})
  assert.equal(second.snapshot(api.data).mode,'Basic')
  await assert.rejects(first.write({...save,rev:2,data:{...blank(),notes:'a'.repeat(16000)}}),/storage full/)
  await first.write({type:'delete',rev:2,id:created})
  assert.equal(first.snapshot(api.data).sheets.length,0)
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
