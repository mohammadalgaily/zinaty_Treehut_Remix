import {History} from './History'
import {activeTrials as optionsFor,versions,textureStudy,quote,trialLabels} from './trials.mjs'
import React,{useState,useEffect,useMemo} from 'react'
import {Link,useNavigate,useLocation} from 'react-router-dom'
import {useAuth} from '../lib/AuthContext'
import {doc,getDoc,runTransaction} from 'firebase/firestore'
import {db} from '../lib/firebase'
import {cloudStage,connected,project} from '../lib/stage'
import {APP_BUILD} from '../lib/release'
import Updates from '../components/Updates'
import {providers,plan,choices} from './planner.mjs'
import ProductForm,{fingerprint} from './ProductForm'
import {Thumb,MediaImport,MediaProvider,remember,Run,Connection} from './Render'
import {pair,selectPrimary,suggest,compareRoute,readSnapshot,extend,reviewPlan,fresh,assemble,route,stageBatch,transition} from './batch.mjs'
import catalog from './catalog.json'
import skills from './skills.json'
import {Check,ClipboardList,Layers,Package,Clapperboard,CalendarDays,ArrowLeft,Search,Info} from 'lucide-react'
import './workspace.css'
const Catalog=React.createContext<any>(catalog)
import {categories as categoryLabels,matches,restriction} from './library.mjs'
import {reason} from './batch.mjs'
const categories:any=categoryLabels
const colors=['#ffd2bf','#f9c8df','#e2d9ff','#f8e6aa','#b9eadf','#fbc6c6']

const label=p=>p.fields.PRODUCT_NAME.replace(/^Tree Hut /,'')
const toggle=(list,id)=>list.includes(id)?list.filter(v=>v!==id):[...list,id]
const steps=['الاختيار','الإعدادات','المراجعة','إعداد المهام']
const blank=()=>({batch:fresh(),extras:[],items:[],brand:'',notes:{},last:'',revision:0})
// Cross-origin AI Studio previews can suppress window.confirm.
function ask(message:string):Promise<boolean>{
 return new Promise(resolve=>{
  const d=document.createElement('dialog')
  d.dir='rtl'
  d.setAttribute('aria-label',message)
  d.className='th-confirm'
  const text=document.createElement('p')
  text.textContent=message
  const cancel=document.createElement('button')
  cancel.textContent='إلغاء'
  cancel.autofocus=true
  const ok=document.createElement('button')
  ok.textContent='تأكيد'
  ok.onclick=()=>d.close('yes')
  cancel.onclick=()=>d.close('no')
  d.onclose=()=>{d.remove();resolve(d.returnValue==='yes')}
  d.append(text,cancel,ok)
  document.body.append(d)
  d.showModal()
 })
}
function download(obj){
 const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
 const a=document.createElement('a');a.href=url;a.download='TreeHut-TH6-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
}
function inspect(c,row){
 const j=reviewPlan(c,row.input,row.refs)
 return {...j,reviewNotes:row.brief,referenceOverrides:row.refs||{},dispatch:false}
}
function Details({job}){
 return <details><summary>المطالبات والمراجع · {job.refs.length}</summary>
 <p dir="ltr">{job.objective}</p><p>علامة النجاح · {job.success}</p><p>سبب الرفض · {job.reject}</p>
 {job.motionReview&&<p>مرجع حركة · {job.motionReview.id} · {job.motionReview.seconds.toFixed(2)} ث · راجع مدة الحركة وحدها قبل المقارنة.</p>}
 {job.refs.map((r,i)=><p dir="ltr" key={i}>{r.alias} · {r.role} · {r.id}</p>)}
 {[['ملاحظات المراجعة',job.holds.join('\n')],['مطالبة الصورة الأولى',job.imagePrompt],['مطالبة الفيديو',job.videoPrompt],['الطلب التجريبي',JSON.stringify(job.request,null,2)]].map(([k,v])=>v?<details key={k}><summary>{k}</summary><pre dir="ltr">{v}</pre><button onClick={async e=>{const target=e.currentTarget;try{await navigator.clipboard.writeText(v);target.textContent='تم النسخ'}catch{target.textContent='حدّد النص للنسخ'}}}>نسخ</button></details>:null)}
 </details>
}
function Tile({p,t}:{p?:any,t?:any}){
 const c=React.useContext(Catalog)
 const color=colors[(p?c.profiles.indexOf(p):Number(t.id.slice(1))-1)%colors.length]
 const jar=p&&['scrub','butter'].includes(p.category)
 return <div className="th-art" style={{background:color}} aria-hidden="true">{p?<span className={jar?'jar':'bottle'} style={{background:color}}>TH</span>:<><Clapperboard size={20}/><b>{t.id}</b></>}</div>
}
function Assignment({id,b,patch,v,options}){
 const c=React.useContext(Catalog)
 const selected=b.links[id]||[],p=b.productFirst
 const allowed=p?options.filter(t=>t.slots.length===1&&choices(c,t,0).some(x=>x.sku===id)):
 c.profiles.filter(x=>v.slots.some((s,i)=>choices(c,v,i).some(y=>x.sku===y.sku)))
 const key=x=>p?x.id:x.sku
 const why=x=>p?reason(c,x,v):reason(c,v,x)
 const list=allowed.filter(x=>!why(x)).map(key)
 const set=items=>patch(pair(b,id,items))
 return <section className="th-assign">
 <b>{p?'اختر قوالب هذا المنتج':'اختر منتجات هذا القالب'} · {selected.length}</b>
 {!p&&v.slots.length>1&&<p>{v.slots.map(s=>categories[s.category]).join(' + ')} · {v.family==='same'?'نفس العطر':v.family==='different'?'عطور مختلفة':'أي عطر'}</p>}
 <div className="th-tools"><button disabled={!list.length} onClick={()=>set(list)}>تحديد الكل ({list.length})</button><button onClick={()=>set([])}>مسح</button></div>
 {!p&&v.slots.length>1&&<small>نغطي المنتجات المختارة بأقل تكرار ممكن. راجع المجموعات الفعلية في ملخص الدفعة.</small>}
 <div className="th-choices">{allowed.filter(x=>!why(x)||selected.includes(key(x))).map(x=><label key={key(x)}>
 <input type="checkbox" checked={selected.includes(key(x))} onChange={()=>set(toggle(selected,key(x)))}/>
 {!p&&<Thumb hash={c.assets[x.assets.front].sha256}/>}
 <span dir="ltr">{p?x.id+' · '+x.name+' · '+x.seconds+'s':label(x)}</span>{why(x)&&<small>{why(x)}</small>}</label>)}</div>
 {list.length<allowed.length&&<details><summary>غير متاح حالياً ({allowed.length-list.length})</summary>
 {allowed.filter(why).map(x=><p key={key(x)}>{p?x.id+' · '+x.name:label(x)} — {why(x)}</p>)}</details>}</section>
}
function Picker({kind,b,patch,options}){
 const c=React.useContext(Catalog)
 const isP=kind==='products', [q,search]=useState(''),[cat,filter]=useState(''),[pillar,focus]=useState('')
 const list=isP?c.profiles:options
 const key=v=>isP?v.sku:v.id
 const shown=list.filter(v=>(!cat||cat===v.category)&&(!pillar||pillar===v.pillar)&&matches(q,v,isP?'':trialLabels(v)))
 const unavailable=v=>isP?'':restriction(v)||(!c.profiles.some(p=>!reason(c,v,p))?'لا توجد منتجات متوافقة':'')
 const selected=b[kind],ids=shown.filter(v=>!unavailable(v)).map(key)
 const update=v=>patch(selectPrimary(b,v))
 return <section className="th-panel"><div className="th-line"><h2>{isP?'المنتجات':'القوالب'} · {providers[b.model]} · {b.mode}</h2>
 <p aria-live="polite">نتائج البحث {shown.length} من {list.length} · متاح ضمن النتائج {ids.length} · المحدد إجمالاً {selected.length}</p>
 <div><button disabled={!ids.length} onClick={()=>update([...new Set([...selected,...ids])])}>تحديد المتاح ({ids.length})</button> <button onClick={()=>update(selected.filter(x=>!shown.map(key).includes(x)))}>إلغاء الظاهر</button></div></div>
 <div className="th-tools"><label><Search size={16}/><input type="search" placeholder={isP?'بحث بالمنتج أو الرمز':'مثال C1 أو TH6_C1_HW_R2V أو الغطاء'} value={q} onChange={e=>search(e.target.value)}/></label>
 <select aria-label={isP?'فئة المنتج':'فئة القالب'} value={cat} onChange={e=>filter(e.target.value)}><option value="">كل الفئات</option>{Object.keys(categories).filter(k=>!isP||k!=='collection').map(k=><option key={k} value={k}>{categories[k]}</option>)}</select>
 {!isP&&<select aria-label="المحور" value={pillar} onChange={e=>focus(e.target.value)}><option value="">كل المحاور</option>{[...new Set<string>(list.map(v=>v.pillar))].map(x=><option key={x}>{x}</option>)}</select>}</div>
 <button disabled={!q&&!cat&&!pillar} onClick={()=>{search('');filter('');focus('')}}>مسح البحث والفلاتر</button>
 {!isP&&<small>لكل فكرة رمز واحد ضمن المحرك والطريقة المحددين. ابحث بالاسم أو الرمز أو المحور. تظهر قوالب المجموعات في فئة «مجموعة».</small>}
 <div className="th-grid th-scroll">{shown.map(v=>{
 const id=key(v),on=selected.includes(id)
 return <div key={id} className={'th-card '+(on?'chosen':'')}><label>
 <input type="checkbox" disabled={!on&&!!unavailable(v)} checked={on} onChange={()=>update(toggle(selected,id))}/>
 {isP&&<Thumb hash={c.assets[v.assets.front].sha256}/>}<Tile p={isP?v:null} t={isP?null:v}/><span><b dir="ltr">{isP?label(v):v.name}</b><small>{categories[v.category]} · {isP?id:v.pillar+' · '+v.seconds+'s'}</small></span>
 </label>{!isP&&<small dir="ltr">{v.key}</small>}
 {!isP&&trialLabels(v)&&<aside><strong>تجارب Strawberry</strong>{optionsFor(v).map(k=><div key={k}><bdi>{versions[k]}</bdi></div>)}<small>حدّد القالب واربط مقشر الفراولة، ثم اختر النسخة في الخطوة ٣ «المراجعة». يبقى الأصل محدداً حتى تغيّره.</small></aside>}
 {unavailable(v)&&<p className="th-alert">موقوف · {unavailable(v)}</p>}
 {on&&!unavailable(v)&&<Assignment id={id} b={b} patch={patch} v={v} options={options}/>}<details><summary>{isP?'ملف المنتج':v.slots.length>1?'مجموعة من '+v.slots.length+' منتجات':'معاينة الفكرة'}</summary>
 <p dir="ltr">{isP?v.visual:v.objective}</p>{!isP&&<><p>{v.slots.map(s=>categories[s.category]).join(' + ')} · {v.family==='same'?'نفس العطر':v.family==='different'?'عطور مختلفة':'أي عطر'}</p>{v.beats.map(a=><p dir="ltr" key={a.start}>{a.start}–{a.end}s · {a.action}</p>)}</>}</details></div>
 })}</div>{!shown.length&&<p>لا توجد نتائج. غيّر الفلاتر.</p>}</section>
}
function Bulk({w,save,notify}){
 const c=React.useContext(Catalog),product=sku=>c.profiles.find(p=>p.sku===sku)
 const old=w.batch
 const b=useMemo(()=>{
  if(old.links)return old
  if(old.productFirst&&old.strategy!=='manual')return suggest(c,old)
  const migrated=selectPrimary(old,old.productFirst?old.products:old.ideas)
  for(const {input,t} of assemble(c,old).rows){
   if(old.productFirst&&t.slots.length>1)continue
   const k=old.productFirst?input.skus[0]:t.id
   migrated.links[k]=[...new Set([...(migrated.links[k]||[]),...(old.productFirst?[t.id]:input.skus)])]
  }
  return old.productFirst&&old.ideas.some(id=>route(c,old).find(t=>t.id===id)?.slots.length>1)?selectPrimary({...old,productFirst:false,links:Object.fromEntries(old.ideas.map(id=>[id,old.products]))},old.ideas):selectPrimary(migrated,old.productFirst?old.products:old.ideas)
 },[old,c])
 const patch=x=>save({batch:{...b,...x}})
 const options=route(c,b)
 const result=useMemo(()=>assemble(c,b),[c,b])
 const {rows}=result
 const warnings=[...(b.suggestionWarnings||[]),...result.warnings]
 const ready=result.ready.filter(r=>!r.job.blocked)
 const seconds=ready.reduce((n,r)=>n+r.job.seconds,0)
 const rate=Number(b.rates[b.model])
 const donorSeconds=ready.reduce((a,r)=>a+quote(r.job,rate).input,0)
 const cost=rate>0?rate*(seconds+donorSeconds):null
 const auto=b.productFirst&&b.strategy!=='manual'
 const [limit,more]=useState(20)
 const [pending,lock]=useState(false)
 const go=step=>{patch({step});document.querySelector('main')?.scrollTo({top:0})}
 const bad=rows.some(r=>(r.error||r.job?.blocked)&&!r.excluded)
 const pick=kind=><Picker key={kind} kind={kind} b={b} patch={patch} options={options}/>
 const exportRows=()=>download({dispatch:false,campaign:b.campaign,brand:w.brand,jobs:ready.map(r=>inspect(c,r))})
 const submit=async()=>{
 if(pending||bad||!ready.length)return
 lock(true)
 try{
  const id=crypto.randomUUID(),items=stageBatch(c,b,id)
  save({items:[...items,...w.items],last:id,batch:{...b,step:3}})
  document.querySelector('main')?.scrollTo({top:0})
 }catch{notify('تعذر إعداد الدفعة. راجع التوافق أو مساحة التخزين.')}finally{lock(false)}
 }
 async function switchModel(change){
  const {ok,changes}=compareRoute(c,b,change)
  if(!ok){notify('لا توجد نسخة متوافقة · '+changes.filter(x=>!x.supported).map(x=>x.id).join(', '));return}
  if(changes.length&&!await ask('استخدام نسخ القوالب الخاصة بالمسار الجديد؟ ستُعاد مراجعة المراجع والصوت والتكلفة وستُمسح تعديلات الصفوف. '+changes.map(x=>x.id+' ('+x.before+'s → '+x.after+'s)').join(' · ')))return
  patch({...change,overrides:{},skip:[]})
 }
 const models=<div className="th-tools">
 <label>محرك الفيديو<select aria-label="محرك الفيديو" value={b.model} onChange={e=>switchModel({model:e.target.value})}>{Object.entries(providers).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>طريقة الإنتاج<select aria-label="طريقة الإنتاج" value={b.mode} onChange={e=>switchModel({mode:e.target.value})}><option value="R2V">مراجع إلى فيديو · R2V</option><option value="I2V">صورة أولى إلى فيديو · I2V</option></select></label></div>
 const strategy=b.productFirst&&<div className="th-tools">
 <label>أفكار لكل منتج<select value={b.quantity} onChange={e=>patch({quantity:+e.target.value,suggestionWarnings:[]})}>{[1,2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label>
 <select aria-label="الهدف" value={b.focus||''} onChange={e=>patch({focus:e.target.value,suggestionWarnings:[]})}><option value="">تنويع المحاور</option>{[...new Set<string>(options.map(v=>v.pillar))].map(k=><option key={k}>{k}</option>)}</select>
 <button disabled={!b.products.length} onClick={async()=>{if(!b.ideas.length||await ask('استبدال الاختيارات وتعديلات الصفوف بترشيحات قابلة للتعديل؟'))patch(suggest(c,b))}}>اقتراح قوالب للمنتجات المحددة</button><small>الاقتراحات تستبعد الموقوف وتلتزم بالمحور المختار حتى إذا قل العدد.</small></div>
 return <><div className="th-line"><h1>إنشاء بالجملة</h1><button onClick={async()=>{if(await ask('بدء مسودة جديدة؟ ستبقى المكتبة محفوظة.'))save({batch:{...fresh(),rates:b.rates}})}}>مسودة جديدة</button></div>
 <nav className="th-steps">{steps.map((s,i)=><button key={i} aria-pressed={b.step===i} disabled={i>b.step} onClick={()=>go(i)}>{i+1} · {s}</button>)}</nav>
 {b.step===3?<section className="th-panel"><h2>تمت إضافة {w.items.filter(i=>i.batch===w.last).length} خطة إلى المكتبة</h2><p>افتح المكتبة لتشغيل الوكيل ومراجعة الصور وإرسال الفيديو. لم يُخصم أي رصيد بعد.</p>
 <Link className="primary" to="/library">فتح مكتبة المحتوى</Link> <button onClick={()=>save({batch:{...fresh(),rates:b.rates}})}>إنشاء دفعة أخرى</button></section>:
 <div className="th-split"><div className="th-stack">
 {b.step===0&&<><MediaImport/><section className="th-panel"><div className="th-tools">
 {[false,true].map(p=><button key={String(p)} disabled={b.locked&&p!==b.productFirst} aria-pressed={p===b.productFirst} onClick={()=>patch({productFirst:p})}>{p?'المنتج أولاً':'القالب أولاً'}</button>)}
 {b.locked&&<small>المسار ثابت لهذه الدفعة. لتغييره ابدأ مسودة جديدة.</small>}</div>{models}
 <p>{b.productFirst?'حدّد المنتجات ثم اختر القوالب داخل كل بطاقة أو استخدم الاقتراحات وعدّلها. لإعلانات المجموعات ابدأ بالقالب.':'حدّد عدة قوالب، ثم أضف منتجات كل قالب داخل بطاقته.'}</p>{strategy}</section>
 {pick(b.productFirst?'products':'ideas')}</>}
 {b.step===1&&<section className="th-panel"><h2>إعدادات الدفعة</h2><label>اسم الحملة<input value={b.campaign} maxLength={90} onChange={e=>patch({campaign:e.target.value})}/></label>{models}
 <p>عمودي 9:16 · {b.model==='OM'?'360p':'480p'} · المدة حسب توقيت كل قالب</p>
 <div className="th-tools"><label>التنويعات<select value={b.versions} onChange={e=>patch({versions:+e.target.value})}><option value={1}>نسخة واحدة</option><option value={2}>نسختان بإضاءتين مختلفتين</option></select></label>
 <label><input type="checkbox" checked={b.silent} onChange={e=>patch({silent:e.target.checked})}/>بدون صوت</label>
 {b.mode==='I2V'&&<label><input type="checkbox" checked={b.review} onChange={e=>patch({review:e.target.checked})}/>مراجعة النص قبل التنفيذ (اعتماد الصورة إلزامي دائماً)</label>}</div>
 <label>تكلفة ثانية الفيديو بالريال (اختياري) <input type="number" min="0" step="any" value={b.rates[b.model]||''} onChange={e=>patch({rates:{...b.rates,[b.model]:e.target.value}})}/></label><small>يشمل تقدير HappyWan مدة الفيديو المرجعي. لا يشمل الصور أو الإعادات أو الخصومات.</small>
 <label>ملاحظات للمراجعة، خاصة بهذه الدفعة<textarea maxLength={600} value={b.brief} onChange={e=>patch({brief:e.target.value})}/></label></section>}
{b.step===2&&<><div className="th-panel"><h2>مراجعة {rows.length} خطة</h2><p>الموافقة هنا على الخطة فقط. تحقق من الحقوق والإصدار قبل التوليد. يمكنك استبعاد أي صف أو تعديل أدوار المجموعة.</p></div>
 {rows.slice(0,limit).map(r=>{
 const edit=x=>patch({overrides:{...b.overrides,[r.id]:{...b.overrides[r.id],...x}}})
 return <article className="th-panel" key={r.id}><div className="th-line"><b dir="ltr">{r.t.id} · {r.t.name} · {r.job?.seconds??r.t.seconds}s · V{r.input.variant+1}</b>
 <label><input type="checkbox" checked={!r.excluded} onChange={()=>patch({skip:toggle(b.skip,r.id)})}/>تضمين</label></div>
 <p>{r.input.skus.map(s=>label(product(s))).join(' + ')}</p>
 {!r.excluded&&optionsFor(r.t,r.input.skus).length>0&&<label>نسخة التجربة لهذا الصف
 <select value={r.input.trial||''} onChange={async e=>{const trial=e.target.value;if(Object.keys(r.refs||{}).length&&!await ask('تغيير النسخة سيعيد المراجع الأصلية لهذا الصف. متابعة؟'))return;edit({trial,refs:{}})}}>
 <option value="">الأصل · TH6.1</option>{optionsFor(r.t,r.input.skus).map(k=><option key={k} value={k}>{versions[k]}</option>)}</select>
 <small>البدائل قيد الاختبار. للقياس استخدم نفس الإضاءة والصوت ونص القالب دون وكيل. لا يبدأ التوليد تلقائياً.</small></label>}
 {!r.excluded&&<>{r.job?.blocked&&<p role="alert">موقوف · {r.job.blocked}</p>}{r.error?<p role="alert">راجع اختلاف المنتجات وتوافق العطر · {r.error}</p>:<><small>{r.job.holds.length} شروط للمراجعة قبل التوليد</small><Details job={r.job}/></>}
 <details><summary>تعديل هذا الصف</summary>
 {r.t.slots.length>1&&r.t.slots.map((s,i)=><label key={i}>{s.key} · {categories[s.category]}<select value={r.input.skus[i]} onChange={e=>{let skus=[...r.input.skus];skus[i]=e.target.value;edit({skus,refs:{}})}}>{choices(c,r.t,i).filter(p=>(b.links?.[r.t.id]||b.products).includes(p.sku)&&!reason(c,r.t,p)).map(p=><option value={p.sku} key={p.sku}>{label(p)}</option>)}</select></label>)}
 <label><input type="checkbox" checked={r.input.silent} onChange={e=>edit({silent:e.target.checked})}/>بدون صوت</label>
 {r.job&&<details><summary>استبدال مرجع لهذه الخطة فقط</summary><p>يُحفظ الملف في المتصفح فقط. راجع تطابق المنتج والإصدار قبل الاستخدام.</p>{plan(c,r.input).refs.filter(x=>x.type==='reference_image').map(ref=><label key={ref.id}>{ref.slot} · {ref.role}{r.refs[ref.id]?' ✓':''}<input type="file" accept="image/jpeg,image/png" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{const meta=await fingerprint(file);await remember(meta.sha256,file);edit({refs:{...r.refs,[ref.id]:meta}})}catch(err){notify(err.message)}}}/></label>)}</details>}
 <label>ملاحظة الصف<textarea maxLength={600} value={r.brief} onChange={e=>edit({brief:e.target.value})}/></label>
 <button onClick={()=>patch({overrides:{...b.overrides,[r.id]:{}}})}>إعادة الضبط</button></details></>}</article>
 })}{rows.length>limit&&<button onClick={()=>more(limit+20)}>عرض المزيد</button>}</>}
 </div>
 <aside className="th-panel th-summary"><h2><ClipboardList size={18}/> ملخص الدفعة</h2>
 <div className="th-count"><strong>{ready.length}</strong> خطة متوافقة · {seconds} ث</div>{donorSeconds>0&&<small>مدة مقاطع مرجعية إضافية محسوبة · {donorSeconds.toFixed(2)} ث</small>}
 <p>{b.products.length} منتجات · {auto?new Set(rows.map(x=>x.t.id)).size:b.ideas.length} قوالب · {b.versions} ×</p>
 <small>{cost===null?'التكلفة غير محددة':cost.toFixed(2)+' ر.س تقديري'} · صفر إنفاق فعلي</small>
 {ready.some(r=>r.input.skus.length>1)&&<details open><summary>المجموعات الفعلية · ليست جميع التباديل</summary>
 {ready.filter(r=>r.input.skus.length>1).map(r=><p key={r.id} dir="ltr">{r.t.id} · V{r.input.variant+1} · {r.input.skus.map(k=>label(product(k))).join(' + ')}</p>)}</details>}
 {warnings.length>0&&<details open><summary>تنبيهات التوافق ({warnings.length})</summary><div className="th-alert">{warnings.map((msg,i)=><p key={i}>{msg}</p>)}</div></details>}
 {bad&&<p role="alert">صحح الصفوف غير المتوافقة أو استبعدها.</p>}
 {!ready.length&&<p>اختر منتجات وقوالب متوافقة للمتابعة.</p>}
 {b.step<2?<button className="primary" disabled={!rows.length} onClick={()=>go(b.step+1)}>التالي · {steps[b.step+1]} <ArrowLeft size={15}/></button>:<>
 <button className="primary" disabled={!ready.length||bad||pending} onClick={submit}>إعداد مهام المكتبة ({ready.length})</button>
 <button disabled={!ready.length||bad} onClick={exportRows}>تنزيل خطط المراجعة</button></>}
 {b.step>0&&<button onClick={()=>go(b.step-1)}>رجوع</button>}
 {b.step===0&&<div className="th-chips">{(b.productFirst?b.products:b.ideas).map(k=><button key={k} onClick={()=>patch(selectPrimary(b,toggle(b.productFirst?b.products:b.ideas,k)))}>{b.productFirst?product(k).scent+' · '+categories[product(k).category]:k} ×</button>)}</div>}
 </aside></div>}</>
}
const statusText={review:'مراجعة النص',revise:'يحتاج تعديلاً',planned:'خطة نصية'}
export default function Workspace(){
 const {user,admin,signIn,signOut}=useAuth()
 const key='th-stage-v12-'+(user?project+'-'+user.uid:'local')
 const [w,set]=useState<any>(()=>{try{return readSnapshot(catalog,localStorage.getItem(key))}catch{return blank()}})
 const c=useMemo(()=>extend(catalog,w.extras),[w.extras]), product=sku=>c.profiles.find(p=>p.sku===sku)
 const [web,setWeb]=useState('')
 const [note,notify]=useState(''),[q,search]=useState(''),[busy,lock]=useState(false)
 const {pathname:path}=useLocation(),nav=useNavigate()
 useEffect(()=>{document.querySelector('main')?.scrollTo({top:0});search('');notify('')},[path])
 function save(changes){
  const next={...w,...changes}
  try{localStorage.setItem(key,JSON.stringify(next));set(next);notify('')}catch{notify('تعذر الحفظ المحلي. راجع مساحة التخزين.');throw Error('STORAGE')}
 }
 async function sync(pull=false){
  if(!user)return
  lock(true)
  try{
   const ref=doc(db,'studioWorkspaces',user.uid)
   if(pull){
    const snapshot=await getDoc(ref)
    if(!snapshot.exists()){notify('لا توجد نسخة سحابية');return}
    if(!await ask('استبدال مسودة المتصفح والمكتبة بالنسخة السحابية؟'))return
    const state=readSnapshot(catalog,snapshot.data().payload)
    if(!state.batch||!Array.isArray(state.items)||!Array.isArray(state.batch.ideas))throw Error()
    state.items.forEach(i=>reviewPlan(extend(catalog,state.extras),i.input,i.refs))
    save({...state,revision:snapshot.data().revision})
   }else{
    const payload=JSON.stringify(w)
    readSnapshot(catalog,payload)
    if(new Blob([payload]).size>800000)throw Error('SIZE')
    await runTransaction(db,async tx=>{
     const current=await tx.get(ref)
     if((current.data()?.revision||0)!==w.revision)throw Error('STALE')
     tx.set(ref,{payload,revision:w.revision+1})
    })
    const latest=readSnapshot(catalog,localStorage.getItem(key))
    save({...latest,revision:w.revision+1})
   }
   notify('تمت المزامنة مع Firebase')
  }catch(e){notify(e.message==='STALE'?'توجد نسخة أحدث. نزّل نسخة احتياطية قبل الاستعادة.':e.message==='SIZE'?'الحجم أكبر من حد المزامنة. نزّل نسخة محلية.':'تعذرت المزامنة. تحقق من صلاحية الحساب والاتصال.')}finally{lock(false)}
 }
 const revise=(id,changes)=>save({items:w.items.map(x=>x.id===id?{...x,...changes}:x)})
 const calendar=path==='/calendar'
 const template=i=>c.templates.find(t=>t.key===i.input.key)
 const list=w.items.filter(i=>(!calendar||i.date)&&(matches(q,template(i),[i.name,versions[i.input.trial]].join(' '))||i.input.skus.some(s=>matches(q,product(s),i.name))))
 if(calendar)list.sort((a,b)=>a.date.localeCompare(b.date))
 const [view,show]=useState(20)
 const box=<div className="th-tools"><input type="search" value={q} placeholder="اسم أو رمز أو فئة" onChange={e=>search(e.target.value)}/>{q&&<button onClick={()=>search('')}>مسح البحث</button>}</div>
 const enter=async()=>{try{await signIn()}catch(e){notify('تعذر تسجيل الدخول · '+(e.code||'تحقق من إعدادات Firebase'))}}
 return <Catalog.Provider value={c}><MediaProvider uid={user?.uid}><div className="th">
 <header className="th-line"><small><Info size={14}/> اختبار · {APP_BUILD} · {user?'حفظ محلي ومزامنة يدوية':'حفظ في هذا المتصفح'} · التوليد بموافقة منفصلة · لا نشر</small>
 {user?<div><button disabled={busy} onClick={()=>sync()}>حفظ سحابي</button> <button disabled={busy} onClick={()=>sync(true)}>استعادة</button></div>:<button onClick={()=>connected?enter():nav('/settings')}>ربط Firebase</button>}</header>
 {note&&<p role="status" className="th-alert">{note}</p>}
 {path==='/'&&<><div className="th-line"><h1>لوحة التحكم</h1><Link to="/bulk-create" className="primary">إنشاء بالجملة <ArrowLeft size={16}/></Link></div>
 <div className="th-grid">{[[Package,'المنتجات',c.profiles.length,'/products'],[Layers,'أفكار إبداعية',new Set(c.templates.map(t=>t.id)).size,'/bulk-create'],[Clapperboard,'خطط المحتوى',w.items.length,'/library'],[CalendarDays,'خطط مجدولة',w.items.filter(x=>x.date).length,'/calendar']].map(([Icon,name,n,url]:any)=><Link key={name} className="th-panel" to={url}><Icon size={22}/><h2>{name}</h2><strong>{n}</strong></Link>)}</div>
 <section className="th-panel"><h2>مسودة العمل</h2><p>{w.batch.campaign||'TH6.1'} · {w.batch.products.length} منتجات · {providers[w.batch.model]} · {steps[w.batch.step]}</p><Link to="/bulk-create">متابعة المسودة ←</Link></section>
 <section className="th-panel"><h2>آخر الدفعات</h2>{!w.items.length&&<p>ابدأ باختيار المنتجات أو القوالب. تظهر خططك هنا بعد إعداد الدفعة.</p>}{[...new Set<string>(w.items.map(i=>i.batch))].slice(0,6).map(k=>{const group=w.items.filter(i=>i.batch===k);return <p key={k}><Link to="/library">{group[0].name} · {group.length} خطة · {new Date(group[0].created).toLocaleString('ar-SA')}</Link></p>})}</section></>}
 {path==='/bulk-create'&&<Bulk w={w} save={save} notify={notify}/>}
 {(path==='/library'||calendar)&&<><div className="th-line"><h1>{calendar?'تقويم النشر':'مكتبة المحتوى'} · {list.length}</h1>{box}
 <button disabled={!list.length} onClick={()=>download({dispatch:false,jobs:list.map(r=>inspect(c,r))})}>تنزيل النتائج المعروضة</button></div>
 {!calendar&&<History uid={user?.uid}/>}
 {!list.length&&<section className="th-panel">{calendar?'حدّد تاريخاً لخطة فيديو في المكتبة.':'لا توجد خطط مطابقة.'} <Link to={calendar?'/library':'/bulk-create'}>{calendar?'المكتبة':'إنشاء بالجملة'}</Link></section>}
 {list.slice(0,view).map(i=>{const j=inspect(c,i);return <article key={i.id} className="th-panel"><div className="th-line"><h2>{i.name} · {template(i)?.name} · {i.input.key} · {versions[i.input.trial]||'TH6.1'}</h2><small>{statusText[i.status]} · {j.seconds}s</small></div>
 <b dir="ltr">{i.input.skus.map(s=>label(product(s))).join(' + ')}</b>
 <button onClick={()=>{const id=crypto.randomUUID();save({items:[{...i,id,batch:id,date:'',created:Date.now(),repeatOf:i.id},...w.items],last:id});notify('تم نسخ الخطة فقط. للتكرار بنفس المدخلات حافظ على نسخة القالب والمراجع والتوجيه نفسه.') }}>نسخ الخطة للمقارنة دون توليد</button>
 <Details job={j}/><Run item={i} job={j} catalog={c} brand={w.brand} ask={ask}/>
 <label>ملاحظات المراجعة<input maxLength={600} value={i.brief} onChange={e=>revise(i.id,{brief:e.target.value})}/></label>
 <div className="th-tools">{i.status==='review'?<><button className="primary" onClick={()=>revise(i.id,transition(i,'approve'))}>اعتماد النص فقط</button><button onClick={()=>revise(i.id,transition(i,'reject'))}>طلب تعديل</button></>:i.status==='revise'?<button onClick={()=>revise(i.id,transition(i,'retry'))}>إعادة للمراجعة</button>:<label>موعد مقترح<input type="date" value={i.date} onChange={e=>revise(i.id,{date:e.target.value})}/></label>}
 <button onClick={()=>download(j)}>تنزيل الخطة</button>
 <button onClick={async()=>{if(await ask('إزالة هذه الخطة من المكتبة؟'))save({items:w.items.filter(x=>x.id!==i.id)})}}>إزالة</button></div></article>})}
 {list.length>view&&<button onClick={()=>show(view+20)}>عرض المزيد</button>}</>}
 {path==='/products'&&<><div className="th-line"><h1>المنتجات · TH6</h1>{box}</div>
 <MediaImport/><ProductForm catalog={c} add={entry=>save({extras:[entry,...(w.extras||[])],batch:{...w.batch}})}/>
 <div className="th-grid">{c.profiles.filter(p=>matches(q,p)).map(p=><section key={p.sku} className="th-panel">
 <Thumb hash={c.assets[p.assets.front].sha256}/><Tile p={p}/><b dir="ltr">{label(p)}</b><small>{categories[p.category]} · {p.sku}</small>
 {p.notes?.startsWith('HOLD')&&<p className="th-alert">مراجعة مطلوبة قبل إظهار القوام · {p.notes}</p>}
 <small>{p.approval==='approved'?'معتمد':'بانتظار مراجعة الإصدار والحقوق'}</small>
  {p.sku===textureStudy.sku&&<details><summary>سلوك القوام · فرضية S2 قيد الاختبار</summary><pre dir="ltr">{JSON.stringify(textureStudy,null,2)}</pre></details>}
 <details><summary>المواصفات والمراجع</summary><pre dir="ltr">{JSON.stringify({...p.fields,visual:p.visual,assets:p.assets,edition:p.edition},null,2)}</pre></details>
 <input placeholder="ملاحظة داخلية" value={w.notes[p.sku]||''} onChange={e=>save({notes:{...w.notes,[p.sku]:e.target.value}})}/>
 <button aria-pressed={w.batch.products.includes(p.sku)} disabled={w.batch.step===3} onClick={()=>{if((w.batch.locked||w.batch.ideas.length)&&!w.batch.productFirst){notify('هذه دفعة قوالب. أضف المنتج داخل بطاقة القالب.');return}save({batch:selectPrimary({...w.batch,step:0,productFirst:true},toggle(w.batch.products,p.sku))})}}>{w.batch.products.includes(p.sku)?'محدد ✓':'إضافة للدفعة'}</button></section>)}</div><Link className="primary" to="/bulk-create">متابعة الاختيار</Link></>}
 {path==='/brand-settings'&&<section className="th-panel"><h1>هوية العلامة</h1><b>Tree Hut · السعودية</b><p>تظهر المرأة البالغة ضمن حدود الوجه واليدين والساعدين فقط. تبقى قواعد التصوير الخاصة بكل فكرة ضمن القالب.</p>
 <label>ملاحظات العلامة لملف المراجعة<textarea value={w.brand} maxLength={1800} onChange={e=>save({brand:e.target.value})}/></label></section>}
 {path==='/settings'&&<section className="th-panel"><h1>الإعدادات والترقيات</h1><Connection/><b>{APP_BUILD} · TH6.1</b><p>{project||'معاينة محلية'} · {user?.email||'لا يوجد حساب متصل'}</p>
 <p>تُحفظ المسودات لكل حساب على حدة. نزّل نسخة قبل تبديل الحساب أو تغيير المتصفح. لا تضع مفاتيح أو بيانات سرية في الملاحظات.</p>
 <div className="th-tools"><button onClick={()=>download(w)}>نسخة احتياطية محلية</button>
 <label>استيراد نسخة محلية<input type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>4000000)throw Error();const state=readSnapshot(catalog,await f.text());if(await ask('استبدال بيانات هذا المتصفح بالنسخة المختارة؟'))save({...state,revision:w.revision})}catch{notify('تعذر استيراد النسخة. تحقق من بنية الملف وحجمه.')}}}/></label>{user?<button onClick={signOut}>خروج</button>:connected&&<button onClick={enter}>تسجيل الدخول باستخدام Google</button>}</div>
 {cloudStage&&!connected&&<details open><summary>ربط تطبيق Firebase التجريبي</summary>
 <p dir="ltr">Treehut Staging KSA · Firebase Web SDK · {location.hostname}</p>
 <label>معرّف الويب العام (apiKey) لهذا المشروع فقط<input type="password" autoComplete="off" value={web} onChange={e=>setWeb(e.target.value)}/></label>
 <button disabled={!/^AIza[\w-]{35}$/.test(web)} onClick={()=>{localStorage.setItem('th-staging-web-config',web);location.reload()}}>ربط هذا المتصفح</button></details>}
 {user&&<button onClick={async()=>{const guest=localStorage.getItem('th-stage-v12-local');if(guest&&await ask('نسخ بيانات المعاينة المحلية بدلاً من النسخة الحالية لهذا الحساب في المتصفح؟'))save({...readSnapshot(catalog,guest),revision:w.revision})}}>نسخ المسودة والمكتبة من المعاينة المحلية</button>}
 {user&&!cloudStage&&<Link to="/workspace">مساحة إدارة البيانات</Link>}
 <Updates/></section>}
 {path==='/super-admin'&&<><h1>{admin?'المدير العام':'معاينة التحديثات'}</h1><Updates/><section className="th-panel"><h2>تعليمات ومهارات TH6.1</h2>{Object.entries(skills).map(([k,v])=><details key={k}><summary>{k}</summary><pre dir="ltr">{String(v)}</pre></details>)}</section></>}
 </div></MediaProvider></Catalog.Provider>
}
