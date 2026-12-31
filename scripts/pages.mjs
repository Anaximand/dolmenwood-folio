import {readFileSync,writeFileSync} from 'node:fs'

export function pagesManifest(manifest,site){
  const root=new URL(site.replace(/\/+$/,'')+'/')
  const icon=new URL('icon.svg',root).href
  return {...manifest,icon,
    description:'Dolmenwood character sheets, inventory and travel. Sheets are stored in shared room metadata.',
    action:{...manifest.action,icon,popover:root.href}}
}

if(import.meta.main){
  const manifest=JSON.parse(readFileSync('public/manifest.json','utf8'))
  if(!process.env.PAGES_URL)throw Error('Set PAGES_URL to the complete GitHub Pages site URL')
  writeFileSync('dist/manifest.json',JSON.stringify(pagesManifest(manifest,process.env.PAGES_URL),null,2))
}
