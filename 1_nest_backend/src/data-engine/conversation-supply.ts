import type { PopularityCandidate, ThreadCollection } from './conversation-contracts';
import { cascadeConversation } from './content-selection';
import { durationPlans, MAX_DURATION_CANDIDATES } from './evaluation-router';
import { tokens } from './rules';

/** Only deprioritize explicit zero counters on short, non-truncation-marked cards.
 * A search card is never proof of the complete author text. */
export function lowSupplySearchCard(candidate: PopularityCandidate) {
  const post = candidate.post;
  const field = post?.engagementFields?.replyCount;
  const body = post?.originalText?.trim();
  return !!body && tokens(body).length <= 10 &&
    !/(?:…|\.{3}|xem thêm|see more|show more)\s*$/iu.test(body) &&
    post.engagement.replies === 0 && field?.status === 'AVAILABLE' &&
    field.value === 0 && field.approximate === false;
}

/** Defer, never reject, a short root when two exact observations agree.
 * Unknown, approximate, truncated and actively discussed roots stay in front. */
export function lowDiscussionRoot(body:string,exactReplies:number|null) {
  return Number.isSafeInteger(exactReplies) && exactReplies>=0 && exactReplies<=2 &&
    !!body.trim() && tokens(body).length<=20 &&
    !/(?:…|\.{3}|xem thêm|see more|show more)\s*$/iu.test(body);
}
export function lowDiscussionCard(candidate:PopularityCandidate) {
  const post=candidate.post,field=post?.engagementFields?.replyCount;
  return field?.status==='AVAILABLE' && field.approximate===false &&
    field.value===post.engagement.replies && lowDiscussionRoot(post.originalText,field.value);
}

export function conversationSupply(collection: ThreadCollection, speed: number) {
  const cascade = cascadeConversation(collection, collection.completedAt, [], {
    allowSynthetic: collection.root.provenance.synthetic,
    durationPoolLimit: MAX_DURATION_CANDIDATES,
  });
  const plans = durationPlans(cascade.root, cascade.pool, speed, true);
  const useful = cascade.rows.filter(entry => entry.row.useful && !entry.blockers.length).length;
  const leading = plans.slice(0,24);
  const nonOverlappingPlans = leading.some((plan, index) => plan.ids.length > 0 &&
    leading.slice(index + 1).some(other => other.ids.length > 0 &&
      !other.ids.some(id => plan.ids.includes(id))));
  return {
    rootWords: tokens(cascade.root.text).length,
    reportedReplies: collection.reportedReplyCount,
    observedReplies: collection.observedReplyCount,
    verifiedReplies: collection.replies.length,
    usefulReplies: useful,
    poolSize: cascade.pool.length,
    feasible: plans.length > 0,
    nonOverlappingPlans,
  };
}

export function extendSupplyWindow(input: {reportedReplies:number|null; observedReplies:number;
  newlyMaterialized:boolean; activeReplyControl:boolean; reachableScroll:boolean}) {
  return input.reportedReplies !== null && input.reportedReplies > input.observedReplies &&
    (input.newlyMaterialized || input.activeReplyControl || input.reachableScroll);
}

export function supplyCoverage(report: ReturnType<typeof conversationSupply>, stop: string) {
  if (stop === 'DURATION_SUPPLY_REDUNDANT') return 'FEASIBLE_COVERAGE' as const;
  if (stop === 'EXACT_ZERO_REPLIES_OBSERVED') return 'EXACT_ZERO_OBSERVED' as const;
  if (stop === 'ACTION_BUDGET_REACHED' || stop === 'CARD_BUDGET_REACHED') return 'COLLECTION_LIMIT' as const;
  if (report.reportedReplies === null) return 'COUNT_UNAVAILABLE' as const;
  if (report.reportedReplies > report.observedReplies) return 'REPORTED_REPLY_GAP' as const;
  return 'OBSERVED_COUNT_MET' as const;
}
