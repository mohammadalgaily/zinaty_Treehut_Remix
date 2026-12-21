// Read only. Never interpret instructions, evaluate expressions or fetch paths in the file.
export function previewRelease(d) {
  const check=(ok,reason)=>{if(!ok)throw new Error(reason)}
  check(d?.brand==='Tree Hut' && d.market==='SA' && d.dispatch===false && /^TH6\.\d+$/.test(d.release),'ملف الإصدار غير مدعوم')
  const unique=(rows,key)=>{
    check(Array.isArray(rows)&&rows.length>0,'قائمة ناقصة')
    const map=new Map()
    for(const row of rows){
      const id=row?.[key]
      check(typeof id==='string'&&id.trim()&&!map.has(id),'معرّف ناقص أو مكرر')
      map.set(id,row)
    }
    return map
  }
  const profiles=unique(d.profiles,'sku'),templates=unique(d.templates,'key'),actions=unique(d.behavior,'id')
  check(d.assets&&typeof d.assets==='object'&&!Array.isArray(d.assets),'مراجع ناقصة')
  const assets=Object.entries(d.assets)
  const ref=id=>{check(typeof id==='string'&&Object.hasOwn(d.assets,id),'مرجع غير موجود');return d.assets[id]}
  for(const [k,a] of assets){
    check(k===a.id && /^[a-f0-9]{64}$/.test(a.sha256) && /^(media|Lab\/assets)\/[\w-]+\.(jpg|png|mp4|jpeg|webp)$/i.test(a.file),'مسار أو بصمة ملف غير صالحة')
  }
  for(const p of profiles.values()){
    check(p.market==='SA' && p.brand==='Tree Hut' && p.edition && p.version,'إصدار المنتج مفقود')
    for(const key of ['front','material','detail']){
      if(key==='detail'&&!p.assets?.detail)continue
      const a=ref(p.assets?.[key])
      check(a.sku===p.sku&&a.edition===p.edition&&(key==='detail'?['closure detail','lid artwork'].includes(a.role):a.role===key),'مرجع لا يطابق المنتج')
    }
  }
  const counts={OM:0,SD:0,HW:0},ranges={OM:[3,15],SD:[4,30],HW:[2,45]},ideas=new Set()
  for(const t of templates.values()){
    check(Object.hasOwn(counts,t.model)&&['I2V','R2V'].includes(t.mode)&&t.key==='TH6_'+t.id+'_'+t.model+'_'+t.mode,'مسار غير صالح')
    const [min,max]=ranges[t.model]
    check(actions.get(t.id)?.action===t.behavior&&!!t.behavior,'سلوك غير مطابق')
    check(Number.isInteger(t.seconds)&&t.seconds>=min&&t.seconds<=max&&Array.isArray(t.beats),'مدة غير صالحة')
    let end=0
    for(const b of t.beats){
      check(b.start===end&&Number.isInteger(b.end)&&b.end>end,'توقيت غير متصل')
      end=b.end
    }
    check(end===t.seconds,'المدة لا تطابق المشاهد')
    check(Array.isArray(t.slots)&&t.slots.length&&Array.isArray(t.sample)&&t.sample.length===t.slots.length&&new Set(t.sample).size===t.sample.length,'خانات المنتج غير مطابقة')
    const scents=new Set()
    t.slots.forEach((s,i)=>{
      const p=profiles.get(t.sample[i])
      check(p&&p.hardware===s.hardware&&p.category===s.category,'عينة غير متوافقة')
      scents.add(p.scent)
    })
    check(t.family==='any'||(t.family==='same'&&scents.size===1)||(t.family==='different'&&scents.size===t.sample.length),'مجموعة عطور غير متوافقة')
    if(t.motion)check(t.mode==='R2V'&&ref(t.motion).video,'مرجع حركة غير متوافق')
    counts[t.model]++
    ideas.add(t.id)
  }
  check(templates.size===ideas.size*6&&actions.size===ideas.size,'مسارات أو مفاهيم ناقصة')
  return {release:d.release,ideas:ideas.size,routes:templates.size,products:profiles.size,assets:assets.length,counts,
    pendingMedia:assets.filter(([,a])=>a.approval!=='approved'||a.rights!=='cleared').length,
    pendingProducts:[...profiles.values()].filter(p=>p.approval!=='approved'||p.availability!=='verified').length}
}
