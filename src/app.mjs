import {analyzeCandidates} from '../core/analysis.mjs';
import {verifiedCapacity} from '../core/verified-bank.mjs';
import {MAX_BANK_BYTES} from '../core/limits.mjs';
import {MAX_EDITIONS} from '../core/edition-policy.mjs';
import {editorialFacts,editorialLimits} from '../core/editorial.mjs';
import {GAME_MODES,GAME_TOPICS,DIFFICULTY_LEVELS,applyGameMode} from '../core/modes.mjs';
import {computeStarterCells} from '../core/difficulty.mjs';
import {gradeAnswers} from '../core/worksheet.mjs';
import {loadAutoBank} from './auto-bank.mjs';
import {assertPrintableReport} from './pdf.mjs';

const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
let bankConnection='ONLINE';
let packet,report=null,preview=null,mode='player',editionIndex=0,worker,active=false;
let nextId=1;const pending=new Map();
const playSessions=new Map();
let timerHandle=null,isComposing=false,boardZoomed=false;

function startWorker(){
 worker=new Worker(new URL('./worker.js?v=1.16.2',import.meta.url),{type:'module'});
 worker.onmessage=({data})=>{
  if(data.type==='progress'){
   if(!pending.has(data.id))return;
   $('progress').textContent=['replanning','verified-fallback'].includes(data.phase)
    ?'正在重新分配整批題目，避免前面的題目用完後面所需的交叉字…'
    :'已完成 '+data.generated_count+'／'+data.requested_count+' 份，繼續檢查下一份…';
   return;
  }
  const p=pending.get(data.id);if(!p)return;pending.delete(data.id);
  data.type==='error'?p.reject(Error(data.message)):p.resolve(data);
 };
 worker.onerror=()=>{for(const p of pending.values())p.reject(Error('產題程式未能載入，請重新整理再試。'));pending.clear();};
}
function askWorker(data){const id=nextId++;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});worker.postMessage({id,...data});});}

export const chineseNumber=n=>n<10?'零一二三四五六七八九'[n]:n===10?'十':n<20?'十'+'零一二三四五六七八九'[n-10]:'二'+'十'+(n===20?'':'零一二三四五六七八九'[n-20]);
export function displayEntries(sheet){return Object.fromEntries(['H','V'].map(d=>[d,[...sheet.clues[d]].sort((a,b)=>a.row-b.row||a.col-b.col).map((e,i)=>({...e,label:d==='H'?String(i+1):chineseNumber(i+1)}))]));}

const formatClock=sec=>String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');

function stopTimer(){if(timerHandle){clearInterval(timerHandle);timerHandle=null;}}
function ensureTimer(session){
 if(timerHandle||session.solved||mode!=='play')return;
 session.started=true;
 timerHandle=setInterval(()=>{
  if(mode!=='play'||session.solved){stopTimer();return;}
  session.elapsed++;
  if($('play-timer'))$('play-timer').textContent='⏱ '+formatClock(session.elapsed);
 },1000);
}

function entryCells(e){
 return Array.from({length:e.length},(_,i)=>({r:e.row+(e.direction==='V'?i:0),c:e.col+(e.direction==='H'?i:0),index:i}));
}

function getPlaySession(edition){
 const id=edition.player.worksheet_id;
 if(playSessions.has(id))return playSessions.get(id);
 const sheet=edition.player,entries=displayEntries(sheet),cellMap=new Map(),playableCells=[];
 for(let r=0;r<sheet.size;r++)for(let c=0;c<sheet.size;c++)if(!sheet.board[r][c].block)playableCells.push({r,c});
 for(const d of ['H','V'])for(const e of entries[d])for(const pt of entryCells(e)){
  const k=pt.r+','+pt.c,rec=cellMap.get(k)??{H:null,V:null};rec[d]=e;cellMap.set(k,rec);
 }
 const grid=Array.from({length:sheet.size},()=>Array(sheet.size).fill(''));
 const starters=new Set(),statusMap=new Map();
 const starterList=edition.starter_cells??computeStarterCells(edition,report?.difficulty?.id??'hard');
 for(const pt of starterList){
  const ch=edition.answers?.board?.[pt.row]?.[pt.col]?.value;
  if(ch){const ck=pt.row+','+pt.col;grid[pt.row][pt.col]=ch;starters.add(ck);statusMap.set(ck,'correct');}
 }
 let initialFocus={r:0,c:0,dir:'H'};
 for(const e of [...entries.H,...entries.V]){
  const emptyPt=entryCells(e).find(p=>!grid[p.r][p.c]);
  if(emptyPt){initialFocus={r:emptyPt.r,c:emptyPt.c,dir:e.direction};break;}
 }
 const session={
  id,size:sheet.size,entries,cellMap,playableCells,
  grid,starters,hinted:new Set(),statusMap,solvedEntries:new Set(),
  focus:initialFocus,
  elapsed:0,hintsUsed:0,checksUsed:0,started:false,solved:false,feedback:'',feedbackTone:''
 };
 playSessions.set(id,session);
 return session;
}
const isLockedCell=(session,ck)=>session.starters.has(ck)||session.hinted.has(ck);

function activeEntry(session){
 const k=session.focus.r+','+session.focus.c,rec=session.cellMap.get(k);
 if(!rec)return null;
 return rec[session.focus.dir]??rec.H??rec.V??null;
}

function positionCellInput(session){
 const input=$('cell-input');
 if(!input||mode!=='play'||!report?.editions[editionIndex]||session.solved){if(input)input.hidden=true;return;}
 input.hidden=false;
 const pct=100/session.size;
 input.style.left=(session.focus.c*pct)+'%';
 input.style.top=(session.focus.r*pct)+'%';
 input.style.width=pct+'%';
 input.style.height=pct+'%';
}

function focusCellInput(){
 const input=$('cell-input');
 if(input&&!input.hidden)input.focus({preventScroll:true});
}

function setPlayFeedback(session,message='',tone=''){
 session.feedback=message;session.feedbackTone=tone;
 const elFb=$('play-feedback');
 if(!elFb)return;
 elFb.hidden=!message||mode!=='play';
 elFb.textContent=message;
 elFb.className='play-feedback'+(tone?' '+tone:'');
}

function buildSubmission(edition,session){
 const all=[...edition.player.clues.H,...edition.player.clues.V];
 const answers=all.map(e=>{
  const pts=entryCells(e),chars=pts.map(p=>session.grid[p.r][p.c]);
  return {number:e.number,direction:e.direction,answer:chars.every(Boolean)?chars.join(''):''};
 });
 return {schema_version:'1.0',worksheet_id:edition.player.worksheet_id,answers};
}

function evaluatePlay(edition,session,{autoOnly=false}={}){
 const grade=gradeAnswers(edition.puzzle,buildSubmission(edition,session),{reveal:false,maxClueChars:report?.render_settings?.maxClueChars??60});
 if(grade.status!=='GRADED')return;
 if(!autoOnly){
  session.checksUsed++;
  session.statusMap.clear();
  session.solvedEntries.clear();
  const all=[...edition.player.clues.H,...edition.player.clues.V];
  for(const res of grade.results){
   const e=all.find(x=>x.number===res.number&&x.direction===res.direction);
   if(!e||res.status==='UNANSWERED')continue;
   const eKey=e.direction+':'+e.number;
   if(res.status==='CORRECT')session.solvedEntries.add(eKey);
   for(const pt of entryCells(e)){
    const ck=pt.r+','+pt.c;
    if(res.status==='CORRECT')session.statusMap.set(ck,'correct');
    else if(session.statusMap.get(ck)!=='correct')session.statusMap.set(ck,'wrong');
   }
  }
 }
 if(grade.solved){
  session.solved=true;stopTimer();
  for(const pt of session.playableCells)session.statusMap.set(pt.r+','+pt.c,'correct');
  for(const e of [...edition.player.clues.H,...edition.player.clues.V])session.solvedEntries.add(e.direction+':'+e.number);
  setPlayFeedback(session,'🎉 恭喜全盤答對！可查看下方新聞原文回顧或複製戰績分享。','ok');
 }else if(!autoOnly){
  if(!grade.answered)setPlayFeedback(session,'尚未填滿任何完整題目；請先完成至少一題再檢查，或使用「提示一字」。','warn');
  else{
   const wrongCount=grade.answered-grade.correct;
   setPlayFeedback(session,'目前已完成 '+grade.answered+'／'+grade.total+' 題：答對 '+grade.correct+' 題'+(wrongCount?'，有 '+wrongCount+' 題需調整（紅底格）。':'，已填完整題目皆正確！'),wrongCount?'warn':'ok');
  }
 }else{
  setPlayFeedback(session,'已填滿全部字格，但仍有字詞不符；可點「檢查作答」標出需調整的位置。','warn');
 }
 updatePreview();
}

function advanceCursor(session,entry,fromR,fromC,step=1){
 if(!entry)return;
 const pts=entryCells(entry);
 const idx=pts.findIndex(p=>p.r===fromR&&p.c===fromC);
 if(idx<0)return;
 if(step>0){
  for(let i=idx+1;i<pts.length;i++)if(!session.grid[pts[i].r][pts[i].c]){session.focus.r=pts[i].r;session.focus.c=pts[i].c;return;}
  if(idx+1<pts.length){session.focus.r=pts[idx+1].r;session.focus.c=pts[idx+1].c;}
 }else if(idx-1>=0){
  session.focus.r=pts[idx-1].r;session.focus.c=pts[idx-1].c;
 }
}

function commitCharacters(raw){
 const e=report?.editions[editionIndex];
 if(!e||mode!=='play')return;
 const session=getPlaySession(e);
 if(session.solved)return;
 const chars=Array.from(raw??'').filter(ch=>/^\p{Script=Han}$/u.test(ch));
 if(!chars.length)return;
 ensureTimer(session);
 const curEntry=activeEntry(session);
 if(chars.length===1||!curEntry){
  const {r,c}=session.focus,ck=r+','+c;
  if(!isLockedCell(session,ck)){session.grid[r][c]=chars[0];session.statusMap.delete(ck);}
  advanceCursor(session,curEntry,r,c,1);
 }else{
  const pts=entryCells(curEntry);
  const curIdx=Math.max(0,pts.findIndex(p=>p.r===session.focus.r&&p.c===session.focus.c));
  const startIdx=chars.length===pts.length?0:curIdx;
  let lastPt=pts[curIdx];
  for(let i=0;i<chars.length&&startIdx+i<pts.length;i++){
   const pt=pts[startIdx+i],ck=pt.r+','+pt.c;
   if(!isLockedCell(session,ck)){session.grid[pt.r][pt.c]=chars[i];session.statusMap.delete(ck);}
   lastPt=pt;
  }
  session.focus.r=lastPt.r;session.focus.c=lastPt.c;
  advanceCursor(session,curEntry,lastPt.r,lastPt.c,1);
 }
 const filled=session.playableCells.every(pt=>session.grid[pt.r][pt.c]);
 if(filled)evaluatePlay(e,session,{autoOnly:true});
 else{if(session.feedback)setPlayFeedback(session,'','');updatePreview();focusCellInput();}
}

function drawVictory(edition,session){
 const card=$('play-victory');
 if(!card)return;
 if(mode!=='play'||!session?.solved){card.hidden=true;return;}
 card.hidden=false;
 $('victory-title').textContent='第 '+edition.edition_number+' 份闖關成功！';
 $('victory-summary').textContent='通關時間：'+formatClock(session.elapsed)+'　｜　題數：'+edition.puzzle.expected.length+' 題　｜　使用提示：'+session.hintsUsed+' 次　｜　檢查次數：'+session.checksUsed+' 次';
 const list=$('victory-sources');list.replaceChildren();
 const eventMap=new Map((packet?.news?.events??[]).map(ev=>[ev.event_id,ev]));
 for(const c of edition.puzzle.expected){
  const item=el('div','victory-source-item');
  const tag=c.content_kind==='idiom'?'【成語】':c.content_kind==='knowledge'?'【延伸知識】':'【時事】';
  item.append(el('b',null,c.word+' '+tag));
  const ev=c.event??eventMap.get(c.related_news?.event_id??c.event_id);
  if(ev?.title)item.append(el('span',null,ev.title));
  for(const s of ev?.sources??[]){const a=sourceLink(s.url,s.publisher||'新聞原文');if(a)item.append(a);}
  if(c.knowledge_source?.url){const a=sourceLink(c.knowledge_source.url,c.knowledge_source.publisher||'辭典出處');if(a)item.append(a);}
  list.append(item);
 }
}

function drawWorksheet(sheet,edition=null){
 const playMode=mode==='play'&&!!edition;
 const session=playMode?getPlaySession(edition):null;
 const starterPreviewSet=!playMode&&mode==='player'&&edition?new Set((edition.starter_cells??[]).map(p=>p.row+','+p.col)):new Set();
 const entries=playMode?session.entries:displayEntries(sheet),starts=new Map();
 for(const d of ['H','V'])for(const e of entries[d]){const key=e.row+','+e.col;const labels=starts.get(key)??{};labels[d]=e.label;starts.set(key,labels);}
 const curEntry=playMode?activeEntry(session):null;
 const inWordSet=new Set(curEntry?entryCells(curEntry).map(p=>p.r+','+p.c):[]);
 if(playMode&&curEntry){
  const rec=session.cellMap.get(session.focus.r+','+session.focus.c);
  if(rec&&!rec[session.focus.dir])session.focus.dir=curEntry.direction;
 }
 $('board').replaceChildren();$('board').style.setProperty('--size',sheet.size);
 for(const [r,row]of sheet.board.entries())for(const[c,v]of row.entries()){
  const ck=r+','+c;
  const labels=starts.get(ck)??{};
  const val=playMode?session.grid[r][c]:starterPreviewSet.has(ck)?edition?.answers?.board?.[r]?.[c]?.value:v.value;
  let cls='cell'+(v.block?' block':'');
  if(!v.block&&playMode){
   cls+=' playable';
   if(val)cls+=' has-letter';
   if(labels.H||labels.V)cls+=' has-start';
   if(inWordSet.has(ck))cls+=' in-word';
   const st=session.statusMap.get(ck);if(st)cls+=' '+st;
   if(session.starters.has(ck))cls+=' starter';
   if(session.hinted.has(ck))cls+=' hinted';
   if(session.focus.r===r&&session.focus.c===c)cls+=' focused';
  }else if(!v.block&&starterPreviewSet.has(ck)){
   cls+=' starter';
  }
  const cell=el('div',cls);
  if(!v.block){
   if(labels.H)cell.append(el('span','num',labels.H));
   if(labels.V)cell.append(el('span','num'+(labels.H?' right':''),labels.V));
   if(val)cell.append(el('span','letter',val));
   if(playMode){
    cell.onclick=()=>{
     const rec=session.cellMap.get(ck);
     if(session.focus.r===r&&session.focus.c===c&&rec?.H&&rec?.V){
      session.focus.dir=session.focus.dir==='H'?'V':'H';
     }else{
      session.focus.r=r;session.focus.c=c;
      if(rec&&!rec[session.focus.dir])session.focus.dir=rec.H?'H':'V';
     }
     updatePreview();focusCellInput();
    };
   }
  }
  $('board').append(cell);
 }

 if(playMode){
  const filledCount=session.playableCells.filter(pt=>session.grid[pt.r][pt.c]).length;
  $('play-toolbar').hidden=false;
  $('active-clue-bar').hidden=false;
  $('play-timer').textContent='⏱ '+formatClock(session.elapsed);
  $('play-progress').textContent='進度 '+filledCount+' / '+session.playableCells.length+' 格';
  if(curEntry){
   $('active-clue-tag').textContent=(curEntry.direction==='H'?'橫向 ':'直向 ')+curEntry.label;
   $('active-clue-text').textContent=curEntry.clue;
  }
  $('play-feedback').hidden=!session.feedback;
  $('play-feedback').textContent=session.feedback;
  $('play-feedback').className='play-feedback'+(session.feedbackTone?' '+session.feedbackTone:'');
  positionCellInput(session);
  drawVictory(edition,session);
 }else{
  stopTimer();
  $('play-toolbar').hidden=true;
  $('active-clue-bar').hidden=true;
  $('play-feedback').hidden=true;
  $('play-victory').hidden=true;
  $('cell-input').hidden=true;
 }

 $('clues').replaceChildren();
 for(const d of ['H','V']){
  const column=el('div');
  column.append(el('h3',null,(d==='H'?'橫向':'直向')+(mode==='answers'?'答案':'題目')+(d==='H'?' →':' ↓')));
  for(const e of entries[d]){
   let cCls='clue';
   if(playMode){
    cCls+=' playable-clue';
    if(curEntry&&curEntry.direction===d&&curEntry.number===e.number)cCls+=' active-clue';
    if(session.solvedEntries.has(d+':'+e.number))cCls+=' solved-clue';
   }
   const row=el('div',cCls);
   row.append(el('b',null,e.label+(d==='H'?'.':'、')),el('span',null,mode==='answers'?e.answer:e.clue));
   if(playMode){
    row.onclick=()=>{
     session.focus.dir=d;
     const pts=entryCells(e),emptyPt=pts.find(p=>!session.grid[p.r][p.c])??pts[0];
     session.focus.r=emptyPt.r;session.focus.c=emptyPt.c;
     updatePreview();focusCellInput();
    };
   }
   column.append(row);
  }
  $('clues').append(column);
 }
}

function selectEdition(i){stopTimer();editionIndex=i;updatePreview();if(mode==='play')focusCellInput();}
function updatePreview(){
 const hasEditions=!!report?.editions?.length;
 if(mode==='play'&&!hasEditions)mode='player';
 $('mode-play').disabled=!hasEditions;
 $('mode-answer').disabled=!hasEditions;
 $('mode-play').classList.toggle('active',mode==='play');
 $('mode-player').classList.toggle('active',mode==='player');
 $('mode-answer').classList.toggle('active',mode==='answers');
 const e=report?.editions[editionIndex];
 const sheet=e?(mode==='answers'?e.answers:e.player):preview;
 if(sheet)drawWorksheet(sheet,e);
 const diffBadge=report?.difficulty?.shortLabel?'｜'+report.difficulty.shortLabel:'';
 const modeTag=report?.game_mode&&report.game_mode.id!=='standard'?'｜'+report.game_mode.label:'';
 $('preview-title').textContent=e?'第 '+e.edition_number+' 份'+diffBadge+modeTag:'準備產題';
 if(!sheet){$('board').replaceChildren();$('clues').replaceChildren();$('play-toolbar').hidden=true;$('active-clue-bar').hidden=true;$('play-victory').hidden=true;$('cell-input').hidden=true;}
 if(e?.content_summary){const c=e.content_summary.selected;$('quota-news').textContent=c.news;$('quota-idiom').textContent=c.idiom;}
 else updateModePreview();
 $('edition-buttons').replaceChildren();
 for(const [i,ed]of (report?.editions??[]).entries()){
  const solved=playSessions.get(ed.player.worksheet_id)?.solved;
  const b=el('button',(i===editionIndex?'active':'')+(solved?' solved-edition':''),(solved?'✓ ':'')+'第 '+ed.edition_number+' 份');
  b.onclick=()=>selectEdition(i);$('edition-buttons').append(b);
 }
 $('checks').replaceChildren();
 if(e){
  for(const c of e.grid_validation.checks)$('checks').append(el('span','check',c.id+' 通過'));
  $('checks').append(el('span','check','無重複題目'));
  if(e.editorial_validation?.valid)$('checks').append(el('span','check','題材與難度通過'));
 }
 const ready=report?.status==='COMPLETE';
 $('download-pdf').disabled=!ready;$('download-report').disabled=!report;
}

function updateModePreview(){
 const selectedDiff=$('game-difficulty')?.value??'medium';
 const selectedMode=$('game-mode')?.value??'standard',selectedTopic=$('game-topic')?.value??'all';
 const diffSpec=DIFFICULTY_LEVELS[selectedDiff]??DIFFICULTY_LEVELS.medium;
 const spec=GAME_MODES[selectedMode]??GAME_MODES.standard;
 const topicSpec=GAME_TOPICS[selectedTopic]??GAME_TOPICS.all;
 if($('diff-desc'))$('diff-desc').textContent=diffSpec.description;
 $('mode-desc').textContent=spec.description+(selectedTopic!=='all'?'（已篩選：'+topicSpec.label+'）':'');
 $('quota-news').textContent=spec.mix.news;
 $('quota-idiom').textContent=spec.mix.idiom;
 if(!packet)return;
 const configured=applyGameMode(packet,{mode:selectedMode,topic:selectedTopic,difficulty:selectedDiff});
 const p=configured.packet,m=p.mix;
 $('pool-count').textContent=p.news.candidates.filter(c=>c.content_kind!=='knowledge').length+' 時事／'+p.news.candidates.filter(c=>c.content_kind==='knowledge').length+' 延伸／'+p.idioms.length+' 成語';
 const eventMapForCapacity=new Map(p.news.events.map(e=>[e.event_id,e]));
 const capacityPool=[...p.news.candidates.map(c=>({...c,event:eventMapForCapacity.get(c.event_id)})),...p.idioms.map(c=>({...c,content_kind:'idiom'}))];
 const crossable=capacityPool.length?analyzeCandidates(capacityPool,{target:m.news+m.idiom,minEntries:m.news+m.idiom}).crossableCount:0;
 let cap=Math.min(Math.floor(crossable/(m.news+m.idiom)),Math.floor((p.news.candidates.length+Math.min(p.idioms.length,m.idiom*MAX_EDITIONS))/(m.news+m.idiom)),Math.floor(p.news.candidates.length/m.news),MAX_EDITIONS);
 if(p.editorial_policy){const facts=p.news.candidates.map(c=>editorialFacts({...c,event:eventMapForCapacity.get(c.event_id)})),limits=editorialLimits(m.news+m.idiom);if(limits.contextual)cap=Math.min(cap,Math.floor(facts.filter(f=>f.contextual).length/limits.contextual));cap=Math.min(cap,Math.floor(facts.filter(f=>f.applied).length/limits.applied));}
 const verified=selectedMode==='standard'&&selectedTopic==='all'&&selectedDiff==='hard'?verifiedCapacity(packet):null;
 $('capacity').textContent=(verified!==null?'本期題庫已實測驗證可連續產出 '+verified+' 份不重複題卷。':'此難度與模式依可交叉候選估算，至多可嘗試 '+Math.max(0,cap)+' 份。')+' 可交叉候選 '+crossable+' 個。';
}

function updatePool(window){
 updateModePreview();
 const a=packet.automation;
 const stamp=a?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'short'}).format(new Date(a.updated_at)):'';
 const status=a?(a.stale?'更新延遲；已排除過期新聞。':bankConnection==='OFFLINE'?'連線未完成，使用最近一次題庫。':a.status==='PARTIAL'?'部分來源暫時無法連線，其餘已更新。':'已載入自動題庫。'):'已載入自訂題庫。';
 $('notice').textContent='新聞期間：'+window.from+' ～ '+window.to+'。'+status+(packet.editorial_policy?' 支援 5 大遊戲模式、線上互動填字闖關與 1～15 份 A4 題冊匯出。':'');
 $('auto-status').textContent=a?'最近更新：'+stamp+'　'+a.source_count+' 個新聞分類來源／'+packet.news.candidates.length+' 個時事與延伸候選／'+packet.idioms.length+' 個成語。 '+status:'目前使用自訂題庫；可取得最新題庫回到自動模式。';
}

async function generate(count=Number($('count').value),gameMode=$('game-mode').value,gameTopic=$('game-topic').value,gameDifficulty=$('game-difficulty')?.value??'medium'){
 if(active)throw Error('正在產題中，請稍候。');
 if(!Number.isInteger(count)||count<1||count>MAX_EDITIONS)throw Error('一次產出份數需為 1～'+MAX_EDITIONS+'。');
 active=true;$('generate').disabled=true;$('cancel').hidden=false;stopTimer();
 $('progress').textContent='正在排盤並檢查每份題目…';$('download-pdf').disabled=true;
 try {
  const seed=crypto.getRandomValues(new Uint32Array(1))[0];
  const result=await askWorker({type:'generate',packet,count,seed,gameMode,gameTopic,gameDifficulty});
  report=result.report;packet=result.packet;editionIndex=0;
  mode=report.editions.length?'play':'player';
  $('result-status').classList.toggle('error',report.status!=='COMPLETE');
  const starterNote=report.editions[0]?.starter_cells?.length?'（盤面已提供 '+report.editions[0].starter_cells.length+' 格開局引導字）':'';
  $('result-status').textContent=report.status==='COMPLETE'?'已完成 '+report.generated_count+' 份'+starterNote+'；各份驗證通過且完全不重複，可直接點擊下方盤面線上闖關或下載 A4 PDF。':'指定 '+count+' 份，完成 '+report.generated_count+' 份。'+(report.shortage?.code==='CROSSABLE_POOL_TOO_SMALL'?'剩餘可交叉答案不足，請減少份數或切換全部題材。':report.shortage?'剩餘題庫不足，可減少份數或切換全部題材。':'搜尋未找到足夠的合法盤面，可減少份數再試。');
  if(report.editions.some(e=>e.content_summary?.fallback))$('result-status').textContent+=' 成語不足或無法排入的部分已改用時事或延伸知識題。';
  if(report.shortage?.available.crossable!==undefined)$('result-status').textContent+=' 剩餘 '+report.shortage.available.crossable+' 個答案可交叉。';
  if(report.shortage)$('result-status').textContent+=' 下一份需 '+report.shortage.needed_for_next.total+' 題，剩餘 '+report.shortage.available.total+' 題。';
  updatePreview();if(mode==='play')focusCellInput();onGenerated(report);return {requested:count,generated:report.generated_count,status:report.status};
 }finally{active=false;$('generate').disabled=false;$('cancel').hidden=true;$('progress').textContent='';}
}

$('game-difficulty').onchange=()=>updateModePreview();
$('game-mode').onchange=()=>{if($('game-mode').value==='focus'&&$('game-topic').value==='all')$('game-topic').value='technology';updateModePreview();};
$('game-topic').onchange=()=>updateModePreview();

// Interactive Play Controls & Keyboard / IME Wiring
const cellInput=$('cell-input');
cellInput.addEventListener('compositionstart',()=>{isComposing=true;});
cellInput.addEventListener('compositionend',()=>{isComposing=false;const v=cellInput.value;cellInput.value='';commitCharacters(v);});
cellInput.addEventListener('input',()=>{if(isComposing)return;const v=cellInput.value;cellInput.value='';commitCharacters(v);});
cellInput.addEventListener('keydown',ev=>{
 if(isComposing||mode!=='play')return;
 const e=report?.editions[editionIndex];if(!e)return;
 const session=getPlaySession(e);if(session.solved)return;
 if(ev.key===' '){
  ev.preventDefault();
  const rec=session.cellMap.get(session.focus.r+','+session.focus.c);
  if(rec?.H&&rec?.V){session.focus.dir=session.focus.dir==='H'?'V':'H';updatePreview();}
  return;
 }
 if(ev.key==='Backspace'||ev.key==='Delete'){
  ev.preventDefault();
  const {r,c}=session.focus,ck=r+','+c,cur=activeEntry(session);
  if(session.grid[r][c]&&!isLockedCell(session,ck)){session.grid[r][c]='';session.statusMap.delete(ck);}
  else if(ev.key==='Backspace'&&cur){
   advanceCursor(session,cur,r,c,-1);
   const pk=session.focus.r+','+session.focus.c;
   if(!isLockedCell(session,pk)){session.grid[session.focus.r][session.focus.c]='';session.statusMap.delete(pk);}
  }
  updatePreview();return;
 }
 if(ev.key==='Tab'){
  ev.preventDefault();
  const list=[...session.entries.H,...session.entries.V];if(!list.length)return;
  const cur=activeEntry(session);
  const idx=list.findIndex(x=>cur&&x.direction===cur.direction&&x.number===cur.number);
  const next=list[(idx+(ev.shiftKey?list.length-1:1))%list.length];
  session.focus.dir=next.direction;
  const pts=entryCells(next),pt=pts.find(p=>!session.grid[p.r][p.c])??pts[0];
  session.focus.r=pt.r;session.focus.c=pt.c;updatePreview();return;
 }
 const arrows={ArrowRight:[0,1,'H'],ArrowLeft:[0,-1,'H'],ArrowDown:[1,0,'V'],ArrowUp:[-1,0,'V']};
 if(arrows[ev.key]){
  ev.preventDefault();
  const [dr,dc,dir]=arrows[ev.key];
  let nr=session.focus.r+dr,nc=session.focus.c+dc;
  while(nr>=0&&nc>=0&&nr<session.size&&nc<session.size){
   if(!e.player.board[nr][nc].block){
    session.focus.r=nr;session.focus.c=nc;
    const rec=session.cellMap.get(nr+','+nc);
    if(rec?.[dir])session.focus.dir=dir;
    updatePreview();break;
   }
   nr+=dr;nc+=dc;
  }
 }
});

$('btn-zoom').onclick=()=>{
 boardZoomed=!boardZoomed;
 const vp=$('board-viewport');
 if(vp)vp.classList.toggle('zoomed',boardZoomed);
 $('btn-zoom').textContent=boardZoomed?'🔍 還原大小':'🔍 放大盤面';
 $('btn-zoom').setAttribute('aria-pressed',String(boardZoomed));
 if(boardZoomed){
  const focusedCell=$('board')?.querySelector('.cell.focused');
  if(focusedCell)focusedCell.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'});
 }
 focusCellInput();
};
$('btn-dir').onclick=()=>{
 const e=report?.editions[editionIndex];if(!e||mode!=='play')return;
 const session=getPlaySession(e),rec=session.cellMap.get(session.focus.r+','+session.focus.c);
 if(rec?.H&&rec?.V){session.focus.dir=session.focus.dir==='H'?'V':'H';}
 else{
  const otherDir=session.focus.dir==='H'?'V':'H',first=session.entries[otherDir][0];
  if(first){session.focus={r:first.row,c:first.col,dir:otherDir};}
 }
 updatePreview();focusCellInput();
};
$('btn-hint').onclick=()=>{
 const e=report?.editions[editionIndex];if(!e||mode!=='play')return;
 const session=getPlaySession(e);if(session.solved)return;
 ensureTimer(session);
 let {r,c}=session.focus,ck=r+','+c;
 const cur=activeEntry(session);
 // If current cell already matches answer or is locked, jump to next unrevealed/wrong cell first
 if(isLockedCell(session,ck)||session.grid[r][c]===e.answers.board[r]?.[c]?.value){
  const curNeed=cur?entryCells(cur).find(p=>!isLockedCell(session,p.r+','+p.c)&&session.grid[p.r][p.c]!==e.answers.board[p.r]?.[p.c]?.value):null;
  const anyNeed=curNeed??session.playableCells.find(p=>!isLockedCell(session,p.r+','+p.c)&&session.grid[p.r][p.c]!==e.answers.board[p.r]?.[p.c]?.value);
  if(!anyNeed)return;
  r=anyNeed.r;c=anyNeed.c;ck=r+','+c;session.focus.r=r;session.focus.c=c;
 }
 const ansChar=e.answers.board[r]?.[c]?.value;
 if(!ansChar)return;
 session.grid[r][c]=ansChar;session.hinted.add(ck);session.statusMap.set(ck,'correct');session.hintsUsed++;
 advanceCursor(session,activeEntry(session),r,c,1);
 const filled=session.playableCells.every(pt=>session.grid[pt.r][pt.c]);
 if(filled)evaluatePlay(e,session,{autoOnly:true});
 else{setPlayFeedback(session,'已提示目前字格（共使用 '+session.hintsUsed+' 次提示）。','');updatePreview();focusCellInput();}
};
$('btn-check').onclick=()=>{
 const e=report?.editions[editionIndex];if(!e||mode!=='play')return;
 const session=getPlaySession(e);evaluatePlay(e,session,{autoOnly:false});focusCellInput();
};
$('btn-clear').onclick=()=>{
 const e=report?.editions[editionIndex];if(!e||mode!=='play')return;
 playSessions.delete(e.player.worksheet_id);stopTimer();updatePreview();focusCellInput();
};
$('btn-share').onclick=async()=>{
 const e=report?.editions[editionIndex];if(!e)return;
 const session=getPlaySession(e);
 const emojiRows=e.player.board.map((row,r)=>row.map((cell,c)=>cell.block?'⬛':session.hinted.has(r+','+c)?'🟦':'🟩').join('')).join('\n');
 const text='時事填字樂｜'+(report.issue_date??'')+' 第 '+e.edition_number+' 份'+(report.game_mode?'（'+report.game_mode.label+'）':'')+'\n⏱ 通關時間：'+formatClock(session.elapsed)+'｜提示：'+session.hintsUsed+' 次\n'+emojiRows;
 try{await navigator.clipboard.writeText(text);$('btn-share').textContent='✓ 已複製戰績！';setTimeout(()=>{$('btn-share').textContent='📋 複製戰績分享';},2200);}
 catch{setPlayFeedback(session,'戰績文字：\n'+text,'ok');}
};

function onGenerated(r){addRecord(r);}
function downloadBlob(bytes,type,name){const a=el('a');const url=URL.createObjectURL(new Blob([bytes],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
$('generate').onclick=()=>generate().catch(e=>{$('progress').textContent=e.message;});
$('cancel').onclick=()=>{worker.terminate();for(const p of pending.values())p.reject(Error('已取消產題。'));pending.clear();startWorker();};
$('mode-play').onclick=()=>{mode='play';updatePreview();focusCellInput();};
$('mode-player').onclick=()=>{stopTimer();mode='player';updatePreview();};
$('mode-answer').onclick=()=>{stopTimer();mode='answers';updatePreview();};
$('download-report').onclick=()=>downloadBlob(JSON.stringify(report,null,2),'application/json','時事填字樂_'+report.issue_date+'_題目.json');
function switchPane(name){if(name!=='create')stopTimer();for(const n of ['create','bank','records']){$('pane-'+n).hidden=n!==name;$('tab-'+n).classList.toggle('active',n===name);$('tab-'+n).setAttribute('aria-selected',String(n===name));}}
for(const name of ['create','bank','records'])$('tab-'+name).onclick=()=>switchPane(name);
startWorker();
const ready=(async()=>{const raw=await fetch('./packet.json').then(r=>r.json());const automatic=await loadAutoBank({fallback:raw});bankConnection=automatic.connection;const prepared=await askWorker({type:'prepare',packet:automatic.packet});packet=prepared.packet;preview=null;updatePool(prepared.window);updatePreview();$('generate').disabled=false;})();
ready.catch(e=>{$('notice').textContent='載入失敗：'+e.message;});

let bankDraft=null,bankDirty=false;const records=[];
function markDirty(){bankDirty=true;$('bank-status').textContent='尚未套用修改';}
function sourceLink(url,label){try{const u=new URL(url);if(!['http:','https:'].includes(u.protocol))return null;const a=el('a',null,label);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a;}catch{return null;}}
function withHint(clue,length){return clue.trim().replace(/[（(]\s*[234二三四]\s*字\s*[）)]\s*$/u,'')+'（'+length+'字）';}
function drawBank(reset=false){
 $('auto-bank-list').replaceChildren();
 for(const c of [...packet.news.candidates,...packet.idioms]){const row=el('article','bank-row'),event=packet.news.events.find(e=>e.event_id===(c.related_news?.event_id??c.event_id));
 row.append(el('strong',null,c.word+(c.content_kind==='knowledge'?'【延伸知識】':c.content_kind==='idiom'?'【成語】':'')),el('p',null,c.clue));const source=el('div','source');source.append(el('span',null,event?.title??''));
 for(const s of event?.sources??[]){const link=sourceLink(s.url,s.publisher);if(link)source.append(link);}if(c.knowledge_source){const link=sourceLink(c.knowledge_source.url,c.knowledge_source.publisher);if(link)source.append(link);const root=c.expansion??c.related_news;if(root)source.append(el('span',null,'連結：'+root.seed_word+' → '+c.word));}row.append(source);$('auto-bank-list').append(row);}
 if(reset||!bankDraft){bankDraft=structuredClone(packet);bankDirty=false;$('bank-status').textContent=packet.automation?'自動題庫':'自訂題庫';}
 $('issue-date').value=bankDraft.news.issue_date;
 const kind=$('bank-filter').value,items=kind==='news'?bankDraft.news.candidates:bankDraft.idioms;
 $('bank-list').replaceChildren();
 for(const c of items){
  const row=el('article','bank-row');
  const wordLabel=el('label',null,'答案');const word=el('input');word.value=c.word;word.setAttribute('aria-label','答案 '+c.word);word.oninput=()=>{c.word=word.value.trim();markDirty();};
  wordLabel.append(word);
  const clueLabel=el('label',null,'題目提示');const clue=el('textarea');clue.value=c.clue;clue.setAttribute('aria-label','提示 '+c.word);clue.oninput=()=>{c.clue=clue.value;markDirty();};clueLabel.append(clue);
  row.append(wordLabel,clueLabel);
  const source=el('div','source');
  if(c.content_kind==='knowledge'){const a=sourceLink(c.knowledge_source.url,c.knowledge_source.publisher);if(a)source.append(a);source.append(el('span',null,'延伸知識，非新聞事件敘述。'));}
  else if(kind==='news'){const event=bankDraft.news.events.find(e=>e.event_id===c.event_id);source.append(el('span',null,(event?.title??'新聞事件')+'　'));for(const s of event?.sources??[]){const a=sourceLink(s.url,s.publisher);if(a)source.append(a);}}
  else{const a=sourceLink(c.knowledge_source?.url,c.knowledge_source?.publisher??'辭典來源');if(a)source.append(a);source.append(el('span',null,c.knowledge_source?.meaning??''));}
  const remove=el('button',null,'移除此題');remove.onclick=()=>{const idx=items.indexOf(c);if(idx>=0)items.splice(idx,1);markDirty();drawBank();};source.append(remove);row.append(source);$('bank-list').append(row);
 }
 if(!items.length)$('bank-list').append(el('p','empty','尚無這類題目，請新增或匯入。'));
}
async function applyPacket(raw){
 if(active)throw Error('作業進行中，請完成或取消後再更新題庫。');
 stopTimer();
 const prepared=await askWorker({type:'prepare',packet:raw});
 packet=prepared.packet;report=null;editionIndex=0;mode='player';updatePool(prepared.window);drawBank(true);updatePreview();
 $('result-status').classList.remove('error');$('result-status').textContent='題庫已更新，請重新產題。';
 return prepared;
}
$('auto-refresh').onclick=async()=>{const button=$('auto-refresh');button.disabled=true;button.textContent='正在取得…';
 try{if(active)throw Error('請完成或取消產題後再更新。');const automatic=await loadAutoBank({fallback:packet});bankConnection=automatic.connection;await applyPacket(automatic.packet);}
 catch(e){$('auto-status').textContent=e.message;}finally{button.disabled=false;button.textContent='取得最新題庫';}};
async function saveBank(){
 for(const c of bankDraft.news.candidates){const event=bankDraft.news.events.find(e=>e.event_id===c.event_id);c.clue=withHint(c.clue,Array.from(c.word).length);if(event&&c.content_kind!=='knowledge')c.source_support=(event.sources??[]).filter(s=>s.excerpt?.includes(c.word)).map(s=>({source_id:s.source_id,evidence:s.excerpt}));}
 for(const c of bankDraft.idioms)c.clue=withHint(c.clue,4);
 const prepared=await applyPacket(bankDraft);$('bank-message').textContent='修改已套用。下載題庫檔即可保存；產題時仍會檢查提示及來源。';return prepared;
}
$('issue-date').onchange=()=>{bankDraft.news.issue_date=$('issue-date').value;markDirty();};
$('bank-filter').onchange=()=>drawBank();
$('save-bank').onclick=()=>saveBank().catch(e=>{$('bank-message').textContent=e.message;});
$('export-bank').onclick=async()=>{try{if(bankDirty)await saveBank();downloadBlob(JSON.stringify(packet,null,2),'application/json','時事填字樂_'+packet.news.issue_date+'_題庫.json');$('bank-message').textContent='題庫檔已下載。可在這裡重新匯入，或交給其他出題者。';}catch(e){$('bank-message').textContent=e.message;}};
$('import-bank').onclick=()=>{$('bank-file').value='';$('bank-file').click();};
$('bank-file').onchange=async()=>{try{const file=$('bank-file').files[0];if(!file)return;if(file.size>MAX_BANK_BYTES)throw Error('題庫檔上限為 16 MB。');
 const raw=JSON.parse((await file.text()).replace(/^\uFEFF/,''));let p;
 if(raw.news&&(raw.idioms===undefined||Array.isArray(raw.idioms)))p=raw;
 else if(raw.issue_date&&Array.isArray(raw.events)){p=structuredClone(packet);p.news=raw;}
 else if(raw.content_type==='idiom_collection'&&Array.isArray(raw.candidates)){p=structuredClone(packet);p.idioms=raw.candidates;}
 else throw Error('請匯入完整題庫、新聞題庫或成語題庫；題目成果檔請從「本次成果」匯入。');
 await applyPacket(p);$('bank-message').textContent='題庫已匯入，可以檢查或修改內容後產題。';
 }catch(e){$('bank-message').textContent='匯入失敗：'+e.message;}};
$('idiom-form').onsubmit=async event=>{
 event.preventDefault();try{
 if(bankDirty)await saveBank();
 const word=$('idiom-word').value.trim();if(!/^\p{Script=Han}{4}$/u.test(word))throw Error('成語請填完整的四個中文字。');
 if(!sourceLink($('idiom-url').value,'來源'))throw Error('來源需為有效的 http 或 https 網址。');
 const clue=$('idiom-clue').value.trim(),id='idiom-'+crypto.randomUUID(),p=structuredClone(packet);
 p.idioms.push({id,event_id:id,word,content_kind:'idiom',categories:['文化'],difficulty:'easy',answer_score:85,
  clue:withHint(clue.startsWith('【成語】')?clue:'【成語】'+clue,4),
  knowledge_source:{publisher:$('idiom-publisher').value.trim(),url:$('idiom-url').value.trim(),meaning:$('idiom-meaning').value.trim()}});
 await applyPacket(p);$('bank-filter').value='idiom';drawBank();$('idiom-form').reset();$('bank-message').textContent='成語題已加入。請下載題庫檔保存。';
 }catch(e){$('bank-message').textContent=e.message;}
};
$('news-form').onsubmit=async event=>{
 event.preventDefault();try{
 if(bankDirty)await saveBank();
 const word=$('news-word').value.trim();if(!/^\p{Script=Han}{2,4}$/u.test(word))throw Error('答案請填 2～4 個中文字。');
 const url=$('news-url').value.trim();if(!sourceLink(url,'來源'))throw Error('來源需為有效的 http 或 https 網址。');
 const excerpt=$('news-excerpt').value.trim();if(!excerpt.includes(word))throw Error('來源摘錄需包含答案，才能核對用字。');
 const id='event-'+crypto.randomUUID(),sid='source-'+crypto.randomUUID(),p=structuredClone(packet);
 const source={source_id:sid,publisher:$('news-publisher').value.trim(),kind:$('news-source-kind').value,url,published_at:$('news-published').value,excerpt};
 const record={event_id:id,event_date:$('news-date').value,title:$('news-title').value.trim(),summary:$('news-summary').value.trim(),categories:[$('news-category').value],fact_status:$('news-fact').value,event_score:Number($('news-score').value),anchor_event:false,sources:[source]};
 p.news.events.push(record);p.news.candidates.push({id:id+'::'+word,event_id:id,event_revision:id,word,clue:withHint($('news-clue').value,Array.from(word).length),answer_score:85,difficulty:'easy',source_support:[{source_id:sid,evidence:excerpt}]});
 await applyPacket(p);$('bank-filter').value='news';drawBank();$('news-form').reset();$('bank-message').textContent='新聞題已加入。若不在本期七天內，產題時會排除。請下載題庫檔保存。';
 }catch(e){$('bank-message').textContent=e.message;}
};
function addRecord(r){
 records.unshift({id:crypto.randomUUID(),created:new Date().toISOString(),report:structuredClone(r)});if(records.length>20)records.pop();drawRecords();
}
function drawRecords(){
 $('records-list').classList.toggle('empty',!records.length);$('records-list').replaceChildren();
 if(!records.length){$('records-list').textContent='還沒有本次產題成果。';return;}
 for(const rec of records){const row=el('div','record'),info=el('div');
 const modeNote=rec.report.game_mode?'（'+rec.report.game_mode.label+'）':'';
 info.append(el('strong',null,(rec.report.issue_date??'未標日期')+'　'+rec.report.generated_count+'／'+rec.report.requested_count+' 份'+modeNote));
 info.append(el('p',null,new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'short'}).format(new Date(rec.created))+'　'+(rec.report.status==='COMPLETE'?'完整批次':'尚未完成指定份數')));
 const actions=el('div','records-actions'),playBtn=el('button','primary','線上闖關'),view=el('button',null,'作答預覽'),save=el('button',null,'下載題目檔');
 playBtn.onclick=()=>{report=structuredClone(rec.report);editionIndex=0;mode='play';$('result-status').textContent='已載入保存的 '+report.generated_count+'／'+report.requested_count+' 份成果。';switchPane('create');updatePreview();focusCellInput();};
 view.onclick=()=>{report=structuredClone(rec.report);editionIndex=0;mode='player';$('result-status').textContent='已載入保存的 '+report.generated_count+'／'+report.requested_count+' 份成果。';switchPane('create');updatePreview();};
 save.onclick=()=>downloadBlob(JSON.stringify(rec.report,null,2),'application/json','時事填字樂_'+rec.report.issue_date+'_題目.json');
 actions.append(playBtn,view,save);row.append(info,actions);$('records-list').append(row);}
}
$('import-report').onclick=()=>{$('report-file').value='';$('report-file').click();};
$('report-file').onchange=async()=>{try{const file=$('report-file').files[0];if(!file)return;if(file.size>5*1024*1024)throw Error('題目檔上限為 5 MB。');
 const r=JSON.parse((await file.text()).replace(/^\uFEFF/,''));if(!['COMPLETE','INCOMPLETE'].includes(r.status)||!Number.isInteger(r.requested_count)||r.requested_count<1||r.requested_count>MAX_EDITIONS||!Number.isInteger(r.generated_count)||r.generated_count<1||r.generated_count>r.requested_count)throw Error('題目檔格式不符或沒有可預覽的盤面。');
 assertPrintableReport({...r,status:'COMPLETE',requested_count:r.generated_count});report=r;addRecord(r);editionIndex=0;mode='play';switchPane('create');updatePreview();$('record-message').textContent='題目檔已匯入，並重新通過盤面與不重複檢查。';
 }catch(e){$('record-message').textContent='匯入失敗：'+e.message;}};
let fontsPromise;
async function fonts(){
 if(!fontsPromise)fontsPromise=Promise.all(['Regular','Bold'].map(async name=>{const r=await fetch('./NotoSansTC-'+name+'.ttf');if(!r.ok)throw Error('中文字型未能載入，請稍後重試。');return r.arrayBuffer();})).then(([regular,bold])=>({regular,bold})).catch(e=>{fontsPromise=null;throw e;});return fontsPromise;
}
$('download-pdf').onclick=async()=>{if(active)return;active=true;$('generate').disabled=true;$('download-pdf').disabled=true;$('download-pdf').textContent='準備 PDF 中…';
 try{const result=await askWorker({type:'pdf',report,fonts:await fonts()});downloadBlob(result.bytes,'application/pdf','時事填字樂_'+report.issue_date+'_'+report.generated_count+'份.pdf');}
 catch(e){$('progress').textContent='PDF 未產出：'+e.message;}
 finally{active=false;$('generate').disabled=false;$('download-pdf').textContent='下載 A4 PDF';$('download-pdf').disabled=report?.status!=='COMPLETE';}
};
ready.then(()=>{drawBank(true);$('issue-date').max=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());registerTools();});
function registerTools(){
 const context=document.modelContext;if(!context?.registerTool)return;const lifecycle=new AbortController();window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true});
 const register=tool=>{try{Promise.resolve(context.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{});}catch{}};
 register({name:'read_crossword_workbench',title:'讀取出題狀態',description:'讀取本期日期、候選題數、難易度、遊戲模式與目前產題狀態。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},
 execute:async input=>{if(!input||Object.keys(input).length)throw Error('不接受參數。');await ready;return {issue_date:packet.news.issue_date,news_candidates:packet.news.candidates.length,idiom_candidates:packet.idioms.length,max_editions:MAX_EDITIONS,difficulties:Object.keys(DIFFICULTY_LEVELS),modes:Object.keys(GAME_MODES),topics:Object.keys(GAME_TOPICS),status:report?.status??'NOT_GENERATED'};}});
 register({name:'generate_crossword_editions',title:'產生填字題目',description:'依目前題庫與指定難度、模式產生 1～15 份不重複填字題，並開啟線上闖關與預覽。',inputSchema:{type:'object',properties:{count:{type:'integer',minimum:1,maximum:MAX_EDITIONS},difficulty:{type:'string',enum:Object.keys(DIFFICULTY_LEVELS)},mode:{type:'string',enum:Object.keys(GAME_MODES)},topic:{type:'string',enum:Object.keys(GAME_TOPICS)}},required:['count'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},
 execute:async input=>{if(!input||!Number.isInteger(input.count)||input.count<1||input.count>MAX_EDITIONS)throw Error('份數需為 1～'+MAX_EDITIONS+'。');await ready;const gDiff=input.difficulty??$('game-difficulty').value,gMode=input.mode??$('game-mode').value,gTopic=input.topic??$('game-topic').value;$('game-difficulty').value=gDiff;$('game-mode').value=gMode;$('game-topic').value=gTopic;$('count').value=String(input.count);updateModePreview();return generate(input.count,gMode,gTopic,gDiff);}});
 register({name:'update_crossword_clues',title:'更新題目提示',description:'依候選題目識別碼修改多個提示，套用到目前題庫並清除舊預覽。',inputSchema:{type:'object',properties:{changes:{type:'array',minItems:1,maxItems:800,items:{type:'object',properties:{id:{type:'string'},clue:{type:'string'}},required:['id','clue'],additionalProperties:false}}},required:['changes'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},
 execute:async input=>{await ready;if(!input||Object.keys(input).length!==1||!Array.isArray(input.changes)||!input.changes.length||input.changes.length>800)throw Error('需提供提示修改清單。');const p=structuredClone(packet),pool=[...p.news.candidates,...p.idioms],ids=new Set();
 for(const change of input.changes){if(!change||Object.keys(change).length!==2||typeof change.id!=='string'||typeof change.clue!=='string'||!change.clue.trim()||ids.has(change.id))throw Error('提示修改格式錯誤。');const c=pool.find(c=>c.id===change.id);if(!c)throw Error('找不到題目 '+change.id);ids.add(change.id);c.clue=change.clue;}
 await applyPacket(p);switchPane('bank');return {updated:ids.size};}});
}
