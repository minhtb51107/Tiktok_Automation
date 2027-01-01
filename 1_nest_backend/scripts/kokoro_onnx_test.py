"""Check offline identity without loading a model or an inference engine."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from kokoro_onnx import assets


def sha(file):
    return hashlib.sha256(Path(file).read_bytes()).hexdigest()


class IdentityTest(unittest.TestCase):
    def test_binds_source_style_and_external_weights(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = dict(onnxDir=tmp, model=root/'model', config=root/'config', voiceDir=tmp)
            names = dict(model='voice.onnx', weights='weights.bin', array='test.npy',
                         source='model', config='config', pack='test.pt')
            identity = dict(voice='test', sampleRate=24000)
            for key, name in names.items():
                (root/name).write_bytes(key.encode())
                identity[key] = sha(root/name)
            (root/'identity.json').write_text(json.dumps(identity))
            self.assertEqual(assets(cfg, 'test', sha), identity)
            for key, name in names.items():
                with self.subTest(key=key):
                    (root/name).write_bytes(b'changed')
                    with self.assertRaisesRegex(ValueError, 'FINGERPRINT_MISMATCH'):
                        assets(cfg, 'test', sha)
                    (root/name).write_bytes(key.encode())
            for voice in ['other', '../test']:
                with self.assertRaisesRegex(ValueError, 'VOICE_OR_RATE_MISMATCH'):
                    assets(cfg, voice, sha)


if __name__ == '__main__':
    unittest.main()
