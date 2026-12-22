import {initializeApp,deleteApp} from 'firebase/app'
import {getAuth,GoogleAuthProvider,signInWithCredential,connectAuthEmulator} from 'firebase/auth'
import {doc,getDoc,setDoc,getDocs,collection,connectFirestoreEmulator,getFirestore,setLogLevel} from 'firebase/firestore/lite'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fresh,stageBatch} from '../src/catalog/batch.mjs'
setLogLevel('silent')
const apps=[]
async function login(email){
 const a=initializeApp({apiKey:'demo-only',projectId:'demo-treehut-stage'},email)
 apps.push(a)
 const auth=getAuth(a)
 connectAuthEmulator(auth,'http://127.0.0.1:9584',{disableWarnings:true})
 const db=getFirestore(a)
 connectFirestoreEmulator(db,'127.0.0.1',8564)
 const token=JSON.stringify({sub:email,email,email_verified:true})
 const {user}=await signInWithCredential(auth,GoogleAuthProvider.credential(token))
 return {db,uid:user.uid,ref:doc(db,'studioWorkspaces',user.uid)}
}
const deny=p=>assert.rejects(p,e=>e.code==='permission-denied')
try{
 const u=await login('owner@example.com'),other=await login('other@example.com')
 const c=JSON.parse(readFileSync('src/catalog/catalog.json'))
 const b={...fresh(),products:c.profiles.filter(p=>p.category==='scrub').slice(0,5).map(p=>p.sku),ideas:['S1','S2','S3']}
 const data={revision:1,payload:JSON.stringify({batch:b,items:stageBatch(c,b,'test')})}
 assert.equal((await getDoc(u.ref)).exists(),false)
 await setDoc(u.ref,data)
 assert.equal(JSON.parse((await getDoc(u.ref)).data().payload).items.length,15)
 await deny(setDoc(other.ref,data))
 await deny(getDoc(doc(other.db,'studioWorkspaces',u.uid)))
 await deny(getDocs(collection(u.db,'studioWorkspaces')))
 await deny(setDoc(u.ref,data))
 await deny(setDoc(u.ref,{...data,revision:2,extra:true}))
 await setDoc(u.ref,{...data,revision:2})
 console.log('Owner Google login, 15-job save and restore, non-owner denial, stale write and invalid field denial passed')
}finally{await Promise.all(apps.map(deleteApp))}
