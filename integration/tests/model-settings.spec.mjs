import { test } from '../../web/node_modules/@playwright/test/index.mjs';

test.use({ serviceWorkers: 'block' });

test('游客可以从演示切换至个人模型并清除 Key', async ({ page }) => {
  const requests = [];
  await page.route('**/api/**', async route => {
    requests.push({ url: route.request().url(), headers: route.request().headers() });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ topics: [], units: [], relations: [], chatterMessageIds: [] }),
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '首页', exact: true }).click();
  await page.getByRole('button', { name: '体验内置案例' }).waitFor();
  await page.getByRole('button', { name: '模型设置', exact: true }).click();
  await page.getByRole('button', { name: '返回演示' }).click();

  const enterText = async () => {
    await page.getByRole('button', { name: '导入讨论', exact: true }).click();
    await page.locator('#draft').fill('同学甲：我建议先做试运行\n同学乙：去年试运行发现登录权限有问题');
    await page.getByRole('button', { name: '下一步：核对消息' }).click();
  };
  await enterText();
  await page.getByRole('button', { name: '开始分析 →' }).click();
  await page.getByRole('heading', { name: '我的模型配置' }).waitFor();
  if (requests.length) throw new Error('缺少模型配置时不应发出模型请求');

  await page.locator('#myApiKey').fill('user-test-key');
  await page.locator('#myVisionModel').fill('user-vision');
  await page.locator('#myTextModel').fill('user-text');
  await page.getByRole('button', { name: '保存并启用正式功能' }).click();
  await enterText();
  await page.getByRole('button', { name: '开始分析 →' }).click();
  await page.getByRole('heading', { name: '论证分析' }).waitFor();

  if (requests.length !== 1) throw new Error(`预期一个分析请求，实际 ${requests.length}`);
  const headers = requests[0].headers;
  for (const [name, expected] of [
    ['x-model-api-key', 'user-test-key'],
    ['x-vision-model', 'user-vision'],
    ['x-text-model', 'user-text'],
  ]) if (headers[name] !== expected) throw new Error(`${name} 未按用户设置传递`);

  await page.getByRole('button', { name: '模型设置', exact: true }).click();
  await page.getByRole('button', { name: '清除我的 Key' }).click();
  if (await page.evaluate(() => sessionStorage.getItem('xilun.model-config.v1')) !== null) {
    throw new Error('清除后会话仍保留模型配置');
  }
});
