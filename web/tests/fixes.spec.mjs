import { setTestModelConfig } from './helpers.mjs';
import {test,expect} from '@playwright/test';
import {fixture} from './helpers.mjs';
async function importExample(page){
  await page.getByRole('button',{name:'导入讨论',exact:true}).click();
  await page.getByRole('button',{name:'填入示例文字',exact:true}).click();
  await page.getByRole('button',{name:'下一步：核对消息',exact:true}).click();
}
test('页面调用 B 接口，确认假设只重新计算本地判定',async({page})=>{
  await setTestModelConfig(page);
  let calls=0;await page.route('**/api/analyze',async r=>{calls++;await r.fulfill({json:fixture.analysis});});
  await page.goto('/');await importExample(page);await page.getByRole('button',{name:'开始分析 →',exact:true}).click();
  await expect(page.locator('#graph .node')).toHaveCount(4);expect(calls).toBe(1);
  await page.evaluate(()=>{store.confirmAssumption('u3');render();});
  expect(await page.evaluate(()=>store.counts)).toEqual({solid:0,doubtful:0,premise_doubtful:1,refuted:0});expect(calls).toBe(1);
});
test('分析超时显示错误并允许重试',async({page})=>{
  await setTestModelConfig(page);
  let calls=0;await page.route('**/api/analyze',async r=>{calls++;await r.fulfill(calls===1?{status:504,json:{error:{code:'MODEL_TIMEOUT',message:'模型超时，请重试'}}}:{json:fixture.analysis});});
  await page.goto('/');await importExample(page);await page.getByRole('button',{name:'开始分析 →',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('模型超时');await page.getByRole('button',{name:'重试',exact:true}).click();
  await expect(page.locator('#graph .node')).toHaveCount(4);expect(calls).toBe(2);
});
test('图片部分失败仅重试失败项',async({page})=>{
  await setTestModelConfig(page);
  let calls=0;await page.route('**/api/recognize',async r=>{calls++;await r.fulfill(calls===1?{status:502,json:{error:{code:'MODEL_BAD_OUTPUT',message:'识别失败'}}}:{json:{messages:[{speaker:'甲',text:'消息'+calls}]}});});
  await page.goto('/');await page.getByRole('button',{name:'导入讨论',exact:true}).click();
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=20;c.height=20;return c.toDataURL().split(',')[1];});
  await page.locator('#fileInput').setInputFiles([0,1,2].map(i=>({name:'image'+i+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})));
  await page.getByRole('button',{name:'识别截图',exact:true}).click();await expect(page.getByRole('alert')).toContainText('1 张');expect(calls).toBe(3);
  await page.getByRole('button',{name:'重试',exact:true}).click();await expect(page.locator('.reviewrow')).toHaveCount(3);expect(calls).toBe(4);
});
test('三个案例离线加载并切换议题',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'首页',exact:true}).click();
  await expect(page.locator('.casebar')).toHaveCount(3);await page.locator('.casebar').filter({hasText:'项目排期'}).getByRole('button').click();
  expect(await page.evaluate(()=>store.analysis.topics.length)).toBe(2);expect(await page.evaluate(()=>store.counts.refuted)).toBe(1);
  await page.evaluate(()=>{store.setTopic('t2');render();});expect(await page.evaluate(()=>store.counts.solid)).toBe(1);
});
test('新增节点同时连线及点击目标添加关系',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'＋ 节点',exact:true}).click();await page.locator('#newType').selectOption('evidence');await page.locator('#newText').fill('补充依据');await page.locator('#newTarget').selectOption('u1');await page.getByRole('button',{name:'添加',exact:true}).click();
  await expect(page.locator('#graph .node')).toHaveCount(5);await expect(page.locator('#graph .edge')).toHaveCount(4);
  await page.locator('[data-id="u4"]').click();await page.getByRole('button',{name:'添加关系：点击目标节点',exact:true}).click();await page.locator('#linkType').selectOption('attack');await page.getByRole('button',{name:'选择目标节点',exact:true}).click();await page.locator('[data-id="u1"]').click();await expect(page.locator('#graph .edge')).toHaveCount(5);
});
test('闲聊标灰，刷新恢复核对消息',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'消息核对',exact:true}).click();await expect(page.locator('.reviewrow.chatter')).toHaveCount(1);await page.reload();await page.getByRole('button',{name:'消息核对',exact:true}).click();await expect(page.locator('.reviewrow')).toHaveCount(4);
});
test('离线刷新保留图谱与修改',async({page,context})=>{
  await page.goto('/');await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));store.confirmAssumption('u3');});
  await context.setOffline(true);await page.reload();await expect(page.locator('#graph .node')).toHaveCount(4);expect(await page.evaluate(()=>store.counts.premise_doubtful)).toBe(1);
});
test('50节点保持可读尺寸并可滚动',async({page})=>{
  await page.goto('/');await page.evaluate(f=>{const units=Array.from({length:50},(_,i)=>({id:'n'+i,topicId:'t1',type:'claim',text:'第'+i+'个可读节点',speaker:'甲',messageIds:[],origin:'user',inferred:false,confirmed:true}));store.loadExample({topics:[{id:'t1',title:'50节点'}],units,relations:[],chatterMessageIds:[]},f.messages);selected=null;go('analysis');},fixture);
  await expect(page.locator('#graph .node')).toHaveCount(50);expect((await page.locator('#graph .node').first().boundingBox()).width).toBeGreaterThan(150);expect(await page.locator('.grapharea').evaluate(e=>e.scrollHeight>e.clientHeight)).toBe(true);await page.screenshot({path:'results/layout-50-nodes.png',fullPage:true});
});

