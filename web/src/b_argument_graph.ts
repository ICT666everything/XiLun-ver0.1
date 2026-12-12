/**
 * B 模块：论证图数据与规则层
 *
 * 这是一个不依赖 UI 框架的 TypeScript 实现。页面层只需要读取
 * ArgumentGraphStore 的只读字段，并调用它公开的方法。
 */

import { BUILTIN_EXAMPLES } from './examples.js';

export type UnitType = 'claim' | 'evidence' | 'assumption' | 'rebuttal';
export type RelationType = 'support' | 'attack' | 'undermine';
export type ClaimState = 'solid' | 'doubtful' | 'premise_doubtful' | 'refuted';

export interface Message {
  id: string;
  speaker: string;
  text: string;
  imageIndex?: number;
}

export interface Topic {
  id: string;
  title: string;
}

export interface Unit {
  id: string;
  topicId: string;
  type: UnitType;
  text: string;
  speaker: string | null;
  messageIds: string[];
  origin: 'ai' | 'user';
  inferred: boolean;
  confirmed: boolean;
}

export interface Relation {
  id: string;
  from: string;
  to: string;
  type: RelationType;
}

export interface Analysis {
  topics: Topic[];
  units: Unit[];
  relations: Relation[];
  chatterMessageIds: string[];
}

export interface Reason {
  text: string;
  unitIds: string[];
  messageIds: string[];
}

export interface Judgment {
  unitId: string;
  state?: ClaimState;
  effective?: boolean;
  strong?: boolean;
  attacked?: boolean;
  reasons: Reason[];
}

export interface ReportData {
  topic: Topic;
  counts: Record<ClaimState, number>;
  disputes: {
    conclusion: DisputeItem[];
    evidence: DisputeItem[];
    premise: DisputeItem[];
  };
  consensus: Unit[];
  todo: {
    unconfirmed: Unit[];
    unanswered: Unit[];
  };
}

export interface DisputeItem {
  rebuttal: Unit;
  target: Unit;
}

export interface AddUnitInput {
  type: UnitType;
  text: string;
  speaker?: string | null;
  messageIds?: string[];
}

export interface AddRelationResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export interface UpdateUnitResult {
  removedRelationIds: string[];
}

export interface UnitDetail {
  unit: Unit;
  messages: Message[];
  judgment: Judgment;
  incoming: Relation[];
  outgoing: Relation[];
}

export interface AnalysisApi {
  recognize(segments: string[], signal?: AbortSignal): Promise<Array<{ speaker: string; text: string }>>;
  analyze(messages: Array<Pick<Message, 'id' | 'speaker' | 'text'>>, signal?: AbortSignal): Promise<Analysis>;
}

export const EMPTY_COUNTS = (): Record<ClaimState, number> => ({
  solid: 0,
  doubtful: 0,
  premise_doubtful: 0,
  refuted: 0,
});

const UNIT_TYPES: UnitType[] = ['claim', 'evidence', 'assumption', 'rebuttal'];
const RELATION_TYPES: RelationType[] = ['support', 'attack', 'undermine'];
const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);

function has<T>(items: T[], value: T): boolean {
  return items.includes(value);
}

/** 返回指定两类节点之间允许的边类型。 */
export function allowedRelationTypes(from: Unit, to: Unit): RelationType[] {
  if (from.id === to.id || from.topicId !== to.topicId) return [];
  if (from.type === 'rebuttal' && (to.type === 'claim' || to.type === 'rebuttal')) return ['attack'];
  if (from.type === 'rebuttal' && (to.type === 'evidence' || to.type === 'assumption')) return ['undermine'];
  if ((from.type === 'evidence' || from.type === 'assumption' || from.type === 'claim') &&
      (to.type === 'claim' || to.type === 'rebuttal')) return ['support'];
  return [];
}

function relationIsValid(relation: Relation, byId: Map<string, Unit>): boolean {
  const from = byId.get(relation.from);
  const to = byId.get(relation.to);
  return !!from && !!to && has(RELATION_TYPES, relation.type) &&
    allowedRelationTypes(from, to).includes(relation.type);
}

function cloneAnalysis(value: Analysis): Analysis {
  return JSON.parse(JSON.stringify(value)) as Analysis;
}

/**
 * 对 A 的返回值做第二次校验。遇到重复 id、孤立引用、非法关系时丢弃条目，
 * 不让一个模型输出错误破坏整个前端状态。
 */
export function sanitizeAnalysis(raw: unknown, messages: Message[]): Analysis {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<Analysis>;
  const topics: Topic[] = [];
  const topicIds = new Set<string>();
  for (const item of Array.isArray(input.topics) ? input.topics : []) {
    if (!item || !validId(item.id) || typeof item.title !== 'string' || topicIds.has(item.id)) continue;
    topicIds.add(item.id);
    topics.push({ id: item.id, title: item.title });
  }
  const messageIds = new Set(messages.map((m) => m.id));
  const units: Unit[] = [];
  const unitIds = new Set<string>();
  for (const item of Array.isArray(input.units) ? input.units : []) {
    if (!item || !validId(item.id) || unitIds.has(item.id) ||
        !topicIds.has(item.topicId) || !has(UNIT_TYPES, item.type) || typeof item.text !== 'string') continue;
    const messageRefs = Array.isArray(item.messageIds)
      ? item.messageIds.filter((id): id is string => typeof id === 'string' && messageIds.has(id))
      : [];
    // 手动节点和隐含假设可以没有原话；AI 抽取的其他节点必须可溯源。
    if (item.origin !== 'user' && item.type !== 'assumption' && !messageRefs.length) continue;
    const inferred = item.type === 'assumption' && item.inferred === true;
    units.push({
      id: item.id,
      topicId: item.topicId,
      type: item.type,
      text: item.text,
      speaker: typeof item.speaker === 'string' ? item.speaker : null,
      messageIds: [...new Set(messageRefs)],
      origin: item.origin === 'user' ? 'user' : 'ai',
      inferred,
      confirmed: inferred ? item.confirmed === true : true,
    });
    unitIds.add(item.id);
  }
  const byId = new Map(units.map((u) => [u.id, u]));
  const relations: Relation[] = [];
  const relationIds = new Set<string>();
  const endpointPairs = new Set<string>();
  for (const item of Array.isArray(input.relations) ? input.relations : []) {
    if (!item || !validId(item.id) || relationIds.has(item.id) || !has(RELATION_TYPES, item.type)) continue;
    const pair = `${item.from}\u0000${item.to}`;
    if (endpointPairs.has(pair)) continue;
    const relation = { id: item.id, from: item.from, to: item.to, type: item.type } as Relation;
    if (!relationIsValid(relation, byId)) continue;
    relationIds.add(relation.id);
    endpointPairs.add(pair);
    relations.push(relation);
  }
  const chatterMessageIds = Array.isArray(input.chatterMessageIds)
    ? [...new Set(input.chatterMessageIds.filter((id): id is string => typeof id === 'string' && messageIds.has(id)))]
    : [];
  return { topics, units, relations, chatterMessageIds };
}

/** HTTP 客户端。后端只需实现文档中约定的两个 POST 接口。 */
export class ApiError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = 'ApiError'; }
}

export interface ClientModelConfig {
  apiKey: string;
  visionModel: string;
  textModel: string;
}

export function createAnalysisApi(
  baseUrl = '',
  timeouts = { recognize: 60000, analyze: 120000 },
  getClientModelConfig?: () => ClientModelConfig | null,
): AnalysisApi {
  async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, path.endsWith('recognize') ? timeouts.recognize : timeouts.analyze);
    try {
    const modelConfig = getClientModelConfig?.();
    if (getClientModelConfig && !modelConfig) {
      throw new ApiError('MODEL_CONFIG_REQUIRED', '正式分析需要先填写自己的 API Key 和模型名；也可以继续体验内置演示。');
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (modelConfig) {
      headers['X-Model-API-Key'] = modelConfig.apiKey;
      headers['X-Vision-Model'] = modelConfig.visionModel;
      headers['X-Text-Model'] = modelConfig.textModel;
    }
    const response = await fetch(baseUrl.replace(/\/$/, '') + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => { throw new ApiError('MODEL_BAD_OUTPUT', '服务返回的内容不是有效 JSON，请重试'); });
    if (!response.ok) {
      const error = payload?.error;
      throw new ApiError(error?.code || 'UPSTREAM_ERROR', error?.message || '请求失败（' + response.status + '）');
    }
    return payload as T;
    } catch (error) {
      if (controller.signal.aborted) throw new ApiError('MODEL_TIMEOUT', signal?.aborted ? '请求已取消' : '服务响应超时，请重试');
      if (error instanceof ApiError) throw error;
      throw new ApiError('UPSTREAM_ERROR', '网络连接失败，请检查服务地址或稍后重试');
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
  return {
    recognize: async (segments, signal) => {
      const payload = await post<{ messages: Array<{ speaker: string; text: string }> }>(
        '/api/recognize', { segments }, signal);
      if (!payload || !Array.isArray(payload.messages)) throw new ApiError('MODEL_BAD_OUTPUT', '识别结果缺少 messages 数组，请重试');
      return payload.messages;
    },
    analyze: async (messages, signal) => {
      const payload = await post<Analysis>('/api/analyze', { messages }, signal);
      if (!payload || !['topics', 'units', 'relations', 'chatterMessageIds'].every((key) => Array.isArray(payload[key as keyof Analysis]))) {
        throw new ApiError('MODEL_BAD_OUTPUT', '分析结果缺少必要数组，请重试');
      }
      return payload;
    },
  };
}

export interface StoreOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  storageKey?: string;
}

function frozenCopy<T>(value: T): T {
  const copy = JSON.parse(JSON.stringify(value)) as T;
  const freeze = (item: unknown): void => {
    if (!item || typeof item !== 'object') return;
    Object.values(item).forEach(freeze);
    Object.freeze(item);
  };
  freeze(copy);
  return copy;
}

export class RecognitionError extends Error {
  readonly code = 'PARTIAL_RECOGNITION';
  constructor(
    public readonly failedIndices: number[],
    preservedResults: boolean,
    details: string[],
  ) {
    const summary = failedIndices.length + ' 张图片识别失败' + (preservedResults ? '，已保留成功结果' : '');
    super(details.length ? summary + '。' + details.join('；') : summary);
  }
}

export class ArgumentGraphStore {
  private _messages: Message[] = [];
  private _analysis: Analysis | null = null;
  private _currentTopicId = '';
  private _judgments = new Map<string, Judgment>();
  private _counts: Record<ClaimState, number> = EMPTY_COUNTS();
  private _speakers: string[] = [];
  private storage: StoreOptions['storage'];
  private storageKey: string;
  private listeners = new Set<() => void>();
  private revision = 0;
  private recognitionRows: Array<Array<{ speaker: string; text: string }> | null> = [];
  private recognitionSegments: string[][] = [];
  private recognitionFiles: File[] | null = null;
  private failedImages: number[] = [];
  storageError = '';

  get messages(): ReadonlyArray<Readonly<Message>> { return frozenCopy(this._messages); }
  get analysis(): Analysis | null { return frozenCopy(this._analysis); }
  get currentTopicId(): string { return this._currentTopicId; }
  get judgments(): Map<string, Judgment> { return new Map([...this._judgments].map(([id, value]) => [id, frozenCopy(value)])); }
  get counts(): Readonly<Record<ClaimState, number>> { return frozenCopy(this._counts); }
  get speakers(): readonly string[] { return frozenCopy(this._speakers); }
  get failedImageIndices(): readonly number[] { return [...this.failedImages]; }

  constructor(private readonly api?: AnalysisApi, options: StoreOptions = {}) {
    this.storageKey = options.storageKey || 'argument-graph-session-v1';
    try { this.storage = options.storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : options.storage; }
    catch { this.storage = null; this.storageError = '浏览器无法访问本地存储'; }
    this.restore();
  }

  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }

  private publish(): void {
    try {
      this.storage?.setItem(this.storageKey, JSON.stringify({ version: 1, messages: this._messages, analysis: this._analysis, currentTopicId: this._currentTopicId }));
      if (this.storage) this.storageError = '';
    } catch { this.storageError = '本地保存失败，可能是浏览器存储空间不足；当前页面仍可使用'; }
    this.listeners.forEach((listener) => listener());
  }

  private restore(): void {
    try {
      const saved = this.storage?.getItem(this.storageKey);
      if (!saved) return;
      const value = JSON.parse(saved);
      if (value.version !== 1 || !Array.isArray(value.messages)) throw new Error('格式错误');
      const ids = new Set<string>();
      this._messages = value.messages.filter((m: Message) => m && typeof m.id === 'string' && !ids.has(m.id) && typeof m.speaker === 'string' && typeof m.text === 'string' && !!ids.add(m.id));
      this._analysis = value.analysis ? sanitizeAnalysis(value.analysis, this._messages) : null;
      this._currentTopicId = typeof value.currentTopicId === 'string' ? value.currentTopicId : '';
      this.refreshSpeakers(); this.refresh();
    } catch { this.storageError = '已保存的数据损坏，已忽略；可重新导入或打开示例'; }
  }

  private refreshSpeakers(): void {
    this._speakers = [...new Set(this._messages.map((m) => m.speaker).filter(Boolean))];
  }

  private refresh(): void {
    if (!this._analysis) {
      this._judgments = new Map();
      this._counts = EMPTY_COUNTS();
      this.publish();
      return;
    }
    this._analysis = sanitizeAnalysis(this._analysis, this._messages);
    if (!this._analysis.topics.some((t) => t.id === this._currentTopicId)) {
      this._currentTopicId = this._analysis.topics[0]?.id || '';
    }
    this._judgments = computeJudgments(this._analysis);
    const counts = EMPTY_COUNTS();
    for (const unit of this.topicUnits()) {
      if (unit.type === 'claim') {
        const state = this._judgments.get(unit.id)?.state;
        if (state) counts[state] += 1;
      }
    }
    this._counts = counts;
    this.publish();
  }

  private topicUnits(): Unit[] {
    return this._analysis?.units.filter((u) => u.topicId === this._currentTopicId) || [];
  }

  importText(text: string): void {
    this.revision += 1;
    const messages: Message[] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const match = line.match(/^([^:：]{1,40})\s*[:：]\s*(.+)$/);
      const speaker = match?.[1]?.trim() || '未知';
      const content = match?.[2]?.trim() || line;
      if (content) messages.push({ id: `m${messages.length + 1}`, speaker, text: content });
    }
    this._messages = messages;
    this._analysis = null;
    this._currentTopicId = '';
    this.refreshSpeakers();
    this.refresh();
  }

  setMessages(messages: Message[]): void {
    this.revision += 1;
    const ids = new Set<string>();
    this._messages = messages.map((m) => {
      const id = validId(m.id) && !ids.has(m.id) ? m.id : nextId('m', [...ids, ...messages.map(item=>item.id)]);
      ids.add(id);
      return { ...m, id };
    });
    this._analysis = null;
    this._currentTopicId = '';
    this.refreshSpeakers();
    this.refresh();
  }

  updateMessage(id: string, patch: { speaker?: string; text?: string }): void {
    const message = this._messages.find((m) => m.id === id);
    if (!message) return;
    if (patch.speaker !== undefined) message.speaker = patch.speaker.trim() || '未知';
    if (patch.text !== undefined) message.text = patch.text;
    this.refreshSpeakers();
    this.revision += 1;
    this.refresh();
  }

  deleteMessage(id: string): void {
    this.revision += 1;
    this._messages = this._messages.filter((m) => m.id !== id);
    if (this._analysis) {
      for (const unit of this._analysis.units) unit.messageIds = unit.messageIds.filter((x) => x !== id);
      this._analysis.chatterMessageIds = this._analysis.chatterMessageIds.filter((x) => x !== id);
      this.refresh();
    }
    this.refreshSpeakers();
    if (!this._analysis) this.refresh();
  }

  renameSpeaker(oldName: string, newName: string): void {
    const name = newName.trim();
    if (!name) return;
    for (const message of this._messages) if (message.speaker === oldName) message.speaker = name;
    if (this._analysis) for (const unit of this._analysis.units) if (unit.speaker === oldName) unit.speaker = name;
    this.refreshSpeakers();
    this.revision += 1;
    this.refresh();
  }

  async recognizeSegments(segmentsByImage: string[][], onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
    if (!this.api) throw new Error('未配置识别接口客户端');
    if (segmentsByImage.length > 20) throw new ApiError('TOO_LARGE', '一次最多导入 20 张图片');
    this.recognitionFiles = null;
    this.recognitionSegments = segmentsByImage.map((segments) => [...segments]);
    this.recognitionRows = Array(segmentsByImage.length).fill(null);
    this.failedImages = [];
    this.setMessages([]);
    await this.recognizeBatch(segmentsByImage.map((_, i) => i), onProgress);
  }

  private async recognizeBatch(indices: number[], onProgress: (done: number, total: number) => void): Promise<void> {
    const ticket = this.revision;
    let nextIndex = 0;
    let completed = 0;
    const failures = new Map<number, string>();
    const worker = async () => {
      while (true) {
        const slot = nextIndex++;
        if (slot >= indices.length || ticket !== this.revision) return;
        const index = indices[slot];
        try {
          if (this.recognitionFiles && !this.recognitionSegments[index]?.length) {
            this.recognitionSegments[index] = await prepareImageSegments(this.recognitionFiles[index]);
          }
          const segments = this.recognitionSegments[index];
          if (!segments?.length) throw new Error('图片没有可识别内容');
          const rows = await this.api!.recognize(segments);
          if (!Array.isArray(rows)) throw new Error('识别结果格式错误');
          if (ticket !== this.revision) return;
          this.recognitionRows[index] = rows.filter((row) => row && typeof row.text === 'string' && row.text.trim()).map((row) => ({
            speaker: typeof row.speaker === 'string' && row.speaker.trim() ? row.speaker.trim() : '未知', text: row.text.trim(),
          }));
        } catch (error) {
          if (ticket === this.revision) {
            failures.set(index, error instanceof Error ? error.message : '识别请求失败');
          }
        }
        completed += 1;
        onProgress(completed, indices.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, indices.length) }, () => worker()));
    if (ticket !== this.revision) throw new ApiError('CANCELLED', '讨论已切换，已忽略上一轮识别结果');
    const result: Message[] = [];
    const key = (row: { speaker: string; text: string }) => row.speaker + '\u0000' + row.text.replace(/\s+/g, '');
    this.recognitionRows.forEach((rows, imageIndex) => {
      const previous = this.recognitionRows[imageIndex - 1];
      let overlap = 0;
      if (rows && previous) {
        for (let length = Math.min(rows.length, previous.length); length > 0; length--) {
          if (rows.slice(0, length).every((row, i) => key(row) === key(previous[previous.length - length + i]))) { overlap = length; break; }
        }
      }
      for (const row of rows?.slice(overlap) || []) {
        result.push({ id: 'm' + (result.length + 1), ...row, imageIndex });
      }
    });
    this.failedImages = [...failures.keys()].sort((a, b) => a - b);
    this.setMessages(result);
    if (this.failedImages.length) {
      const details = [...new Set(this.failedImages.map(index => failures.get(index) ?? '识别请求失败'))];
      throw new RecognitionError([...this.failedImages], result.length > 0, details);
    }
  }

  /**
   * 浏览器入口：读取图片、按宽度压缩，并把长图切成多个可识别片段。
   * Canvas 只负责预处理，不参与任何论证判断。
   */
  async recognizeImages(files: File[], onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
    if (!this.api) throw new Error('未配置识别接口客户端');
    if (files.length > 20) throw new ApiError('TOO_LARGE', '一次最多导入 20 张图片');
    this.recognitionFiles = [...files];
    this.recognitionSegments = files.map(() => []);
    this.recognitionRows = files.map(() => null);
    this.failedImages = [];
    this.setMessages([]);
    await this.recognizeBatch(files.map((_, i) => i), onProgress);
  }

  async retryFailedImages(onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
    if (!this.failedImages.length) return;
    await this.recognizeBatch([...this.failedImages], onProgress);
  }

  async runAnalysis(): Promise<void> {
    if (!this.api) throw new Error('未配置分析接口客户端');
    if (this._messages.length > 200) throw new Error('消息超过 200 条，请先删减');
    const ticket = this.revision;
    const raw = await this.api.analyze(this._messages.map(({ id, speaker, text }) => ({ id, speaker, text })));
    if (ticket !== this.revision) throw new ApiError('CANCELLED', '讨论已切换，已忽略上一轮分析结果');
    this._analysis = sanitizeAnalysis(raw, this._messages);
    this._currentTopicId = this._analysis.topics
      .slice().sort((a, b) => this._analysis!.units.filter((u) => u.topicId === b.id).length - this._analysis!.units.filter((u) => u.topicId === a.id).length)[0]?.id || '';
    this.refresh();
  }

  loadExample(exampleId: string): void;
  loadExample(example: Analysis, messages: readonly Message[]): void;
  loadExample(input: string | Analysis, sourceMessages?: readonly Message[]): void {
    const entry = typeof input === 'string' ? BUILTIN_EXAMPLES.find((item) => item.id === input) : null;
    if (typeof input === 'string' && !entry) throw new Error('示例不存在，请从首页选择');
    const example = entry?.analysis || input as Analysis;
    const messages = entry?.messages || sourceMessages;
    if (!messages) throw new Error('示例缺少原始消息');
    this.revision += 1;
    this._messages = messages.map((m) => ({ ...m }));
    this._analysis = sanitizeAnalysis(cloneAnalysis(example), this._messages);
    this._currentTopicId = this._analysis.topics.slice().sort((a,b) => this._analysis!.units.filter(u=>u.topicId===b.id).length - this._analysis!.units.filter(u=>u.topicId===a.id).length)[0]?.id || '';
    this.refreshSpeakers();
    this.refresh();
  }

  setTopic(topicId: string): void {
    if (this._analysis?.topics.some((topic) => topic.id === topicId)) {
      this._currentTopicId = topicId;
      this.refresh();
    }
  }

  updateUnit(id: string, patch: { type?: UnitType; text?: string }): UpdateUnitResult {
    if (!this._analysis) return { removedRelationIds: [] };
    const unit = this._analysis.units.find((u) => u.id === id);
    if (!unit) return { removedRelationIds: [] };
    if (patch.type && has(UNIT_TYPES, patch.type)) unit.type = patch.type;
    if (patch.text !== undefined) unit.text = patch.text;
    const byId = new Map(this._analysis.units.map((u) => [u.id, u]));
    const removed = this._analysis.relations.filter((r) => !relationIsValid(r, byId)).map((r) => r.id);
    this._analysis.relations = this._analysis.relations.filter((r) => !removed.includes(r.id));
    this.refresh();
    return { removedRelationIds: removed };
  }

  deleteUnit(id: string): UpdateUnitResult {
    if (!this._analysis) return { removedRelationIds: [] };
    const removedRelationIds = this._analysis.relations.filter((r) => r.from === id || r.to === id).map((r) => r.id);
    this._analysis.units = this._analysis.units.filter((u) => u.id !== id);
    this._analysis.relations = this._analysis.relations.filter((r) => r.from !== id && r.to !== id);
    this.refresh();
    return { removedRelationIds };
  }

  addUnit(input: AddUnitInput, link?: { to: string; type: RelationType }): AddRelationResult {
    if (!this._analysis || !this._currentTopicId || !has(UNIT_TYPES, input.type) || !input.text.trim()) {
      return { ok: false, error: '当前没有可用议题或单元内容为空' };
    }
    const id = nextId('u', this._analysis.units.map((u) => u.id));
    const unit: Unit = {
      id, topicId: this._currentTopicId, type: input.type, text: input.text.trim(),
      speaker: input.speaker ?? null, messageIds: input.messageIds || [], origin: 'user', inferred: false, confirmed: true,
    };
    this._analysis.units.push(unit);
    this.refresh();
    if (link) {
      const result = this.addRelation(id, link.to, link.type);
      if (!result.ok) this._analysis.units = this._analysis.units.filter((u) => u.id !== id);
      this.refresh();
      return result.ok ? { ok: true, id } : result;
    }
    return { ok: true, id };
  }

  addRelation(from: string, to: string, type: RelationType): AddRelationResult {
    if (!this._analysis) return { ok: false, error: '尚未加载分析结果' };
    const source = this._analysis.units.find((u) => u.id === from);
    const target = this._analysis.units.find((u) => u.id === to);
    if (!source || !target) return { ok: false, error: '节点不存在' };
    if (!has(RELATION_TYPES, type) || !allowedRelationTypes(source, target).includes(type)) return { ok: false, error: '该节点类型不允许使用此关系' };
    if (this._analysis.relations.some((r) => r.from === from && r.to === to)) return { ok: false, error: '同一对节点之间只能有一条关系' };
    const id = nextId('r', this._analysis.relations.map((r) => r.id));
    this._analysis.relations.push({ id, from, to, type });
    this.refresh();
    return { ok: true, id };
  }

  updateRelation(id: string, type: RelationType): AddRelationResult {
    if (!this._analysis) return { ok: false, error: '尚未加载分析结果' };
    const relation = this._analysis.relations.find((r) => r.id === id);
    if (!relation) return { ok: false, error: '关系不存在' };
    const source = this._analysis.units.find((u) => u.id === relation.from)!;
    const target = this._analysis.units.find((u) => u.id === relation.to)!;
    if (!allowedRelationTypes(source, target).includes(type)) return { ok: false, error: '该节点类型不允许使用此关系' };
    relation.type = type;
    this.refresh();
    return { ok: true, id };
  }

  deleteRelation(id: string): void {
    if (!this._analysis) return;
    this._analysis.relations = this._analysis.relations.filter((r) => r.id !== id);
    this.refresh();
  }

  confirmAssumption(id: string): void {
    const unit = this._analysis?.units.find((u) => u.id === id);
    if (unit?.type === 'assumption' && unit.inferred) { unit.confirmed = true; this.refresh(); }
  }

  rejectAssumption(id: string): void {
    const unit = this._analysis?.units.find((u) => u.id === id);
    if (unit?.type === 'assumption' && unit.inferred) this.deleteUnit(id);
  }

  getUnitDetail(id: string): UnitDetail | null {
    if (!this._analysis) return null;
    const unit = this._analysis.units.find((u) => u.id === id);
    if (!unit) return null;
    const messages = this._messages.filter((m) => unit.messageIds.includes(m.id));
    return frozenCopy({
      unit, messages, judgment: this._judgments.get(id) || { unitId: id, reasons: [] },
      incoming: this._analysis.relations.filter((r) => r.to === id),
      outgoing: this._analysis.relations.filter((r) => r.from === id),
    });
  }

  getImpacted(id: string): string[] {
    if (!this._analysis) return [];
    const impacted = new Set<string>();
    const queue = [id];
    const seen = new Set<string>();
    while (queue.length) {
      const current = queue.shift()!;
      if (seen.has(current)) continue;
      seen.add(current);
      for (const relation of this._analysis.relations.filter((r) => r.from === current && r.type === 'support')) {
        const target = this._analysis.units.find((u) => u.id === relation.to);
        if (!target) continue;
        if (target.type === 'claim') impacted.add(target.id);
        queue.push(target.id);
      }
    }
    return [...impacted];
  }

  allowedRelationTypes(from: string, to: string): RelationType[] {
    const source = this._analysis?.units.find((u) => u.id === from);
    const target = this._analysis?.units.find((u) => u.id === to);
    return source && target ? allowedRelationTypes(source, target) : [];
  }

  buildReport(): ReportData | null {
    if (!this._analysis) return null;
    const topic = this._analysis.topics.find((t) => t.id === this._currentTopicId);
    if (!topic) return null;
    const units = this.topicUnits();
    const byId = new Map(units.map((u) => [u.id, u]));
    const disputes = { conclusion: [] as DisputeItem[], evidence: [] as DisputeItem[], premise: [] as DisputeItem[] };
    for (const relation of this._analysis.relations.filter((r) => r.type !== 'support')) {
      const rebuttal = byId.get(relation.from);
      const target = byId.get(relation.to);
      if (!rebuttal || !target || this._judgments.get(rebuttal.id)?.effective !== true) continue;
      if (relation.type === 'attack' && target.type === 'claim') disputes.conclusion.push({ rebuttal, target });
      if (relation.type === 'undermine' && target.type === 'evidence') disputes.evidence.push({ rebuttal, target });
      if (relation.type === 'undermine' && target.type === 'assumption') disputes.premise.push({ rebuttal, target });
    }
    const unanswered = units.filter((u) => u.type === 'rebuttal' && this._judgments.get(u.id)?.effective === true &&
      !this._analysis!.relations.some((r) => r.type === 'attack' && r.to === u.id));
    return frozenCopy({
      topic, counts: { ...this._counts }, disputes,
      consensus: units.filter((u) => u.type === 'claim' && this._judgments.get(u.id)?.state === 'solid'),
      todo: {
        unconfirmed: units.filter((u) => u.type === 'assumption' && u.inferred && !u.confirmed),
        unanswered,
      },
    });
  }
}

function nextId(prefix: string, ids: string[]): string {
  const used = new Set(ids);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

async function prepareImageSegments(file: File): Promise<string[]> {
  const source = await readAsDataUrl(file);
  const image = await loadImage(source);
  const scale = Math.min(1, 1280 / image.naturalWidth);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const segmentHeight = 2200;
  const output: string[] = [];
  for (let top = 0; top < height; top += segmentHeight) {
    const currentHeight = Math.min(segmentHeight, height - top);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = currentHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器不支持 Canvas 图片预处理');
    context.drawImage(image, 0, top / scale, image.naturalWidth, currentHeight / scale, 0, 0, width, currentHeight);
    output.push(canvas.toDataURL('image/jpeg', 0.8));
  }
  return output;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片解码失败'));
    image.src = source;
  });
}

function messageIdsFor(unit: Unit, messages: Map<string, Message>): string[] {
  return unit.messageIds.filter((id) => messages.has(id));
}

function computeJudgments(analysis: Analysis): Map<string, Judgment> {
  const judgments = new Map<string, Judgment>();
  const byId = new Map(analysis.units.map((u) => [u.id, u]));
  const messages = new Map<string, Message>();
  // 仅用于理由中的原话 id；实际 Message 文本由 store 的 getUnitDetail 提供。
  for (const unit of analysis.units) for (const id of unit.messageIds) messages.set(id, { id, speaker: '', text: '' });
  const incoming = (id: string, type?: RelationType) => analysis.relations.filter((r) => r.to === id && (!type || r.type === type));

  // 反驳之间的 attack 环不应互相“凭空生效”。先找出环，再对剩余 DAG 做递归求值。
  const rebuttalIds = analysis.units.filter((u) => u.type === 'rebuttal').map((u) => u.id);
  const attackAdj = new Map<string, string[]>();
  for (const id of rebuttalIds) attackAdj.set(id, incoming(id, 'attack').map((r) => r.from).filter((x) => byId.get(x)?.type === 'rebuttal'));
  const cycleNodes = findCycleNodes(rebuttalIds, attackAdj);
  const supportAdj = new Map<string, string[]>();
  for (const unit of analysis.units) {
    supportAdj.set(unit.id, analysis.relations.filter((r) => r.from === unit.id && r.type === 'support').map((r) => r.to));
  }
  const supportCycleNodes = findCycleNodes(analysis.units.map((u) => u.id), supportAdj);
  const effectiveMemo = new Map<string, boolean>();
  const effectiveStack = new Set<string>();
  const effective = (id: string): boolean => {
    if (effectiveMemo.has(id)) return effectiveMemo.get(id)!;
    if (cycleNodes.has(id) || effectiveStack.has(id)) { effectiveMemo.set(id, false); return false; }
    effectiveStack.add(id);
    const blocked = (attackAdj.get(id) || []).some((attacker) => effective(attacker));
    effectiveStack.delete(id);
    const value = !blocked;
    effectiveMemo.set(id, value);
    return value;
  };

  const attacked = (id: string): boolean => incoming(id, 'undermine').some((r) => effective(r.from));
  const usable = (unit: Unit | undefined): boolean => !!unit && !(unit.type === 'assumption' && unit.inferred && !unit.confirmed);
  const strong = (id: string): boolean => incoming(id, 'support').some((r) => {
    const source = byId.get(r.from);
    return usable(source) && source!.type === 'evidence';
  });
  const reasonFor = (text: string, ids: string[]): Reason => ({ text, unitIds: ids, messageIds: ids.flatMap((x) => messageIdsFor(byId.get(x)!, messages)) });

  const stateMemo = new Map<string, ClaimState>();
  const stateStack = new Set<string>();
  const stateFor = (unit: Unit): ClaimState | undefined => {
    if (unit.type !== 'claim') return undefined;
    if (stateMemo.has(unit.id)) return stateMemo.get(unit.id);
    if (stateStack.has(unit.id)) {
      stateMemo.set(unit.id, 'doubtful');
      return 'doubtful';
    }
    stateStack.add(unit.id);
    const direct = incoming(unit.id, 'attack').filter((r) => effective(r.from));
    const strongDirect = direct.filter((r) => strong(r.from));
    const supports = incoming(unit.id, 'support').map((r) => byId.get(r.from)).filter((x): x is Unit => usable(x));
    const premiseProblems = supports.filter((source) => {
      if (source.type === 'claim') return stateFor(source) !== 'solid';
      return attacked(source.id);
    });
    const weakDirect = direct.filter((r) => !strong(r.from));
    let state: ClaimState;
    if (supportCycleNodes.has(unit.id)) state = 'doubtful';
    else if (strongDirect.length) state = 'refuted';
    else if (premiseProblems.length) state = 'premise_doubtful';
    else if (weakDirect.length || !supports.length) state = 'doubtful';
    else state = 'solid';
    stateStack.delete(unit.id);
    stateMemo.set(unit.id, state);
    return state;
  };

  for (const unit of analysis.units) {
    const judgment: Judgment = { unitId: unit.id, reasons: [] };
    if (unit.type === 'rebuttal') {
      judgment.effective = effective(unit.id);
      judgment.strong = strong(unit.id);
      if (!judgment.effective && !cycleNodes.has(unit.id)) {
        const blockers = (attackAdj.get(unit.id) || []).filter(effective);
        judgment.reasons.push(reasonFor('该反驳被生效反驳打回，因此不产生影响', [unit.id, ...blockers]));
      }
      if (cycleNodes.has(unit.id)) judgment.reasons.push(reasonFor('反驳关系存在循环，环上节点按规则暂不生效', [unit.id]));
    } else if (unit.type === 'evidence' || unit.type === 'assumption') {
      judgment.attacked = usable(unit) && attacked(unit.id);
      if (judgment.attacked) {
        const attacker = incoming(unit.id, 'undermine').find((r) => effective(r.from));
        if (attacker) judgment.reasons.push(reasonFor(`该${unit.type === 'evidence' ? '论据' : '假设'}被反驳『${byId.get(attacker.from)!.text}』`, [unit.id, attacker.from]));
      }
    } else {
      const direct = incoming(unit.id, 'attack').filter((r) => effective(r.from));
      const strongDirect = direct.filter((r) => strong(r.from));
      const supports = incoming(unit.id, 'support').map((r) => byId.get(r.from)).filter((x): x is Unit => usable(x));
      const premiseProblems = supports.filter((source) => {
        if (source.type === 'claim') return stateFor(source) !== 'solid';
        return attacked(source.id);
      });
      const weakDirect = direct.filter((r) => !strong(r.from));
      judgment.state = stateFor(unit);
      if (strongDirect.length) {
        const rebuttal = strongDirect[0].from;
        judgment.reasons.push(reasonFor('被有力反驳『' + byId.get(rebuttal)!.text + '』直接否定', [unit.id, rebuttal, ...incoming(rebuttal, 'support').map(r => r.from).filter(id => byId.get(id)?.type === 'evidence')]));
      } else if (premiseProblems.length) {
        const premise = premiseProblems[0];
        const attackers = incoming(premise.id).filter(r => r.type !== 'support' && effective(r.from)).map(r => r.from);
        judgment.reasons.push(reasonFor('它依赖的' + (premise.type === 'claim' ? '下级主张' : premise.type === 'assumption' ? '假设' : '论据') + '『' + premise.text + '』出了问题', [unit.id, premise.id, ...attackers]));
      } else if (weakDirect.length) {
        judgment.reasons.push(reasonFor(`受到无支撑的质疑『${byId.get(weakDirect[0].from)!.text}』`, [unit.id, weakDirect[0].from]));
      } else if (!supports.length) {
        judgment.reasons.push(reasonFor('没有任何支持依据', [unit.id]));
      } else {
        judgment.reasons.push(reasonFor('有支持依据，且未发现生效的攻击', [unit.id, ...supports.map((x) => x.id)]));
      }
      if (supportCycleNodes.has(unit.id)) judgment.reasons.push(reasonFor('支持关系存在循环，环上节点按规则暂判为存疑', [unit.id]));
    }
    judgments.set(unit.id, judgment);
  }
  return judgments;
}

function findCycleNodes(ids: string[], graph: Map<string, string[]>): Set<string> {
  const result = new Set<string>();
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const inStack = new Set<string>();
  let cursor = 0;
  const visit = (node: string) => {
    index.set(node, cursor); low.set(node, cursor); cursor += 1;
    stack.push(node); inStack.add(node);
    for (const next of graph.get(node) || []) {
      if (!index.has(next)) { visit(next); low.set(node, Math.min(low.get(node)!, low.get(next)!)); }
      else if (inStack.has(next)) low.set(node, Math.min(low.get(node)!, index.get(next)!));
    }
    if (low.get(node) === index.get(node)) {
      const component: string[] = [];
      let item = '';
      do { item = stack.pop()!; inStack.delete(item); component.push(item); } while (item !== node);
      if (component.length > 1 || (graph.get(node) || []).includes(node)) component.forEach((x) => result.add(x));
    }
  };
  ids.forEach((id) => { if (!index.has(id)) visit(id); });
  return result;
}

