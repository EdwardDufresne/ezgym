const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const S=process.argv[2];
for (const [w,h,tag] of [[411,964,'o'],[480,565,'c']]){
const p=await b.newPage({viewport:{width:w,height:h},hasTouch:true});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('file://'+S+'/dist/workout-session.html?at=cards');await p.waitForTimeout(300);
const tap=async sel=>{await p.click(sel);await p.waitForTimeout(380)};
const say=async n=>{await p.screenshot({path:`${S}/shots/${tag}-${n}.png`})};
const state=async()=>p.evaluate(()=>{const d=document.getElementById('drawer');document.getElementById('tab').click();const t=[...d.querySelectorAll('dd')].map(x=>x.textContent).join(' | ');document.getElementById('tab').click();return t});
const log=[];
await say('01-cards'); log.push(await state());
// swipe left on deck
const deck=await p.$('.deck'); const bb=await deck.boundingBox();
await p.mouse.move(bb.x+bb.width*0.8,bb.y+100); await p.mouse.down(); await p.mouse.move(bb.x+bb.width*0.2,bb.y+100,{steps:5}); await p.mouse.up(); await p.waitForTimeout(400);
log.push('after swipe: '+await state()); await say('02-swiped');
await tap('[data-a="prev"]'); await tap('[data-a="open"]'); log.push('open: '+await state());
await tap('[data-a="complete"]'); await tap('[data-a="complete"]'); await say('03-ring-rest');
await tap('[data-a="cards"]'); log.push('cards: '+await state()); await say('04-cards-mid');
await tap('[data-a="open"]');
for(let i=0;i<6;i++) await tap('[data-a="complete"]'); // to FSL1 ... partner row
await say('05-row-pb');
await tap('[data-a="openSwap"]'); await say('06-swap-sheet');
await tap('[data-a="swap"]'); await say('07-toast');
await tap('.ez-toast__x'); log.push('toast gone: '+!(await p.$('.ez-toast')));
for(let i=0;i<20;i++){ if(!(await p.$('[data-a="complete"]'))) break; const v=await state(); if(v.startsWith('Cards')) break; await tap('[data-a="complete"]'); }
log.push('after squat: '+await state()); await say('08-squat-done');
await tap('[data-a="next"]'); await tap('[data-a="next"]'); await say('09-add-card');
await tap('[data-a="open"]'); await say('10-add-sheet');
await tap('[data-a="add"]'); log.push('added: '+await state()); await say('11-added');
await tap('[data-a="endAsk"]'); await say('12-end-dialog');
await tap('[data-a="endConfirm"]'); await say('13-complete'); log.push('end: '+await state());
console.log(tag+'\n  '+log.join('\n  ')+'\n  errors: '+(errs.join(' | ')||'none')); await p.close();}
await b.close();})();
