
'use strict';
const $=id=>document.getElementById(id), video=$('video');
// Gecko/Zen: keep animated DOM overlays away from the native playing video.
// This changes only the live preview; exported images still use hasMark()/stamp().
const stableLivePreview=typeof CSS!=='undefined'&&CSS.supports('-moz-appearance','none');
const state={playback:defaultPlayback,source:null,url:null,ready:false,busy:false,cancel:false,shots:[],nextId:1,previewId:null,previewURL:null,previewSeq:0,loadSeq:0,undo:[],dirty:false,scrubbing:false,workspace:'video',functionId:'manual',sourceFile:null,audioExporting:false,audioCancel:false,sortDirections:{time:'desc',capture:'desc'},numberDirection:'desc'};
video.muted=false;video.volume=.8;
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,4500)}
function timeText(seconds){const ms=Math.round(Math.max(0,seconds)*1000),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return [h,m,s].map(v=>String(v).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0')}
function fps(){const v=Number($('fps').value);if(!Number.isFinite(v)||v<1||v>240)throw Error('步进帧率须在 1–240 之间');return v}
function settings(){return {...currentCaptureOptions(),frameRate:Number($('fps').value),color:$('stampColor').value,watermark:$('watermark').checked,mode:$('stampMode').value,position:$('stampPosition').value,size:Number($('stampSize').value)/100,start:$('recordStart').value,format:$('format').value,quality:Number($('quality').value)/100,caseName:$('caseName').value.trim(),prefix:$('prefix').value.trim()||'视频截图',sort:$('sort').value,sortDirections:{...state.sortDirections},numberDirection:state.numberDirection,exportCSV:$('exportCSV').checked,exportMetadata:$('exportMetadata').checked,exportLayers:$('exportLayers').checked}}
function hasMark(shot,s=settings()){return !shot.pdfPage&&(shot.watermark==='on'||(shot.watermark==='inherit'&&s.watermark))}
function stamp(t,s=settings(),strict=false){if(s.mode==='elapsed')return '视频时间 '+timeText(t);const date=new Date(s.start);if(!s.start||!Number.isFinite(date.getTime())){if(strict)throw Error('请填写有效的录像起始时间，或改为「视频内时间」');return '请填写录像起始时间'}const d=new Date(date.getTime()+Math.round(t*1000));return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${[d.getHours(),d.getMinutes(),d.getSeconds()].map(v=>String(v).padStart(2,'0')).join(':')}.${String(d.getMilliseconds()).padStart(3,'0')}`}
function markStyle(el,s){el.style.top=s.position[0]==='t'?'7px':'auto';el.style.bottom=s.position[0]==='b'?'7px':'auto';el.style.left=s.position[1]==='l'?'7px':'auto';el.style.right=s.position[1]==='r'?'7px':'auto'}
let liveMarkStyle='',timeSyncFrame=0;
function syncTime(){
 const t=video.currentTime||0,s=settings(),now=timeText(t),mark=$('screenMark');
 if($('now').textContent!==now)$('now').textContent=now;
 if(!video.seeking&&!state.scrubbing&&Number($('timeline').value)!==t)$('timeline').value=t;
 const playingCompat=stableLivePreview&&!video.paused;
 if(!playingCompat){const text=stamp(t,s);if(mark.textContent!==text)mark.textContent=text}
 const hidden=!state.ready||!s.watermark||playingCompat;if(mark.hidden!==hidden)mark.hidden=hidden;
 const style=s.position+'|'+s.color;if(style!==liveMarkStyle){markStyle(mark,s);mark.style.color=s.color;liveMarkStyle=style}
}
function queueTimeSync(){if(!timeSyncFrame)timeSyncFrame=requestAnimationFrame(()=>{timeSyncFrame=0;syncTime()})}
function updateControls(){$('importPDF').disabled=state.busy||state.shots.length>=GALLERY_LIMIT;if(!state.ready||state.busy)state.hideTimelinePreview?.();for(const id of ['playBtn','prevBtn','nextBtn','captureBtn','jumpBtn','timeline','stablePlayback','setStart','setEnd','batchBtn'])$(id).disabled=!state.ready||state.busy;for(const id of ['openBtn','pickBtn','fileInput','speed','fps','batchMode','batchStart','batchEnd','batchStep','timestampList'])$(id).disabled=state.busy;const any=state.shots.length>0;for(const id of ['csvBtn','zipBtn','clearBtn','selectAll'])$(id).disabled=!any||state.busy;const selected=state.shots.filter(s=>s.selected).length;const kept=state.shots.filter(s=>s.decision!=='exclude').length;$('reviewCounts').textContent=`保留 ${kept} · 排除 ${state.shots.length-kept}`;$('saveProjectBtn').disabled=!any||state.busy;$('restoreProjectBtn').disabled=state.busy;$('undoBtn').disabled=!state.undo.length||state.busy;$('csvBtn').disabled=!shotsForExport().length||state.busy;$('zipBtn').disabled=!shotsForExport().length||state.busy;$('exportHint').textContent=selected?`导出所选 ${shotsForExport().length} 张保留截图`:`导出全部 ${kept} 张保留截图`;$('deleteSelected').disabled=!selected||state.busy;$('selectAll').disabled=!kept||state.busy||['exclude','review'].includes($('reviewFilter').value);estimateBatch();$('count').textContent=state.shots.length;$('selectedCount').textContent='已选 '+selected+' 张';$('selectAll').checked=kept>0&&selected===kept;$('selectAll').indeterminate=selected>0&&selected<kept;$('cancelBtn').hidden=!state.busy||!state.batching;$('playBtn').textContent=video.paused?'▶ 播放':'❚❚ 暂停';updateAudioControls();updateReviewControls();updateShortcutControls();state.updatePageBoxControls?.();state.updateExportControls?.();state.updateCompressionControls?.();state.updateSortControls?.();state.updateMediaControls?.();state.updateCaptureOptions?.()}
// Listen before assigning src/load(): cached local media can become ready immediately.
// Replacing a source removes the old listeners and timer instead of letting them
// observe the next source or hide its preview after the old timeout.
function waitForVideoData(){
 let cancel;
 const promise=new Promise((resolve,reject)=>{
  let settled=false;
  const done=(err,loaded=true)=>{
   if(settled)return;settled=true;clearTimeout(timer);
   video.removeEventListener('loadeddata',ok);video.removeEventListener('error',bad);
   err?reject(err):resolve(loaded);
  };
  const ok=()=>done(),bad=()=>done(Error('浏览器无法解码此视频，请尝试 H.264 MP4'));
  const timer=setTimeout(()=>done(Error('视频读取超时，请重新选择视频或更换编码')),90000);
  cancel=()=>done(null,false);
  video.addEventListener('loadeddata',ok);video.addEventListener('error',bad);
 });
 return {promise,cancel};
}
async function loadFile(file){
 if(state.busy||!file)return;
 const seq=++state.loadSeq;state.cancelLoad?.();
 video.pause();state.ready=false;state.scrubbing=false;updateControls();
 state.sourceFile=file;
 if(state.url)URL.revokeObjectURL(state.url);
 state.url=URL.createObjectURL(file);
 state.source={name:fileName(file.name),extension:getExtension(file.name),size:file.size,lastModified:file.lastModified,type:file.type};
 video.hidden=false;$('dropzone').classList.add('has-video');$('dropPrompt').hidden=true;
 $('sourceName').textContent=file.name;$('sourceName').title=file.name;
 $('videoMeta').textContent='正在读取视频…';$('videoMeta').title='正在读取视频…';
 $('timeline').value=0;$('timeline').max=1;$('now').textContent=timeText(0);$('duration').textContent=timeText(0);
 const pending=waitForVideoData();state.cancelLoad=pending.cancel;
 try{
  video.src=state.url;video.load();
  if(!await pending.promise||seq!==state.loadSeq)return;
  if(!Number.isFinite(video.duration)||video.duration<=0||!video.videoWidth)throw Error('视频时长或画面无效');
  state.ready=true;$('timeline').max=video.duration;$('duration').textContent=timeText(video.duration);
  const meta=`${video.videoWidth} × ${video.videoHeight} · ${(file.size/1048576).toFixed(1)} MB`;
  $('videoMeta').textContent=meta;$('videoMeta').title=meta;
  $('batchStart').value='';$('batchEnd').value='';$('timestampList').value='';toast('视频已载入');
 }catch(e){
  if(seq!==state.loadSeq)return;
  state.ready=false;video.hidden=true;$('dropzone').classList.remove('has-video');$('dropPrompt').hidden=false;
  $('videoMeta').textContent='视频读取失败';$('videoMeta').title=e.message;toast(e.message);
 }finally{
  pending.cancel();
  if(seq===state.loadSeq){state.cancelLoad=null;syncTime();updateControls()}
 }
}
function seek(t){return new Promise((resolve,reject)=>{if(!state.ready)return reject(Error('请先选择视频'));const target=Math.max(0,Math.min(video.duration-0.000001,t));if(Math.abs(video.currentTime-target)<0.00001&&!video.seeking&&video.readyState>=2)return resolve();let timer=setTimeout(()=>done(Error('视频定位超时')),12000);const done=err=>{clearTimeout(timer);video.removeEventListener('seeked',ok);video.removeEventListener('error',bad);err?reject(err):resolve()};const ok=()=>{if(video.readyState>=2)done();else done(Error('视频画面尚未解码'))};const bad=()=>done(Error('视频解码失败'));video.addEventListener('seeked',ok,{once:true});video.addEventListener('error',bad,{once:true});video.currentTime=target})}
async function navigate(t,{pause=false}={}){if(!state.ready||state.busy)return;state.busy=true;if(pause)video.pause();updateControls();try{await seek(t);syncTime()}catch(e){toast(e.message)}finally{state.busy=false;updateControls()}}
function canvasBlob(canvas,type='image/png',quality=1){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('图片生成失败，可能内存不足')),type,quality))}
async function encodeShot(canvas,requestedTime,decoded){
 if(!state.ready||(!decoded&&(video.readyState<2||video.seeking)))throw Error('请等待视频定位完成再截图');
 const options=currentCaptureOptions(),size=captureDimensions(video.videoWidth,video.videoHeight,options.captureMaxEdge);
 const {width,height}=size,rate=fps();
 if(canvas.width!==width)canvas.width=width;
 if(canvas.height!==height)canvas.height=height;
 const time=decoded?requestedTime:video.currentTime,source={...state.source},createdAt=new Date().toISOString();
 const context=canvas.getContext('2d');
 context.clearRect(0,0,width,height);
 context.drawImage(decoded?.frame??video,0,0,width,height);
 const blob=await canvasBlob(canvas,'image/'+options.captureFormat,options.captureQuality);
 if(blob.type!=='image/'+options.captureFormat)throw Error('浏览器不支持所选截图格式');
 return {time,presentationTime:decoded?.presentationTime??null,requestedTime:requestedTime??time,source,width,height,fps:rate,createdAt,watermark:'inherit',note:'',selected:false,decision:'keep',pageBox:null,blob};
}
function storeShot(data){
 if(state.shots.length>=GALLERY_LIMIT)throw Error(`图库已达到 ${GALLERY_LIMIT} 张`);
 if(retainedImageBytes()+data.blob.size+2*(data.thumbnail?.length||0)>GALLERY_BYTE_LIMIT)throw Error('图库已达到 512 MB 图片预算，请导出并减少截图，或降低后续截图质量');
 if(!state.batching)resetReviewFindings();
 const shot={...data,id:state.nextId++,url:URL.createObjectURL(data.blob)};
 state.shots.push(shot);return shot;
}
async function takeShot(requestedTime){
 if(state.shots.length>=GALLERY_LIMIT)throw Error(`图库已达到 ${GALLERY_LIMIT} 张，请导出并减少截图后继续`);
 const shot=storeShot(await encodeShot(document.createElement('canvas'),requestedTime));
 renumberShots();markDirty();return shot;
}
async function capture(){if(!state.ready||state.busy)return;state.busy=true;if($('pauseAfterCapture').checked)video.pause();updateControls();try{if(video.seeking)await seek(video.currentTime);const shot=await takeShot();$('reviewFilter').value='all';renderGallery();$('gallery').scrollTop=0;toast('已捕获截图 #'+String(shot.number).padStart(3,'0'))}catch(e){toast(e.message)}finally{state.busy=false;updateControls()}}
function shotsForExport(){const a=state.shots.filter(s=>s.selected);return ordered((a.length?a:state.shots).filter(s=>s.decision!=='exclude'))}
function renumberShots(){return assignShotNumbers(state.shots,$('sort').value,state.numberDirection)}
function ordered(list){return sortShots(list,$('sort').value,state.sortDirections[$('sort').value])}
function renderGallery({incremental=false}={}){
 renumberShots();
 updateReviewControls();
 const g=$('gallery'),filter=$('reviewFilter').value;
 const allVisible=ordered(state.shots).filter(s=>matchesGalleryFilter(s,filter));
 const visible=galleryPageShots(allVisible),style=settings();
 const cards=incremental?new Map([...g.querySelectorAll('.card')].map(c=>[Number(c.dataset.id),c])):new Map();
 if(!incremental||!visible.length)g.replaceChildren();
 if(!visible.length){const d=document.createElement('div');d.className='empty';d.innerHTML=state.shots.length?'<strong>当前筛选下没有截图</strong><p>切换筛选查看其他画面。</p>':'<div class="empty-mark">▧</div><strong>截图会保留在这里</strong><p>也可拖入截图 PDF，继续整理</p>';g.append(d)}
 const added=[];
 if(visible.length){
  const ids=new Set(visible.map(shot=>shot.id));
  g.querySelector('.empty')?.remove();
  for(const [id,card] of cards)if(!ids.has(id)){state.unobserveGalleryCard?.(card);card.remove()}
  const scroll=g.scrollTop;
  let next=g.firstElementChild;
  for(const shot of visible){
   let card=cards.get(shot.id);
   if(!card){card=createGalleryCard(shot,style);added.push([card,shot])}
   else {updateCardNumber(card,shot);updateReviewCard(card,shot);}
   if(card===next)next=next.nextElementSibling;else g.insertBefore(card,next);
  }
  g.scrollTop=scroll;
 }
 if($('preview').open)syncPreviewNavigation();
 updateControls();
 if(incremental&&visible.length){for(const [card,shot] of added)state.observeGalleryCard?.(card,shot)}
 else state.refreshPageBoxes?.();
}
function createGalleryCard(shot,style){
  const card=document.createElement('article');card.className='card'+(shot.decision==='exclude'?' excluded':'')+(shot.selected?' selected':'');card.dataset.id=shot.id;card.title=shot.source.name+' · '+(shot.pdfPage?'PDF 第 '+shot.pdfPage+' 页':timeText(shot.time));
  const thumb=document.createElement('button');thumb.className='thumb';thumb.title='预览截图 #'+String(shot.number).padStart(3,'0');
  const img=document.createElement('img');queueGalleryThumbnail(shot,img);img.decoding='async';img.alt='截图 #'+String(shot.number).padStart(3,'0')+' · '+(shot.pdfPage?'PDF 第 '+shot.pdfPage+' 页':timeText(shot.time));img.loading='lazy';
  const mark=document.createElement('span');mark.className='screen-mark';mark.textContent=stamp(shot.time,style);mark.hidden=!hasMark(shot,style);markStyle(mark,style);mark.style.color=style.color;
  thumb.append(img,mark);thumb.onclick=()=>openPreview(shot.id);
  const info=document.createElement('div');info.className='card-info';const title=document.createElement('div');title.className='card-title';
  const check=document.createElement('label');check.className='check';const cb=document.createElement('input');cb.type='checkbox';cb.checked=shot.selected;cb.disabled=shot.decision==='exclude';cb.setAttribute('aria-label','选择截图 #'+String(shot.number).padStart(3,'0'));cb.onchange=()=>{shot.selected=cb.checked;card.classList.toggle('selected',shot.selected);updateControls()};const number=document.createElement('span');number.className='shot-number';number.textContent='#'+String(shot.number).padStart(3,'0');check.append(cb,number);card.dataset.number=shot.number;
  const time=shotTimeLink(shot);time.classList.add('time');title.append(check,time);
  const source=document.createElement('div');source.className='dim';source.textContent=shot.source.name;source.title=shot.source.name;source.style='white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:9px;margin-top:4px';
  const note=document.createElement('textarea');note.className='card-note';note.value=shot.note;note.placeholder='画面说明 / 随手笔记…';note.maxLength=2000;note.setAttribute('aria-label','截图 #'+String(shot.number).padStart(3,'0')+' 备注');note.oninput=()=>{shot.note=note.value;markDirty()};
  const select=document.createElement('select');select.setAttribute('aria-label','截图 #'+String(shot.number).padStart(3,'0')+' 水印');for(const [val,text]of [['inherit','水印：跟随全局设置'],['on','水印：带时间戳'],['off','水印：不带时间戳']])select.add(new Option(text,val));select.disabled=!!shot.pdfPage;select.value=shot.watermark;select.onchange=()=>{shot.watermark=select.value;markDirty();refreshMarks()};
  const actions=document.createElement('div');actions.className='card-footer';const decision=document.createElement('button');decision.className='decision-button'+(shot.decision==='exclude'?' is-excluded':'');decision.textContent=shot.decision==='exclude'?'○ 已排除':'✓ 保留';decision.title=shot.decision==='exclude'?'恢复为保留':'标记排除（不参与图片导出）';decision.onclick=()=>setDecision(shot.id,shot.decision==='exclude'?'keep':'exclude');
  const download=document.createElement('button');download.textContent='↓ 下载';download.disabled=shot.decision==='exclude';download.onclick=()=>downloadShot(shot);
  const del=document.createElement('button');del.className='danger';del.textContent='删除';del.onclick=()=>removeShots([shot.id]);actions.append(decision,download,del);info.append(title,source,note,select,actions);const badge=document.createElement('span');badge.className='review-badge';thumb.append(badge);card.append(thumb,info);updateReviewCard(card,shot);return card;
}
function refreshMarks(){const s=settings();for(const card of $('gallery').querySelectorAll('.card')){const shot=state.shots.find(x=>x.id===Number(card.dataset.id)),mark=card.querySelector('.screen-mark');card.querySelector('select').value=shot.watermark;mark.hidden=!hasMark(shot,s);mark.textContent=stamp(shot.time,s);markStyle(mark,s);mark.style.color=s.color}syncTime();$('screenMark').style.color=s.color}
function removeShots(ids){if(state.busy)return;const removed=state.shots.filter(s=>ids.includes(s.id));if(!removed.length)return;pushUndo({type:'remove',shots:removed});state.shots=state.shots.filter(s=>!ids.includes(s.id));resetReviewFindings();renumberShots();markDirty();renderGallery()}
async function batch(){
 if(!state.ready||state.busy)return;
 let times;try{times=currentCapturePlan().times}catch(e){toast(e.message);return}
 state.busy=true;state.batching=true;state.cancel=false;
 const abort=new AbortController();state.batchAbort=abort;
 const wasPlaying=!video.paused,previous=video.currentTime,canvases=[];
 video.pause();updateControls();
 $('batchProgress').hidden=false;$('batchProgress').max=times.length;$('batchProgress').value=0;
 let done=0,fast=0,lastPaint=-Infinity,reader,finished=false;
 try{
  const file=state.sourceFile,cancelled=()=>state.cancel;
  const dense=await prepareDenseCapture(file,times,video.videoWidth,video.videoHeight,cancelled);
  reader=batchSource(file,dense,cancelled,abort.signal);
  await runBatchPipeline(times,{
   seekTo:reader.prepare,cancelled,
   encode:(t,slot)=>reader.encode(canvases[slot]??=document.createElement('canvas'),t),
   commit:data=>{
    storeShot(data);done++;if(data.presentationTime!==null)fast++;$('batchProgress').value=done;
    $('batchStatus').textContent=`正在截帧 ${done} / ${times.length}`;
    const now=performance.now();
    if(now-lastPaint>=250){lastPaint=now;$('reviewFilter').value='all';renderGallery({incremental:true})}
   }
  });
  finished=!state.cancel;
  $('batchStatus').textContent=(state.cancel?'已停止':'已完成')+` · 捕获 ${done} 张`+(fast?`（连续解码 ${fast} 张）`:'');
 }catch(e){$('batchStatus').textContent=`中断 · 已捕获 ${done} 张`;toast(e.message)}
 finally{
  reader?.close();
  for(const canvas of canvases)canvas.width=0;
  if(done){resetReviewFindings();markDirty();}
  try{await seek(previous)}catch{}
  state.busy=false;state.batching=false;state.batchAbort=null;
  if(wasPlaying&&!video.ended){try{await video.play()}catch{toast('浏览器未允许自动续播，请点击播放')}}
  $('batchProgress').hidden=true;$('reviewFilter').value='all';renderGallery({incremental:true});syncTime();
 }
 if(finished&&done&&$('autoReview').checked)await analyzeShots();
}
async function output(shot,s=settings(),forcePNG=false){const c=document.createElement('canvas');c.width=shot.width;c.height=shot.height;const img=await createImageBitmap(shot.blob);const ctx=c.getContext('2d');ctx.drawImage(img,0,0);img.close();if(hasMark(shot,s)){const text=stamp(shot.time,s,true),size=Math.max(12,Math.round(c.width*s.size)),pad=Math.round(size*.5),margin=Math.round(c.width*.015);ctx.font=`500 ${size}px monospace`;const w=ctx.measureText(text).width+pad*2,h=size+pad*2;const x=s.position[1]==='l'?margin:c.width-w-margin,y=s.position[0]==='t'?margin:c.height-h-margin;ctx.fillStyle='rgba(0,0,0,.70)';ctx.fillRect(x,y,w,h);ctx.fillStyle=s.color||'#fff';ctx.textBaseline='middle';ctx.fillText(text,x+pad,y+h/2)}const blob=await canvasBlob(c,forcePNG?'image/png':'image/'+s.format,s.quality);if(!forcePNG&&blob.type!=='image/'+s.format)throw Error('此浏览器不支持选定图片格式，请改为 PNG 或 JPG');return blob}
function safeName(value){return value.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,100)||'视频截图'}
function filename(shot,s=settings()){const time=shot.pdfPage?'PDF-'+shot.pdfPage:timeText(shot.time).replace(/:/g,'-');return safeName(screenshotStem(shot,s,time))+'.'+(s.format==='jpeg'?'jpg':s.format)}
async function save(blob,name){return WorkbenchHost.save(blob,name)}
async function downloadShot(shot){try{const s=settings();await save(await output(shot,s),filename(shot,s))}catch(e){toast(e.message)}}
async function openPreview(id){const seq=++state.previewSeq;try{const shot=state.shots.find(x=>x.id===id);if(!shot)return;const blob=await output({...shot},settings(),true);if(seq!==state.previewSeq||!state.shots.some(s=>s.id===id))return;state.previewId=id;if(state.previewURL)URL.revokeObjectURL(state.previewURL);state.previewURL=URL.createObjectURL(blob);$('previewImage').src=state.previewURL;$('previewTitle').textContent='截图 #'+String(shot.number).padStart(3,'0');$('previewDetail').replaceChildren(document.createTextNode(shot.source.name+' · '),shotTimeLink(shot,'跳转到视频 '+timeText(shot.time)),document.createTextNode(` · ${shot.width} × ${shot.height}`+(Number.isFinite(shot.presentationTime)?' · 帧呈现 '+timeText(shot.presentationTime):'')+(shot.note?' · '+shot.note:'')));renderPreviewReview(shot);$('previewWatermark').disabled=!!shot.pdfPage;$('previewWatermark').value=shot.watermark;$('previewNote').value=shot.note;syncPreviewNavigation();if(!$('preview').open)$('preview').showModal()}catch(e){if(seq===state.previewSeq)toast(e.message)}}
function metadata(shots,s){return shots.map(shot=>({id:shot.number,captureId:shot.id,filename:filename(shot,s),caseName:s.caseName,source:shot.source,pdfPage:shot.pdfPage,videoTime:shot.pdfPage?'PDF 第 '+shot.pdfPage+' 页':timeText(shot.time),videoTimeSeconds:shot.pdfPage?null:shot.time,requestedTimeSeconds:shot.pdfPage?null:shot.requestedTime,presentationTimeSeconds:shot.presentationTime??null,width:shot.width,height:shot.height,stepFPS:shot.pdfPage?null:shot.fps,approximateFrame:shot.pdfPage?null:Math.floor(shot.time*shot.fps),watermark:hasMark(shot,s),watermarkText:hasMark(shot,s)?stamp(shot.time,s,true):'',watermarkMode:s.mode,recordingStart:s.mode==='clock'?s.start:null,watermarkPosition:s.position,watermarkColor:s.color,decision:shot.decision,note:shot.note,pageNumberBox:shot.pageBox||null,capturedAt:shot.createdAt}))}
function csv(rows){const headers=['编号','图片文件','项目/片段','来源视频','视频位置','视频秒数','宽度','高度','步进帧率','带水印','水印内容','画面备注','来源文件字节数','来源文件修改时间','请求时间（秒）','实际帧呈现时间（秒）'];const protect=v=>{let t=String(v??'');if(/^[\s]*[=+\-@]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};return '\ufeff'+[headers,...rows.map(r=>[r.id,r.filename,r.caseName,r.source.name,r.videoTime,r.videoTimeSeconds,r.width,r.height,r.stepFPS,r.watermark?'是':'否',r.watermarkText,r.note,r.source.size,new Date(r.source.lastModified).toISOString(),r.requestedTimeSeconds,r.presentationTimeSeconds])].map(row=>row.map(protect).join(',')).join('\r\n')}
const crcTable=Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0});
function crc32(data){let c=0xffffffff;for(const b of data)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
async function zipArchive(files,onProgress){const enc=new TextEncoder(),parts=[],central=[];let offset=0,index=0;const now=new Date(),year=Math.max(1980,Math.min(2107,now.getFullYear())),dt=((year-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),tm=(now.getHours()<<11)|(now.getMinutes()<<5)|Math.floor(now.getSeconds()/2);for(const f of files){const name=enc.encode(f.name),data=new Uint8Array(await f.blob.arrayBuffer());if(data.length+offset>0xffffffff)throw Error('ZIP 超过 4GB，请分批导出');const crc=crc32(data),h=new Uint8Array(30),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(10,tm,true);v.setUint16(12,dt,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);parts.push(h,name,f.blob);const ch=new Uint8Array(46),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(12,tm,true);cv.setUint16(14,dt,true);cv.setUint32(16,crc,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);central.push(ch,name);offset+=30+name.length+data.length;onProgress?.(++index);await new Promise(r=>setTimeout(r,0))}const centralSize=central.reduce((s,p)=>s+p.length,0),end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);return new Blob([...parts,...central,end],{type:'application/zip'})}
async function exportZip(){
 if(state.busy||!state.shots.length)return;closeExportMenu();state.busy=true;updateControls();
 const shots=shotsForExport().map(shot=>({...shot,source:{...shot.source},pageBox:shot.pageBox?{...shot.pageBox}:null})),s=settings();setExportProgress('准备导出…');
 try{if(!shots.length)throw Error('没有可导出的保留截图');const files=[];
 for(let i=0;i<shots.length;i++){
  setExportProgress(`生成 ${i+1}/${shots.length}`);files.push({name:filename(shots[i],s),blob:await output(shots[i],s)});
  if(s.exportLayers&&shots[i].pageBox)files.push({name:'图层/'+filename(shots[i],{...s,format:'png'}).replace(/\.png$/,'.ora'),blob:await createShotORA(shots[i],s)});
 }
 if(s.exportCSV||s.exportMetadata){const rows=metadata(shots,s);if(s.exportCSV)files.push({name:'截图清单.csv',blob:new Blob([csv(rows)],{type:'text/csv;charset=utf-8'})});if(s.exportMetadata)files.push({name:'元数据.json',blob:new Blob([JSON.stringify({tool:'帧律 FrameRight',author:'懂点知产的猫（实习律师版）',version:'1.6.1',exportedAt:new Date().toISOString(),settings:s,screenshots:rows},null,2)],{type:'application/json'})})}
 const zip=await zipArchive(files,(i)=>setExportProgress(`打包 ${i}/${files.length}`));if(await save(zip,safeName(s.caseName||s.prefix)+'_截图材料.zip'))toast(`已导出 ${shots.length} 张截图${s.exportLayers&&shots.some(s=>s.pageBox)?'及可编辑页码框图层':''}`);
 }catch(e){toast(e.message)}finally{state.busy=false;$('zipBtn').textContent='导出为 ZIP';updateControls()}
}
$('fileInput').onchange=e=>{loadFile(e.target.files[0]);e.target.value=''};for(const id of ['openBtn','pickBtn'])$(id).onclick=()=>$('fileInput').click();$('dropzone').ondragover=e=>{e.preventDefault();if(!state.busy)$('dropzone').classList.add('dragging')};$('dropzone').ondragleave=()=>$('dropzone').classList.remove('dragging');$('dropzone').ondrop=e=>{e.preventDefault();$('dropzone').classList.remove('dragging');loadFile(e.dataTransfer.files[0])};
async function togglePlay(){if(!state.ready||state.busy)return;try{video.paused?await video.play():video.pause()}catch(e){toast('播放失败：'+e.message)}updateControls()}
$('playBtn').onclick=togglePlay;video.onclick=togglePlay;video.onplay=()=>{syncTime();updateControls()};video.onpause=()=>{syncTime();updateControls()};video.ontimeupdate=queueTimeSync;video.onseeked=queueTimeSync;video.onerror=()=>{if(state.ready){state.ready=false;updateControls();toast('视频解码中断，请重新选择视频')}};$('speed').onchange=()=>video.playbackRate=Number($('speed').value);$('muted').onchange=()=>setPlaybackMuted($('muted').checked);$('showGrid').onchange=()=>$('gridOverlay').hidden=!$('showGrid').checked;
$('timeline').oninput=()=>{state.scrubbing=true;$('now').textContent=timeText(Number($('timeline').value))};$('timeline').onchange=()=>{const target=Number($('timeline').value);state.scrubbing=false;navigate(target)};$('timeline').onblur=()=>{state.scrubbing=false;syncTime()};$('jumpBtn').onclick=()=>{const t=parseTime($('jumpTime').value);if(!Number.isFinite(t)||t>video.duration){toast('请输入视频时长以内的秒数或 HH:MM:SS.mmm');return}navigate(t)};function step(dir){try{navigate(video.currentTime+dir/fps(),{pause:true})}catch(e){toast(e.message)}}$('prevBtn').onclick=()=>step(-1);$('nextBtn').onclick=()=>step(1);$('captureBtn').onclick=capture;$('batchBtn').onclick=batch;$('cancelBtn').onclick=()=>{state.cancel=true;state.batchAbort?.abort();$('batchStatus').textContent='正在停止…'};
$('batchMode').onchange=()=>{const mode=$('batchMode').value,frame=mode==='frame',list=mode==='list';for(const id of ['batchRangeFields','batchRangeHint','setStart','setEnd','batchRecommendationPanel'])$(id).hidden=list;$('timestampListField').hidden=!list;if(list){estimateBatch();return;}$('startLabel').textContent=frame?'起始帧（从 0 开始）':'起点（秒或 HH:MM:SS）';$('endLabel').textContent=frame?'终止帧（含）':'终点（秒或 HH:MM:SS）';$('stepLabel').textContent=frame?'间隔（帧）':'间隔（秒）';$('batchStep').value=1;$('batchStep').step=frame?'1':'0.1';$('batchStep').min=frame?'1':'0.001';$('batchStart').value='';$('batchEnd').value='';estimateBatch()};for(const [id,target] of [['setStart','batchStart'],['setEnd','batchEnd']])$(id).onclick=()=>{try{$(target).value=$('batchMode').value==='frame'?Math.floor(video.currentTime*fps()):video.currentTime.toFixed(3);estimateBatch()}catch(e){toast(e.message)}};
$('timestampList').oninput=()=>estimateBatch();
for(const id of ['watermark','stampMode','stampPosition','stampSize','recordStart','stampColor'])$(id).addEventListener('input',()=>{$('clockLabel').hidden=$('stampMode').value!=='clock';refreshMarks();markDirty()});$('quality').oninput=()=>$('qualityValue').textContent=$('quality').value+'%';$('format').onchange=()=>{$('formatHint').textContent=$('format').value==='png'?'PNG 无损导出，不受压缩质量设置影响。':'质量越高越清晰，文件也越大。';$('quality').disabled=$('format').value==='png'};$('quality').disabled=true;
$('reviewFilter').onchange=()=>{galleryPage=0;renderGallery()};$('selectAll').onchange=()=>{for(const s of state.shots)s.selected=s.decision!=='exclude'&&$('selectAll').checked;renderGallery()};$('deleteSelected').onclick=()=>removeShots(state.shots.filter(s=>s.selected).map(s=>s.id));$('clearBtn').onclick=()=>{if(!state.busy&&confirm('清空图库中的全部截图？未导出的截图将丢失。'))removeShots(state.shots.map(s=>s.id))};$('zipBtn').onclick=exportZip;$('csvBtn').onclick=async()=>{try{const s=settings();await save(new Blob([csv(metadata(shotsForExport(),s))],{type:'text/csv;charset=utf-8'}),safeName(s.caseName||s.prefix)+'_截图清单.csv')}catch(e){toast(e.message)}};
$('helpBtn').onclick=()=>$('help').showModal();$('closeHelp').onclick=()=>$('help').close();$('closePreview').onclick=()=>$('preview').close();$('preview').onclose=()=>{state.previewSeq++;if(state.previewURL)URL.revokeObjectURL(state.previewURL);state.previewURL=null};$('previewWatermark').onchange=()=>{const shot=state.shots.find(s=>s.id===state.previewId);if(shot){shot.watermark=$('previewWatermark').value;markDirty();refreshMarks();openPreview(shot.id)}};$('previewDownload').onclick=()=>{const shot=state.shots.find(s=>s.id===state.previewId);if(shot)downloadShot(shot)};$('copyBtn').onclick=async()=>{try{if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error('当前浏览器环境不支持复制图片，请下载 PNG 后复制');const shot=state.shots.find(s=>s.id===state.previewId);await navigator.clipboard.write([new ClipboardItem({'image/png':await output(shot,settings(),true)})]);toast('图片已复制')}catch(e){toast(e.message)}};
document.addEventListener('keydown',e=>{
 const active=document.activeElement;
 if(e.defaultPrevented||e.isComposing||active?.isContentEditable||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!state.ready||state.busy||state.workspace!=='video')return;
 if(['INPUT','TEXTAREA','SELECT'].includes(active?.tagName)&&active.id!=='timeline')return;
 if(active?.closest?.('[role="menu"]'))return;
 const {keys,interval}=state.playback,key=e.key.toLowerCase();
 const jump=key===keys.back||e.key==='ArrowLeft'?-interval:key===keys.forward||e.key==='ArrowRight'?interval:0;
 if(jump){e.preventDefault();navigate(video.currentTime+jump);return}
 if([keys.slower,keys.faster,keys.normal].includes(key)){
  e.preventDefault();changePlaybackSpeed(key===keys.normal?0:key===keys.slower?-1:1);return;
 }
 if(key===keys.bookmark||key===keys.return||key===keys.capture){
  e.preventDefault();
  if(!e.repeat){if(key===keys.bookmark)saveVideoBookmark();else if(key===keys.return)returnToBookmark();else capture();}
  return;
 }
 if(['INPUT','BUTTON','A','SUMMARY'].includes(active?.tagName))return;
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)togglePlay()}
 else if(key==='m'){e.preventDefault();if(!e.repeat)setPlaybackMuted(!video.muted)}
 else if(e.key==='Enter'&&state.functionId==='manual'){e.preventDefault();if(!e.repeat)capture()}
});window.addEventListener('beforeunload',e=>{if(state.dirty||state.busy){e.preventDefault();e.returnValue=''}});

// View changes only CSS; preserve selection, notes, ordering and scroll position.
function setGalleryView(compact){$('gallery').classList.toggle('gallery-compact',compact);$('compactView').setAttribute('aria-pressed',String(compact));$('detailView').setAttribute('aria-pressed',String(!compact))}
$('compactView').onclick=()=>setGalleryView(true);$('detailView').onclick=()=>setGalleryView(false);
$('previewNote').oninput=()=>{const shot=state.shots.find(s=>s.id===state.previewId);if(!shot)return;shot.note=$('previewNote').value;const card=[...$('gallery').querySelectorAll('.card')].find(c=>Number(c.dataset.id)===shot.id);if(card)card.querySelector('.card-note').value=shot.note;markDirty()};
