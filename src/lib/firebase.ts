import {initializeApp} from 'firebase/app'
import {connectFirestoreEmulator,getFirestore} from 'firebase/firestore'
import {connectAuthEmulator,getAuth,GoogleAuthProvider,signInWithPopup,signOut} from 'firebase/auth'
import {firebaseOptions,localStage,connected} from './stage'
const app=initializeApp(firebaseOptions)
export const db=getFirestore(app)
export const realAuth=getAuth(app)
export const auth=realAuth
if(localStage){
 connectAuthEmulator(auth,'http://127.0.0.1:9584')
 connectFirestoreEmulator(db,'127.0.0.1',8564)
}
export async function signInWithGoogle(){
 if(!connected)throw Error('STAGING_REQUIRED')
 await signInWithPopup(auth,new GoogleAuthProvider())
}
export const logOut=()=>signOut(auth)
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}
export function handleFirestoreError(error:unknown,op:OperationType,path:string|null){
 throw Error('Firestore '+op+' failed')
}
