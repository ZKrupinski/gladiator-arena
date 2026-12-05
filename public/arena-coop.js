(function(root){
 'use strict';
 const C=root.ArenaCoopCore,escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const commandSeconds=(until,now)=>Math.ceil(Math.max(0,until-now-1e-9));
 let current=null;
 // A painted death animation plays once and holds its final frame.
 // Eight-frame champion art runs at 10 FPS; other atlases expose their fixed
 // death pose through the same 'death' action.
 function deathFrame(u,time){
  if(!Number.isFinite(u?.deathAt)||!Number.isFinite(time))return 7;
  return Math.max(0,Math.min(7,Math.floor((time-u.deathAt)*10)));
 }
 // Depth scale is a single camera projection AFTER studio-authored art size.
 // The REAL 5v5 playable Y bounds are 395..675 (not just spawn Y 405..653).
 // This affects sprite, trail, foot offsets, icon and raster FX AND neutral collision together;
 // it never touches collision or stored per-look size.
 const LINK_LEAD_SECONDS=.28,LINK_FINISH_SECONDS=.34;
 const COOP_CAMERA_BODY_ZOOM=.60,COOP_FAR_Y=395,COOP_NEAR_Y=675,COOP_FAR_SCALE=.70;
 const perspectiveScale=y=>root.SpartacusBodyCollision?.depth?.('coop',y)??(
  COOP_FAR_SCALE+(1-COOP_FAR_SCALE)*Math.max(0,Math.min(1,(y-COOP_FAR_Y)/(COOP_NEAR_Y-COOP_FAR_Y)))
 );
 function open(allies,enemies,{onFinish,onClose,seed}={}){
  if(current)return false;
  const sim=C.create(allies,enemies,{seed}),host=document.createElement('section');
  // Champion death consists of eight asynchronously loaded drawings.
  // Start loading on arena entry so the first KO does not briefly show idle.
  if(root.ChampionMurmillo?.frame&&sim.units.some(u=>u.side==='ally'&&u.appearance===root.ChampionMurmillo.variant))
   root.ChampionMurmillo.frame('death',0);
  host.className='arena-coop';host.setAttribute('aria-label','5vs5 실시간 협동전투');
  const previousFocus=document.activeElement,oldOverflow=document.body.style.overflow;
  const state={sim,host,frame:0,last:0,eventId:0,fx:[],paused:false,settled:false,flash:0,nextCinematicAt:0,cinematic:null,focusFrame:null, director:root.ArenaCoopCamera?.create?.()||null,lens:{zoom:1,x:640,y:360}};current=state;
  host.innerHTML='<div class="coop-hud"><header class="coop-header"><h1>5:5 <span>협동전투</span></h1><div class="coop-clock" aria-label="남은 시간">2:00</div><div class="coop-header-actions"><button data-pause type="button">일시정지</button><button data-exit type="button">철수</button></div></header>'+
   '<div class="coop-scoreboard" aria-label="전투중 아군·적군을 지정하는 썸네일 전술 패널"><div class="coop-team coop-allies" role="group" aria-label="아군 썸네일 · 누르면 즉시 엄호"></div><div class="coop-versus" aria-hidden="true">VS</div><div class="coop-team coop-enemies" role="group" aria-label="적군 썸네일 · 누르면 즉시 집중공격"></div></div>'+
   '<div class="coop-tactics"><div class="coop-orders" role="group" aria-label="전원 전술"><button data-formation type="button" title="아군 전체 피해 감소 · 패링 강화">방어진형 <small class="coop-order-state" aria-label="방어진형 상태"></small></button><button data-flank type="button" title="아군 전체 4.5초 돌진">양익 돌파 <small class="coop-order-state" aria-label="양익 돌파 상태"></small></button><button data-rally type="button" title="연계 60 소모 · 전원 협공">연계 총공세</button><div class="coop-gauge"><label for="coop-team-meter">연계 <b data-meter>25 / 100</b></label><progress id="coop-team-meter" max="100" value="25"></progress></div></div>'+
   '<p class="coop-sr">파란 초상화는 아군 엄호, 붉은 초상화는 적군 집중 공격. 전술 버튼은 아군 전체에 적용됩니다.</p></div>'+
   '<div class="coop-callout" role="status"></div><div class="coop-log coop-sr" aria-label="최근 전투 상황"></div></div>'+
   '<div class="coop-field"><canvas class="coop-stage" width="1280" height="720" aria-label="열 명이 동시에 싸우는 전장. 위쪽 버튼으로 명령할 수 있습니다."></canvas></div>'+
   '<div class="coop-pause-layer" hidden><strong>전투 일시정지</strong><span>명령과 전투 시간이 함께 멈춥니다.</span><button data-resume>계속하기</button></div>'+
   '<div class="coop-modal" hidden></div>';
  document.body.append(host);document.body.style.overflow='hidden';
  const $=q=>host.querySelector(q),canvas=$('.coop-stage'),ctx=canvas.getContext('2d'),bg=new Image();
  bg.src='assets/new-era/arena.webp';
  const field=$('.coop-field');
  // Keep the 1280×720 combat world. Extra landscape viewport area extends
  // only the painted stands/sand, never the characters, camera or hit space.
  let projection={scale:1,x:0,y:0,left:0,top:0,right:1280,bottom:720};
  function fitStage(){
   const w=field.clientWidth||1280,h=field.clientHeight||720;
   const landscape=w>=h;
   const density=Math.min(root.devicePixelRatio||1,1.5,1920/w,1080/h);
   const width=landscape?Math.round(w*density):1280;
   const height=landscape?Math.round(h*density):720;
   if(canvas.width!==width)canvas.width=width;
   if(canvas.height!==height)canvas.height=height;
   const scale=Math.min(width/1280,height/720);
   const x=(width-1280*scale)/2,y=(height-720*scale)/2;
   projection={scale,x,y,left:-x/scale,top:-y/scale,right:(width-x)/scale,bottom:(height-y)/scale};
   host.classList.toggle('coop-landscape',landscape);
  }
  // ResizeObserver also catches mobile browser chrome changing the viewport.
  const stageResize=typeof root.ResizeObserver==='function'?new root.ResizeObserver(fitStage):null;
  stageResize?.observe(field);
  if(!stageResize)root.addEventListener('resize',fitStage);
  fitStage();
  for(const side of ['ally','enemy']){
   const team=$(side==='ally'?'.coop-allies':'.coop-enemies');
   team.innerHTML=sim.units.filter(u=>u.side===side).map(u=>
     '<button class="coop-unit" type="button" data-unit="'+u.id+'" aria-label="'+escape(u.name)+(side==='ally'?' 즉시 엄호':' 즉시 집중 공격')+'" aria-pressed="false">'+
     '<canvas class="coop-thumb" width="112" height="104" data-thumb="'+u.id+'" aria-hidden="true"></canvas>'+
     '<span class="coop-unit-info"><span class="coop-unit-name">'+escape(u.name)+'</span><progress aria-label="체력" max="'+u.maxHp+'" value="'+u.hp+'"></progress>'+
     '<small class="coop-unit-state"></small></span></button>').join('');
  }
  const allyCards=new Map(sim.units.filter(u=>u.side==='ally').map(u=>[u.id,$('[data-unit="'+u.id+'"]')]));
  const chainCues=[];
  function renderChainCue(time,hidden){
   if(hidden)chainCues.length=0;
   for(let i=chainCues.length-1;i>=0;--i)if(time>=chainCues[i].end)chainCues.splice(i,1);
   for(const [id,card] of allyCards){
    let phase='';
    for(let i=chainCues.length-1;i>=0;--i){
     const cue=chainCues[i];
     if(time<cue.change&&id===cue.initiator){phase='lead';break;}
     if(time>=cue.change&&id===cue.finisher){phase='finish';break;}
    }
    if(phase){if(card.dataset.chainCue!==phase)card.dataset.chainCue=phase;}
    else if(card.dataset.chainCue)delete card.dataset.chainCue;
   }
  }
  // Approved roster art. Only human opponents are mirrored for confrontation.
  function paintThumbnails(){
   for(const u of sim.units){
    const canvas=$('[data-thumb="'+u.id+'"]');if(!canvas)continue;
    const sprite=u.side==='ally'?
      (root.LudusBridge?.squadSprite?.(u,'idle',0)||root.LudusBridge?.portrait?.(u.index)):
      (u.beastType?root.ArenaBeasts?.portrait?.(u.beastType):
       root.LudusBridge?.practiceEnemySprite?.(u.look,'idle'));
    if(!sprite?.width&&!sprite?.naturalWidth)continue;
    const flip=u.side==='enemy'&&!u.beastType;
    if(root.ArenaPortraitFit?.draw?.(canvas,sprite,{inset:.055,flipX:flip}))continue;
    const c=canvas.getContext('2d');if(!c)continue;
    const w=canvas.width,h=canvas.height,sw=sprite.naturalWidth||sprite.width,sh=sprite.naturalHeight||sprite.height;
    const scale=Math.min(w*.9/sw,h*.9/sh);
    c.clearRect(0,0,w,h);c.save();if(flip){c.translate(w,0);c.scale(-1,1);}
    try{c.drawImage(sprite,(w-sw*scale)/2,h-sh*scale*.98,sw*scale,sh*scale);}catch(_){}
    c.restore();
   }
  }
  paintThumbnails();
  function tell(text,kind=''){const callout=$('.coop-callout');callout.textContent=text;
   callout.dataset.kind=['rescue','ambush','chase','bait'].includes(kind)?kind:'';
   state.calloutUntil=sim.time+(kind?2.2:2.8);}
  function pause(value){state.paused=value;sim.paused=value;$('.coop-pause-layer').hidden=!value;$('[data-pause]').textContent=value?'계속하기':'일시정지';}
  function sound(kind){root.ArenaAudio?.play?.(kind,{gain:.55});}
  host.addEventListener('click',e=>{
   const unit=e.target.closest('[data-unit]');
   if(unit&&!sim.result){const u=sim.units.find(v=>v.id===unit.dataset.unit);if(!u||u.dead)return;
    const action=u.side==='ally'?'cover':'focus',ready=u.side==='ally'?sim.coverReady:sim.focusReady;
    if(C.command(sim,action,u.id)){
     tell((u.side==='ally'?'아군 엄호 지정 · ':'집중 공격 지정 · ')+u.name+(u.side==='ally'?' (7초)':' (6초)'));
     sound(u.side==='ally'?'guard':'parry');
    }else tell(state.paused?'일시정지 중 · 전투 재개 후 지정 가능':'전술 재사용 '+commandSeconds(ready,sim.time)+'초 남음');
   }
  });
  $('[data-formation]').onclick=()=>{if(C.command(sim,'formation')){tell('방어진형! 전체 아군 방어 및 패링 강화 · 5초');sound('guard');}else tell('방어진형 재사용 대기 중');};
  $('[data-flank]').onclick=()=>{if(C.command(sim,'flank')){tell('양익 돌파! 전원 돌진 · 4.5초');sound('dash');}else tell('양익 돌파 재사용 대기 중');};
  $('[data-rally]').onclick=()=>{if(C.command(sim,'rally')){tell('연계 총공세! 전원 협공');sound('heavy_swing');}else tell('연계 60이 필요합니다.');};
  $('[data-pause]').onclick=()=>{if(!sim.result)pause(!state.paused);};
  $('[data-resume]').onclick=()=>pause(false);
  function close(){
   cancelAnimationFrame(state.frame);stageResize?.disconnect();root.removeEventListener('resize',fitStage);document.removeEventListener('visibilitychange',visibility);
   document.removeEventListener('keydown',keys);root.removeEventListener('beforeunload',unload);
   root.ArenaAudio?.leave?.();host.remove();document.body.style.overflow=oldOverflow;current=null;
   onClose?.();if(previousFocus?.isConnected)previousFocus.focus();
  }
  function results(){
   if(state.settled)return;state.settled=true;
   renderChainCue(sim.time,true);
   const result=sim.result;let reward;
   try{reward=onFinish?.(result)||{};}catch(error){console.error('COOP_SETTLEMENT_FAILED',error);reward={error:'결과 저장에 실패했습니다. 저장 공간을 확인하세요.'};}
   root.ArenaAudio?.endMatch?.(result.win);const modal=$('.coop-modal');modal.hidden=false;
   const reason=result.reason==='retreat'?'자진 철수':result.reason==='timeout'?'제한 시간 · 팀 잔여 체력 비율 판정':result.win?'상대팀 전투 불능':'아군 전투 불능';
   modal.innerHTML='<section class="coop-result" role="dialog" aria-modal="true" aria-label="협동전 결과"><small>CONCORDIA · RESULT</small><h2>'+ (result.reason==='retreat'?'전투 철수':result.win?'협동전 승리':'협동전 패배')+'</h2><p>'+reason+' · '+Math.ceil(result.time)+'초 · 협동 '+result.teamwork+'회</p><div class="coop-prize">'+escape(reward.error||('보상 +'+(reward.gold||0)+' D · 명예 +'+(reward.glory||0)))+'</div><div class="coop-result-list">'+result.units.filter(u=>u.side==='ally').map(u=>{
    const r=reward.heroes?.find(h=>h.index===u.index);
    return '<div><strong>'+escape(u.name)+'</strong><span>피해 '+u.damage+' · 협공 '+u.assists+' · 방어 '+u.blocks+'</span><small>EXP +'+(r?.xp||0)+' · 부상 '+(r?.injury??'—')+' · 피로 '+(r?.fatigue??'—')+'</small>'+
      (r?.levels?'<strong style="color:#fff0a1;text-shadow:0 0 14px #f2c54a;font-size:18px">✦ LEVEL UP! Lv.'+r.level+' (+'+r.levels+')</strong>':'')+'</div>';
   }).join('')+'</div><p data-save-note>'+escape(reward.error?'':reward.saved===false?'저장 실패 · 이 화면을 유지하고 저장 재시도를 눌러주세요.':'결과 저장 완료 · 일반 결투 진행도는 유지됩니다.')+'</p>'+(reward.saved===false?'<button data-retry>저장 재시도</button>':'')+'<button data-back>편성 화면으로</button></section>';
   modal.querySelector('[data-back]').onclick=close;
   modal.querySelector('[data-retry]')?.addEventListener('click',e=>{if(reward.retry?.()){e.target.textContent='저장 완료';e.target.disabled=true;modal.querySelector('[data-save-note]').textContent='결과 저장 완료 · 일반 결투 진행도는 유지됩니다.';}});
   modal.querySelector('button').focus();
  }
  $('[data-exit]').onclick=()=>{
   if(sim.result)return;const wasPaused=state.paused;pause(true);const modal=$('.coop-modal');modal.hidden=false;
   modal.innerHTML='<section class="coop-result" role="dialog" aria-modal="true" aria-label="철수 확인"><h2>전투에서 철수할까요?</h2><p>승리 보상 없이 종료합니다.<br>출전 피로와 현재까지 받은 부상은 저장됩니다.</p><button data-stay>전투 계속</button><button data-retreat>철수 확정</button></section>';
   modal.querySelector('[data-stay]').onclick=()=>{modal.hidden=true;pause(wasPaused);};
   modal.querySelector('[data-retreat]').onclick=()=>{C.finish(sim,'retreat');results();};modal.querySelector('[data-stay]').focus();
  };
  function visibility(){if(document.hidden&&!sim.result)pause(true);}
  function unload(e){if(!sim.result){e.preventDefault();e.returnValue='';}}
  function keys(e){
   if(e.key==='Tab'){const scope=!$('.coop-modal').hidden?$('.coop-modal'):host;
    const buttons=Array.from(scope.querySelectorAll('button:not(:disabled)')).filter(b=>b.getClientRects().length);
    if(buttons.length&&(e.shiftKey&&document.activeElement===buttons[0]||!e.shiftKey&&document.activeElement===buttons.at(-1))){e.preventDefault();buttons[e.shiftKey?buttons.length-1:0].focus();}}
   if(e.key==='Escape'&&!sim.result&&$('.coop-modal').hidden){e.preventDefault();pause(!state.paused);}
  }
  document.addEventListener('visibilitychange',visibility);document.addEventListener('keydown',keys);root.addEventListener('beforeunload',unload);
  function art(u,pose,tick){return u.side==='ally'?root.LudusBridge.squadSprite(u,pose,tick):root.LudusBridge.practiceEnemySprite(u.look,pose);}
  const rhythm=root.ArenaHeavyRhythm,heavyEnds=new Map(),heavyBlocks=new Map();
  const clamp01=n=>Math.max(0,Math.min(1,n));
  function drawUnit(u){
   const flight=u.flight,flightT=flight?Math.max(0,Math.min(1,(sim.time-flight.at)/flight.duration)):1;
    const airborne=flight&&flightT<1;
   const recover=heavyEnds.get(u.id),age=recover?sim.time-recover.time:Infinity;
   const beatClass=u.beastType?'beast':u.cls;
   const aim=rhythm&&u.attack?.special?rhythm.aim(1-u.attack.remaining/u.attack.total,beatClass):null;
   const active=aim||rhythm&&!u.attack&&age>=0&&age<.32;
   const regularPose=airborne?'hit':u.hit>0?'hit':u.evade>0?'dodge':u.guard>0?'guard':u.attack||u.swing>0?'attack':u.moving?'walk':'idle';
   const heavyPose=!u.dead&&active&&regularPose==='attack';
   const pose=u.dead?'death':heavyPose?(aim?.quiet?rhythm.profile(beatClass).prep:u.beastType?'attack':'special'):regularPose;
   const progress=heavyPose?(aim?(aim.quiet?0:.55*aim.progress):.55+.45*clamp01(age/.32)):
    u.dead?1:u.attack?.total? .4*(1-u.attack.remaining/u.attack.total):u.swing>0?.4+.6*(1-u.swing/.4):pose==='hit'?1-u.hit/.24:(sim.time*.8)%1;
   const action=pose==='attack'?(u.cls==='retiarius'?'thrust':'slash'):pose;
   const heavyX=heavyPose?(aim?aim.progress*14:14*(1-clamp01(age/.32))+rhythm.recovery(beatClass,recover.outcome,age)*116):0;
   const look=root.PracticeScaleProfiles?.look?.(u,root.LudusBridge?.state?.()?.roster)||u.look,
    profile=root.PracticeVisualProfiles?.resolve(look,action)||{x:0,y:0,scale:1};
   const motion=u.dead?{x:0,y:0}:(root.PracticeVisualProfiles?.sampleMotion(profile,progress)||{x:0,y:0});
   const tick=u.dead?deathFrame(u,sim.time):pose==='attack'||pose==='special'?Math.floor(progress*7):sim.time*8;
   const image=art(u,pose,tick),idle=art(u,'idle',0);if(!image||!idle?.height)return;
   const basis=root.LudusBridge?.practiceNominal?.(u);
   const sourceScale=basis?.width>0&&basis?.height>0?
    root.PracticeScaleProfiles?.cellPixels?.(look,basis.width,basis.height,202):0;
   const z=COOP_CAMERA_BODY_ZOOM,depth=perspectiveScale(u.y),k=(sourceScale||
    root.PracticeScaleProfiles?.framePixels?.(look,idle.height,202)||
    202/idle.height*(root.PracticeScaleProfiles?.scale?.(look)||1))*z*profile.scale;
   const reduced=!!root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
   const body=root.ArenaMotion?.pose?.(u,sim.time,reduced)||{x:0,y:0,tilt:0};
   const impact=root.ArenaMotion?.visual?.(u,reduced,true)||{scale:1,flash:0};
   const hitOffset=root.ArenaMotion?.hitOffset?.(u,reduced,true)||{x:0,y:0};
   const frame=root.LudusBridge.practiceFrame(u,pose),px=frame?.canvas===image&&Number.isFinite(frame.pivotX)?frame.pivotX:image.width/2,py=frame?.canvas===image&&Number.isFinite(frame.footY)?frame.footY:image.height;
   const flightX=airborne?(flight.fromX-u.x)*Math.pow(1-flightT,1.6):0;
   const flightY=airborne&&!flight.reduced?-4*flight.height*flightT*(1-flightT):0;
   // First translate to the fixed world foot, then scale only this fighter.
   // Keeps parry flight, pose frames and trails on the same perspective plane.
   ctx.save();
   ctx.translate(u.x+flightX,u.y+flightY*depth);
   ctx.scale(depth,depth);
   ctx.translate(hitOffset.x*COOP_CAMERA_BODY_ZOOM,hitOffset.y*COOP_CAMERA_BODY_ZOOM);
   ctx.translate(((profile.x+motion.x)*z+(reduced?heavyX*.35:heavyX))*u.face,((root.PracticeScaleProfiles?.foot(look)||0)+profile.y+motion.y)*z);
   if(airborne&&!flight.reduced&&!u.dead)ctx.rotate(u.face*.11*Math.sin(Math.PI*flightT));
   if(!u.dead){if(!airborne)ctx.translate(body.x,body.y);ctx.rotate(airborne?0:body.tilt||0);ctx.scale(impact.scale||1,impact.scale||1);}
   ctx.scale(u.face,1);
   if(!u.dead&&!airborne&&u.recoilAt!==undefined&&sim.time-u.recoilAt<.58){
    const life=1-(sim.time-u.recoilAt)/.58;
    for(const [t,alpha] of [[0,.14],[.25,.23],[.5,.36],[.75,.48]]){
     ctx.globalAlpha=life*alpha;
     ctx.drawImage(image,-px*k+(u.recoilFromX-u.x)*(1-t)*u.face,-py*k,image.width*k,image.height*k);
    }
   }
   if(airborne&&!flight.reduced){
    for(const [fraction,alpha] of [[.3,.12],[.58,.21],[.81,.28]]){
     const previous=Math.max(0,flightT-fraction*.16),priorX=(flight.fromX-u.x)*Math.pow(1-previous,1.6);
     const priorY=-4*flight.height*previous*(1-previous);
     ctx.globalAlpha=alpha*(1-flightT*.45);
     ctx.drawImage(image,-px*k+(priorX-flightX)*u.face,-py*k+(priorY-flightY),image.width*k,image.height*k);
    }
   }
   if(u.dash>0&&!u.dead&&!airborne){
    for(const [offset,alpha] of [[-69,.12],[-38,.23]]){
     ctx.globalAlpha=alpha*Math.min(1,u.dash/.25);
     ctx.drawImage(image,-px*k+offset,-py*k,image.width*k,image.height*k);
    }
   }
   const paintActor=alpha=>{ctx.globalAlpha=alpha;ctx.drawImage(image,-px*k,-py*k,image.width*k,image.height*k);};
   const blocked=sim.time-(heavyBlocks.get(u.id)??-Infinity)<.32;
   paintActor(1);root.ArenaMotion?.drawHitFlash?.(ctx,impact.flash*(blocked?(rhythm?.BLOCK_FLASH??1):1),paintActor);ctx.restore();
   if(!u.dead){
    const signals=root.ArenaCombatSignals,rivals=sim.units.filter(v=>v.side!==u.side&&!v.dead);
    const opponent=rivals.find(v=>v.id===u.target)||
      rivals.sort((a,b)=>Math.hypot(a.x-u.x,a.y-u.y)-Math.hypot(b.x-u.x,b.y-u.y))[0];
    const headY=u.y+flightY*depth-Math.min(225*depth,Math.max(93*depth,image.height*k*depth))-21*depth;
    if(!u._levelFx)signals?.drawAdvantage?.(ctx,u,opponent,{x:u.x+flightX,y:headY,time:sim.time,size:20*depth});
    signals?.drawLevelUp?.(ctx,u,{x:u.x+flightX,y:headY,time:sim.time,scale:depth});
   }
  }
  // Painted-only 5v5 battlefield: no procedural paths, rings, outlines,
  // dotted tactical beams, primitive impact bursts or canvas damage text.
  // Preserve approved sprites, directional PNG impact effects and the HUD.
  function draw(){
   const {scale,x,y,left,top,right,bottom}=projection;
   ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
   ctx.setTransform(scale,0,0,scale,x,y);
   const reduced=!!root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
   const shot=root.ArenaCombatFeel?.sample?.(state,{reduced,team:true})||{x:0,y:0,angle:0,zoom:1};
   const lens=state.lens||{zoom:1,x:640,y:360};
   // One WORLD camera for the backdrop, corpses, fighters and all raster effects.
   ctx.save();ctx.translate(640,360);ctx.scale(lens.zoom,lens.zoom);ctx.translate(-lens.x,-lens.y);
   // Keep a readable horizon: a very small nudge only during push-in shots.
   const vibration=Math.min(.46,Math.max(0,(lens.zoom-1)/.04));
   ctx.translate((shot.x||0)*vibration,(shot.y||0)*vibration);
   // 5v5 has its own two-depth-lane ground plane, distinct from Capua's single court.
   // Extend the original Colosseum painting around the original horizon.
   // Keep the two ground-depth lanes and all actor proportions intact.
   const lx=left<-.5?left-32:0,rx=right>1280.5?right+32:1280;
   const ty=top<-.5?top-24:0,by=bottom>720.5?bottom+24:720;
   if(bg.complete&&bg.naturalWidth){
    const horizon=bg.naturalHeight*.76;
    ctx.drawImage(bg,0,0,bg.naturalWidth,horizon,lx,ty,rx-lx,350-ty);
    ctx.drawImage(bg,0,horizon,bg.naturalWidth,bg.naturalHeight-horizon,lx,350,rx-lx,by-350);
   }else{ctx.fillStyle='#69503b';ctx.fillRect(lx,ty,rx-lx,by-ty);}
   // Every raster effect and its owner share one world-depth painter order.
   // A distant slash cannot cover a closer gladiator just because FX are late.
   const units=C.depthOrder(sim.units),items=units.map((u,i)=>({
    y:u.y,priority:0,serial:i,paint:()=>drawUnit(u)
   }));
   for(const e of state.fx){
    const age=sim.time-e.time;
    const guarded=rhythm&&!e.heavyBeast&&e.heavy==='guard',heavyMiss=rhythm&&!e.heavyBeast&&e.heavy==='miss';
    const missOnly=heavyMiss&&e.type==='miss';
    const duration=missOnly?.25:.52;
    if(age>=duration||guarded&&e.type!=='guard'||
       !missOnly&&!['hit','net-hit','guard','dodge','assist','parry','counter','riposte','rescue','ambush','push'].includes(e.type))continue;
    const target=sim.units.find(u=>u.id===e.target),source=sim.units.find(u=>u.id===e.source);
    const owner=missOnly?source:['parry','guard','dodge'].includes(e.type)?(source||target):(target||source);
    items.push({y:owner?.y??e.y,priority:1,serial:items.length,paint:()=>{
     const kind=missOnly?rhythm.profile(source?.cls).missFx:e.type==='guard'?'guard':e.type==='dodge'?'dash':['parry','counter','riposte','rescue'].includes(e.type)?'parry':
      ['ambush','push'].includes(e.type)?'special':'hit';
     const big=['counter','riposte','rescue','ambush','push'].includes(e.type);
     const face=owner?.face<0?-1:1;
     const appearance=owner?(root.PracticeScaleProfiles?.look?.(owner,root.LudusBridge?.state?.()?.roster)||owner.look):null;
     const action=missOnly?'special':['parry','guard','dodge'].includes(e.type)?e.type:kind==='special'?'special':'hit';
     const authored=root.PracticeVisualProfiles?.resolve?.(appearance,action);
     const chosen=authored?.effect?.kind==='none'?'none':missOnly||guarded?kind:
      authored?.effect?.kind&&authored.effect.kind!=='auto'?authored.effect.kind:kind;
     if(chosen==='none')return;
     const depth=owner?perspectiveScale(owner.y):1,zoom=COOP_CAMERA_BODY_ZOOM*depth;
     const flight=owner?.flight;
     const ft=flight?Math.max(0,Math.min(1,(sim.time-flight.at)/Math.max(.01,flight.duration))):1;
     const bodyX=owner?owner.x+(ft<1?(flight.fromX-owner.x)*Math.pow(1-ft,1.6):0):e.x;
     const bodyY=owner?owner.y+(ft<1&&!flight.reduced?-4*flight.height*ft*(1-ft)*depth:0):e.y;
     const foot=appearance?(root.PracticeScaleProfiles?.foot?.(appearance)||0):0;
     const geometry=root.PracticeVisualProfiles?.effectGeometry?.({
      kind:chosen,baseX:bodyX+face*(kind==='hit'?0:52*zoom),
      baseY:bodyY+(-113+foot)*zoom,face,zoom,pose:authored,progress:.5
     });
     const size=guarded?.68:missOnly?.78:1;
     root.ArenaRasterFX?.draw?.(ctx,chosen,geometry?.x??(missOnly?bodyX+face*62: e.x),geometry?.y??(missOnly?bodyY-80:e.y-80),
      (geometry?.width??(big?305:180)*depth)*size,(geometry?.height??(big?270:166)*depth)*size,
      age/duration,(guarded||missOnly)?.48:big?1:.90,geometry?.face??face);
    }});
   }
   items.sort((a,b)=>a.y-b.y||a.priority-b.priority||a.serial-b.serial);
   for(const item of items)item.paint();
   ctx.restore();
  }
  function hud(){
   const time=Math.ceil(Math.max(0,sim.limit-sim.time));$('.coop-clock').textContent=Math.floor(time/60)+':'+String(time%60).padStart(2,'0');
   for(const u of sim.units){
    const b=$('[data-unit="'+u.id+'"]');if(!b)continue;
    const ally=u.side==='ally';
    const active=!u.dead&&(ally?sim.cover?.id===u.id&&sim.cover.until>sim.time:
     sim.focus?.id===u.id&&sim.focus.until>sim.time);
    const until=ally?sim.cover?.until:sim.focus?.until;
    const remaining=commandSeconds(until||0,sim.time);
    const cooldown=commandSeconds(ally?sim.coverReady:sim.focusReady,sim.time);
    b.disabled=u.dead||!!sim.result;b.setAttribute('aria-pressed',String(!!active));
    b.classList.toggle('is-selected',!!active);
    b.classList.toggle('is-active-command',!!active);
    b.classList.toggle('is-dead',u.dead);
    b.querySelector('progress').value=u.hp;
    b.querySelector('.coop-unit-state').textContent=u.dead?'전투 불능':
     active?(ally?'엄호 '+remaining+'초':'집중 '+remaining+'초'):
     cooldown?'재사용 '+cooldown+'초':'';
   }
   $('[data-meter]').textContent=Math.floor(sim.meter)+' / 100';$('progress[max="100"]').value=sim.meter;
   const formationCD=Math.max(0,Math.ceil(sim.formationReady-sim.time));
   const flankCD=Math.max(0,Math.ceil(sim.flankReady-sim.time));
   const formationTime=Math.max(0,Math.ceil((sim.formation?.until||0)-sim.time));
   const flankTime=Math.max(0,Math.ceil((sim.flank?.until||0)-sim.time));
   $('[data-formation]').disabled=!!sim.result||state.paused||formationCD>0;
   $('[data-flank]').disabled=!!sim.result||state.paused||flankCD>0;
   for(const [selector,active,wait] of [['[data-formation]',formationTime,formationCD],['[data-flank]',flankTime,flankCD]]){
    const button=$(selector);
    button.classList.toggle('is-order-live',active>0);
    button.querySelector('.coop-order-state').textContent=active?active+'초':wait?wait+'초':'';
   }
   $('[data-rally]').disabled=!!sim.result||state.paused||sim.meter<60;
   $('.coop-enemies').setAttribute('aria-label','적군 · 집중 공격 재사용 '+commandSeconds(sim.focusReady,sim.time)+'초');
   if(state.calloutUntil<sim.time)$('.coop-callout').textContent='';
  }
  function loop(now){
   if(current!==state)return;
   const dt=state.last?Math.min(.05,(now-state.last)/1000):0;state.last=now;
   const reduced=!!root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
   const scaled=root.ArenaCombatFeel?.advance?.(state,sim.units,dt,{paused:state.paused||!!sim.result,reduced})??dt;
   C.step(sim,sim.result?dt:scaled);
   const events=sim.events.filter(e=>e.id>state.eventId);
   for(const e of events){state.eventId=e.id;state.fx.push(e);
    if(rhythm&&e.heavy&&['hit','net-hit','miss','dodge'].includes(e.type)){
     heavyEnds.set(e.type==='dodge'?e.target:e.source,{outcome:e.heavy,time:e.time});
     if(e.type==='dodge'&&!e.heavyBeast)state.fx.push({...e,type:'miss',source:e.target,target:e.source});
     if(e.heavy==='guard'&&!e.heavyBeast)heavyBlocks.set(e.target,e.time);else if(e.damage>0)heavyBlocks.delete(e.target);
    }else if(e.damage>0)heavyBlocks.delete(e.target);
    if(e.type==='assist'&&e.damage>0&&e.initiator!==e.source&&allyCards.has(e.initiator)&&allyCards.has(e.source)){
     const change=e.time+LINK_LEAD_SECONDS;
     chainCues.push({initiator:e.initiator,finisher:e.source,change,end:change+LINK_FINISH_SECONDS});
    }
    // Per-victim contact must never share the camera's team-wide throttle.
    if(e.damage>0){
     const victim=sim.units.find(u=>u.id===e.target);
     root.ArenaMotion?.impact?.(victim,['riposte','counter','parry'].includes(e.type)?'parry':e.type==='push'?'special':'strike');
    }
    if(['parry','counter','riposte','push','dash','rescue','ambush','hit','assist'].includes(e.type)&&
       (e.type!=='hit'&&e.type!=='assist'||sim.time>=(state.nextImpactAt||0))){
     const a=sim.units.find(u=>u.id===e.source),b=sim.units.find(u=>u.id===e.target);
     const kind=e.type==='riposte'?'reversal':e.type==='counter'?'parry':e.type==='push'?'special':e.type;
     root.ArenaCombatFeel?.event?.(state,kind,a,b,sim.time,{team:true,power:e.type==='push'||e.type==='riposte'?1.25:1});
     state.nextImpactAt=sim.time+.15;
    }
    if(['link','cover','net','push','ko','command','dash','riposte','retreat','recover','feint','rejoin','bait','chase','ambush-call','ambush','rescue-call','rescue'].includes(e.type)){
     const row=document.createElement('span');row.textContent=e.text;$('.coop-log').prepend(row);while($('.coop-log').children.length>3)$('.coop-log').lastChild.remove();
     if(['link','command','ko','riposte','retreat','bait','ambush-call','ambush','rescue-call','rescue'].includes(e.type))tell(e.text,e.type.startsWith('rescue')?'rescue':e.type.startsWith('ambush')?'ambush':e.type==='bait'?'bait':'');
    }
   }
   const soundEvents=rhythm?events.filter(e=>e.heavyBeast||e.heavy!=='guard'||e.type==='guard'):events;
   const audible=soundEvents.find(e=>['parry','riposte','ambush','rescue'].includes(e.type))||
     soundEvents.find(e=>['counter','push','chase'].includes(e.type))||soundEvents.find(e=>e.type==='assist')||soundEvents.find(e=>['hit','net-hit','guard','dodge'].includes(e.type));
   if(audible&&sim.time>(state.nextSound||0)){
    sound(['guard','dodge'].includes(audible.type)?audible.type:audible.type==='parry'?'parry':['assist','counter','riposte','push','ambush','rescue'].includes(audible.type)?'heavy_hit':'hit');
    state.nextSound=sim.time+.12;
   }
   state.fx=state.fx.filter(e=>sim.time-e.time<1.3);
   root.ArenaCoopCamera?.record?.(state.director,rhythm?events.filter(e=>e.heavyBeast||e.heavy!=='guard'):events);
   state.lens=root.ArenaCoopCamera?.advance?.(state.director,dt,{
    units:sim.units,mobile:host.clientWidth<=700,reduced,
    paused:state.paused,finished:!!sim.result})||{zoom:1,x:640,y:360};
   renderChainCue(sim.time,state.settled);
   draw();if(!state.lastHud||now-state.lastHud>100){hud();state.lastHud=now;}
   if(!state.lastPortrait||now-state.lastPortrait>1200){paintThumbnails();state.lastPortrait=now;}
   root.ArenaAudio?.update?.({phase:sim.result?'result':'fight',paused:state.paused,combo:sim.teamwork.ally,health:C.alive(sim,'ally').reduce((n,u)=>n+u.hp/u.maxHp,0)/5,distance:100});
   if(sim.result&&!sim.units.some(u=>u.flight&&sim.time-u.flight.at<u.flight.duration))results();
   state.frame=requestAnimationFrame(loop);
  }
  root.ArenaAudio?.unlock?.();root.ArenaAudio?.enterArena?.();tell('전투 개시 · 적을 지정하고 동료에게 기회를 만드세요');
  $('[data-pause]').focus();state.frame=requestAnimationFrame(loop);return true;
 }
 root.ArenaCoop={open,isOpen:()=>!!current,perspectiveScale,deathFrame};
})(window);
