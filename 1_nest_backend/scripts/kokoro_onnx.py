"""Local-only Kokoro CPU adapter. Deliberately independent of the model exporter."""
import json
import pathlib
import sys

def assets(cfg, voice, sha):
    folder=pathlib.Path(cfg['onnxDir']).resolve(strict=True)
    identity=json.loads((folder/'identity.json').read_text(encoding='utf8'))
    model=folder/'voice.onnx'
    weights=folder/'weights.bin'
    pack=folder/(voice+'.npy')
    if not voice.isidentifier() or identity.get('voice')!=voice or identity.get('sampleRate')!=24000:
        raise ValueError('ONNX_VOICE_OR_RATE_MISMATCH')
    for key,file in [('source',cfg['model']),('config',cfg['config']),('pack',pathlib.Path(cfg['voiceDir'])/(voice+'.pt')),
                     ('model',model),('weights',weights),('array',pack)]:
        if identity[key]!=sha(file):
            raise ValueError('ONNX_FINGERPRINT_MISMATCH: '+key)
    return identity

class CpuVoice:
    def __init__(self,cfg,identity):
        import numpy as np
        import onnxruntime as ort
        folder=pathlib.Path(cfg['onnxDir'])
        self.voicepack=np.load(folder/(identity['voice']+'.npy'),allow_pickle=False)
        if self.voicepack.dtype!=np.float32 or self.voicepack.shape[1:]!=(1,256) or self.voicepack.ndim!=3 or not np.isfinite(self.voicepack).all():
            raise ValueError('ONNX_STYLE_INVALID')
        settings=ort.SessionOptions()
        settings.intra_op_num_threads=int(cfg.get('threads',1))
        if settings.intra_op_num_threads not in (1,3,6): raise ValueError('INVALID_THREAD_COUNT')
        settings.inter_op_num_threads=1
        settings.graph_optimization_level=ort.GraphOptimizationLevel.ORT_DISABLE_ALL
        settings.enable_mem_pattern=False
        settings.enable_cpu_mem_arena=cfg.get('arena',False)
        self.vocab=json.loads(pathlib.Path(cfg['config']).read_text(encoding='utf8'))['vocab']
        self.runtime=ort.InferenceSession(str(folder/'voice.onnx'),settings,providers=['CPUExecutionProvider'])
        if [t.name for t in self.runtime.get_inputs()]!=['input_ids','ref_s','speed'] or [t.name for t in self.runtime.get_outputs()]!=['waveform','duration']:
            raise ValueError('ONNX_IO_MISMATCH')
        self.model=self

    def infer(self,phones,style):
        import numpy as np
        ids=[0,*[self.vocab[c] for c in phones if c in self.vocab],0]
        if not 2<len(ids)<=512:
            raise ValueError('ONNX_TOKEN_RANGE')
        audio,duration=self.runtime.run(None,{'input_ids':np.asarray([ids],dtype=np.int64),'ref_s':style,
                                            'speed':np.asarray(1.,dtype=np.float32)})
        if 'torch' in sys.modules or 'transformers' in sys.modules:
            raise RuntimeError('ONNX_HEAVY_IMPORT')
        if audio.ndim!=1 or duration.size!=len(ids) or not (duration>=1).all():
            raise ValueError('ONNX_OUTPUT_SHAPE')
        return audio,duration
