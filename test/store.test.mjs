import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join as joinPath} from 'node:path'
import {openStore} from '../store.mjs'
import {blank} from '../src/rules.ts'
test('room isolation, permissions, concurrent edits and persistent roster', t=>{
  const dir=mkdtempSync(joinPath(tmpdir(),'folio-'))
  const file=joinPath(dir,'test.sqlite')
  let db=openStore(file)
  t.after(()=>{db.close();rmSync(dir,{recursive:true})})
  const join=(player,role='PLAYER',room='a',name='Same display name')=>db.join({player,room,name,role})
  const gm=join('referee','GM'),other=join('referee','GM','b')
  const a=join('alice'),b=join('bob')
  assert.equal(join(''),undefined)
  assert.equal(join('x','ADMIN'),undefined)
  assert.equal(db.join({room:'a',player:'x',name:'X',gm:true}),undefined)
  assert.equal(db.join({room:'a',player:'x',name:'X',role:'PLAYER',gm:true}).gm,false)
  for(const user of [a,a,b])db.change(user,{type:'create',owner:'gm',data:blank()})
  const sheets=u=>db.snapshot(u).sheets
  assert.deepEqual([a,b,gm,other].map(u=>sheets(u).length),[2,1,3,0])
  const row=sheets(a)[0]
  assert.equal(row.owner,a.owner)
  const save={type:'save',...row,data:{...blank(),hp:8}}
  for(const user of [b,other]){
    assert.ok(db.change(user,save).error)
    assert.ok(db.change(user,{...save,type:'delete'}).error)
  }
  assert.ok(db.change(a,{type:'mode',mode:'Basic',gm:true}).error)
  assert.equal(sheets(join('alice','PLAYER','b')).length,0)
  assert.equal(sheets(join('alice','GM')).length,3)
  assert.equal(sheets(join('alice')).length,2)
  assert.equal(sheets(join('referee')).length,0)
  db.rename(a,'Alice')
  assert.equal(sheets(gm)[0].label,'Alice')
  assert.equal(sheets(b)[0].label,'Same display name')
  assert.ok(db.change(a,{type:'create',data:{}}).error)
  db.change(gm,{type:'mode',mode:'Weight'})
  assert.equal(db.change(gm,save).owner,a.owner)
  assert.ok(db.change(a,save).error)
  db.close()
  db=openStore(file)
  assert.equal(db.snapshot(join('alice')).mode,'Weight')
  assert.equal(sheets(a)[0].data.hp,8)
  db.change(a,{type:'delete',...sheets(a)[0]})
  assert.equal(sheets(gm).length,2)
})
