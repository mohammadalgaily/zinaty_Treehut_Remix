import React,{useEffect,useState,createContext,useContext} from 'react'
import {User,onAuthStateChanged} from 'firebase/auth'
import {realAuth,signInWithGoogle,logOut} from './firebase'
import {db} from './firebase'
import {doc,getDocFromServer} from 'firebase/firestore'
import {cloudStage,connected} from './stage'
import {apiFetch} from './apiFetch'
type Session={user:User|null;loading:boolean;admin:boolean;signIn:()=>Promise<void>;signOut:()=>Promise<void>}
const Context=createContext<Session|undefined>(undefined)
export const useAuth=()=>{const state=useContext(Context);if(!state)throw Error('Missing provider');return state}
export function AuthProvider({children}:{children:React.ReactNode}){
 const [session,set]=useState<{user:User|null;admin:boolean;loading:boolean}>({user:null,admin:false,loading:true})
 const [error,notice]=useState(false)
 useEffect(()=>{
   let epoch=0
   const closed={user:null,admin:false,loading:false}
   const unsub=onAuthStateChanged(realAuth,async user=>{
     const ticket=++epoch
     notice(false)
     if(!user||!connected){set(closed);return}
     set({...closed,loading:true})
     try{
       if(cloudStage){
         await getDocFromServer(doc(db,'studioWorkspaces',user.uid))
         if(ticket===epoch)set({user,admin:false,loading:false})
         return
       }
       const resp=await apiFetch('/api/session')
       if(!resp.ok)throw Error()
       const data=await resp.json()
       if(data.uid!==user.uid||data.workspace!=='treehut-sa')throw Error()
       if(ticket===epoch)set({user,admin:data.role==='admin',loading:false})
     }catch{if(ticket===epoch){set(closed);notice(true)}}
   },()=>{++epoch;set(closed);notice(true)})
   return ()=>{++epoch;unsub()}
 },[])
 return <Context.Provider value={{...session,signIn:signInWithGoogle,signOut:logOut}}>
 {error&&<p dir="rtl" role="alert" className="p-3 bg-amber-100">تعذر التحقق من صلاحية الوصول إلى بيئة الاختبار. <button onClick={logOut}>تسجيل الخروج</button></p>}
 {children}</Context.Provider>
}
