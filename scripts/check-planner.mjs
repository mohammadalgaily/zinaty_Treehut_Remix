import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {plan,matchSlots} from '../src/catalog/planner.mjs'
const c=JSON.parse(readFileSync('src/catalog/catalog.json','utf8'))
assert.equal(c.templates.length,216)
let total=0
for(const t of c.templates){
 for(const skus of [t.sample,matchSlots(c,t)])for(const variant of [0,1]){
  const j=plan(c,{key:t.key,skus,variant,silent:variant===1})
  assert.equal(j.dispatch,false)
  assert.deepEqual(j.products.map(p=>p.sku),skus)
  assert.ok(j.videoPrompt)
  assert.equal(j.mode==='I2V',!!j.imagePrompt)
  total++
 }
}
for(const p of c.profiles)for(const m of ['OM','SD','HW'])for(const r of ['I2V','R2V']){
 assert.ok(c.templates.some(t=>t.model===m&&t.mode===r&&matchSlots(c,t,p.sku)))
}
console.log(total+' plans, all SKU/model/mode combinations covered')
