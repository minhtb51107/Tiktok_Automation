/** Authored data only. Reads the configured AI provider and uses the real scheduler, Kokoro and render worker. */
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');

const stories = [
  ['vuon_ban_cong',
    'Tôi đã từng nghĩ muốn trồng rau ở chung cư thì phải có ban công rộng. Mùa hè năm ngoái, tôi đặt một khay rau thơm cạnh cửa kính. Tuần đầu tiên, lá héo vì tôi tưới buổi trưa, đúng lúc nắng chiếu thẳng vào khay. Tôi dịch khay về góc râm, lót đáy chậu bằng một lớp xơ dừa mỏng rồi tưới trước khi đi làm. Sau một tuần, rau hồi lại. Điều tôi không ngờ là khay đất khô nhanh hơn vào ngày nhiều gió, dù trời không nóng. Tôi thử chạm xuống đất sâu một đốt ngón tay trước khi tưới. Cách này giúp tôi bớt tưới theo cảm tính. Bây giờ khi cắt được vài nhánh húng, tôi thấy vui hơn cả lúc mua một bó lớn ngoài chợ. Tôi muốn nghe mọi người chia sẻ cách chăm cây trong căn hộ có ít ánh sáng.',
    'Nhà tôi chỉ có một cửa sổ hướng đông. Tôi để cây con gần cửa vào buổi sáng, sau đó đưa vào trong khi nắng chiếu mạnh. Lúc mới thử, tôi thay đất và đổi vị trí cùng một ngày nên chẳng biết cách nào thực sự có tác dụng. Từ đó, tôi chỉ đổi một việc mỗi tuần, ghi lại ngày tưới và chụp một ảnh lúc lá bắt đầu có màu nhạt. Khi chuyển sang trồng hẹ, tôi tách khay cũ thành hai phần và giữ một phần nguyên như trước. So ảnh hai khay giúp tôi nhận ra khay đặt xa cửa không cần tưới nhiều như khay sát kính. Với người mới, tôi nghĩ một loại cây dễ sống và một chỗ đứng cố định là đủ để quan sát. Một chiếc đĩa dưới chậu cũng giúp biết khi nào mình tưới quá tay.'],
  ['tieng_on_chung_cu',
    'Hành lang khu tôi ở có tiếng cửa đóng rất lớn sau giờ làm. Lúc đầu, tôi cho rằng hàng xóm cố ý làm ồn, nhưng một hôm đứng chờ thang máy tôi thấy cửa tự đóng mạnh khi có gió từ đầu hồi. Tôi rủ hai nhà gần đó cùng thử đặt tay lên tay nắm lúc cửa khép. Sau khi trao đổi, chúng tôi thống nhất báo ban quản lý về bộ phận giảm chấn cũ và giữ cửa khi đi muộn. Tôi cũng viết lại tin nhắn trong nhóm chung cư: thay vì trách ai đó không biết ý, tôi ghi thời điểm nghe tiếng động và vị trí hành lang. Người đọc phản hồi dễ chịu hơn hẳn. Điều làm tôi ngạc nhiên là một nhà ở tầng dưới cũng nghe tiếng va đập dù cửa cách khá xa. Tôi muốn hỏi mọi người từng giải quyết tiếng ồn ở chỗ ở chung bằng cách nào.',
    'Ở khu nhà tôi, tiếng kéo ghế trên sàn từng gây tranh cãi tương tự. Tôi sang hỏi hàng xóm vào ban ngày, khi cả hai đều có thời gian nói chuyện. Họ bảo trước đó chỉ nghe phàn nàn chung chung, tưởng vấn đề nằm ở tiếng trẻ con chạy. Tôi mời họ xuống nghe thử trong lúc người nhà kéo chiếc ghế đó. Sau khi biết đúng nguồn âm, chúng tôi lót miếng vải dưới chân ghế và hẹn nhau kiểm tra lại sau một tuần. Có lúc vẫn nghe tiếng động, nhưng cả hai biết cách báo cụ thể mà không quy chụp. Kinh nghiệm của tôi là nên mô tả việc mình quan sát được, đưa ra cách thử rẻ và có thể đảo ngược, rồi để người bên kia góp ý. Nếu ảnh hưởng nhiều căn hộ, ghi lại thời điểm cũng giúp ban quản lý khoanh vùng tốt hơn.'],
  ['chiec_o_gui_nham',
    'Sáng thứ bảy, tôi để một chiếc ô xanh ở cửa thư viện. Khi ra về, tôi cầm nhầm một chiếc ô xanh y hệt và chỉ phát hiện lúc mở nó ở bến xe. Trên tay cầm có một mẩu giấy nhỏ ghi tên một câu lạc bộ đọc sách. Tôi quay lại gửi ô ở quầy rồi mới để ý chiếc ô của mình vẫn nằm nguyên phía sau tấm biển hướng dẫn. Bạn trực quầy kể đây là lần thứ ba trong tuần có người nhầm ô. Hôm sau tôi buộc một đoạn ruy băng vàng vào tay cầm. Lúc xuống xe, một cô đi cạnh bảo chiếc ô trông giống quà sinh nhật chưa bóc. Cả hai cười đến nỗi tôi suýt quên cầm nó xuống. Từ đó tôi để ý những món đồ giống nhau ở nơi công cộng nhiều hơn. Mọi người có mẹo nào để nhận ra đồ của mình mà không cần ghi thông tin cá nhân không?',
    'Nhà tôi thường mang nhiều bình nước giống nhau khi đi dã ngoại. Tôi cắt băng dính màu thành các hình khác nhau rồi dán ở đáy bình. Cách này tiện hơn chỉ đổi màu vì người thân của tôi khó phân biệt một vài màu khi trời tối. Với đồ dễ gửi nhầm như ô hoặc áo mưa, tôi thích gắn dấu ở hai chỗ: một chỗ nhìn thấy khi đồ đang gấp và một chỗ chỉ thấy khi mở ra. Nếu có người cầm nhầm, họ dễ phát hiện trước khi đi quá xa. Tôi cũng chụp một ảnh đồ trước chuyến đi để mô tả cho quầy giữ đồ khi cần. Việc này đã giúp tôi tìm lại một túi vải ở nhà văn hóa. Trên ảnh thấy rõ một đường chỉ may lệch ở quai, đủ để nhận diện mà không phải ghi số điện thoại lên túi.'],
];

// Fixed, project-owned inputs for measuring the production stages independently
// of provider availability. This mode never starts AUTO or writes its inventory.
async function benchmarkDrafts(app, conversation, collections, renderPreset, root) {
  const { StudioService } = require('../dist/studio/studio.service');
  const { ProductPipelineService, autonomousProductRequest, seriousDraftDurationStatus } = require('../dist/studio/product-pipeline');
  const { validateDraftArtifact } = require('../dist/studio/production-artifact');
  const { draftSpeechEligibility } = require('../dist/studio/draft-pronunciation');
  const studio = app.get(StudioService), pipeline = app.get(ProductPipelineService);
  const { voice, speed } = autonomousProductRequest({topic:'Authored benchmark'});
  const report = {scope:'AUTHORED_PRODUCTION_ONLY', renderPreset, status:'INCOMPLETE', drafts:[]};
  const save = () => fs.writeFile(path.join(root,'benchmark-report.json'), JSON.stringify(report,null,2));
  for (const collection of collections) {
    const draft = {source:collection.root.id,startedAt:new Date().toISOString(),audio:[]};
    report.drafts.push(draft);
    try {
      await studio.withProductionWorker(async () => {
        const run = await conversation.engine.importCollection(collection, randomUUID());
        const review = await conversation.engine.review(run.results[0].collectionId);
        let s = await studio.createConversationDraft(collection, {...review,
          selectedReplyIds:collection.replies.map(reply=>reply.id),selectedObservedUrls:[],
          decision:'NEEDS_REVIEW',reason:'AUTHORED_ACCEPTANCE_FIXTURE'},randomUUID(),true);
        draft.sessionId=s.id;
        s=await studio.applyAutomaticSeriousAssets(s.id,s.revision,'DEFER');
        s=await studio.normalizeAutomaticDraft(s.id,s.revision);
        for (const item of s.items.filter(row=>row.selected).sort((a,b)=>a.order-b.order)) {
          if (!draftSpeechEligibility(item.spokenText,item.pronunciationOverrides).eligible)
            throw Error('PRONUNCIATION_REVIEW_REQUIRED');
          s=await studio.voiceAction(s.id,item.id,{revision:s.revision,action:'GENERATE',voice,speed,draft:true},undefined,Date.now()+300000);
          const job=s.voiceJobs.at(-1);
          if (job.status!=='GENERATED') throw Error(job.error||'VOICE_FAILED');
          const asset=s.voiceAssets.find(a=>a.id===job.assetId);
          if (!asset?.synthesisPerformed || !asset.synthesisMetrics?.synthesizedChunks)
            throw Error('FRESH_SYNTHESIS_REQUIRED');
          draft.audio.push({assetId:asset.id,durationMs:asset.durationMs,elapsedMs:job.elapsedMs,generated:asset.synthesisPerformed});
          await save();
        }
        await studio.releaseProductionVoice();
        await studio.preparePreview(s.id,s.revision,true);
        s=await studio.load(s.id);
        const timeline=s.project.timeline;
        if (!seriousDraftDurationStatus(timeline.totalFrames/timeline.fps).startsWith('PASS'))
          throw Error('MEASURED_DURATION_OUT_OF_RANGE');
        const measured=await studio.applyAutomaticSeriousAssets(s.id,s.revision,'MEASURED');
        if (measured.revision!==s.revision) {
          await studio.preparePreview(s.id,measured.revision,true);
          s=await studio.load(s.id);
        }
        await studio.productionRenderHandoff();
        const job=await pipeline.renderPreparedDraft(s,renderPreset,'bench-'+randomUUID());
        draft.jobId=job.jobId;
        await save();
        const finished=await pipeline.waitStudioJob(job.jobId,Date.now()+1200000);
        if(finished.status!=='SUCCEEDED') throw Error(finished.error||'RENDER_FAILED');
        draft.artifact=await validateDraftArtifact(studio,s.id,job.jobId,renderPreset,job.inputRevision);
        if (renderPreset==='1080P60' && draft.artifact.metrics.executionStrategy!=='SPARSE_STATIC')
          throw Error('SPARSE_STATIC_REQUIRED');
        if (!seriousDraftDurationStatus(draft.artifact.durationSeconds).startsWith('PASS'))
          throw Error('MP4_DURATION_OUT_OF_RANGE');
      });
      draft.finishedAt=new Date().toISOString();
      console.log(JSON.stringify({source:draft.source,seconds:draft.artifact.durationSeconds,sha256:draft.artifact.sha256}));
    } catch (error) {
      draft.failure=error.message.split(':')[0].slice(0,80);
      throw error;
    } finally { await save(); }
  }
  if (new Set(report.drafts.map(d=>d.artifact.sha256)).size!==3) throw Error('THREE_DISTINCT_DRAFTS_REQUIRED');
  report.status='PASS';
  await save();
}

async function main() {
  const productionOnly = process.argv.includes('--production-only');
  const renderPreset = process.argv.find(arg => arg.startsWith('--render-preset='))?.split('=')[1] ?? '720P';
  if (!['720P', '1080P30', '1080P60'].includes(renderPreset)) throw Error('RENDER_PRESET_UNSUPPORTED');
  const aiLimit = Number(process.argv.find(arg => arg.startsWith('--ai-limit='))?.slice('--ai-limit='.length) ?? 12);
  if (!Number.isInteger(aiLimit) || aiLimit < 1 || aiLimit > 12) throw Error('INVALID_ACCEPTANCE_AI_LIMIT');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'authored-studio-acceptance-'));
  const runtime = JSON.parse(await fs.readFile('.studio-data/runtime.local.json', 'utf8'));
  for (const key of ['STUDIO_PYTHON','STUDIO_KOKORO_SOURCE','STUDIO_KOKORO_MODEL','STUDIO_KOKORO_CONFIG','STUDIO_KOKORO_VOICE_DIR','STUDIO_TTS_DEVICE'])
    if (runtime[key]) process.env[key] = runtime[key];
  Object.assign(process.env, {
    STUDIO_DATA_ROOT: root, STUDIO_OPERATOR_ONLY: '0', STUDIO_AUTOMATION_ENABLED: productionOnly ? '0' : '1',
    STUDIO_AUTOMATION_TOKEN: randomUUID()+randomUUID(), STUDIO_AUTOMATION_DISCORD_ENABLED: '0',
    STUDIO_DATA04_LIVE_ENABLED: '0', STUDIO_DATA_QUALITY_LIVE_ENABLED: '0', STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED: '0',
    STUDIO_AUTOMATION_BATCH_PILOT: '0', STUDIO_AUTOMATION_SAVED_BATCH_ID: '',
    STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH: '', STUDIO_TIKTOK_LIVE_ENABLED:'0', HUGGINGFACE_LEDGER_PATH: path.join(root, 'ai-inference-ledger.jsonl'),
  });
  if (productionOnly) process.env.HUGGINGFACE_API_KEY=' ';
  require('../dist/config/backend-env');
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require('../dist/app.module');
  const { AutomationService } = require('../dist/studio/automation.service');
  const { ContentQualityService } = require('../dist/data-engine/content-quality.controller');
  const { ConversationStudioService } = require('../dist/data-engine/conversation.controller');
  const { ContentDiscovery } = require('../dist/data-engine/content-discovery');
  const { ConversationEngine } = require('../dist/data-engine/conversation-engine');
  const { collectEvidence } = require('../dist/data-engine/conversation-evidence');
  const stamp = new Date().toISOString();
  const feed = 'https://www.threads.com/@project_fixture';
  const url = id => feed + '/post/' + id;
  const collections = stories.map(([slug, text, reply]) => {
    const id = 'PROJECT_' + slug;
    return collectEvidence({
      id, url: url(id), itemType: 'POST', author: {handle:'project_fixture',name:'Tác giả thử nghiệm'},
      originalText:text, publishedAt:null, engagement:{likes:null,replies:null,reposts:null,shares:null},
      provenance:{documentUrl:url(id),observedAt:stamp,synthetic:true,method:'AUTHORED_ACCEPTANCE_FIXTURE'},
    }, {
      url:url(id), observedAt:stamp, synthetic:true, visibleUrls:[url(id+'_reply')],
      jsonLd:[{'@type':'Comment',url:url(id+'_reply'),parentItem:url(id),author:{url:feed},text:reply}],
    });
  });
  const { cascadeConversation } = require('../dist/data-engine/content-selection');
  const { durationPlans } = require('../dist/data-engine/evaluation-router');
  const feasibility=collections.map(c=>{
    const cascade=cascadeConversation(c,stamp,[],{allowSynthetic:true});
    return {id:c.root.id, verified:c.replies.length, eligible:cascade.pool.length,
      predicted:durationPlans(cascade.root,cascade.pool,1.3,true)[0]??null};
  });
  console.log(JSON.stringify({feasibility}));
  if (feasibility.some(row=>!row.predicted||!row.eligible)) throw Error('AUTHORED_FIXTURE_NOT_FEASIBLE');
  if (process.argv.includes('--check-inputs')) return;
  const provider = {
    id:'SYNTHETIC', execution:'SYNTHETIC', authorizedFeeds:()=>[feed],
    discover:async()=>{throw Error('AUTHORED_FIXTURES_ONLY');},
    discoverFeed:async(_feed,_audit,limit,options)=>collections.filter(c=>!options.excludeRootIds.has(c.root.id))
      .slice(0,limit).map((c,observedOrder)=>({url:c.root.url,observedOrder,post:c.root})),
    enrich:async (target)=>{
      const c=collections.find(row=>row.root.url===target);
      if (!c) throw Error('AUTHORED_FIXTURE_NOT_FOUND');
      return structuredClone(c);
    },
  };
  await fs.writeFile(path.join(root,'authored-inputs.json'),JSON.stringify(collections,null,2));
  console.log('Data root:', root);
  const app = await NestFactory.create(AppModule,{logger:['error','warn']});
  const quality=app.get(ContentQualityService), conversation=app.get(ConversationStudioService);
  quality.engine=new ContentDiscovery(quality.data.engine,provider);
  conversation.engine=new ConversationEngine(conversation.data.engine,provider);
  const automation=app.get(AutomationService);
  const report=path.join(root,'acceptance-report.json');
  let terminalBlocker=null;
  try {
    await app.listen(0,'127.0.0.1');
    process.env.PORT=String(app.getHttpServer().address().port);
    if (productionOnly) return await benchmarkDrafts(app,conversation,collections,renderPreset,root);
    const policy=await automation.policy();
    await automation.configure({requestId:'authored-config',revision:policy.revision,policy:{
      schedule:{...policy.schedule,enabled:false},maxPendingVideos:3,dailyAttemptLimit:3,dailyDiscoveryLimit:3,
      dailyAiRequestLimit:Math.min(aiLimit,policy.dailyAiRequestLimit),renderPreset,
    }},'PATCH');
    await automation.configure({requestId:'authored-start',revision:(await automation.policy()).revision},'START');
    const deadline=Date.now()+45*60_000;
    let lastState='';
    for (;;) {
      const status=await automation.status();
      const videos=await automation.videos();
      const state=JSON.stringify({mode:status.policy.mode, active:status.active, blocker:status.blocker, videos:videos.length, usage:status.usage});
      if (state!==lastState) {
        console.log(JSON.stringify({...JSON.parse(state),at:new Date().toISOString(),
          availableMiB:Math.round(os.freemem()/1048576),backendRssMiB:Math.round(process.memoryUsage.rss()/1048576)}));
        lastState=state;
      }
      const finished=!status.active&&(videos.length>=3||status.policy.mode==='BLOCKED'||
        ['CANDIDATE_BUDGET_EXHAUSTED','DISCOVERY_EXHAUSTED','AI_BUDGET_EXHAUSTED','AI_COST_TRACKING_UNAVAILABLE','INVENTORY_FULL'].includes(status.blocker));
      if(finished||Date.now()>=deadline){
        terminalBlocker=finished?status.blocker:'ACCEPTANCE_TIMEOUT';
        if(!['DISABLED','DRAINING'].includes(status.policy.mode))
          await automation.configure({requestId:'authored-stop',revision:status.policy.revision},'STOP');
        while((await automation.status()).policy.mode==='DRAINING')await sleep(5_000);
        break;
      }
      await sleep(5_000);
    }
  } finally {
    try {
      if (!productionOnly) {
        const inventory=await automation.videos();
        const validatedVideos=inventory.length;
        const acceptance={status:validatedVideos===3?'PASS':'INCOMPLETE',validatedVideos,terminalBlocker,renderPreset};
        await fs.writeFile(report,JSON.stringify({...await automation.report(),acceptance},null,2));
        if(acceptance.status!=='PASS') process.exitCode=1;
        console.log(JSON.stringify(acceptance));
        console.log('Report:',report);
      }
    } finally {await app.close();}
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
