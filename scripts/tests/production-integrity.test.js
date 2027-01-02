'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../../database/db');
const { DailyAutomation } = require('../../schedules/daily-automation');
const { AnalyticsOptimizationAgent } = require('../../agents/analytics-optimization-agent');
const { PublishingSchedulingAgent } = require('../../agents/publishing-scheduling-agent');
const { YouTubeAutomationAgent } = require('../../index');

const when = hours => new Date(Date.now() + hours * 3600000).toISOString();
async function database(t) {
  const db = new Database();
  db.dbPath = ':memory:';
  await db.initialize();
  t.after(() => db.close());
  return db;
}

test('#365–368 #370 #373 blocked or paused work does not count and failed changes stay local', async () => {
  const publishing = new PublishingSchedulingAgent({updateScheduleEntry:async()=>{ throw Error('offline'); }});
  const entry = {id:'x',productionId:'x',status:'scheduled',publishTime:when(-2)};
  publishing.publishQueue = [entry];
  publishing.publishContent = async () => { throw Object.assign(Error('blocked'),{code:'READINESS_BLOCKED'}); };
  assert.equal(await publishing.processPublishQueue(),0);
  entry.status = 'paused';
  const before = {...entry};
  await assert.rejects(publishing.resumeScheduledContent('x','invalid'));
  await assert.rejects(publishing.rescheduleContent('x',when(24)),/offline/);
  assert.deepEqual(entry,before);
  entry.publishTime = when(1);
  assert.deepEqual(await publishing.getUpcomingSchedule(3),[]);
  assert.doesNotMatch(publishing.calculatePublishingFrequency([before,before].map(() => ({publishedAt:before.publishTime}))),/Infinity|NaN/);
  publishing.publishQueue = Array.from({length:7},(_,i)=>({status:'scheduled',publishTime:when(12+24*i)}));
  const scheduler = new DailyAutomation({publishing},{getSetting:async key=>key==='content_buffer_days'?'7':null});
  assert.equal(await scheduler.shouldGenerateContentToday(),false);
});

test('#518 impossible calendar days leave the saved and live schedule unchanged', async t => {
  const db = await database(t);
  await db.executeQuery('PRAGMA foreign_keys = OFF');
  const original = when(48);
  await db.saveScheduleEntry({productionId:'x',status:'scheduled',title:'test',metadata:{},priority:1,publishTime:original});
  const agent = new PublishingSchedulingAgent(db);
  await agent.loadPublishQueue();
  const validate = publishTime => YouTubeAutomationAgent.prototype.validateEditorData({publishTime}).publishTime;
  const setStatus = async status => {
    agent.publishQueue[0].status = status;
    await db.updateScheduleEntry(agent.publishQueue[0]);
  };
  for (const [status,method] of [['scheduled','rescheduleContent'],['paused','resumeScheduledContent']]) {
    await setStatus(status);
    const live = {...agent.publishQueue[0]};
    for (const value of ['2092-02-30T12:00:00Z','2092-02-31T12:00:00Z','2093-02-29T12:00:00Z','2092-04-31T12:00:00+05:00','2092-04-31T12:00','2092-02-31','Feb 31, 2092','invalid']) {
      await assert.rejects(agent[method]('x',value),{status:400,message:'Choose a valid publish date and time'},value);
      assert.throws(() => validate(value),/Publish time must be a valid date/,value);
    }
    await assert.rejects(agent[method]('x','2020-02-29T12:00:00Z'),{status:400,message:'Choose a future publish time'});
    assert.deepEqual(agent.publishQueue,[live]);
    assert.equal((await db.getLatestScheduleEntry('x')).publishTime,original);
    for (const [value,stored] of [
      ['2092-02-29T12:00:00Z','2092-02-29T12:00:00.000Z'],
      // The day is valid where it was written, although it is the next month in UTC.
      ['2092-04-30T23:30:00-05:00','2092-05-01T04:30:00.000Z']
    ]) {
      await setStatus(status);
      assert.equal((await agent[method]('x',value)).publishTime,stored);
      assert.equal((await db.getLatestScheduleEntry('x')).publishTime,stored);
      assert.equal(validate(value),stored);
    }
    agent.publishQueue[0].publishTime = original;
  }
});

test('#369 #371 #372 #380 published history and future-only queue survive reload and concurrent inserts', async t => {
  const db = await database(t);
  await db.executeQuery('PRAGMA foreign_keys = OFF');
  const make = (productionId,status,hours) => db.saveScheduleEntry({productionId,status,title:'test',metadata:{},priority:1,publishTime:when(hours)});
  const ids = await Promise.all([make('future','scheduled',167.99),make('future','scheduled',167.99)]);
  assert.equal(ids[0].id,ids[1].id);
  await make('past','scheduled',-0.01);
  await make('bad','failed',2);
  await make('done','published',3);
  await db.executeQuery("UPDATE publish_schedule SET published_at=? WHERE status='published'",[when(-2)]);
  assert.deepEqual((await db.getUpcomingSchedule(7)).map(r=>r.productionId),['future']);
  const agent = new PublishingSchedulingAgent(db);
  await agent.loadPublishQueue();
  const report = await agent.createPublishingReport();
  assert.equal(report.performance.totalPublished,1);
  assert.equal(report.recentPublications.length,1);
});

test('#381 #382 #419 #420 true keyword leader and reliable snapshots survive later updates', async t => {
  const db = await database(t);
  for (const n of [1000,10,600]) await db.updateKeywordPerformance('term',n,String(n));
  const [row] = await db.getKeywordHistory();
  assert.equal(row.best_performing_video,'1000');
  assert.equal(row.performance_score,1610/3000);
  const save = (views,simulated=false) => db.savePerformanceSnapshot({videoId:'test',measurementWindow:'24h',simulated,metrics:{views}});
  const first = await Promise.all([save(2),save(2)]);
  assert.ok(first[0].id);
  assert.equal(first[0].id,first[1].id);
  assert.equal((await save(5,true)).metrics.views,2);
  assert.equal((await save(8)).metrics.views,8);
});

test('#383 #384 #429 rank real reports by score and keep the latest per video', async () => {
  const make = (videoId,score,date,simulated=false) => ({videoId,analyzedAt:when(date),performance:{score},analytics:{simulated,watchTime:{averageViewPercentage:50}}});
  const agent = new AnalyticsOptimizationAgent({ getAnalyticsHistory:async()=>[make('a',90,-2),make('a',10,-4),make('b',0,-1),make('c',99,-1,true)] });
  await agent.loadHistoricalData();
  assert.deepEqual((await agent.getRecentAnalytics()).topPerformers.map(r=>r.performance.score),[90,0]);
  agent.performanceData.clear();
  agent.performanceData.set('d',make('d',99,-2,true));
  assert.equal((await agent.getRecentAnalytics()).totalVideos,0);
});

test('#386 #388 #389 distinguish videos, windows, failures and no evidence', async () => {
  const analytics = {getDueMeasurementWindows:async()=>['24h','7d'],analyzeVideoPerformance:async()=>({})};
  const daily = new DailyAutomation({analytics},{});
  daily.sleep = async()=>{};
  daily.getRecentlyPublishedVideos = async()=>[{youtube_id:'abc'}];
  let event;
  daily.logAutomationEvent = async (name,status,details)=>{event={status,...details};};
  await daily.collectDailyAnalytics();
  assert.equal(event.videosProcessed,1);
  assert.equal(event.measurementCount,2);
  analytics.analyzeVideoPerformance = async()=>{throw Error('provider unavailable');};
  await daily.collectDailyAnalytics();
  assert.equal(event.status,'error');
  assert.deepEqual(await daily.generateWeeklyInsights({totalVideos:0}),[]);
});

test('#390 #391 optimization requires evidence and refuses collisions', async () => {
  const publishing = new PublishingSchedulingAgent({updateScheduleEntry:async()=>{}});
  const first = when(24), second = when(25), candidate = when(60);
  publishing.publishQueue = [first,second].map(publishTime=>({publishTime,status:'scheduled'}));
  publishing.findBetterTime = () => new Date(candidate);
  await publishing.optimizePublishTimes();
  assert.equal(publishing.publishQueue[0].publishTime,first);
  publishing.getChannelAnalytics = async()=>({optimalDays:['Monday'],optimalHours:[13]});
  await publishing.optimizePublishTimes();
  assert.deepEqual(publishing.publishQueue.map(r=>r.publishTime),[candidate,second]);
});

test('#421–427 #430 actual traffic, demographics, interval engagement and bounded retention', async () => {
  const agent = new AnalyticsOptimizationAgent({});
  assert.equal(agent.calculateOrganicPercentage([['SEARCH',60],['AD',140]]),30);
  assert.equal(agent.calculateOrganicPercentage([['SEARCH',0]]),0);
  const query = async ({dimensions,metrics,startDate}) => {
    if (dimensions==='insightTrafficSourceType') return {data:{rows:[['A',3],['B',5]]}};
    if (dimensions==='deviceType') return {data:{rows:[['TV',0]]}};
    if (metrics==='views,likes,comments' && startDate==='2026-12-01') return {data:{rows:[[100,1,2]]}};
    if (metrics==='subscribersGained,subscribersLost') return {data:{rows:[[0,0]]}};
    return {data:{rows:[]}};
  };
  agent.youtubeAnalytics = {reports:{query}};
  assert.equal((await agent.getTrafficSourcesAnalytics('v')).topSource,'B');
  assert.equal((await agent.getDeviceAnalytics('v')).devices[0].percentage,null);
  assert.equal((await agent.getDemographicsAnalytics('v')).primaryAudience,null);
  assert.match(agent.identifyPrimaryAudience([['a',1],['b',2]],[['x',4],['y',5]]),/b.*y/);
  const outcome = await agent.getOutcomeAnalytics('v');
  assert.equal(outcome.estimatedRevenue,null);
  assert.equal(outcome.subscribersGained,0);
  const report = await agent.calculateEngagementMetrics('v',{startDate:'2026-12-01',endDate:'2026-12-02'});
  assert.equal(report.engagementRate,3);
  assert.equal(agent.calculatePerformanceScore({views:{totalViews:20000,averageCTR:15},watchTime:{averageViewPercentage:210},engagement:{engagementRate:8}}).score,100);
});

test('#431 matching exposure and click windows in rolling reports', async()=>{
  const { GrowthExperimentService }=require('../../utils/growth-experiment-service');
  const period={startDate:'2026-10-01',endDate:'2026-10-30'};
  const report={analytics:{period,views:{totalViews:120,dailyData:[['2026-10-02',120,1000,10]]},
    watchTime:{averageViewPercentage:53}},thumbnailMetrics:{impressions:200,clickThroughRate:5}};
  const service=new GrowthExperimentService({}, {analyzeVideoPerformance:async()=>report});
  const rolling=await service.captureMetrics('video');
  assert.deepEqual([rolling.metrics.impressions,rolling.metrics.clicks,rolling.metrics.ctr],[1000,100,10]);
  report.thumbnailMetrics.period={...period,startDate:'2026-10-02'};
  await assert.rejects(service.captureMetrics('video'),/periods differ/);
  report.thumbnailMetrics.period=period;
  report.analytics.views.dailyData=[];
  const aligned=await service.captureMetrics('video');
  assert.deepEqual([aligned.metrics.impressions,aligned.metrics.clicks,aligned.metrics.ctr],[200,10,5]);
});
