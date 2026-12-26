// Rebuild numeric fixtures from locally supplied public tracks. No transcript export.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {parse,units} from './core.mjs'
const names=['captions','contrast','controls','customizable','keyboard','layout',
             'notifications','understandable','speech','voice']
const rows={}
for(const name of names) {
  const raw=readFileSync(join(process.argv[2],name+'.vtt'),'utf8')
  if(/<v[ \t]/.test(raw)) {
    rows[name]='excluded: voice markup'
  } else {
    rows[name]=parse(raw).cues.map(c=>[c.start,c.end,units(c.text)])
  }
}
console.log(JSON.stringify(rows,null,2))
