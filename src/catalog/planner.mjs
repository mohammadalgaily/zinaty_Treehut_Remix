import {candidate,textureStudy,motionReview} from './trials.mjs'
import {compile} from './runtime.mjs'
export const providers={OM:'Gemini Omni Flash 1.2', SD:'Seedance 2.5', HW:'HappyWan'}
export function plan(catalog,input) {
 const {key,skus,variant=0,silent=false}=input
 if(Object.keys(input).some(k=>!['key','skus','variant','silent','trial'].includes(k))||typeof silent!=='boolean'||!Array.isArray(skus)||skus.length>4)throw Error('INVALID_SELECTION')
 const t=catalog.templates.find(t=>t.key===key)
 if(!t||skus.length!==t.slots.length)throw Error('TEMPLATE_OR_SLOTS')
 const products=skus.map((s,i)=>{
   const p=catalog.profiles.find(v=>v.sku===s)
   if(!p||p.category!==t.slots[i].category||p.hardware!==t.slots[i].hardware)throw Error('PRODUCT_MISMATCH')
   return p
 })
 const active=candidate(t,products,input.trial)
 const study=['scoop','stills','edge'].includes(input.trial)
 const job=compile(active,study?[{...products[0],visual:textureStudy.behavior}]:products,catalog.assets,{variant,silent})
 return {...job,trial:input.trial||'base',objective:active.objective,success:active.success,reject:active.reject,motionReview:motionReview(job)}
}
export function choices(catalog,t,i){
 const s=t.slots[i]
 return catalog.profiles.filter(p=>p.category===s.category&&p.hardware===s.hardware)
}
export function matchSlots(catalog,t,first){
 function walk(items){
   if(items.length===t.slots.length)return items.map(p=>p.sku)
   for(const v of choices(catalog,t,items.length)){
     if(!items.length&&first&&first!==v.sku)continue
     if(items.some(q=>v.sku===q.sku||t.family==='same'&&q.scent!==v.scent||t.family==='different'&&q.scent===v.scent))continue
     const result=walk([...items,v]);if(result)return result
   }
 }
 return walk([])
}
