// Extract embedded screenshots only. Never execute PDF actions or rasterize overlays.
async function readScreenshotImage(stream,canvas){
 const get=k=>stream.dict.lookup(PDFLib.PDFName.of(k));
 const width=get('Width')?.asNumber(),height=get('Height')?.asNumber();
 if(![width,height].every(v=>Number.isInteger(v)&&v>0&&v<=16384)||width*height>40000000)throw Error('图片尺寸超出范围');
 const filter=String(get('Filter')||'').replace(/[\[\]\s]/g,''),color=String(get('ColorSpace'));
 if(get('SMask')||get('Mask')||get('Decode')||get('DecodeParms')||get('BitsPerComponent')?.asNumber()!==8||!['/DeviceRGB','/DeviceGray'].includes(color))throw Error('暂不支持这种图片编码或透明蒙版');
 const bytes=stream.getContents();
 if(filter==='/DCTDecode'){
  const size=jpegDimensions(bytes);
  if(size.width!==width||size.height!==height)throw Error('JPEG 尺寸不符');
  const blob=new Blob([bytes],{type:'image/jpeg'}),bitmap=await createImageBitmap(blob);
  bitmap.close();return {blob,width,height};
 }
 if(filter&&filter!=='/FlateDecode')throw Error('暂不支持这种图片压缩格式');
 const channels=color==='/DeviceRGB'?3:1,raw=new Uint8Array(width*height*channels);
 const input=new Blob([bytes]).stream(),reader=(filter?input.pipeThrough(new DecompressionStream('deflate')):input).getReader();
 let offset=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;
  if(offset+value.length>raw.length)throw Error('图片数据超过声明尺寸');
  raw.set(value,offset);offset+=value.length;
 }}finally{await reader.cancel()}
 if(offset!==raw.length)throw Error('图片数据不完整');
 canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(width,height),rgba=image.data;
 for(let i=0,j=0;i<raw.length;i+=channels,j+=4){
  rgba[j]=raw[i];rgba[j+1]=raw[i+(channels===3?1:0)];rgba[j+2]=raw[i+channels-1];rgba[j+3]=255;
 }
 ctx.putImageData(image,0,0);
 return {blob:await canvasBlob(canvas),width,height};
}
async function importScreenshotPDF(file){
 if(!file||state.busy)return;
 const button=$('importPDF'),canvas=document.createElement('canvas'),added=[];
 let page=0,used=retainedImageBytes();
 state.busy=true;updateControls();
 try{
  if(file.size>PROJECT_BYTE_LIMIT)throw Error('PDF 超过 400 MB，请先拆分');
  const doc=await PDFLib.PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
  const pages=doc.getPages();
  if(!pages.length||pages.length>GALLERY_LIMIT-state.shots.length)throw Error('PDF 为空或超过图库剩余容量');
  const source={name:file.name,size:file.size,lastModified:file.lastModified,type:'application/pdf',extension:'.pdf'};
  const createdAt=new Date().toISOString();
  for(const item of pages){
   page++;button.textContent='读取 '+page+'/'+pages.length;
   const objects=item.node.Resources()?.lookup(PDFLib.PDFName.of('XObject'));
   const images=(objects?.entries()||[]).map(([,ref])=>doc.context.lookup(ref)).filter(obj=>String(obj?.dict?.lookup(PDFLib.PDFName.of('Subtype')))==='/Image');
   if(images.length!==1)throw Error('需要每页一张独立图片的截图 PDF');
   const data=await readScreenshotImage(images[0],canvas);
   used+=data.blob.size;if(used>GALLERY_BYTE_LIMIT)throw Error('超过图库 512 MB 图片预算，请分批导入');
   added.push({...data,source,pdfPage:page,time:0,requestedTime:0,presentationTime:null,fps:25,createdAt,watermark:'off',decision:'keep',note:'',selected:false,pageBox:null});
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  for(const shot of added){shot.url=URL.createObjectURL(shot.blob);shot.id=state.nextId++}
  state.shots.push(...added);pushUndo({type:'pdfImport',ids:added.map(s=>s.id)});
  resetReviewFindings();galleryPage=0;$('reviewFilter').value='all';
  markDirty();renderGallery();$('gallery').scrollTop=0;
  toast('已导入 '+added.length+' 张原图，可继续添加截图');
 }catch(e){
  for(const s of added)if(s.url&&!state.shots.includes(s))URL.revokeObjectURL(s.url);
  toast('导入失败'+(page?' · 第 '+page+' 页':'')+'：'+(page||e.message.includes('容量')||e.message.includes('400 MB')?e.message:'请使用未加密的截图 PDF'));
 }finally{canvas.width=canvas.height=0;state.busy=false;button.textContent='导入 PDF';updateControls()}
}
$('importPDF').onclick=()=>$('pdfInput').click();
$('pdfInput').onchange=e=>{const file=e.target.files[0];e.target.value='';importScreenshotPDF(file)};
