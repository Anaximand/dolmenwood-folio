import {useState,type DragEvent} from 'react'
import {itemSummary,moveItem} from './gear.ts'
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
  const [undo,setUndo]=useState<{item:Item,index:number}>()
  const [editing,setEditing]=useState<string>()
  const [moving,setMoving]=useState<string>()
  const [drag,setDrag]=useState<string>()
  const [marker,setMarker]=useState<{place:Place,target?:string,after:boolean}>()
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
  function openEditor(id:string){
    setMoving(undefined)
    setEditing(id)
    requestAnimationFrame(()=>document.getElementById('item-'+id)?.focus())
  }
  function finish(id:string){
    setEditing(undefined)
    requestAnimationFrame(()=>document.getElementById('view-'+id)?.focus())
  }
  function remove(item:Item){
    if(update({items:s.items.filter(x=>x!==item)})){
      setUndo({item,index:s.items.indexOf(item)})
      if(editing===item.id)setEditing(undefined)
      setMoving(undefined)
    }
  }
  function restore(){
    if(!undo)return
    const {item,index}=undo
    const items=s.items.slice()
    items.splice(index,0,options.includes(item.place)?item:{...item,place:'Left behind'})
    if(update({items}))setUndo(undefined)
  }
  function dropPoint(e:DragEvent<HTMLElement>,place:Place){
    const row=(e.target as Element).closest<HTMLElement>('[data-item]')
    const bounds=row?.getBoundingClientRect()
    return {place,target:row?.dataset.item,after:!!bounds&&e.clientY>bounds.top+bounds.height/2}
  }
  function endDrag(){
    setDrag(undefined)
    setMarker(undefined)
  }
  function add(place:Place,category:Item['category']='Gear'){
    const taken=new Set(s.items.map(i=>i.id))
    if(undo)taken.add(undo.item.id)
    let next=0
    while(taken.has(next.toString(36)))next++
    const id=next.toString(36)
    if(update({items:[...s.items,{id,name:category==='Gear'?'':category,place,category,qty:1,weight:0,slots:1,bundle:1,notes:''}]}))
      openEditor(id)
  }
  function meter(n:number,cap:number){
    return <span className={n>cap?'danger':'meter'}>{n}/{cap} <progress value={n} max={cap}/></span>
  }
  function row(i:Item,index:number,groupItems:Item[]){
    const {count,load}=itemSummary(i,mode,s.pounds)
    const active=editing===i.id
    const arrows=moving===i.id
    function step(delta:number){
      const target=groupItems[index+delta]
      if(target)update({items:moveItem(s.items,i.id,i.place,target.id,delta>0)})
    }
    const grip=<button type="button" className="gear-icon handle" draggable
      title="Drag to move or click for arrows" aria-label={'Reorder '+count} aria-expanded={arrows}
      onClick={()=>setMoving(arrows?undefined:i.id)}
      onKeyDown={e=>{
        if(e.key==='ArrowUp'||e.key==='ArrowDown'){
          e.preventDefault()
          step(e.key==='ArrowUp'?-1:1)
        }
      }}
      onDragStart={e=>{
        e.dataTransfer.effectAllowed='move'
        e.dataTransfer.setData('application/x-folio-item',i.id)
        setDrag(i.id)
      }} onDragEnd={endDrag}>
      <svg aria-hidden="true" viewBox="0 0 16 20" fill="currentColor">
        <circle cx="5" cy="4" r="1.6"/><circle cx="11" cy="4" r="1.6"/>
        <circle cx="5" cy="10" r="1.6"/><circle cx="11" cy="10" r="1.6"/>
        <circle cx="5" cy="16" r="1.6"/><circle cx="11" cy="16" r="1.6"/>
      </svg>
    </button>
    const trash=<button type="button" className="gear-icon trash" title="Delete item" aria-label={'Delete '+count} onClick={()=>remove(i)}>
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 5h14M7 5V2.5h6V5M5 5l1 12h8l1-12M8.5 8v6m3-6v6"/>
      </svg>
    </button>
    const currency=coins.some(c=>c===i.category)
    const field=(k:'qty'|'weight'|'bundle'|'slots',label:string)=>
      <label>{label}<NumberBox label={label+' · '+i.name} min={k==='qty'||k==='bundle'?1:0}
        value={k==='weight'?i.weight/unit:i[k]} decimal={k==='weight'}
        on={v=>change(i.id,{[k]:k==='weight'?v*unit:v})}/></label>
    const mark=marker?.target===i.id&&drag!==i.id?(marker.after?'drop-after':'drop-before'):''
    return <article key={i.id} data-item={i.id} className={'gear-row '+mark} onKeyDown={e=>{
      if(e.key==='Escape'){
        setMoving(undefined)
        if(active)finish(i.id)
      }
      if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();add(i.place)}
    }}>
      <div className="gear-line">
        {grip}
        {arrows&&<>
          <button type="button" className="gear-icon" disabled={index===0} aria-label="Move up" onClick={()=>step(-1)}>↑</button>
          <button type="button" className="gear-icon" disabled={index===groupItems.length-1} aria-label="Move down" onClick={()=>step(1)}>↓</button>
        </>}
        {active?<input id={'item-'+i.id} className="grow" aria-label="Item name" placeholder="Item name" value={i.name} onChange={e=>change(i.id,{name:e.target.value})}/>:
          <button type="button" id={'view-'+i.id} className="gear-text" title={[count,load,i.notes].filter(Boolean).join(' · ')}
            onClick={()=>openEditor(i.id)}>
            <span>{count}</span>{load&&<small>{load}</small>}
          </button>}
        {trash}
      </div>
      {active&&<>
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
      <button type="button" className="gear-done" onClick={()=>finish(i.id)}>Done</button>
      </>}
    </article>
  }
  function group(p:Place){
    const bag=s.bags.includes(p), dropped=s.dropped.includes(p)
    const items=s.items.filter(i=>i.place===p)
    const append=marker?.place===p&&marker.target===undefined
    return <section className={(dropped?'dropped ':'')+(append?'drop-zone':'')} key={p}
      onDragOver={e=>{
        if(drag===undefined)return
        e.preventDefault()
        e.dataTransfer.dropEffect='move'
        setMarker(dropPoint(e,p))
      }}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setMarker(undefined)}}
      onDrop={e=>{
        if(drag===undefined)return
        e.preventDefault()
        const {target,after}=dropPoint(e,p)
        const items=moveItem(s.items,drag,p,target,after)
        if(items!==s.items)update({items})
        setMoving(undefined)
        endDrag()
      }}>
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
    {undo&&<button onClick={restore}>Undo removal of {undo.item.name||'item'}</button>}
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
