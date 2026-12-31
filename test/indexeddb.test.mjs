import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {openVault,localWrite,reconcile} from '../src/vault.ts'
import {blank} from '../src/rules.ts'
import {connect} from '../src/sync.ts'

const player={player:'p1',role:'PLAYER',room:'wood',name:'Player'}
test('IndexedDB persists through reopen, isolates rooms and users, and rejects stale writes',async t=>{
  const first=await openVault(player)
  const id=await localWrite(first,player,{type:'create',data:blank()})
  first.close()
  const db=await openVault(player)
  t.after(()=>db.close())
  assert.equal(first.actor,db.actor)
  const [entry]=await db.list()
  assert.equal(entry.id,id)
  for(const other of [{...player,room:'other'},{...player,player:'p2'}]){
    const empty=await openVault(other)
    assert.deepEqual(await empty.list(),[])
    empty.close()
  }
  const save={type:'save',id,rev:1,data:{...blank(),hp:6}}
  const outcomes=await Promise.allSettled([localWrite(db,player,save),localWrite(db,player,save)])
  assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1)
  await db.update(id,old=>reconcile(old,{...entry,clock:{another:1},stamp:'another'}))
  const rows=await db.list()
  assert.deepEqual(rows.map(r=>r.data.hp).sort(),[1,6])
})

test('Pages session autosaves multiple rapid edits without writing room sheets',async t=>{
  const identity={...player,room:'rapid-edits'}
  const api={
    room:{async getMetadata(){return {}},async setMetadata(){assert.fail('unexpected room write')},onMetadataChange(){return ()=>{}}},
    broadcast:{onMessage(){return ()=>{}},async sendMessage(){}},
    party:{async getPlayers(){return []}}
  }
  const original=globalThis.location
  globalThis.location={pathname:'/background.html'}
  t.after(()=>{globalThis.location=original})
  const session=connect(identity,()=>{},()=>assert.fail(),api)
  t.after(()=>session.stop())
  async function waitFor(check){
    for(let i=0;i<200;i++){
      assert.equal(session.error,'')
      if(check())return
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.fail('Timed out waiting for IndexedDB')
  }
  await waitFor(()=>session.roster)
  session.send({type:'create',data:blank()})
  await waitFor(()=>session.sheet)
  session.edit({hp:9})
  session.edit({notes:'an old oak'})
  session.edit({hp:8})
  await waitFor(()=>!session.busy&&!session.dirty)
  const db=await openVault(identity)
  const [row]=await db.list()
  db.close()
  assert.equal(row.data.hp,8)
  assert.equal(row.data.notes,'an old oak')
})
