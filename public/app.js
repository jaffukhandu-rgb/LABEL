const $=id=>document.getElementById(id);
const video=$('video'), guest=$('guest'), ribbon=$('ribbon'), seek=$('seek');
let enabled=false,busy=false,file=null;
function refresh(){
  const name=guest.value.trim()||'Guest Name';
  $('guest-preview').textContent=name;
  ribbon.style.setProperty('--name-size',`${Math.min(8.2,153/Math.max(1,[...name].length))}cqw`);
  ribbon.hidden=video.currentTime>=3;
  $('send').disabled=busy||!enabled;
  $('generate').disabled=busy;
  $('share').disabled=busy;
}
function time(t){return `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;}
video.addEventListener('timeupdate',()=>{seek.value=video.currentTime;$('clock').textContent=`${time(video.currentTime)} / ${time(video.duration||40)}`;refresh();});
video.addEventListener('loadedmetadata',()=>seek.max=video.duration);
video.addEventListener('play',()=>{$('play').textContent='Pause';$('play').setAttribute('aria-label','Pause video');});
video.addEventListener('pause',()=>{$('play').textContent='Play';$('play').setAttribute('aria-label','Play video');});
$('play').onclick=()=>video.paused?video.play().catch(()=>{$('status').textContent='Unable to play preview.';}):video.pause();
$('mute').onclick=()=>{video.muted=!video.muted;$('mute').textContent=video.muted?'Unmute':'Mute';$('mute').setAttribute('aria-label',video.muted?'Unmute video':'Mute video');};
seek.oninput=()=>{video.currentTime=Number(seek.value);refresh();};
guest.oninput=()=>{file=null;$('share').hidden=true;refresh();};
function status(message){$('status').textContent=message;}
function download(blob){
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='wedding-invitation.mp4';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function submit(send){
  if(busy)return;
  if(!$('form').reportValidity())return;
  if(send){
    if(!/^\+[1-9]\d{7,14}$/.test($('phone').value.trim().replace(/[\s()-]/g,''))){status('Enter a valid international WhatsApp number.');return;}
    if(!$('consent').checked){status('Confirm the guest agreed to receive this invitation.');return;}
    if(!confirm(`Generate and send the invitation for ${guest.value.trim()} to ${$('phone').value}?`))return;
  }
  busy=true;file=null;$('share').hidden=true;refresh();
  status('Generating personalized MP4… Please keep this page open.');
  try{
    const response=await fetch(send?'/api/send':'/api/generate',{method:'POST',headers:{'Content-Type':'application/json','X-Invitation-Request':'1'},body:JSON.stringify({name:guest.value,phone:$('phone').value,consent:$('consent').checked})});
    if(!response.ok){const data=await response.json();throw new Error(data.error||'Request failed.');}
    if(send){await response.json();status('WhatsApp accepted the invitation. Delivery has not been confirmed.');}
    else{
      const blob=await response.blob();file=new File([blob],'wedding-invitation.mp4',{type:'video/mp4'});
      download(blob);$('share').hidden=!navigator.canShare?.({files:[file]});
      status('Personalized video generated. Download complete or started. You can attach it in WhatsApp.');
    }
  }catch(error){status(error.message||'Request failed.');}
  finally{busy=false;refresh();}
}
$('form').onsubmit=e=>{e.preventDefault();submit(true);};
$('generate').onclick=()=>submit(false);
$('share').onclick=async()=>{if(file&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]});status('Share sheet completed. WhatsApp delivery is not verified.');}catch(e){if(e.name!=='AbortError')status('Sharing failed. Use the downloaded video instead.');}}};
fetch('/api/config').then(r=>{if(!r.ok)throw Error();return r.json();}).then(c=>{enabled=c.autoSend;$('config').textContent=enabled?'WhatsApp API configured.':'Automatic sending is not configured. Download and share is available.';refresh();}).catch(()=>status('Could not load server configuration.'));
refresh();
