import {realAuth} from '../lib/firebase'
let database:Promise<IDBDatabase>
function open(){
 if(!database)database=new Promise((resolve,reject)=>{
  const r=indexedDB.open('th6-media-local',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('files')
  r.onsuccess=()=>resolve(r.result)
  r.onerror=()=>reject(r.error)
 })
 return database
}
export async function cache(id:string,value?:any,uid=realAuth.currentUser?.uid||'local'):Promise<any>{
 const db=await open(),key=uid+':'+id
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('files',value===undefined?'readonly':'readwrite')
  const files=tx.objectStore('files')
  const r=value===undefined?files.get(key):files.put(value,key)
  tx.oncomplete=()=>resolve(r.result)
  tx.onabort=()=>reject(tx.error)
 })
}
export async function digest(file:Blob){
 const sha=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
 return Array.from(new Uint8Array(sha),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function remember(hash:string,file:Blob){
 if(await digest(file)!==hash)throw Error('الملف لا يطابق المرجع')
 await cache(hash,file)
}
export function readData(file:Blob):Promise<string>{
 return new Promise((resolve,reject)=>{
 const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(r.error);r.readAsDataURL(file)
 })
}
export async function importPack(file:File,assets:any,progress:(count:number)=>void){
 const uid=realAuth.currentUser?.uid||'local'
 const size=new DataView(await file.slice(0,4).arrayBuffer()).getUint32(0,true)
 if(size>60000||file.size>180000000)throw Error('ملف غير صالح')
 let pos=size+4
 const index=JSON.parse(await file.slice(4,pos).text())
 const list:any[]=Object.values(assets)
 if(index.length!==list.length)throw Error('نسخة المراجع غير متوافقة')
 const verified=[]
 for(let i=0;i<list.length;i++){
  const [hash,n]=index[i],a=list[i]
  if(hash!==a.sha256||n!==a.bytes)throw Error('الملف غير متوافق · '+a.id)
  const blob=file.slice(pos,pos+n,a.video?'video/mp4':a.file.endsWith('.png')?'image/png':'image/jpeg')
  if(await digest(blob)!==hash)throw Error('بصمة غير متوافقة · '+a.id)
  verified.push([hash,blob]);pos+=n
 }
 if(pos!==file.size)throw Error('ملف غير صالح')
 let completed=0
 for(const [hash,blob] of verified){await cache(hash,blob,uid);progress(++completed)}
 return completed
}

export async function historyKeys(uid:string):Promise<string[]>{
 const db=await open(),prefix=uid+':history:'
 return new Promise((resolve,reject)=>{
  const r=db.transaction('files').objectStore('files').getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff'))
  r.onsuccess=()=>resolve(r.result.map(k=>String(k).slice(uid.length+1)))
  r.onerror=()=>reject(r.error)
 })
}
