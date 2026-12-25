// Immutable staging candidates. Never assign these implicitly or to a sibling route.
export const versions={
 rinse:'S1.1 · دائرتان وشطف متأخر · 12 ث',
 edge:'S2.3 · طيّة عند الحافة وقطع مبكر · D1 · 6 ث',
 clean:'C1.3 · نقرتان وضوء منتشر · 6 ث',
 lid2:'C1.2 · نقرتان وكشف القوام · 6 ث',
 bounded:'S2.1 · تحديد ارتفاع الرفعة فقط · 6 ث',
 scoop:'S2.2 · رفع قصير من أسفل وقطع · D1 · 6 ث',
 stills:'S2.2 · أرشيف المقارنة بصورتين فقط · 6 ث'
}
export const textureStudy={
 sku:'075371002687',status:'Unverified motion hypothesis · Strawberry only',
 behavior:'Dense wet coral-pink mass. Preserve closely packed bright points throughout the full depth.',
 grip:'Slide two adjacent finger pads under one shallow bank. Thumb relaxed to the side.',
 travel:'Lift diagonally just 2–3 cm above the rim, then stop.',
 failure:'Reject a thin translucent sheet, hole, string, ring, dry crumble or elastic rebound.',
 donor:'D1',validatedWindow:null,plannedLiftSeconds:2
}
export function optionsFor(t,skus){
 if(t.model!=='HW'||t.mode!=='R2V'||skus.length!==1||skus[0]!==textureStudy.sku)return []
 return t.id==='S2'?['bounded','scoop','stills','edge']:t.id==='C1'?['lid2','clean']:t.id==='S1'?['rinse']:[]
}
const beat=(start,end,action)=>({start,end,action})
// Keep legacy jobs replayable without offering the no-motion control for new plans.
export const activeTrials=(t,skus=[textureStudy.sku])=>optionsFor(t,skus).filter(k=>k!=='stills')
export const trialLabels=t=>activeTrials(t).map(k=>versions[k]).join(' · ')
export function candidate(t,products,trial){
 if(trial===undefined)return t
 if(!optionsFor(t,products.map(p=>p.sku)).includes(trial))throw Error('INCOMPATIBLE_TRIAL')
 if(trial==='clean')return {...candidate(t,products,'lid2'),light:['soft diffuse illumination from the left, even uninterrupted pastel background','warm diffuse illumination from the right, even uninterrupted pastel background']}
 if(trial==='edge')return {...candidate(t,products,'scoop'),
  objective:'See one squat connected crest before it leaves the jar.',
  opening:'An open jar fills the lower frame. Two adjacent finger pads already tucked just below the pink surface. Thumb outside the mouth.',
  direction:'Three shots with crisp cuts. Only the opening shot moves. End its motion at rim height.',
  beats:[beat(0,2,'Lift a low wave sideways just to rim level, fingers still inside the jar. The grainy crest stays connected to a wide opaque base attached below. Cut mid-motion.'),
   beat(2,4,'Hard cut to a still extreme macro of the folded ridge inside the jar. Only tiny packed wet pink grains catching the side light fill this view.'),
   beat(4,6,'Hard cut wide. One open jar alone, a low crest beside the shallow track. Front label sharp. Hold.')],
  success:'Broad attached crest at the rim, grain macro, branded jar. No detached scoop.'}
 if(trial==='rinse')return {...t,seconds:12,
  opening:'Top down shower close-up. On damp left forearm, wrist right, three fingertips already rubbing a teaspoon of scattered pink sugar grains. Open jar on shower shelf behind.',
  direction:'Real-time circular massage. Skin shows between separate damp grains. Three editorial cuts skip elapsed washing time.',
  beats:[beat(0,3,'Three joined fingertips trace one complete palm-width circle, traveling up, right, down and back left. Tiny clusters scatter across damp skin.'),
   beat(3,7,'Move toward wrist and circle again, returning to the start of this second loop. Leave a wider uneven dusting of distinct wet grains, skin visible throughout.'),
   beat(7,10,'Hard cut much later to side angle under running shower spray. Almost clean already. A few isolated grains drift away individually in water rivulets.'),
   beat(10,12,'Cut to clean wet wrist turning beside the front-facing jar on the shower shelf.')],
  success:'Two traveling circular passes, later dispersed rinse, clean wet skin and visible pack.',
  reject:'Single straight smear, oversized mound, peeling edge or continuous membrane.'}
 if(trial==='bounded')return {...t,beats:t.beats.map((b,i)=>i!==1?b:{...b,action:b.action+' Stop at most 2–3 cm above the rim.'})}
 if(trial==='lid2')return {...t,seconds:6,material:'A',
  objective:'What is behind the two taps? Reveal the unmistakable pink texture and return to a sealed pack.',
  design:'A = {{A_PACK}}. Inside only: {{A_LOOK}}.',
  guard:t.guard.split(' A stylized')[0],
  opening:'On pastel glazed tiles one sealed upright jar, front legible. A single fingertip hovers over its level gold lid.',
  direction:'Practical match cuts. The lid never moves on its own. Keep the same jar, tile position and label.',
  beats:[beat(0,2,'Two quick, gentle fingertip taps on the closed lid, then withdraw. Center the gold circle. Hold a short expectant pause.'),
    beat(2,4,'Hard match cut from the gold circle to the same size open mouth seen overhead. Lid removed off camera. A raking highlight reveals the densely packed pink surface, matching Image 2. No props.'),
    beat(4,6,'Cut back to the original front angle after closing off camera. One fully seated level lid. Hold the still, sharply legible Strawberry pack without zoom.')],
  audio:'Exactly two dry taps at fingertip contacts in shot one. Only quiet room tone after withdrawal',
  success:'Two taps reveal a matching surface on the cut, then a level closed pack. The reveal reads on mute.',
  reject:'Any hovering or tilted lid, mismatch, extra click, extra jar or illegible end label.'}
 return {...t,motion:trial==='stills'?null:'D1',
  objective:'Show a short supported fold, then let viewers see the tiny sparkling points and the mark left behind.',
  opening:'Tight three-quarter view. Left palm supports one open jar, front visible. Right fingertips angled under the near surface. Entire rim visible, lid out of view.',
  direction:'Natural speed. One supported lift followed by two hard editorial cuts. '+textureStudy.failure,
  beats:[beat(0,1,textureStudy.grip),beat(1,3,textureStudy.travel+' Keep a broad, dense base connected and attached. Cut before it thins.'),
   beat(3,4,'Cut closer to the same small uneven mound on the pads. Motionless, wet points sparkling under side light. Keep the connection below the crop.'),
   beat(4,6,'Cut to the same open jar after fingers have withdrawn off camera. A single shallow scoop mark remains. Hold the legible front and rim together.')],
  audio:'Soft dense friction during contact only. Quiet room tone across both cuts. No dripping',
  gap:'Experimental short lift. Actual Strawberry travel and timing unverified.',
  success:'Base stays thick to the first cut. Final open jar retains a shallow mark.',
  reject:textureStudy.failure}
}
export function motionReview(job){
 const clip=job.refs.find(r=>r.type==='reference_video')
 if(!clip)return null
 return {id:clip.id,seconds:clip.duration,scope:'Shape only. Never slow the source gesture to fill the spot. Use a separate payoff or a cut.',validated:false}
}
export function quote(job,rate){
 const input=job.mode==='R2V'&&job.model==='HW'?job.refs.reduce((n,r)=>n+(r.duration||0),0):0
 const units=job.seconds+input
 return {output:job.seconds,input,units,rateSAR:Number(rate)>0?Number(rate):null,estimateSAR:Number(rate)>0?Number(rate)*units:null}
}
export function filename(name,job,id){
 const safe=s=>String(s).replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,60)
 return [safe(name)||'TreeHut',job.key,job.trial||'base','V'+(job.variant+1),safe(id).slice(-12)].join('_')+'.mp4'
}
