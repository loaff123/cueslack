// Direct replay, independent of propagation, heap and optimizer.
export function audit(source, output, opts) {
  const fail=(i,why)=>{throw new Error('#'+(i+1)+' · '+why)}
  if (source.length!==output.length) throw new Error('Cue count changed / 条数变更')
  let peakMs=0,totalMs=0,moved=0
  const locked=new Set(opts.locks)
  const seg=new Intl.Segmenter('en',{granularity:'grapheme'})
  for(let i=0;i<source.length;i++) {
    const a=source[i], b=output[i]
    if(a.text!==b.text || a.id!==b.id) fail(i,'Text or ID changed / 文本或编号变更')
    if(!Number.isSafeInteger(b.start)||!Number.isSafeInteger(b.end)||
       b.start<0||b.end>opts.limitMs) fail(i,'Clip bounds / 超出片长')
    if(i && b.start-output[i-1].end<opts.gapMs) fail(i,'Gap / 间隔')
    if(Math.min(a.end,b.end)<=Math.max(a.start,b.start)) fail(i,'Outside original / 脱离原区间')
    const duration=b.end-b.start
    let count=a.text.length
    if (/[^\x20-\x7e\n]/.test(a.text)) {
      count=0
      for (const _ of seg.segment(a.text.replaceAll('\n',' '))) count++
    }
    if(duration<opts.minMs || duration*opts.cps<count*1000) fail(i,'Too short / 时长不足')
    const d=Math.abs(a.start-b.start), e=Math.abs(a.end-b.end)
    if(Math.max(d,e)>(locked.has(i+1)?0:opts.shiftMs)) fail(i,'Shift or lock / 偏移或锁定')
    if(d+e) moved++
    peakMs=Math.max(peakMs,d,e)
    totalMs+=d+e
  }
  return {peakMs,totalMs,moved}
}
