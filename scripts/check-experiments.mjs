import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {plan} from '../src/catalog/planner.mjs'
import {compile} from '../src/catalog/runtime.mjs'
import {quote,filename,optionsFor,versions} from '../src/catalog/trials.mjs'
import {fresh,assemble,stageBatch} from '../src/catalog/batch.mjs'
import {createEngine} from '../render.mjs'
const c=JSON.parse(readFileSync('src/catalog/catalog.json'))
const sku='075371002687'
let unchanged=0,tests=0
for(const t of c.templates){
 const skus=t.sample
 for(const variant of [0,1]){
  const original=compile(t,skus.map(k=>c.profiles.find(p=>p.sku===k)),c.assets,{variant,silent:false})
  const current=plan(c,{key:t.key,skus,variant})
  for(const k of Object.keys(original))assert.deepEqual(current[k],original[k])
  unchanged++
 }
 for(const trial of Object.keys(versions)){
  if(optionsFor(t,[sku]).includes(trial))continue
  assert.throws(()=>plan(c,{key:t.key,skus,trial}))
 }
}
const engine=createEngine({FAL_KEY:'mock'},async(url,init)=>{
 const body=JSON.parse(init.body)
 assert.equal(url,'https://queue.fal.run/alibaba/happy-wan/reference-to-video')
 assert.equal(body.duration,body.prompt.includes('12 seconds')?12:6)
 assert.equal(body.resolution,'480p')
 assert.equal(body.reference_image_urls.length,2)
 assert.equal(body.reference_video_urls?.length||0,body.prompt.includes('Video 1')?1:0)
 return Response.json({request_id:'mock-1234'})
})
for(const trial of Object.keys(versions))for(const variant of [0,1])for(const silent of [true,false]){
 const id=['lid2','clean'].includes(trial)?'C1':trial==='rinse'?'S1':'S2'
 const b={...fresh(),products:[sku],ideas:[id],versions:2,silent}
 const row=assemble(c,b).ready[variant]
 const {input}=stageBatch(c,{...b,overrides:{[row.id]:{trial}}},'audit')[variant]
 const job=plan(c,input)
 assert.equal(job.trial,trial)
 assert.equal(job.seconds,trial==='rinse'?12:6)
 if(trial==='clean')assert(!/softbox/i.test(job.videoPrompt))
 assert(!/[{}]|undefined/.test(job.videoPrompt))
 assert(!filename('../a:b',job,'x').includes('/'))
 assert.equal(job.request.parameters.audio,!silent)
 const donor=['scoop','bounded','edge'].includes(trial)
 assert.equal(quote(job,1).units,donor?8.083333:job.seconds)
 if(trial==='scoop'){
  const control=plan(c,{...input,trial:'stills'})
  assert.equal(job.videoPrompt.replace(/Video 1 — .*?Keep target identity\. /,''),control.videoPrompt)
 }
 const other=c.profiles.find(p=>p.category==='scrub'&&p.sku!==sku)
 assert.throws(()=>plan(c,{...input,skus:[other.sku]}),/INCOMPATIBLE_TRIAL/)
 const media=job.refs.map(r=>'data:'+(r.file.endsWith('.mp4')?'video/mp4':'image/jpeg')+';base64,'+readFileSync('../outputs/TreeHut-TH6/'+r.file).toString('base64'))
 const body={action:'video',attempt:crypto.randomUUID(),input,media,confirmed:true,rights:true,note:'KEEP'}
 await assert.rejects(engine({...body,action:'agent'},'test'),/USE_TEMPLATE_ONLY/)
 await assert.rejects(engine({...body,note:'changed'},'test'),/USE_TEMPLATE_ONLY/)
 assert.equal((await engine(body,'test')).task,'mock-1234')
 tests++
}
console.log({unchanged,tests})

const bytes=Buffer.alloc(72);bytes.write('ftyp',4)
const poll={action:'poll',task:'test-1234',input:{key:'TH6_S2_HW_R2V',skus:[sku],trial:'scoop'},archive:true}
for(const host of ['v3b.fal.media','example.com']){
 const engine=createEngine({FAL_KEY:'mock'},async(url,options)=>{
  if(url.endsWith('/status'))return Response.json({status:'COMPLETED'})
  if(url.includes('queue.fal.run'))return Response.json({video:{url:'https://'+host+'/a.mp4'}})
  assert.equal(host,'v3b.fal.media')
  assert.equal(options.headers,undefined)
  assert.equal(options.redirect,'error')
  return new Response(bytes)
 })
 if(host==='example.com')await assert.rejects(engine(poll,'test'),/INVALID_RESULT/)
 else assert.equal((await engine(poll,'test')).url,'data:video/mp4;base64,'+bytes.toString('base64'))
}
console.log('Archive fallback and origin rules passed')

import {trialLabels,activeTrials} from '../src/catalog/trials.mjs'
import {matches} from '../src/catalog/library.mjs'
for(const [q,id] of [['S1.1','S1'],['S2.3','S2'],['C1.3','C1'],['S2.1','S2'],['S2.2','S2'],['C1.2','C1'],['S٢.١','S2']]){
 assert.deepEqual(c.templates.filter(t=>matches(q,t,trialLabels(t))).map(t=>t.key),['TH6_'+id+'_HW_R2V'])
}
for(const t of c.templates)assert(!activeTrials(t).includes('stills'))
