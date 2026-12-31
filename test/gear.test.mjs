import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,totals,validate} from '../src/rules.ts'
import {itemSummary,moveItem} from '../src/gear.ts'
import {encodeSheet,decodeSheet} from '../src/compact.ts'

function gear(id,place='Equipped'){
  return {id,name:'Torches',qty:1,place,slots:1,weight:10,bundle:1,category:'Gear',notes:''}
}
test('compact rows report total slots, bundles, currency and weight',()=>{
  const torches={...gear('a'),qty:4,bundle:3}
  assert.deepEqual(itemSummary(torches,'Slots',false),{count:'4 × Torches',load:'2 slots'})
  assert.equal(itemSummary({...torches,place:'Zero slots'},'Slots',false).load,'')
  assert.equal(itemSummary(torches,'Weight',true).load,'4 lb')
  assert.equal(itemSummary(torches,'Weight',false).load,'40 cn')
  const coins={...gear('b'),name:'gp',category:'gp',qty:101}
  assert.deepEqual(itemSummary(coins,'Slots',false),{count:'101 gp',load:'2 slots'})
  assert.equal(itemSummary(coins,'Weight',true).load,'10.1 lb')
  assert.equal(itemSummary({...gear('c'),name:''},'Slots',false).count,'Unnamed item')
})
test('rearranging in both directions preserves all items and survives saving',async()=>{
  const items=[gear('a'),gear('b','Backpack'),gear('c'),gear('d')]
  const down=moveItem(items,'a','Equipped','c',true)
  const up=moveItem(down,'d','Equipped','c')
  assert.deepEqual(up.map(i=>i.id),['b','d','c','a'])
  assert.deepEqual(items.map(i=>i.id),['a','b','c','d'])
  assert.equal(moveItem(items,'a','Equipped','a'),items)
  assert.equal(moveItem(items,'a','Equipped','missing'),items)
  const s={...blank(),items:up}
  assert.deepEqual((await decodeSheet(await encodeSheet(s))).items,up)
})
test('moving between lists inserts at the chosen position and retains container limits',()=>{
  const items=[gear('a'),gear('b','Backpack'),gear('c','Backpack')]
  const s={...blank(),items:moveItem(items,'a','Backpack','c')}
  assert.deepEqual(s.items.map(i=>i.id),['b','a','c'])
  assert.equal(totals(s,'Slots').stowed,3)
  assert.equal(totals(s,'Slots').equipped,0)
  assert.match(validate({...s,items:[...s.items,{...gear('x','Backpack'),qty:8}]}),/10 slots/)
  assert.equal(moveItem(s.items,'b','Equipped').at(-1).place,'Equipped')
})
