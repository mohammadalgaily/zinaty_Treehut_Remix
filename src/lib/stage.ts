// Fail closed until an independent staging project is explicitly configured.
const env=(import.meta as any).env
export const project = String(env.VITE_TH_STAGING_PROJECT || '')
export const localStage = project==='demo-treehut-stage' && ['127.0.0.1','localhost'].includes(location.hostname)
export const connected = localStage || (/^treehut-staging-[a-z0-9-]{3,13}$/.test(project)&&!!env.VITE_TH_FIREBASE_APP_ID&&!!env.VITE_TH_FIREBASE_WEB_KEY)
export const firebaseOptions = {projectId:connected?project:'demo-treehut-preview',appId:localStage||!connected?'1:123:web:abc':env.VITE_TH_FIREBASE_APP_ID,apiKey:localStage||!connected?'demo-only':env.VITE_TH_FIREBASE_WEB_KEY,authDomain:connected?project+'.firebaseapp.com':'localhost'}
