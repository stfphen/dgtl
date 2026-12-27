#!/usr/bin/env python3
"""Hears voice takes and writes down each word with its time. Run by podcast.py with a Python that has faster-whisper.

  podcast_listen.py <model> <audio> <audio>...      prints one JSON line a file: {"file": ..., "words": [[word, start, end], ...]}

Offline: the model must already be on this Mac."""
import json
import sys

from faster_whisper import WhisperModel, decode_audio

model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
RATE = 16000


def hear(sound, offset=0.0):
    segments, _ = model.transcribe(sound, word_timestamps=True, beam_size=5, condition_on_previous_text=False)
    return [[w.word.strip(), round(w.start + offset, 3), round(w.end + offset, 3)] for s in segments for w in s.words]


def speaking(sound):
    """At least a quarter of a second louder than a room."""
    frames = sound[:len(sound) // 160 * 160].reshape(-1, 160)
    return int(((frames ** 2).mean(axis=1) ** 0.5 > 0.01).sum()) >= 25


def gaps(words, length):
    """Stretches of a second or more with somebody talking and no word written down, as (first, last) places in the list. It sometimes
    skips a sentence or a short last line. A stray word between two such stretches is usually timed wrong, so they count as one."""
    edges = [0.0] + [x for w in words for x in w[1:]] + [length]
    found = []
    for i in range(len(words) + 1):
        a, b = edges[2 * i], edges[2 * i + 1]
        if b - a > 0.9 and speaking(sound[int((a + 0.1) * RATE):int(b * RATE)]):
            if found and i - found[-1][1] <= 2:
                found[-1][1] = i
            else:
                found.append([i, i])
    return [(i, j, edges[2 * i], edges[2 * j + 1]) for i, j in found]


for path in sys.argv[2:]:
    sound = decode_audio(path, sampling_rate=RATE)
    words = hear(sound)
    for i, j, a, b in reversed(gaps(words, len(sound) / RATE)):
        again = hear(sound[int(a * RATE):int(b * RATE)], a)
        if len(again) > j - i:
            words[i:j] = again
    print(json.dumps({"file": path, "words": words}), flush=True)
