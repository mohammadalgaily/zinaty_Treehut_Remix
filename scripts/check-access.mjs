import {installStaging} from '../staging.mjs'
import assert from 'node:assert/strict'
import express from 'express'
import {getApp} from 'firebase-admin/app'
import {getAuth} from 'firebase-admin/auth'
import {getFirestore} from 'firebase-admin/firestore'
import {initializeApp,deleteApp} from 'firebase/app'
import {getAuth as clientAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth'
import {getFirestore as clientDb,connectFirestoreEmulator,getDoc,doc,setDoc} from 'firebase/firestore/lite'
import {randomUUID} from 'node:crypto'
const projectId='demo-treehut-stage'
Object.assign(process.env,{TH_STAGING_PROJECT:projectId,FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9584',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8564'})
const app=express()
installStaging(app)
const server=app.listen(0,'127.0.0.1')
await new Promise(r=>server.once('listening',r))
const admin=getApp('treehut-review'),db=getFirestore(admin),auth=getAuth(admin)
const clients=[]
async function identity(role,emailVerified=true){
 const password=randomUUID(),email=randomUUID()+'@example.com'
 const {uid}=await auth.createUser({email,emailVerified,password})
 const ref=db.doc('workspaceMembers/'+uid)
 if(role)await ref.set({active:true,role,workspace:'treehut-sa'})
 const c=initializeApp({projectId,apiKey:'demo-only'},uid)
 clients.push(c)
 const client=clientAuth(c)
 connectAuthEmulator(client,'http://127.0.0.1:9584',{disableWarnings:true})
 const d=clientDb(c)
 connectFirestoreEmulator(d,'127.0.0.1',8564)
 const {user}=await signInWithEmailAndPassword(client,email,password)
 return {uid,ref,d,token:await user.getIdToken()}
}
let count=0
async function api(u,path,status,body){
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(u?{Authorization:'Bearer '+u.token}:{})},body:JSON.stringify(body)})
 assert.equal(r.status,status,path+' expected '+status+' got '+r.status)
 count++
 if(r.ok)return r.json()
}
const denied=p=>assert.rejects(p,e=>e.code==='permission-denied')
try{
 await api(null,'session',401)
 await api({token:'demo-token'},'session',401)
 const a=await identity('admin'),e=await identity('editor'),x=await identity(null),v=await identity('editor',false)
 await api(x,'session',403)
 await api(v,'session',403)
 await api(e,'session',200)
 await api(e,'admin/status',403)
 await api(a,'admin/status',200)
 for(const route of ['generate-video','generate-image','proxy-video','template-agent/chat'])await api(a,route,403,{})
 const path='staging/drafts',item={key:'TH6_S2_HW_R2V',skus:['075371002687']}
 await api(e,path,400,{items:[],owner:a.uid})
 await api(e,path,422,{items:[{...item,skus:['unknown']}]})
 await api(e,path,422,{items:[{...item,dispatch:true}]})
 const batch={items:[item]}
 const {id}=await api(e,path,200,batch)
 assert.equal((await api(e,path,200,batch)).id,id)
 assert.equal((await api(e,path+'/'+id,200)).owner,e.uid)
 await api(a,path+'/'+id,404)
 await denied(setDoc(doc(e.d,'workspaceMembers',e.uid),{role:'admin'}))
 await denied(setDoc(doc(e.d,'users',e.uid),{uid:e.uid,geminiApiKey:'test'}))
 await denied(setDoc(doc(e.d,'users',e.uid),{uid:e.uid,role:'admin'}))
 await denied(getDoc(doc(e.d,'reviewDrafts',id)))
 await denied(getDoc(doc(a.d,'video_operations',id)))
 await setDoc(doc(e.d,'posts',id),{authorId:e.uid})
 assert.equal((await getDoc(doc(e.d,'posts',id))).data().authorId,e.uid)
 await denied(getDoc(doc(a.d,'posts',id)))
 await denied(setDoc(doc(e.d,'posts',id),{authorId:a.uid}))
 await denied(setDoc(doc(e.d,'agentSkills',id),{name:'fixture'}))
 await setDoc(doc(a.d,'agentSkills',id),{name:'fixture'})
 await denied(getDoc(doc(x.d,'products',id)))
 await denied(getDoc(doc(v.d,'products',id)))
 await e.ref.update({workspace:'other'})
 await api(e,'session',403)
 await denied(getDoc(doc(e.d,'posts',id)))
 await e.ref.update({workspace:'treehut-sa',active:false})
 await api(e,'session',403)
 await denied(getDoc(doc(e.d,'posts',id)))
 await auth.updateUser(a.uid,{disabled:true})
 await api(a,'session',401)
 console.log(count+' HTTP assertions plus Firestore access tests passed')
}finally{
 server.close()
 await Promise.all(clients.map(deleteApp))
 await db.terminate()
 await admin.delete()
}
