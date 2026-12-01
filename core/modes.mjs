import {editorialFacts} from './editorial.mjs';
import {DIFFICULTY_LEVELS, applyDifficulty} from './difficulty.mjs';
export {DIFFICULTY_LEVELS};

export const GAME_MODES = Object.freeze({
 standard: Object.freeze({
  id: 'standard',
  label: '標準時事版（12 題）',
  shortLabel: '標準 12 題',
  description: '時事與延伸 10 題＋成語 2 題（8×8～10×10），經典報刊規格。',
  mix: Object.freeze({news: 10, idiom: 2}),
  sizes: Object.freeze([8, 9, 10]),
  preserveEditorial: true
 }),
 mini: Object.freeze({
  id: 'mini',
  label: '每日快閃 Mini（6 題）',
  shortLabel: '快閃 6 題',
  description: '時事與延伸 5 題＋成語 1 題（8×8 緊湊小盤），適合手機 3 分鐘輕鬆闖關。',
  mix: Object.freeze({news: 5, idiom: 1}),
  sizes: Object.freeze([8, 9]),
  preserveEditorial: true
 }),
 challenge: Object.freeze({
  id: 'challenge',
  label: '週末滿載大盤（14 題）',
  shortLabel: '挑戰 14 題',
  description: '時事與延伸 12 題＋成語 2 題（9×9～10×10），高密度縱橫交叉挑戰。',
  mix: Object.freeze({news: 12, idiom: 2}),
  sizes: Object.freeze([9, 10]),
  preserveEditorial: true
 }),
 idiom: Object.freeze({
  id: 'idiom',
  label: '成語博學專場（12 題）',
  shortLabel: '成語專場',
  description: '成語 6 題＋時事延伸 6 題（9×9～10×10），發揮百詞成語庫縱橫接龍樂趣。',
  mix: Object.freeze({news: 6, idiom: 6}),
  sizes: Object.freeze([9, 10]),
  preserveEditorial: false
 }),
 focus: Object.freeze({
  id: 'focus',
  label: '主題焦點專場（10 題）',
  shortLabel: '主題專場',
  description: '針對指定興趣領域集中篩選時事與延伸題 8 題＋成語 2 題。',
  mix: Object.freeze({news: 8, idiom: 2}),
  sizes: Object.freeze([8, 9, 10]),
  preserveEditorial: false
 })
});

export const GAME_TOPICS = Object.freeze({
 all: Object.freeze({id: 'all', label: '全領域綜合', domains: null, categories: null}),
 economy: Object.freeze({id: 'economy', label: '財經與金融市場', domains: ['economy'], categories: ['財經']}),
 technology: Object.freeze({id: 'technology', label: '科技、半導體與 AI', domains: ['technology'], categories: ['科技']}),
 world_politics: Object.freeze({id: 'world_politics', label: '國際外交與公共政策', domains: ['international', 'politics', 'geography'], categories: ['國際', '台灣']}),
 life_health: Object.freeze({id: 'life_health', label: '生活、醫療與環境永續', domains: ['society', 'health', 'environment'], categories: ['生活']}),
 sports_culture: Object.freeze({id: 'sports_culture', label: '體育競技與文化藝術', domains: ['sports', 'culture'], categories: ['體育', '文化']})
});

export function resolveGameConfig({mode = 'standard', topic = 'all', difficulty = 'hard'} = {}) {
 const modeSpec = GAME_MODES[mode];
 if (!modeSpec) throw Error('未知遊戲模式：' + mode);
 const topicSpec = GAME_TOPICS[topic];
 if (!topicSpec) throw Error('未知主題分類：' + topic);
 const difficultySpec = DIFFICULTY_LEVELS[difficulty];
 if (!difficultySpec) throw Error('未知難易度：' + difficulty);
 return {modeSpec, topicSpec, difficultySpec};
}

export function applyGameMode(packet, {mode = 'standard', topic = 'all', difficulty = 'hard'} = {}) {
 const {modeSpec, topicSpec, difficultySpec} = resolveGameConfig({mode, topic, difficulty});
 if (mode === 'standard' && topic === 'all' && difficulty === 'hard') {
  return {packet: structuredClone(packet), solverOptions: {sizes: [...modeSpec.sizes]}, modeSpec, topicSpec, difficultySpec};
 }
 const diffResult = applyDifficulty(packet, difficulty);
 const shaped = diffResult.packet;
 shaped.mix = {...modeSpec.mix};
 if (!modeSpec.preserveEditorial || topic !== 'all' || difficulty !== 'hard') {
  delete shaped.editorial_policy;
 }
 if (topic !== 'all') {
  const eventMap = new Map((shaped.news?.events ?? []).map(e => [e.event_id, e]));
  const domains = new Set(topicSpec.domains);
  const categories = new Set(topicSpec.categories);
  shaped.news.candidates = (shaped.news?.candidates ?? []).filter(c => {
   const event = eventMap.get(c.event_id);
   const fact = editorialFacts({...c, event});
   if (domains.has(fact.domain) || (c.answer_domain && domains.has(c.answer_domain))) return true;
   return (event?.categories ?? []).some(cat => categories.has(cat));
  });
 }
 if (shaped.automation?.generation_check) {
  delete shaped.automation.generation_check;
 }
 return {packet: shaped, solverOptions: {sizes: [...modeSpec.sizes]}, modeSpec, topicSpec, difficultySpec};
}
