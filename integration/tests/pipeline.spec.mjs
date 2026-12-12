import { setTestModelConfig } from '../../web/tests/helpers.mjs';
import { test, expect } from '../../web/node_modules/@playwright/test/index.mjs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

test('截图上传经过 AI 后端、B 编号、图谱、原话、议题、保存和导出', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await setTestModelConfig(page);
  await page.goto('/');
  await expect(page.locator('.topbar .pill')).toContainText('Mock');
  await page.getByRole('button', { name: '导入讨论', exact: true }).click();
  await page.locator('#fileInput').setInputFiles(fileURLToPath(new URL('../../demo/截图示例.png', import.meta.url)));
  const recognition = page.waitForResponse(response => response.url().endsWith('/api/recognize'));
  await page.getByRole('button', { name: '识别截图', exact: true }).click();
  expect((await recognition).status()).toBe(200);
  await expect(page.locator('.reviewrow')).toHaveCount(13);
  expect(await page.evaluate(() => store.messages.map(message => message.id))).toEqual(
    Array.from({ length: 13 }, (_, index) => 'm' + (index + 1))
  );
  const analysis = page.waitForResponse(response => response.url().endsWith('/api/analyze'));
  await page.getByRole('button', { name: '开始分析 →', exact: true }).click();
  expect((await analysis).status()).toBe(200);
  await expect(page.locator('#graph .node')).toHaveCount(10);
  expect(await page.evaluate(() => store.analysis.units.length)).toBe(14);
  await page.locator('[data-id="u1"]').click();
  await expect(page.locator('.quote').first()).toContainText('我觉得后端直接用去年那套 Flask');
  await page.locator('[data-id="u3"]').click();
  await page.getByRole('button', { name: '确认假设', exact: true }).click();
  expect(await page.evaluate(() => store.analysis.units.find(unit => unit.id === 'u3').confirmed)).toBe(true);
  await page.reload();
  expect(await page.evaluate(() => store.analysis.units.find(unit => unit.id === 'u3').confirmed)).toBe(true);
  await page.getByRole('tab', { name: '前端与分工', exact: true }).click();
  await expect(page.locator('#graph .node')).toHaveCount(4);
  await page.screenshot({ path: test.info().outputPath('integrated-app.png'), fullPage: true });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 PNG', exact: true }).click();
  await (await download).saveAs(test.info().outputPath('pipeline-graph.png'));
  await page.getByRole('button', { name: '生成报告 →', exact: true }).click();
  await expect(page.locator('.report')).toContainText('前端与分工');
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: test.info().outputPath('pipeline-report.pdf'), format: 'A4', printBackground: true });
  expect(errors).toEqual([]);
});

test('粘贴示例和自定义内容分别获得配套图谱和明确的 Mock 提示', async ({ page }) => {
  await setTestModelConfig(page);
  await page.goto('/');
  await page.getByRole('button', { name: '导入讨论', exact: true }).click();
  await page.getByRole('button', { name: '填入示例文字', exact: true }).click();
  await page.getByRole('button', { name: '下一步：核对消息', exact: true }).click();
  await page.getByRole('button', { name: '开始分析 →', exact: true }).click();
  await expect(page.locator('#graph .node')).toHaveCount(4);

  await page.getByRole('button', { name: '导入讨论', exact: true }).click();
  const text = await readFile(new URL('../../demo/示例讨论.txt', import.meta.url), 'utf8');
  await page.locator('#draft').fill(text);
  await page.getByRole('button', { name: '下一步：核对消息', exact: true }).click();
  await page.getByRole('button', { name: '开始分析 →', exact: true }).click();
  await expect(page.locator('#graph .node')).toHaveCount(10);

  await page.getByRole('button', { name: '导入讨论', exact: true }).click();
  await page.locator('#draft').fill('甲：早上好');
  await page.getByRole('button', { name: '下一步：核对消息', exact: true }).click();
  await page.getByRole('button', { name: '开始分析 →', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Mock 固定案例');
});
