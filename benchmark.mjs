import {readFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import {strict as assert} from 'node:assert'
import {model,solve,parse} from './core.mjs'
import {audit} from './audit.mjs'

const fixtures=JSON.parse(readFileSync(new URL('./examples/measurements.json',import.meta.url)))
const sample=parse(readFileSync(new URL('./examples/night.vtt',import.meta.url),'utf8')).cues

// Forward repair uses only the previous output, this cue's windows and duration.
// Earliest packs from the leftmost legal time. No future targets enter either rule.
function forward(cues,options,earliest) {
  const {rows,opts}=model(cues,options)
  let cursor=0
  const output=[]
  for(const [i,c] of cues.entries()) {
    const {duration,locked}=rows[i]
    const r=locked?0:opts.shiftMs
    const latestEnd=Math.min(c.end+r,opts.limitMs)
    const latestStart=Math.min(c.start+r,c.end-1,latestEnd-duration)
    const first=Math.max(cursor,c.start-r,0)
    if(first>latestStart) return null
    const start=earliest?first:Math.max(first,Math.min(c.start,latestStart))
    const end=Math.max(start+duration,c.start+1,earliest?c.end-r:c.end)
    if(end>latestEnd) return null
    output.push({...c,start,end})
    cursor=end+opts.gapMs
  }
  return output
}
const methods={
  local:(c,o)=>forward(c,o,false),earliest:(c,o)=>forward(c,o,true),
  global:(c,o)=>solve(c,o).cues??null
}

function compare(cues,cps) {
  const opts=model(cues,{cps}).opts
  const row={}
  for(const [name,fn] of Object.entries(methods)) {
    const out=fn(cues,opts)
    if(!out) {row[name]=null;continue}
    const {peakMs,totalMs}=audit(cues,out,opts)
    row[name]=[peakMs,totalMs]
  }
  assert.equal(!!row.global,!!row.earliest)
  for(const ref of [row.local,row.earliest]) {
    if(ref) assert.ok(row.global[0]<ref[0] || (row.global[0]===ref[0] && row.global[1]<=ref[1]))
  }
  return row
}

function quality() {
  const rows=[]
  for(const [track,records] of Object.entries(fixtures)) {
    if(!Array.isArray(records)) continue
    const cues=records.map(([start,end,n])=>({start,end,text:'x'.repeat(n)}))
    for(const cps of [12,15,18]) rows.push({track,cps,...compare(cues,cps)})
  }
  const summary={tracks:rows.length/3,cues:Object.values(fixtures).filter(Array.isArray)
    .reduce((n,r)=>n+r.length,0),trials:rows.length}
  for(const key of Object.keys(methods)) summary[key]=rows.filter(r=>r[key]).length
  for(const key of ['local','earliest']) {
    const both=rows.filter(r=>r[key])
    summary[key+'Beaten']=both.filter(r=>String(r[key])!==String(r.global)).length
    summary[key+'Tied']=both.length-summary[key+'Beaten']
  }
  const night=compare(sample,15)
  assert.ok(!night.local && night.global)
  assert.ok(summary.tracks>=3 && summary.earliestBeaten>0)
  return {summary,night,rows}
}

function profile() {
  const n=10000
  const cues=Array.from({length:n},(_,i)=>({
    start:i*1500+500,end:i*1500+1500,text:'x'.repeat(i%2?12:22)}))
  const opts={...model(cues).opts,limitMs:n*1500+500}
  const times={},scores={}
  for(const key of Object.keys(methods)) times[key]=[]
  for(let r=0;r<5;r++) {
    const keys=Object.keys(methods)
    for(const key of [...keys.slice(r%3),...keys.slice(0,r%3)]) {
      const start=performance.now()
      const out=methods[key](cues,opts)
      times[key].push(Number((performance.now()-start).toFixed(3)))
      assert.ok(out)
      scores[key]=audit(cues,out,opts)
    }
  }
  const median=Object.fromEntries(Object.entries(times).map(([k,v])=>[k,[...v].sort((a,b)=>a-b)[2]]))
  const peakKiB=process.resourceUsage().maxRSS
  console.log(JSON.stringify({n,node:process.version,icu:process.versions.icu,platform:process.platform,
    times,median,scores,peakKiB},null,2))
  assert.ok(median.global<2000 && peakKiB<256*1024)
}
if(process.argv[2]==='--stress') profile()
else console.log(JSON.stringify(quality(),null,2))
