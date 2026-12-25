import React,{useState,useContext,useEffect,createContext} from 'react'
import {Archive,Monitor,call,record,useResult,checkResult} from './History'
import {cache,digest,readData,importPack,remember} from './media'
import base from './catalog.json'
export {remember}
const Media=createContext<any>({})
export function MediaProvider({uid,children}){
 const [revision,set]=useState(0),[status,report]=useState<any>({})
 const ticket=React.useRef(0)
 async function check(){
  const id=++ticket.current
  if(!uid)return
  report({checking:true})
  const result=await call({action:'status'}).catch(e=>({error:e.message}))
  if(id===ticket.current)report({...result,time:new Date().toLocaleTimeString('ar-SA'),id})

 }
 useEffect(()=>{report({});check()},[uid])
 return <Media.Provider key={uid||'guest'} value={{uid,revision,refresh:()=>set(n=>n+1),check,status}}><Monitor uid={uid}/>{children}</Media.Provider>
}
export function Connection(){
 const {uid,status,check}=useContext(Media),a=status.available
 return <section><b>اتصال خادم الاختبار</b>
 {!uid?<p>سجّل الدخول واحفظ مساحة العمل سحابياً</p>:<>
 <p>{a?'Gemini · '+(a.agent?'مفتاح متاح':'أضف GEMINI_API_KEY')+' | fal · '+(a.HW?'مفتاح متاح':'أضف FAL_KEY'):status.error||'جارٍ التحقق'}</p>
 <button disabled={status.checking} onClick={check}>{status.checking?'جارٍ فحص الخادم…':'فحص الإعدادات دون توليد'}</button>
 <p role="status" aria-live="polite">{status.checking?'جارٍ التحقق…':status.time&&((a?'اكتمل فحص الإعدادات':'فشل الفحص')+' · '+status.time+' · #'+status.id)}</p>
 <small>وجود المفتاح لا يؤكد صلاحيته أو تفعيل الفوترة.</small><small>أضف المفاتيح في أسرار الخادم فقط. الفحص لا يتحقق من الرصيد.</small></>}</section>
}
export function MediaImport(){
 const {refresh,uid,revision}=useContext(Media)
 const [msg,set]=useState(''),[n,count]=useState<number|null>(null)
 const [file,pick]=useState<File|null>(null),[busy,lock]=useState(false),[progress,step]=useState(0)
 const input=React.useRef<HTMLInputElement>(null)
 const assets=Object.values(base.assets)
 useEffect(()=>{
  let current=true
  if(uid)Promise.all(assets.map(a=>cache(a.sha256,undefined,uid).then(Boolean))).then(r=>{
   if(current)count(r.filter(Boolean).length)
  }).catch(()=>{if(current)set('تعذر فتح التخزين المحلي')})
  return ()=>{current=false}
 },[uid,revision])
 if(!uid)return null
 async function submit(){
  if(!file||busy)return
  lock(true);step(0);set('جارٍ مطابقة البصمات…')
  try{
   const total=await importPack(file,base.assets,k=>{step(k);set('جارٍ الحفظ · '+k+' / '+assets.length)})
   count(total);set('✓ تم التحقق من '+total+' مرجعاً وحفظها في هذا المتصفح')
   pick(null);if(input.current)input.current.value=''
  }catch(e){set('فشل الاستيراد · '+e.message)}
  finally{lock(false);refresh()}
 }
 return <section className="th-panel">
 <strong>مراجع المنتجات على هذا المتصفح · {n===null?'…':n} / {assets.length}</strong>
 <small>{n===null?'جارٍ فحص الملفات المحلية':n===assets.length?'✓ المكتبة مكتملة لهذا الحساب. لا حاجة لإعادة الاستيراد.':'المتبقي من المكتبة الأساسية · '+(assets.length-n)}</small>
 <div className="th-tools"><label>اختيار TH6-staging.thpack<input ref={input} type="file" accept=".thpack" disabled={busy} onChange={e=>{pick(e.target.files?.[0]||null);set('')}}/></label>
 <button className="primary" disabled={!file||busy} onClick={submit}>{busy?'جارٍ الاستيراد…':'استيراد المراجع'}</button></div>
 {busy&&<progress max={assets.length} value={progress}/>}
 <p role="status" aria-live="polite">{msg||(file?'اضغط «استيراد المراجع» لإتمام الحفظ':'')}</p>
 <small>الملفات محلية لهذا الحساب والمتصفح. مطابقة البصمات لا تعني اعتماد حقوق الاستخدام.</small></section>
}
function Preview({blob,big=false}){
 const [url,set]=useState('')
 useEffect(()=>{if(!blob)return;const src=URL.createObjectURL(blob);set(src);return ()=>URL.revokeObjectURL(src)},[blob])
 if(!url||!blob)return null
 const cls=big?'th-output':'th-thumb'
 return blob.type.startsWith('video')?<video controls preload="metadata" className={cls} src={url}/>:<img className={cls} src={url} alt={big?'الصورة الأولى':'مرجع'}/>
}
export function Thumb({hash}){
 const {uid,revision}=useContext(Media),[file,set]=useState(null)
 useEffect(()=>{let active=true;set(null);if(uid)cache(hash,undefined,uid).then(v=>{if(active)set(v)}).catch(()=>{});return ()=>{active=false}},[uid,revision,hash])
 return <Preview blob={file}/>
}
async function opening(blob){
 if(!/^image\/(jpeg|png|webp)$/.test(blob.type)||blob.size>15000000)throw Error('JPEG / PNG / WebP · 15 MB')
 const im=await createImageBitmap(blob),{width,height}=im;im.close()
 if(Math.abs(width/height-9/16)>.018||width<360)throw Error('المطلوب صورة عمودية 9:16 بعرض 360 بكسل على الأقل')
 return {frame:blob,hash:await digest(blob),approved:null}
}
export function Run(props){
 const {uid}=useContext(Media)
 if(!uid)return <p>سجّل الدخول للتنفيذ</p>
 if(props.job.blocked&&props.item.status!=='planned')return <p role="alert">موقوف · {props.job.blocked}</p>
 if(props.item.status!=='planned')return <p>اعتمد النص أولاً لفتح التنفيذ</p>
 const {item,job,brand}=props
 const signature=JSON.stringify([uid,item.id,item.input,item.brief,brand,job.imagePrompt,job.videoPrompt,job.refs.map(r=>r.sha256)])
 return <Session key={signature} {...props} signature={signature}/>
}
function Session({item,job,catalog,brand,ask,signature}){
 const {uid,revision,refresh,status,check}=useContext(Media)
 const [state,set]=useState<any>(),[key,saveKey]=useState(''),[busy,lock]=useState(false),[msg,say]=useState(''),[missing,mark]=useState<string[]>([])
 const frame=job.mode==='I2V',a=status.available||{}
 useEffect(()=>{digest(new Blob([signature])).then(async k=>{saveKey('run:'+k);set(await cache('run:'+k,undefined,uid)||{})}).catch(()=>say('تعذر فتح التخزين المحلي'))},[])
 useEffect(()=>{Promise.all(job.refs.map(async r=>await cache(r.sha256,undefined,uid)?null:r.id)).then(ids=>mark(ids.filter(Boolean))).catch(()=>say('تعذر فتح المراجع'))},[revision])
   const extras=catalog.profiles.filter(p=>item.input.skus.includes(p.sku)&&!base.profiles.some(x=>x.sku===p.sku)).map(profile=>({profile,files:Object.fromEntries(Object.entries(catalog.assets).filter(([k])=>Object.values(profile.assets).includes(k)))}))
 const row=useResult(uid,key,set)
 useEffect(()=>{
  if(!key||!state||(!state.task&&!state.video)||row)return
  record(uid,key,item,job,state,extras).catch(()=>say('تعذر حفظ سجل المهمة. احتفظ بمعرّف الطلب.'))
 },[key,state?.task,state?.video,row])
 if(!state)return <p>{msg||'تحميل'}</p>
 async function update(next){
  set(next);await cache(key,next,uid);if(next.task||next.video)await record(uid,key,item,job,next,extras)
 }
 async function work(fn){
  if(busy)return
  lock(true);say('')
  try{await fn()}catch(e){say(e.message+' · تحقق من سجل المزود قبل إعادة الإرسال')}finally{lock(false)}
 }
 function execute(action){
  return work(async()=>{
   if(action==='poll'&&row)return checkResult(uid,key,true)
   const poll=action==='poll',agent=action==='agent',video=action==='video',useFrame=video&&frame
   if(!poll&&!await ask(agent?'إرسال النص وتفضيلات الحملة إلى وكيل Gemini؟ قد تُحسب تكلفة.':
   'أؤكد مطابقة المنتج والإصدار وحقوق إرسال الوسائط إلى '+(video&&job.model!=='OM'?'fal.ai':'Google')+' وأوافق على تكلفة '+(video?'فيديو واحد · '+job.seconds+' ثوانٍ'+(job.model==='HW'?' · 480p + مدة المقاطع المرجعية إن وجدت':''):'صورة واحدة')+'؟'))return
   const media=poll||agent?[]:useFrame?[await readData(state.frame)]:await Promise.all(job.refs.map(async r=>readData(await cache(r.sha256,undefined,uid))))
   if(media.reduce((s,v)=>s+v.length,0)>31000000)throw Error('المراجع أكبر من حد النقل')
   const result=await call({action,input:item.input,refs:item.refs,extras,media,brief:[brand,item.brief].join('\n').slice(0,3000),note:state.note||'',approved:state.approved,attempt:crypto.randomUUID(),confirmed:true,rights:true,task:state.task})
   if(agent)return update({note:result.note})
   if(action==='still')return update({...state,...await opening(await (await fetch(result.url)).blob())})
   if(result.task){say('تم إرسال الطلب مرة واحدة');return update({...state,task:result.task})}
   await update({...state,video:result.url})
  })
 }
 const done=state.task||state.video
 return <div className="th-run"><fieldset disabled={busy}>
 <b>{job.model} · {job.mode} · {job.seconds}s {job.model==='HW'?' · fal 480p':''}</b>
 <div className="th-tools">{job.refs.map(r=><figure key={r.alias}><Thumb hash={r.sha256}/><figcaption>{r.alias} · {r.role}</figcaption>
 {missing.includes(r.id)&&<label>مرجع مفقود<input type="file" onChange={e=>{const f=e.target.files?.[0];if(f)work(async()=>{await remember(r.sha256,f);refresh()})}}/></label>}</figure>)}</div>
 {!done&&<small>تحقق من الإصدار والحقوق قبل الإرسال. موافقة هذه المهمة لا تغيّر اعتماد المكتبة.</small>}
 {item.brief&&<p>{item.brief}</p>}
 {state.note&&<p dir="auto">{state.note==='KEEP'?'النص الأصلي دون إضافات':state.note}</p>}
 {!done&&job.blocked&&<p role="alert" className="th-alert">موقوف · {job.blocked}</p>}
 {!done&&!job.blocked&&<>
 {(!a[job.model]||!a.agent)&&<div>{status.error||(!a[job.model]&&job.model!=='OM'?'FAL_KEY':'GEMINI_API_KEY')} · الإعدادات <button onClick={check}>إعادة الفحص</button>{a[job.model]&&!a.agent&&job.mode==='R2V'&&<small>يمكن استخدام نص القالب مباشرة دون Gemini.</small>}</div>}
 {!state.ready?<div className="th-tools">{job.trial==='base'&&<button disabled={!a.agent} onClick={()=>execute('agent')}>تشغيل الوكيل · Gemini</button>}
 {state.note&&<button onClick={()=>work(()=>update({...state,ready:true}))}>اعتماد توجيه الوكيل</button>}
 <button onClick={()=>work(()=>update({ready:true,note:'KEEP'}))}>استخدام نص القالب دون وكيل</button></div>:<>
 <button onClick={()=>work(async()=>{if(await ask('العودة للنص وإلغاء اعتماد الصورة؟'))await update({})})}>تعديل التوجيه</button>
 {frame&&<><b>الصورة الأولى · 9:16</b><div className="th-tools">
 <button disabled={!a.still||!!missing.length} onClick={()=>execute('still')}>توليد الصورة · Gemini</button>
 <label>رفع صورة أولى<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)work(async()=>update({...state,...await opening(f)}))}}/></label></div>
 {state.frame&&<div className="th-tools"><button onClick={()=>work(()=>update({...state,approved:state.approved?null:state.hash}))}>{state.approved?'إلغاء اعتماد الصورة':'اعتماد الصورة المعروضة'}</button>
 <button onClick={()=>work(()=>update({ready:true,note:state.note}))}>رفض الصورة</button></div>}</>}
 </>}</>}
 {state.frame&&<Preview blob={state.frame} big/>}
 {!done&&!job.blocked&&state.ready&&<button className="primary" disabled={!a[job.model]||(frame?!state.approved||state.hash!==state.approved:!!missing.length)} onClick={()=>execute('video')}>توليد فيديو واحد · مدفوع</button>}
 {state.task&&<small dir="ltr">{state.task}</small>}
 {row&&<Archive uid={uid} row={row}/>}
 {row?.stage==='saved'&&state.video?.startsWith('https://')&&<a href={state.video} target="_blank" rel="noreferrer">فتح نسخة المزود المؤقتة</a>}
 {!row&&state.task&&!state.video&&<button onClick={()=>execute('poll')}>التحقق من نتيجة الفيديو</button>}
 {state.video&&row?.stage!=='saved'&&<><video controls className="th-output" src={state.video}/><a href={state.video} target="_blank" rel="noreferrer" download="treehut.mp4">حفظ الفيديو قبل انتهاء الرابط</a></>}
 </fieldset><p role="status">{busy?'جارٍ التنفيذ…':msg}</p></div>
}
