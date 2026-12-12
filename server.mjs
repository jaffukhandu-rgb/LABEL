import http from 'node:http';
import { createReadStream, openAsBlob } from 'node:fs';
import { stat, mkdtemp, rm } from 'node:fs/promises';
import { timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeName, normalizePhone, renderInvitation } from './render.mjs';

const root = fileURLToPath(new URL('./', import.meta.url));
const password = process.env.ADMIN_PASSWORD;
const user = process.env.ADMIN_USER || 'admin';
const publicShareMode = process.env.PUBLIC_SHARE_MODE === 'true';
const localMode = !publicShareMode && process.env.NODE_ENV !== 'production' && !password;
if (!publicShareMode && !localMode && (!password || password.length < 12)) throw new Error('Set ADMIN_PASSWORD (at least 12 characters).');
const cfg = {
  token: process.env.WHATSAPP_TOKEN,
  id: process.env.WHATSAPP_PHONE_NUMBER_ID,
  version: process.env.WHATSAPP_GRAPH_VERSION,
  template: process.env.WHATSAPP_TEMPLATE_NAME,
  lang: process.env.WHATSAPP_TEMPLATE_LANGUAGE
};
const enabled = !publicShareMode && Boolean(cfg.token && /^\d+$/.test(cfg.id || '') &&
  /^v\d+\.\d+$/.test(cfg.version || '') && /^[a-z0-9_]+$/.test(cfg.template || '') &&
  /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(cfg.lang || ''));
const hash = s => createHash('sha256').update(s).digest();
const expected = hash('Basic '+Buffer.from(`${user}:${password}`).toString('base64'));
let busy = false;
const attempts = new Map();
const jobs = new Map();
const jobLifetime = 5 * 60 * 1000;
async function removeJob(id, job) {
  if (jobs.get(id) !== job || job.state === 'running' || job.readers) return;
  jobs.delete(id);
  if (job.dir) await rm(job.dir,{recursive:true,force:true}).catch(()=>{});
}
function expireJob(id, job) {
  setTimeout(() => {
    if (job.readers) expireJob(id,job);
    else void removeJob(id,job);
  },jobLifetime).unref();
}
async function runJob(id, job, name) {
  try {
    job.dir=await mkdtemp(join(tmpdir(),'invite-'));
    job.out=await renderInvitation(name,job.dir,(percent,stage)=>{
      job.percent=Math.max(job.percent,percent);job.stage=stage;
    });
    job.state='ready';job.percent=95;job.stage='Video ready';
  } catch(e) {
    console.error('Invitation job failed:',e.message.slice(0,1000));
    job.state='failed';job.error=e.message.includes('timed out')?'Video generation timed out. Please try again.':'Video generation failed. Please try again.';
    if(job.dir)await rm(job.dir,{recursive:true,force:true}).catch(()=>{});
  } finally {
    busy=false;expireJob(id,job);
  }
}

function json(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
async function body(req) {
  let bytes = 0, chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) throw new Error('Request is too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function stream(req,res,path,type,attachment=false) {
  const {size} = await stat(path);
  const range = req.headers.range;
  const headers = {'Content-Type':type,'Accept-Ranges':'bytes'};
  if (attachment) headers['Content-Disposition']='attachment; filename="wedding-invitation.mp4"';
  let start=0,end=size-1,status=200;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
      end = match[1] && match[2] ? Math.min(size-1,Number(match[2])) : size-1;
    } else start=size;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start>=size || start>end) {
      res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return;
    }
    status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length']=end-start+1;
  res.writeHead(status,headers);
  if(req.method==='HEAD'){res.end();return;}
  await new Promise((resolve,reject)=>{
    const source=createReadStream(path,{start,end});
    source.once('error',reject);
    res.once('finish',resolve);
    res.once('close',()=>{source.destroy();resolve();});
    source.pipe(res);
  });
}
async function meta(path, init) {
  const result = await fetch(`https://graph.facebook.com/${cfg.version}/${cfg.id}/${path}`,{
    ...init, headers:{Authorization:`Bearer ${cfg.token}`,...init.headers},signal:AbortSignal.timeout(30000)
  });
  const data=await result.json();
  if(!result.ok) throw new Error(`WhatsApp API rejected the request (HTTP ${result.status}, code ${data.error?.code ?? 'unknown'}).`);
  return data;
}
async function sendVideo(path, phone) {
  const form=new FormData();
  form.append('messaging_product','whatsapp');
  form.append('type','video/mp4');
  form.append('file',await openAsBlob(path,{type:'video/mp4'}),'invitation.mp4');
  const media=await meta('media',{method:'POST',body:form});
  if(!media.id) throw new Error('WhatsApp did not return a media ID.');
  const msg=await meta('messages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    messaging_product:'whatsapp',to:phone,type:'template',template:{
      name:cfg.template,language:{code:cfg.lang},components:[{type:'header',parameters:[{type:'video',video:{id:media.id}}]}]
    }
  })});
  if(!msg.messages?.[0]?.id) throw new Error('WhatsApp did not return a message ID.');
  return msg.messages[0].id;
}
const staticFiles = {
  '/':['public/index.html','text/html; charset=utf-8'],
  '/style.css':['public/style.css','text/css; charset=utf-8'],
  '/app.js':['public/app.js','text/javascript; charset=utf-8'],
  '/master.mp4':['assets/master.mp4','video/mp4'],
  '/ribbon.png':['assets/ribbon.png','image/png']
};
const server=http.createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; media-src 'self' blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (localMode && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '')) {
    json(res,403,{error:'Local access only.'});return;
  }
  if (!publicShareMode && !localMode && !timingSafeEqual(hash(req.headers.authorization || ''),expected)) {
    res.writeHead(401,{'WWW-Authenticate':'Basic realm="Private invitation sender", charset="UTF-8"'});res.end('Authentication required');return;
  }
  const path=new URL(req.url,'http://localhost').pathname;
  try {
    if (['GET','HEAD'].includes(req.method) && Object.hasOwn(staticFiles,path)) {
      const [file,type]=staticFiles[path];await stream(req,res,join(root,file),type);return;
    }
    if(req.method==='GET' && path==='/api/config'){json(res,200,{autoSend:enabled});return;}
    const jobRoute = /^\/api\/jobs\/([0-9a-f-]{36})(\/video)?$/.exec(path);
    if(jobRoute){
      const id=jobRoute[1],job=jobs.get(id);
      if(!job){json(res,404,{error:'Video session expired. Generate it again.'});return;}
      if(req.method==='GET'&&!jobRoute[2]){
        json(res,200,{state:job.state,percent:job.percent,stage:job.stage,error:job.error});return;
      }
      if(req.method==='GET'&&jobRoute[2]){
        if(job.state!=='ready'){json(res,409,{error:'Video is not ready.'});return;}
        job.readers++;
        try{await stream(req,res,job.out,'video/mp4',true);}finally{job.readers--;}
        return;
      }
      if(req.method==='DELETE'&&!jobRoute[2]&&req.headers['x-invitation-request']==='1'){
        if(job.state==='running'||job.readers){json(res,409,{error:'Video is still in use.'});return;}
        await removeJob(id,job);json(res,200,{released:true});return;
      }
      json(res,405,{error:'Method not allowed.'});return;
    }
    if(req.method!=='POST'||!['/api/generate','/api/send','/api/jobs'].includes(path)){json(res,404,{error:'Not found'});return;}
    // Cross-origin pages cannot set this header without a successful CORS preflight.
    if(req.headers['x-invitation-request']!=='1'||!req.headers['content-type']?.startsWith('application/json')||
      (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']))) {
      json(res,403,{error:'Invalid request origin.'});return;
    }
    let input,name,phone;
    const send=path==='/api/send';
    if(send&&publicShareMode){json(res,403,{error:'Automatic sending is disabled in public share mode.'});return;}
    try {
      input=await body(req); name=normalizeName(input.name);
      if(send){phone=normalizePhone(input.phone);if(input.consent!==true)throw new Error('Confirm the guest agreed to receive the invitation.');}
    } catch(e){json(res,400,{error:e.message});return;}
    if(send&&!enabled){json(res,503,{error:'WhatsApp API is not configured. Generate and share manually.'});return;}
    if(busy){json(res,409,{error:'Another invitation is being generated. Try again after it finishes.'});return;}
    if(path==='/api/jobs'){
      if(jobs.size>=8){json(res,429,{error:'Too many recent video requests. Please try again shortly.'});return;}
      const id=randomUUID(),job={state:'running',percent:0,stage:'Preparing video',readers:0};
      busy=true;jobs.set(id,job);void runJob(id,job,name);
      json(res,202,{id});return;
    }
    const key=send?hash(`${phone}\n${name}`).toString('hex'):null;
    for(const [k,t] of attempts)if(Date.now()-t>86400000)attempts.delete(k);
    if(send&&attempts.has(key)){json(res,409,{error:'This invitation was already submitted or its status is uncertain. Check WhatsApp before retrying.'});return;}
    busy=true;
    let dir;
    try {
      dir=await mkdtemp(join(tmpdir(),'invite-'));
      const out=await renderInvitation(name,dir);
      if(send){
        attempts.set(key,Date.now());
        const messageId=await sendVideo(out,phone);
        json(res,200,{messageId,status:'accepted'});
      }else await stream(req,res,out,'video/mp4',true);
    }catch(e){
      console.error('Invitation request failed:',e.message.slice(0,1000));
      if(!res.headersSent)json(res,502,{error:send&&attempts.has(key)?'WhatsApp submission failed or is uncertain. Check WhatsApp before retrying.':'Video generation failed. Please check the server logs.'});
      else res.destroy();
    }finally{if(dir)await rm(dir,{recursive:true,force:true}).catch(()=>{});busy=false;}
  }catch(e){if(!res.headersSent)json(res,500,{error:'Server error.'});else res.destroy();}
});
server.requestTimeout=15000;
server.listen(Number(process.env.PORT||3000),localMode?'127.0.0.1':'0.0.0.0',()=>console.log(publicShareMode?'Invitation sender ready (public sharing, no login).':localMode?'Invitation sender ready (local, no login).':'Invitation sender ready.'));
