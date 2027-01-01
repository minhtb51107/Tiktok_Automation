"""Offline one-shot CPU export. Write weights externally to bound serialization memory.
Run with STUDIO_TTS_CONFIG, torch, onnx, numpy, installed Kokoro source and a new output folder.
"""
import hashlib, io, json, os, pathlib, runpy, sys
from kokoro_memory import memory_sample

def sha(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()

def main(folder,voice):
    sample=memory_sample()
    if not sample or sample['availableMiB']<850 or sample['systemCommitAvailableMiB']<3072:
        raise RuntimeError('Insufficient export headroom')
    folder.mkdir(exist_ok=False,parents=True)
    sys.stdin=io.StringIO('')
    worker=runpy.run_path(str(pathlib.Path(__file__).with_name('kokoro-studio.py')))
    # Reuse the native monitor and the same 256/512 MiB emergency stops.
    worker['observe_memory'].__globals__['active']=True
    cfg=worker['config']()
    import torch, numpy as np
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    from kokoro_vietnamese.core import prepare_transformers_for_kokoro
    prepare_transformers_for_kokoro()
    from kokoro_vietnamese._kokoro.model import KModel, KModelForONNX
    config=pathlib.Path(cfg['config'])
    weights=pathlib.Path(cfg['model'])
    pack=pathlib.Path(cfg['voiceDir'])/(voice+'.pt')
    style=torch.load(pack,map_location='cpu',weights_only=True)
    assert style.ndim==3 and tuple(style.shape[1:])==(1,256) and torch.isfinite(style).all()
    np.save(folder/(voice+'.npy'),style.numpy(),allow_pickle=False)
    with worker['low_memory_torch_loading'](torch):
        net=KModel(repo_id='hexgrad/Kokoro-82M',config=str(config),model=str(weights),disable_complex=True).eval()
    wrapper=KModelForONNX(net).eval()
    output=folder/'voice.onnx'
    print('Loaded',memory_sample(),flush=True)
    with torch.no_grad():
        torch.onnx.export(wrapper,(torch.tensor([[0,10,20,10,20,15,0]]),style[4],torch.tensor(1.)),
          str(output),opset_version=18,dynamo=False,export_params=False,do_constant_folding=False,
          input_names=['input_ids','ref_s','speed'],output_names=['waveform','duration'],
          dynamic_axes={'input_ids':{1:'tokens'},'waveform':{0:'samples'},'duration':{0:'tokens'}})
    print('Traced',memory_sample(),flush=True)
    import onnx
    model=onnx.load(str(output))
    weights_file=folder/'weights.bin'
    state=wrapper.state_dict()
    with weights_file.open('xb') as stream:
        for row in list(model.graph.input):
            if row.name in ('input_ids','ref_s','speed'): continue
            tensor=state[row.name].detach().cpu().contiguous().numpy()
            field=onnx.TensorProto()
            field.name=row.name
            field.data_type=onnx.helper.np_dtype_to_tensor_dtype(tensor.dtype)
            field.dims.extend(tensor.shape)
            field.data_location=onnx.TensorProto.EXTERNAL
            for key,value in [('location',weights_file.name),('offset',stream.tell()),('length',tensor.nbytes)]:
                entry=field.external_data.add()
                entry.key=key
                entry.value=str(value)
            tensor.tofile(stream)
            model.graph.initializer.append(field)
            model.graph.input.remove(row)
    onnx.save(model,str(output))
    onnx.checker.check_model(str(output))
    manifest={'source':sha(weights),'config':sha(config),'model':sha(output),'weights':sha(weights_file),
              'voice':voice,'pack':sha(pack),'array':sha(folder/(voice+'.npy')),'sampleRate':24000}
    (folder/'identity.json').write_text(json.dumps(manifest))
    print('Checked',memory_sample(),flush=True)

if __name__=='__main__':
    main(pathlib.Path(sys.argv[1]),sys.argv[2])
