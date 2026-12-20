import { expect, it } from '@jest/globals';
import { extendSupplyWindow, lowSupplySearchCard, supplyCoverage } from './conversation-supply';
import type { PopularityCandidate } from './conversation-contracts';

const short=(replies:number|null, originalText='Một chuyện nhỏ',approximate=false)=>({
  post:{originalText,engagement:{replies},engagementFields:{replyCount:{
    value:replies,status:replies===null?'UNAVAILABLE':'AVAILABLE',approximate,
  }}},
} as PopularityCandidate);

it('deprioritizes only short cards with usable explicit zero and keeps incomplete or substantive cards',()=>{
  expect(lowSupplySearchCard(short(0))).toBe(true);
  expect(lowSupplySearchCard(short(null))).toBe(false);
  expect(lowSupplySearchCard(short(0,'Một chuyện nhỏ',true))).toBe(false);
  expect(lowSupplySearchCard(short(0,'Một chuyện nhỏ…'))).toBe(false);
  expect(lowSupplySearchCard(short(0,'Nội dung dài vẫn còn là một nguồn phù hợp để đọc dù có ít bình luận'))).toBe(false);
});

it('requires evidence of capacity and progress to extend the same visit',()=>{
  const baseline={reportedReplies:24,observedReplies:11,newlyMaterialized:false,activeReplyControl:false,reachableScroll:false};
  expect(extendSupplyWindow(baseline)).toBe(false);
  expect(extendSupplyWindow({...baseline,newlyMaterialized:true})).toBe(true);
  expect(extendSupplyWindow({...baseline,activeReplyControl:true})).toBe(true);
  expect(extendSupplyWindow({...baseline,reportedReplies:null,activeReplyControl:true})).toBe(false);
  expect(extendSupplyWindow({...baseline,observedReplies:24,newlyMaterialized:true})).toBe(false);
});

it('records a stall, coverage gap and actual hard limits independently of duration feasibility',()=>{
  const report={rootWords:3,reportedReplies:42,observedReplies:9,verifiedReplies:7,usefulReplies:5,
    poolSize:5,feasible:false,nonOverlappingPlans:false};
  expect(supplyCoverage(report,'NO_NEW_UNIQUE_REPLIES_AFTER_CONSECUTIVE_ACTIONS')).toBe('REPORTED_REPLY_GAP');
  expect(supplyCoverage(report,'ACTION_BUDGET_REACHED')).toBe('COLLECTION_LIMIT');
  expect(supplyCoverage({...report,reportedReplies:null},'PUBLIC_PAGINATION_EXHAUSTED')).toBe('COUNT_UNAVAILABLE');
  expect(supplyCoverage({...report,reportedReplies:9},'NO_NEW_UNIQUE_REPLIES_AFTER_CONSECUTIVE_ACTIONS')).toBe('OBSERVED_COUNT_MET');
});
