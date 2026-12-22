import express from 'express'
import {initializeApp,getApps} from 'firebase-admin/app'
import {getAuth} from 'firebase-admin/auth'
import {getFirestore} from 'firebase-admin/firestore'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {plan} from './src/catalog/planner.mjs'
const catalog=JSON.parse(readFileSync(new URL('./src/catalog/catalog.json',import.meta.url),'utf8'))
const workspace='treehut-sa'
export function installStaging(app) {
 const id=process.env.TH_STAGING_PROJECT
 const local=id==='demo-treehut-stage'
 const emu=process.env.FIREBASE_AUTH_EMULATOR_HOST
 const store=process.env.FIRESTORE_EMULATOR_HOST
 if(id&&(local?(emu!=='127.0.0.1:9584'||store!=='127.0.0.1:8564'):
    (!/^treehut-staging-[a-z0-9-]{3,13}$/.test(id)||!!emu||!!store)))throw Error('A dedicated staging project or the isolated emulator pair is required')
 const admin=id?(getApps().find(a=>a.name==='treehut-review')||initializeApp({projectId:id},'treehut-review')):null
 const db=admin&&getFirestore(admin)
 const auth=admin&&getAuth(admin)
 app.disable('x-powered-by')
 app.use('/api',async(req,res,next)=>{
   res.set('Cache-Control','private, no-store')
   if(!auth||!db)return res.status(503).json({error:'OFFLINE_PREVIEW'})
   const bearer=/^Bearer ([^\s]+)$/.exec(req.get('authorization')||'')
   if(!bearer)return res.status(401).json({error:'SIGN_IN_REQUIRED'})
   let token
   try{token=await auth.verifyIdToken(bearer[1],true)}catch{return res.status(401).json({error:'INVALID_SESSION'})}
   if(!token.email_verified||token.firebase?.sign_in_provider==='anonymous'||!token.uid||token.uid.includes('/'))return res.status(403).json({error:'VERIFIED_IDENTITY_REQUIRED'})
   try{
     const member=(await db.collection('workspaceMembers').doc(token.uid).get()).data()
     if(!member||member.active!==true||member.workspace!==workspace||!['admin','editor'].includes(member.role))return res.status(403).json({error:'MEMBERSHIP_REQUIRED'})
     res.locals.principal={uid:token.uid,role:member.role,workspace}
     if(member.role!=='admin'&&/^\/(admin|template-|seed-)/i.test(req.path))return res.status(403).json({error:'ADMIN_REQUIRED'})
     next()
   }catch{return res.status(503).json({error:'AUTHORIZATION_UNAVAILABLE'})}
 })
 app.get('/api/session',(_,res)=>res.json({...res.locals.principal,dispatch:false}))
 app.get('/api/admin/status',(_,res)=>res.locals.principal.role==='admin'?res.json({dispatch:false,workspace,project:id}):res.sendStatus(403))
 app.post('/api/staging/drafts',express.json({limit:'48kb'}),async(req,res)=>{
   const user=res.locals.principal
   if(!req.body||Object.keys(req.body).join()!=='items'||!Array.isArray(req.body.items)||!req.body.items.length||req.body.items.length>24)return res.status(400).json({error:'INVALID_BATCH'})
   let items
   try{
     items=req.body.items.map(i=>{
       const j=plan(catalog,i)
       return {key:j.key,skus:j.products.map(p=>p.sku),variant:j.variant,silent:i.silent??false}
     })
   }catch{return res.status(422).json({error:'INVALID_SELECTION'})}
   const snapshot={workspace,owner:user.uid,release:'TH6.1',items,dispatch:false}
   const key=createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
   try{
     await db.collection('reviewDrafts').doc(key).create(snapshot)
   }catch(e){if(e.code!==6)return res.status(503).json({error:'DRAFT_UNAVAILABLE'})}
   res.json({id:key,dispatch:false})
 })
 app.get('/api/staging/drafts/:id',async(req,res)=>{
   if(!/^[a-f0-9]{64}$/.test(req.params.id))return res.sendStatus(404)
   try{
     const doc=(await db.collection('reviewDrafts').doc(req.params.id).get()).data()
     if(!doc||doc.owner!==res.locals.principal.uid||doc.workspace!==workspace)return res.sendStatus(404)
     res.json({...doc,dispatch:false})
   }catch{res.sendStatus(503)}
 })
 app.use('/api',(_,res)=>res.status(403).json({error:'STAGING_ONLY_NO_PROVIDER_OR_LEGACY_ACCESS'}))
 app.use('/api',(err,req,res,next)=>res.status(err.status===413?413:400).json({error:'INVALID_REQUEST'}))
}
