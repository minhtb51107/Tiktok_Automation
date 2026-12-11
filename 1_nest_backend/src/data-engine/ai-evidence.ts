export function evidenceSegments(text: string) {
  return [...text.matchAll(/[^.!?;\r\n]+(?:[.!?;]+|$)?/gu)].flatMap((match, index) => {
    const value = match[0].trim();
    if (!/[\p{L}\p{N}]/u.test(value)) return [];
    const start = match.index + match[0].indexOf(value);
    return [{ id: 's' + (index + 1), start, end: start + value.length, text: value }];
  });
}

export function parseAiJson(raw: string): unknown {
  return JSON.parse(raw.replace(/<think>[\s\S]*?<\/think>/gi,'').trim()
    .replace(/^(?:<\/think>|>+)\s*/i,'')
    .replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,'').trim());
}

export function uniqueSourceQuote(source: string, candidate: string) {
  const canonical = (value:string) => value.normalize('NFC').replace(/\s+/gu, ' ');
  const quote = canonical(candidate).trim();
  if (!/[\p{L}\p{N}]/u.test(quote)) return null;
  // Match within a bounded source through original offsets. Only whitespace
  // and canonical Unicode equivalence are tolerated.
  const units = [...source.matchAll(/\s+|[^\s\p{M}]\p{M}*|\p{M}+/gu)];
  let folded = '';
  const offsets: Array<{ start:number; end:number }> = [];
  for (const unit of units) {
    const value = canonical(unit[0]);
    folded += value;
    for(let i=0;i<value.length;i++) offsets.push({start:unit.index,end:unit.index+unit[0].length});
  }
  const index=folded.indexOf(quote);
  if(index<0||folded.indexOf(quote,index+1)>=0) return null;
  return source.slice(offsets[index].start,offsets[index+quote.length-1].end);
}
