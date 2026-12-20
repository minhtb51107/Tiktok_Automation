import { expect, it, jest } from '@jest/globals';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectImageContainer, MAX_IMAGE_BYTES } from './studio-media';

const { verifyStillImages } = require('../../scripts/sparse-render.cjs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5T8AAAAASUVORK5CYII=', 'base64');
const webp = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAAAcQ/Y/+BwAAAA==', 'base64');
const gif = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');

function animatedPng() {
  const marker = Buffer.alloc(20);
  marker.writeUInt32BE(8);
  marker.write('acTL', 4);
  return Buffer.concat([png.subarray(0, 33), marker, png.subarray(33)]);
}

function animatedWebp() {
  const marker = Buffer.alloc(14);
  marker.write('ANIM');
  marker.writeUInt32LE(6, 4);
  const image = Buffer.concat([webp, marker]);
  image.writeUInt32LE(image.length - 8, 4);
  return image;
}

it('reads media by container bytes and distinguishes motion from incomplete files', () => {
  expect(inspectImageContainer(png)).toMatchObject({extension:'png',animated:false});
  expect(inspectImageContainer(webp)).toMatchObject({extension:'webp',animated:false});
  expect(inspectImageContainer(animatedPng()).animated).toBe(true);
  expect(inspectImageContainer(animatedWebp()).animated).toBe(true);
  expect(() => inspectImageContainer(webp.subarray(0,-1))).toThrow('IMAGE_CONTAINER_INVALID');
  expect(() => inspectImageContainer(png.subarray(0,-1))).toThrow('IMAGE_CONTAINER_INVALID');
});

it('preserves original image bytes and verifies decoded frame count without trusting URL or MIME', async () => {
  const mp4 = Buffer.concat([Buffer.from('\0\0\0\x18ftypisom'),Buffer.alloc(24)]);
  const byPath: Record<string,Buffer> = {'/false.jpg':webp,'/photo':png,'/motion':animatedPng(),
    '/gif':gif,'/video':mp4,'/unknown':Buffer.alloc(30),'/bad':webp.subarray(0,-1)};
  const server = createServer((req,res)=>{
    if (req.url==='/redirect') { res.writeHead(302,{Location:'/photo'}).end(); return; }
    res.setHeader('Content-Type','application/octet-stream');
    res.end(byPath[req.url] ?? webp);
  });
  const dir=await mkdtemp(join(tmpdir(),'studio-image-probe-'));
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
    const run=jest.fn(async(exe:string,args:string[])=>{
      const bytes=await readFile(exe==='ffprobe'?args[args.length-1]:args[args.indexOf('-i')+1]);
      const info=inspectImageContainer(bytes);
      if(exe==='ffmpeg')return '';
      return JSON.stringify({streams:[{width:info.width,height:info.height,
        codec_name:info.extension,nb_read_frames:info.extension==='gif'?'2':'1'}]});
    });
    const verify=(url:string)=>verifyStillImages([origin+url],run,dir,inspectImageContainer,MAX_IMAGE_BYTES);
    await expect(verify('/false.jpg')).resolves.toBeNull();
    await expect(verify('/photo')).resolves.toBeNull();
    await expect(verify('/motion')).resolves.toBe('ANIMATED_IMAGE');
    await expect(verify('/gif')).resolves.toBe('ANIMATED_IMAGE');
    await expect(verify('/video')).resolves.toBe('VIDEO_CONTAINER');
    await expect(verify('/unknown')).resolves.toBe('UNSUPPORTED_IMAGE_FORMAT');
    await expect(verify('/bad')).resolves.toBe('INVALID_IMAGE');
    await expect(verify('/redirect')).resolves.toBe('IMAGE_VERIFICATION_FAILED');
    await expect(verify('/api/studio/data/conversations/media/'+'0'.repeat(64))).resolves.toBe('IMAGE_HASH_MISMATCH');
    expect(run.mock.calls.filter(([exe])=>exe==='ffmpeg')).toHaveLength(2);
    expect(await readdir(dir)).toEqual([]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    await rm(dir,{recursive:true,force:true});
  }
});
