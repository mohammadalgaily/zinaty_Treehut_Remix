import {realAuth} from './firebase'
export async function apiFetch(path:string,init:RequestInit={}) {
  const target=new URL(path,window.location.origin)
  if(target.origin!==window.location.origin||!target.pathname.startsWith('/api/'))throw Error('Invalid internal API URL')
  const user=realAuth.currentUser
  if(!user)throw Error('يلزم تسجيل الدخول')
  const headers=new Headers(init.headers)
  headers.delete('x-user-api-key')
  headers.delete('x-user-fal-key')
  headers.set(target.pathname==='/api/th6/render'?'X-TH-Session':'Authorization','Bearer '+await user.getIdToken())
  return fetch(target.pathname+target.search,{...init,headers,credentials:'same-origin',redirect:'error',cache:'no-store'})
}
