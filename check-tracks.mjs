// Run from the CueSlack root. No source text is printed.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {parse,solve,serialize} from './core.mjs'
import {audit} from './audit.mjs'

const {rows}=JSON.parse(readFileSync('evidence/comparison.json'))
let validated=0
for(const {track,cps,global:ref} of rows) {
  const src=parse(readFileSync(join(process.argv[2],track+'.vtt'),'utf8'))
  const r=solve(src.cues,{cps})
  if(ref) {
    const check=audit(src.cues,parse(serialize({format:'vtt',cues:r.cues})).cues,r.opts)
    assert.deepEqual([check.peakMs,check.totalMs],ref)
    validated++
  } else assert.equal(r.ok,false)
}
console.log('Direct WAI text matches numeric trial results:',rows.length,'feasible:',validated)
