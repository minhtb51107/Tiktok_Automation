// Read-only replay. Run from 1_nest_backend with ts-node/register/transpile-only.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { normalizeSpeech } = require('../src/studio/speech-normalizer');
const { spokenAmbiguities } = require('../src/studio/voice-settings');
const router = require('../src/data-engine/evaluation-router');
const { draftPronunciation, draftSpeechEligibility } = require('../src/studio/draft-pronunciation');
const { classifyReplyPromotion, promotionalIntent } = require('../src/data-engine/content-selection');
const holdout = require('./production-quality-holdout.json');

const cases = [
  ['development', '17b06a286953e4963c9e18298e7f04b02e0cb87152fbfc761cf8bd67991330b1', '61abff8195897e8ba1c183159701aba41a34f2d963d9aff08614e1425675bc37'],
  ['development', 'c8fcb80246df328a70fe64c86c2fbaab9fdd4427764d507212d6551d3d162bc4', '8b5e928f3240cc71a515abee3d12a1a9a7be88279a1ac42f6ccc228cbca95bea'],
  ['holdout', 'a5328cbf0a9b516ea0c909739a2830c67565a4963eb12c9fe79cc35b499bbb7e', '2b34bd5747b4c80cd4cca4ae13495ecfbd7722db97cb244ba039a24d2e102414'],
  ['holdout', 'ac87d8e28e29c8ba8d85e63bcfc763f3e54377d9c7f36e53cfdf300172f78da4', 'd60c313c801cc16e8e1f0975519c3b67b1b8f973276d1e20a4cb23ad08617b6d'],
];
const editorialId = '4b457c6c7c0f67ad21bc9d9a0738f1cfc34d269d5cca09c46a78def0b23d9bf2';
const root = process.argv[2] ?? path.resolve('.studio-data/data-engine');

function read(bucket, id, sha) {
  const contents = fs.readFileSync(path.join(root, bucket, id + '.json'));
  if (createHash('sha256').update(contents).digest('hex') !== sha)
    throw Error('DATASET_FINGERPRINT_MISMATCH: ' + bucket + '/' + id);
  return JSON.parse(contents);
}

const metrics = { development: [], holdout: [] };
for (const [split, id, sha] of cases) {
  const { collection } = read('thread-collections', id, sha);
  if (collection.root.provenance.synthetic) throw Error('EXPECTED_LIVE_COLLECTION');
  const texts = [collection.root, ...collection.replies];
  let unresolvedItems = 0, unresolvedTermItemPairs = 0, draftBlocked = 0, draftAdvisoryOnly = 0, promotionalSignals = 0;
  let ttsIneligible = 0, ttsAdvisoryOnly = 0, normalizationChanged = 0;
  for (const row of texts) {
    const norm = normalizeSpeech(row.originalText, { mode: 'SCRIPT' });
    const terms = new Set([
      ...spokenAmbiguities(norm.spokenText),
      ...(router.assessedReplyDecision ? [] : norm.ambiguousTerms.map(term => term.term.toLocaleLowerCase('vi'))),
    ]);
    unresolvedItems += Number(terms.size > 0);
    unresolvedTermItemPairs += terms.size;
    const draft=draftPronunciation(norm.spokenText);
    draftBlocked+=Number(draft.material.length>0);
    draftAdvisoryOnly+=Number(!draft.material.length&&draft.advisory.length>0);
    promotionalSignals+=Number(!!promotionalIntent(row.originalText));
    const gate = draftSpeechEligibility(norm.spokenText);
    ttsIneligible += Number(!gate.eligible);
    ttsAdvisoryOnly += Number(gate.eligible && (gate.literal.length > 0 || gate.advisory.length > 0));
    normalizationChanged += Number(gate.input.spokenText !== row.originalText);
  }
  const promotions = collection.replies.map(row => classifyReplyPromotion(row.originalText));
  metrics[split].push({ collectionId: id, items: texts.length, unresolvedItems, unresolvedTermItemPairs,
    draftBlocked, draftAdvisoryOnly, promotionalSignals, ttsIneligible, ttsAdvisoryOnly, normalizationChanged,
    purePromotionalReplies: promotions.filter(role => role === 'ADVERTISEMENT').length,
    mixedPromotionalReplies: promotions.filter(role => role === 'MIXED').length });
}
const { assessment } = read('ai-assessments', editorialId, 'af56bb092994102a38bb9955067353b32d8ce4ed10b4abe446ec0d4376490f97');
const { feedback } = read('ai-feedback', editorialId, '63d36214140b6ea6e27c1c525737b199ffbaef24bab64ab002ce8034a0e19089');
const baselineVerdict = row => row.disposition === 'SELECT' && !row.requiresHumanReview &&
  row.relationshipEvidence === 'PARENT_VERIFIED' ? 'ACCEPT' : row.disposition === 'EXCLUDE' ? 'REJECT' : 'WAITING_HUMAN';
const decision = router.assessedReplyDecision ?? baselineVerdict;
const routerSelected = assessment.candidates.filter(row => decision(row) === 'ACCEPT').map(row => row.sourceId);
const reviewerSelected = feedback.selectedSourceIds.filter(id => assessment.candidates.some(row => row.sourceId === id));
const captured = cases.find(([,id]) => id === assessment.collectionId);
const { collection } = read('thread-collections', captured[1], captured[2]);
const selected=routerSelected.filter(id=>{
  const reply=collection.replies.find(row=>row.id===id);
  return !!reply && classifyReplyPromotion(reply.originalText) !== 'ADVERTISEMENT';
});
const duration = router.durationPlans({id:collection.root.id,text:collection.root.originalText,score:0},
  collection.replies.filter(reply=>selected.includes(reply.id)).slice(0,8).map(reply=>({
    id:reply.id,parentId:reply.parentId,text:reply.originalText,
    mixedPromotion:classifyReplyPromotion(reply.originalText) === 'MIXED',
    score:assessment.candidates.find(row=>row.sourceId===reply.id).usefulness,
  })),1.3);
const heldOutEditorial = holdout.editorial.map(({id, text, expected}) => {
  const actual = classifyReplyPromotion(text);
  return {id, expected, actual, matched: expected === actual};
});
const heldOutSpeech = holdout.speech.map(({id, text, contains=[], excludes=[], eligible}) => {
  const result = draftSpeechEligibility(text);
  const {input, material, literal, advisory} = result;
  const matched = input.originalText === text &&
    (eligible === undefined || result.eligible === eligible) &&
    contains.every(term => input.spokenText.includes(term)) &&
    excludes.every(term => !input.spokenText.includes(term));
  return {id, matched, expectedEligibility:eligible, actualEligibility:result.eligible,
    exactKokoroInput:input.spokenText, material:material.map(row => row.term),
    literal:literal.map(row => row.term), advisory:advisory.map(row => row.term), warnings:input.warnings};
});
console.log(JSON.stringify({
  datasetVersion:'production-generalization/live/1',
  provenance:'Historical LIVE collections, frozen by SHA-256. Recorded selection feedback has no independently verified actor.',
  metrics,
  editorial:{split:'development',collections:1,assessedCandidates:assessment.candidates.length,
    acceptedByReplay:selected.length, acceptedByExistingRouter:routerSelected.length, reviewerSelected:reviewerSelected.length,
    reviewerSelectedRetained:reviewerSelected.filter(id=>selected.includes(id)).length,
    feedbackProvenance:'RECORDED_FEEDBACK_ACTOR_UNVERIFIED',
    estimatedDurationFeasible:Number(duration.length>0), eligibilityScope:'cached reply gate and estimated duration only'},
  pronunciationHumanVerifiedLabels:0,
  syntheticHoldout:{
    version:holdout.version, provenance:holdout.provenance,
    editorial:heldOutEditorial, speech:heldOutSpeech, synthesizedWavs:0,
  },
  humanInterventionsObserved:null,
  aiRequests:0, estimatedCostUsd:0,
},null,2));
