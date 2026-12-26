import {openSync,closeSync,readSync,writeFileSync} from 'node:fs'
import {parse,solve,model,nextRate,serialize,MAX_BYTES} from './core.mjs'
import {audit} from './audit.mjs'

function load(path) {
  const fd=openSync(path,'r')
  try {
    const data=Buffer.alloc(MAX_BYTES+1)
    let n=0
    while(n<data.length) {
      const got=readSync(fd,data,n,data.length-n,null)
      if(!got) break
      n+=got
    }
    if(n>MAX_BYTES) throw new Error('File exceeds 2 MB')
    return new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,n))
  } finally {closeSync(fd)}
}

function main(args) {
  const action=args.shift(), input=args.shift()
  const output=action==='check'?args.shift():null
  const options={}
  let dest
  if(!['check','repair'].includes(action)||!input||(action==='check'&&!output))
    throw new Error('node cli.mjs repair INPUT [--out NEW_FILE] [--rules JSON_FILE] | check INPUT OUTPUT [--rules JSON_FILE]')
  const seen=new Set()
  while(args.length) {
    const key=args.shift(), path=args.shift()
    if(!path||seen.has(key)) throw new Error('Missing value or repeated option')
    seen.add(key)
    if(key==='--rules') {
      const raw=load(path)
      const rules=JSON.parse(raw)
      // The supported schema is flat, with numbers and one array of integers.
      const names=Array.from(raw.matchAll(/("(?:[^"\\]|\\.)*")\s*:/g), m=>JSON.parse(m[1]))
      if(new Set(names).size!==names.length) throw new Error('Repeated rule')
      if(!rules||Array.isArray(rules)||typeof rules!=='object'||Object.hasOwn(rules,'__proto__'))
        throw new Error('Expected a rules object')
      for(const [k,v] of Object.entries(rules)) options[k]=v
    } else if(key==='--out' && action==='repair') dest=path
    else throw new Error('Unexpected option '+key)
  }
  const track=parse(load(input)), {cues,format}=track
  if(output) {
    const file=parse(load(output))
    if(file.format!==format) throw new Error('Format changed')
    return {ok:true,check:'feasibility only',...audit(cues,file.cues,model(cues,options).opts)}
  }
  const result=solve(cues,options)
  if(!result.ok) {
    process.exitCode=3
    return {ok:false,conflict:result.conflict,nextCps:nextRate(cues,options)}
  }
  const raw=serialize({format,cues:result.cues})
  const metrics=audit(cues,parse(raw).cues,result.opts)
  if(dest) writeFileSync(dest,raw,{flag:'wx'})
  return {ok:true,...metrics,tight:result.tight,changes:result.cues.map((c,i)=>
    [i+1,c.start-cues[i].start,c.end-cues[i].end]).filter(([,s,e])=>s||e)}
}
try {console.log(JSON.stringify(main(process.argv.slice(2)),null,2))}
catch(e) {console.error(e.message);process.exitCode=2}
