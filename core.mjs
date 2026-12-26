// Times are integer milliseconds. One chain, no overlapping output tracks.
export const MAX_TIME = 359999999
export const MAX_BYTES = 2000000
const segmenter = new Intl.Segmenter('en', {granularity: 'grapheme'})
function requireThat(value, reason) {
  if (!value) throw new Error(reason)
}
function integer(x, lo, hi, label) {
  requireThat(Number.isSafeInteger(x) && x >= lo && x <= hi, label+' ∈ '+lo+'…'+hi)
  return x
}

export function units(text) {
  requireThat(typeof text === 'string' && text.trim() && text.length <= 4096, 'Text length / 字幕长度 1…4096')
  // Printable ASCII and line breaks each contribute exactly one unit.
  if (/^[ -~\n]+$/.test(text)) return text.length
  let n = 0
  for (const _ of segmenter.segment(text.replaceAll('\n',' '))) n++
  return n
}
function time(raw, vtt) {
  const m = (vtt ? /^(?:(\d\d):)?([0-5]\d):([0-5]\d)\.(\d{3})$/ :
                   /^(\d\d):([0-5]\d):([0-5]\d),(\d{3})$/).exec(raw)
  requireThat(m, 'Invalid timestamp or settings / 时间格式或附加设置不支持')
  return (+(m[1] || 0)*3600 + +m[2]*60 + +m[3])*1000 + +m[4]
}

export function stamp(ms, format='vtt') {
  integer(ms, 0, MAX_TIME, 'Time / 时间')
  const two = n => String(Math.floor(n)).padStart(2,'0')
  return [two(ms/3600000),two(ms/60000%60),two(ms/1000%60)].join(':')+
    (format==='srt'?',':'.')+String(ms%1000).padStart(3,'0')
}

export function parse(raw) {
  requireThat(typeof raw==='string' && raw.length<=MAX_BYTES &&
    new TextEncoder().encode(raw).length<=MAX_BYTES, 'File exceeds 2 MB / 文件超过 2 MB')
  requireThat(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/u.test(raw) &&
    raw.isWellFormed(), 'Invalid UTF-8 or controls / 编码或控制字符错误')
  const clean=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  let end=clean.length
  while(end && clean[end-1]==='\n') end--
  requireThat(!/^[ \t]+$/m.test(clean),'Ambiguous blank line / 有仅含空格或制表符的行')
  const blocks=clean.slice(0,end).split(/\n{2,}/)
  const vtt=blocks[0]==='WEBVTT'
  if (vtt) blocks.shift()
  integer(blocks.length,1,20000,'Cue count / 字幕条数')
  let last=-1
  const cues=blocks.map((block,i)=>{
    try {
      const lines=block.split('\n')
      const id=lines[0].includes('-->')?null:lines.shift()
      requireThat(id===null || id.length<=256,'ID too long / 编号过长')
      requireThat(vtt ? (id===null || (id.trim() && !/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(id))) :
        /^\d+$/.test(id), 'Unsupported header or ID / 不支持的头部或编号')
      const pair=(lines.shift()||'').split(/[ \t]+-->[ \t]+/)
      requireThat(pair.length===2,'Expected start --> end / 缺少时间行')
      const [start,end]=pair.map(t=>time(t,vtt))
      requireThat(start>=last && end>start,'Unordered or empty interval / 时间乱序或区间为空')
      last=start
      const text=lines.join('\n')
      requireThat(!/<|-->|&(?:#|[a-zA-Z0-9]+;)|\{\\/.test(text),
        'Plain text only / 仅支持纯文本')
      units(text)
      return {start,end,text,id}
    } catch(e) { throw new Error('#'+(i+1)+' · '+e.message) }
  })
  return {format:vtt?'vtt':'srt',cues}
}

export function serialize(track) {
  const {format,cues}=track
  return (format==='vtt'?'WEBVTT\n\n':'')+cues.map(c=>
    (c.id==null?'':c.id+'\n')+stamp(c.start,format)+' --> '+stamp(c.end,format)+'\n'+c.text
  ).join('\n\n')+'\n'
}

export function model(cues, options={}) {
  integer(cues.length,1,20000,'Cue count / 字幕条数')
  const opts={cps:15,minMs:800,gapMs:80,shiftMs:500,locks:[],...options}
  const valid=['cps','minMs','gapMs','shiftMs','limitMs','locks']
  requireThat(Object.keys(opts).every(k=>valid.includes(k)), 'Unknown option / 未知选项')
  integer(opts.cps,1,100,'CPS')
  integer(opts.minMs,1,60000,'Minimum / 最短时长')
  integer(opts.gapMs,0,10000,'Gap / 间隔')
  integer(opts.shiftMs,0,60000,'Shift / 偏移')
  requireThat(Array.isArray(opts.locks),'Locks / 锁定序号')
  const locked=new Set(opts.locks.map(x=>integer(x,1,cues.length,'Lock / 锁定序号')))
  let last=-1, maxEnd=0, offset=0
  const rows=cues.map((c,i)=>{
    integer(c.start,0,MAX_TIME-1,'Start')
    integer(c.end,c.start+1,MAX_TIME,'End')
    requireThat(c.start>=last,'Unordered / 时间乱序')
    last=c.start
    maxEnd=Math.max(maxEnd,c.end)
    const count=units(c.text)
    const duration=Math.max(opts.minMs,Math.ceil(1000*count/opts.cps))
    return {count,duration,locked:locked.has(i+1)}
  })
  if (opts.limitMs===undefined) opts.limitMs=maxEnd
  integer(opts.limitMs,1,MAX_TIME,'Clip end / 片尾')
  // Subtract mandatory separations. A feasible schedule is now nondecreasing.
  const points=[]
  for (let i=0;i<cues.length;i++) {
    const {start,end}=cues[i], {duration,locked}=rows[i]
    points.push({raw:start,offset,lo:0,hi:Math.min(opts.limitMs,end-1),locked})
    offset+=duration
    points.push({raw:end,offset,lo:start+1,hi:opts.limitMs,locked})
    offset+=opts.gapMs
  }
  return {opts,rows,points}
}

function windows(points,radius,build=false) {
  const lower=[],upper=[]
  let floor=-Infinity, from=0
  for (const [i,p] of points.entries()) {
    const r=p.locked?0:radius
    const a=Math.max(p.lo,p.raw-r)-p.offset
    const b=Math.min(p.hi,p.raw+r)-p.offset
    if (a>=floor) {floor=a;from=i}
    if (floor>b) return {conflict:{from,to:i,shortMs:floor-b,
      earliest:floor+p.offset,latest:b+p.offset}}
    if (build) {lower.push(floor); upper.push(b)}
  }
  for(let i=upper.length-2;i>=0;i--) upper[i]=Math.min(upper[i],upper[i+1])
  return {lower,upper}
}

// Pool the two copies of a new observation, discarding the largest slope break.
class MaxHeap {
  a=[]
  add(x) {
    const a=this.a
    let i=a.length
    while (i>0) {
      const p=(i-1)>>1
      if (a[p]>=x) break
      a[i]=a[p]
      i=p
    }
    a[i]=x
  }
  dropMax() {
    const a=this.a, x=a.pop()
    let i=0
    while (2*i+1<a.length) {
      let k=2*i+1
      if (k+1<a.length && a[k+1]>a[k]) k++
      if (a[k]<=x) break
      a[i]=a[k]
      i=k
    }
    a[i]=x
  }
}
function project(points,{lower,upper}) {
  const heap=new MaxHeap(), tips=[]
  const clip=(x,i)=>Math.max(lower[i],Math.min(upper[i],x))
  for (const [i,p] of points.entries()) {
    const x=clip(p.raw-p.offset,i)
    heap.add(x)
    heap.add(x)
    heap.dropMax()
    tips.push(heap.a[0])
  }
  for(let i=tips.length-2;i>=0;i--) tips[i]=Math.min(tips[i],tips[i+1])
  return tips.map((x,i)=>clip(x,i)+points[i].offset)
}

export function solve(cues,options={}) {
  const {points,rows,opts}=model(cues,options)
  const blocked=windows(points,opts.shiftMs).conflict
  if (blocked) return {ok:false,conflict:blocked,opts,rows}
  let left=0,right=opts.shiftMs
  while (left<right) {
    const mid=(left+right)>>1
    if (windows(points,mid).conflict) left=mid+1
    else right=mid
  }
  const x=project(points,windows(points,left,true))
  const output=cues.map((c,i)=>({...c,start:x[2*i],end:x[2*i+1]}))
  const total=x.reduce((n,t,i)=>n+Math.abs(t-points[i].raw),0)
  return {ok:true,cues:output,peakMs:left,totalMs:total,opts,rows,
    tight:left?windows(points,left-1).conflict:null}
}

export function nextRate(cues,options={}) {
  const {opts}=model(cues,options)
  let lo=opts.cps,hi=101
  while(lo<hi) {
    const mid=(lo+hi)>>1
    const {points}=model(cues,{...opts,cps:mid})
    if(windows(points,opts.shiftMs).conflict) lo=mid+1
    else hi=mid
  }
  return lo===101?null:lo
}
