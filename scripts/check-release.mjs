import {previewRelease} from '../src/lib/previewRelease.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const d=JSON.parse(readFileSync(process.argv[2],'utf8'))
const result=previewRelease(d)
console.log(result)
assert.equal(result.routes,216)
assert.equal(result.products,32)
assert.equal(result.assets,118)
for(const mutate of [
 x=>x.dispatch=true,x=>x.templates.pop(),x=>x.templates.push(x.templates[0]),
 x=>x.templates[0].seconds=300,x=>x.templates[1].beats[0].start=1,
 x=>x.profiles[0].assets.front=x.profiles[1].assets.front,
 x=>x.templates[0].model='other',x=>x.templates[0].sample=[],
 x=>Object.values(x.assets)[0].file='../wrong.jpg',x=>x.profiles[0].sku=123,
 x=>x.templates[0].motion='invalid',x=>x.behavior[0].action='wrong'
]){
 const copy=structuredClone(d)
 mutate(copy)
 assert.throws(()=>previewRelease(copy))
}
console.log('12 invalid releases rejected')
