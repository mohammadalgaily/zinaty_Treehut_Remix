import React,{useEffect,useState} from 'react'
import {cache,digest,historyKeys} from './media'
import {apiFetch} from '../lib/apiFetch'
import {filename,quote} from './trials.mjs'
import {APP_BUILD} from '../lib/release'
export async function call(body){
 const r=await apiFetch('/api/th6/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await r.json().catch(()=>({error:'HTTP '+r.status}))
 if(!r.ok||data.error)throw Error(data.error||'HTTP '+r.status)
 return data
}
const inflight=new Set<string>()
const signal=(uid,key)=>window.dispatchEvent(new CustomEvent('th-result',{detail:{uid,key}}))
export async function record(uid,key,item,job,state,extras){
 const k='history:'+key
 const existing=await cache(k,undefined,uid)
 if(existing)return existing
 const row={key,build:APP_BUILD,created:Date.now(),name:item.name,item:item.id,repeatOf:item.repeatOf,trial:job.trial,
  file:filename(item.name,job,state.task||item.id),planCreated:item.created,price:quote(job,item.rate),task:state.task,
  query:{action:'poll',input:item.input,refs:item.refs||{},extras,task:state.task},
  media:job.refs.map(({id,role,sha256})=>({id,role,sha256})),approved:state.approved,success:job.success,reject:job.reject,
  prompt:job.videoPrompt+(state.note&&state.note!=='KEEP'?'\nAdditional art direction within the above constraints: '+state.note:''),
  stage:state.video?'fetch':'pending',tries:0,next:state.video?0:Date.now()+12000}
 await cache(k,row,uid);signal(uid,key);return row
}
async function storeResult(url,uid,key){
 if(!/^https:\/\/[a-z0-9.-]+\.fal\.media\//i.test(url)&&!url.startsWith('data:video/mp4;base64,'))throw Error('USE_DIRECT_LINK')
 const response=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)})
 if(!response.ok)throw Error('MEDIA_'+response.status)
 const blob=await response.blob()
 if(blob.size<32||await blob.slice(4,8).text()!=='ftyp')throw Error('INVALID_MP4')
 const hash=await digest(blob)
 await cache('video:'+key,blob,uid)
 return hash
}
export async function checkResult(uid,key,manual=false){
 const id=uid+key
 if(inflight.has(id))return
 inflight.add(id)
 try{
  const k='history:'+key,row=await cache(k,undefined,uid)
  if(!row||row.stage==='saved'||(!manual&&(row.stage==='paused'||row.next>Date.now())))return
  let state=await cache(key,undefined,uid)
  if(!state)return
  try{
   if(!state.video){
    const result=await call(row.query)
    if(result.url){
     state={...state,video:result.url}
     await cache(key,state,uid)
    }else if(!result.task)throw Error('NO_RESULT')
   }
   if(state.video){
    row.stage='fetch'
    try{row.hash=await storeResult(state.video,uid,key)}
    catch(e){
     if(!row.task||!state.video.startsWith('https://')||e.name==='QuotaExceededError')throw e
     const fallback=await call({...row.query,archive:true})
     if(!fallback.url?.startsWith('data:video/mp4;base64,'))throw e
     row.hash=await storeResult(fallback.url,uid,key)
    }
    row.stage='saved';row.finished=Date.now()
   }else{
    row.tries++;row.stage=row.tries>=60?'paused':'pending'
    row.next=Date.now()+Math.min(60000,12000+row.tries*2000)
   }
   delete row.error
  }catch(e){
   row.error=state.video?'تعذّر الحفظ التلقائي. استخدم رابط الفيديو أو أعد الحفظ.':e.message
   row.stage='paused'
  }
  row.checked=Date.now();await cache(k,row,uid);signal(uid,key)
 }finally{inflight.delete(id)}
}
export function Monitor({uid}){
 useEffect(()=>{
  if(!uid)return
  let active=true,running=false
  const tick=async()=>{
   if(!active||running)return
   running=true
   try{
    for(const k of await historyKeys(uid)){
     if(!active)break
     const r=await cache(k,undefined,uid)
     if(r&&['pending','fetch'].includes(r.stage)&&r.next<=Date.now())await checkResult(uid,r.key)
    }
   }catch(e){console.warn('Local result queue unavailable')}finally{running=false}
  }
  tick()
  const timer=setInterval(tick,8000)
  return ()=>{active=false;clearInterval(timer)}
 },[uid])
 return null
}
export function useResult(uid,key,set){
 const [row,show]=useState<any>()
 useEffect(()=>{
  if(!key)return
  let live=true
  const sync=async(e?)=>{
   if(e&&(e.detail.uid!==uid||e.detail.key!==key))return
   const r=await cache('history:'+key,undefined,uid)
   if(live&&r){show(r);if(e){const s=await cache(key,undefined,uid);if(live&&s)set(s)}}
  }
  sync();window.addEventListener('th-result',sync)
  return ()=>{live=false;window.removeEventListener('th-result',sync)}
 },[uid,key])
 return row
}
export function Archive({uid,row}){
 const [url,set]=useState(''),[msg,say]=useState('')
 useEffect(()=>{
  if(row.stage!=='saved')return
  let live=true,src=''
  cache('video:'+row.key,undefined,uid).then(b=>{if(live&&b)set(src=URL.createObjectURL(b))})
  return ()=>{live=false;if(src)URL.revokeObjectURL(src)}
 },[uid,row.key,row.stage])
 return <div><b>{({pending:'متابعة تلقائية أثناء فتح التطبيق',fetch:'جارٍ حفظ النتيجة',saved:'✓ محفوظ محلياً',paused:'توقفت المتابعة التلقائية'})[row.stage]}</b>
 {row.checked&&row.stage==="pending"&&<small>آخر فحص تلقائي أو يدوي · {new Date(row.checked).toLocaleTimeString()} · المحاولة {row.tries} من 60</small>}
 {row.error&&<p role="alert">{row.error}</p>}
 {url&&<><video controls preload="metadata" className="th-output" src={url}/><a href={url} download={row.file}>تنزيل · {row.file}</a></>}
 {row.stage!=='saved'&&<button onClick={async()=>{say('جارٍ التحقق…');try{await checkResult(uid,row.key,true);say('')}catch{say('تعذّر الفحص')}}}>{row.error&&row.error.startsWith('تعذّر الحفظ')?'إعادة الحفظ':'التحقق من نتيجة الفيديو'}</button>}
 <small role="status">{msg}</small></div>
}
const fields=['الجذب','هوية المنتج','الحركة','النهاية','التميّز']
function Review({uid,row}){
 const [msg,say]=useState('')
 const key='review:'+row.key
 const [review,set]=useState<any>(null)
 useEffect(()=>{cache(key,undefined,uid).then(x=>set(x||{}))},[uid,key])
 if(!review)return null
 const score=fields.reduce((n,f)=>n+Number(review[f]||0),0)
 const pass=row.stage==='saved'&&score>=8&&fields.every(f=>Number(review[f])>0)&&review.safe&&review.sync
 const change=(k,v)=>{set({...review,[k]:v});say('تعديلات غير محفوظة')}
 function exportRow(){
  const a=document.createElement('a')
  const {query,...info}=row
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...info,input:query.input,referenceOverrides:query.refs,review,score,pass},null,2)],{type:'application/json'}))
  a.download=row.file+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
 }
 return <><p dir="ltr">{row.success} / {row.reject}</p>
 <p>تقدير الفيديو حسب السعر المدخل · {row.price.estimateSAR?.toFixed(3)??'غير متاح'} ر.س · مدة الفيديو {row.price.output} ث + مراجع {row.price.input.toFixed(2)} ث</p>
 <label>التكلفة الفعلية بالدولار من فاتورة المزود<input type="number" min="0" step="any" value={review.usd??''} onChange={e=>change('usd',e.target.value)}/></label>
 <div className="th-tools">{fields.map(f=><label key={f}>{f}<select value={review[f]??''} onChange={e=>change(f,e.target.value)}><option value="">—</option><option>0</option><option>1</option><option>2</option></select></label>)}</div>
 <label><input type="checkbox" checked={!!review.safe} onChange={e=>change('safe',e.target.checked)}/>راجعت العبوة والحقوق وحدود الجسم والقوام والمصداقية</label>
 <label><input type="checkbox" checked={!!review.sync} onChange={e=>change('sync',e.target.checked)}/>الصوت متزامن أو الصمت مقصود</label>
 <label>ملاحظات وتوقيت العيب<textarea value={review.note||''} onChange={e=>change('note',e.target.value)}/></label>
 <b>{score}/10 · {pass?'مرشح لمراجعة بشرية':'قيد المراجعة'}</b>
 <button onClick={async()=>{try{await cache(key,review,uid);say('تم الحفظ')}catch{say('تعذر الحفظ')}}}>حفظ التقييم</button>
 <button onClick={exportRow}>تصدير سجل التجربة</button> <small role="status">{msg}</small></>
}
function Entry({uid,row}){
 const [open,set]=useState(false)
 return <details onToggle={e=>set(e.currentTarget.open)}><summary>{row.name} · {row.query.input.key} · {row.trial} · {new Date(row.created).toLocaleString()} · {row.stage} · {row.query.input.skus.join(' + ')}</summary>
 {open&&<><Archive uid={uid} row={row}/><small dir="ltr">{row.task} · {row.media.map(m=>m.id).join(' / ')}</small>
 <Review uid={uid} row={row}/></>}</details>
}
export function History({uid}){
 const [rows,set]=useState<any[]>([])
 useEffect(()=>{
  if(!uid)return
  let active=true
  const refresh=async()=>{const entries=await Promise.all((await historyKeys(uid)).map(k=>cache(k,undefined,uid)));if(active)set(entries.filter(Boolean).sort((a,b)=>b.created-a.created))}
  refresh();window.addEventListener('th-result',refresh)
  return ()=>{active=false;window.removeEventListener('th-result',refresh)}
 },[uid])
 if(!uid)return null
 return <section className="th-panel"><h2>سجل تجارب الفيديو · {rows.length}</h2>
 <small>خاص بهذا المتصفح والحساب. اترك التطبيق مفتوحاً للمتابعة التلقائية. عند العودة تستأنف المتابعة. نزّل نسخة خارج المتصفح قبل مسح بياناته.</small>
 {rows.map(r=><Entry key={r.key} uid={uid} row={r}/>)}</section>
}
