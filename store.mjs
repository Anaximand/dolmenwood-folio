import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {modes,validate} from './src/rules.ts'

export function openStore(path){
  const db=new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS rooms(room TEXT PRIMARY KEY,mode TEXT);
    CREATE TABLE IF NOT EXISTS sheets(room TEXT,id TEXT PRIMARY KEY,owner TEXT,label TEXT,rev INTEGER,data TEXT);
    CREATE INDEX IF NOT EXISTS roster ON sheets(room,owner);
  `)
  // These are SDK values supplied by the extension, not independently verified claims.
  function join({room,player,name,role}={}){
    if(![room,player].every(id=>typeof id==='string' && id.trim() && id.length<=256) ||
       typeof name!=='string' || !['GM','PLAYER'].includes(role))return
    const owner='obr:'+player
    db.prepare("INSERT OR IGNORE INTO rooms VALUES (?,'Slots')").run(room)
    const user={room,owner,gm:role==='GM'}
    user.renamed=rename(user,name)
    return user
  }
  function rename(user,name){
    if(typeof name!=='string')return false
    user.label=name.trim().slice(0,100)||'Unnamed player'
    return db.prepare('UPDATE sheets SET label=? WHERE room=? AND owner=? AND label<>?')
      .run(user.label,user.room,user.owner,user.label).changes>0
  }
  function snapshot({room,gm,owner}){
    const rows=db.prepare('SELECT id,rev,owner,label,data FROM sheets WHERE room=? AND (? OR owner=?) ORDER BY rowid').all(room,+gm,owner)
    return {gm,mode:db.prepare('SELECT mode FROM rooms WHERE room=?').get(room).mode,
      sheets:rows.map(row=>({...row,data:JSON.parse(row.data)}))}
  }
  function change({room,gm,owner,label},m){
    if(gm&&m.type==='mode'&&modes.includes(m.mode)){
      db.prepare('UPDATE rooms SET mode=? WHERE room=?').run(m.mode,room)
      return {all:true}
    }
    if(['create','save'].includes(m.type)){
      const error=validate(m.data)
      if(error)return {error}
    }
    if(m.type==='create'){
      const id=randomUUID()
      db.prepare('INSERT INTO sheets VALUES (?,?,?,?,1,?)').run(room,id,owner,label,JSON.stringify(m.data))
      return {created:id,owner}
    }
    if(['save','delete'].includes(m.type)){
      const prev=db.prepare('SELECT owner,rev FROM sheets WHERE room=? AND id=? AND (? OR owner=?)').get(room,m.id,+gm,owner)
      if(!prev||prev.rev!==m.rev)return {error:'Sheet changed or unavailable. Reload or save a copy.'}
      if(m.type==='save')db.prepare('UPDATE sheets SET rev=rev+1,data=? WHERE id=?').run(JSON.stringify(m.data),m.id)
      else db.prepare('DELETE FROM sheets WHERE id=?').run(m.id)
      return {owner:prev.owner}
    }
    return {error:'Action unavailable'}
  }
  return {join,rename,snapshot,change,close:()=>db.close()}
}
