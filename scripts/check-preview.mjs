import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {installStaging} from '../staging.mjs'
import express from 'express'
process.env.TH_STAGING_PROJECT='production-db'
assert.throws(()=>installStaging(express()))
const port='35871',root='http://127.0.0.1:'+port
const child=spawn(process.execPath,['--import','tsx','server.ts'],{stdio:'inherit',env:{...process.env,TH_STAGING_PROJECT:'',TH_LOCAL_ONLY:'1',NODE_ENV:'production',PORT:port}})
try{
 let result
 for(let n=0;n<120&&!result;n++){
  if(child.exitCode!==null)throw Error('staging failed to start')
  try{result=await fetch(root+'/bulk-create')}catch{await wait(500)}
 }
 assert.equal(result.status,200)
 const html=await result.text()
 assert.ok(html.includes('id="root"'))
 for(const p of ['session','admin/status','proxy-video','generate-video','staging/drafts']){
  const r=await fetch(root+'/api/'+p,{headers:{Authorization:'Bearer demo-token'}})
  assert.equal(r.status,503)
  assert.equal((await r.json()).error,'OFFLINE_PREVIEW')
 }
 console.log('Offline preview, project guard and closed API checks passed')
}finally{child.kill()}
