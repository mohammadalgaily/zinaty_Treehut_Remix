import {installRender} from './render.mjs'
import express from 'express'
import path from 'node:path'
import {installStaging} from './staging.mjs'

const app = express()
installRender(app)
installStaging(app)
if (process.env.NODE_ENV === 'production') {
  const root = path.resolve('dist')
  app.use(express.static(root))
  app.get('*',(_,res)=>res.sendFile(path.join(root,'index.html')))
} else {
  const {createServer} = await import('vite')
  const vite = await createServer({server:{middlewareMode:true,fs:{
    deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/tmp_videos/**','**/firebase-applet-config.json','**/*.mp4','**/server.ts','**/staging.mjs','**/render.mjs']
  }},appType:'spa'})
  app.use(vite.middlewares)
}
app.listen(Number(process.env.PORT||3000),process.env.TH_LOCAL_ONLY==='1'?'127.0.0.1':'0.0.0.0')
