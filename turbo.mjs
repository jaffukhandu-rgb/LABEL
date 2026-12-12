import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const turboDir = fileURLToPath(new URL('./assets/turbo/', import.meta.url));
export const turboVideoArgs = [
  '-c:v','libx264','-threads','2','-preset','veryfast',
  '-pix_fmt','yuv420p','-r','30','-g','90','-bf','0',
  '-profile:v','high','-level:v','4.1','-sc_threshold','0',
  '-b:v','2800k','-maxrate','3200k','-bufsize','6400k',
  '-video_track_timescale','90000'
];
function ffmpeg(args) {
  const result = spawnSync('ffmpeg', ['-hide_banner','-loglevel','error','-nostdin','-y',...args], {stdio:'inherit'});
  if (result.error || result.status !== 0) throw result.error || new Error('Turbo preparation failed.');
}
// Build-time only: no per-guest 4K decoding or encoding of the unchanged tail.
if (process.argv[2] === 'prepare') {
  const master = fileURLToPath(new URL('./assets/master.mp4', import.meta.url));
  mkdirSync(turboDir,{recursive:true});
  const scale = 'scale=1080:1920:flags=lanczos,setsar=1,fps=30';
  ffmpeg(['-threads','2','-i',master,'-t','3','-map','0:v:0','-an','-filter_threads','2','-vf',scale,'-c:v','ffv1','-threads','2','-pix_fmt','yuv420p',join(turboDir,'head.mkv')]);
  ffmpeg(['-threads','2','-ss','3','-i',master,'-map','0:v:0','-an','-filter_threads','2','-vf',scale,...turboVideoArgs,join(turboDir,'tail.mp4')]);
  ffmpeg(['-i',master,'-map','0:a:0','-vn','-c:a','aac','-b:a','128k',join(turboDir,'audio.m4a')]);
  console.log('Turbo video assets prepared.');
}
