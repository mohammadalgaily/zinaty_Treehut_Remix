import assert from 'node:assert/strict'
import fs from 'node:fs'
import {videoDuration as resolve} from '../src/lib/videoDuration.mjs'
const models = {OM:'gemini-omni-1.2-flash', SD:'seedance-2.5'}
for(const [model,min,max,fallback] of [[models.OM,3,15,10],[models.SD,4,30,18]]){
  for(let i=min;i<=max;i++) assert.equal(resolve(model,i,'Target duration: 9 seconds'),i)
  for(const bad of [min-1,max+1,null,NaN,'6',6.5,false]) assert.throws(()=>resolve(model,bad,''),RangeError)
  assert.equal(resolve(model,undefined,''),fallback)
  for(const text of ['Final duration: 6 seconds','Target duration: 6 seconds','Generate a 6-second ad','[00:03–00:06]','3–6s |','[3–6s]']) assert.equal(resolve(model,undefined,text),6)
}
assert.throws(()=>resolve('unsupported',6,''),RangeError)
console.log('Timing bounds, explicit precedence and legacy forms passed')
if(process.argv[2]){
  const jobs=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).filter(j=>models[j.model])
  assert.equal(jobs.length,144)
  assert.equal(new Set(jobs.map(j=>j.key)).size,144)
  for(const j of jobs){
    assert.equal(resolve(models[j.model],j.seconds,j.videoPrompt),j.seconds,j.key)
    assert.equal(resolve(models[j.model],undefined,j.videoPrompt),j.seconds,j.key)
  }
  console.log('144 TH6 timing fixtures passed with explicit values and fallback parsing')
}
