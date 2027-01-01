import { occurrenceOverrideKey, prepareTtsInput, protectedSpans } from './speech-normalizer';
import { AMBIGUOUS_REASONS, PRESERVED_STYLE_TERMS } from './speech-rules';
// Shared JSON settings contract used by the Studio UI and backend.
export const VOICE_SPEED = {
  min: 0.5,
  max: 3,
  step: 0.05,
  default: 1.2,
} as const;
export const VOICE_SPEED_PRESETS = [1.0, 1.1, 1.2, 1.3] as const;
export function spokenAmbiguities(text: string,overrides:Record<string,string>={}): string[] {
  const input=prepareTtsInput(text,overrides);
  const spans=protectedSpans(input.inputText);
  // Manual bulk approval still requires a register decision for the author's
  // shorthand even when the unpublished TTS projection can read it.
  const pending=input.ambiguousTerms.map(({term,start})=>({term,start}));
  for(const match of input.inputText.matchAll(/(?<![\p{L}\p{N}_])\p{L}{1,6}(?![\p{L}\p{N}_])/gu)){
    const [term]=match, key=term.toLowerCase(),start=match.index;
    if(key!=='t'&&!(PRESERVED_STYLE_TERMS.has(key)&&AMBIGUOUS_REASONS[key]))continue;
    if(spans.some(([a,b])=>start>=a&&start<b)||overrides[term]||overrides[occurrenceOverrideKey(input.inputText,start)])continue;
    pending.push({term,start});
  }
  return [...new Set(pending.sort((a,b)=>a.start-b.start).map(row=>row.term))];
}
export function validVoiceSpeed(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= VOICE_SPEED.min &&
    value <= VOICE_SPEED.max &&
    Math.abs(value / VOICE_SPEED.step - Math.round(value / VOICE_SPEED.step)) <
      1e-7
  );
}
export function atempoFilter(speed: number): string {
  if (!validVoiceSpeed(speed))
    throw Error('Speed must be 0.5–3.0 in steps of 0.05');
  const factors: number[] = [];
  while (speed > 2) {
    factors.push(2);
    speed /= 2;
  }
  factors.push(speed);
  return factors.map((v) => `atempo=${v}`).join(',');
}
