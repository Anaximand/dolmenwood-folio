import {useState} from 'react'
import {armour,bags,coins,places,totals,validate,type Sheet,type Mode,type Item,type Place} from './rules.ts'

export function NumberBox({value,label,on,min=-10000000,max=10000000,decimal=false}:{
  value:number,label:string,on:(v:number)=>void|boolean,min?:number,max?:number,decimal?:boolean
}){
  const [draft,set]=useState<string>()
  return <input type="number" title={label} aria-label={label} min={min} max={max} step={decimal?'any':1}
    value={draft??value} onFocus={e=>e.target.select()} onBlur={()=>set(undefined)}
    onChange={e=>{
      const v=e.target.valueAsNumber
      set(e.target.value)
      if(e.target.validity.valid&&Number.isFinite(v)&&on(v)===false)set(undefined)
    }}/>
}
type Props={s:Sheet,mode:Mode,edit:(patch:Partial<Sheet>)=>void}
export function Inventory({s,mode,edit}:Props){
  const t=totals(s,mode)
  const [error,warn]=useState('')
  const [undo,setUndo]=useState<Item>()
  const unit=s.pounds?10:1
  const options=places.filter(p=>!bags.some(b=>b===p)||s.bags.includes(p))
  function update(patch:Partial<Sheet>){
    const reason=validate({...s,...patch})
    warn(reason)
    if(reason)return false
    edit(patch)
    return true
  }
  function change(id:string,patch:Partial<Item>){
    return update({items:s.items.map(i=>i.id===id?{...i,...patch}:i)})
  }
  function add(place:Place,category:Item['category']='Gear'){
    const taken=new Set(s.items.map(i=>i.id))
    if(undo)taken.add(undo.id)
    let next=0
    while(taken.has(next.toString(36)))next++
    const id=next.toString(36)
    if(update({items:[...s.items,{id,name:category==='Gear'?'':category,place,category,qty:1,weight:0,slots:1,bundle:1,notes:''}]}))
      requestAnimationFrame(()=>document.getElementById('item-'+id)?.focus())
  }
  function meter(n:number,cap:number){
    return <span className={n>cap?'danger':'meter'}>{n}/{cap} <progress value={n} max={cap}/></span>
  }
  function row(i:Item){
    const currency=coins.some(c=>c===i.category)
    const field=(k:'qty'|'weight'|'bundle'|'slots',label:string)=>
      <label>{label}<NumberBox label={label+' · '+i.name} min={k==='qty'||k==='bundle'?1:0}
        value={k==='weight'?i.weight/unit:i[k]} decimal={k==='weight'}
        on={v=>change(i.id,{[k]:k==='weight'?v*unit:v})}/></label>
    return <article key={i.id} onKeyDown={e=>{
      if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();add(i.place)}
    }}>
      <div className="line">
        <span draggable title="Drag to move" className="handle" onDragStart={e=>e.dataTransfer.setData('text/plain',i.id)}>⠿</span>
        <input id={'item-'+i.id} className="grow" aria-label="Item name" placeholder="Item name" value={i.name} onChange={e=>change(i.id,{name:e.target.value})}/>
        <button aria-label={'Remove '+i.name} onClick={()=>{setUndo(i);update({items:s.items.filter(x=>x!==i)})}}>×</button>
      </div>
      <div className="line fields">
        {field('qty','Qty')}
        {!currency&&i.place!=='Zero slots'&&field('slots',i.bundle>1?'Slots/bundle':'Slots/ea')}
        {mode!=='Slots'&&!currency&&field('weight',s.pounds?'lb/ea':'Coins/ea')}
        {currency&&<small>{i.category} · {i.place==='Zero slots'?0:Math.ceil(i.qty/100)} slots</small>}
      </div>
      <details><summary>{i.category} · Move & details</summary>
        <label>Move to<select value={i.place} onChange={e=>change(i.id,{place:e.target.value as Place})}>
          {options.map(p=><option key={p}>{p}</option>)}</select></label>
        <label>Type<select value={i.category} onChange={e=>change(i.id,{category:e.target.value as Item['category']})}>
          {['Gear','Arms','Treasure',...coins].map(c=><option key={c} value={c}>{c==='Arms'?'Weapon / armour':c}</option>)}</select></label>
        {mode==='Slots'&&!currency&&field('weight',s.pounds?'lb/ea':'Coins/ea')}
        {!currency&&field('bundle','Units per slot bundle')}
        <input placeholder="Item notes" aria-label="Item notes" value={i.notes} onChange={e=>change(i.id,{notes:e.target.value})}/>
      </details>
    </article>
  }
  function group(p:Place){
    const bag=s.bags.includes(p), dropped=s.dropped.includes(p)
    const items=s.items.filter(i=>i.place===p)
    return <section className={dropped?'dropped':''} key={p} onDragOver={e=>e.preventDefault()}
      onDrop={e=>{e.preventDefault();change(e.dataTransfer.getData('text/plain'),{place:p})}}>
      <h3>{p} {bag||p==='Equipped'?meter(t.used[p],10):<small>{items.length}</small>}</h3>
      {bag&&<div className="line">
        <button onClick={()=>update({dropped:dropped?s.dropped.filter(b=>b!==p):[...s.dropped,p]})}>{dropped?'Pick up':'Drop'} {p}</button>
        {!items.length&&<button onClick={()=>update({bags:s.bags.filter(b=>b!==p),dropped:s.dropped.filter(b=>b!==p)})}>Remove</button>}
      </div>}
      {items.map(row)}
      <div className="line"><button className="grow" onClick={()=>add(p)}>+ Add item</button>
      {p!=='Zero slots'&&<button onClick={()=>add(p,'gp')}>+ Coins</button>}</div>
    </section>
  }
  const next=bags.find(b=>b!=='Backpack'&&!s.bags.includes(b))
  return <>
    <div className="line wrap">
      <strong>{mode} · {t.limiting} {t.base}</strong>
      <span>{t.weight/unit} {s.pounds?'lb':'coins'} carried</span>
      <label><input type="checkbox" checked={s.pounds} onChange={e=>edit({pounds:e.target.checked})}/> Pounds</label>
      {mode==='Basic'&&<>
        <select aria-label="Armour" value={s.armour} onChange={e=>edit({armour:e.target.value})}>{armour.map(a=><option key={a}>{a}</option>)}</select>
        <label><input type="checkbox" checked={s.significant} onChange={e=>edit({significant:e.target.checked})}/> Significant treasure ({t.treasure}/1600)</label>
      </>}
      {mode==='Weight'&&<label><input type="checkbox" checked={s.simple} onChange={e=>edit({simple:e.target.checked})}/> Count all Gear as 100 coins</label>}
    </div>
    <p>{coins.map(c=>t.money[c]+' '+c).join(' · ')} = {t.gp} gp · {t.hands} hands holding sacks</p>
    {(t.stowed>16||t.equipped>10||!t.speed)&&<p className="danger">{!t.speed?'Overloaded · Unable to move':'Slot capacity exceeded'} — drop or redistribute gear.</p>}
    {error&&<p className="danger" role="alert">{error}</p>}
    {undo&&<button onClick={()=>{if(update({items:[...s.items,options.includes(undo.place)?undo:{...undo,place:'Left behind'}]}))setUndo(undefined)}}>Undo removal of {undo.name}</button>}
    <div className="inventory">
      {group('Equipped')}
      <section><h3>Stowed {meter(t.stowed,16)}</h3>
        {bags.filter(b=>s.bags.includes(b)).map(group)}
        {!s.bags.includes('Backpack')&&<button onClick={()=>update({bags:['Backpack',...s.bags]})}>+ Backpack</button>}
        {next&&<button onClick={()=>update({bags:[...s.bags,next]})}>+ Sack</button>}
      </section>
      {group('Zero slots')}
    </div>
    <details><summary>Left behind · {s.items.filter(i=>i.place==='Left behind').length}</summary>{group('Left behind')}</details>
  </>
}
