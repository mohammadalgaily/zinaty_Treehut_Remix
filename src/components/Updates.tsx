import React, { useRef, useState } from 'react';
import { APP_BUILD, TH61_SHA256 } from '../lib/release';
import { previewRelease } from '../lib/previewRelease.mjs';

export default function Updates({installed}:{installed?:{templates:number,skills:number,tools:number}}) {
  const [digest,setDigest]=useState('');
  const [summary,setSummary]=useState<ReturnType<typeof previewRelease> | null>(null);
  const [message,setMessage]=useState('');
  const revision=useRef(0);
  async function inspect(file?: File) {
    const nonce=++revision.current;
    setSummary(null);
    setDigest('');
    if(!file) {setMessage('');return}
    if(file.size>8*1024*1024){setMessage('الحد الأقصى للمعاينة ٨ ميغابايت');return}
    setMessage('جارٍ فحص الملف…');
    try {
      const bytes=await file.arrayBuffer();
      const input=JSON.parse(new TextDecoder().decode(bytes));
      const hex=crypto.subtle ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('') : '';
      if(nonce===revision.current)setDigest(hex);
      if(nonce!==revision.current)return;
      setSummary(previewRelease(input));
      setMessage('تم التحقق من بنية الملف. لم يتم تطبيق أي تغيير.');
    } catch(e) {
      if(nonce===revision.current)setMessage(e instanceof Error && /[\u0600-\u06ff]/.test(e.message) && !(e instanceof SyntaxError) ? e.message : 'ملف غير صالح. اختر ملف Staging.json من حزمة TH6.');
    }
  }
  return <section dir="rtl" className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <h2 className="font-bold text-lg">تحديثات التطبيق</h2>
      <span className="text-sm">إصدار الواجهة <bdi dir="ltr">{APP_BUILD}</bdi></span>
    </div>
    {installed && <div className="border rounded-xl p-4 border-slate-200 space-y-1">
      <h3 className="font-bold">المكتبة المعروضة حالياً</h3>
      <p className="text-sm">القوالب {installed.templates} · المهارات {installed.skills} · الأدوات {installed.tools}</p>
      <p className="text-xs text-slate-500">الأعداد تخص السجلات المحمّلة في لوحة الإدارة. الحزمة أدناه منفصلة عنها.</p>
    </div>}
    <p className="text-sm leading-7 text-slate-600">معاينة محلية لحزمة القوالب والمنتجات. اختر ملف Staging.json لفحص المسارات والتوقيت وربط المراجع. لا تُرفع الملفات ولا تُعدّل المكتبة.</p>
    <label className="block font-medium">ملف الإصدار
      <input type="file" accept=".json,application/json" className="block mt-2 w-full text-sm file:rounded-lg file:bg-emerald-50 file:text-emerald-800 file:p-3 file:border-0" onChange={e=>inspect(e.target.files?.[0])}/>
    </label>
    <p role="status" className={summary?'text-emerald-800':'text-slate-700'}>{message}</p>
    {summary && <>
      <h3 className="font-bold">محتوى الحزمة <bdi>{summary.release}</bdi></h3>
      <div className="text-sm space-y-2">
        <p className={digest===TH61_SHA256?'text-emerald-800':'text-amber-800'}>{digest===TH61_SHA256?'تطابق البصمة نسخة TH6.1 المرجعية.':digest?'الملف مختلف عن نسخة TH6.1 المرجعية. راجع مصدره قبل أي استخدام.':'تعذر حساب البصمة في هذا المتصفح.'}</p>
        {digest && <details><summary className="cursor-pointer">SHA-256</summary><code dir="ltr" className="block break-all">{digest}</code></details>}
      </div>
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Object.entries({'أفكار':summary.ideas,'مسارات':summary.routes,'منتجات':summary.products,'مراجع':summary.assets}).map(([label,value])=><div key={label} className="bg-slate-50 rounded-xl p-4"><dt className="text-xs text-slate-600">{label}</dt><dd className="font-bold text-2xl">{value}</dd></div>)}
      </dl>
      <p dir="ltr" className="text-sm text-right">Omni {summary.counts.OM} · Seedance {summary.counts.SD} · HappyWan {summary.counts.HW}</p>
      <div className="bg-amber-50 text-amber-950 p-4 rounded-xl leading-7 text-sm">
        <p>بحسب بيانات الملف، تحتاج {summary.pendingProducts} من المنتجات و{summary.pendingMedia} من المراجع إلى مراجعة.</p>
        <p>هذه معاينة فقط. لا تؤكد وجود الملفات الفعلية أو حقوق استخدامها أو تفعيل النماذج.</p>
      </div>
    </>}
  </section>;
}
