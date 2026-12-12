// 需求验收：断言业务期望。原版出现红色失败就是缺陷复现，禁止反转断言来刷绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { ArgumentGraphStore } from '../dist/b_argument_graph.js';
import { exampleStore, graph, unit, edge } from './helpers.mjs';

test('R01 仅合并相邻截图重叠部分，应保留同一张截图内重复发言',async()=>{
  const s=new ArgumentGraphStore({recognize:async()=>[{speaker:'甲',text:'赞成'},{speaker:'乙',text:'继续讨论'},{speaker:'甲',text:'赞成'}]});
  await s.recognizeSegments([['image']]); assert.equal(s.messages.length,3,'真实重复发言不应被全局去重删除');
});
test('R02 非相邻截图重复发言不应删除',async()=>{
  const s=new ArgumentGraphStore({recognize:async([id])=>[{speaker:'甲',text:id==='middle'?'另一个议题':'同意'}]});
  await s.recognizeSegments([['first'],['middle'],['last']]); assert.equal(s.messages.length,3);
});
test('R03 无效引用的非假设单元应丢弃，避免无原话节点进入图谱',()=>{
  const s=graph([unit('c','claim',{messageIds:['missing']})]); assert.equal(s.analysis.units.length,0);
});
test('R05 失效反驳的理由应链接真正打回它的反驳及原消息',()=>{
  const s=graph([unit('r','rebuttal'),unit('reply','rebuttal')],[edge('a','reply','r','attack')]);
  assert.ok(s.judgments.get('r').reasons.some(r=>r.unitIds.includes('reply')),'只有自身 id 无法跳转具体反驳依据');
});
test('R06 新一轮截图导入不能保留上一轮分析图',async()=>{
  const s=exampleStore({recognize:async()=>[{speaker:'新成员',text:'全新讨论'}]});
  await s.recognizeSegments([['new']]); assert.equal(s.analysis,null,'换讨论后旧结论仍在');
});
test('R07 loadExample 应兼容原始接口约定的 exampleId 参数',()=>{
  const declaration=ts.createSourceFile('b.d.ts',readFileSync(new URL('../dist/b_argument_graph.d.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
  const store=declaration.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='ArgumentGraphStore');
  const method=store.members.find(n=>n.name?.getText(declaration)==='loadExample');
  assert.equal(method.parameters[0].type.kind,ts.SyntaxKind.StringKeyword,'首参数应是案例 ID 字符串，当前是 Analysis 对象');
  assert.equal(method.parameters.filter(p=>!p.questionToken&&!p.initializer).length,1);
});
test('R08 store 对外应只读，外部不能绕过编辑操作破坏不变量',()=>{
  const s=exampleStore(); const count=s.analysis.units.length;
  try { s.analysis.units.push(unit('illegal','claim',{topicId:'不存在'})); } catch {}
  assert.equal(s.analysis.units.length,count);
});
test('R09 HTTP 客户端应按识别60秒/分析120秒设置自动超时',async()=>{
  const { createAnalysisApi }=await import('../dist/b_argument_graph.js'); const original=globalThis.fetch; const signals=[];
  try { globalThis.fetch=async(url,options)=>{signals.push(options.signal);return new Response(JSON.stringify(url.endsWith('recognize')?{messages:[]}:{topics:[],units:[],relations:[],chatterMessageIds:[]}));};
    const api=createAnalysisApi(); await api.recognize([]); await api.analyze([]);
    assert.ok(signals.every(s=>s instanceof AbortSignal),'默认请求没有 AbortSignal，不能落实规定超时');
  } finally { globalThis.fetch=original; }
});
