const $=id=>document.getElementById(id);
const video=$('video'), guest=$('guest'), ribbon=$('ribbon'), seek=$('seek');
let busy=false,file=null;
function refresh(){
  const name=guest.value.trim()||'Guest Name';
  $('guest-preview').textContent=name;
  ribbon.style.setProperty('--name-size',`${Math.min(8.2,153/Math.max(1,[...name].length))}cqw`);
  ribbon.hidden=video.currentTime>=3;
  guest.disabled=busy;
  $('send').disabled=busy;
  $('generate').disabled=busy;
  $('send').textContent=busy?'Please wait…':file?(canShareVideo()?'Share video':'Download video'):'Generate & share';
}
function time(t){return `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;}
video.addEventListener('timeupdate',()=>{seek.value=video.currentTime;$('clock').textContent=`${time(video.currentTime)} / ${time(video.duration||40)}`;refresh();});
video.addEventListener('loadedmetadata',()=>seek.max=video.duration);
video.addEventListener('play',()=>{$('play').textContent='Pause';$('play').setAttribute('aria-label','Pause video');});
video.addEventListener('pause',()=>{$('play').textContent='Play';$('play').setAttribute('aria-label','Play video');});
$('play').onclick=()=>video.paused?video.play().catch(()=>{$('status').textContent='Unable to play preview.';}):video.pause();
$('mute').onclick=()=>{video.muted=!video.muted;$('mute').textContent=video.muted?'Unmute':'Mute';$('mute').setAttribute('aria-label',video.muted?'Unmute video':'Mute video');};
seek.oninput=()=>{video.currentTime=Number(seek.value);refresh();};
guest.oninput=()=>{file=null;status('');$('progress-panel').hidden=true;refresh();};
function status(message){$('status').textContent=message;}
function progress(value, stage){
  const percent=Math.max(0,Math.min(100,Math.floor(value)));
  $('progress-panel').hidden=false;
  $('generation-progress').value=percent;
  $('progress-percent').textContent=percent+'%';
  $('progress-stage').textContent=stage;
}
function canShareVideo(){
  try{return Boolean(file&&navigator.share&&navigator.canShare?.({files:[file]}));}
  catch{return false;}
}
function download(blob){
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='wedding-invitation.mp4';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function shareVideo(){
  busy=true;refresh();
  try{
    await navigator.share({files:[file]});
    status('Share menu completed. Sending is managed by WhatsApp.');
  }catch(error){
    status(error.name==='AbortError'?'Sharing cancelled. Tap Share video to try again.':'Sharing could not open. Try again or download the MP4.');
  }finally{busy=false;refresh();}
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function checked(response){
  if(response.ok)return response;
  const data=await response.json().catch(()=>({}));
  throw new Error(data.error||'Server request failed. Please try again.');
}
async function generateVideo(name){
  const start=await checked(await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Invitation-Request':'1'},body:JSON.stringify({name})}));
  const {id}=await start.json();
  const path='/api/jobs/'+encodeURIComponent(id);
  const deadline=Date.now()+240000;
  while(true){
    if(Date.now()>deadline)throw new Error('Video generation is taking too long. Please try again.');
    const job=await (await checked(await fetch(path,{cache:'no-store'}))).json();
    progress(job.percent,job.stage);
    if(job.state==='failed')throw new Error(job.error||'Video generation failed.');
    if(job.state==='ready')break;
    await sleep(750);
  }
  progress(95,'Downloading video to your device');
  const response=await checked(await fetch(path+'/video'));
  let blob;
  const total=Number(response.headers.get('Content-Length'));
  if(response.body?.getReader && total>0){
    const reader=response.body.getReader();let received=0;const chunks=[];
    while(true){
      const {done,value}=await reader.read();if(done)break;
      chunks.push(value);received+=value.byteLength;
      progress(95+Math.min(4,Math.floor(5*received/total)),'Downloading video to your device');
    }
    if(received!==total)throw new Error('Video download was interrupted. Please try again.');
    blob=new Blob(chunks,{type:'video/mp4'});
  }else blob=await response.blob();
  if(!blob.size)throw new Error('The generated video is empty. Please try again.');
  // Release the temporary server file only after the entire video arrives.
  void fetch(path,{method:'DELETE',headers:{'X-Invitation-Request':'1'}}).catch(()=>{});
  return new File([blob],'wedding-invitation.mp4',{type:'video/mp4'});
}
async function submit(share){
  if(busy||!$('form').reportValidity())return;
  if(file){
    if(share&&canShareVideo()){await shareVideo();return;}
    download(file);status(share?'Video downloaded. Open WhatsApp and attach it.':'Video download started.');return;
  }
  busy=true;refresh();
  progress(0,'Preparing video');status('Please keep this page open.');
  try{
    file=await generateVideo(guest.value);
    progress(100,'Video ready');
    if(!share){download(file);status('Video download started. You can also share the same video.');}
    else if(canShareVideo())status('Video ready. Tap Share video, then choose WhatsApp and a contact.');
    else status('This browser cannot share video files directly. Tap Download video, then attach it in WhatsApp.');
  }catch(error){file=null;$('progress-stage').textContent='Generation stopped';status(error.message||'Request failed.');}
  finally{busy=false;refresh();}
}
$('form').onsubmit=e=>{e.preventDefault();return submit(true);};
$('generate').onclick=()=>submit(false);
refresh();
