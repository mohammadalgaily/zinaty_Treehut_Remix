// Produce a fully offline preview. No Firebase, credentials or provider calls.
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
const require=createRequire(import.meta.url)
const {build}=createRequire(require.resolve('vite'))('esbuild')
const fixture=fs.readFileSync(process.argv[2])
const sha=createHash('sha256').update(fixture).digest('hex')
if(!fs.readFileSync('src/lib/release.ts','utf8').includes(sha))throw Error('Expected original TH6.1 fixture')
const js=await build({stdin:{contents:`
import React from 'react'
import {createRoot} from 'react-dom/client'
import Updates from './src/components/Updates'
function example(){
 const bytes=Uint8Array.from(atob(document.getElementById('fixture').textContent), c=>c.charCodeAt(0))
 const input=document.querySelector('input[type=file]')
 const drop=new DataTransfer()
 drop.items.add(new File([bytes],'Staging.json',{type:'application/json'}))
 input.files=drop.files
 input.dispatchEvent(new Event('change',{bubbles:true}))
}
createRoot(document.getElementById('root')).render(<><header className="flex flex-wrap justify-between items-center gap-3 mb-6"><div><b dir="ltr">Treehutshea</b><p>تجربة محلية مستقلة عن قاعدة البيانات</p></div><button onClick={example} className="rounded-lg px-5 py-3 bg-emerald-800 text-white">فحص حزمة TH6.1 المرفقة</button></header><Updates/></>)
`,resolveDir:process.cwd(),loader:'tsx'},write:false,bundle:true,minify:true,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})
const css=fs.readdirSync('dist/assets').filter(s=>s.endsWith('.css')).map(f=>fs.readFileSync(path.join('dist/assets',f),'utf8')).join('\n').replace(/@import"[^"]+";/g,'')
const html=`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'"><title>Treehutshea • تحديثات التطبيق</title><style>${css}body{font-family:Tahoma,Arial,sans-serif;background:#f4f7f6;color:#162f29}main{max-width:860px;margin:6vh auto;padding:16px}button{cursor:pointer}</style><main id="root"></main><script id="fixture" type="application/octet-stream">${fixture.toString('base64')}</script><script>${js.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></html>`
fs.writeFileSync(process.argv[3],html,'utf8')
console.log('Local preview built',html.length)
