"""The podcast's voices: Kokoro (Apache 2.0), offline. tools/podcast.py runs this with the Python that
DGTL Studio installed in ~/.dgtl-studio/kokoro. One JSON request a line on stdin, one answer a line
on stdout: {"text", "voice", "speed", "to"} -> {"ok": true} or {"error": "..."}."""
import json
import os
import sys
import wave

RATE = 24000


def main():
    out = os.fdopen(os.dup(1), "w", buffering=1)
    os.dup2(2, 1)                      # nothing else may print on the answer line
    import numpy as np
    import onnxruntime as ort
    from kokoro_onnx import Kokoro
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = int(sys.argv[3])
    k = Kokoro.from_session(ort.InferenceSession(sys.argv[1], opt, providers=["CPUExecutionProvider"]), sys.argv[2])
    for line in sys.stdin:
        q = json.loads(line)
        try:
            sound, rate = k.create(q["text"], voice=q["voice"], speed=float(q["speed"]),
                                   lang="en-gb" if q["voice"].startswith("b") else "en-us")
            if rate != RATE or not len(sound):
                raise ValueError(f"unexpected sound: {len(sound)} samples at {rate} Hz")
            # Every line at one loudness, so neither host is louder than the other.
            loud = np.abs(sound) > 0.01
            rms = float(np.sqrt(np.mean(sound[loud] ** 2))) if loud.any() else 0
            if not rms:
                raise ValueError("silence")
            sound = np.clip(sound * min(0.1 / rms, 0.95 / float(np.abs(sound).max())), -1, 1)
            with wave.open(q["to"], "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(RATE)
                w.writeframes((sound * 32767).astype("<i2").tobytes())
            out.write('{"ok": true}\n')
        except Exception as err:
            out.write(json.dumps({"error": str(err)[:300] or type(err).__name__}) + "\n")


main()
