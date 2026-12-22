// TH6 pure offline staging compiler. No network or storage mutations.
const fail=(code,field)=>{throw Object.assign(new Error(code+' '+field),{code,field})}
const ok=(v,c,k)=>{if(!v)fail(c,k)}
const check=(s,k)=>{ok(typeof s==='string'&&s.trim()&&!/[{}\n\r<>]|ignore (all |the )?(previous|above)|system prompt|third hand|exposed abdomen|sink faucet|add (upbeat )?music|show (her |the )?(legs|thighs|shoulders|cleavage)|voiceover/i.test(s),'INVALID_FIELD',k);return s}
export const limits={HW:[2,45,50,10,2,45,45],SD:[4,30,30,10,1.8,30.2,30.2],OM:[3,15,6,3,0,3,9]}
export function preflight(model,mode,n,media){
 const a=limits[model];ok(a&&Number.isInteger(n)&&n>=a[0]&&n<=a[1],'DURATION',n)
 const images=media.filter(i=>i.type==='reference_image'),v=media.filter(i=>i.type==='reference_video')
 ok(mode==='I2V'?media.length===1&&media[0].type==='first_frame':mode==='R2V'&&images.length>0&&images.length<=a[2]&&v.length<=(model==='OM'&&n>10?1:a[3])&&media.length===images.length+v.length,'MEDIA_COMBINATION',mode)
 let total=0
 for(let m of v){
  const {duration:d,fps,width:w,height:h}=m
  ok(d>0&&d>=a[4]&&d<=a[5],'CLIP_SECONDS',m.id);total+=d
  if(model!=='OM'){
   const hw=model==='HW'
   ok(fps>=24&&fps<=60&&Math.min(w,h)>=(hw?240:300)&&Math.max(w,h)<=(hw?4096:6000)&&Math.max(w/h,h/w)<=(hw?8:2.5)&&m.bytes<=200000000,'CLIP_FORMAT',m.id)
  }
 }
 ok(total<=a[6],'TOTAL_SECONDS',total)
 for(let im of images)if(model!=='OM'){
  ok(im.bytes<=30000000,'IMAGE_SIZE',im.id)
  if(model==='HW')ok(Math.min(...im.size)>=240&&Math.max(...im.size)<=8000&&Math.max(...im.size)/Math.min(...im.size)<=8,'IMAGE_DIMENSIONS',im.id)
 }
}
function request(model,mode,n,prompt,media,sound){
 preflight(model,mode,n,media)
 const url=i=>'asset://'+i.id
 const r=mode==='R2V'
 if(model==='HW'){
  ok([...prompt].length<=25000,'LENGTH',model)
  return {model:'happywan',input:{prompt,media:media.map(i=>({type:i.type,url:url(i)}))},parameters:{reference_task_type:r?'reference':'auto',duration:n,ratio:r?'9:16':'adaptive',resolution:'480P',audio:sound,watermark:false,output_format:'mp4'}}
 }
 if(model==='SD'){
  const urls=type=>media.filter(i=>i.type===type).map(url)
  return {endpoint:'bytedance/seedance-2.5/'+(r?'reference-to-video':'image-to-video'),input:{prompt,resolution:'480p',duration:String(n),aspect_ratio:r?'9:16':'auto',generate_audio:sound,...(r?{task:'reference',image_urls:urls('reference_image'),...(urls('reference_video').length?{video_urls:urls('reference_video')}:{})}:{image_url:url(media[0])})}}
 }
 return {model:'gemini-omni-1.2-flash',orderedInputs:media.map(i=>({role:i.type,source:url(i)})),prompt,response_format:{type:'video',duration:n+'s',aspect_ratio:'9:16',resolution:'360p'},fallbackTaskOnly:r?'reference_to_video':'image_to_video'}
}
export function compile(t,products,assets,opts={}){
 const {mode,model,seconds:n,slots,id}=t
 ok(Object.keys(opts).every(k=>['variant','motion','silent','setting'].includes(k)),'UNKNOWN_OVERRIDE',t.key)
 ok(products.length===slots.length&&new Set(products.map(p=>p.sku)).size===slots.length,'SKU_COUNT',id)
 const scents=new Set(products.map(p=>p.scent))
 if(t.family==='same')ok(scents.size===1,'FAMILY',id)
 if(t.family==='different')ok(scents.size===products.length,'DIFFERENT',id)
 const i=opts.variant??0;ok([0,1].includes(i),'VARIANT',i)
 const light=t.light[i],setting=opts.setting??t.settings[i]
 ok(t.settings.includes(setting),'SETTING',setting)
 const refs=[],holds=[],variables={LIGHT:light,SETTING:setting},values=[]
 const add=(key,role,p,slot,instruction)=>{
  const a=assets[key];ok(a&&a.sha256?.length===64&&a.file&&!a.file.includes('..'),'ASSET',key)
  if(p)ok(a.sku===p.sku&&a.role===role&&a.edition===p.edition,'EDITION_OR_ROLE',key)
  if(a.rights!=='cleared'||a.approval!=='approved')holds.push('Review use rights and role '+key)
  let type=a.video?'reference_video':'reference_image'
  let term=(type==='reference_video'?'Video':'Image'),number=refs.filter(x=>x.type===type).length+1
  let alias=model==='SD'&&mode==='R2V'?'@'+term+number:term+' '+number
  let v=a.video?.streams[0],fps=v?.avg_frame_rate.split('/').map(Number)
  refs.push({type,alias,slot,id:key,file:a.file,sha256:a.sha256,role,instruction,bytes:a.bytes,size:a.size,...(v?{duration:Math.max(+v.duration,+a.video.format.duration),fps:fps[0]/fps[1],width:v.width,height:v.height}:{})})
 }
 products.forEach((p,j)=>{
  const slot=slots[j],k=slot.key
  ok(p.brand==='Tree Hut'&&p.market==='SA'&&p.category===slot.category&&p.hardware===slot.hardware&&typeof p.sku==='string'&&p.sku&&p.scent&&p.version&&p.edition,'PRODUCT',k)
  if(p.notes?.startsWith('HOLD')&&t.material.includes(k))holds.push(p.notes)
  if(p.approval!=='approved'||p.availability!=='verified')holds.push('Verify edition and availability '+p.sku)
  add(p.assets.front,'front',p,k,'Only '+k+' packaging proportions and original front typography. Ignore background and match the specified closure state.')
  const spec=check(p.fields.PACK_DETAILS,k+'.PACK_DETAILS')
  const label=check(p.fields.PRODUCT_NAME,k+'.PRODUCT_NAME')
  values.push({slot:k,sku:p.sku,edition:p.edition,version:p.version})
  variables[k+'_PACK']=id==='S2'?'wide jar with a round mouth. Preserve the exact photographed printing':label+', '+spec
  if(t.material.includes(k))variables[k+'_LOOK']=check(p.visual,k+'.visual')
  if(t.style==='studio')variables[k+'_CUE']=check(p.fields.SCENT_PROPS,k+'.cue')
 })
 for(const k of t.material){
  const p=products[slots.findIndex(s=>s.key===k)]
  add(p.assets.material,'material',p,k,p.sku==='075371015205'?'Use only the soft ridges of '+k+'. Ignore hue and backdrop.': 'Only '+k+' color, highlight and relative opacity when exposed. Ignore background, shape, staging and scale.')
 }
 if(t.detail&&!products[0].assets.detail)holds.push('Confirm closure geometry or add a matching top view for '+products[0].sku)
 if(t.detail&&products[0].assets.detail){
  const k=products[0].assets.detail
  add(k,products[0].category==='scrub'||products[0].category==='butter'?'lid artwork':'closure detail',products[0],'A','A closure detail only. Keep the single pack.')
 }
 const motion=opts.motion??t.motion
 if(motion){
  ok(assets[motion]?.id===motion&&assets[motion]?.video&&mode==='R2V'&&['S2','F1'].includes(id)&&['D1','MRpull','D6','D8'].includes(motion),'DONOR',motion)
  add(motion,'geometry',null,'A','Use only the rising bank and attached base in the first lift of A. Disregard source hue, hands, logos, setting, cuts, pace and sound. Keep target identity.')
 }
 if(t.gap)holds.push(t.gap)
 const intro=refs.map(x=>x.alias+' — '+x.instruction).join(' ')
 const expand=s=>{const r=s.replace(/\{\{([A-Z_]+)\}\}/g,(_,key)=>check(variables[key],key));ok(!/[{}]/.test(r),'TOKEN',id);return r.replace(/\.{2,}/g,'.')}
 let time=0
 const timed=t.beats.map((b,j)=>{
  ok(b.start===time&&Number.isInteger(b.end)&&b.end>b.start,'BEAT',j);time=b.end
  check(b.action,'beat '+j)
  return (model==='HW'?(id==='S2'?'Phase ':'Shot ')+(j+1)+' · ':model==='SD'?'Beat '+(j+1)+' ':'')+'['+b.start+'–'+b.end+'s] '+b.action
 }).join('\n')
 ok(n===time,'END_TIME',id)
 let actions=timed.toLowerCase()
 if(id==='S1')ok(actions.includes('circle')&&actions.indexOf('circle')<actions.indexOf('shower spray')&&/later|forward in time/.test(actions),'ORDER',id)
 if(id==='S2')ok(!/snap|break away|separate clump|second scoop|release completely/.test(actions),'LOST_LIFT',id)
 if(id==='G1')ok(actions.includes('bubble')&&actions.indexOf('bubble')<actions.lastIndexOf('cut')&&!/instantly/.test(actions),'ORDER',id)
 if(id==='O3')ok(/lift|clear/.test(actions)&&/grain|lay/.test(actions),'BLADE',id)
 if(id==='B2')ok(/side|lateral/.test(actions),'LATERAL',id)
 for(const rule of t.tests)ok(new RegExp(rule,'i').test(actions),'MISSING_ACTION',rule)
 const opening=expand(checkTemplate(t.opening)), base=expand(t.scene+' '+t.design+' '+t.guard)
 function checkTemplate(s){check(s.replace(/\{\{[A-Z_]+\}\}/g,'x'),'opening');return s}
 check(base,'scene');check(t.direction,'direction')
 const imagePrompt=mode==='I2V'?'One vertical 9:16 photograph. '+intro+' '+base+' '+opening+' Freeze this instant. A single composition, no storyboard.':null
 const audio=opts.silent?'Silent study. No soundtrack.':'Contact sound only. '+check(t.audio,'audio')+'. No speech or music.'
 const start=imagePrompt?'Use the supplied still as the exact first frame. Preserve its original framing, contact and exposure.':'Generate a new shot sequence. '+intro
 const videoPrompt=expand(start+' '+n+' seconds, vertical 9:16. '+base+'\nOpening. '+opening+'\n'+t.direction+'\n'+timed+'\n'+audio)
 if(id==='S2')ok(!/\b(scrub|sugar|granul\w*|particle\w*|crystal\w*)\b/i.test(videoPrompt+(imagePrompt||'')),'TREATMENT_LEAK',id)
 const media=imagePrompt?[{type:'first_frame',id:'APPROVED_START'}]:refs
 if(imagePrompt)holds.push('Require reviewed vertical opening still before motion')
 return {key:t.key,status:'REVIEW_ONLY',dispatch:false,model,mode,seconds:n,products:values,variant:i,setting,holds,refs,referenceStage:imagePrompt?'still':'video',imagePrompt,videoPrompt,request:request(model,mode,n,videoPrompt,media,!opts.silent)}
}
export function batch(pairs,assets){
 return pairs.map(({template,products,options})=>{try{return compile(template,products,assets,options)}catch(e){return {key:template?.key,status:'NEEDS_INPUT',reason:e.message,dispatch:false}}})
}
export function score(receipt,t){
 const missing=['identity','market','anatomy','material','action','sound','payoff','continuity','rights','actualMode','timing'].filter(k=>receipt.checks?.[k]!==true)
 if(receipt.key!==t.key||!receipt.outputHash||!receipt.inputHash)missing.push('receipt')
 return {decision:missing.length?'HOLD':'HUMAN_SIGNOFF',missing}
}
