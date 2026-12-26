import {parse,serialize,solve,stamp,nextRate,MAX_BYTES} from './core.mjs'
import {audit} from './audit.mjs'
const el=id=>document.getElementById(id)
const set=(id,text)=>{el(id).textContent=text}
const node=(tag,cls,text='')=>{
  const n=document.createElement(tag)
  n.className=cls
  n.textContent=text
  return n
}
let cn=false,track,filename='',page=0,revision=0,ready=null,demo,loading=false
const t=(en,zh)=>cn?zh:en
let locks=new Set()
const fields=['cps','minMs','gapMs','shiftMs','limitMs']
const size=24
function defaults() {
  for(const k of fields) el(k).value=el(k).defaultValue
  el('limitMs').value=track.cues.reduce((max,c)=>Math.max(max,c.end),0)
  page=0
  locks.clear()
}
function open(raw,name) {
  track=parse(raw)
  filename=name
  defaults()
  render()
}
function clearExport() {
  ready=null
  el('export').disabled=true
}
function error(e) {
  clearExport()
  el('error').hidden=false
  set('error',e.message)
  document.querySelector('section').hidden=true
}
function endpoint(i) {
  return '#'+(Math.floor(i/2)+1)+(i%2?t(' end',' 结束'):t(' start',' 开始'))
}
const signed=n=>(n>0?'+':'')+n
function draw(result,first,last) {
  const chart=el('timeline')
  chart.replaceChildren()
  const orig=track.cues
  let begin=orig[first].start,finish=begin
  for(const cs of [orig,result.cues??[]]) {
    for(const c of cs.slice(first,last)) {
      begin=Math.min(begin,c.start)
      finish=Math.max(finish,c.end)
    }
  }
  begin=Math.max(0,begin-120)
  finish+=120
  const span=finish-begin
  for(let i=first;i<last;i++) {
    const bad=!result.ok && i>=Math.floor(result.conflict.from/2) && i<=Math.floor(result.conflict.to/2)
    const marker=(c,kind)=>{
      const fraction=(c.end-c.start)/span
      const bar=node('div','bar '+kind,fraction>.06?String(i+1):'')
      bar.style.left=(100*(c.start-begin)/span)+'%'
      bar.style.width=(100*fraction)+'%'
      chart.append(bar)
    }
    marker(orig[i],bad?'bad':'')
    if(result.ok) marker(result.cues[i],'after')
  }
  const axis=el('axis')
  axis.replaceChildren()
  for(let i=0;i<=4;i++) {
    const ms=begin+span*i/4
    axis.append(node('span','',(ms/1000).toFixed(span<1000?3:1)+'s'))
  }
}
function list(result,first,last) {
  const root=el('rows')
  const focus=document.activeElement?.id
  root.replaceChildren()
  for(let i=first;i<last;i++) {
    const a=track.cues[i], b=result.cues?.[i]
    const bad=!result.ok && i>=Math.floor(result.conflict.from/2) && i<=Math.floor(result.conflict.to/2)
    const row=node('div','cue'+(bad?' bad':''))
    const text=node('div','')
    const quote=node('div','text',a.text)
    quote.dir='auto'
    const span=c=>stamp(c.start)+' → '+stamp(c.end)
    text.append(quote,node('div','clock',t('In  ','原 ')+span(a)))
    if(b) text.append(node('div','clock',t('Out ','新 ')+span(b)))
    const delta=node('div','delta',b?
      t('Start ','起 ')+signed(b.start-a.start)+' ms\n'+t('End ','止 ')+signed(b.end-a.end)+' ms':
      t('Needs ','至少 ')+result.rows[i].duration+' ms')
    const btn=node('button','lock')
    btn.id='lock'+(i+1)
    btn.setAttribute('aria-pressed',String(locks.has(i+1)))
    btn.setAttribute('aria-label',t('Lock cue ','锁定字幕 ')+(i+1))
    btn.title=(locks.has(i+1)?t('Unlock ','解锁 '):t('Lock ','锁定 '))+(i+1)
    btn.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="'+
      (locks.has(i+1)?'M8 10V7a4 4 0 0 1 8 0v3':'M8 10V7a4 4 0 0 1 8 0')+'M12 14v3"/></svg>'
    btn.onclick=()=>{
      if(locks.has(i+1)) locks.delete(i+1)
      else locks.add(i+1)
      render()
    }
    row.append(node('span','num',String(i+1).padStart(2,'0')),text,delta,btn)
    root.append(row)
  }
  if(focus?.startsWith('lock')) el(focus)?.focus({preventScroll:true})
  set('page',(first+1)+'–'+last+' / '+track.cues.length)
  el('prev').disabled=page===0
  el('next').disabled=last===track.cues.length
  el('unlock').disabled=!locks.size
}
function render() {
  clearExport()
  if(!track||loading) return
  try {
    el('error').hidden=true
    const {cues,format}=track
    const opts={locks:[...locks]}
    for(const key of fields) opts[key]=el(key).valueAsNumber
    const r=solve(cues,opts)
    set('format',format.toUpperCase())
    set('name',filename||t('Night crossing','夜渡'))
    set('meta',format.toUpperCase()+'   ·   '+cues.length+t(' cues',' 条字幕')+'   ·   '+locks.size+
      t(' locked',' 条已锁定')+(filename?'':t('   ·   Original example','   ·   原创示例')))
    document.querySelector('section').hidden=false
    el('summary').classList.toggle('blocked',!r.ok)
    el('relax').hidden=true
    if(r.ok) {
      const raw=serialize({format,cues:r.cues})
      const metrics=audit(cues,parse(raw).cues,r.opts)
      set('state',t('Ready for review','可复核'))
      set('metric',metrics.moved+t(' cues adjusted',' 条时间已调整'))
      set('labelA',t('Largest shift','最大偏移'))
      set('labelB',t('Total movement','总移动量'))
      set('valueA',metrics.peakMs+' ms')
      set('valueB',metrics.totalMs+' ms')
      const w=r.tight
      set('why',w?t('With a '+(r.peakMs-1)+' ms limit, '+endpoint(w.from)+' → '+endpoint(w.to)+' would need '+w.shortMs+' ms more.',
        '若限制为 '+(r.peakMs-1)+' 毫秒，从 '+endpoint(w.from)+' 至 '+endpoint(w.to)+' 还差 '+w.shortMs+' 毫秒。'):
        t('All original timings already meet these rules.','原时间已满足全部限制。'))
      ready=raw
      el('export').disabled=false
    } else {
      const w=r.conflict, rate=nextRate(cues,opts)
      set('state',t('Timing conflict','时间冲突'))
      set('metric',endpoint(w.from)+' → '+endpoint(w.to))
      set('labelA',t('Short by','时间缺口'))
      set('valueA',w.shortMs+' ms')
      set('labelB',t('Shift limit','偏移上限'))
      set('valueB',opts.shiftMs+' ms')
      set('why',t('Earliest '+endpoint(w.to)+' is '+w.earliest+' ms. Latest allowed is '+w.latest+' ms.',
        endpoint(w.to)+' 最早为 '+w.earliest+' 毫秒，允许的最晚时间为 '+w.latest+' 毫秒。')+
        (rate?'':t(' Changing speed alone cannot fix this within 100 chars/sec.',' 每秒 100 字以内只改读速无法解决。')))
      if(rate) {
        el('relax').hidden=false
        set('relax',t('Try '+rate+' chars/sec','试用每秒 '+rate+' 字'))
        el('relax').onclick=()=>{el('cps').value=rate;render();el('cps').focus()}
      }
    }
    const first=page*size,last=Math.min(cues.length,first+size)
    const span=r.ok?r.tight:r.conflict
    const pos=span?Math.floor(span.to/2):-1
    el('jump').hidden=pos<0||(pos>=first && pos<last)
    el('jump').onclick=()=>{
      page=Math.floor(pos/size)
      render()
      el('lock'+(pos+1))?.focus()
    }
    draw(r,first,last)
    list(r,first,last)
  } catch(e) {error(e)}
}

el('lang').onclick=()=>{
  cn=!cn
  document.documentElement.lang=cn?'zh-CN':'en'
  for(const n of document.querySelectorAll('[data-cn]')) {
    n.dataset.en??=n.textContent
    n.textContent=t(n.dataset.en,n.dataset.cn)
  }
  set('lang',t('简体中文','English'))
  el('lang').lang=cn?'en':'zh-CN'
  render()
}
for(const key of fields) el(key).oninput=render
el('unlock').onclick=()=>{locks.clear();render()}
el('reset').onclick=()=>{if(track){defaults();render()}}
el('prev').onclick=()=>{page--;render()}
el('next').onclick=()=>{page++;render()}
el('open').onclick=()=>el('file').click()
el('file').onchange=async()=>{
  const file=el('file').files[0]
  if(!file) return
  const id=++revision
  loading=true
  clearExport()
  el('file').value=''
  try {
    if(file.size>MAX_BYTES) throw new Error('File exceeds 2 MB / 文件超过 2 MB')
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    if(id!==revision) return
    loading=false
    open(raw,file.name)
  } catch(e) {
    if(id!==revision) return
    loading=false
    track=null
    set('name',file.name)
    set('meta',t('Could not open file','无法打开文件'))
    error(e)
  }
}
el('export').onclick=()=>{
  if(!ready) return
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([ready],{type:'text/plain;charset=utf-8'}))
  a.download='retimed.'+track.format
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
el('sample').onclick=async()=>{
  const id=++revision
  loading=true
  clearExport()
  try {
    if(!demo) {
      const res=await fetch('./examples/night.vtt')
      if(!res.ok) throw new Error('Example unavailable / 示例不可用')
      demo=await res.text()
    }
    if(id===revision){loading=false;open(demo,'')}
  } catch(e) {if(id===revision){loading=false;error(e)}}
}
el('sample').click()
