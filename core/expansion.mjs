import {MAX_CANDIDATES} from './limits.mjs';
import {EXPERIENCED_DEFINITIONS,EXPERIENCED_PROFILE} from './experienced-definitions.mjs';
import {EXPANSION_DEFINITIONS,EXPANSION_IDIOMS,WORD_REFERENCES} from './expansion-definitions.mjs';
import {assessNewsScope} from './news-policy.mjs';
const normalize=s=>(s??'').normalize('NFKC').replace(/[\p{P}\p{Z}\p{Cf}\s]/gu,'');
const catalogUrl='https://github.com/echohook/news-crossword-studio/blob/main/core/experienced-definitions.mjs';
const topics=[
 {id:'weather',pattern:/颱風|風災|防災|豪雨|洪水|強降雨|地震|寒流/u,anchor:/颱風|風災|防災|豪雨|洪水|強降雨|地震|寒流/u,words:'風災 災難 豪雨 暴風圈 颱風眼 土石流 滯洪池 防波堤 堤防 洪水 氣壓 季風 雨量 疏散 撤離 重建 避難所 防災 救災 災損 風險 極端氣候 水土保持 風聲鶴唳 風起雲湧 未雨綢繆 同舟共濟 臨危不亂 雨過天晴 防患未然 雪中送炭 居安思危 有備無患 守望相助 風調雨順'.split(' ')},
 {id:'policy',pattern:/政策|改革|協商|預算|立法|行政院|立法院|法案/u,anchor:/政策|改革|協商|預算|立法|行政院|立法院|法案/u,words:'總預算案 地方自治 資訊公開 公民投票 集思廣益 因地制宜 高瞻遠矚 見微知著 實事求是 循序漸進 大刀闊斧 雷厲風行 政通人和 開誠布公 求同存異 莫衷一是'.split(' ')},
 {id:'economy',pattern:/投資|股市|金融|產業|關稅|匯率|通膨|央行/u,anchor:/投資|股市|金融|產業|關稅|匯率|通膨|央行/u,words:'風險 外匯存底 資本市場 景氣燈號 資產配置 公司治理 實質薪資 見微知著 水到渠成 一葉知秋 管中窺豹 柳暗花明 開源節流 量入為出 精打細算 蒸蒸日上 欣欣向榮 瞬息萬變'.split(' ')},
 {id:'technology',pattern:/晶片|半導體|人工智慧|衛星|科技|資安|網路|電網/u,anchor:/晶片|半導體|人工智慧|衛星|科技|資安|網路|電網/u,words:'先進製程 先進封裝 雲端運算 資訊安全 雙重驗證 智慧電網 演算法 伺服器 日新月異 推陳出新 精益求精 脫穎而出 後來居上 觸類旁通 舉一反三 乘風破浪'.split(' ')},
 {id:'health',pattern:/醫療|疫苗|流感|健保|健康|醫院|長照|防疫/u,anchor:/醫療|疫苗|流感|健保|健康|醫院|長照|防疫/u,words:'長期照顧 分級醫療 預防接種 精準醫療 遠距醫療 臨床試驗 防微杜漸 刻不容緩 身體力行 持之以恆 未雨綢繆'.split(' ')},
 {id:'international',pattern:/國際|外交|峰會|協議|北約|歐盟|聯合國|航行/u,anchor:/國際|外交|峰會|協議|北約|歐盟|聯合國|航行/u,words:'地緣政治 雙邊關係 多邊主義 聯合聲明 戰略夥伴 自由航行 洞燭機先 當機立斷 深思熟慮 千鈞一髮 峰迴路轉 海闊天空 和衷共濟'.split(' ')},
 {id:'society',pattern:/社會|勞工|住宅|交通|司法|教育|托育|高齡/u,anchor:/社會|勞工|住宅|交通|司法|教育|托育|高齡/u,words:'社會住宅 都市更新 公共托育 行人路權 大眾運輸 國民法官 數位落差 安居樂業 一視同仁 大公無私 公正廉明 潛移默化 學以致用 溫故知新'.split(' ')},
 {id:'sports',pattern:/比賽|賽事|棒球|籃球|高球|羽球|選手|奪冠/u,anchor:/比賽|賽事|棒球|籃球|高球|羽球|選手|奪冠/u,words:'世界排名 季後賽 運動科學 主場優勢 錦標賽 全力以赴 力爭上游 旗開得勝 馬到成功 百折不撓 捲土重來 東山再起 急起直追 實至名歸'.split(' ')},
 {id:'culture',pattern:/文化|古蹟|藝術|展覽|博物館|歷史|工藝|傳統/u,anchor:/文化|古蹟|藝術|展覽|博物館|歷史|工藝|傳統/u,words:'傳統工藝 歷史建築 公共藝術 地方創生 飲食文化 源遠流長 飲水思源 繼往開來 承先啟後 博學多聞 耳濡目染 萬象更新'.split(' ')}
];
export function namedTyphoons(event){
 const text=event?.title??'',words=new Set(),bad=new Set('強烈 中度 輕度 海上 陸上 熱帶 形成 今年 防範'.split(' '));
 for(const m of text.matchAll(/颱風[「『]([\p{Script=Han}]{2,4})[」』]|颱風([\p{Script=Han}]{2})(?=[^\p{Script=Han}]|估|升|將|今|接|來|減|北|持|逼)|([\p{Script=Han}]{2})颱風/gu)){
  const word=m[1]??m[2]??m[3];if(!bad.has(word))words.add(word);
 }
 return [...words];
}
export function typhoonNameClue(event,word){
 if(!namedTyphoons(event).includes(word))return null;
 const title=event.title.replaceAll('颱風「'+word+'」','某颱風').replaceAll('颱風『'+word+'』','某颱風').replaceAll(word+'颱風','某颱風').replaceAll('颱風'+word,'某颱風').replaceAll(word,'某颱風');
 const body='颱風名，據報導，'+title+'。';
 return Array.from(body+'（'+word.length+'字）').length<=60?body:null;
}
export function knowledgeSource(word){
 const definition=EXPERIENCED_DEFINITIONS[word];if(!definition)return null;
 return {publisher:WORD_REFERENCES[word]?'教育部辭典（線索另撰）':'時事填字樂詞義編輯庫',url:WORD_REFERENCES[word]??(EXPANSION_DEFINITIONS[word]?catalogUrl.replace('experienced-definitions','expansion-definitions'):catalogUrl),meaning:definition.body};
}
/** Linkage is not a claim that the derived answer occurred in news. */
export function validateKnowledge(candidate,event){
 const def=EXPERIENCED_DEFINITIONS[candidate?.word],source=knowledgeSource(candidate?.word),r=candidate?.expansion;
 if(!def||!source||!r||!event||!assessNewsScope(event).allowed||candidate.content_kind!=='knowledge'||candidate.clue_profile!==EXPERIENCED_PROFILE||candidate.clue_kind!=='meaning'||candidate.clue_style!=='magazine-v1')return false;
 if(normalize(candidate.clue.replace(/[（(][^）)]*字[）)]\s*$/u,''))!==normalize(def.body)||JSON.stringify(candidate.knowledge_source)!==JSON.stringify(source))return false;
 const s=event.sources?.find(s=>s.source_id===r.source_id);
 if(!s||typeof r.seed_word!=='string'||!r.seed_word||!s.excerpt?.includes(r.seed_word))return false;
 if(r.method==='shared_character'){
  if(!Array.isArray(r.path)||r.path.length<1||r.path.length>2)return false;
  let from=r.seed_word;
  for(const hop of r.path){if(hop.from!==from||!EXPERIENCED_DEFINITIONS[hop.to]||hop.to===from||typeof hop.character!=='string'||Array.from(hop.character).length!==1||!from.includes(hop.character)||!hop.to.includes(hop.character))return false;from=hop.to;}
  return from===candidate.word;
 }
 const rule=topics.find(x=>x.id===r.rule_id);
 return r.method==='topic'&&!!rule&&rule.words.includes(candidate.word)&&rule.anchor.test(r.seed_word);
}
export function expandCandidates(events,candidates,{limit=MAX_CANDIDATES}={}){
 const existing=new Set(candidates.map(c=>c.word)),knowledge=[],idioms=[],links=new Map();
 const eligible=events.filter(e=>assessNewsScope(e).allowed);
 // Hop 1: literal news words directly unlock terms sharing a character within related or curated sets.
 for(const c of candidates){
  const event=eligible.find(e=>e.event_id===c.event_id),source=event?.sources?.find(s=>s.excerpt?.includes(c.word));if(!source)continue;
  const seedDomain=EXPERIENCED_DEFINITIONS[c.word]?.domain??c.answer_domain??null;
  for(const [word,def] of Object.entries(EXPERIENCED_DEFINITIONS)){
   if(existing.has(word)||links.has(word))continue;
   if(seedDomain && !EXPANSION_DEFINITIONS[word] && def.domain!==seedDomain && def.domain!=='culture') continue;
   const shared=Array.from(word).find(ch=>c.word.includes(ch));
   if(shared)links.set(word,{event,expansion:{method:'shared_character',seed_word:c.word,shared_character:shared,path:[{from:c.word,to:word,character:shared}],source_id:source.source_id}});
  }
 }
 // Hop 2: one further character hop within same domain or curated EXPANSION_DEFINITIONS.
 for(const [seed,{event,expansion}] of [...links]){
  const seedDomain=EXPERIENCED_DEFINITIONS[seed]?.domain;
  for(const [word,def] of Object.entries(EXPERIENCED_DEFINITIONS)){
   if(existing.has(word)||links.has(word))continue;
   if(!EXPANSION_DEFINITIONS[word] && def.domain!==seedDomain) continue;
   const shared=Array.from(word).find(ch=>seed.includes(ch));
   if(shared)links.set(word,{event,expansion:{...expansion,path:[...expansion.path,{from:seed,to:word,character:shared}]}});
  }
 }
 for(const event of eligible)for(const rule of topics){const source=event.sources?.find(s=>rule.pattern.test(s.excerpt??''));if(!source)continue;const seed=source.excerpt.match(rule.anchor)?.[0];if(!seed)continue;for(const word of rule.words)if(!existing.has(word)&&!links.has(word))links.set(word,{event,expansion:{method:'topic',rule_id:rule.id,seed_word:seed,source_id:source.source_id}});}
 for(const [word,{event,expansion}] of links){
  if(candidates.length+knowledge.length>=limit)break;
  const def=EXPERIENCED_DEFINITIONS[word];if(!def)continue;
  const idiom=EXPANSION_IDIOMS.has(word),id=(idiom?'idiom:':'knowledge:')+word;
  const c={id,event_id:idiom?id:event.event_id,word,content_kind:idiom?'idiom':'knowledge',kind:idiom?'成語':'延伸知識',answer_domain:def.domain,difficulty:'medium',answer_score:84,
   clue:def.body+'（'+word.length+'字）',clue_style:'magazine-v1',clue_kind:'meaning',clue_profile:EXPERIENCED_PROFILE,knowledge_source:knowledgeSource(word),
   ...(idiom?{related_news:{event_id:event.event_id,...expansion}}:{expansion,source_support:[]})};
  if(!idiom&&!validateKnowledge(c,event))continue;
  (idiom?idioms:knowledge).push(c);
 }
 return {knowledge,idioms};
}
