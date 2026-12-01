import {contentSlot,selectionEventKey} from './content.mjs';
import {editorialAdmission,editorialReserve,validateEditorialSelection,editorialRewardFor,EXPERIENCED_PROFILE} from './editorial.mjs';
import {filterCandidateScope} from './news-policy.mjs';
import {BLOCK, checkCandidates, lengthBalance} from './model.mjs';
import {validatePuzzle} from './validator.mjs';
import {analyzeCandidates,explainUnselected} from './analysis.mjs';
import {anchorEvents,candidatePriority,selectionQuality,compareSelections,selectionDiagnostics,SELECTION_ORDER} from './selection.mjs';

export function solverSettings(options={}) {
 if (!options || typeof options!=='object' || Array.isArray(options)) throw new Error('options 必須是物件');
 const {target=12,minEntries=8,attempts=48,seed=1,sizes=[8,9,10],contentTargets,editorialPolicy=null,reserveEntries=0,backtrack=false,preferConnected=false}=options;
 if(!Number.isInteger(target)||target<2||target>14||!Number.isInteger(minEntries)||minEntries<2||minEntries>target) throw new Error('需符合 2 <= minEntries <= target <= 14');
 if(!Number.isInteger(attempts)||attempts<1||attempts>10000||(!Number.isSafeInteger(seed)||seed<0||seed>4294967295)) throw new Error('attempts 或 seed 不合法：seed 需為 0～4294967295 整數');
 if(!Array.isArray(sizes)||!sizes.length||Array.from(sizes).some((n,i)=>![8,9,10].includes(n)||(i&&n<=sizes[i-1]))) throw new Error('sizes 必須遞增且只包含 8、9、10');
 if(contentTargets!==undefined && (!contentTargets || Array.isArray(contentTargets) || typeof contentTargets!=='object' || Object.keys(contentTargets).length!==2 || Object.keys(contentTargets).some(k=>!['news','idiom'].includes(k)) || !['news','idiom'].every(k=>Number.isInteger(contentTargets[k])&&contentTargets[k]>=0) || contentTargets.news+contentTargets.idiom!==target))throw new Error('contentTargets 需含非負整數 news 與 idiom，總和等於 target');
 if(!Number.isSafeInteger(reserveEntries)||reserveEntries<0||reserveEntries>210)throw Error('reserveEntries 必須為 0～210 整數');
 if(typeof backtrack!=='boolean'||typeof preferConnected!=='boolean')throw Error('backtrack 與 preferConnected 必須是布林值');
 if(editorialPolicy!==null&&editorialPolicy!==EXPERIENCED_PROFILE)throw Error('未知選題規格');
 for(const key of Object.keys(options)) if(!['target','minEntries','attempts','seed','sizes','contentTargets','editorialPolicy','reserveEntries','backtrack','preferConnected'].includes(key)) throw new Error('未知 Solver 選項：'+key);
 return {target,minEntries,attempts,seed,sizes,editorialPolicy,reserveEntries,backtrack,preferConnected,...(contentTargets===undefined?{}:{contentTargets:{...contentTargets}})};
}

const chars = c => Array.from(c.word);
function rng(seed) { let s=seed>>>0; return () => {s=(Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296;}; }
function cells(candidate,p) { return chars(candidate).map((char,i)=>({r:p.row+(p.direction==='V'?i:0),c:p.col+(p.direction==='H'?i:0),char})); }

export function canPlace(board,placements,candidates,candidate,p) {
 if (!p || !['H','V'].includes(p.direction) || !Number.isSafeInteger(p.row) || !Number.isSafeInteger(p.col) || typeof candidate?.word!=='string' || Array.from(candidate.word).length<2 || Array.from(candidate.word).length>4) return false;
 const n=board.length, dr=p.direction==='V'?1:0, dc=p.direction==='H'?1:0;
 const letters=cells(candidate,p);
 if(letters.some(x=>x.r<0||x.c<0||x.r>=n||x.c>=n)) return false;
 const first=letters[0], last=letters.at(-1);
 const occupied=(r,c)=>board[r]?.[c]!==undefined && board[r][c]!==BLOCK;
 if(occupied(first.r-dr,first.c-dc)||occupied(last.r+dr,last.c+dc)) return false;
 for(const x of letters) {
  if(occupied(x.r,x.c)) {
   if(board[x.r][x.c]!==x.char) return false;
   for(const old of placements) if(old.direction===p.direction && cells(candidates.get(old.candidate_id),old).some(y=>y.r===x.r&&y.c===x.c)) return false;
  } else if(occupied(x.r-dc,x.c-dr)||occupied(x.r+dc,x.c+dr)) return false;
 }
 return true;
}

function countCrossings(board, candidate, p) {
 let crossings = 0;
 for (const x of cells(candidate, p)) if (board[x.r]?.[x.c] !== BLOCK) crossings++;
 return crossings;
}

function apply(state, candidate, p) {
 const board=state.board.map(row=>row.slice());
 for(const x of cells(candidate,p)) board[x.r][x.c]=x.char;
 return {board,placements:[...state.placements,{candidate_id:candidate.id,...p}],expected:[...state.expected,candidate]};
}

function pairs(pool, wordChars) {
 const result=[];
 for(let a=0;a<pool.length;a++) {
  const ca=wordChars.get(pool[a].id);
  for(let b=a+1;b<pool.length;b++) {
   const cb=wordChars.get(pool[b].id);
   for(let i=0;i<ca.length;i++) for(let j=0;j<cb.length;j++) if(ca[i]===cb[j]) {
    result.push({a:pool[a],b:pool[b],i,j,flip:false},{a:pool[a],b:pool[b],i,j,flip:true});
   }
  }
 }
 return result;
}

export function solve(candidates, options={}) {
 checkCandidates(candidates);
 const {target,minEntries,attempts,seed,sizes,contentTargets,editorialPolicy,reserveEntries,backtrack,preferConnected}=solverSettings(options);
 const scope=filterCandidateScope(candidates);
 const pool=[...scope.accepted].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const analysis=analyzeCandidates(candidates,{target,minEntries});
 const contentKind=contentSlot;
 if(contentTargets&&pool.some(c=>!['news','idiom'].includes(contentKind(c))))throw new Error('content_kind 需為 news 或 idiom');
 const anchors=new Set(anchorEvents(pool));
 const map=new Map(pool.map(c=>[c.id,c]));
 const wordChars=new Map(pool.map(c=>[c.id,chars(c)]));
 const templates=pairs(pool,wordChars), random=rng(seed);
 const neighbors=new Map(pool.map(c=>[c.id,new Set()]));
 if(reserveEntries)for(const t of templates){neighbors.get(t.a.id).add(t.b.id);neighbors.get(t.b.id).add(t.a.id);}
 const editorialFactCache=new WeakMap();

 function stepActions(state, size, rand) {
  const used=new Set(state.expected.map(c=>c.id));
  const reserveCache=new Map(),aliveDegrees=new Map();let aliveCrossable=0;
  if(reserveEntries)for(const c of pool)if(!used.has(c.id)){let degree=0;for(const id of neighbors.get(c.id))if(!used.has(id))degree++;aliveDegrees.set(c.id,degree);if(degree)aliveCrossable++;}
  const editorialReserveAllows=editorialReserve(pool.filter(c=>aliveDegrees.get(c.id)>0),target,reserveEntries,editorialPolicy,editorialFactCache);
  const assessReserve=items=>{
   if(!reserveEntries)return {allowed:true,loss:0};
   const key=items.length===1?items[0].id:items[0].id<items[1].id?items[0].id+'\0'+items[1].id:items[1].id+'\0'+items[0].id;
   if(reserveCache.has(key))return reserveCache.get(key);
   const removed=new Set(items.map(c=>c.id)),affected=new Set();let loss=0;
   for(const id of removed)for(const n of neighbors.get(id))if(!used.has(n)&&!removed.has(n))affected.add(n);
   const orphanIds=[];
   for(const n of affected){let lost=0;for(const id of removed)if(neighbors.get(n).has(id))lost++;if(lost===aliveDegrees.get(n)){loss++;orphanIds.push(n);}}
   const after=aliveCrossable-items.filter(c=>aliveDegrees.get(c.id)>0).length-loss;
   const result={allowed:after>=reserveEntries&&editorialReserveAllows(new Set([...removed,...orphanIds])),loss};reserveCache.set(key,result);return result;
  };
  const events=new Map();
  state.expected.forEach(c=>events.set(selectionEventKey(c),(events.get(selectionEventKey(c))??0)+1));
  const contentCounts={news:0,idiom:0};
  if(contentTargets)state.expected.forEach(c=>contentCounts[contentKind(c)]++);
  const editorialAllows=editorialAdmission(state.expected,target,editorialPolicy,editorialFactCache);
  const editorialRewards=editorialRewardFor(state.expected,target,editorialPolicy,editorialFactCache);
  const remaining=pool.filter(c=>!used.has(c.id)&&(events.get(selectionEventKey(c))??0)<2&&(!contentTargets||contentCounts[contentKind(c)]<contentTargets[contentKind(c)])&&editorialAllows([c])&&assessReserve([c]).allowed);
  const remainingIds=new Set(remaining.map(c=>c.id));

  // Inverted character index over currently placed words (preserves exact iteration order).
  const placedByChar=new Map();
  for(const old of state.placements) {
   const oc=map.get(old.candidate_id), dc=old.direction==='H'?1:0, dr=old.direction==='V'?1:0;
   const oChars=wordChars.get(oc.id);
   for(let k=0;k<oChars.length;k++) {
    const ch=oChars[k];
    let list=placedByChar.get(ch);
    if(!list){list=[];placedByChar.set(ch,list);}
    list.push({direction:old.direction,r:old.row+dr*k,c:old.col+dc*k});
   }
  }

  const actions=[];
  if(placedByChar.size) {
   for(const c of remaining) {
    const cChars=wordChars.get(c.id);
    // Group matches by placement order exactly as nested loops over state.placements -> oldCells -> chars(c)
    // Fast skip when candidate shares zero characters with current board:
    let sharesAny=false;
    for(let i=0;i<cChars.length;i++) if(placedByChar.has(cChars[i])) { sharesAny=true; break; }
    if(!sharesAny) continue;
    for(const old of state.placements) {
     const oc=map.get(old.candidate_id), dc=old.direction==='H'?1:0, dr=old.direction==='V'?1:0;
     const oChars=wordChars.get(oc.id);
     const direction=old.direction==='H'?'V':'H';
     for(let k=0;k<oChars.length;k++) {
      const xch=oChars[k], xr=old.row+dr*k, xc=old.col+dc*k;
      for(let i=0;i<cChars.length;i++) if(xch===cChars[i]) {
       const p={direction,row:xr-(direction==='V'?i:0),col:xc-(direction==='H'?i:0)};
       if(canPlace(state.board,state.placements,map,c,p)) actions.push({items:[{c,p}],connected:true});
      }
     }
    }
   }
  }

  const largePool=templates.length>4000;
  const needTemplates=state.expected.length+2<=target && (!largePool || actions.length<12);
  if(needTemplates) {
   const tLen=templates.length;
   const maxScan=largePool?(state.expected.length===0?640:200):tLen;
   const startIdx=largePool?Math.floor(rand()*tLen):0;
   const stride=largePool?997:1;
   let pairActions=0;
   for(let step=0;step<maxScan;step++) {
    const t=templates[(startIdx+step*stride)%tLen];
    if(!remainingIds.has(t.a.id)||!remainingIds.has(t.b.id)) continue;
    if(contentTargets) {
     const additions={news:0,idiom:0};additions[contentKind(t.a)]++;additions[contentKind(t.b)]++;
     if(['news','idiom'].some(k=>contentCounts[k]+additions[k]>contentTargets[k]))continue;
    }
    const ea=selectionEventKey(t.a), eb=selectionEventKey(t.b);
    if((events.get(ea)??0)+1+(ea===eb?1:0)>2 || (events.get(eb)??0)+1>2) continue;
    if(!editorialAllows([t.a,t.b])||!assessReserve([t.a,t.b]).allowed) continue;
    let admitted=0; const offset=Math.floor(rand()*size*size), capAdmitted=largePool?2:3;
    for(let pos=0;pos<size*size && admitted<capAdmitted;pos++) {
     const index=(pos+offset)%(size*size), r=Math.floor(index/size), c=index%size;
     const pa=t.flip?{direction:'V',row:r,col:c}:{direction:'H',row:r,col:c};
     const pb=t.flip?{direction:'H',row:r+t.i,col:c-t.j}:{direction:'V',row:r-t.j,col:c+t.i};
     if(!canPlace(state.board,state.placements,map,t.a,pa)) continue;
     const mid=apply(state,t.a,pa);
     if(!canPlace(mid.board,mid.placements,map,t.b,pb)) continue;
     actions.push({items:[{c:t.a,p:pa},{c:t.b,p:pb}],connected:state.expected.length===0}); admitted++; pairActions++;
    }
    if(largePool && pairActions>=160) break;
   }
  }

  if(!actions.length) return actions;
  const count=lengthBalance(state.expected).counts;
  for(const a of actions) {
   let reward=0; const projected={...count};
   for(const item of a.items) {const len=wordChars.get(item.c.id).length; reward+=target/3-projected[len]; projected[len]++;}
   const newAnchorEvents=new Set(a.items.filter(item=>anchors.has(item.c.event_id)&&!events.has(item.c.event_id)).map(item=>item.c.event_id));
   a.anchorGain=newAnchorEvents.size;
   let connectBonus=0;
   if(preferConnected&&state.expected.length>0) {
    connectBonus=a.connected?1.35:-0.75;
    if(a.items.length===1&&countCrossings(state.board,a.items[0].c,a.items[0].p)>=2)connectBonus+=0.9;
   }
   a.score=-assessReserve(a.items.map(x=>x.c)).loss*2/a.items.length+editorialRewards(a.items.map(x=>x.c))+reward/a.items.length + rand()*2 + a.items.reduce((n,item)=>n+candidatePriority(item.c),0)/a.items.length/200 + connectBonus;
   if(contentTargets)a.score+=a.items.reduce((sum,item)=>sum+(contentTargets[contentKind(item.c)]-contentCounts[contentKind(item.c)])/Math.max(1,contentTargets[contentKind(item.c)]),0)/a.items.length;
  }
  actions.sort((a,b)=>b.anchorGain-a.anchorGain||b.score-a.score);
  return actions;
 }

 function rescueStalledRollout(history, stalledState, size, subRand) {
  let bestRescue=stalledState;
  const last=history.at(-1);
  if(!last) return bestRescue;
  for(const alt of last.alternatives) {
   let cur=last.baseState;
   for(const item of alt.items) cur=apply(cur,item.c,item.p);
   while(cur.expected.length<target) {
    const acts=stepActions(cur,size,subRand);
    if(!acts.length) break;
    for(const item of acts[0].items) cur=apply(cur,item.c,item.p);
   }
   if(cur.expected.length>bestRescue.expected.length) bestRescue=cur;
   if(cur.expected.length===target && (!editorialPolicy||validateEditorialSelection(cur.expected,{profile:editorialPolicy,target}).valid)) return cur;
  }
  return bestRescue;
 }

 let best=null; const diagnostics=[];
 for(const size of sizes) {
  let bestHere=null, tries=0, largestAttemptCount=0;
  for(let attempt=0;attempt<attempts;attempt++) {
   tries++;
   let state={board:Array.from({length:size},()=>Array(size).fill(BLOCK)),placements:[],expected:[]};
   const history=[];
   while(state.expected.length<target) {
    const actions=stepActions(state,size,random);
    if(!actions.length) break;
    if(backtrack&&actions.length>1) history.push({baseState:state,alternatives:actions.slice(1,3)});
    for(const item of actions[0].items) state=apply(state,item.c,item.p);
   }
   if(backtrack && state.expected.length<target && state.expected.length>=Math.max(2,target-2) && history.length) {
    const subRand=rng((seed^Math.imul(size*10007+attempt+1,2654435761))>>>0);
    state=rescueStalledRollout(history,state,size,subRand);
   }
   largestAttemptCount=Math.max(largestAttemptCount,state.expected.length);
   if(state.expected.length>=minEntries&&(!editorialPolicy||validateEditorialSelection(state.expected,{profile:editorialPolicy,target}).valid)) {
    const validation=validatePuzzle(state);
    if(!validation.valid) throw new Error('Solver invariant failed: '+JSON.stringify(validation));
    if(!bestHere || compareSelections(state,bestHere,pool)<0) bestHere=state;
    const quality=selectionQuality(state.expected,pool);
    if(state.expected.length===target && !quality.missing_anchor_event_ids.length && (quality.length_balance.penalty===(target%3===0?0:4)||(editorialPolicy&&attempt>=7&&quality.length_balance.withinHalf))) break;
   }
  }
  diagnostics.push({size,attempts:tries,bestCount:largestAttemptCount,meetsMinimum:bestHere!==null, selection_quality:selectionQuality(bestHere?.expected??[],pool)});
  if(bestHere && (!best||compareSelections(bestHere,best,pool)<0)) best=bestHere;
  if(bestHere?.expected.length===target) break;
 }
 if(!best) {
  const quality=selectionQuality([],pool);
  return {status:'SEARCH_EXHAUSTED',puzzle:null,diagnostics,analysis,unselected:[...candidates], news_scope:{excludeEntertainment:true,excluded_candidates:scope.excluded},selection_quality:quality,selection_order:SELECTION_ORDER, selection_warnings:selectionDiagnostics(quality,pool,analysis,target), exclusions:explainUnselected(candidates,null,analysis), message:'搜尋預算內未找到達最低題數的合法盤；請參考候選分析，不代表數學上無解。'};
 }
 const selected=new Set(best.expected.map(c=>c.id));
 const validation=validatePuzzle(best);
 const quality=selectionQuality(best.expected,pool);
 return {status:best.expected.length===target?'SOLVED':'PARTIAL',puzzle:{schema_version:'1.0',...best}, validation,diagnostics,analysis,news_scope:{excludeEntertainment:true,excluded_candidates:scope.excluded},selection_quality:quality,selection_order:SELECTION_ORDER, selection_warnings:selectionDiagnostics(quality,pool,analysis,target),exclusions:explainUnselected(candidates,best,analysis), unselected:candidates.filter(c=>!selected.has(c.id)), message:best.expected.length===target?'已達目標題數':'合法但未達目標題數；可增加候選或搜尋次數'};
}
