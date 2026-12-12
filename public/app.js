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
guest.oninput=()=>{file=null;status('');refresh();};
function status(message){$('status').textContent=message;}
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
async function submit(share){
  if(busy||!$('form').reportValidity())return;
  if(file){
    if(share&&canShareVideo()){await shareVideo();return;}
    download(file);status(share?'Video downloaded. Open WhatsApp and attach it.':'Video download started.');return;
  }
  busy=true;refresh();
  status('Generating personalized MP4… Please keep this page open.');
  try{
    const response=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json','X-Invitation-Request':'1'},body:JSON.stringify({name:guest.value})});
    if(!response.ok){const data=await response.json();throw new Error(data.error||'Request failed.');}
    const blob=await response.blob();file=new File([blob],'wedding-invitation.mp4',{type:'video/mp4'});
    if(!share){download(file);status('Video download started. You can also share the same video.');}
    else if(canShareVideo())status('Video ready. Tap Share video, then choose WhatsApp and a contact.');
    else status('This browser cannot share video files directly. Tap Download video, then attach it in WhatsApp.');
  }catch(error){file=null;status(error.message||'Request failed.');}
  finally{busy=false;refresh();}
}
$('form').onsubmit=e=>{e.preventDefault();return submit(true);};
$('generate').onclick=()=>submit(false);
refresh();
