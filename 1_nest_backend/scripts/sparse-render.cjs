const path = require('node:path');
const fs = require('node:fs/promises');
const {createHash, randomUUID} = require('node:crypto');

async function verifyStillImages(uris, command, dir, inspect, maxBytes, check = () => {}) {
  for (const uri of uris) {
    check();
    if (!uri.startsWith('http://127.0.0.1:')) return 'NONLOCAL_IMAGE';
    const file = path.join(dir, 'image-probe-' + randomUUID());
    try {
      const response = await fetch(uri, {redirect:'error', signal:AbortSignal.timeout(6000)});
      if (!response.ok || !response.body) return 'IMAGE_UNAVAILABLE';
      const parts = [];
      let size = 0;
      for await (const part of response.body) {
        size += part.length;
        if (size > maxBytes) return 'IMAGE_TOO_LARGE';
        parts.push(part);
      }
      const bytes = Buffer.concat(parts);
      const hashName = /\/(?:conversations\/media|source-images)\/([a-f0-9]{64})$/.exec(new URL(uri).pathname)?.[1];
      if (hashName && createHash('sha256').update(bytes).digest('hex') !== hashName)
        return 'IMAGE_HASH_MISMATCH';
      let info;
      try { info = inspect(bytes); }
      catch (error) {
        if (bytes.toString('ascii',4,8)==='ftyp' && /^(?:isom|iso[2-9]|mp4.|avc1|qt  )$/u.test(bytes.toString('ascii',8,12)))
          return 'VIDEO_CONTAINER';
        return error.message.includes('UNSUPPORTED_FORMAT') ? 'UNSUPPORTED_IMAGE_FORMAT' : 'INVALID_IMAGE';
      }
      if (info.animated) return 'ANIMATED_IMAGE';
      await fs.writeFile(file, bytes, {flag:'wx'});
      check();
      const probe = JSON.parse(await command('ffprobe', [
        '-v','error','-read_intervals','%+#2','-count_frames','-select_streams','v:0',
        '-show_entries','stream=codec_name,width,height,nb_read_frames','-of','json',file,
      ], true, 15000));
      const [image] = probe.streams ?? [];
      const expectedCodec = {jpg:'mjpeg',png:'png',webp:'webp',gif:'gif'}[info.extension];
      if (Number(image?.nb_read_frames) > 1) return 'ANIMATED_IMAGE';
      if (Number(image?.nb_read_frames)!==1 || image.codec_name!==expectedCodec ||
          image.width!==info.width || image.height!==info.height) return 'INVALID_IMAGE';
      check();
      await command('ffmpeg', ['-v','error','-xerror','-err_detect','crccheck','-i',file,'-frames:v','1','-f','null','-'], true, 15000);
    } catch {
      return 'IMAGE_VERIFICATION_FAILED';
    } finally {
      await fs.unlink(file).catch(()=>{});
    }
  }
  return null;
}

async function renderSparse({ plan, dir, renderer, options, manifest, background, metrics, command, tick, check }) {
  const { fps, width, height, frameRange: [start, end] } = manifest;
  const total = end - start + 1;
  const timelineFps = options.inputProps.timeline.fps;
  const fpsScale = fps / timelineFps;
  const tStart = Math.floor(start / fpsScale);
  const tEnd = Math.floor(end / fpsScale);
  const tTotal = tEnd - tStart + 1;
  const layer = renderLayer => ({
    ...options, inputProps: { ...options.inputProps, renderLayer },
    composition: { ...options.composition, props: { ...options.composition.props, renderLayer } },
  });
  const cardOptions = layer('CARDS');
  const cardInputs = [];
  const captureStarted = Date.now();
  for (const state of plan.states) {
    check();
    const output = path.join(dir, `card-${state.capture}.png`);
    tick('Capturing static Threads card', cardInputs.length, plan.states.length);
    await renderer.renderStill({ ...cardOptions, frame: state.capture, output, imageFormat: 'png', overwrite: false });
    cardInputs.push(output);
  }
  metrics.cardCaptures = cardInputs.length;
  metrics.cardCaptureMs = Date.now() - captureStarted;

  check();
  tick('Collecting existing timeline audio', 0, total);
  const audioStart = Date.now();
  let last = 0;
  const audio = await renderer.renderFrames({
    ...layer('AUDIO'),
    outputDir: null, imageFormat: 'none', frameRange: [tStart, tEnd], concurrency: 1,
    onStart() {}, onFrameUpdate(done) {
      if (Date.now() - last >= 1000 || done === tTotal) {
        last = Date.now();
        tick('Collecting existing timeline audio', Math.min(total, Math.round(done * fpsScale)), total);
      }
    },
  });
  metrics.audioCollectionMs = Date.now() - audioStart;
  await renderer.stitchFramesToVideo({
    assetsInfo: audio.assetsInfo, codec: 'wav', audioCodec: 'pcm-16',
    outputLocation: path.join(dir, 'mix.wav'), fps: timelineFps, width, height,
    cancelSignal: options.cancelSignal,
  });
  metrics.audioMixMs = Date.now() - audioStart - metrics.audioCollectionMs;

  await options.puppeteerInstance?.close({ silent: true }).catch(() => {});

  check();
  const compositingStarted = Date.now();
  tick('Compositing gameplay and card states');
  const spanAtFps = Math.round(plan.span * fpsScale);
  const phase = plan.loop ? start % spanAtFps : start;
  const filters = [`[0:v]trim=start_frame=${phase},setpts=N/(${fps}*TB)[base]`];
  let input = 'base';
  for (const [i, state] of plan.states.entries()) {
    const output = `v${i}`;
    // Half-frame margin avoids floating-point rounding at the frame boundary.
    const sStart = Math.round(state.start * fpsScale);
    const sEnd = Math.round(state.end * fpsScale);
    const from = (sStart - start - 0.5) / fps, until = (sEnd - start - 0.5) / fps;
    filters.push(`[${input}][${i + 1}:v]overlay=enable='gte(t,${from})*lt(t,${until})'[${output}]`);
    input = output;
  }
  const filterFile = path.join(dir, 'sparse-filters.txt');
  await require('node:fs/promises').writeFile(filterFile, filters.join(';'));
  await command('ffmpeg', [
    '-v', 'error', '-n', ...(plan.loop ? ['-stream_loop', '-1'] : []), '-i', background,
    ...cardInputs.flatMap(image => ['-i', image]), '-filter_complex_threads', '1',
    '-filter_complex_script', filterFile, '-map', `[${input}]`, '-frames:v', String(total),
    '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    path.join(dir, 'video-silent.mp4'),
  ], true);
  metrics.compositeAndEncodeMs = Date.now() - compositingStarted;
}

module.exports = { renderSparse, verifyStillImages };
