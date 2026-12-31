import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,totals,validate,modifier} from '../src/rules.ts'
const item=(place,qty,params={})=>({id:place,name:'a',category:'Gear',place,qty,weight:1,slots:1,bundle:1,notes:'',...params})
function slots(eq,pack){
  const s=blank()
  if(eq)s.items.push(item('Equipped',eq))
  if(pack)s.items.push(item('Backpack',Math.min(pack,10)))
  if(pack>10){s.bags.push('Sack 1');s.items.push(item('Sack 1',pack-10))}
  assert.equal(validate(s),'')
  return totals(s,'Slots')
}
test('slot thresholds and slower category',()=>{
  for(const [n,v] of [[0,40],[3,40],[4,30],[5,30],[6,20],[7,20],[8,10],[10,10],[11,0]])assert.equal(slots(n,0).speed,v)
  for(const [n,v] of [[10,40],[11,30],[12,30],[13,20],[14,20],[15,10],[16,10],[17,0]])assert.equal(slots(0,n).speed,v)
  assert.equal(slots(6,12).speed,20)
  assert.equal(slots(4,16).speed,10)
})
test('each container has a hard capacity, including dropped sacks',()=>{
  for(const bag of ['Backpack','Sack 1','Sack 2']){
    const s={...blank(),bags:[bag],items:[item(bag,11)]}
    assert.match(validate(s),/10 slots/)
    s.dropped=[bag]
    assert.match(validate(s),/10 slots/)
    s.items[0].qty=10
    assert.equal(validate(s),'')
    assert.equal(totals(s,'Slots').stowed,0)
  }
})
test('dropping full sack, bundled items, coin value, zero-slot weight and left behind',()=>{
  const s={...blank(),bags:['Backpack','Sack 1'],items:[item('Backpack',7,{bundle:3}),item('Sack 1',1000,{category:'gp'}),item('Zero slots',10),item('Left behind',500)]}
  let t=totals(s,'Slots')
  assert.deepEqual([t.weight,t.gp,t.speed,t.hands,t.used['Zero slots']],[1017,1000,20,1,0])
  s.dropped=['Sack 1']
  t=totals(s,'Slots')
  assert.deepEqual([t.weight,t.gp,t.speed,t.hands],[17,0,40,0])
  s.items[1].qty=1001
  assert.match(validate(s),/10 slots/)
})
test('weight limits, simplified gear and immobility',()=>{
  for(const [n,v] of [[400,40],[401,30],[600,30],[601,20],[800,20],[801,10],[1600,10],[1601,0]]){
    const s={...blank(),items:[item('Backpack',1,{weight:n})]}
    assert.equal(totals(s,'Weight').speed,v)
    s.simple=true
    s.items.push(item('Equipped',1,{category:'Arms',weight:301}))
    assert.equal(totals(s,'Weight').weight,401)
  }
})
test('basic armour and treasure',()=>{
  for(const [armour,v] of [['None',40],['Light',30],['Medium',20],['Heavy',20]]){
    const s={...blank(),armour}
    assert.equal(totals(s,'Basic').speed,v)
    s.significant=true
    assert.equal(totals(s,'Basic').speed,v-10)
    s.items=[item('Equipped',1,{category:'Treasure',weight:1601})]
    s.speedBonus=10
    assert.equal(totals(s,'Basic').speed,0)
  }
})
test('ability bands, bonuses and travel',()=>{
  assert.deepEqual(Array.from({length:16},(_,i)=>modifier(i+3)),[-3,-2,-2,-1,-1,-1,0,0,0,0,1,1,1,2,2,3])
  const t=totals({...blank(),DEX:8,STR:18,INT:16,WIS:13,primes:['DEX','INT'],attack:2,shield:1},'Slots')
  assert.deepEqual([t.ac,t.melee,t.missile,t.damage,t.languages,t.mr,t.xp,t.travel,t.exploration],[10,5,1,3,2,1,-10,8,120])
})
