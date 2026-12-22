import React,{useMemo,useState} from 'react'
import data from './catalog.json'
import {plan,providers,choices,matchSlots} from './planner.mjs'
import {apiFetch} from '../lib/apiFetch'
import {APP_BUILD} from '../lib/release'
import Updates from '../components/Updates'

const catalog:any=data
const categories:Record<string,string>={scrub:'سكراب',gelWash:'غسول',shaveOil:'زيت حلاقة',butter:'زبدة',collection:'مجموعات'}
const field='rounded-xl border border-slate-200 bg-white text-slate-900 font-medium p-3 block mt-1 w-full'
const tab='px-4 py-2 rounded-xl font-semibold transition aria-pressed:bg-emerald-700 aria-pressed:text-white hover:bg-emerald-50'
function Prompt({text,title}:{text:string,title:string}){
 const [copied,set]=useState(false)
 return <details className="border border-slate-200 rounded-xl p-3 mt-3"><summary className="cursor-pointer font-bold">{title}</summary>
 <button className="my-2 text-emerald-700" onClick={async()=>{try{await navigator.clipboard.writeText(text);set(true);setTimeout(()=>set(false),2000)}catch{set(false)}}}>{copied?'تم النسخ':'نسخ'}</button>
 <pre dir="ltr" className="whitespace-pre-wrap break-words text-left text-sm bg-slate-50 p-4 rounded-lg">{text}</pre></details>
}
export default function Planner({signed=false,back,initial='HW',startProduct=false}:{signed?:boolean,back?:()=>void,initial?:string,startProduct?:boolean}){
 const [productFirst,track]=useState(startProduct),[model,provider]=useState(initial),[mode,route]=useState('R2V'),[first,product]=useState('075371002687')
 const [cat,filter]=useState(''),[id,choose]=useState('S2'),[assigned,assign]=useState<string[]|null>(null)
 const [variant,change]=useState(0),[silent,mute]=useState(false),[list,queue]=useState<any[]>([]),[review,admin]=useState(false)
 const [note,report]=useState(''),[busy,lock]=useState(false)
 const options=useMemo(()=>catalog.templates.filter((t:any)=>t.model===model&&t.mode===mode&&(productFirst?!!matchSlots(catalog,t,first):!cat||t.category===cat)),[model,mode,first,productFirst,cat])
 const current=options.find((t:any)=>t.id===id)||options[0]
 const skus=assigned||(current&&(productFirst?matchSlots(catalog,current,first):current.sample))||[]
 function reset(){assign(null);report('')}
 const input={key:current?.key,skus,variant,silent}
 let job:any
 try{if(current)job=plan(catalog,input)}catch{}
 const itemKey=JSON.stringify(input)
 const ready=job&&!list.some(i=>JSON.stringify(i)===itemKey)&&list.length<24
 async function save(){
   lock(true)
   try{
     const response=await apiFetch('/api/staging/drafts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:list})})
     if(!response.ok)throw Error()
     const result=await response.json()
     report('تم حفظ المسودة الخاصة في بيئة الاختبار • '+result.id)
   }catch{report('تعذّر حفظ المسودة. تحقق من صلاحية جلسة الاختبار.')}finally{lock(false)}
 }
 function download(){
   const url=URL.createObjectURL(new Blob([JSON.stringify({dispatch:false,jobs:list.map(i=>plan(catalog,i))},null,2)],{type:'application/json'}))
   const link=document.createElement('a');link.download='TreeHut-review.json';link.href=url;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000)
 }
 return <main className="min-h-screen bg-slate-50 text-slate-900 p-4 md:p-7 text-sm" dir="rtl">
 <div className="max-w-6xl mx-auto space-y-5">
 <header className="flex flex-wrap justify-between items-center gap-3">
 <div><b dir="ltr" className="text-lg">Treehutshea <small>{APP_BUILD}</small></b><h1 className="text-2xl font-bold mt-2">إنشاء بالجملة</h1></div>
 <nav className="flex flex-wrap gap-2 bg-white rounded-2xl border border-slate-200 p-1">
 <button className={tab} aria-pressed={!productFirst&&!review} onClick={()=>{admin(false);track(false);reset()}}>القالب أولاً</button>
 <button className={tab} aria-pressed={productFirst&&!review} onClick={()=>{admin(false);track(true);reset()}}>المنتج أولاً</button>
 {!signed&&<button className={tab} aria-pressed={review} onClick={()=>admin(true)}>فحص التحديثات</button>}
 {back&&<button className={tab} onClick={back}>عودة</button>}</nav></header>
 <aside className="bg-amber-50 border border-amber-200 px-4 py-3 rounded-xl text-amber-950 leading-6">
 <strong>بيئة اختبار • TH6.1</strong> — معاينة القوالب والمطالبات ببيانات تجريبية. لا يجري إرسال أي طلب توليد أو استهلاك رصيد. المراجع معروضة بمعرّفاتها فقط.
 </aside>
 {review?<Updates/>:<>
 <section className="grid gap-4 md:grid-cols-3 rounded-2xl p-4 bg-white border border-slate-200">
 <label>محرك الفيديو<select aria-label="محرك الفيديو" className={field} value={model} onChange={e=>{provider(e.target.value);reset()}}>{Object.entries(providers).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>طريقة الإنتاج<select className={field} value={mode} onChange={e=>{route(e.target.value);reset()}}><option value="R2V">مراجع إلى فيديو · R2V</option><option value="I2V">صورة أولى إلى فيديو · I2V</option></select></label>
 {productFirst?<label>المنتج الأساسي<select className={field} value={first} onChange={e=>{product(e.target.value);reset()}}>{catalog.profiles.map((p:any)=><option value={p.sku} key={p.sku}>{p.fields.PRODUCT_NAME}</option>)}</select></label>:<label>الفئة<select className={field} value={cat} onChange={e=>{filter(e.target.value);reset()}}><option value="">كل الفئات</option>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
 </section>
 <div className="grid gap-4 md:grid-cols-[minmax(240px,1fr)_2fr]">
 <section className="rounded-2xl bg-white p-4 border border-slate-200 min-w-0"><h2 className="font-bold mb-3">القوالب المتاحة ({options.length})</h2>
 <div className="space-y-2 overflow-y-auto max-h-64 md:max-h-[580px]">{options.map((t:any)=><button key={t.key} aria-pressed={current===t} onClick={()=>{choose(t.id);reset()}} className="w-full text-left border border-slate-200 rounded-xl p-3 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-50 hover:bg-slate-50" dir="ltr"><span className="block text-xs text-emerald-800">{t.id} · {t.pillar} · {t.seconds}s</span><b>{t.name}</b></button>)}</div></section>
 <section className="rounded-2xl bg-white p-5 border border-slate-200 min-w-0">{!current?'لا يوجد قالب متوافق.':<>
 <div dir="ltr"><small className="text-emerald-700">{current.key} · {current.seconds}s · 9:16</small><h2 className="text-xl font-bold mt-2">{current.name}</h2><p className="text-slate-600 my-2">{current.objective}</p></div>
 {current.slots.map((s:any,i:number)=><label className="block my-3" key={s.key}>المنتج {s.key} · {categories[s.category]}
 <select className={field} disabled={productFirst&&i===0} value={skus[i]} onChange={e=>{const v=[...skus];v[i]=e.target.value;assign(v)}}>{choices(catalog,current,i).map((p:any)=><option value={p.sku} key={p.sku}>{p.fields.PRODUCT_NAME} · {p.sku}</option>)}</select></label>)}
 <div className="flex gap-5 flex-wrap my-4"><label><input type="checkbox" checked={!!variant} onChange={e=>change(+e.target.checked)}/> إضاءة بديلة</label><label><input type="checkbox" checked={silent} onChange={e=>mute(e.target.checked)}/> بدون صوت</label></div>
 {job?<><h3 className="font-bold">ترتيب المراجع • {job.referenceStage==='still'?'الصورة الأولى فقط، ثم تُرسل الصورة المعتمدة وحدها للفيديو':'طلب الفيديو'}</h3>
 <div dir="ltr" className="mt-2 space-y-1">{job.refs.map((r:any)=><div className="bg-slate-50 rounded-lg p-2 break-words" key={r.alias}>{r.alias} · {r.role} · {r.id}</div>)}</div>
 <Prompt title="شروط المراجعة" text={job.holds.join('\n')}/>
 {job.imagePrompt&&<Prompt title="مطالبة الصورة الأولى" text={job.imagePrompt}/>}
 <Prompt title="مطالبة الفيديو" text={job.videoPrompt}/><Prompt title="بنية الطلب التجريبي" text={JSON.stringify(job.request,null,2)}/>
 <button disabled={!ready} onClick={()=>{queue([...list,input]);report('')}} className="bg-emerald-700 text-white p-3 rounded-xl mt-4 disabled:opacity-50">إضافة للمسودة</button></>:<p role="alert" className="text-red-700">راجع توافق العطور وعدد المنتجات المختلفة. {current.family==='same'?'اختر العطر نفسه لكل المنتجات.':'اختر منتجات مختلفة.'}</p>}</>}</section></div>
 <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"><h2 className="font-bold">المسودة ({list.length} / 24)</h2>
 {list.map((r,i)=><div key={JSON.stringify(r)} className="flex justify-between gap-3"><span dir="ltr" className="break-all">{r.key} · {r.skus.join(' + ')}</span><button onClick={()=>{queue(list.filter((_,k)=>i!==k));report('')}}>إزالة</button></div>)}
 {!!list.length&&<button className={tab} onClick={download}>تنزيل خطة المراجعة</button>}
 {signed&&!!list.length&&<button disabled={busy} className={tab} onClick={save}>حفظ مسودة الاختبار</button>}<p role="status">{note}</p>
 </section></>}
 </div></main>
}
