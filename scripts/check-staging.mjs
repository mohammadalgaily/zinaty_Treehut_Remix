// Local checks only. Never boot the application server or connect to Firebase.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { previewRelease } from '../src/lib/previewRelease.mjs'

if (!process.argv[2]) throw Error('Supply the directory of the extracted TH6.1 release')
const release = resolve(process.argv[2])
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const file = name => resolve(release,name)
const bytes = readFileSync(file('Staging.json'))
const digest = createHash('sha256').update(bytes).digest('hex')
assert.equal(digest,readFileSync('src/lib/release.ts','utf8').match(/TH61_SHA256 = '([a-f0-9]{64})'/)?.[1],'Unrecognized TH6.1 release')
const payload = JSON.parse(bytes)
const inventory = previewRelease(payload)
const jobs = JSON.parse(readFileSync(file('Jobs.json'),'utf8'))
const templates = new Map(payload.templates.map(t=>[t.key,t]))
assert.equal(jobs.length,inventory.routes)
assert.equal(new Set(jobs.map(j=>j.key)).size,inventory.routes)
for(const job of jobs){
  const t = templates.get(job.key)
  assert.ok(t,job.key)
  assert.equal(job.dispatch,false)
  assert.equal(job.status,'REVIEW_ONLY')
  for(const prop of ['seconds','model','mode']) assert.equal(job[prop],t[prop],job.key)
  assert.deepEqual(job.products.map(p=>p.sku),t.sample)
  for(const ref of job.refs){
    const asset=payload.assets[ref.id]
    assert.equal(ref.sha256,asset.sha256)
    assert.equal(ref.file,asset.file)
  }
}
for(const a of Object.values(payload.assets)){
  assert.equal(createHash('sha256').update(readFileSync(file(a.file))).digest('hex'),a.sha256,a.file)
}
console.log('Verified reference package, '+jobs.length+' review jobs and '+inventory.assets+' media hashes.')
for(const args of [['scripts/check-duration.mjs',file('Jobs.json')],['scripts/check-handoffs.mjs'],['scripts/check-release.mjs',file('Staging.json')]]){
  const child=spawnSync(process.execPath,args,{stdio:'inherit'})
  if(child.error)throw child.error
  assert.equal(child.status,0,args[0])
}
console.log('Offline checks passed. Live credentials, tenant access and deployment remain outside this test.')
