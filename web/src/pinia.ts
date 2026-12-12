import { computed, onScopeDispose, ref } from 'vue';
import { defineStore } from 'pinia';
import { ArgumentGraphStore, createAnalysisApi } from './b_argument_graph.js';

/** Vue 页面可直接使用此只读状态 + 方法适配器；当前原生 HTML 使用相同的纯核心。 */
export const useArgumentGraphStore = defineStore('argument-graph', () => {
  const core = new ArgumentGraphStore(createAnalysisApi(''));
  const revision = ref(0);
  const unsubscribe = core.subscribe(() => { revision.value += 1; });
  onScopeDispose(unsubscribe);
  const state = <T>(read: () => T) => computed(() => { revision.value; return read(); });
  return {
    messages: state(() => core.messages),
    analysis: state(() => core.analysis),
    currentTopicId: state(() => core.currentTopicId),
    judgments: state(() => core.judgments),
    counts: state(() => core.counts),
    speakers: state(() => core.speakers),
    importText: core.importText.bind(core),
    recognizeImages: core.recognizeImages.bind(core),
    retryFailedImages: core.retryFailedImages.bind(core),
    updateMessage: core.updateMessage.bind(core),
    deleteMessage: core.deleteMessage.bind(core),
    renameSpeaker: core.renameSpeaker.bind(core),
    runAnalysis: core.runAnalysis.bind(core),
    loadExample: core.loadExample.bind(core),
    setTopic: core.setTopic.bind(core),
    updateUnit: core.updateUnit.bind(core),
    deleteUnit: core.deleteUnit.bind(core),
    addUnit: core.addUnit.bind(core),
    addRelation: core.addRelation.bind(core),
    updateRelation: core.updateRelation.bind(core),
    deleteRelation: core.deleteRelation.bind(core),
    confirmAssumption: core.confirmAssumption.bind(core),
    rejectAssumption: core.rejectAssumption.bind(core),
    getUnitDetail: core.getUnitDetail.bind(core),
    getImpacted: core.getImpacted.bind(core),
    allowedRelationTypes: core.allowedRelationTypes.bind(core),
    buildReport: core.buildReport.bind(core),
  };
});
