export const modes = ['Slots','Weight','Basic'] as const
export type Mode = typeof modes[number]
export const abilities = ['STR','DEX','CON','INT','WIS','CHA'] as const
export const bags = ['Backpack','Sack 1','Sack 2'] as const
export const places = ['Equipped', ...bags, 'Zero slots','Left behind'] as const
export type Place = typeof places[number]
export const coins = ['cp','sp','gp','pp'] as const
export const armour = ['None','Light','Medium','Heavy']
export type Item = {
  id:string, name:string, place:Place, qty:number, slots:number, bundle:number,
  weight:number, category:'Gear'|'Arms'|'Treasure'|typeof coins[number], notes:string
}
export function blank(){
  return {
    name:'New adventurer',portrait:'',kindred:'',profession:'',level:1,alignment:'',xp:0,
    hp:1,maxHp:1, STR:10,DEX:10,CON:10,INT:10,WIS:10,CHA:10, primes:[] as string[],
    baseAC:10,shield:0,acBonus:0,attack:0,melee:0,missile:0,damage:0,resistance:0,
    Doom:0,Ray:0,Hold:0,Blast:0,Spell:0,weapons:'',skills:'',traits:'',magic:'',prepared:'',
    languages:'',story:'',notes:'',armour:'None', significant:false,simple:false,pounds:false,
    speedBonus:0, bags:['Backpack'] as string[], dropped:[] as string[], items:[] as Item[]
  }
}
export type Sheet = ReturnType<typeof blank>
export const modifier = (n:number) => [4,6,9,13,16,18].filter(x=>n>=x).length-3
export function itemSlots(item:Item){
  if(item.place==='Zero slots')return 0
  if(coins.some(c=>c===item.category))return Math.ceil(item.qty/100)
  return Math.ceil(item.qty/item.bundle)*item.slots
}
export function totals(s:Sheet, mode:Mode){
  const used = Object.fromEntries(places.map(p=>[p,0]))
  const money = {cp:0,sp:0,gp:0,pp:0}
  let gear=0, arms=0, treasure=0, hasGear=false
  for(const i of s.items){
    const currency = coins.find(c=>c===i.category)
    used[i.place] += itemSlots(i)
    if(i.place==='Left behind'||s.dropped.includes(i.place)) continue
    if(currency){money[currency]+=i.qty; treasure+=i.qty}
    else if(i.category==='Treasure') treasure+=i.weight*i.qty
    else if(i.category==='Arms') arms+=i.weight*i.qty
    else {gear+=i.weight*i.qty; hasGear=true}
  }
  const weight = Math.round(((s.simple&&hasGear?100:gear)+arms+treasure)*10000)/10000
  const carried = s.bags.filter(b=>!s.dropped.includes(b))
  const stowed = carried.reduce((n,b)=>n+used[b],0)
  const equipped = used.Equipped
  const tier = (n:number,limits:number[])=>40-10*limits.filter(x=>n>x).length
  const eq = tier(equipped,[3,5,7,10]), pack = tier(stowed,[10,12,14,16])
  const base = mode==='Slots'?Math.min(eq,pack):mode==='Weight'?tier(weight,[400,600,800,1600]):
    treasure>1600?0:40-10*Math.min(2,armour.indexOf(s.armour))-(s.significant?10:0)
  const speed=base===0?0:Math.max(10,base+s.speedBonus)
  const limiting=mode==='Slots'?(eq===pack?'Equipped & stowed':eq<pack?'Equipped':'Stowed'):
    mode==='Weight'?'Total weight':'Armour & treasure'
  const prime=Math.min(...abilities.filter(a=>s.primes.includes(a)).map(a=>s[a]))
  const xp=prime===Infinity?0:prime<6?-20:prime<9?-10:prime<13?0:prime<16?5:10
  return {weight,treasure,used,stowed,equipped,money,hands:carried.filter(b=>b!=='Backpack').length,
    gp:(money.cp+money.sp*10+money.gp*100+money.pp*500)/100,
    speed,base,limiting,travel:speed/5,exploration:speed*3,xp,
    ac:s.baseAC+s.shield+s.acBonus+modifier(s.DEX),melee:s.attack+modifier(s.STR)+s.melee,
    missile:s.attack+modifier(s.DEX)+s.missile,damage:modifier(s.STR)+s.damage,
    mr:modifier(s.WIS)+s.resistance,languages:Math.max(0,modifier(s.INT))}
}
export function validate(s:Sheet){
  const num=(v:number,min=0)=>Number.isInteger(v)&&v>=min&&v<=1e7
  if(!s||typeof s!=='object') return 'Invalid sheet'
  for(const [k,v] of Object.entries(blank())){
    const value=s[k as keyof Sheet]
    if(typeof value!==typeof v || (Array.isArray(v)&&!Array.isArray(value)) ||
      (typeof value==='number'&&!num(value,-1e7)))return 'Invalid field '+k
  }
  if(!armour.includes(s.armour)||abilities.some(a=>s[a]<3||s[a]>18)||
    !s.primes.every(p=>abilities.some(a=>a===p))||
    !s.bags.every(p=>bags.some(b=>b===p))||new Set(s.bags).size!==s.bags.length||
    !s.dropped.every(b=>s.bags.includes(b)))return 'Invalid abilities or containers'
  const ids=new Set()
  for(const i of s.items){
    if(!i||typeof i.id!=='string'||ids.has(i.id)||typeof i.name!=='string'||typeof i.notes!=='string'||
      !places.includes(i.place)||(bags.some(b=>b===i.place)&&!s.bags.includes(i.place))||
      !['Gear','Arms','Treasure',...coins].includes(i.category)||!num(i.qty,1)||!num(i.slots)||
      !num(i.bundle,1)||!Number.isFinite(i.weight)||i.weight<0||i.weight>1e7)
      return 'Invalid inventory entry'
    ids.add(i.id)
  }
  const {used}=totals(s,'Slots')
  for(const b of bags) if(used[b]>10)return b+' cannot hold more than 10 slots.'
  return ''
}
