import {useState} from 'react'
import {abilities,armour,modifier,totals,type Sheet,type Mode} from './rules.ts'
import {Inventory,NumberBox} from './inventory.tsx'
const signed=(n:number)=>n>0?'+'+n:String(n)
const tabs=['Overview','Combat','Inventory','Abilities & magic','Notes']
export function Character({s,mode,edit}:{s:Sheet,mode:Mode,edit:(patch:Partial<Sheet>)=>void}){
  const [tab,go]=useState(0)
  const t=totals(s,mode)
  function field(k:keyof Sheet,label:string=String(k),large=false){
    const value=s[k]
    const change=(v:string|number)=>edit({[k]:v})
    return <label key={k}>{label}
      {typeof value==='number'?<NumberBox label={label} value={value} on={change}/>:
        large?<textarea value={String(value)} onChange={e=>change(e.target.value)}/>:
          <input value={String(value)} onChange={e=>change(e.target.value)}/>}
    </label>
  }
  return <>
    <header>
      <div className="line wrap">
        <h1 className="grow">{s.name||'Unnamed'}</h1>
        <div className="health">{field('hp','HP')}{field('maxHp','Max')}</div>
        <div>AC<b>{t.ac}</b></div><div>Speed<b>{t.speed}</b></div><div>Travel/day<b>{t.travel}</b></div>
      </div>
      <nav>{tabs.map((label,i)=><button key={label} aria-pressed={tab===i} onClick={()=>go(i)}>{label}</button>)}</nav>
    </header>
    {tab===0&&<>
      <h2>Identity</h2>
      <div className="line">
        {/^https:\/\//.test(s.portrait)&&<img className="portrait" src={s.portrait} referrerPolicy="no-referrer" alt="Portrait"/>}
        <div className="grid grow">{field('name','Name')}{field('kindred','Kindred')}{field('profession','Class')}
          {field('level','Level')}{field('alignment','Alignment')}{field('xp','Experience')}{field('portrait','Portrait URL (HTTPS)')}</div>
      </div>
      <h2>Abilities</h2>
      <div className="scores">{abilities.map(a=><section key={a}>
        <strong>{a} <em>{signed(modifier(s[a]))}</em></strong>
        <NumberBox label={a} value={s[a]} min={3} max={18} on={v=>edit({[a]:v})}/>
        <label><input type="checkbox" checked={s.primes.includes(a)} onChange={e=>edit({primes:e.target.checked?[...s.primes,a]:s.primes.filter(p=>p!==a)})}/> Prime</label>
      </section>)}</div>
      <p>XP adjustment {signed(t.xp)}% · Extra languages {t.languages} · HP per level {signed(modifier(s.CON))} through level 10 (minimum gain 1)</p>
      <h2>Movement</h2>
      <div className="line wrap">{field('speedBonus','Speed adjustment')}
        <strong>{t.limiting} {t.base} · {t.speed}′/round · Explore {t.exploration}′/turn · {t.travel} travel points/day</strong></div>
      <small>Speed uses the room’s {mode} rules plus the adjustment. Exploration is triple Speed and travel points are Speed ÷ 5.</small>
    </>}
    {tab===1&&<>
      <h2>Defence</h2>
      <div className="grid">
        <label>Armour bulk<select value={s.armour} onChange={e=>edit({armour:e.target.value})}>{armour.map(a=><option key={a}>{a}</option>)}</select></label>
        {field('baseAC','Armour AC')}{field('shield','Shield bonus')}{field('acBonus','Other AC')}{field('resistance','Other magic resistance')}
      </div>
      <p>AC {t.ac} = armour + shield + DEX ({signed(modifier(s.DEX))}) + other · Magic resistance {signed(t.mr)} = WIS + other</p>
      <h2>Saving throws</h2>
      <div className="grid">{(['Doom','Ray','Hold','Blast','Spell'] as const).map(k=>field(k))}</div>
      <h2>Attacks</h2>
      <div className="grid">{field('attack','Class attack')}{field('melee','Other melee')}{field('missile','Other missile')}{field('damage','Other melee damage')}</div>
      <p>Melee {signed(t.melee)} · Melee damage {signed(t.damage)} · Missile {signed(t.missile)}</p>
      <p>Attacks use class attack plus STR for melee or DEX for missiles, plus other bonuses. Melee damage uses STR and the damage bonus.</p>
      {field('weapons','Weapons, damage dice and ranges',true)}
    </>}
    {tab===2&&<Inventory s={s} edit={edit} mode={mode}/>}
    {tab===3&&<>{field('skills','Skills & targets',true)}{field('traits','Kindred & class traits',true)}
      {field('magic','Spells & glamours',true)}{field('prepared','Memorized spells, slots & uses remaining',true)}</>}
    {tab===4&&<>{field('languages','Languages',true)}{field('story','Background & relationships',true)}{field('notes','Journal',true)}</>}
  </>
}
