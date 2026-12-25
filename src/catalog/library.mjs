// Shared by the server and the preview. Pending metadata needs review, not a blanket denial.
const reasons={
 S5:'يلزم مرجع مطابق للعبوة شبه الفارغة من الداخل.',
 O3:'يلزم مرجع معتمد لحركة الشفرة واتجاه الشعر على الساعد.',
 F1:'يلزم التحقق من حركة S2 والموزعات الفردية أولاً.'
}
export function restriction(t,p,i=0){
 if(/^BLOCK\b/i.test(t.gap||''))return reasons[t.id]||t.gap
 if(p&&t.material.includes(t.slots[i].key)&&/^HOLD\b/i.test(p.notes||'')){
  return p.sku==='075371015205'?'لون زبدة كوكو كولادا يحتاج إلى تأكيد بصورة مطابقة في ضوء محايد.':p.notes
 }
 return ''
}
export function blocked(c,t,skus){
 return restriction(t)||skus.map((sku,i)=>restriction(t,c.profiles.find(p=>p.sku===sku),i)).find(Boolean)||''
}
export const categories={scrub:'مقشر',gelWash:'غسول',shaveOil:'زيت حلاقة',butter:'زبدة',collection:'مجموعة'}
const arabic={
 S1:'دائرتان تدليك شطف',S2:'الطية المتصلة سحب القوام سكوب',S3:'من يعود',S4:'صوت الغطاء',S5:'آخر ملعقة',S6:'رسالة من العبوة',
 G1:'راقب الليفة رغوة',G2:'راحة اليد',G3:'تحت الدش شطف',G4:'ترتيب الرف',G5:'في بالي',G6:'الفقاعة الأخيرة',
 O1:'نقرة واحدة',O2:'قبل الحلاقة',O3:'اتجاه الشعر',O4:'الحافة الشفافة',O5:'كدت أنسى',O6:'اختيار العطر',
 B1:'السحابة الصغيرة',B2:'تماسك القوام',B3:'العودة للصفحة كتاب',B4:'واحدة لها',B5:'إعادة التفكير',B6:'ثنائي مخفوق',
 F1:'ثلاثة قوام عطر واحد',F2:'ثنائي الاستحمام',F3:'من الدش للنعومة',F4:'الرابع المفقود',M1:'مكان لواحد آخر',M2:'اختر وبدل',M3:'المفضل',
 T1:'مغلف لك',T2:'ثنائي على قائمتي',T3:'هدية بلونين',C1:'الغطاء يرد يجيب نقرة الغطاء',C2:'نداء الألوان وردها',
 Education:'تعليم استخدام',Sensory:'حسي قوام',Humor:'فكاهة مرح',Gifting:'هدايا',Scent:'عطر رائحة',Routine:'روتين',Discovery:'اكتشاف',Campaign:'حملة',
 scrub:'سكراب تقشير',gelWash:'جل استحمام',shaveOil:'زيت الحلاقة',butter:'بودى باتر ترطيب',collection:'مجموعات',
 Strawberry:'فراولة فراوله','Coco Colada':'كوكو كولادا','Moroccan Rose':'ورد مغربي موروكان روز','Coconut Lime':'جوز الهند ليمون','Cotton Candy':'غزل البنات','Dewy Daisy':'ديوي ديزي','Peach Sorbet':'خوخ','Pink Hibiscus':'كركديه وردي','Tropic Glow':'تروبيك جلو',Vanilla:'فانيليا فانيلا',Watermelon:'بطيخ',Pineapple:'أناناس'
}
export const title=t=>arabic[t.id]||''
const normalize=x=>x.toLowerCase().replace(/[أإآ]/g,'ا').replace(/[ً-ٟـ]/g,'').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[٠-٩]/g,n=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(n))).trim()
export function matches(q,v,extra=''){
 const query=normalize(q)
 if(!query)return true
 if(!v)return false
 const raw=v.sku?[v.fields.PRODUCT_NAME,v.sku,v.scent,arabic[v.scent]]:[v.id,v.key,v.name,title(v),v.pillar,arabic[v.pillar]]
 const text=normalize([...raw,v.category,categories[v.category],arabic[v.category],extra].join(' '))
 return query.split(/\s+/).every(s=>text.includes(s))
}
