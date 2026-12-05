/* Visual-only opening 1v1 Murmillo special. Run from the repo with Playwright. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {chromium}=require('playwright');
const server=spawn('python',['-u','-m','http.server','0','--bind','127.0.0.1','--directory','public'],{stdio:['ignore','pipe','ignore']});
(async()=>{
 const [line]=await once(server.stdout,'data'),port=String(line).match(/port (\d+)/)?.[1];assert(port);
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const capture=async baseline=>{
   const page=await browser.newPage({viewport:{width:1280,height:720}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   if(baseline)await page.route('**/index.html?__arena_qa=1',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(baseline)}));
   await page.goto('http://127.0.0.1:'+port+'/index.html?__arena_qa=1',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.__arenaQA?.assetsReady(),undefined,{timeout:45000});
   await page.evaluate(()=>{window.requestAnimationFrame=()=>0;});
   const result={};
   for(const outcome of ['miss','guard','hit','otherClass']){
    result[outcome]=await page.evaluate(outcome=>{
     const q=__arenaQA;
     document.querySelector('#classChoice').value=outcome==='otherClass'?'thraex':'murmillo';
     document.querySelector('#opponentChoice').value='retiarius';
     window.CapuaVenue?.select?.('colosseum');
     q.start('new');const s=q.state,[f,e]=[s.player,s.enemy];
     Object.assign(s,{phase:'fight',paused:false,entrance:null,fx:true,cameraKick:null,cinematic:null});
     Object.assign(f,{x:410,dead:false,st:100,cd:0,attackCD:0,stagger:0,face:1,guard:false});
     Object.assign(e,{x:outcome==='miss'?1090:650,hp:100,maxHp:100,st:100,face:-1,invuln:0,dodge:0,
      dead:false,guard:outcome==='guard',parry:0,stagger:0});
     q.attack(f,e,true,false);
     const live=[f.x,e.x,e.hp,f.st,e.st,f.attackCD,f.cd,e.stagger,e.action,e.specialRecoil?.kind??null,s.score];
     const lunge=f.specialLunge;
     const visualResults={};
     for(const time of [.02,.115,.20,.32,.50]){
      lunge.t=lunge.total-time;f.actionT=f.actionDuration-time;
      q.render();
      const p=q.debugFighter(f);
      visualResults[time]={pose:p.pose,visible:p.count>50,dx:p.renderTransform.dx};
     }
     return {live,visualResults,tag:lunge.duelBeat??null,cinematic:s.cinematic?.kind??null,
      charge:s.sparks.find(x=>x.layer==='back')?.alpha??null,
      guard:s.sparks.find(x=>x.sequence==='guard')?.w??null,notice:s.notice,quietBlock:!!e.hitVisual?.duelBlockBeat,
      miss:s.sparks.some(x=>x.sequence==='slash'&&x.alpha===.48)};
    },outcome);
    if(process.env.DUEL_QA_SHOTS&&outcome!=='otherClass'){
     await page.locator('#battle').screenshot({path:process.env.DUEL_QA_SHOTS+'/'+(baseline?'before':'after')+'-'+outcome+'.png'});
    }
   }
   assert.deepEqual(errors,[]);await page.close();return result;
  };
  const after=await capture(null);
  for(const k of ['miss','guard','hit']){
   assert.equal(after[k].tag,k);assert.equal(after[k].visualResults[.02].pose,'guard');assert.equal(after[k].visualResults[.115].pose,'special');
   assert(Object.values(after[k].visualResults).every(v=>v.visible),'approved sprite never blanks');
   assert.equal(after[k].charge,.39);
  }
  assert(after.guard.visualResults[.32].dx<after.hit.visualResults[.32].dx-10,'block rebounds before stance returns');
  assert(after.miss.visualResults[.32].dx>after.hit.visualResults[.32].dx+6,'miss holds the follow-through');
  assert.equal(after.guard.guard,510);assert.equal(after.guard.notice,'GUARDED');assert(after.guard.quietBlock);assert(after.miss.miss);
  assert.equal(after.miss.cinematic,null);assert.equal(after.guard.cinematic,null);
  assert.equal(after.hit.cinematic,'special');
  assert.equal(after.otherClass.tag,null);assert.equal(after.otherClass.visualResults[.02].pose,'special');
  if(process.env.DUEL_BASELINE_HTML){
   const before=await capture(process.env.DUEL_BASELINE_HTML);
   for(const k of Object.keys(after))assert.deepEqual(after[k].live,before[k].live,'original gameplay unchanged for '+k);
   assert.deepEqual(after.otherClass,before.otherClass,'all other class visuals unchanged');
   assert(before.hit.visualResults[.02].dx>after.hit.visualResults[.02].dx,'there is an actual on-screen hold');
  }
  console.log('PASS: visible preparation, brief sweep, guarded rebound and miss follow-through; clean contact keeps its cinematic; same gameplay state before/after.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.kill());
