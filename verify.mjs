import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {parse,serialize,model,solve,nextRate,stamp,units,MAX_TIME} from './core.mjs'
import {audit} from './audit.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const read=path=>readFileSync(join(root,path),'utf8')
const original=read('examples/night.vtt')
const {cues}=parse(original)
const command=(status,...args)=>{
  const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:15000})
  assert.equal(r.status,status,r.stdout+r.stderr)
  return status===2?r.stderr:JSON.parse(r.stdout)
}

test('unique peak certificate and replay',()=>{
  const r=solve(cues)
  assert.deepEqual(audit(cues,r.cues,r.opts),{peakMs:332,totalMs:1492,moved:6})
  assert.deepEqual(r.tight,{from:1,to:3,shortMs:2,earliest:4483,latest:4481})
  assert.deepEqual(solve(cues,{shiftMs:331}).conflict,r.tight)
  assert.equal(solve(r.cues,r.opts).peakMs,0)
})
test('lock, minimal relaxation and a non-rate conflict',()=>{
  const opts={locks:[1]}
  const r=solve(cues,opts)
  assert.deepEqual(r.conflict,{from:1,to:3,shortMs:164,earliest:4814,latest:4650})
  assert.equal(nextRate(cues,opts),17)
  assert.equal(solve(cues,{...opts,cps:16}).ok,false)
  assert.equal(solve(cues,{...opts,cps:17}).ok,true)
  assert.equal(nextRate(cues,{locks:[1,2]}),null)
})
test('rate rounding catches a one-millisecond shortfall',()=>{
  const bad=parse(read('examples/damaged.vtt'))
  const r=solve(cues)
  const fixed=structuredClone(bad.cues)
  fixed[1].end++
  assert.deepEqual(fixed,r.cues)
  assert.throws(()=>audit(cues,bad.cues,r.opts),/Too short/)
  assert.match(command(2,'cli.mjs','check','examples/night.vtt','examples/damaged.vtt'),/Too short/)
})
test('identity, shift, clip, overlap, locked timestamps and gap are checked',()=>{
  const r=solve(cues)
  for(const [field,value] of [['id','extra'],['text','fake'],['start',0],['end',2400]]) {
    const bad=structuredClone(r.cues)
    bad[0][field]=value
    assert.throws(()=>audit(cues,bad,r.opts))
  }
  for(const opts of [{limitMs:11000},{locks:[1]},{shiftMs:331},{gapMs:81}])
    assert.throws(()=>audit(cues,r.cues,{...r.opts,...opts}))
  assert.throws(()=>audit(cues,r.cues.slice(1),r.opts))
  assert.throws(()=>audit([cues[0]],[{...cues[0],start:2600,end:3600}],{...r.opts,shiftMs:5000}))
})
test('unicode graphemes and line breaks',()=>{
  assert.equal(units('e\u0301👨‍👩‍👧‍👦 中\n文'),6)
  assert.equal(units(' Hi!'),4)
  const v='\uFEFFWEBVTT\r\n\r\n名前\r\n00:01.000 --> 00:02.900\r\n一\r\n二'
  const t=parse(v)
  assert.equal(t.cues[0].text,'一\n二')
  assert.equal(t.cues[0].id,'名前')
  assert.deepEqual(parse(serialize(t)),t)
})
test('maximum timestamp and touching intervals',()=>{
  assert.equal(stamp(MAX_TIME),'99:59:59.999')
  assert.throws(()=>stamp(MAX_TIME+1))
  const c=[{start:0,end:100,text:'A'},{start:100,end:200,text:'B'}]
  assert.equal(solve(c,{minMs:1,gapMs:0,cps:10}).peakMs,0)
  assert.equal(solve(c,{minMs:1,gapMs:1,cps:10}).conflict.shortMs,1)
})
test('duplicate, malformed and ambiguous input is rejected',()=>{
  for(const s of ['', 'WEBVTT','X'.repeat(2000001), original.replace('Hear','<i>Hear'),
      original.replace('Hear','&amp;'),original.replace('Hear','{\\an1}Hear'),
      original.replace('Hear','\u0000'),original.replace('Hear','\ud800'),
      original.replace('Hear','   \nHear'),original.replace('01\n','NOTE\n'),
      original.replace('00:00:00','00:60:00'),original.replace('00:00:02.600','00:00:02.600 line:10%'),
      original.replace('00:00:02.650','00:00:00.010'),original.replace('00:00:02.600','00:00:00.720'),
      original.replace('Hear that?', 'X'.repeat(4097)),original.replace('01\n','X'.repeat(257)+'\n')])
    assert.throws(()=>parse(s))
})
test('rules, case count and hard clip',()=>{
  for(const opts of [{cps:0},{gapMs:-1},{shiftMs:1.5},{minMs:null},{locks:[0]},
    {limitMs:MAX_TIME+1},{locks:[7]},{csp:18}]) assert.throws(()=>model(cues,opts))
  assert.throws(()=>model(Array(20001).fill(cues[0])))
  assert.equal(solve(cues,{limitMs:1000}).ok,false)
})
test('CLI round trips, exclusive writes, strict JSON and failures',()=>{
  const d=mkdtempSync(join(tmpdir(),'cueslack-'))
  try {
    for(const file of ['examples/night.vtt','examples/river.srt']) {
      const dest=join(d,file.slice(9))
      const report=command(0,'cli.mjs','repair',file,'--out',dest)
      const check=command(0,'cli.mjs','check',file,dest)
      assert.equal(report.peakMs,check.peakMs)
      const before=readFileSync(dest)
      assert.match(command(2,'cli.mjs','repair',file,'--out',dest),/EEXIST/)
      assert.deepEqual(readFileSync(dest),before)
    }
    const out=join(d,'absent')
    const opts=join(d,'rules.json')
    for(const raw of ['{"locks":[1],"locks":[]}','{"cps":14,"c\\u0070s":20}','{"__proto__":{}}']) {
      writeFileSync(opts,raw)
      command(2,'cli.mjs','repair','examples/night.vtt','--rules',opts,'--out',out)
    }
    writeFileSync(opts,Buffer.from([0xff]))
    command(2,'cli.mjs','repair',opts,'--out',out)
    const blocked=command(3,'cli.mjs','repair','examples/night.vtt','--rules','examples/locked.json','--out',out)
    assert.equal(blocked.nextCps,17)
    assert.equal(existsSync(out),false)
  } finally {rmSync(d,{recursive:true})}
})
test('all published pattern measurements reproduce',()=>{
  assert.deepEqual(command(0,'benchmark.mjs'),JSON.parse(read('evidence/comparison.json')))
})
