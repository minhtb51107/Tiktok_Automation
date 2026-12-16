import { canonicalPost } from '../data-engine/conversation-identity';
import type { EditorialFeedbackEvent } from './automation.types';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AutomationOutbox,
  ProducedVideo,
  ReviewRequest,
} from './automation.types';
import { AutomationStore, automationKey } from './automation.store';
import type {
  AutonomousProductBatch,
  AutonomousVideoResult,
} from './product-pipeline';
import { StudioService } from './studio.service';
import { prepareTtsInput } from './speech-normalizer';
import { draftPronunciation } from './draft-pronunciation';
import { offlineNormalize } from './offline-normalization';

export function automationRequestId(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w-]{1,100}$/.test(value))
    throw new BadRequestException('INVALID_REQUEST_ID');
  return value;
}
export function sourceId(item: {
  sourceReference: { entityId: string };
  sourceId?: string;
}) {
  return item.sourceId ?? item.sourceReference.entityId;
}

function pronunciationExpiry(review: ReviewRequest, hours: number) {
  return review.expiresAt ?? (review.type==='PRONUNCIATION'&&!review.videoId&&Number.isFinite(Date.parse(review.createdAt))
    ?new Date(Date.parse(review.createdAt)+hours*3600000).toISOString():null);
}

export function countOpenExceptionReviews(reviews: ReviewRequest[], videos: ProducedVideo[], hours=72) {
  return reviews.filter(review => review.status === 'OPEN' &&
    !(Date.parse(pronunciationExpiry(review,hours)??'')<=Date.now()) &&
    !videos.some(video => video.id === review.videoId && video.sessionId === review.sessionId &&
      video.versions.some(version => version.version === review.videoVersion &&
        version.sessionRevision === review.sourceRevision))).length;
}

@Injectable()
export class AutomationReviewService {
  constructor(
    readonly store: AutomationStore,
    readonly studio: StudioService,
  ) {}

  async expirePronunciation(now: Date, hours: number) {
    for(const review of await this.store.list<ReviewRequest>('reviews')){
      if(review.status!=='OPEN'||review.type!=='PRONUNCIATION'||review.videoId)continue;
      const expiresAt=pronunciationExpiry(review,hours);
      if(expiresAt&&Date.parse(expiresAt)<=now.getTime())
        await this.store.put('reviews',review.id,{...review,expiresAt,status:'EXPIRED',revision:review.revision+1});
    }
  }

  async video(key: string) {
    const row = (await this.store.list<ProducedVideo>('videos')).find(
      (x) => x.id === key || x.shortId === key,
    );
    if (!row) throw new NotFoundException('AUTOMATION_VIDEO_NOT_FOUND');
    return row;
  }
  async review(key: string) {
    const row = (await this.store.list<ReviewRequest>('reviews')).find(
      (x) => x.id === key || x.shortId === key,
    );
    if (!row) throw new NotFoundException('AUTOMATION_REVIEW_NOT_FOUND');
    return row;
  }
  async recordFeedback(
    identity: string,
    event: Omit<
      EditorialFeedbackEvent,
      'schemaVersion' | 'eventId' | 'timestamp'
    >,
  ) {
    const eventId = automationKey(
      'editorial-feedback',
      identity,
      event.action,
      event.rootSourceId,
      event.sourceId,
      event.videoId,
      event.videoVersion,
    );
    if (await this.store.get<EditorialFeedbackEvent>('feedback', eventId))
      return;
    await this.store.put('feedback', eventId, {
      schemaVersion: 'editorial-feedback/1',
      eventId,
      timestamp: new Date().toISOString(),
      ...event,
    });
  }
  async notify(key: string, text: string) {
    const id = automationKey('outbox', key);
    if (await this.store.get<AutomationOutbox>('outbox', id)) return;
    await this.store.put('outbox', id, {
      schemaVersion: 'automation-outbox/1',
      id,
      text: text.slice(0, 1800),
      attempts: 0,
      nextAt: new Date().toISOString(),
      sentAt: null,
    });
  }
  private matchesDraft(review: ReviewRequest, batch: AutonomousProductBatch, result: AutonomousVideoResult) {
    return !review.videoId && (result.sessionId
      ? review.sessionId === result.sessionId
      : !review.sessionId && review.batchId === batch.id && review.candidateUrl === result.sourceUrl);
  }

  private async cancelOpen(reviews: ReviewRequest[], reason: 'SUPERSEDED' | 'OBLIGATION_CLOSED', replacementReviewId: string | null) {
    for (const review of reviews) {
      if (review.status !== 'OPEN' || review.id === replacementReviewId) continue;
      await this.store.put('reviews', review.id, {
        ...review, status: 'CANCELLED', revision: review.revision + 1,
        lifecycle: { source: 'MACHINE_RECONCILIATION', reason, replacementReviewId, at: new Date().toISOString() },
      });
    }
  }

  async closeDraftReviews(batch: AutonomousProductBatch, result: AutonomousVideoResult) {
    const reviews = await this.store.list<ReviewRequest>('reviews');
    await this.cancelOpen(reviews.filter(review => this.matchesDraft(review, batch, result)), 'OBLIGATION_CLOSED', null);
  }

  async park(
    batch: AutonomousProductBatch,
    result: AutonomousVideoResult,
    video?: ProducedVideo,
    maxOpenExceptions = Infinity,
    pronunciationTtlHours = 72,
  ) {
    if (video) return this.parkVersion(video, batch.id);
    const all = await this.store.list<ReviewRequest>('reviews');
    const related = all.filter(review => this.matchesDraft(review, batch, result));
    const rejected = related.find(review=>review.batchId===batch.id&&review.candidateUrl===result.sourceUrl&&
      review.status==='RESOLVED'&&review.resolution?.decision==='REJECT');
    if(rejected){
      await this.cancelOpen(related,'OBLIGATION_CLOSED',null);
      return rejected;
    }
    let session;
    try { session=result.sessionId ? await this.studio.load(result.sessionId) : null; }
    catch(error) {
      if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
      await this.cancelOpen(related,'OBLIGATION_CLOSED',null);
      return undefined;
    }
    const revision = session?.revision ?? null;
    const reason = result.warnings[0]?.split(':')[0].slice(0, 90);
    const type = result.reviewChoice?.type ??
      (result.warnings.includes('PRONUNCIATION_REVIEW_REQUIRED') ? 'PRONUNCIATION' : 'VIDEO_REVIEW');
    const terms = type === 'PRONUNCIATION' ? result.warnings.slice(1) : undefined;
    const selected = session?.items.filter(item => item.selected && item.sourceReference.entityType === 'COMMENT') ?? [];
    const options = (result.reviewChoice?.options ??
      selected.map(item => ({ sourceId: sourceId(item), preview: item.displayText.slice(0, 280) })))
      .map(({ sourceId, preview }, i) => ({ number: i + 1, sourceId, preview }));
    const termKey = (values: string[] = []) => JSON.stringify([...new Set(values)].sort());
    const sameContent = (review: ReviewRequest) => review.batchId === batch.id &&
      review.candidateUrl === result.sourceUrl && review.type === type && review.reason === reason &&
      termKey(review.ambiguousTerms) === termKey(terms) &&
      JSON.stringify(review.options.map(option => [option.number, option.sourceId, option.preview])) ===
        JSON.stringify(options.map(option => [option.number, option.sourceId, option.preview]));
    const matching = related.filter(sameContent);
    const resolved = related.find(review => review.status === 'RESOLVED' &&
      ((review.batchId === batch.id && review.candidateUrl === result.sourceUrl &&
        review.reason === reason && review.resolution?.decision === 'REJECT') ||
      (sameContent(review) && ((['SELECT', 'APPROVE'].includes(review.resolution?.decision) && review.sourceRevision === revision) ||
        (review.resolution?.decision === 'PRONUNCIATION' && revision !== null && review.sourceRevision === revision - 1)))));
    const current = resolved ?? matching.find(review => review.sourceRevision === revision && review.status === 'OPEN' &&
      !(Date.parse(pronunciationExpiry(review,pronunciationTtlHours)??'')<=Date.now()));
    if (current) {
      await this.cancelOpen(related, 'SUPERSEDED', current.id);
      return current;
    }
    const expired=matching.find(review=>review.sourceRevision===revision&&review.type==='PRONUNCIATION'&&
      (review.status==='EXPIRED'||review.status==='OPEN'&&Date.parse(pronunciationExpiry(review,pronunciationTtlHours)??'')<=Date.now()));
    if(expired)return expired;
    // Generate a new identity even if an earlier, now cancelled snapshot had
    // the same inputs. An old optimistic revision must never become usable again.
    const snapshot = automationKey('review-obligation', batch.id, result.sourceUrl, revision, type, reason, termKey(terms), options);
    const superseded = new Set(related.filter(review => review.status === 'OPEN').map(review => review.id));
    const videos = Number.isFinite(maxOpenExceptions) ? await this.store.list<ProducedVideo>('videos') : [];
    const otherReviews = all.filter(review => !superseded.has(review.id));
    let hasCapacity = countOpenExceptionReviews(otherReviews, videos, pronunciationTtlHours) < maxOpenExceptions;
    if (!hasCapacity) {
      // Another draft can be reconciled later in this tick. A review whose
      // source revision is already stale cannot reserve an actionable slot.
      const revisions = new Map<string, number>();
      for (const review of otherReviews) {
        if (review.status === 'OPEN' && !review.videoId && review.sessionId && !revisions.has(review.sessionId)) {
          try { revisions.set(review.sessionId, (await this.studio.load(review.sessionId)).revision); }
          catch(error) {
            if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
            revisions.set(review.sessionId, -1);
          }
        }
      }
      hasCapacity = countOpenExceptionReviews(otherReviews.filter(review =>
        !revisions.has(review.sessionId) || revisions.get(review.sessionId) === review.sourceRevision), videos, pronunciationTtlHours) < maxOpenExceptions;
    }
    const key = automationKey(snapshot, matching.filter(review => review.sourceRevision === revision).length);
    await this.cancelOpen(related, 'SUPERSEDED', hasCapacity ? key : null);
    if (!hasCapacity) return undefined;
    const review: ReviewRequest = {
      schemaVersion: 'automation-review/1',
      id: key, shortId: key.slice(0, 12), revision: 1, type, batchId: batch.id,
      sessionId: result.sessionId, sourceRevision: revision, candidateUrl: result.sourceUrl,
      evaluationVersion: result.editorial?.version, options, status: 'OPEN',
      createdAt: new Date().toISOString(),
      expiresAt:type==='PRONUNCIATION'?new Date(Date.now()+pronunciationTtlHours*3600000).toISOString():null, reason,
      ...(terms ? { ambiguousTerms: terms } : {}),
    };
    await this.store.put('reviews', key, review);
    return review;
  }
  async recheckPronunciation(row:ReviewRequest) {
    if(row.type!=='PRONUNCIATION'||row.status!=='OPEN'||!row.sessionId||
      (row.expiresAt&&Date.parse(row.expiresAt)<=Date.now()))return false;
    const session=await this.studio.load(row.sessionId);
    const selected=session.items.filter(item=>item.selected);
    return session.revision===row.sourceRevision&&!!selected.length&&selected.every(item=>{
      const proposed=offlineNormalize(item).proposedSpokenText;
      if(!proposed)return false;
      const {input,material}=draftPronunciation(proposed,item.pronunciationOverrides);
      return input.valid&&!input.warnings.length&&!material.length;
    });
  }
  async parkVersion(video: ProducedVideo, batchId: string | null = null) {
    const key = automationKey('video-review', video.id, video.currentVersion);
    for (const previous of await this.store.list<ReviewRequest>('reviews')) {
      if (
        previous.videoId !== video.id ||
        previous.videoVersion === video.currentVersion ||
        previous.status !== 'OPEN'
      )
        continue;
      await this.store.put('reviews', previous.id, {
        ...previous,
        status: 'CANCELLED',
        revision: previous.revision + 1,
      });
    }
    const old = await this.store.get<ReviewRequest>('reviews', key);
    if (old) return old;
    const version = video.versions.find(
      (v) => v.version === video.currentVersion,
    );
    const session = await this.studio.load(video.sessionId);
    const options = version.selectedSourceIds
      .filter((id) => id !== video.rootSourceId)
      .map((id, i) => ({
        number: i + 1,
        sourceId: id,
        preview:
          session.items
            .find((item) => sourceId(item) === id)
            ?.displayText.slice(0, 280) ?? '',
      }));
    const review: ReviewRequest = {
      schemaVersion: 'automation-review/1',
      id: key,
      shortId: key.slice(0, 12),
      revision: 1,
      type: 'VIDEO_REVIEW',
      batchId,
      sessionId: video.sessionId,
      sourceRevision: version.sessionRevision,
      options,
      status: 'OPEN',
      createdAt: new Date().toISOString(),
      expiresAt: null,
      videoId: video.id,
      videoVersion: version.version,
    };
    await this.store.put('reviews', key, review);
    return review;
  }
  async resolve(key: string, body: any, pronunciationTtlHours=72) {
    const requestId = automationRequestId(body?.requestId);
    const row = await this.review(key);
    const digest =
      row.videoId && ['APPROVE', 'REJECT'].includes(body.decision)
        ? automationKey(
            body.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
            row.videoVersion,
          )
        : automationKey(
            body.revision,
            body.decision,
            body.numbers,
            body.readings,
          );
    if (row.resolution?.requestId === requestId) {
      if (row.resolution.digest !== digest)
        throw new ConflictException('AUTOMATION_REQUEST_ID_CONFLICT');
      return row;
    }
    if (
      row.status !== 'OPEN' ||
      row.revision !== body.revision ||
      Date.parse(pronunciationExpiry(row,pronunciationTtlHours)??'') <= Date.now()
    )
      throw new ConflictException('STALE_REVIEW');
    const session = row.sessionId && (body.decision!=='REJECT'||row.videoId)
      ? await this.studio.load(row.sessionId)
      : null;
    if (session && session.revision !== row.sourceRevision)
      throw new ConflictException('STALE_REVIEW');
    const decision = body.decision;
    if (!['APPROVE', 'REJECT', 'SELECT', 'PRONUNCIATION'].includes(decision))
      throw new BadRequestException('INVALID_REVIEW_DECISION');
    if (row.videoId) {
      if (!['APPROVE', 'REJECT'].includes(decision))
        throw new BadRequestException('INVALID_REVIEW_DECISION');
      await this.decide(
        row.videoId,
        { requestId, version: row.videoVersion },
        decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      );
      // decide() resolves the linked immutable version snapshot.
      return this.review(key);
    }
    let selectedSourceIds: string[] | undefined;
    let pronunciationEvidence: NonNullable<ReviewRequest['resolution']>['pronunciationEvidence'];
    if (decision === 'SELECT') {
      if (
        !['SELECT_ROOT', 'SELECT_REPLIES'].includes(row.type) ||
        !Array.isArray(body.numbers) ||
        new Set(body.numbers).size !== body.numbers.length ||
        !body.numbers.length ||
        (row.type === 'SELECT_ROOT' && body.numbers.length !== 1) ||
        !body.numbers.every(
          (n) => Number.isInteger(n) && row.options.some((x) => x.number === n),
        )
      )
        throw new BadRequestException('INVALID_REVIEW_OPTIONS');
      selectedSourceIds = row.options
        .filter((o) => body.numbers.includes(o.number))
        .map((o) => o.sourceId);
    }
    if (decision === 'PRONUNCIATION') {
      const fold=(term:string)=>term.normalize('NFC').toLocaleLowerCase('vi');
      if (
        !session ||
        row.type !== 'PRONUNCIATION' ||
        !Array.isArray(body.readings) ||
        !body.readings.length ||
        body.readings.length > 30 ||
        !body.readings.every(
          (r) =>
            r &&
            typeof r.term === 'string' &&
            /^[\p{L}\p{N}.]{1,24}$/u.test(r.term) &&
            typeof r.reading === 'string' &&
            /^[\p{L} -]{1,32}$/u.test(r.reading) &&
            (!row.ambiguousTerms ||
              row.ambiguousTerms.some(
                (t) => t.toLowerCase() === r.term.toLowerCase(),
              )) &&
            (r.itemId===undefined||typeof r.itemId==='string'),
        )
      )
        throw new BadRequestException('INVALID_PRONUNCIATION');
      const selected=session.items.filter(item=>item.selected).map(item=>({
        item,...draftPronunciation(item.spokenText,item.pronunciationOverrides),
      }));
      const overridesByItem=new Map<string,Record<string,string>>();
      pronunciationEvidence=[];
      const seen=new Set<string>();
      for(const reading of body.readings){
        const eligible=selected.filter(({item,material,advisory})=>(!reading.itemId||item.id===reading.itemId)&&
          [...material,...advisory].some(term=>fold(term.term)===fold(reading.term)));
        if(eligible.length!==1)throw new BadRequestException('PRONUNCIATION_REQUIRES_EXACT_ITEM');
        const [{item,input,material,advisory}]=eligible;
        const targetTerms=[...material,...advisory].filter(term=>fold(term.term)===fold(reading.term));
        const identity=item.id+':'+fold(reading.term);
        if(seen.has(identity))throw new BadRequestException('INVALID_PRONUNCIATION');
        seen.add(identity);
        const next=overridesByItem.get(item.id)??{};
        for(const match of targetTerms)next[match.term]=reading.reading;
        const checked=prepareTtsInput(item.spokenText,{...item.pronunciationOverrides,...next});
        const edits=checked.changes.filter(change=>change.ruleId==='OVERRIDE-USER'&&fold(change.before)===fold(reading.term));
        if(!checked.valid||edits.length!==targetTerms.length||edits.some(edit=>
          !targetTerms.some(term=>term.start===edit.start&&term.end===edit.end)))
          throw new BadRequestException('PRONUNCIATION_REQUIRES_NARROWER_CONTEXT');
        overridesByItem.set(item.id,next);
        pronunciationEvidence.push({schemaVersion:'pronunciation-review/1',provenance:'AUTHORIZED_REVIEW',
          sourceId:sourceId(item),itemId:item.id,sourceRevision:session.revision,
          normalizationVersion:input.normalizationVersion,contextHash:automationKey(input.inputText),
          term:reading.term,reading:reading.reading,spans:targetTerms.map(({start,end})=>({start,end}))});
      }
      await this.studio.mutate(session.id, {
        revision: session.revision,
        title: session.title,
        items: session.items.map((i) => ({
          id: i.id,
          selected: i.selected,
          displayText: i.displayText,
          spokenText: i.spokenText,
          pronunciationOverrides: {
            ...i.pronunciationOverrides,
            ...overridesByItem.get(i.id),
          },
        })),
      });
    }
    if (decision === 'APPROVE' && row.reason !== 'REVIEW_BEFORE_RENDER')
      throw new BadRequestException('REVIEW_CANNOT_BYPASS_BLOCKER');
    const rootSourceId = canonicalPost(row.candidateUrl)?.id;
    const action =
      row.type === 'SELECT_ROOT'
        ? decision === 'SELECT'
          ? 'SELECT_ROOT'
          : decision === 'REJECT'
            ? 'REJECT_ROOT'
            : null
        : row.type === 'SELECT_REPLIES' && decision === 'SELECT'
          ? 'SELECT_REPLY'
          : null;
    if (action && rootSourceId) {
      for (const sourceId of selectedSourceIds ?? [rootSourceId])
        await this.recordFeedback(row.id + ':' + requestId, {
          action,
          rootSourceId,
          sourceId,
          videoId: null,
          videoVersion: null,
          reasonCode: row.reason ?? null,
          evaluationVersion: row.evaluationVersion ?? 'legacy',
          featureSnapshotRef: row.id,
        });
    }
    row.status = 'RESOLVED';
    row.revision++;
    row.resolution = { requestId, digest, decision, selectedSourceIds,
      ...(pronunciationEvidence?{pronunciationEvidence}:{}) };
    await this.store.put('reviews', row.id, row);
    return row;
  }

  async decide(key: string, body: any, status: 'APPROVED' | 'REJECTED') {
    const requestId = automationRequestId(body?.requestId);
    const row = await this.video(key);
    if (
      row.decision?.requestId === requestId &&
      (row.decision.status !== status || row.decision.version !== body?.version)
    )
      throw new ConflictException('AUTOMATION_REQUEST_ID_CONFLICT');
    if (row.currentVersion !== body?.version)
      throw new ConflictException('STALE_REVISION');
    if (row.archive) {
      if (row.decision?.requestId === requestId && row.decision.status === status) return row;
      throw new ConflictException('VIDEO_ARCHIVED');
    }
    await this.recordFeedback(requestId, {
      action: status === 'APPROVED' ? 'APPROVE_VIDEO' : 'REJECT_VIDEO',
      rootSourceId: row.rootSourceId,
      sourceId: null,
      videoId: row.id,
      videoVersion: row.currentVersion,
      reasonCode: null,
      evaluationVersion:
        row.versions.find((version) => version.version === row.currentVersion)
          ?.evaluationVersion ?? 'legacy',
      featureSnapshotRef: row.id + ':' + row.currentVersion,
    });
    if (row.decision?.requestId !== requestId) {
      row.reviewStatus = status;
      row.decision = { status, requestId, version: body.version };
      await this.store.put('videos', row.id, row);
    }
    for (const review of await this.store.list<ReviewRequest>('reviews')) {
      if (
        review.videoId !== row.id ||
        review.videoVersion !== row.currentVersion ||
        review.status !== 'OPEN'
      )
        continue;
      review.status = 'RESOLVED';
      review.revision++;
      review.resolution = {
        requestId,
        digest: automationKey(status, body.version),
        decision: status,
      };
      await this.store.put('reviews', review.id, review);
    }
    return row;
  }
}
