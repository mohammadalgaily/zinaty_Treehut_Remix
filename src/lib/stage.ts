// Fail closed until an independent staging project is explicitly configured.
const env=(import.meta as any).env
export const project = String(env.VITE_TH_STAGING_PROJECT || 'treehut-staging-ksa')
export const localStage = project==='demo-treehut-stage' && ['127.0.0.1','localhost'].includes(location.hostname)
export const cloudStage=project==='treehut-staging-ksa'
export function browserKey(){
 try{return localStorage.getItem('th-staging-web-config')||''}catch{return ''}
}
const webKey=env.VITE_TH_FIREBASE_WEB_KEY||(cloudStage?browserKey():'')
const webId=cloudStage?'1:994400501346:web:73f46fa85384aaffcb9b3b':env.VITE_TH_FIREBASE_APP_ID
export const connected = localStage || (/^treehut-staging-[a-z0-9-]{3,13}$/.test(project)&&!!webId&&!!webKey)
export const firebaseOptions = {projectId:connected?project:'demo-treehut-preview',appId:localStage||!connected?'1:123:web:abc':webId,apiKey:localStage||!connected?'demo-only':webKey,authDomain:connected?project+'.firebaseapp.com':'localhost'}
