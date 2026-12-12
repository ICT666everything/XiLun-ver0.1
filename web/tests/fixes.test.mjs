import test from 'node:test';
import assert from 'node:assert/strict';
import {createPinia, setActivePinia} from 'pinia';
import { ArgumentGraphStore, createAnalysisApi, sanitizeAnalysis } from '../dist/b_argument_graph.js';
import { useArgumentGraphStore } from '../dist/pinia.js';
import {BUILTIN_EXAMPLES} from '../dist/examples.js';
import {exampleStore,fixture,graph,unit,edge} from './helpers.mjs';

test('真实定时中止识别和分析，并保留错误码',async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
    const api=createAnalysisApi('',{recognize:10,analyze:20});
    await assert.rejects(api.recognize([]),e=>e.code==='MODEL_TIMEOUT');
    await assert.rejects(api.analyze([]),e=>e.code==='MODEL_TIMEOUT');
  }finally{globalThis.fetch=original;}
});
test('无效 JSON、缺失分析结构和非法识别结构给出 MODEL_BAD_OUTPUT',async()=>{
  const original=globalThis.fetch;
  try{
    const api=createAnalysisApi('');
    globalThis.fetch=async()=>new Response('not json');await assert.rejects(api.analyze([]),e=>e.code==='MODEL_BAD_OUTPUT');
    globalThis.fetch=async()=>new Response('{}');await assert.rejects(api.analyze([]),e=>e.code==='MODEL_BAD_OUTPUT');await assert.rejects(api.recognize([]),e=>e.code==='MODEL_BAD_OUTPUT');
  }finally{globalThis.fetch=original;}
});
test('用户模型配置随本次请求传递，未配置时不发请求',async()=>{
  const original=globalThis.fetch;let seen;
  try{
    globalThis.fetch=async(_url,options)=>{seen=options.headers;return new Response(JSON.stringify({messages:[]}),{status:200,headers:{'Content-Type':'application/json'}});};
    const api=createAnalysisApi('',undefined,()=>({apiKey:'user-key',visionModel:'vision-user',textModel:'text-user'}));
    await api.recognize(['image']);
    assert.equal(seen['X-Model-API-Key'],'user-key');
    assert.equal(seen['X-Vision-Model'],'vision-user');
    assert.equal(seen['X-Text-Model'],'text-user');
    let called=false;globalThis.fetch=async()=>{called=true;return new Response('{}');};
    const missing=createAnalysisApi('',undefined,()=>null);
    await assert.rejects(missing.analyze([]),e=>e.code==='MODEL_CONFIG_REQUIRED');
    assert.equal(called,false);
  }finally{globalThis.fetch=original;}
});
test('仅重试失败图片，保留顺序和成功结果',async()=>{
  const calls=[];let fail=true;
  const store=new ArgumentGraphStore({recognize:async([id])=>{calls.push(id);if(id==='bad'&&fail)throw Error('failed');return[{speaker:'甲',text:id}];}});
  await assert.rejects(store.recognizeSegments([['first'],['bad'],['last']]),e=>JSON.stringify(e.failedIndices)==='[1]');
  fail=false;await store.retryFailedImages();
  assert.deepEqual(calls,['first','bad','last','bad']);assert.deepEqual(store.messages.map(m=>m.text),['first','bad','last']);assert.deepEqual(store.failedImageIndices,[]);
});
test('所有截图识别失败时显示接口原因，并且不声称保留识别结果', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: 'MODEL_CONFIG_REQUIRED', message: '请求未收到视觉模型名' } }),
      { status: 428 },
    );
    const store = new ArgumentGraphStore(createAnalysisApi(''));
    await assert.rejects(store.recognizeSegments([['first'], ['second']]), (error) => {
      assert.deepEqual(error.failedIndices, [0, 1]);
      assert.match(error.message, /2 张图片识别失败.*请求未收到视觉模型名/);
      assert.doesNotMatch(error.message, /保留/);
      return true;
    });
    assert.deepEqual(store.messages, []);
  } finally {
    globalThis.fetch = original;
  }
});
test('消息和图持久化后重建实例仍恢复主题、判定和编辑内容',()=>{
  const data=new Map();const storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};
  const store=new ArgumentGraphStore(undefined,{storage});store.loadExample('technical-route');store.confirmAssumption('u3');store.updateUnit('u1',{text:'已编辑'});
  const restored=new ArgumentGraphStore(undefined,{storage});assert.equal(restored.getUnitDetail('u1').unit.text,'已编辑');assert.equal(restored.counts.premise_doubtful,1);assert.equal(restored.currentTopicId,'t1');
});
test('损坏和写入失败的本地存储不会使页面逻辑崩溃',()=>{
  const store=new ArgumentGraphStore(undefined,{storage:{getItem:()=>'{',setItem:()=>{throw Error('Quota exceeded');}}});
  assert.match(store.storageError,/损坏/);assert.doesNotThrow(()=>store.loadExample('technical-route'));assert.match(store.storageError,/保存失败/);assert.equal(store.counts.solid,1);
});
test('所有公开查询都不能绕过编辑函数更改数据',()=>{
  const store=exampleStore();const detail=store.getUnitDetail('u1');assert.throws(()=>{detail.unit.text='tampered';});
  const report=store.buildReport();assert.throws(()=>{report.consensus[0].text='tampered';});
  const judgments=store.judgments;judgments.clear();assert.equal(store.judgments.size,4);
});
test('三份离线案例引用合法，按 ID 加载，默认最大议题',()=>{
  assert.equal(BUILTIN_EXAMPLES.length,3);
  for(const entry of BUILTIN_EXAMPLES){const s=new ArgumentGraphStore();s.loadExample(entry.id);assert.ok(s.analysis.units.length);assert.deepEqual(s.analysis,sanitizeAnalysis(entry.analysis,entry.messages));}
  const store=new ArgumentGraphStore();store.loadExample('schedule-review');assert.equal(store.currentTopicId,'t1');assert.equal(store.counts.refuted,1);store.setTopic('t2');assert.equal(store.counts.solid,1);
});
test('Pinia 适配器编辑后计算属性立即更新',()=>{
  setActivePinia(createPinia());const store=useArgumentGraphStore();store.loadExample('technical-route');assert.equal(store.counts.solid,1);store.confirmAssumption('u3');assert.equal(store.counts.premise_doubtful,1);store.$dispose();
});
test('新文本导入后，先前还未返回的分析不会覆盖新内容',async()=>{
  let finish;const result=new Promise(resolve=>{finish=resolve;});const store=new ArgumentGraphStore({analyze:()=>result});store.importText('甲：原文');
  const pending=store.runAnalysis();store.importText('乙：新文');finish(fixture.analysis);await assert.rejects(pending,e=>e.code==='CANCELLED');assert.equal(store.messages[0].speaker,'乙');assert.equal(store.analysis,null);
});
test('有力反驳需要论据；已确认假设不能单独将质疑升级为有力反驳',()=>{
  const store=graph([unit('c','claim'),unit('r','rebuttal'),unit('a','assumption')],[edge('attack','r','c','attack'),edge('support','a','r')]);
  assert.equal(store.judgments.get('r').strong,false);assert.equal(store.judgments.get('c').state,'doubtful');
});
