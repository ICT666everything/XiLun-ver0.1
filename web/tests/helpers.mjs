import { readFileSync } from 'node:fs';
import { ArgumentGraphStore } from '../dist/b_argument_graph.js';
export const fixture = JSON.parse(readFileSync(new URL('../fixtures/b_argument_graph_example.json', import.meta.url), 'utf8'));
export const unit = (id, type, extra={}) => ({ id, topicId:'t1', type, text:id, speaker:'成员A', messageIds:['m1'], origin:'ai', inferred:false, confirmed:true, ...extra });
export const edge = (id, from, to, type='support') => ({ id, from, to, type });
export function graph(units, relations=[], api) {
  const store = new ArgumentGraphStore(api);
  store.loadExample({ topics:[{ id:'t1', title:'测试议题' }], units, relations, chatterMessageIds:[] }, [{ id:'m1', speaker:'成员A', text:'合成测试消息' }]);
  return store;
}
export function exampleStore(api) { const store=new ArgumentGraphStore(api); store.loadExample(fixture.analysis,fixture.messages); return store; }

export async function setTestModelConfig(page) {
  await page.addInitScript(() => {
    sessionStorage.setItem('xilun.model-config.v1', JSON.stringify({
      apiKey: 'synthetic-test-key',
      visionModel: 'test-vision',
      textModel: 'test-text',
    }));
  });
}
