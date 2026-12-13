import { spawn } from 'node:child_process';
import { writeFile, stat, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { turboDir, turboVideoArgs } from './turbo.mjs';

const assets = fileURLToPath(new URL('./assets/', import.meta.url));
const windows = process.platform === 'win32';
const fonts = windows
  ? join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'Fonts')
  : '/usr/share/fonts/truetype/liberation';
export function normalizeName(input) {
  if (typeof input !== 'string') throw new Error('Enter a guest name.');
  if (/\p{C}/u.test(input)) throw new Error('Guest names cannot contain control or invisible characters.');
  const name = input.trim().replace(/\p{Zs}+/gu, ' ');
  if (!name) throw new Error('Enter a guest name.');
  if ([...name].length > 48) throw new Error('Guest name must be 48 characters or fewer.');
  // Text is passed through a UTF-8 file with FFmpeg expansion disabled.
  // Allow visible punctuation and common symbols, not markup or filter expressions.
  if (!/^[\p{L}\p{M}\p{N}\p{P}\p{Sc} +=]+$/u.test(name) || /[{}<>]/u.test(name)) {
    throw new Error('Use letters, numbers and punctuation such as #, @, &, !, /, or +. Avoid emojis and braces.');
  }
  return name;
}
export function normalizePhone(input) {
  if (typeof input !== 'string') throw new Error('Enter a WhatsApp number.');
  const phone = input.trim().replace(/[\s()-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Enter the number with its country code, e.g. +919876543210.');
  return phone.slice(1);
}
function run(args, cwd, seconds, onProgress = () => {}) {
  return new Promise((resolve,reject) => {
    const proc = spawn('ffmpeg', ['-progress','pipe:1','-nostats',...args], {cwd,stdio:['ignore','pipe','pipe']});
    let log = '', pending = '', timedOut = false;
    proc.stdout.on('data', b => {
      pending += b.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const time = Number(line.slice(12));
          if (Number.isFinite(time)) onProgress(Math.max(0,Math.min(1,time / (seconds * 1000000))));
        }
      }
    });
    proc.stderr.on('data', b => { log = (log + b).slice(-4000); });
    const timer = setTimeout(() => {timedOut=true;proc.kill('SIGKILL');},180000);
    proc.once('error', err => {clearTimeout(timer); reject(err);});
    proc.once('close', code => {clearTimeout(timer); code === 0 && !timedOut ? resolve() : reject(new Error(timedOut?'Video generation timed out.':'Render failed: '+log));});
  });
}
export async function renderInvitation(input, dir, onProgress = () => {}) {
  const name = normalizeName(input);
  dir = resolve(dir);
  const nameFile = join(dir,'name.txt');
  const out = join(dir,'invitation.mp4');
  await writeFile(nameFile,name,'utf8');
  await copyFile(join(fonts, windows ? 'times.ttf' : 'LiberationSerif-Regular.ttf'), join(dir,'regular.ttf'));
  await copyFile(join(fonts, windows ? 'timesbi.ttf' : 'LiberationSerif-BoldItalic.ttf'), join(dir,'bold-italic.ttf'));
  const size = Math.min(74, Math.floor(1380 / [...name].length));
  const turbo = process.env.TURBO_RENDER === 'true';
  const filter = [
    turbo ? '[0:v]setsar=1[base]' : '[0:v]scale=1080:1920:flags=lanczos,setsar=1[base]',
    "[base][1:v]overlay=x=90:y=1496:enable='lt(t,3)'[ribbon]",
    `[ribbon]drawtext=fontfile=regular.ttf:text='Especially for':fontsize=43:fontcolor=0x51432f:x=(w-tw)/2:y=1514:enable='lt(t,3)',drawtext=fontfile=bold-italic.ttf:textfile=name.txt:expansion=none:fontsize=${size}:fontcolor=0x3e3021:x=(w-tw)/2:y=1568:enable='lt(t,3)'[v]`
  ].join(';');
  const common = ['-hide_banner','-loglevel','error','-nostdin','-y','-threads','2'];
  onProgress(1,'Rendering personalized video');
  if (turbo) {
    const head = join(dir,'head.mp4');
    await run([...common,'-i',join(turboDir,'head.mkv'),'-i',join(assets,'ribbon.png'),
      '-filter_complex_threads','2','-filter_complex',filter,'-map','[v]','-an','-t','3',
      ...turboVideoArgs,head],dir,3,p=>onProgress(1+Math.floor(87*p),'Rendering personalized opening'));
    onProgress(89,'Combining original video and music');
    await copyFile(join(turboDir,'tail.mp4'),join(dir,'tail.mp4'));
    await writeFile(join(dir,'parts.txt'),"file 'head.mp4'\nfile 'tail.mp4'\n",'utf8');
    await run([...common,'-f','concat','-safe','1','-i','parts.txt','-i',join(turboDir,'audio.m4a'),
      '-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart',out],dir,40,p=>onProgress(89+Math.floor(5*p),'Combining original video and music'));
  } else {
    await run([...common,'-i',join(assets,'master.mp4'),'-i',join(assets,'ribbon.png'),
      '-filter_complex_threads','2','-filter_complex',filter,'-map','[v]','-map','0:a:0',
      '-c:v','libx264','-threads','2','-preset','veryfast','-pix_fmt','yuv420p','-r','30',
      '-b:v','2800k','-maxrate','3200k','-bufsize','6400k','-c:a','aac','-b:a','128k','-movflags','+faststart',out],dir,40,p=>onProgress(1+Math.floor(93*p),'Rendering personalized video'));
  }
  if ((await stat(out)).size > 16000000) throw new Error('Rendered video exceeds the WhatsApp size limit.');
  onProgress(95,'Video ready');
  return out;
}
