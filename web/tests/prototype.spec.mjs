import { test, expect } from '@playwright/test';
const entry='/交互原型.html';
test('原型离线示例、两种视图、确认假设与计数同步',async({page,context})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message)); await page.goto(entry);
  await expect(page.locator('#graph .node')).toHaveCount(4);
  await expect(page.locator('.stat .number')).toHaveText(['1','0','0','0']);
  await context.setOffline(true); await page.getByRole('button',{name:'状态视图',exact:true}).click();
  await page.getByRole('button',{name:'确认假设',exact:true}).click(); await expect(page.locator('.stat .number')).toHaveText(['0','0','1','0']);
  await page.screenshot({path:'results/prototype-confirmed.png',fullPage:true}); expect(errors).toEqual([]);
});
test('通过表单改类型自动删边，新增节点和关系可用',async({page})=>{
  await page.goto(entry); await page.locator('[data-id="u2"]').click(); await page.getByRole('button',{name:'编辑节点内容 / 类型',exact:true}).click();
  await page.locator('#editType').selectOption('rebuttal'); await page.getByRole('button',{name:'保存修改',exact:true}).click(); await expect(page.locator('#toast')).toContainText('移除 1 条');
  await expect(page.locator('#graph .edge')).toHaveCount(2);
  await page.getByRole('button',{name:'＋ 节点',exact:true}).click(); await page.locator('#newText').fill('合成新观点'); await page.getByRole('button',{name:'添加',exact:true}).click(); await expect(page.locator('#graph .node')).toHaveCount(5);
  await page.getByRole('button',{name:'＋ 关系',exact:true}).click(); await page.locator('#from').selectOption('u2'); await page.locator('#to').selectOption('u1'); await page.getByRole('button',{name:'添加关系',exact:true}).click(); await expect(page.locator('#graph .edge')).toHaveCount(3);
});
test('文本导入、未知发言人、批量改名与消息删除',async({page})=>{
  await page.goto(entry); await page.getByRole('button',{name:'导入讨论',exact:true}).click(); await page.locator('#draft').fill('甲：选择方案甲\n乙: 有数据\n没有名字'); await page.getByRole('button',{name:'下一步：核对消息',exact:true}).click();
  await expect(page.locator('.reviewrow')).toHaveCount(3); await expect(page.getByRole('textbox',{name:'发言人'}).last()).toHaveValue('未知');
  await page.getByRole('button',{name:'批量修改发言人',exact:true}).click(); await page.locator('#oldSpeaker').selectOption({label:'甲'}); await page.locator('#newSpeaker').fill('成员A'); await page.getByRole('button',{name:'确认',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'发言人'}).first()).toHaveValue('成员A'); await page.locator('.reviewrow').last().getByRole('button',{name:'删除',exact:true}).click(); await expect(page.locator('.reviewrow')).toHaveCount(2);
});
test('PNG 导出实际生成文件，报告可打印为 PDF',async({page})=>{
  await page.goto(entry); page.on('dialog',d=>d.accept());
  const download=page.waitForEvent('download'); await page.getByRole('button',{name:'导出 PNG',exact:true}).click(); const file=await download; expect(file.suggestedFilename()).toBe('论证图谱.png'); await file.saveAs('results/exported-graph.png');
  await page.getByRole('button',{name:'生成报告 →',exact:true}).click(); await expect(page.locator('.report')).toContainText('技术路线选择'); await expect(page.locator('.report')).toContainText('不代表观点在现实中的对错');
  await page.emulateMedia({media:'print'}); await page.pdf({path:'results/report-preview.pdf',format:'A4',printBackground:true});
});
test('50 节点原型视图可渲染和切换（合成数据，不证明布局质量）',async({page})=>{
  await page.goto(entry); await page.evaluate(()=>{const msg=store.messages[0];const units=Array.from({length:50},(_,i)=>({id:'u'+i,topicId:'t1',type:'claim',text:'合成主张'+i,speaker:msg.speaker,messageIds:[msg.id],origin:'user',inferred:false,confirmed:true}));store.loadExample({topics:[{id:'t1',title:'50节点'}],units,relations:[],chatterMessageIds:[]},[msg]);selected=null;render();});
  await expect(page.locator('#graph .node')).toHaveCount(50); await page.getByRole('button',{name:'状态视图',exact:true}).click(); await expect(page.locator('.stat .number')).toHaveText(['0','50','0','0']);
});
test('真实 TS 编译模块经本地 HTTP Mock 完成分析及确认',async({page})=>{
  await page.goto('/harness.html'); await page.locator('#load').click(); const request=page.waitForRequest(r=>r.url().endsWith('/api/analyze')); await page.locator('#analyze').click(); await request;
  await expect(page.locator('#output')).toContainText('Mock 分析完成'); expect(await page.evaluate(()=>testStore.counts.solid)).toBe(1); await page.locator('#confirm').click(); expect(await page.evaluate(()=>testStore.counts.premise_doubtful)).toBe(1);
});
test('TS 浏览器截图预处理：长图切段、宽度≤1280、JPEG、单次请求',async({page})=>{
  await page.goto('/harness.html'); await page.waitForFunction(()=>window.testStore);
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas'); c.width=2560;c.height=10000;c.getContext('2d').fillRect(0,0,c.width,c.height); const blob=await new Promise(r=>c.toBlob(r,'image/png')); let calls=0,segments=[];
    const oldFetch=window.fetch; window.fetch=async(url,options)=>{if(String(url).endsWith('/api/recognize')){calls++;segments=JSON.parse(options.body).segments;}return oldFetch(url,options);};
    try{await testStore.recognizeImages([new File([blob],'long.png',{type:'image/png'})]);}finally{window.fetch=oldFetch;}
    const dimensions=await Promise.all(segments.map(async src=>{const i=new Image();i.src=src;await i.decode();return [i.naturalWidth,i.naturalHeight,src.startsWith('data:image/jpeg;base64,')];})); return {calls,dimensions};
  });
  expect(result).toEqual({calls:1,dimensions:[[1280,2200,true],[1280,2200,true],[1280,600,true]]});
});
