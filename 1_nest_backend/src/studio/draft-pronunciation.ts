import { createHash } from 'node:crypto';
import { prepareTtsInput } from './speech-normalizer';
import type { StudioItem } from './studio.contracts';

export const DRAFT_PRONUNCIATION_VERSION = 'draft-pronunciation/1';

export function draftPronunciation(text:string, overrides?:Record<string,string>) {
  const input=prepareTtsInput(text,overrides);
  const advisory=input.ambiguousTerms.filter(term=>{
    // Preserve markers of register. Choosing who is speaking or how they
    // address someone would change the source, so retain the literal token.
    if(['đcđ','cmn','clm'].includes(term.term))return true;
    if(!/^[tbce]$/u.test(term.term))return false;
    return /^\s+(?:ơi|nè|ạ|đã|đang|vẫn|cũng|thấy|từng|nghĩ|nói|làm)(?![\p{L}\p{N}_])/u
      .test(input.inputText.slice(term.end));
  });
  const explicitUnknown=Array.from(input.inputText.matchAll(
    /(?<![\p{L}\p{N}_@#])([A-Z]{2,8})(?=[ \t]*,?[ \t]*(?:nghĩa là|tức là|ý mình là|là viết tắt của)(?:\s|$))/gu,
  )).filter(match=>!input.changes.some(change=>change.start<=match.index&&change.end>=match.index+match[1].length))
    .filter(match=>!input.ambiguousTerms.some(term=>term.start===match.index))
    .map(match=>({term:match[1],start:match.index,end:match.index+match[1].length,reason:'EXPLICIT_DEFINITION_REQUIRES_EVIDENCE'}));
  return {input,advisory,material:[...input.ambiguousTerms.filter(term=>!advisory.includes(term)),...explicitUnknown]};
}

const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
type SourceItem=Pick<StudioItem,'id'|'sourceReference'|'spokenText'|'originalText'|'pronunciationOverrides'>;
export function groupedPronunciationTargets(items: SourceItem[]) {
  return items.flatMap(item=>{
    const {input,material}=draftPronunciation(item.spokenText,item.pronunciationOverrides);
    return [...new Set(material.map(row=>row.term))].map(term=>{
      const spans=material.filter(row=>row.term===term).map(({start,end})=>({start,end}));
      return {itemId:item.id,sourceId:item.sourceReference?.entityId??item.id,term,spans,
        contextHash:hash(input.inputText),normalizationVersion:input.normalizationVersion,
        text:input.inputText,originalText:item.originalText??input.inputText};
    });
  });
}
type Target=ReturnType<typeof groupedPronunciationTargets>[number];
export interface MachinePronunciationReading {
  itemId:string;sourceId:string;term:string;reading:string;contextHash:string;
  normalizationVersion:string;spans:Target['spans'];evidenceStart:number;evidenceEnd:number;
  evidenceHash:string;provenance:'MACHINE_SOURCE_ANCHORED';policyVersion:typeof DRAFT_PRONUNCIATION_VERSION;
}

export function validateGroupedPronunciation(raw:string,targets:Target[]):MachinePronunciationReading[] {
  let parsed:unknown;
  try{parsed=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}
  catch{throw Error('AI_PRONUNCIATION_SCHEMA_INVALID');}
  if(!Array.isArray(parsed)||parsed.length>targets.length)throw Error('AI_PRONUNCIATION_SCHEMA_INVALID');
  const seen=new Set<string>();
  return parsed.map(row=>{
    const target=targets.find(item=>item.itemId===row?.itemId&&item.term===row?.term);
    if(!target||Object.keys(row).sort().join(',')!=='itemId,quote,reading,term'||
      typeof row.reading!=='string'||!/^[\p{L}]+(?: [\p{L}]+){0,5}$/u.test(row.reading)||
      row.reading.length>45||typeof row.quote!=='string'||row.quote.length>200)
      throw Error('AI_PRONUNCIATION_SCHEMA_INVALID');
    const key=target.itemId+'\0'+target.term;
    if(seen.has(key))throw Error('AI_PRONUNCIATION_SCHEMA_INVALID');
    seen.add(key);
    const start=target.originalText.indexOf(row.quote);
    // An author definition is stronger evidence than a model's guess. The
    // quote must bind the exact term to the proposed reading in this item.
    const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const cue=new RegExp('(?<![\\p{L}\\p{N}_])'+escape(target.term)
      +'[ \t]*(?:,?[ \t]*(?:nghĩa là|tức là|ý mình là|là viết tắt của))[ \t]+'
      +escape(row.reading)+'(?![\\p{L}\\p{N}_])','iu');
    if(start<0||target.spans.length!==1||!cue.test(row.quote))throw Error('AI_PRONUNCIATION_EVIDENCE_UNVERIFIED');
    return {itemId:target.itemId,sourceId:target.sourceId,term:target.term,reading:row.reading,
      contextHash:target.contextHash,normalizationVersion:target.normalizationVersion,spans:target.spans,
      evidenceStart:start,evidenceEnd:start+row.quote.length,evidenceHash:hash(row.quote),
      provenance:'MACHINE_SOURCE_ANCHORED',policyVersion:DRAFT_PRONUNCIATION_VERSION};
  });
}

export function scopedMachineOverrides(item:SourceItem,readings:MachinePronunciationReading[]) {
  const current=groupedPronunciationTargets([item]);
  const overrides:Record<string,string>={...item.pronunciationOverrides};
  for(const reading of readings){
    if(reading.itemId!==item.id||Object.prototype.hasOwnProperty.call(overrides,reading.term))continue;
    const target=current.find(row=>row.term===reading.term&&row.contextHash===reading.contextHash&&
      row.normalizationVersion===reading.normalizationVersion&&row.sourceId===reading.sourceId);
    if(!target||hash(target.originalText.slice(reading.evidenceStart,reading.evidenceEnd))!==reading.evidenceHash)continue;
    const proposed={...overrides,[reading.term]:reading.reading};
    const rendered=prepareTtsInput(item.spokenText,proposed);
    const edits=rendered.changes.filter(change=>change.ruleId==='OVERRIDE-USER'&&change.before===reading.term);
    if(rendered.valid&&edits.length===target.spans.length&&edits.every(edit=>
      target.spans.some(span=>span.start===edit.start&&span.end===edit.end)))
      overrides[reading.term]=reading.reading;
  }
  return overrides;
}
