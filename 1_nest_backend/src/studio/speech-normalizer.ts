import {
  AMBIGUOUS_REASONS,
  VERBATIM_ASCII_INITIALISMS,
  socialReading,
  PRONOUN_LETTERS,
  PRESERVED_STYLE_TERMS,
  SPEECH_DICTIONARY_VERSION,
  SPEECH_NORMALIZER_VERSION,
  SPEECH_PHRASES,
  SPEECH_POLICY_VERSION,
  SPEECH_RULES,
  type RuleContext,
  type RuleToken,
  type SpeechRule,
} from './speech-rules';
import {
  NUMBER_READING_VERSION,
  applyEdits,
  numberEdits,
  type TextEdit,
} from './spoken-numbers';

/**
 * Offline Vietnamese speech normalization engine (V3). One pipeline for Studio and
 * Auto Generate Videos:
 *   protection → tokenization → overrides → phrases → context/dictionary rules →
 *   number/unit normalization → symbols → conflict resolution → single-pass apply →
 *   validation (protected tokens + idempotency).
 * All edits are positioned over the input text, so no rule can transform the output
 * of another rule, and re-running the engine on its own output changes nothing.
 * No network, no inference, no cost.
 */
export type SpeechMode = 'SCRIPT' | 'TTS';
export type SpeechStage =
  | 'OVERRIDE'
  | 'PHRASE'
  | 'NUMBER'
  | 'CONTEXT'
  | 'DICTIONARY'
  | 'SYMBOL';
interface ContextualDefinitionEvidence {
  schemaVersion: 'speech-definition/1';
  provenance: 'SOURCE_EXPLICIT_DEFINITION';
  phrase: string;
  definitionStart: number;
  definitionEnd: number;
}
export interface SpeechChange {
  evidence?: ContextualDefinitionEvidence;
  start: number;
  end: number;
  before: string;
  after: string;
  ruleId: string;
  stage: SpeechStage;
  category: string;
}
export interface AmbiguousTerm {
  term: string;
  start: number;
  end: number;
  reason: string;
}
export interface SpeechNormalization {
  normalizationVersion: string;
  dictionaryVersion: string;
  policyVersion: string;
  numberVersion: string;
  mode: SpeechMode;
  /** Exactly what was supplied (never modified). */
  originalText: string;
  /** NFC form that positions refer to. Equals originalText when already NFC. */
  inputText: string;
  spokenText: string;
  changes: SpeechChange[];
  ambiguousTerms: AmbiguousTerm[];
  warnings: string[];
  valid: boolean;
  ttsInputHash: string;
  cacheHit: boolean;
}
export interface NormalizeOptions {
  mode?: SpeechMode;
  overrides?: Record<string, string>;
}
const PRIORITY: Record<SpeechStage, number> = {
  OVERRIDE: 100,
  PHRASE: 80,
  NUMBER: 70,
  CONTEXT: 60,
  DICTIONARY: 50,
  SYMBOL: 40,
};
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
/** Browser- and Node-compatible SHA-256 hex digest (FIPS 180-4) so voice-settings stays bundleable. */
function sha(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const upperFirst = (s: string) =>
  s ? s[0].toLocaleUpperCase('vi') + s.slice(1) : s;
const PRONOUN_PREV = new Set([
  'giống',
  'như',
  'với',
  'của',
  'cho',
  'bảo',
  'hỏi',
  'nói',
  'nhắn',
  'gọi',
]);

interface Edit {
  evidence?: ContextualDefinitionEvidence;
  start: number;
  end: number;
  after: string;
  ruleId: string;
  stage: SpeechStage;
  category: string;
}
const rulesByTerm = new Map<string, SpeechRule[]>();
for (const rule of SPEECH_RULES)
  for (const term of rule.terms) {
    const key = rule.caseMode === 'exact' ? term : term.toLocaleLowerCase('vi');
    rulesByTerm.set(key, [...(rulesByTerm.get(key) || []), rule]);
  }
export const SPEECH_RULE_COUNT = {
  tokenRules: SPEECH_RULES.length,
  tokenTerms: SPEECH_RULES.reduce((sum, r) => sum + r.terms.length, 0),
  contextRules: SPEECH_RULES.filter((r) => r.when).length,
  phraseRules: SPEECH_PHRASES.length,
  numberRuleFamilies: 34,
  preservedStyleTerms: PRESERVED_STYLE_TERMS.size,
  ambiguousTermsTracked: Object.keys(AMBIGUOUS_REASONS).length,
};

export function protectedSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  const add = (re: RegExp) => {
    for (const m of text.matchAll(re)) {
      const s = m.index,
        e = s + m[0].length;
      if (!spans.some(([a, b]) => s < b && e > a)) spans.push([s, e]);
    }
  };
  add(/(?:https?:\/\/|www\.)[^\s]+/giu);
  add(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu);
  add(/(?<![\p{L}\p{N}_])@[\p{L}\p{N}._]+/gu);
  add(/(?<![\p{L}\p{N}_])#[\p{L}\p{N}_]+/gu);
  add(/(?<![\p{L}\p{N}])\/post\/[A-Za-z0-9_-]+/gu);
  add(/(?<![\p{L}\p{N}_])source:[A-Za-z0-9:_-]+/gu);
  return spans.sort((a, b) => a[0] - b[0]);
}
const inside = (spans: [number, number][], s: number, e: number) =>
  spans.some(([a, b]) => s < b && e > a);

interface Structure {
  tokens: RuleToken[];
  sentenceOf: number[];
  clauseOf: number[];
  sentenceWords: Set<string>[];
  clauseWords: Set<string>[];
  clauseTokens: number[][];
  sentenceQuestion: boolean[];
}
function analyse(text: string): Structure {
  const tokens: RuleToken[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}_]+(?:['’][\p{L}]+)?/gu))
    tokens.push({
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      lower: m[0].toLocaleLowerCase('vi'),
    });
  const sentenceOf: number[] = [],
    clauseOf: number[] = [];
  let sentence = 0,
    clause = 0;
  tokens.forEach((t, i) => {
    if (i > 0) {
      const gap = text.slice(tokens[i - 1].end, t.start);
      if (/[.!?…\n]/.test(gap)) {
        sentence++;
        clause++;
      } else if (/[,;:()"“”]|(?:^|\s)[-–—](?:\s|$)/.test(gap)) clause++;
    }
    sentenceOf.push(sentence);
    clauseOf.push(clause);
  });
  const sentenceWords: Set<string>[] = [],
    clauseWords: Set<string>[] = [],
    clauseTokens: number[][] = [],
    lastOfSentence: number[] = [];
  tokens.forEach((t, i) => {
    (sentenceWords[sentenceOf[i]] ||= new Set()).add(t.lower);
    (clauseWords[clauseOf[i]] ||= new Set()).add(t.lower);
    (clauseTokens[clauseOf[i]] ||= []).push(i);
    lastOfSentence[sentenceOf[i]] = i;
  });
  const sentenceQuestion = lastOfSentence.map((last, s) => {
    const nextFirst = tokens.findIndex((_, i) => sentenceOf[i] === s + 1);
    const gap = text.slice(
      tokens[last].end,
      nextFirst >= 0 ? tokens[nextFirst].start : text.length,
    );
    return gap.includes('?');
  });
  return {
    tokens,
    sentenceOf,
    clauseOf,
    sentenceWords,
    clauseWords,
    clauseTokens,
    sentenceQuestion,
  };
}
function contextFor(text: string, st: Structure, i: number): RuleContext {
  const token = st.tokens[i],
    prev = st.tokens[i - 1],
    next = st.tokens[i + 1],
    clause = st.clauseOf[i],
    sentence = st.sentenceOf[i];
  const before = new Set<string>();
  for (const j of st.clauseTokens[clause])
    if (j < i) before.add(st.tokens[j].lower);
  return {
    token,
    text,
    prev,
    next,
    prevSameClause: prev && st.clauseOf[i - 1] === clause ? prev : undefined,
    nextSameClause: next && st.clauseOf[i + 1] === clause ? next : undefined,
    sentenceStart: !prev || st.sentenceOf[i - 1] !== sentence,
    clauseStart: !prev || st.clauseOf[i - 1] !== clause,
    clauseEnd: !next || st.clauseOf[i + 1] !== clause,
    endsWithQuestion: st.sentenceQuestion[sentence],
    sentenceWords: st.sentenceWords[sentence],
    clauseWords: st.clauseWords[clause],
    clauseWordsBefore: before,
  };
}
function caseAllowed(rule: SpeechRule, c: RuleContext) {
  const t = c.token.text;
  if (rule.caseMode === 'any') return true;
  if (rule.caseMode === 'exact') return rule.terms.includes(t);
  return (
    t === c.token.lower || (c.sentenceStart && t === upperFirst(c.token.lower))
  );
}
function shapeCase(c: RuleContext, replacement: string, category: string) {
  if (category === 'ACRONYM' || category === 'TTS_PHONETIC') return replacement;
  const t = c.token.text,
    first = t[0];
  const allCaps =
    t.length > 1 && t === t.toLocaleUpperCase('vi') && /\p{L}/u.test(t);
  const startsUpper = first !== first.toLocaleLowerCase('vi');
  if (startsUpper && !allCaps) return upperFirst(replacement);
  if (allCaps && c.sentenceStart) return upperFirst(replacement);
  return replacement;
}
function symbolEdits(
  text: string,
  spans: [number, number][],
  mode: SpeechMode,
): Edit[] {
  const raw: { start: number; end: number; id: string }[] = [];
  const collect = (re: RegExp, id: string) => {
    for (const m of text.matchAll(re)) {
      const s = m.index,
        e = s + m[0].length;
      if (!inside(spans, s, e)) raw.push({ start: s, end: e, id });
    }
  };
  collect(/(?<![\p{L}\p{N}])(?:[:=]v+|xD|XD|k{3,})(?![\p{L}\p{N}])/gu, 'SYM-EMOTICON');
  collect(
    /\s*(?<![\p{L}\p{N}])[:;=][-^']?[)(]+(?![\p{L}\p{N}])\s*/gu,
    'SYM-EMOTICON',
  );
  collect(/\s*(?:→|←|↔|⇒|⇐|⟶|->|=>|<--?)\s*/gu, 'SYM-ARROW');
  raw.sort((a, b) => a.start - b.start);
  const merged: typeof raw = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  const edits: Edit[] = merged.map((r) => {
    const hasNewline = text.slice(r.start, r.end).includes('\n');
    return {
      start: r.start,
      end: r.end,
      after:
        r.start > 0 && r.end < text.length ? (hasNewline ? '\n' : ' ') : '',
      ruleId: r.id,
      stage: 'SYMBOL' as const,
      category: 'OMIT_SPOKEN',
    };
  });
  if (mode === 'TTS') {
    for (const m of text.matchAll(
      /(?<=[\p{L}\p{N}])\s+\+\s+(?=[\p{L}\p{N}])/gu,
    )) {
      const s = m.index,
        e = s + m[0].length;
      if (!inside(spans, s, e))
        edits.push({
          start: s,
          end: e,
          after: ' cộng ',
          ruleId: 'SYM-PLUS-CONJ',
          stage: 'SYMBOL' as const,
          category: 'SYMBOL',
        });
    }
  }
  return edits;
}
/** Resolve an unfamiliar initialism only from a matching explicit definition in the same source. */
function contextualDefinitions(src:string, spans:[number,number][], tokens:RuleToken[]) {
  const definitions = new Map<string, Array<ContextualDefinitionEvidence & {open:number}>>();
  for (const match of src.matchAll(/\(([A-Z]{2,8})\)/g)) {
    const term=match[1], open=match.index, end=open+match[0].length;
    if (rulesByTerm.has(term.toLocaleLowerCase('vi')) || rulesByTerm.has(term) || inside(spans,open,end)) continue;
    // Bound the lookbehind and require consecutive word initials, not a match
    // assembled across punctuation or paragraphs.
    const prefix=src.slice(Math.max(0,open-240),open);
    const phrase=prefix.match(new RegExp('(?<![\\p{L}\\p{N}])([\\p{L}]+(?:[ \\t]+[\\p{L}]+){'+(term.length-1)+'})[ \\t]*$','u'))?.[1];
    if (!phrase) continue;
    const initials=phrase.split(/\s+/u).map(word=>word.normalize('NFD')
      .replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d')[0]).join('').toUpperCase();
    if(initials!==term) continue;
    const start=open-(prefix.match(/[ \t]*$/u)?.[0].length??0)-phrase.length;
    if(inside(spans,start,end)) continue;
    const row: ContextualDefinitionEvidence & {open:number}={
      schemaVersion:'speech-definition/1',provenance:'SOURCE_EXPLICIT_DEFINITION',
      phrase,definitionStart:start,definitionEnd:end,open,
    };
    definitions.set(term,[...(definitions.get(term)??[]),row]);
  }
  const edits:Edit[]=[], conflicts=new Set<string>();
  for(const [term,rows] of definitions){
    if(new Set(rows.map(row=>row.phrase.toLocaleLowerCase('vi').replace(/\s+/gu,' '))).size>1){
      conflicts.add(term);
      continue;
    }
    for(const row of rows){
      const {open,...evidence}=row;
      const start=open-(src.slice(0,open).match(/[ \t]*$/u)?.[0].length??0);
      edits.push({start,end:row.definitionEnd,after:'',ruleId:'CTX-EXPLICIT-DEFINITION',
        stage:'CONTEXT',category:'ABBREVIATION',evidence});
    }
    for(const token of tokens){
      if(token.text!==term||inside(spans,token.start,token.end)||token.start<rows[0].definitionEnd||
         rows.some(row=>token.start>=row.open&&token.end<=row.definitionEnd)) continue;
      const {open,...evidence}=rows[0];
      edits.push({start:token.start,end:token.end,after:evidence.phrase.toLocaleLowerCase('vi'),
        ruleId:'CTX-EXPLICIT-DEFINITION',stage:'CONTEXT',category:'ABBREVIATION',evidence});
    }
  }
  return {edits,conflicts};
}

export function occurrenceOverrideKey(text:string,start:number) {
  return '@p:'+sha(text.normalize('NFC'))+':'+start;
}

const vietnameseLetterNames: Record<string,string> = {
  A:'a', B:'bê', C:'xê', D:'đê', E:'e', F:'ép', G:'giê', H:'hát',
  I:'i', J:'giây', K:'ca', L:'e lờ', M:'em mờ', N:'en nờ', O:'o',
  P:'pê', Q:'quy', R:'e rờ', S:'ét', T:'tê', U:'u', V:'vê',
  W:'vê kép', X:'ích', Y:'i dài', Z:'dét', Đ:'đê có gạch',
};

// Case is typography, not evidence for expanding a word. Keep a conservative
// orthographic test here: neither a single vowel nor a successful G2P call
// alone licenses an unknown code. Definitions and reviewed readings win first.
function looksLexical(term:string,left:string) {
  if (/(?:^|[^\p{L}])(?:mã(?: số| định danh| sản phẩm| đơn hàng| code)?|viết tắt|ký hiệu|kí hiệu|biến|chuỗi|model|viết gọn|viết tắt là|viết tắt của|từ viết tắt|code)\s*[:=]?\s*$/iu.test(left))return false;
  const base=term.normalize('NFD').replace(/\p{M}/gu,'').replace(/Đ/g,'D');
  // Vietnamese onset, medial/nucleus and valid terminal. Short stop codas
  // without a written tone are especially easy to confuse with letter codes.
  if(/^(?:NGH|NG|NH|CH|GH|GI|KH|PH|QU|TH|TR|[BCDGHKLMNPQRSTVX])?(?:[AEIOUY]|AI|AO|AU|AY|EO|EU|IA|IE|IU|OA|OE|OI|OO|UA|UE|UI|UO|UU|UY|YA|YE|IEU|OAI|OAO|OAY|UAI|UAU|UOI|UOU|UYA|UYE)(?:NG|NH|[MN])?$/u.test(base)&&
      !/^Q(?!U)/u.test(base)&&!/^GI$/u.test(base)&&
      !(/^[AEIOUY]+$/u.test(base)&&term===base)&&!/^[B-DF-HJ-NP-TV-XZ]Y$/u.test(base))return true;
  if(/[^A-Z]/u.test(term))return term.normalize('NFD')!==term&&
    /^(?:NGH|NG|NH|CH|GH|GI|KH|PH|QU|TH|TR|[BCDGHKLMNPQRSTVX])?[AEIOUY]{1,3}(?:NG|NH|CH|[CMNPT])?$/u.test(base);
  // For Latin loans and names require an English-like onset and a complete
  // rhyme on each syllable. Short vowel-bearing codes still need evidence.
  if(term.length<4||/Q(?!U)|[AEIOUY]{4}|[BCDFGHJKLMNPQRSTVWXZ]{4}/u.test(term))return false;
  const syllable=/(?:[BCDFGHJKLMNPRSTVWXYZ]|CH|SH|TH|PH|WH|RH|KN|WR|QU|[BCDFGPT][LR]|S[CHKLMNPWTR]|STR|SCR|SPR|SCH)?[AEIOUY]{1,2}(?:[BCDFGHKLMNPRSTVX]|LL|SS|CK|GN|LK|SK|FT|RK|RN|ND|NT|RD|RT|ST|LD|NG|NK|SH|TH|GH|CH|GHT|NCH|RTH)?/u;
  return new RegExp('^(?:'+syllable.source+'){1,5}$','u').test(term);
}

function hasAcademicEvidence(src:string,start:number,end:number){
  const left=src.slice(Math.max(0,start-72),start).split(/[.!?;\n]/u).pop()!;
  const right=src.slice(end,end+42).split(/[.!?;\n]/u)[0];
  if(/(?<!\p{L})(?:máu|lập trình|mã|biến|hệ số|vitamin|thẻ|gói|phiên bản|phần mềm|dương tính|ký hiệu|hạng xe|dòng máy|voucher|phần thưởng|huy hiệu|danh hiệu)(?!\p{L})/iu.test(left+' '+right))return false;
  if(!/^(?:$|[\s,:"”'’)]|…)/u.test(right))return false;
  return /(?:^|[^\p{L}])(?:điểm(?:\s+(?:môn|chữ|số))?|xếp loại|học phần|làm bài|thi môn|thi.{0,40}được|(?:đạt|được|nhận|lấy)(?:\s+(?:điểm|loại))?)\s*[:=]?\s*$/iu.test(left);
}

function core(
  src: string,
  mode: SpeechMode,
  overrides: Record<string, string>,
): {
  spoken: string;
  changes: SpeechChange[];
  ambiguous: AmbiguousTerm[];
  warnings: string[];
  protectedStrings: string[];
} {
  const warnings: string[] = [];
  const spans = protectedSpans(src);
  const st = analyse(src);
  const contextual=contextualDefinitions(src,spans,st.tokens);
  const candidates: Edit[] = contextual.edits.filter(edit=>!Object.keys(overrides).some(term=>
    src.slice(edit.start,edit.end).includes(term)));
  if (mode === 'TTS') {
    for(const m of src.matchAll(/(?<![\p{L}\p{N}_@#])(?:F&B|[ay]\/c)(?![\p{L}\p{N}_])/gu)){
      const code=m[0];
      if(code!=='F&B'&&/(?:mã|đường|biến|phép chia|tỉ số)\s*$/iu.test(src.slice(0,m.index)))continue;
      candidates.push({start:m.index,end:m.index+code.length,after:code==='F&B'?'ép en bi':code==='a/c'?'anh chị':'yêu cầu',
        ruleId:'TTS-COMPOUND',stage:'PHRASE',category:'TTS_PHONETIC'});
    }
    for (const match of src.matchAll(/(?<![\p{L}\p{N}_@#])([A-DF])[+＋](?![\p{L}\p{N}_+＋])/gu)) {
      if (hasAcademicEvidence(src,match.index,match.index+2)) {
        candidates.push({start:match.index,end:match.index+2,after:vietnameseLetterNames[match[1]]+' cộng',
          ruleId:'TTS-LETTER-GRADE',stage:'PHRASE',category:'TTS_PHONETIC'});
      }
    }
    for (const match of src.matchAll(/(?<![\p{L}\p{N}_@#])R&D(?![\p{L}\p{N}_])/gu)) {
      candidates.push({start:match.index,end:match.index+match[0].length,after:'a rờ en đê',
        ruleId:'TTS-R-AND-D',stage:'PHRASE',category:'TTS_PHONETIC'});
    }
    for (const match of src.matchAll(/(?<=(?<![\p{L}\p{N}_])(?:dạy|học|kèm)[ \t])1[ \t]*:[ \t]*1(?![\p{L}\p{N}_])/giu)) {
      candidates.push({start:match.index,end:match.index+match[0].length,after:'một kèm một',
        ruleId:'TTS-ONE-TO-ONE-TUITION',stage:'PHRASE',category:'NUMBER'});
    }
  }
  // 1. User pronunciation overrides (highest priority, exact whole-term match).
  for (const [term, replacement] of Object.entries(overrides)) {
    if (term.startsWith('@p:')) {
      const position=Number(term.slice(term.lastIndexOf(':')+1));
      const token=st.tokens.find(row=>row.start===position);
      // A historic KEEP_REGISTER decision carries no reading. It cannot
      // suppress a later deterministic pronunciation backed by local context.
      if (mode==='TTS'&&token&&replacement!==token.text&&term===occurrenceOverrideKey(src,position)&&
        !Object.prototype.hasOwnProperty.call(overrides,token.text)&&!inside(spans,token.start,token.end))
        candidates.push({ start:token.start,end:token.end,after:replacement,
          ruleId:'OVERRIDE-MACHINE-CONTEXT',stage:'OVERRIDE',category:'MACHINE_PRONUNCIATION' });
      continue;
    }
    const re = new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegex(term)}(?![\\p{L}\\p{N}_])`,
      'gu',
    );
    for (const m of src.matchAll(re))
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        after: replacement,
        ruleId: 'OVERRIDE-USER',
        stage: 'OVERRIDE',
        category: 'USER_PRONUNCIATION',
      });
  }
  // 2. Phrases (longest first), then context and dictionary token rules.
  const phrases = [...SPEECH_PHRASES].sort(
    (a, b) => b.words.length - a.words.length,
  );
  st.tokens.forEach((token, i) => {
    if (inside(spans, token.start, token.end)) return;
    // The analyser stores only the letter. Keep an unresolved suffix bound
    // to it so a pronoun, unit, phrase or single-letter override cannot win.
    if(mode==='TTS'&&/^[A-Z]$/u.test(token.text)&&/^[+＋]/u.test(src.slice(token.end)))return;
    const phrase = phrases.find((ph) =>
      ph.words.every(
        (w, k) =>
          st.tokens[i + k]?.lower === w &&
          (k === 0 ||
            /^[\s.]{1,2}$/.test(
              src.slice(st.tokens[i + k - 1].end, st.tokens[i + k].start),
            )),
      ),
    );
    if (phrase) {
      const last = st.tokens[i + phrase.words.length - 1];
      candidates.push({
        start: token.start,
        end: last.end,
        after: phrase.spoken,
        ruleId: phrase.id,
        stage: 'PHRASE',
        category: phrase.category,
      });
      return;
    }
    const rules = [
      ...(rulesByTerm.get(token.text) || []),
      ...(token.text === token.lower ? [] : rulesByTerm.get(token.lower) || []),
    ].filter((r, idx, all) => all.indexOf(r) === idx);
    if (mode==='TTS' && !contextual.conflicts.has(token.text) && !VERBATIM_ASCII_INITIALISMS.has(token.text)) {
      const evidence=socialReading(src,token);
      if(evidence) candidates.push({start:token.start,end:token.end,
        after:shapeCase(contextFor(src,st,i),evidence.reading,'TTS_PHONETIC'),ruleId:evidence.id,
        stage:'CONTEXT',category:'TTS_PHONETIC'});
    }
    if (!rules.length||VERBATIM_ASCII_INITIALISMS.has(token.text)) return;
    const ctx = contextFor(src, st, i);
    for (const rule of rules) {
      if (rule.ttsOnly && mode !== 'TTS') continue;
      if (!caseAllowed(rule, ctx)) continue;
      if (rule.when && !rule.when(ctx)) continue;
      const spoken =
        typeof rule.spoken === 'function' ? rule.spoken(ctx) : rule.spoken;
      candidates.push({
        start: token.start,
        end: token.end,
        after: shapeCase(ctx, spoken, rule.category),
        ruleId: rule.id,
        stage: rule.id.startsWith('CTX-') ? 'CONTEXT' : 'DICTIONARY',
        category: rule.category,
      });
      break;
    }
  });
  // 3. Numbers, money, dates, units (TTS only). Claim protected spans plus any
  //    alphanumeric tokens already handled by overrides or dictionary (e.g. in4).
  if (mode === 'TTS') {
    const claimedForNumbers: [number, number][] = [
      ...spans,
      ...candidates
        .filter(
          (c) =>
            c.stage === 'OVERRIDE' ||
            /\d/.test(src.slice(c.start, c.end)),
        )
        .map((c): [number, number] => [c.start, c.end]),
    ];
    const numbers = numberEdits(src, claimedForNumbers);
    warnings.push(...numbers.warnings);
    for (const e of numbers.edits as TextEdit[])
      candidates.push({
        start: e.start,
        end: e.end,
        after: e.after,
        ruleId: 'NUM-' + e.rule,
        stage: 'NUMBER',
        category: 'NUMBER',
      });
  }
  // 4. Visual-only symbols that must not be voiced (plus spoken '+' in TTS mode).
  candidates.push(...symbolEdits(src, spans, mode));
  // 5. Conflict resolution: priority, then longer span, then position.
  const accepted: Edit[] = [];
  for (const c of [...candidates].sort(
    (a, b) =>
      PRIORITY[b.stage] - PRIORITY[a.stage] ||
      b.end - b.start - (a.end - a.start) ||
      a.start - b.start,
  ))
    if (c.stage === 'OVERRIDE' || !inside(spans, c.start, c.end))
      if (!accepted.some((x) => c.start < x.end && c.end > x.start))
        accepted.push(c);
  accepted.sort((a, b) => a.start - b.start);
  const spokenEdits = accepted;
  const changes: SpeechChange[] = spokenEdits
    .filter((e) => e.after !== src.slice(e.start, e.end))
    .map((e) => ({
      start: e.start,
      end: e.end,
      before: src.slice(e.start, e.end),
      after: e.after,
      ruleId: e.ruleId,
      stage: e.stage,
      category: e.category,
      ...(e.evidence?{evidence:e.evidence}:{}),
    }));
  const spoken = applyEdits(
    src,
    spokenEdits.map((e) => ({
      start: e.start,
      end: e.end,
      after: e.after,
      rule: e.ruleId,
    })),
  ).trim();
  // 6. Unresolved ambiguous tokens are kept verbatim and reported.
  const ambiguous: AmbiguousTerm[] = [];
  st.tokens.forEach((token, i) => {
    if(mode==='TTS'&&/^[A-Z]$/u.test(token.text)&&/^[+＋]/u.test(src.slice(token.end))&&
        !inside(spans,token.start,token.end)){
      const end=token.end+1;
      if(!accepted.some(c=>c.start<=token.start&&c.end>=end&&c.after!==src.slice(c.start,c.end)))
        ambiguous.push({term:src.slice(token.start,end),start:token.start,end,reason:'Unverified letter-plus notation'});
      return;
    }
    if (
      inside(spans, token.start, token.end) ||
      accepted.some((e) => token.start < e.end && token.end > e.start)
    )
      return;
    const key = token.lower;
    const ctx = contextFor(src, st, i);
    // Resolve and diagnose each token against the same protected occurrence.
    if(mode==='TTS'&&!contextual.conflicts.has(token.text)){
      if(VERBATIM_ASCII_INITIALISMS.has(token.text)||
         (token.text==='VS'&&ctx.nextSameClause?.lower==='code'))return;
      if(PRESERVED_STYLE_TERMS.has(key))return;
    }
    const unknownInitialism=mode==='TTS'&&/^\p{Lu}{2,}$/u.test(token.text)&&
      !looksLexical(token.text,src.slice(Math.max(0,token.start-48),token.start));
    const unfamiliar = mode==='TTS'&&/^[b-df-hj-np-tv-xzđ]{2,6}$/iu.test(token.text);
    const unlicensedAddress=mode==='TTS'&&/^[atceb]$/iu.test(token.text)&&
      !/(?:chữ|hạng|mã|vitamin|biến|câu|nhóm|lớp|đáp án|điểm|khu|loại|hệ|khối|học phần|nốt|phương án|cổng|phần|bảng|bằng|cấp|đội|căn|bên|tòa|đề|đường|phím)\s+$/iu.test(src.slice(0,token.start))&&
      !/[+&=\/-]/u.test(src[token.end]??'')&&!/[&=\/-]/u.test(src[token.start-1]??'')&&
      !/^(?:\s*(?:major|minor|mazor|trưởng|thứ|cộng|trừ|vuông|mũ|bình phương|nhân|chia))(?!\p{L})/iu.test(src.slice(token.end))&&
      (!ctx.prevSameClause||!!ctx.nextSameClause||token.text===key);
    const reason = contextual.conflicts.has(token.text)
      ? 'Conflicting explicit definitions in this source'
      : key==='cbi'?'Unverified preparation shorthand'
      : unlicensedAddress?'Unresolved single-letter address':unknownInitialism?'Unregistered initialism':AMBIGUOUS_REASONS[key]??(unfamiliar?'Unfamiliar consonant abbreviation':null);
    if (!reason) return;
    if(token.text.length===1&&!unlicensedAddress&&PRONOUN_LETTERS.has(key)&&
       !contextual.conflicts.has(token.text))return;
    if (key === 'vs' && (token.text === 'VS' || ctx.nextSameClause?.lower === 'code' ||
      (/^\p{Lu}/u.test(ctx.prevSameClause?.text ?? '') && /^\p{Lu}/u.test(ctx.nextSameClause?.text ?? ''))))
      return; // Keep a product name or explicit comparison as written.
    if (token.text.length === 1&&!unlicensedAddress) {
      const nextWord = ctx.nextSameClause?.text ?? '';
      const pronounLike =
        /^\p{Ll}/u.test(nextWord) ||
        (!!ctx.prevSameClause && PRONOUN_PREV.has(ctx.prevSameClause.lower));
      if (
        PRONOUN_LETTERS.has(key)
          ? !pronounLike
          : token.text !== key || !(ctx.prev || ctx.next)
      )
        return;
    }
    ambiguous.push({
      term: token.text,
      start: token.start,
      end: token.end,
      reason,
    });
  });
  return {
    spoken,
    changes,
    ambiguous,
    warnings,
    protectedStrings: spans.map(([a, b]) => src.slice(a, b)),
  };
}
const cache = new Map<string, SpeechNormalization>();
export function clearSpeechNormalizerCache() {
  cache.clear();
}
export function normalizeSpeech(
  input: string,
  options: NormalizeOptions = {},
): SpeechNormalization {
  const mode = options.mode ?? 'TTS',
    overrides = options.overrides ?? {};
  const key = JSON.stringify([
    SPEECH_NORMALIZER_VERSION,
    SPEECH_DICTIONARY_VERSION,
    SPEECH_POLICY_VERSION,
    NUMBER_READING_VERSION,
    mode,
    input,
    overrides,
  ]);
  const hit = cache.get(key);
  if (hit) return { ...structuredClone(hit), cacheHit: true };
  const src = input.normalize('NFC');
  const first = core(src, mode, overrides);
  const failures: string[] = [];
  // Validation: protected tokens survive verbatim, output is usable, and the
  // result is a fixed point (idempotent) for the same mode and overrides.
  let cursor = 0;
  for (const p of first.protectedStrings) {
    const at = first.spoken.indexOf(p, cursor);
    if (
      at < 0 &&
      !Object.values(overrides).some((v) => v.includes(p)) &&
      !Object.keys(overrides).some((k) => p.includes(k))
    )
      failures.push('PROTECTED_TOKEN_LOST');
    else if (at >= 0) cursor = at + p.length;
  }
  if (/[\uE000-\uF8FF]/u.test(first.spoken)) failures.push('PLACEHOLDER_LEAK');
  if (/[\p{L}\p{N}]/u.test(src) && !/[\p{L}\p{N}]/u.test(first.spoken))
    failures.push('EMPTY_SPOKEN_TEXT');
  if (first.spoken.length > src.length * 4 + 128) failures.push('LENGTH_BOUND');
  if (first.changes.length && !failures.length) {
    const again = core(first.spoken, mode, overrides);
    if (again.spoken !== first.spoken) failures.push('NOT_IDEMPOTENT');
  }
  const valid = failures.length === 0;
  const spokenText = valid ? first.spoken : src.trim();
  const warnings = [...first.warnings];
  if (mode === 'TTS') {
    const withoutProtected = applyEdits(
      spokenText,
      protectedSpans(spokenText).map(([start, end]) => ({
        start,
        end,
        after: ' '.repeat(end - start),
        rule: 'MASK',
      })),
    );
    if (
      /\d/.test(withoutProtected) &&
      !warnings.some((w) => w.startsWith('REVIEW_'))
    )
      warnings.push('REVIEW_UNSUPPORTED_NUMBER');
  }
  if (!valid) warnings.push('VALIDATION_FALLBACK: ' + failures.join(','));
  const result: SpeechNormalization = {
    normalizationVersion: [
      SPEECH_NORMALIZER_VERSION,
      SPEECH_DICTIONARY_VERSION,
      SPEECH_POLICY_VERSION,
      NUMBER_READING_VERSION,
    ].join(' / '),
    dictionaryVersion: SPEECH_DICTIONARY_VERSION,
    policyVersion: SPEECH_POLICY_VERSION,
    numberVersion: NUMBER_READING_VERSION,
    mode,
    originalText: input,
    inputText: src,
    spokenText,
    changes: valid ? first.changes : [],
    ambiguousTerms: first.ambiguous,
    warnings,
    valid,
    ttsInputHash: sha(spokenText),
    cacheHit: false,
  };
  if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
  cache.set(key, structuredClone(result));
  return result;
}
/** The exact string handed to Kokoro, plus everything needed to audit it. */
export function prepareTtsInput(
  text: string,
  overrides: Record<string, string> = {},
) {
  return normalizeSpeech(text, { mode: 'TTS', overrides });
}
export interface NormalizationRecord {
  originalText: string;
  displayText: string;
  /** Narration/script text the editor holds (teencode already expanded). */
  spokenText: string;
  /** Exactly what Kokoro receives (script text + number/unit reading). */
  ttsInputText: string;
  normalizationVersion: string;
  /** Positions refer to `spokenText`. */
  normalizationChanges: SpeechChange[];
  ambiguousTerms: AmbiguousTerm[];
  warnings: string[];
  ttsInputHash: string;
}
export function buildNormalizationRecord(item: {
  originalText: string;
  displayText: string;
  spokenText: string;
  pronunciationOverrides?: Record<string, string>;
}): NormalizationRecord {
  const tts = prepareTtsInput(item.spokenText, item.pronunciationOverrides);
  return {
    originalText: item.originalText,
    displayText: item.displayText,
    spokenText: item.spokenText,
    ttsInputText: tts.spokenText,
    normalizationVersion: tts.normalizationVersion,
    normalizationChanges: tts.changes,
    ambiguousTerms: tts.ambiguousTerms,
    warnings: tts.warnings,
    ttsInputHash: tts.ttsInputHash,
  };
}

// Read-only compatibility proof for a pre-3.5 TTS failure. No spoken text,
// audio, approval or overrides leave this function.
export function matchesHistoricalSpelling(text:string, targets:ReadonlyArray<{term:string;start:number;end:number}>,expected:string){
  const evidence:Record<string,string>={};
  for(const {term,start,end} of targets){
    if(!/^[b-df-hj-np-tv-xzđ]{2,5}$/u.test(term)||text.slice(start,end)!==term)continue;
    const spelling=Array.from(term.toUpperCase(),c=>vietnameseLetterNames[c]);
    if(spelling.every(Boolean))evidence[occurrenceOverrideKey(text,start)]=spelling.join(' ');
  }
  if(!Object.keys(evidence).length)return false;
  const legacy=prepareTtsInput(text,evidence);
  return legacy.valid&&legacy.ttsInputHash===expected;
}
