import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {matches,restriction} from '../src/catalog/library.mjs'
import {fresh,route,assemble,selectPrimary,pair,reason,suggest,stageBatch,reviewPlan} from '../src/catalog/batch.mjs'
import {choices} from '../src/catalog/planner.mjs'
import {createEngine} from '../render.mjs'
const c=JSON.parse(readFileSync('src/catalog/catalog.json'))
const sku='075371002687'
const test=createEngine({GEMINI_API_KEY:'mock',FAL_KEY:'mock'},async()=>{throw Error('UNEXPECTED_PROVIDER_CALL')})
const reject=async input=>{
 for(const action of ['agent','still','video']){
  await assert.rejects(test({action,input,confirmed:true,rights:true,attempt:'fake-request'},'qa'),/SOURCE_BLOCKED/)
 }
}
let locked=0,manual=0,combinations=0,compiled=0,held=0
for(const model of ['HW','OM','SD'])for(const mode of ['R2V','I2V']){
 const b={...fresh(),model,mode},lib=route(c,b)
 const search=q=>lib.filter(t=>matches(q,t)).map(t=>t.id)
 assert.equal(lib.length,36)
 for(const query of ['C1','c١','الغطاء يرد','the lid answers','TH6_C1_'+model+'_'+mode])assert.deepEqual(search(query),['C1'])
 assert.equal(search('مقشر').length,7)
 assert.equal(search('مجموعة').length,11)
 assert.equal(search('TH6_C1_'+(model==='OM'?'HW':'OM')+'_'+mode).length,0)
 assert.equal(c.profiles.filter(p=>matches('فراولة',p)).length,1)
 for(const t of lib){
  assert.deepEqual(search(t.key),[t.id])
  const frozen=['S5','O3','F1'].includes(t.id)
  assert.equal(!!restriction(t),frozen)
  const batch=pair(selectPrimary(b,[t.id]),t.id,t.sample)
  if(frozen){
   assert.throws(()=>stageBatch(c,batch,'test'),/SOURCE_BLOCKED/)
   await reject({key:t.key,skus:t.sample})
   locked++
  }
  const allowed=c.profiles.filter(p=>!reason(c,t,p)).map(p=>p.sku)
  assert.equal(allowed.length===0,frozen,t.key)
  const selected=pair(selectPrimary(b,[t.id]),t.id,allowed)
  const all=assemble(c,selected)
  assert.equal(all.ready.some(row=>row.job.blocked||row.error),false)
  assert.deepEqual(new Set(all.ready.flatMap(r=>r.input.skus)),new Set(allowed))
  if(!frozen)assert.equal(stageBatch(c,selected,'qa').length,all.ready.length)
  const eligible=new Set()
  function visit(set){
   if(set.length<t.slots.length){
    for(const p of choices(c,t,set.length)){
     if(!set.some(x=>x.sku===p.sku||t.family==='same'&&p.scent!==x.scent||t.family==='different'&&p.scent===x.scent))visit([...set,p])
    }
    return
   }
   combinations++
   const skus=set.map(p=>p.sku)
   const hold=set.some((p,i)=>p.sku==='075371015205'&&t.material.includes(t.slots[i].key))
   if(!frozen&&!hold)skus.forEach(k=>eligible.add(k))
   for(const variant of [0,1]){
    const job=reviewPlan(c,{key:t.key,skus,variant,silent:!!variant})
    assert.equal(!!job.blocked,frozen||hold,t.key)
    assert.equal(!!job.imagePrompt,mode==='I2V')
    assert.equal(job.seconds,t.seconds)
    assert(!/[{}]|\bundefined\b/.test(job.videoPrompt+(job.imagePrompt||'')))
    compiled++
   }
  }
  visit([])
  assert.deepEqual(eligible,new Set(allowed),t.key)
  if(['B1','B2','B3','B5','B6','F3'].includes(t.id)){
   const skus=t.slots.map(s=>c.profiles.find(p=>p.category===s.category&&p.scent==='Coco Colada').sku)
   await reject({key:t.key,skus});held++
  }
 }
 for(const p of c.profiles){
  const x=selectPrimary({...b,productFirst:true,quantity:6},[p.sku])
  const available=lib.filter(t=>t.slots.length===1&&!reason(c,t,p))
  const selected=assemble(c,pair(x,p.sku,available.map(t=>t.id)))
  assert.equal(selected.ready.length,available.length);manual+=selected.ready.length
  for(const focus of ['',...new Set(lib.map(t=>t.pillar))]){
   const out=suggest(c,{...x,focus}),rows=assemble(c,out).ready
   assert(rows.every(r=>!r.job.blocked&&(!focus||r.t.pillar===focus)))
   assert.equal(rows.length,Math.min(6,available.filter(t=>!focus||t.pillar===focus).length))
   if(rows.length<6)assert(out.suggestionWarnings.length)
  }
 }
}
assert.equal(locked,18);assert.equal(held,36)
console.log({locked,held,manual,combinations,compiled})
