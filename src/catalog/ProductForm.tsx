import {remember} from './media'
import React,{useState} from 'react'
const types={scrub:['مقشر','wide_screw'],butter:['زبدة','shallow_screw'],gelWash:['غسول','hinged_flip'],shaveOil:['زيت حلاقة','pump_lateral']}
export async function fingerprint(file:File){
 if(!file||!['image/jpeg','image/png'].includes(file.type)||file.size>30000000)throw Error('استخدم صورة JPG أو PNG أصغر من 30 ميغابايت')
 const im=await createImageBitmap(file)
 const size=[im.width,im.height];im.close()
 if(Math.min(...size)<240||Math.max(...size)>8000||Math.max(...size)/Math.min(...size)>2.5)throw Error('راجع الأبعاد. استخدم صورة متوازنة بين 240 و8000 بكسل.')
 const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
 const sha256=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
 return {sha256,size,bytes:file.size,file:'media/'+sha256+(file.type==='image/png'?'.png':'.jpg'),rights:'unknown',approval:'pending'}
}
export default function ProductForm({catalog,add}){
 const [error,msg]=useState(''),[busy,lock]=useState(false)
 async function submit(e){
  e.preventDefault()
  const form=e.currentTarget, data=new FormData(form)
  const field=k=>String(data.get(k)||'').trim()
  const sku=field('sku'),category=field('category'),edition=field('edition')
  if(catalog.profiles.some(p=>p.sku===sku))return msg('هذا الرمز مسجّل بالفعل')
  lock(true);msg('')
  try{
   const assets:any={},files:any={}
   for(const k of ['front','material','detail']){
    const file=data.get(k) as File
    if(k==='detail'&&!file.size)continue
    const a=await fingerprint(file);await remember(a.sha256,file)
    if(Object.values(files).some((v:any)=>v.sha256===a.sha256))throw Error('اختر صورة مختلفة لكل دور')
    const id='local-'+sku+'-'+k+'-'+a.sha256.slice(0,12)
    const role=k==='detail'?(['scrub','butter'].includes(category)?'lid artwork':'closure detail'):k
    files[id]={...a,sku,id,edition,role};assets[k]=id
   }
   const profile={sku,category,brand:'Tree Hut',market:'SA',hardware:types[category][1],version:'TH6.1',edition,assets,scent:field('scent'),visual:field('visual'),approval:'pending',availability:'unknown',fields:{PRODUCT_NAME:field('name'),PACK_DETAILS:field('pack'),SCENT_PROPS:field('cue'),FORMULA_APPEARANCE:field('visual')}}
   add({profile,files});form.reset();msg('تمت إضافة المنتج إلى الكتالوج')
  }catch(err){msg(err.message)}finally{lock(false)}
 }
 return <details className="th-panel"><summary>إضافة منتج إلى الكتالوج التجريبي</summary>
 <p>أدخل مواصفات العبوة بالإنجليزية للمطالبات. نحفظ الملفات في المتصفح. احتفظ بالأصول محلياً.</p>
 <form onSubmit={submit} className="th-stack"><div className="th-grid">
 <select name="category" aria-label="نوع المنتج">{Object.entries(types).map(([k,[title,hardware]])=><option value={k} key={k}>{title} · {hardware}</option>)}</select>
 {Object.entries({sku:'SKU',edition:'الإصدار',name:'اسم المنتج',scent:'العطر',pack:'مواصفات العبوة والإغلاق',visual:'القوام واللون',cue:'عناصر العطر للمشاهد الإعلانية'}).map(([k,v])=><label key={k}>{v}<input required name={k} maxLength={k==='sku'?32:300} pattern={k==='sku'?'[A-Za-z0-9_]{3,32}':undefined}/></label>)}
 </div>
 {Object.entries({front:'الواجهة',material:'القوام',detail:'الغطاء (اختياري)'}).map(([k,v])=><label key={k}>{v}<input type="file" required={k!=='detail'} name={k} accept="image/jpeg,image/png"/></label>)}
 <button disabled={busy} className="primary">حفظ في الكتالوج</button><p role="status">{error}</p></form></details>
}
