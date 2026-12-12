import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ArgumentGraphStore, allowedRelationTypes, sanitizeAnalysis, createAnalysisApi } from '../dist/b_argument_graph.js';
import { unit, edge, graph, exampleStore, fixture } from './helpers.mjs';

test('文本解析：中英文冒号、未知发言人、重新导入清除分析',()=>{
  const s=exampleStore(); s.importText('甲：方案一\n乙: 有数据\n没有昵称\n\n');
  assert.deepEqual(s.messages.map(m=>[m.id,m.speaker,m.text]),[['m1','甲','方案一'],['m2','乙','有数据'],['m3','未知','没有昵称']]); assert.equal(s.analysis,null);
});
test('四态：无支持为存疑，有论据为稳固',()=>{
  assert.equal(graph([unit('c','claim')]).judgments.get('c').state,'doubtful');
  assert.equal(graph([unit('c','claim'),unit('e','evidence')],[edge('r','e','c')]).judgments.get('c').state,'solid');
});
test('无支撑的生效攻击为存疑；有论据的攻击为已被驳倒',()=>{
  const s=graph([unit('c','claim'),unit('e','evidence'),unit('r','rebuttal'),unit('re','evidence')],[edge('a','r','c','attack'),edge('s','e','c')]);
  assert.equal(s.judgments.get('c').state,'doubtful'); s.addRelation('re','r','support'); assert.equal(s.judgments.get('c').state,'refuted');
});
test('攻击论据使直接及多级上层主张前提存疑',()=>{
  const s=graph([unit('e','evidence'),unit('c','claim'),unit('top','claim'),unit('r','rebuttal')],[edge('s','e','c'),edge('up','c','top'),edge('a','r','e','undermine')]);
  assert.equal(s.judgments.get('c').state,'premise_doubtful'); assert.equal(s.judgments.get('top').state,'premise_doubtful'); assert.deepEqual(s.getImpacted('e'),['c','top']);
});
test('反驳被打回后失效；删除回应后重新生效',()=>{
  const s=graph([unit('c','claim'),unit('e','evidence'),unit('r','rebuttal'),unit('reply','rebuttal')],[edge('s','e','c'),edge('a','r','c','attack'),edge('back','reply','r','attack')]);
  assert.equal(s.judgments.get('r').effective,false); assert.equal(s.judgments.get('c').state,'solid'); s.deleteUnit('reply'); assert.equal(s.judgments.get('r').effective,true); assert.equal(s.judgments.get('c').state,'doubtful');
});
test('未确认假设不参与判定；确认后前提存疑；驳回清理节点和边',()=>{
  const s=exampleStore(); assert.equal(s.judgments.get('u1').state,'solid'); assert.equal(s.buildReport().todo.unconfirmed.length,1);
  s.confirmAssumption('u3'); assert.equal(s.judgments.get('u1').state,'premise_doubtful');
  s.rejectAssumption('u3'); assert.equal(s.judgments.get('u1').state,'solid'); assert.equal(s.analysis.relations.length,1);
});
test('关系约束矩阵及跨议题、自环',()=>{
  const types=['claim','evidence','assumption','rebuttal'];
  for(const a of types) for(const b of types) {
    const expected = a==='rebuttal' ? (['claim','rebuttal'].includes(b)?['attack']:['undermine']) : (['claim','rebuttal'].includes(b)?['support']:[]);
    assert.deepEqual(allowedRelationTypes(unit('a',a),unit('b',b)),expected);
  }
  assert.deepEqual(allowedRelationTypes(unit('a','claim'),unit('a','claim')),[]);
  assert.deepEqual(allowedRelationTypes(unit('a','evidence'),unit('b','claim',{topicId:'t2'})),[]);
});
test('编辑：重复边拒绝、改类型删除失效关系、删节点连带删边',()=>{
  const s=exampleStore(); assert.equal(s.addRelation('u2','u1','support').ok,false);
  assert.deepEqual(s.updateUnit('u2',{type:'rebuttal'}).removedRelationIds,['r1']);
  assert.deepEqual(s.deleteUnit('u3').removedRelationIds.sort(),['r2','r3']); assert.equal(s.analysis.relations.length,0);
});
test('新增节点可同时连边；非法连边时回滚节点',()=>{
  const s=exampleStore(); const n=s.analysis.units.length;
  assert.equal(s.addUnit({type:'evidence',text:'新增依据'},{to:'u1',type:'support'}).ok,true);
  assert.equal(s.addUnit({type:'evidence',text:'不合法'},{to:'u3',type:'attack'}).ok,false); assert.equal(s.analysis.units.length,n+1);
});
test('sanitize 过滤重复、失效引用、非法关系并保留可用结果',()=>{
  const raw=structuredClone(fixture.analysis); raw.topics.push(raw.topics[0]); raw.units.push(raw.units[0],unit('bad','claim',{topicId:'missing'}));
  raw.units[0].messageIds.push('missing'); raw.relations.push(edge('bad','u1','u1'),{...raw.relations[0],id:'duplicate'});
  const clean=sanitizeAnalysis(raw,fixture.messages); assert.equal(clean.units.length,4); assert.equal(clean.relations.length,3); assert.deepEqual(clean.units[0].messageIds,['m1']);
});
test('报告三类分歧及共识、待办；详情能回溯原话',()=>{
  const s=exampleStore(); assert.equal(s.buildReport().disputes.premise.length,1); assert.equal(s.buildReport().consensus.length,1); assert.equal(s.buildReport().todo.unanswered.length,1);
  assert.equal(s.getUnitDetail('u4').messages[0].id,'m3');
  s.addRelation('u4','u1','attack'); s.addRelation('u4','u2','undermine'); const r=s.buildReport();
  assert.equal(r.disputes.conclusion.length,1); assert.equal(r.disputes.evidence.length,1); assert.equal(r.consensus.length,0);
});
test('多议题分析默认选择单元最多的议题；切换重算计数',async()=>{
  const s=new ArgumentGraphStore({ analyze:async()=>({topics:[{id:'t1',title:'一'},{id:'t2',title:'二'}],units:[unit('a','claim'),unit('b','claim',{topicId:'t2'}),unit('c','claim',{topicId:'t2'})],relations:[],chatterMessageIds:[]}) });
  s.importText('甲：内容'); await s.runAnalysis(); assert.equal(s.currentTopicId,'t2'); assert.equal(s.counts.doubtful,2); s.setTopic('t1'); assert.equal(s.counts.doubtful,1);
});
test('201 条消息在调用后端前被拒绝',async()=>{
  let called=false; const s=new ArgumentGraphStore({analyze:async()=>{called=true;return fixture.analysis;}});
  s.importText(Array.from({length:201},(_,i)=>'甲：内容'+i).join('\n')); await assert.rejects(s.runAnalysis(),/200/); assert.equal(called,false);
});
test('识别并发不超过3，完成顺序不改变消息顺序',async()=>{
  let active=0, peak=0; const s=new ArgumentGraphStore({recognize:async ([id])=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,(5-Number(id))*3));active--;return [{speaker:'甲',text:id}];}});
  const progress=[]; await s.recognizeSegments([['0'],['1'],['2'],['3'],['4']],(a,b)=>progress.push([a,b]));
  assert.equal(peak,3); assert.deepEqual(s.messages.map(m=>m.text),['0','1','2','3','4']); assert.deepEqual(progress.at(-1),[5,5]);
});
test('单张 HTTP 识别失败保留其他图片结果，并报告失败数',async()=>{
  const s=new ArgumentGraphStore({recognize:async ([id])=>{if(id==='bad')throw Error('错误');return [{speaker:'甲',text:id}];}});
  await assert.rejects(s.recognizeSegments([['one'],['bad'],['three']]),/1 张/); assert.deepEqual(s.messages.map(m=>m.imageIndex),[0,2]);
});
test('相邻截图边界完全重复消息去重',async()=>{
  const s=new ArgumentGraphStore({recognize:async ([id])=>id==='1'?[{speaker:'甲',text:'一'},{speaker:'乙',text:'二'}]:[{speaker:'乙',text:'二'},{speaker:'甲',text:'三'}]});
  await s.recognizeSegments([['1'],['2']]); assert.deepEqual(s.messages.map(m=>m.text),['一','二','三']);
});
test('纯闲聊 API 结果允许空单元',async()=>{
  const s=new ArgumentGraphStore({analyze:async()=>({topics:[],units:[],relations:[],chatterMessageIds:['m1']})}); s.importText('甲：收到'); await s.runAnalysis(); assert.equal(s.analysis.units.length,0); assert.equal(s.buildReport(),null);
});
test('反驳环不递归溢出；支持环主张为存疑',()=>{
  const s=graph([unit('a','claim'),unit('b','claim'),unit('r','rebuttal'),unit('q','rebuttal')],[edge('s1','a','b'),edge('s2','b','a'),edge('a1','r','q','attack'),edge('a2','q','r','attack')]);
  assert.equal(s.judgments.get('r').effective,false); assert.equal(s.judgments.get('a').state,'doubtful');
});
test('50 节点链可计算且交互查询无明显延迟（本机计时）',()=>{
  const units=[unit('e','evidence'),...Array.from({length:49},(_,i)=>unit('c'+i,'claim'))]; const relations=units.slice(1).map((u,i)=>edge('r'+i,units[i].id,u.id));
  const start=performance.now(); const s=graph(units,relations); assert.equal(s.counts.solid,49); assert.equal(s.getImpacted('e').length,49); assert.ok(performance.now()-start<1000);
});
test('HTTP 客户端 POST 形状及错误消息提取',async()=>{
  const original=globalThis.fetch; const calls=[];
  try { globalThis.fetch=async(url,options)=>{calls.push([url,JSON.parse(options.body)]); return new Response(JSON.stringify(url.endsWith('recognize')?{messages:[]} : fixture.analysis));};
    const api=createAnalysisApi('https://example.invalid'); await api.recognize(['data:image/jpeg;base64,x']); await api.analyze(fixture.messages);
    assert.equal(calls[0][0],'https://example.invalid/api/recognize'); assert.equal(calls[1][1].messages.length,4);
    globalThis.fetch=async()=>new Response(JSON.stringify({error:{code:'MODEL_TIMEOUT',message:'模型响应超时，请重试'}}),{status:504});
    await assert.rejects(api.analyze([]),/模型响应超时/);
  } finally {globalThis.fetch=original;}
});
test('HTML 从唯一编译模块导入 B，不再内嵌另一份实现',()=>{
  const html=readFileSync(new URL('../交互原型.html',import.meta.url),'utf8');
  assert.match(html,/import\s+\{[^}]*ArgumentGraphStore[^}]*\}\s+from\s+'\.\/dist\/b_argument_graph\.js(?:\?v=\d+)?'/);
  assert.doesNotMatch(html,/class\s+ArgumentGraphStore/);
  assert.match(html,/from '\.\/dist\/examples\.js'/);
});
