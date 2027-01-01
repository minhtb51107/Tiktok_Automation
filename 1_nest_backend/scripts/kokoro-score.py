"""Summarize measured serial Kokoro scenes. Comparisons require identical requests."""
import json
import pathlib
import sys
import wave
import numpy as np

def pcm(file):
    with wave.open(str(file),'rb') as stream:
        if (stream.getframerate(),stream.getnchannels(),stream.getsampwidth())!=(24000,1,2):
            raise ValueError('Unexpected WAV format')
        x=np.frombuffer(stream.readframes(stream.getnframes()),dtype='<i2').astype(np.float64)/32768
    if x.size<2400 or not np.isfinite(x).all() or np.max(np.abs(x))<1e-6:
        raise ValueError('Invalid or silent output')
    return x

def quality(x,y):
    n=min(len(x),len(y))
    def envelope(z):
        return np.sqrt(np.mean(z[:n//480*480].reshape((-1,480))**2,axis=1))
    def rms(z):
        return float(10*np.log10(np.mean(z*z)+1e-12))
    return dict(lengthDiffMs=round((len(y)-len(x))/24,2),absolutePeak=float(np.max(np.abs(y))),
                clips=int((np.abs(y)>=32767/32768).sum()),rmsDb=rms(y),deltaDb=rms(y)-rms(x),
                pcm=float(np.corrcoef(x[:n],y[:n])[0,1]),
                envelope20ms=float(np.corrcoef(envelope(x),envelope(y))[0,1]))

def summarize(reference,folder):
    rows=[]
    for i in range(5):
        fn=folder/f'{i}.json'
        if not fn.exists(): break
        m=json.loads(fn.read_text(encoding='utf8'))
        a=json.loads((reference/f'{i}.json').read_text(encoding='utf8'))
        inputs=lambda x: ''.join(c['text'].replace(' ','') for c in x['chunkSamples'])
        if inputs(m)!=inputs(a):raise ValueError('Scene text changed')
        name=pathlib.Path('assets')/f'{i}.wav'
        q=quality(pcm(reference/name),pcm(folder/name))
        if m['backend']=='onnx' and (m['torchImported'] or m['transformersImported']):
            raise ValueError('Heavy import')
        rows.append(dict(i=i,seconds=m['seconds'],wall=m['wall'],rtf=m['wall']/m['seconds'],
                         loadMs=None if not m['modelAfter'] else m['modelAfter']['atMs']-m['modelBefore']['atMs'],
                         rss=m['peakRssMiB'],private=m['peakPrivateMiB'],minimum=m['minimumAvailableMiB'],
                         before=m['runtimeBefore']['availableMiB'] if m['runtimeBefore'] else m['inferenceBefore']['availableMiB'],
                         after=m['inferenceAfter']['privateMiB'],quality=q))
    if not rows:return dict(profile=folder.name,scenes=[],complete=False)
    total=sum(r['wall'] for r in rows)
    return dict(profile=folder.name,complete=len(rows)==5,scenes=rows,seconds=total,
                rtf=total/sum(r['seconds'] for r in rows),privateDelta=rows[-1]['after']-rows[0]['after'],
                minFree=min(r['minimum'] for r in rows),peakPrivate=max(r['private'] for r in rows),
                peakRss=max(r['rss'] for r in rows))

if __name__=='__main__':
    root=pathlib.Path(sys.argv[1])
    print(json.dumps([summarize(root/sys.argv[2],root/tag) for tag in sys.argv[2:]],allow_nan=False))
