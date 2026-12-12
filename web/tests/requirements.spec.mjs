import { setTestModelConfig } from './helpers.mjs';
import { test, expect } from '@playwright/test';
test('U01 修改节点后刷新应恢复数据',async({page})=>{
  await page.goto('/'); await page.locator('[data-id="u1"]').click(); await page.getByRole('button',{name:'编辑节点内容 / 类型',exact:true}).click(); await page.locator('#editText').fill('刷新后应保留的主张'); await page.getByRole('button',{name:'保存修改',exact:true}).click(); await page.reload(); await expect(page.locator('#graph')).toContainText('刷新后应保留');
});
test('U02 自定义文本应调用分析接口',async({page})=>{
  await setTestModelConfig(page);
  let count=0;await page.route('**/api/analyze',async route=>{count++;await route.fulfill({json:{topics:[],units:[],relations:[],chatterMessageIds:[]}});});
  await page.goto('/'); await page.getByRole('button',{name:'导入讨论',exact:true}).click();await page.locator('#draft').fill('甲：我们选人工智能方向\n乙：需要先调研');await page.getByRole('button',{name:'下一步：核对消息',exact:true}).click();await page.getByRole('button',{name:'开始分析 →',exact:true}).click();await expect.poll(()=>count).toBe(1);
});
test('U03 原型选择图片后应调用识别接口',async({page})=>{
  await setTestModelConfig(page);
  await page.goto('/'); let count=0;await page.route('**/api/recognize',async route=>{count++;await route.fulfill({json:{messages:[]}});});
  await page.getByRole('button',{name:'导入讨论',exact:true}).click();await page.locator('#fileInput').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/bX8AAAAASUVORK5CYII=','base64')});await page.getByRole('button',{name:'识别截图',exact:true}).click();await expect.poll(()=>count).toBe(1);
});
test('U04 纯闲聊空图应给出约定提示',async({page})=>{
  await page.goto('/');await page.evaluate(()=>{store.loadExample({topics:[],units:[],relations:[],chatterMessageIds:['m1']},[{id:'m1',speaker:'甲',text:'收到'}]);selected=null;go('analysis');});await expect(page.locator('#content')).toContainText('未发现明确的观点交锋');
});
test('U05 损坏图片不应中止其他图片的预处理与识别',async({page})=>{
  await page.goto('/harness.html'); await page.waitForFunction(()=>window.testStore);
  const result=await page.evaluate(async()=>{const canvas=document.createElement('canvas');canvas.width=20;canvas.height=20;const blob=await new Promise(r=>canvas.toBlob(r));let error='';try{await testStore.recognizeImages([new File(['broken'],'bad.png',{type:'image/png'}),new File([blob],'good.png',{type:'image/png'})]);}catch(e){error=e.message;}return {messages:testStore.messages.length,error};}); expect(result.messages).toBeGreaterThan(0);expect(result.error).toContain('1 张');
});
