import { describe, expect, test } from '@jest/globals';
import {
  assessedReplyDecision,
  corroboratedRootTopic,
  durationPlans,
  EVALUATION_VERSION,
  routeEvaluation,
  validateRootTopic,
} from './evaluation-router';

test('screens the measured 245-token incident before synthesis and trusts measured audio',()=>{
  const root={id:'root',text:'một '.repeat(75),score:80};
  const replies=[{id:'a',text:'hai '.repeat(111),score:80},{id:'b',text:'ba '.repeat(59),score:80}];
  expect(durationPlans(root,replies,1.3).some(plan=>plan.ids.length===2)).toBe(true);
  expect(durationPlans(root,replies,1.3,true)).toHaveLength(0);
  expect(durationPlans({...root,measuredSeconds:20},[{...replies[0],measuredSeconds:43}],1.3,true)).toHaveLength(1);
});

const evidence = {
  sourceId: 'reply',
  hardBlockers: [],
  heuristicScore: 100,
  signals: { verified: true },
  uncertaintyReasons: ['UNCERTAIN_EDITORIAL_VALUE'],
  policyVersion: EVALUATION_VERSION,
};
const body = (length: number, prefix: string) =>
  Array.from({ length }, (_, i) => prefix + i).join(' ');

describe('cascaded editorial decisions', () => {
  test('deterministic routing gives hard blockers precedence over cache and provider', () => {
    const invalid = { ...evidence, hardBlockers: ['PARENT_EVIDENCE_REQUIRED'] };
    expect(
      routeEvaluation(invalid, { validated: 'ACCEPT', cached: true }),
    ).toMatchObject({ decision: 'REJECT', providerRequired: false });
    const shadow = routeEvaluation(evidence);
    expect(shadow).toEqual(routeEvaluation(evidence));
    expect(shadow).toMatchObject({
      decision: 'ESCALATE_LLM',
      providerRequired: true,
    });
    expect(
      routeEvaluation(evidence, { validated: 'ACCEPT', cached: true }),
    ).toMatchObject({
      decision: 'ACCEPT',
      providerRequired: false,
      reasons: ['EXACT_VALIDATED_CACHE'],
    });
    expect(
      routeEvaluation(evidence, { providerAvailable: false }),
    ).toMatchObject({ decision: 'WAITING_HUMAN', providerRequired: false });
  });

  test('topic matching requires corroboration and rejects fabricated semantic quotes', () => {
    const topic = 'kinh nghiệm đi làm';
    expect(
      corroboratedRootTopic(
        'Có kinh nghiệm đi làm. Hãy gợi ý học bổng.',
        topic,
        null,
      ),
    ).toBe(false);
    expect(
      corroboratedRootTopic(
        'Chưa có kinh nghiệm thực tế. Ngày đầu đi làm cần chuẩn bị gì?',
        topic,
        null,
      ),
    ).toBe(true);
    const text = 'Tôi kể chuyện ngày đầu đi làm.';
    expect(() =>
      validateRootTopic(
        {
          sourceId: 'root',
          verdict: 'RELEVANT',
          reason: 'Evidence',
          quotes: ['quote not in source'],
        },
        'root',
        text,
      ),
    ).toThrow('AI_SCHEMA_ROOT_TOPIC');
    expect(() =>
      validateRootTopic(
        {
          sourceId: 'other',
          verdict: 'RELEVANT',
          reason: 'Evidence',
          quotes: ['ngày đầu đi làm'],
        },
        'root',
        text,
      ),
    ).toThrow('AI_SCHEMA_ROOT_TOPIC');
    expect(
      validateRootTopic(
        {
          sourceId: 'root',
          verdict: 'RELEVANT',
          reason: 'Evidence',
          quotes: ['ngày đầu đi làm'],
        },
        'root',
        text,
      ).verdict,
    ).toBe('RELEVANT');
  });

  test('reconstructs short evidence and rejects invented segment IDs', () => {
    const text='Lịch làm mới. 4 ngày';
    const value={schemaVersion:'root-topic-response/2',sourceId:'root',verdict:'RELEVANT',
      reason:'Thảo luận lịch làm.',evidenceIds:['s2']};
    expect(validateRootTopic(value,'root',text).quotes).toEqual(['4 ngày']);
    expect(()=>validateRootTopic({...value,evidenceIds:['s3']},'root',text)).toThrow('AI_SCHEMA_ROOT_TOPIC');
    expect(validateRootTopic({sourceId:'root',verdict:'RELEVANT',reason:'Lịch làm',
      quotes:['4   nga\u0300y']},'root',text).quotes).toEqual(['4 ngày']);
    expect(()=>validateRootTopic({sourceId:'root',verdict:'RELEVANT',reason:'Lịch làm',
      quotes:['4 ngày']},'root',text+' hoặc 4 ngày')).toThrow('AI_SCHEMA_ROOT_TOPIC');
  });

  test('reserves useful mixed promotion for selections without a feasible clean alternative', () => {
    const root={id:'root',text:'Câu hỏi về kinh nghiệm đi làm',score:0,measuredSeconds:30};
    const clean={id:'clean',text:'Hỏi rõ trách nhiệm trước ngày nhận việc',score:15,measuredSeconds:42};
    const mixed={id:'mixed',text:'Trao đổi quyền lợi và giới thiệu lớp học',score:100,measuredSeconds:43,mixedPromotion:true};
    expect(durationPlans(root,[clean,mixed],1.3)[0].ids).toEqual(['clean']);
    expect(durationPlans(root,[{...clean,measuredSeconds:19},mixed],1.3)[0].ids).toEqual(['mixed']);
  });

  test('enumerates only feasible coherent subsets using immutable inputs', () => {
    const root = { id: 'root', text: body(145, 'root'), score: 0 };
    const replies = [
      { id: 'child', parentId: 'parent', text: body(95, 'child'), score: 91 },
      { id: 'parent', parentId: 'root', text: body(80, 'parent'), score: 76 },
      {
        id: 'duplicate',
        parentId: 'root',
        text: body(80, 'parent'),
        score: 65,
      },
      { id: 'extra', parentId: 'root', text: body(310, 'extra'), score: 10 },
    ];
    const plans = durationPlans(root, replies, 1.3);
    expect(plans.length).toBeGreaterThan(0);
    expect(plans).toEqual(durationPlans(root, replies, 1.3));
    expect(
      plans.some(
        (plan) => plan.ids.includes('child') && !plan.ids.includes('parent'),
      ),
    ).toBe(false);
    expect(
      plans.some(
        (plan) => plan.ids.includes('parent') && plan.ids.includes('duplicate'),
      ),
    ).toBe(false);
    expect(plans.some((plan) => plan.ids.join(',') === 'parent,child')).toBe(
      true,
    );
    expect(plans.some((plan) => plan.ids.includes('extra'))).toBe(false);
    expect(replies[0].id).toBe('child');
  });
});

test('a topically relevant, verified reply still needs a discussion contribution',()=>{
  const assessed={disposition:'SELECT',requiresHumanReview:false,relationshipEvidence:'PARENT_VERIFIED',
    contentRole:'EXPERIENCE',contextRelation:'SAME_CONTEXT',relevance:100} as Parameters<typeof assessedReplyDecision>[0];
  expect(assessedReplyDecision(assessed)).toBe('ACCEPT');
  expect(assessedReplyDecision({...assessed,contentRole:'LOW_INFORMATION'})).toBe('REJECT');
  expect(assessedReplyDecision({...assessed,contextRelation:'UNCERTAIN'})).toBe('WAITING_HUMAN');
  expect(assessedReplyDecision({...assessed,relationshipEvidence:'UNKNOWN'})).toBe('WAITING_HUMAN');
});

test('can choose longer material outside the first eight candidates and keeps at most eight replies in a draft',()=>{
  const root={id:'root',text:'mở đầu câu hỏi',score:0,measuredSeconds:10};
  const short=Array.from({length:8},(_,i)=>({id:'short-'+i,text:'ý ngắn '+i,score:90,measuredSeconds:3,parentId:'root'}));
  const long={id:'long',text:'Kinh nghiệm thực tế từ một buổi làm việc',score:60,measuredSeconds:52,parentId:'root'};
  expect(durationPlans(root,short,1.3,true)).toHaveLength(0);
  const plans=durationPlans(root,[...short,long],1.3,true);
  expect(plans.length).toBeGreaterThan(0);
  expect(plans.every(plan=>plan.ids.includes(long.id)&&plan.ids.length<=8)).toBe(true);
});
