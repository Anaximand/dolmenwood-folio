import {copyFileSync,readFileSync,writeFileSync} from 'node:fs'

export function pagesManifest(manifest,site){
  const root=new URL(site.replace(/\/+$/,'')+'/')
  const icon=new URL('icon.svg',root).href
  return {...manifest,icon,background_url:new URL('background.html',root).href,
    action:{...manifest.action,icon,popover:root.href}}
}

if(import.meta.main){
  const manifest=JSON.parse(readFileSync('public/manifest.json','utf8'))
  if(!process.env.PAGES_URL)throw Error('Set PAGES_URL to the complete GitHub Pages site URL')
  copyFileSync('dist/index.html','dist/background.html')
  writeFileSync('dist/manifest.json',JSON.stringify(pagesManifest(manifest,process.env.PAGES_URL),null,2))
}
