import {createEngine,installRender} from '../render.mjs'
import express from 'express'
import {assemble,fresh,selectPrimary,pair,compareRoute,suggest} from '../src/catalog/batch.mjs'
import {readFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
const c=JSON.parse(readFileSync('src/catalog/catalog.json'))
const [p,q]=c.profiles.filter(x=>x.category==='scrub').map(x=>x.sku)
for(const productFirst of [true,false]){
 const ids=productFirst?[p,q]:['S1','S2'],others=productFirst?['S1','S2']:[p,q]
 let b=selectPrimary({...fresh(),productFirst},ids)
 assert(b.locked)
 b=pair(pair(b,ids[0],others),ids[1],[others[1]])
 assert.equal(assemble(c,b).ready.length,3)
 assert(compareRoute(c,b,{model:'OM'}).ok)
 assert(!compareRoute({...c,templates:c.templates.filter(t=>t.model!=='OM'||t.id!=='S1')},b,{model:'OM'}).ok)
 if(productFirst)assert.equal(assemble(c,suggest(c,b)).ready.length,6)
}
const app=express();installRender(app)
const server=app.listen(0,'127.0.0.1')
await new Promise(resolve=>server.once('listening',resolve))
try{
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/th6/render',{method:'POST'})
 assert.equal(response.status,403)
}finally{server.close()}
const dir=process.env.TH_ASSETS||'../outputs/TreeHut-TH6/'
if(!existsSync(dir+'media'))throw Error('Set TH_ASSETS to TH6 directory with trailing slash')
for(const r of Object.values(c.assets))assert.equal(createHash('sha256').update(readFileSync(dir+r.file)).digest('hex'),r.sha256)
const from=r=>'data:'+(r.file.endsWith('mp4')?'video/mp4':r.file.endsWith('png')?'image/png':'image/jpeg')+';base64,'+readFileSync(dir+r.file).toString('base64')
for(const model of ['HW','OM','SD'])for(const mode of ['I2V','R2V']){
 const {input,job}=assemble(c,{...fresh(),model,mode,ideas:['S1'],products:[p]}).ready[0]
 const refs=job.refs.map(from),first=refs[0],approved=job.refs[0].sha256
 let post,endpoint
 const mock=async(url,init)=>{
  let response
  if(init.body){
   endpoint=url;post=JSON.parse(init.body)
   response=url.includes('googleapis')?post.system_instruction?{steps:[{type:'model_output',content:[{type:'text',text:'KEEP'}]}]}:post.store===false?{steps:[{type:'model_output',content:[{type:'image',mime_type:'image/jpeg',data:first.split(',')[1]}]}]}:{id:'abc123',status:'in_progress'}:{request_id:'abc123'}
  }else response=model==='OM'?{steps:[{type:'model_output',content:[{type:'video',mime_type:'video/mp4',data:'abcd'}]}]}:url.endsWith('/status')?{status:'COMPLETED'}:{video:{url:'https://example.org/out.mp4'}}
  return Response.json(response)
 }
 const engine=createEngine({FAL_KEY:'mock',GEMINI_API_KEY:'mock'},mock)
 const send=(action,options={})=>engine({action,input,attempt:randomUUID(),rights:true,confirmed:true,...options},'owner')
 assert.equal((await send('agent')).note,'KEEP')
 const media=mode==='I2V'?[first]:refs
 if(mode==='I2V'){
  assert((await send('still',{media:refs})).url)
  await assert.rejects(send('video',{media}),/REFERENCE_HASH/)
 }else await assert.rejects(send('video',{media:refs.map((v,i)=>i?v:v.slice(0,-8))}),/REFERENCE_HASH/)
 await assert.rejects(send('video',{media,approved,rights:false}),/VERIFY_RIGHTS/)
 const opts={media,approved,attempt:randomUUID()}
 const {task}=await send('video',opts)
 assert.equal(task,'abc123')
 if(model==='HW'){
  assert.equal(post.resolution,'480p')
  assert.equal(post.duration,job.seconds)
  assert(mode==='I2V'?post.start_image_url===first:post.reference_image_urls[0]===first)
 }
 console.log(model,mode,endpoint)
 await assert.rejects(send('video',opts),/DUPLICATE/)
 assert((await send('poll',{task})).url)
}
console.log('118 verified files, 6 mocked routes, approval, auth and selection checks passed')
