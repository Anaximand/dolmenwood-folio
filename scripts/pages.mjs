import {readFileSync,writeFileSync} from 'node:fs'

export function pagesManifest(manifest,site){
  const root=new URL(site.replace(/\/+$/,'')+'/')
  const icon=new URL('icon.svg',root).href
  return {...manifest,name:'Dolmenwood Folio (test)',icon,
    description:'Test sheets stored in shared Owlbear room metadata. Use sample data only.',
    action:{...manifest.action,icon,popover:root.href}}
}

if(import.meta.main){
  const manifest=JSON.parse(readFileSync('public/manifest.json','utf8'))
  if(!process.env.PAGES_URL)throw Error('Set PAGES_URL to the complete GitHub Pages site URL')
  writeFileSync('dist/manifest.json',JSON.stringify(pagesManifest(manifest,process.env.PAGES_URL),null,2))
}
