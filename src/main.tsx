import {useEffect,useReducer,useState} from 'react'
import {createRoot} from 'react-dom/client'
import OBR from '@owlbear-rodeo/sdk'
import {blank,modes,validate,type Sheet} from './rules.ts'
import {Character} from './sheet.tsx'
import {connect,type Identity} from './sync.ts'
import './theme.css'

const pages=import.meta.env.MODE==='pages'
const background=pages&&location.pathname.endsWith('/background.html')
function download(data:Sheet){
  const link=document.createElement('a')
  link.download=(data.name||'sheet')+'.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
function App({identity}:{identity:Identity}){
  const [error,setError]=useState('')
  const [sync,setSync]=useState<ReturnType<typeof connect>>()
  const [,refresh]=useReducer(x=>x+1,0)
  const [remove,setRemove]=useState('')
  const [cleanup,confirmCleanup]=useState(false)
  const [dark,toggle]=useState(()=>matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(()=>{
    const session=connect(identity,refresh,()=>{
      setSync(undefined)
      setError('Could not read the Owlbear room or player. Reopen the extension.')
    },pages?OBR:undefined)
    setSync(session)
    return session.stop
  },[identity.room,identity.player,identity.role])
  useEffect(()=>sync?.rename(identity.name),[sync,identity.name])
  useEffect(()=>{
    if(!OBR.isAvailable)return
    OBR.theme.getTheme().then(t=>toggle(t.mode==='DARK'))
    return OBR.theme.onChange(t=>toggle(t.mode==='DARK'))
  },[])
  if(background)return null
  const r=sync?.roster, entry=sync?.sheet
  const locked=sync?.dirty||sync?.busy
  function create(data:Sheet){
    const reason=validate(data)
    if(reason){setError(reason);return}
    setError('');sync?.send({type:'create',data})
  }
  return <div className={dark?'page dark':'page'}>
    <div className="line wrap toolbar">
      <img src={import.meta.env.BASE_URL+'icon.svg'} width="32" alt=""/><strong className="grow">Dolmenwood Folio</strong>
      {sync&&<small role="status">{sync.status}</small>}
      <button onClick={()=>toggle(!dark)}>{dark?'Light':'Dark'}</button>
      {OBR.isAvailable&&<button onClick={async()=>{
        const wide=((await OBR.action.getWidth())??960)<900
        await OBR.action.setWidth(wide?960:560)
        await OBR.action.setHeight(wide?700:580)
      }}>Resize</button>}
      <small>{identity.name} · {identity.role==='GM'?'GM':'Player'}</small>
    </div>
    {pages&&r&&<small role="status">{sync?.backup} · {r.sheets.length} on this device</small>}
    {sync?.error&&!r&&<p role="alert" className="danger">{sync.error}</p>}
    {error&&<p role="alert" className="danger">{error}</p>}
    {sync&&r&&<>
      {!!r.legacyCount&&<small> · {r.legacyCount} old room copies remain shared.</small>}
      {!!r.unreadable&&<p role="alert" className="danger">Unable to read {r.unreadable} saved sheet(s). Their data is unchanged.</p>}
      {sync.error&&<section role="alert">
        <p className="danger">{sync.error}</p>
        <button disabled={sync.busy} onClick={sync.discard}>Reload saved version</button>
        {entry&&<><button disabled={sync.busy} onClick={()=>create({...entry.data,name:entry.data.name+' copy'})}>Keep as my copy</button>
          <button onClick={()=>download(entry.data)}>Export draft</button></>}
      </section>}
      <div className="line wrap">
        <select className="grow" aria-label="Character" value={entry?.id??''} disabled={locked} onChange={e=>{sync.select(e.target.value);setRemove('')}}>
          {!r.sheets.length&&<option>No characters yet</option>}
          {[...new Set(r.sheets.map(e=>e.owner))].map(owner=>{
            const group=r.sheets.filter(e=>e.owner===owner)
            return <optgroup key={owner} label={group[0].label}>{group.map(e=><option key={e.id} value={e.id}>
              {r.gm?e.label+' · ':''}{e.data.name||'Unnamed'}</option>)}</optgroup>
          })}
        </select>
        <button disabled={locked} className="primary" onClick={()=>create(blank())}>+ Character</button>
        <small>{r.mode}</small>
      </div>
      <details>
        <summary>Manage sheets{r.gm?' & room':''}</summary>
        {pages&&<p>Sheets save in this browser. Sync uses unencrypted room broadcasts. Rejoin with the same Owlbear ID while your GM is online to recover backups. Export important sheets before clearing site data.</p>}
        {r.gm&&!!r.legacyCount&&<section>
          <p>Old room copies have been imported on this device. After players have synced and exported backups, remove those shared copies to free room space.</p>
          {cleanup?<><button disabled={locked} onClick={()=>{sync.send({type:'cleanup'});confirmCleanup(false)}}>Remove {r.legacyCount} old room copies</button>
            <button onClick={()=>confirmCleanup(false)}>Cancel</button></>:<button disabled={locked} onClick={()=>confirmCleanup(true)}>Free legacy room storage</button>}
        </section>}
        <div className="line wrap">
          {entry&&<>
            <button disabled={locked} onClick={()=>create({...entry.data,name:entry.data.name+' copy'})}>Duplicate to my sheets</button>
            <button onClick={()=>download(entry.data)}>Export JSON</button>
            {remove===entry.id?<><button disabled={locked} className="danger" onClick={()=>{sync.send({type:'delete',id:entry.id,rev:entry.rev});setRemove('')}}>Delete {entry.data.name} permanently</button>
              <button onClick={()=>setRemove('')}>Cancel</button></>:<button disabled={locked} onClick={()=>setRemove(entry.id)}>Delete</button>}
          </>}
          <label>Import JSON<input type="file" accept=".json" disabled={locked} onChange={async e=>{
            const f=e.target.files?.[0]
            e.target.value=''
            if(!f)return
            try{
              if(f.size>1000000)throw Error()
              const data=JSON.parse(await f.text())
              if(sync.dirty||sync.busy){setError('Finish saving before importing.');return}
              create(data)
            }catch{setError('Select a valid folio JSON file under 1 MB.')}
          }}/></label>
        </div>
        {r.gm&&<div className="line wrap">
          <label>Room encumbrance<select disabled={locked} value={r.mode} onChange={e=>sync.send({type:'mode',mode:e.target.value})}>
            {modes.map(m=><option key={m}>{m}</option>)}</select></label>
        </div>}
      </details>
      {entry?<div inert={sync.switching}><Character key={entry.id} s={entry.data} mode={r.mode} edit={sync.edit}/></div>:<h2>Create a character to begin</h2>}
    </>}
  </div>
}
const root=createRoot(document.getElementById('root')!)
function render(identity:Identity){
  // Remount on an identity or role change to clear the old roster and socket.
  const key=JSON.stringify([identity.room,identity.player,identity.role])
  root.render(<App key={key} identity={identity}/>)
}
if(OBR.isAvailable)OBR.onReady(async()=>{
  const room=OBR.room.id
  let updated=false
  OBR.player.onChange(({id,name,role})=>{
    updated=true
    render({room,player:id,name,role})
  })
  const [name,role]=await Promise.all([OBR.player.getName(),OBR.player.getRole()])
  if(!updated)render({room,player:OBR.player.id,name,role})
})
else if(!pages&&['localhost','127.0.0.1','[::1]'].includes(location.hostname))
  render({room:'local-preview',player:'standalone',name:'Local preview',role:'GM'})
else root.render(<p>Open Dolmenwood Folio from your Owlbear Rodeo room.</p>)
