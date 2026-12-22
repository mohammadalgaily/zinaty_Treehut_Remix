// Offline contract tests. Only the named functions run. No app boot, network or Firebase clients.
import ts from 'typescript'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

function isolate(file, name, context) {
  const src = ts.createSourceFile(file, readFileSync(file,'utf8'), ts.ScriptTarget.Latest, true)
  let body
  function visit(n) {
    if (ts.isVariableDeclaration(n) && n.name.getText(src) === name)
      body = n.initializer.getText(src)
    if (ts.isFunctionDeclaration(n) && n.name?.text === name)
      body = n.getText(src).replace(/^export /,'')
    ts.forEachChild(n,visit)
  }
  visit(src)
  assert.ok(body, name)
  const js = ts.transpileModule('const fn = '+body+'; fn;', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText
  return vm.runInNewContext(js,{...context})
}
for(const [videoModel,seconds,path] of [['seedance-2.5',22,'/api/generate-video-fal'],['gemini-omni-1.2-flash',6,'/api/generate-video']]){
  const calls=[], posts=[], noop=()=>{}, errors=[]
  const ctx={
    console:{log:noop,error:(...e)=>errors.push(e),warn:noop},
    auth:{currentUser:{uid:'test'}}, db:{}, doc:noop, collection:noop,
    addDoc:async(_,p)=>{posts.push(p);return {id:'card'}}, updateDoc:async()=>{},
    generateImage:async()=>'fixture', getUserApiKey:async()=>null,getUserFalApiKey:async()=>null,
    getGlobalAiSettings:async()=>({}), normalizeVideoModel:x=>x,
    inferVideoModelFromPost:p=>p.videoModel, setGeneratingVideoId:noop, setPosts:noop,setErrorMsg:noop,
    safeParseJson:async()=>({url:'result'}), fetch:async(url,opts)=>{
      calls.push([url,JSON.parse(opts.body)])
      return {ok:true}
    }
  }
  ctx.generateVideo=isolate('src/lib/gemini.ts','generateVideo',ctx)
  const media=isolate('src/services/orchestrator.ts','mediaAgent',ctx)
  const retry=isolate('src/pages/ContentLibrary.tsx','handleGenerateVideo',ctx)
  await media([{videoPrompt:'Target duration: 9 seconds',imagePrompt:'opening',durationSeconds:seconds,videoModel}],{campaignId:'c',aspectRatio:'9:16',autoGenerateVideo:true,onProgress:noop})
  assert.equal(posts[0].durationSeconds,seconds)
  await retry({...posts[0],id:'card'})
  assert.deepEqual(errors,[])
  assert.equal(calls.length,2)
  for(const [url,payload] of calls){
    assert.equal(url,path)
    assert.equal(payload.durationSeconds,seconds)
    assert.equal(payload.model,videoModel)
    assert.equal(payload.postId,'card')
  }
}
console.log('Mocked bulk, saved post, library regeneration and HTTP payload passed on both routes')

const keys=isolate('server.ts','resolveApiKeys',{
  process:{env:{GEMINI_API_KEY:'workspace-test-only'}},
  getDocs:()=>{throw Error('User collection access is forbidden')}
})
await assert.rejects(()=>keys({headers:{}}),/personal Gemini key/)
for(const key of ['one','two']){
  assert.deepEqual(Array.from(await keys({headers:{'x-user-api-key':key}})),[key])
}
console.log('Personal Gemini key isolation and missing-key rejection passed')
