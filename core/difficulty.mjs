import {DESCRIPTIONS, EASY_BODIES, CLUE_STYLE, definitionBody} from './definitions.mjs';
import {clueKey} from './edition-policy.mjs';
import {validateClue} from './clues.mjs';
import {assessNewsScope} from './news-policy.mjs';

export const DIFFICULTY_LEVELS = Object.freeze({
 easy: Object.freeze({
  id: 'easy',
  label: '輕鬆入門（生活常識＋預填字）',
  shortLabel: '輕鬆入門',
  description: '選用日常生活詞彙、直白提示與家喻戶曉成語，盤面預填約 25% 引導字。',
  starterRatio: 0.25
 }),
 medium: Object.freeze({
  id: 'medium',
  label: '標準適中（大眾時事＋破冰字）',
  shortLabel: '標準適中',
  description: '結合常見時事、實用知識與大眾成語，排除艱澀術語，預填 1～2 格破冰字。',
  starterRatio: 0.07
 }),
 hard: Object.freeze({
  id: 'hard',
  label: '進階挑戰（深度政經＋全空白）',
  shortLabel: '進階挑戰',
  description: '完整開放專業法政財經科技詞庫與典故成語，全空白盤面零預填字。',
  starterRatio: 0
 })
});

export const EASY_IDIOMS = new Set([
 '大吉大利','國泰民安','一帆風順','馬到成功','旗開得勝','水到渠成','雪中送炭','雨過天晴','半途而廢','一諾千金',
 '一舉兩得','事半功倍','事倍功半','全力以赴','齊心協力','同舟共濟','日新月異','一目了然','開門見山','飲水思源',
 '車水馬龍','川流不息','門庭若市','風調雨順','五穀豐登','豐衣足食','安居樂業','心平氣和','平易近人','身體力行',
 '言行一致','信守承諾','精打細算','量入為出','學以致用','溫故知新','舉一反三','東山再起','乘風破浪','萬象更新',
 '欣欣向榮','蒸蒸日上','柳暗花明','竹報平安'
]);

export const HARD_IDIOMS = new Set([
 '和衷共濟','曲突徙薪','莫衷一是','格物致知','洞燭機先','防微杜漸','管中窺豹','風聲鶴唳','見微知著','因勢利導',
 '擇善固執','見賢思齊','從善如流','開誠布公','未定之天','否極泰來','明察秋毫','言簡意賅','中流砥柱','任重道遠',
 '披荊斬棘','滄海桑田','千鈞一髮','迫在眉睫','克勤克儉','政通人和','求同存異','各抒己見','雷厲風行','行穩致遠',
 '繼往開來','承先啟後','未雨綢繆','有備無患','相輔相成','耳濡目染','潛移默化','觸類旁通'
]);

export const EASY_EXPERIENCED_WORDS = new Set([
 '太陽能','電動車','自駕車','機器人','無人機','人工智慧','電腦','網路','電信','衛星','充電樁','鋰電池','風力發電',
 '颱風','地震','豪雨','土石流','洪水','雲海','氣壓','季風','雨量','森林火災','空氣品質','資源回收','再生水',
 '疏散','撤離','重建','避難所','防災','救災','環保',
 '梅花','杜鵑','枇杷','紫薇','薔薇','琵琶','古琴','二胡','笛子','博物館','國家公園','古蹟','紀錄片','交響樂','布袋戲','歌仔戲','獨立書店','飲食文化',
 '全壘打','三分球','馬拉松','延長賽','季後賽','世界排名','錦標賽','資格賽','大滿貫','主場優勢',
 '高血壓','糖尿病','骨質疏鬆','大腸癌','腸病毒','登革熱','流感','疫苗','急診','醫療','慢性病','抗生素','心理諮商','預防接種',
 '長照','長期照顧','幼兒園','托育','博愛座','大眾運輸','交通安全','行人路權','社會住宅','個人資料','詐騙',
 '存款','保單','壽險','房貸','電價','油價','物價','工資','最低工資','基本工資','年終獎金','所得稅','營業稅','房屋稅','不動產','製造業','服務業','零售業','就業','失業率'
]);

export const HARD_WORDS = new Set([
 '行政處分','覆議案','憲法法庭','追加預算','審計','嚇阻','戒嚴','修憲','質詢權',
 '超額儲蓄','通貨緊縮','公開收購','內線交易','主權基金','信用管制','財政紀律','保護主義','貿易逆差','殖利率','聯貸','投信','國銀','避險','利差','市占率','毛利率',
 '先進製程','先進封裝','固態電池','邊緣運算','神經網路','語言模型','量子運算','量子電腦','核融合','低軌衛星','晶圓','晶圓代工',
 '多邊主義','地緣政治','關稅壁壘','出口管制','經濟制裁','引渡','自由航行','維和部隊',
 '無罪推定','羈押','聲押','掏空','轉型正義','產銷履歷','定點臨托','數位落差',
 '抗藥性','肌少症','類固醇','骨密度','臨床試驗','罕見疾病','精準醫療','群體免疫','分級醫療',
 '熱島效應','珊瑚白化','生態廊道','滯洪池','防波堤','源頭減量','綠色金融','碳中和','淨零','碳費',
 '暫定球','雙柏忌','柏忌','標準桿','果嶺','桿弟','一桿進洞','二刀流','指叉球','變速球','防禦率','薪資上限','自由球員','轉播權','掌旗官',
 '八音','傳習','典藏','史料','口述歷史','文藝復興','印象派','古謠','編鐘','春秋'
]);

const normalized = s => (s ?? '').normalize('NFKC').replace(/[\p{P}\p{Z}\p{Cf}\s]/gu, '');

const EVERYDAY_WORDS = Object.freeze(
 [...new Set([...Object.keys(EASY_BODIES), ...Object.keys(DESCRIPTIONS)])]
  .filter(w => /^\p{Script=Han}{2,4}$/u.test(w) && !HARD_WORDS.has(w) && definitionBody(w))
  .sort((a, b) => Array.from(b).length - Array.from(a).length || a.localeCompare(b))
);

export function buildEverydayCandidates(events, existingWords = new Set(), existingClues = new Set()) {
 const out = [];
 const seenWords = new Set(existingWords);
 const seenClues = new Set(existingClues);
 const eligible = (events ?? []).filter(e => assessNewsScope(e).allowed);
 for (const event of eligible) {
  const source = event.sources?.[0];
  const excerpt = source?.excerpt ?? '';
  if (!source || !excerpt) continue;
  const matchedInEvent = [];
  for (const word of EVERYDAY_WORDS) {
   if (seenWords.has(word) || !excerpt.includes(word)) continue;
   if (word === '鳳梨' && excerpt.includes('鳳梨釋迦')) continue;
   if (word === '運動' && /青年運動|學生運動|社會運動|革命運動|工人運動|政治運動/u.test(excerpt)) continue;
   if (matchedInEvent.some(longer => longer.includes(word))) continue;
   const body = definitionBody(word);
   if (!body) continue;
   const clue = body + '（' + Array.from(word).length + '字）';
   const ck = clueKey(clue);
   if (seenClues.has(ck) || Array.from(clue).length > 60 || normalized(clue).includes(normalized(word))) continue;
   const candidate = {
    id: event.event_id + '::easy::' + word,
    event_id: event.event_id,
    word,
    kind: EASY_BODIES[word] ? '生活用語' : '常見詞彙',
    clue,
    clue_style: CLUE_STYLE,
    clue_kind: 'meaning',
    difficulty: 'easy',
    answer_score: 88 + Array.from(word).length * 2,
    source_support: [{source_id: source.source_id, evidence: excerpt}]
   };
   if (!validateClue(candidate, event).passed) continue;
   out.push(candidate);
   seenWords.add(word);
   seenClues.add(ck);
   matchedInEvent.push(word);
   if (matchedInEvent.length >= 3) break;
  }
 }
 return out;
}

function filterMutualClueLeaks(items) {
 const accepted = [];
 const entries = [];
 for (const c of items) {
  const nw = normalized(c.word);
  const nc = normalized((c.clue ?? '').replace(/[（(][^）)]*字[）)]\s*$/u, ''));
  if (entries.some(old => nc.includes(old.nw) || old.nc.includes(nw))) continue;
  accepted.push(c);
  entries.push({nw, nc});
 }
 return accepted;
}

export function applyDifficulty(packet, difficulty = 'medium') {
 const spec = DIFFICULTY_LEVELS[difficulty];
 if (!spec) throw Error('未知難易度：' + difficulty);
 if (difficulty === 'hard') return {packet: structuredClone(packet), spec};

 const shaped = structuredClone(packet);
 delete shaped.editorial_policy;
 if (shaped.automation?.generation_check) delete shaped.automation.generation_check;
 const eventMap = new Map((shaped.news?.events ?? []).map(e => [e.event_id, e]));

 if (difficulty === 'easy') {
  const everyday = buildEverydayCandidates(shaped.news?.events ?? []);
  const seenWords = new Set(everyday.map(c => c.word));
  const seenClues = new Set(everyday.map(c => clueKey(c.clue)));
  const kept = [];
  for (const raw of shaped.news?.candidates ?? []) {
   if (seenWords.has(raw.word)) continue;
   if (!EASY_EXPERIENCED_WORDS.has(raw.word) && raw.kind !== '颱風名稱') continue;
   const c = structuredClone(raw);
   const simpler = c.content_kind !== 'knowledge' ? definitionBody(c.word) : null;
   if (simpler) {
    const nextClue = simpler + '（' + Array.from(c.word).length + '字）';
    const candidateTry = {...c, clue: nextClue, clue_style: CLUE_STYLE, clue_kind: 'meaning'};
    delete candidateTry.clue_profile;
    const ev = eventMap.get(c.event_id);
    if (ev && validateClue(candidateTry, ev).passed) { Object.assign(c, candidateTry); delete c.clue_profile; }
   }
   const ck = clueKey(c.clue);
   if (seenClues.has(ck)) continue;
   seenWords.add(c.word);
   seenClues.add(ck);
   kept.push(c);
  }
  const filteredIdioms = (shaped.idioms ?? []).filter(c => EASY_IDIOMS.has(c.word));
  const nonLeaking = filterMutualClueLeaks([...everyday, ...kept, ...filteredIdioms]);
  shaped.news.candidates = nonLeaking.filter(c => c.content_kind !== 'idiom');
  shaped.idioms = nonLeaking.filter(c => c.content_kind === 'idiom');
 } else if (difficulty === 'medium') {
  const kept = (shaped.news?.candidates ?? []).filter(c => !HARD_WORDS.has(c.word));
  const seenWords = new Set(kept.map(c => c.word));
  const seenClues = new Set(kept.map(c => clueKey(c.clue)));
  const everyday = buildEverydayCandidates(shaped.news?.events ?? [], seenWords, seenClues);
  const filteredIdioms = (shaped.idioms ?? []).filter(c => !HARD_IDIOMS.has(c.word));
  const nonLeaking = filterMutualClueLeaks([...kept, ...everyday, ...filteredIdioms]);
  shaped.news.candidates = nonLeaking.filter(c => c.content_kind !== 'idiom').slice(0, 750);
  shaped.idioms = nonLeaking.filter(c => c.content_kind === 'idiom');
 }

 return {packet: shaped, spec};
}

export function computeStarterCells(edition, difficulty = 'medium') {
 const spec = DIFFICULTY_LEVELS[difficulty] ?? DIFFICULTY_LEVELS.medium;
 if (!spec.starterRatio || !edition?.player?.board) return [];
 const sheet = edition.player;
 const allEntries = [...(sheet.clues?.H ?? []), ...(sheet.clues?.V ?? [])];
 const cellEntries = new Map();
 const playable = [];
 for (let r = 0; r < sheet.size; r++) {
  for (let c = 0; c < sheet.size; c++) {
   if (!sheet.board[r][c].block) playable.push({r, c});
  }
 }
 for (const [idx, e] of allEntries.entries()) {
  for (let i = 0; i < e.length; i++) {
   const r = e.row + (e.direction === 'V' ? i : 0);
   const c = e.col + (e.direction === 'H' ? i : 0);
   const k = r + ',' + c;
   const list = cellEntries.get(k) ?? [];
   list.push({idx, len: e.length, offset: i});
   cellEntries.set(k, list);
  }
 }
 const targetCount = difficulty === 'easy'
  ? Math.max(2, Math.round(playable.length * spec.starterRatio))
  : Math.min(2, Math.max(1, Math.round(playable.length * spec.starterRatio)));

 // Score cells: crossings first, start of longer words second, row/col deterministic tie-break
 const ranked = playable.map(({r, c}) => {
  const owners = cellEntries.get(r + ',' + c) ?? [];
  const maxLen = owners.reduce((m, o) => Math.max(m, o.len), 0);
  const startsWord = owners.some(o => o.offset === 0) ? 1 : 0;
  return {r, c, owners, score: owners.length * 10 + maxLen * 2 + startsWord};
 }).sort((a, b) => b.score - a.score || a.r - b.r || a.c - b.c);

 const revealedPerEntry = new Map();
 const chosen = [];
 for (const minDist of [2, 1]) {
  for (const cand of ranked) {
   if (chosen.length >= targetCount) break;
   if (chosen.some(p => p.row === cand.r && p.col === cand.c)) continue;
   if (chosen.some(p => Math.abs(p.row - cand.r) + Math.abs(p.col - cand.c) < minDist)) continue;
   // Never reveal 100% of any word; leave at least 1 blank cell per entry (and at most half on easy)
   const wouldCompleteWord = cand.owners.some(o => (revealedPerEntry.get(o.idx) ?? 0) + 1 >= Math.max(1, o.len - 1) && o.len <= 2
    ? (revealedPerEntry.get(o.idx) ?? 0) + 1 >= o.len
    : (revealedPerEntry.get(o.idx) ?? 0) + 1 >= Math.ceil(o.len * 0.65));
   if (wouldCompleteWord) continue;
   chosen.push({row: cand.r, col: cand.c});
   for (const o of cand.owners) revealedPerEntry.set(o.idx, (revealedPerEntry.get(o.idx) ?? 0) + 1);
  }
 }
 return chosen.sort((a, b) => a.row - b.row || a.col - b.col);
}
