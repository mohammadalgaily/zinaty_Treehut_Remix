import {blocked,restriction,categories} from './library.mjs'
import {plan,choices} from './planner.mjs'

export function extend(c,extras=[]){
 return {...c,profiles:[...extras.map(e=>e.profile),...c.profiles],assets:Object.assign({},c.assets,...extras.map(e=>e.files))}
}
export function reviewPlan(c,input,refs={}){
 const job=plan(c,input)
 job.blocked=blocked(c,c.templates.find(t=>t.key===input.key),input.skus)
 for(const [id,meta] of Object.entries(refs)){
  const ref=job.refs.find(r=>r.id===id)
  if(!ref||ref.type!=='reference_image'||!/^([a-f0-9]{64})$/.test(meta.sha256)||meta.bytes>30000000||!meta.size||Math.min(...meta.size)<240||Math.max(...meta.size)>8000)throw Error('INVALID_REFERENCE')
  const replacement='override-'+meta.sha256
  Object.assign(ref,{id:replacement,sha256:meta.sha256,size:meta.size,file:meta.file,bytes:meta.bytes})
  job.request=JSON.parse(JSON.stringify(job.request).split('asset://'+id+'"').join('asset://'+replacement+'"'))
  job.holds.push('Verify replacement against '+id+' including role, edition, rights and SKU')
 }
 return job
}
export const fresh=()=>({step:0,productFirst:false,products:[],ideas:[],strategy:'manual',quantity:3,
 model:'HW',mode:'R2V',versions:1,silent:false,review:true,brief:'',campaign:'',overrides:{},skip:[],rates:{}})
export function route(c,b){
 return c.templates.filter(t=>t.model===b.model&&t.mode===b.mode)
}
// Lock each role to a selected SKU. Never add an unselected companion.
export function fill(c,t,selected,anchor,index=0,usable=false){
 const pool=t.slots.map((_,i)=>choices(c,t,i).filter(p=>(!usable||!restriction(t,p,i))&&selected.includes(p.sku)&&(i!==index||!anchor||p.sku===anchor)))
 function walk(row){
  if(row.length===pool.length)return row.map(p=>p.sku)
  for(const p of pool[row.length]){
   if(row.some(q=>p.sku===q.sku||t.family==='same'&&p.scent!==q.scent||t.family==='different'&&p.scent===q.scent))continue
   const match=walk([...row,p]);if(match)return match
  }
 }
 return walk([])
}
export function reason(c,t,p){
 if(restriction(t))return restriction(t)
 const all=c.profiles.map(x=>x.sku)
 let why=''
 for(let i=0;i<t.slots.length;i++){
  if(!choices(c,t,i).includes(p))continue
  why=restriction(t,p,i)||why
  if(fill(c,t,all,p.sku,i,true))return ''
 }
 if(why)return why
 if(t.family==='same'){
  const missing=t.slots.filter((_,i)=>!choices(c,t,i).some(x=>x.scent===p.scent&&!restriction(t,x,i)))
  if(missing.length)return 'لا يتوفر بنفس العطر · '+missing.map(s=>categories[s.category]).join(' + ')
 }
 return 'لا توجد مجموعة متوافقة لهذا المنتج'
}
export function assemble(c,b){
 const templates=route(c,b),rows=[],warnings=[],used=new Set(),counts={}
 const auto=b.strategy!=='manual'&&b.productFirst
 const add=(t,skus)=>{
  const uid=t.id+'-'+skus.join('-')
  if(used.has(uid))return
  used.add(uid)
  counts[t.id]=(counts[t.id]||0)+1
  for(let i=0;i<b.versions;i++){
   const id=uid+'-'+i,stored=b.overrides[id]||{}
   const edit=stored.skus?.some(s=>!(b.links?.[t.id]||b.products).includes(s))?{}:stored
   const input={key:t.key,skus:edit.skus||skus,variant:i,silent:edit.silent??b.silent,...(edit.trial?{trial:edit.trial}:{})}
   const row={id,t,input,excluded:b.skip.includes(id),brief:edit.brief??b.brief}
   row.refs=edit.refs||{};try{row.job=reviewPlan(c,input,row.refs)}catch(e){row.error=e.message}
   rows.push(row)
  }
 }
 if(auto){
  for(const sku of b.products){
   const available=templates.filter(t=>t.slots.length===1&&fill(c,t,b.products,sku,0,true)&&(!b.focus||b.strategy!=='focus'||t.pillar===b.focus))
   const pillars=new Set()
   for(let n=0;n<b.quantity;n++){
    const score=t=>(pillars.has(t.pillar)?1000:0)+(counts[t.id]||0)*10+(b.strategy==='focus'&&t.pillar!==b.focus?10000:0)
    available.sort((x,y)=>score(x)-score(y))
    const t=available.shift()
    if(!t){warnings.push(c.profiles.find(p=>p.sku===sku)?.fields.PRODUCT_NAME+' · '+(b.focus||'المتاح')+' · '+n+' / '+b.quantity);break}
    add(t,[sku]);pillars.add(t.pillar)
   }
  }
 }else{
  for(const idea of b.ideas){
   const t=templates.find(v=>v.id===idea)
   if(!t){warnings.push(idea+' · مسار غير متاح');continue}
   // Cover every eligible product, avoiding all permutations of collection roles.
   const selected=!b.links?b.products:b.productFirst?b.products.filter(s=>b.links[s]?.includes(idea)):(b.links[idea]||[])
   const covered=new Set()
   for(const sku of selected){
    if(covered.has(sku))continue
    for(let i=0;i<t.slots.length;i++){
     const set=fill(c,t,selected,sku,i)
     if(set){add(t,set);set.forEach(x=>covered.add(x));break}
    }
   }
   for(const s of selected)if(!covered.has(s)&&covered.size)warnings.push(idea+' · '+s+' · لا توجد مجموعة مكتملة')
   if(!covered.size)warnings.push(idea+' · '+t.slots.map(s=>s.category).join(' + ')+(t.family==='same'?' · نفس العطر':t.family==='different'?' · عطور مختلفة':''))
  }
 }
 const ready=rows.filter(r=>!r.excluded&&r.job)
 const included=new Set(ready.flatMap(r=>r.input.skus))
 for(const sku of b.products)if(!included.has(sku))warnings.push(sku+' · لم يُربط بقالب متوافق')
 const seconds=ready.reduce((a,r)=>a+(r.job?.seconds??r.t.seconds),0)
 const rate=b.rates[b.model]
 return {rows,ready,warnings,seconds,cost:rate&&Number(rate)>0?seconds*Number(rate):null}
}
export function stageBatch(c,b,id){
 const {rows,ready}=assemble(c,b)
 if(ready.some(r=>r.job.blocked))throw Error('SOURCE_BLOCKED')
 if(!ready.length||rows.some(r=>!r.excluded&&r.error))throw Error('INVALID_ROWS')
 return ready.map(r=>({id:id+'-'+r.id,batch:id,name:b.campaign||'TH6',input:r.input,brief:r.brief,refs:r.refs,
   rate:b.rates[b.model]||'',review:b.review,path:b.productFirst?'product':'template',status:b.mode==='I2V'&&b.review?'review':'planned',date:'',created:Date.now()}))
}
export function transition(item,event){
 const next={review:{approve:'planned',reject:'revise'},revise:{retry:'review'},planned:{retry:'planned'}}[item.status]?.[event]
 if(!next)throw Error('INVALID_TRANSITION')
 return {...item,status:next}
}

export function readSnapshot(c,text){
 const w=JSON.parse(text), b=w?.batch
 const strings=list=>Array.isArray(list)&&list.every(s=>typeof s==='string')
 const invalid=()=>{throw Error('Invalid workspace')}
 if(!b||!['HW','OM','SD'].includes(b.model)||!['I2V','R2V'].includes(b.mode)||
    ![0,1,2,3].includes(b.step)||![1,2].includes(b.versions)||![1,2,3,4,5,6].includes(b.quantity)||
    !strings(b.products)||!strings(b.ideas)||!strings(b.skip)||!b.overrides||!b.rates||
    !Array.isArray(w.items)||!Array.isArray(w.extras)||!w.notes||typeof w.brand!=='string'||
    !Number.isSafeInteger(w.revision)||w.revision<0)invalid()
 const data=extend(c,w.extras)
 const skus=new Set(data.profiles.map(p=>p.sku))
 if(skus.size!==data.profiles.length||b.products.length>skus.size||b.ideas.length>new Set(c.templates.map(t=>t.id)).size||
    b.products.some(s=>!skus.has(s))||b.ideas.some(id=>!c.templates.some(t=>t.id===id)))invalid()
 for(const p of data.profiles)if(typeof p.fields?.PRODUCT_NAME!=='string'||typeof p.scent!=='string'||typeof p.visual!=='string')invalid()
 for(const item of w.items){
   if(!['review','planned','revise'].includes(item.status)||typeof item.date!=='string'||typeof item.name!=='string')invalid()
   reviewPlan(data,item.input,item.refs)
 }
 return w
}

// Explicit assignments belong to one path; legacy snapshots remain readable.
export function assignments(b){
 if(!b.links)return b
 const right=[...new Set(Object.values(b.links).flat())]
 return b.productFirst?{...b,ideas:right}:{...b,products:right}
}
export function selectPrimary(b,values){
 const links=Object.fromEntries(values.map(k=>[k,b.links?.[k]||[]]))
 return assignments({...b,[b.productFirst?'products':'ideas']:values,links,locked:b.locked||values.length>0})
}
export function pair(b,id,values){
 return assignments({...b,links:{...b.links,[id]:values},locked:true,suggestionWarnings:[]})
}
export function suggest(c,b){
 const result=assemble(c,{...b,strategy:b.focus?'focus':'mix',links:undefined,skip:[],overrides:{}})
 const links=Object.fromEntries(b.products.map(s=>[s,result.ready.filter(r=>r.input.skus[0]===s&&r.input.variant===0).map(r=>r.t.id)]))
 return assignments({...b,links,locked:true,strategy:'manual',skip:[],overrides:{},suggestionWarnings:result.warnings})
}
export function compareRoute(c,b,change){
 const original=route(c,b),target=route(c,{...b,...change})
 const changes=b.ideas.map(id=>{
  const a=original.find(t=>t.id===id),d=target.find(t=>t.id===id)
  const supported=!!a&&!!d&&JSON.stringify(a.slots)===JSON.stringify(d.slots)&&a.family===d.family
  return {id,supported,before:a?.seconds,after:d?.seconds}
 })
 return {changes,ok:changes.every(x=>x.supported)}
}
