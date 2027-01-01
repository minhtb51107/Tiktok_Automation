"""Offline serial cold/warm benchmark. Requires explicit directory, no Studio state."""
import hashlib, json, os, pathlib, subprocess, sys, time, wave
from kokoro_memory import memory_sample

scenes = [
    'Tôi nộp CV vào sáng thứ hai. Anh chị cho em hỏi về buổi phỏng vấn.',
    'Hôm nay tôi đi làm, gặp được một đồng nghiệp rất vui tính. Chúng tôi cùng đi ăn trưa và kể cho nhau nghe những chuyện thú vị.',
    'Tôi bắt đầu học tiếng Việt từ năm ngoái. Bây giờ tôi có thể đọc sách và nghe được những câu chuyện đời thường.',
    'Hai mươi lăm tuổi khởi nghiệp có trễ không? Tôi đã cùng chồng mở một cửa hàng nhỏ, và đang học thêm về quản lý.',
    'Anh lướt tới bài này rồi nhớ lại ngày đầu tiên mình đi làm. Em cũng nghĩ vậy, công việc phù hợp còn quan trọng hơn mức lương.',
]

def run():
    directory=pathlib.Path(sys.argv[1]).resolve()
    for delay in (0,8,16,24,36,60):
        time.sleep(delay)
        start=memory_sample()
        if start['availableMiB']>=(704 if os.environ.get('STUDIO_TTS_CONFIG','').find('onnx')>=0 else 896) and start['systemCommitAvailableMiB']>=1792:
            break
    directory.mkdir(parents=True,exist_ok=False)
    cfg=json.loads(os.environ['STUDIO_TTS_CONFIG'])
    voice=sys.argv[2]
    env=dict(os.environ, PYTHONIOENCODING='utf-8', OMP_NUM_THREADS='1', MKL_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1')
    start=memory_sample()
    if start['availableMiB']<(704 if cfg.get('backend')=='onnx' else 896) or start['systemCommitAvailableMiB']<1792:
        raise RuntimeError('Insufficient pre-benchmark headroom')
    print('start',start['availableMiB'],flush=True)
    with (directory/'stderr.log').open('w') as log, subprocess.Popen(
        [sys.executable,'-B',str(pathlib.Path(__file__).with_name('kokoro-studio.py'))],
        env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=log,encoding='utf-8') as proc:
        try:
            for i, text in enumerate(scenes):
                t=time.monotonic()
                output=directory/'assets'/f'{i}.wav'
                output.parent.mkdir(exist_ok=True)
                req={'text':text,'voice':voice,'output':str(output),'baseKey':hashlib.sha256(text.encode()).hexdigest()}
                proc.stdin.write(json.dumps(req)+'\n')
                proc.stdin.flush()
                for line in proc.stdout:
                    if not line.startswith('@STUDIO@'):continue
                    msg=json.loads(line[8:])
                    if 'ok' not in msg:continue
                    if not msg['ok']: raise RuntimeError(str(msg.get('error'))[:350])
                    m=msg['metrics']
                    with wave.open(str(output),'rb') as wav:
                        assert (wav.getframerate(),wav.getnchannels(),wav.getsampwidth())==(24000,1,2)
                        seconds=wav.getnframes()/24000
                    m.update(seconds=seconds,wall=time.monotonic()-t,sha256=hashlib.sha256(output.read_bytes()).hexdigest())
                    (directory/f'{i}.json').write_text(json.dumps(m),encoding='utf8')
                    print(i,round(m['wall'],2),seconds,m['peakRssMiB'],m['peakPrivateMiB'],m['minimumAvailableMiB'],flush=True)
                    break
                else:raise RuntimeError('worker exit')
        finally:
            proc.stdin.close()
            try:proc.wait(15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
                raise

if __name__=='__main__':
    run()
