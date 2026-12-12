import { defineConfig } from '../web/node_modules/@playwright/test/index.mjs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = '4174';
const baseURL = 'http://127.0.0.1:' + port;
export default defineConfig({
  testDir: root,
  testMatch: ['web/tests/*.spec.mjs', 'integration/tests/*.spec.mjs'],
  outputDir: root + 'test-results',
  timeout: 20000,
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: '.venv/bin/python run.py --mock --host 127.0.0.1 --port ' + port,
    cwd: root,
    url: baseURL + '/health',
    reuseExistingServer: false,
    timeout: 20000,
    env: { MOCK_DELAY: '0', ACCESS_TOKEN: '', PYTHONPATH: '' },
  },
});
