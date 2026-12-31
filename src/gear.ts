import {coins,itemSlots,type Item,type Place,type Mode} from './rules.ts'

export function itemSummary(item:Item,mode:Mode,pounds:boolean){
  const currency=coins.some(c=>item.category===c)
  const name=item.name.trim()||(currency?item.category:'Unnamed item')
  const count=currency?item.qty+' '+item.category+(name===item.category?'':' · '+name)
    :(item.qty>1?item.qty+' × ':'')+name
  const slots=itemSlots(item)
  const weight=item.qty*(currency?1:item.weight)/(pounds?10:1)
  const load=mode==='Slots'?(slots?slots+(slots===1?' slot':' slots'):'')
    :weight?Number(weight.toFixed(4))+(pounds?' lb':' cn'):''
  return {count,load}
}

// Items from different containers share one ordered list. Place the item
// relative to the target after removal so downward moves land correctly.
export function moveItem(items:Item[],id:string,place:Place,target?:string,after=false){
  const item=items.find(i=>i.id===id)
  if(!item||id===target)return items
  const rest=items.filter(i=>i!==item)
  const index=target===undefined?rest.length:rest.findIndex(i=>i.place===place&&i.id===target)
  if(index<0)return items
  rest.splice(index+Number(after),0,item.place===place?item:{...item,place})
  return rest
}
