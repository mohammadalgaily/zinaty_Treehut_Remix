import {assemble,stageBatch,transition,fresh,route} from '../src/catalog/batch.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const c=JSON.parse(readFileSync('src/catalog/catalog.json'))
let count=0
for(const model of ['HW','SD','OM'])for(const mode of ['I2V','R2V']){
 const products=c.profiles.filter(p=>p.category==='scrub').slice(0,5).map(p=>p.sku)
 const b={...fresh(),products,ideas:['S1','S2','S3'],model,mode}
 const a=assemble(c,b)
 assert.equal(a.ready.length,15)
 assert.equal(a.warnings.length,0)
 assert.equal(assemble(c,{...b,productFirst:true}).ready.length,15)
 assert.equal(assemble(c,{...b,versions:2}).ready.length,30)
 assert.equal(assemble(c,{...b,skip:[a.rows[0].id]}).ready.length,14)
 assert.equal(assemble(c,{...b,rates:{[model]:2}}).cost,2*a.seconds)
 const auto=assemble(c,{...b,ideas:[],strategy:'mix',productFirst:true})
 assert.equal(auto.ready.length,15)
 assert.equal(new Set(auto.ready.slice(0,3).map(r=>r.t.pillar)).size,3)
 const items=stageBatch(c,b,'test')
 assert.equal(items.length,15)
 if(mode==='I2V'){
  assert.equal(transition(transition(transition(items[0],'reject'),'retry'),'approve').status,'planned')
  assert.equal(stageBatch(c,{...b,review:false},'test')[0].status,'planned')
 }else assert.throws(()=>transition(items[0],'approve'))
 for(const t of route(c,b)){
  const row=assemble(c,{...b,products:t.sample,ideas:[t.id]})
  assert.equal(row.ready.length,1,t.key)
  assert.equal(row.ready[0].job.dispatch,false)
  assert.ok(row.ready[0].input.skus.every(k=>t.sample.includes(k)))
  if(t.slots.length>1)assert.equal(assemble(c,{...b,products:t.sample.slice(1),ideas:[t.id]}).ready.length,0)
  count++
 }
}
console.log(count+' templates, both paths, five by three, automatic diversity, exclusions, pricing, variants, incomplete bundles, review and retry passed')

import {readSnapshot} from '../src/catalog/batch.mjs'
const snapshot={batch:fresh(),revision:0,extras:[],items:[],notes:{},brand:''}
assert.deepEqual(readSnapshot(c,JSON.stringify(snapshot)),snapshot)
for(const batch of [{quantity:100},{products:['missing']},{model:'unknown'},{step:6}]){
 assert.throws(()=>readSnapshot(c,JSON.stringify({...snapshot,batch:{...snapshot.batch,...batch}})))
}
console.log('Backup restore checks passed')
