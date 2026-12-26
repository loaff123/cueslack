import {readFileSync} from 'node:fs'
import {solve} from './core.mjs'
const jobs=JSON.parse(readFileSync(0,'utf8'))
console.log(JSON.stringify(jobs.map(({cues,options})=>{
  const r=solve(cues,options)
  return r.ok?r.cues.map(c=>[c.start,c.end]):null
})))
