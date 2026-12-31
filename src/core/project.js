const PROJECT_BYTE_LIMIT=400*1024*1024;

function markDirty(){state.dirty=true;state.revision=(state.revision||0)+1;syncProjectStatus()}
function syncProjectStatus(){$('sessionNote').classList.toggle('session-note-dirty',state.dirty);$('sessionNote').textContent=state.dirty?'● 项目有未保存的更改':'截图项目可保存到本地'}
function clearUndo(){for(const entry of state.undo){for(const shot of entry.shots||[]){if(!state.shots.some(s=>s.id===shot.id))URL.revokeObjectURL(shot.url)}}state.undo=[]}
function pushUndo(entry){state.undo.push(entry);while(state.undo.length>10||state.undo.reduce((total,e)=>total+(e.shots?.length||0),0)>GALLERY_LIMIT){const old=state.undo.shift();for(const shot of old.shots||[]){if(!state.shots.some(s=>s.id===shot.id)&&!state.undo.some(e=>e.shots?.some(s=>s.id===shot.id)))URL.revokeObjectURL(shot.url)}}}
function setDecision(id,decision){if(state.busy)return;const shot=state.shots.find(x=>x.id===id);if(!shot)return;pushUndo({type:'decision',id,previous:shot.decision});shot.decision=decision;if(decision==='exclude')shot.selected=false;markDirty();renderGallery()}
function undoAction(){if(state.busy)return;const entry=state.undo[state.undo.length-1];if(!entry)return;if(entry.type==='remove'&&state.shots.length+entry.shots.filter(s=>!state.shots.some(x=>x.id===s.id)).length>GALLERY_LIMIT){toast(`恢复后将超过 ${GALLERY_LIMIT} 张，请先导出或减少图库`);return}state.undo.pop();if(entry.type==='pdfImport'){const ids=new Set(entry.ids);resetReviewFindings();state.shots=state.shots.filter(s=>{if(!ids.has(s.id))return true;URL.revokeObjectURL(s.url);return false})}else if(entry.type==='remove'){resetReviewFindings();for(const shot of entry.shots)if(!state.shots.some(x=>x.id===shot.id))state.shots.push(shot)}else if(entry.type==='decisions'){for(const value of entry.values){const shot=state.shots.find(s=>s.id===value.id);if(shot){shot.decision=value.previous;shot.selected=value.selected}}}else if(entry.type==='pageBox'){for(const v of entry.values){const shot=state.shots.find(s=>s.id===v.id);if(shot)shot.pageBox=v.previous?{...v.previous}:null}}else{const shot=state.shots.find(x=>x.id===entry.id);if(shot)shot.decision=entry.previous}renumberShots();markDirty();renderGallery();toast('已撤销上一次操作')}
function currentCapturePlan(){if($('batchMode').value==='list')return createTimestampPlan($('timestampList').value,video.duration,GALLERY_LIMIT-state.shots.length);return createCapturePlan({mode:$('batchMode').value,start:$('batchStart').value,end:$('batchEnd').value,step:$('batchStep').value,frameRate:Number($('fps').value),duration:video.duration,capacity:GALLERY_LIMIT-state.shots.length})}
function estimateBatch(){state.updateBatchRecommendation?.();if(!state.ready){$('batchEstimate').textContent='选择视频后可预估数量';return}try{const plan=currentCapturePlan();$('batchEstimate').textContent=`预计 ${plan.count} 张 · 图库剩余 ${GALLERY_LIMIT-state.shots.length} 张`+(plan.duplicates?` · 合并 ${plan.duplicates} 个重复点`:'')}catch(e){$('batchEstimate').textContent=e.message}}
function syncPreviewNavigation(){const shots=ordered(state.shots),i=shots.findIndex(s=>s.id===state.previewId);$('previousPreview').disabled=i<=0;$('nextPreview').disabled=i>=shots.length-1;const current=shots[i];if(!current){$('preview').close();return}$('previewTitle').textContent='截图 #'+String(current.number).padStart(3,'0');$('previewDownload').disabled=current?.decision==='exclude';$('copyBtn').disabled=current?.decision==='exclude';renderPreviewReview(current)}
function movePreview(dir){const shots=ordered(state.shots),i=shots.findIndex(s=>s.id===state.previewId),next=shots[i+dir];if(next)openPreview(next.id)}
function dataURL(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('读取图片失败'));reader.readAsDataURL(blob)})}
async function saveProject(){
 if(state.busy||!state.shots.length)return;
 state.busy=true;updateControls();renumberShots();
 const snapshot=ordered(state.shots).map(shot=>({...shot,source:{...shot.source}}));
 const s=settings(),revision=state.revision||0,encoder=new TextEncoder();
 try{
  normalizedSettings(s);
  const project={kind:'lawdesk.video-project',version:1,appVersion:'frameright-1.6.1',savedAt:new Date().toISOString(),settings:s};
  const parts=[encoder.encode(JSON.stringify(project).slice(0,-1)+',"shots":[')];
  let bytes=parts[0].byteLength+2;
  for(let i=0;i<snapshot.length;i++){
   $('saveProjectBtn').textContent=`保存画面 ${i+1}/${snapshot.length}`;
   const {blob,url,selected,thumbnail,...plain}=snapshot[i];
   if(bytes+Math.ceil(blob.size/3)*4>PROJECT_BYTE_LIMIT)throw Error('项目文件超过 400MB，请减少截图或分批导出图片');
   const part=encoder.encode((i?',':'')+JSON.stringify({...plain,image:await dataURL(blob)}));
   bytes+=part.byteLength;
   if(bytes>PROJECT_BYTE_LIMIT)throw Error('项目文件超过 400MB，请减少截图或分批导出图片');
   parts.push(part);
  }
  parts.push(']}');
  const ok=await save(new Blob(parts,{type:'application/json'}),safeName(s.caseName||s.prefix)+'_截图项目.lawdesk');
  if(ok){if((state.revision||0)===revision)state.dirty=false;syncProjectStatus();toast('截图项目已保存，重新打开可恢复截图与备注')}
 }catch(e){toast('保存失败：'+e.message)}
 finally{state.busy=false;$('saveProjectBtn').textContent='↓ 保存截图项目';updateControls()}
}
function normalizedSettings(s={}){const defaults={watermark:true,mode:'elapsed',position:'br',size:.022,start:'',format:'png',quality:.92,caseName:'',prefix:'视频截图',color:'#ffffff',frameRate:25,sort:'time',exportCSV:false,exportMetadata:false,exportLayers:true};if(!s||typeof s!=='object'||Array.isArray(s))throw Error('项目设置无效');Object.assign(defaults,sortPreferences(s),captureOptions(s));for(const key of ['mode','position','format','color','sort']){const allowed={mode:['elapsed','clock'],position:['br','bl','tr','tl'],format:['png','jpeg','webp'],color:['#ffffff','#ffe58a','#ff9b8f','#ffb879'],sort:['time','capture']}[key];if(s[key]!==undefined&&!allowed.includes(s[key]))throw Error('项目设置包含无效选项');if(s[key]!==undefined)defaults[key]=s[key]}for(const key of ['exportCSV','exportMetadata','exportLayers'])if(s[key]!==undefined){if(typeof s[key]!=='boolean')throw Error('项目导出选项无效');defaults[key]=s[key]}if(s.watermark!==undefined){if(typeof s.watermark!=='boolean')throw Error('项目水印选项无效');defaults.watermark=s.watermark}for(const [key,min,max]of [['size',.01,.05],['quality',.1,1],['frameRate',1,240]])if(s[key]!==undefined){if(typeof s[key]!=='number'||!Number.isFinite(s[key])||s[key]<min||s[key]>max)throw Error('项目数值设置无效');defaults[key]=s[key]}for(const [key,max]of [['caseName',100],['prefix',60],['start',40]])if(s[key]!==undefined){if(typeof s[key]!=='string'||s[key].length>max)throw Error('项目文字设置无效');defaults[key]=s[key]}if(defaults.start&&!Number.isFinite(new Date(defaults.start).getTime()))throw Error('项目录像起始时间无效');return defaults}
function applySettings(s){for(const [id,key] of [['captureFormat','captureFormat'],['captureMaxEdge','captureMaxEdge'],['filenameTemplate','filenameTemplate']])$(id).value=s[key];$('captureQuality').value=s.captureQuality*100;updateCaptureOptions();state.sortDirections={...s.sortDirections};state.numberDirection=s.numberDirection;for(const key of ['exportCSV','exportMetadata','exportLayers'])$(key).checked=s[key];for(const [id,key]of [['stampMode','mode'],['stampPosition','position'],['recordStart','start'],['format','format'],['caseName','caseName'],['prefix','prefix'],['stampColor','color'],['fps','frameRate'],['sort','sort']])$(id).value=s[key];$('watermark').checked=s.watermark;$('stampSize').value=s.size*100;$('quality').value=s.quality*100;$('qualityValue').textContent=Math.round(s.quality*100)+'%';$('clockLabel').hidden=s.mode!=='clock';$('quality').disabled=s.format==='png';$('formatHint').textContent=s.format==='png'?'PNG 无损导出，不受压缩质量设置影响。':'质量越高越清晰，文件也越大。'}
async function parseProject(file){
 if(file.size>PROJECT_BYTE_LIMIT)throw Error('项目文件超过 400MB，请使用较小的分批项目');
 const data=JSON.parse(await file.text());
 if(data?.kind!=='lawdesk.video-project'||data.version!==1||!Array.isArray(data.shots)||!data.shots.length||data.shots.length>GALLERY_LIMIT)throw Error(`不是有效的截图项目，或截图数量超出 1–${GALLERY_LIMIT} 张`);
 const s=normalizedSettings(data.settings),shots=[],ids=new Set();
 let total=0;
 try{
  for(const entry of data.shots){
   if(!entry||!Number.isSafeInteger(entry.id)||entry.id<1||entry.id>Number.MAX_SAFE_INTEGER-GALLERY_LIMIT-1||ids.has(entry.id))throw Error('截图编号无效或重复');
   ids.add(entry.id);
   for(const key of ['time','requestedTime'])if(!Number.isFinite(entry[key])||entry[key]<0)throw Error('截图时间无效');
   if(!Number.isFinite(entry.fps)||entry.fps<1||entry.fps>240)throw Error('截图帧率无效');
   if(!['inherit','on','off'].includes(entry.watermark)||!['keep','exclude'].includes(entry.decision))throw Error('截图复核选项无效');
   if(typeof entry.note!=='string'||entry.note.length>2000)throw Error('截图备注无效');
   const pageBox=normalizePageBox(entry.pageBox),source=entry.source;
   if(!source||typeof source.name!=='string'||source.name.length>500||!Number.isFinite(source.size)||source.size<0||!Number.isFinite(source.lastModified)||Math.abs(source.lastModified)>8e15)throw Error('截图来源信息无效');
   if(typeof entry.createdAt!=='string'||!Number.isFinite(new Date(entry.createdAt).getTime()))throw Error('截图创建时间无效');
   if(![entry.width,entry.height].every(n=>Number.isInteger(n)&&n>0&&n<=16384)||entry.width*entry.height>40000000)throw Error('截图尺寸无效或超过处理范围');
   if(typeof entry.image!=='string'||entry.image.length>100*1024*1024)throw Error('项目截图过大');
   const match=entry.image.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/);
   if(!match)throw Error('项目截图不是有效的 PNG 或 JPG');
   const binary=atob(match[2]),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)),type='image/'+match[1];
   if(type==='image/png'){
    if(bytes.length<33||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error('项目 PNG 数据无效');
    const header=new DataView(bytes.buffer);
    if(header.getUint32(16,false)!==entry.width||header.getUint32(20,false)!==entry.height)throw Error('截图尺寸无效');
   }else{
    const dimensions=jpegDimensions(bytes);
    if(dimensions.width!==entry.width||dimensions.height!==entry.height)throw Error('截图尺寸无效');
   }
   const blob=new Blob([bytes],{type}),bitmap=await createImageBitmap(blob);
   let thumbnail;
   try{
    if(bitmap.width!==entry.width||bitmap.height!==entry.height)throw Error('截图尺寸无效');
    thumbnail=await imageThumbnail(bitmap,bitmap.width,bitmap.height);
   }finally{bitmap.close()}
   total+=blob.size+thumbnail.length*2;
   if(total>GALLERY_BYTE_LIMIT)throw Error('项目图片超过 512 MB 预算');
   shots.push({pdfPage:Number.isSafeInteger(entry.pdfPage)&&entry.pdfPage>0?entry.pdfPage:undefined,id:entry.id,time:entry.time,requestedTime:entry.requestedTime,fps:entry.fps,watermark:entry.watermark,decision:entry.decision,note:entry.note,pageBox,presentationTime:Number.isFinite(entry.presentationTime)&&entry.presentationTime>=0?entry.presentationTime:null,createdAt:entry.createdAt,width:entry.width,height:entry.height,source:{name:source.name,size:source.size,lastModified:source.lastModified,type:String(source.type||''),extension:getExtension(source.name)},blob,url:URL.createObjectURL(blob),thumbnail,selected:false});
  }
  return {shots,settings:s};
 }catch(e){shots.forEach(shot=>URL.revokeObjectURL(shot.url));throw e}
}
async function restoreProject(file){if(!file||state.busy)return;if(state.dirty&&!confirm('打开项目将替换当前图库。请确认当前截图已保存或无需保留。'))return;state.busy=true;updateControls();video.pause();try{const incoming=await parseProject(file);clearUndo();state.shots.forEach(s=>URL.revokeObjectURL(s.url));state.shots=incoming.shots;galleryPage=0;resetReviewFindings();$('reviewFilter').value='all';state.nextId=Math.max(...incoming.shots.map(s=>s.id))+1;applySettings(incoming.settings);state.dirty=false;state.revision=(state.revision||0)+1;syncProjectStatus();$('projectFileName').textContent='当前项目：'+file.name;$('projectFileName').title=file.name;$('projectFileName').hidden=false;state.ready=false;state.loadSeq++;state.cancelLoad?.();state.cancelLoad=null;if(state.url)URL.revokeObjectURL(state.url);state.url=null;state.source=null;state.sourceFile=null;video.removeAttribute('src');video.load();video.hidden=true;$('dropPrompt').hidden=false;$('dropzone').classList.remove('has-video');$('duration').textContent=timeText(0);$('timeline').value=0;$('sourceName').textContent='项目已恢复，请重新选择源视频';$('videoMeta').textContent='已恢复 '+state.shots.length+' 张截图';renderGallery();syncTime();toast('项目已恢复，截图和备注均在本地')}catch(e){toast('打开失败：'+e.message)}finally{state.busy=false;updateControls()}}
