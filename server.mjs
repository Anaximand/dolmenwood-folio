import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {mkdirSync} from 'node:fs'
import {WebSocketServer} from 'ws'
import {openStore} from './store.mjs'

mkdirSync('data',{recursive:true})
const store=openStore('data/folio.sqlite')
const mime={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml'}
const http=createServer(async(req,res)=>{
  try{
    const url=req.url.split('?')[0]
    const path=url==='/'?'/index.html':url
    if(!/^\/(?:index\.html|manifest\.json|icon\.svg|assets\/[\w.-]+)$/.test(path))throw Error()
    const bytes=await readFile('dist'+path)
    res.writeHead(200,{'Content-Type':mime[path.split('.').pop()]||'application/octet-stream',
      'Access-Control-Allow-Origin':'*','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; img-src 'self' https:; style-src 'self' 'unsafe-inline'; connect-src 'self' wss: ws:; base-uri 'none'"})
    res.end(bytes)
  }catch{res.writeHead(404).end()}
})
const hub=new WebSocketServer({server:http,path:'/sync',maxPayload:512*1024})
hub.on('connection',client=>{
  client.on('error',()=>client.terminate())
  client.alive=true
  client.on('pong',()=>client.alive=true)
  const send=msg=>client.send(JSON.stringify(msg))
  function publish(result,ack){
    for(const peer of hub.clients){
      const p=peer.user
      if(peer.readyState!==1||p?.room!==client.user.room||!(p.gm||result.all||result.owner===p.owner))continue
      const msg=store.snapshot(p)
      if(peer===client){ msg.ack=ack; msg.created=result.created }
      peer.send(JSON.stringify(msg))
    }
  }
  client.on('message',raw=>{
    try{
      const m=JSON.parse(raw.toString())
      if(!client.user){
        client.user=store.join(m??{})
        if(!client.user)return client.close(4001,'Invalid Owlbear identity')
        if(!client.user.renamed)return send(store.snapshot(client.user))
      }else if(m.type==='rename'){
        if(!store.rename(client.user,m.name))return
      }else{
        const result=store.change(client.user,m)
        if(result.error)return send(result)
        publish(result,m.type)
        return
      }
      publish({owner:client.user.owner})
    }catch{send({error:'Request failed. Check sheet data and server storage.'})}
  })
})
setInterval(()=>{
  for(const c of hub.clients){
    if(!c.alive)return c.terminate()
    c.alive=false
    c.ping()
  }
},25000).unref()
http.listen(Number(process.env.PORT||3000),'0.0.0.0')
