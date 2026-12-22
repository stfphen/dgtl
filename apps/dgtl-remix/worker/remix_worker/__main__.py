"""DGTL Remix's Python worker: the two jobs Node can't do well.

    python -m remix_worker separate <in.wav> <out dir>     4 stems with Demucs (htdemucs)
    python -m remix_worker fetch <out dir> -- <url>        a YouTube video's audio, with yt-dlp
    python -m remix_worker versions                        what's installed

The server runs it with PYTHONPATH=worker and reads stdout: one JSON object per
line. {"progress": 0..1} while it works, then {"done": true, ...} and exit 0,
or {"error": "..."} and exit 1. Anything else goes to stderr (the server log).
Nothing here talks to the network except fetch, and Demucs's one-time model
download (into TORCH_HOME, which the server points at the app's data folder).
"""

import argparse
import json
import os
import sys


def emit(**fields):
    sys.stdout.write(json.dumps(fields) + "\n")
    sys.stdout.flush()


def fail(message):
    emit(error=message)
    sys.exit(1)


# ---------------------------------------------------------------------------
# separate
# ---------------------------------------------------------------------------

STEMS = ("vocals", "drums", "bass", "other")


def separate(source, out_dir, model_name="htdemucs"):
    import soundfile
    import torch
    import demucs.apply
    from demucs.audio import save_audio
    from demucs.pretrained import get_model

    # Leave two cores for the window and the server.
    torch.set_num_threads(max(1, (os.cpu_count() or 4) - 2))

    emit(stage="model", progress=0)
    model = get_model(model_name)
    model.eval()
    if tuple(model.sources) != STEMS and set(model.sources) != set(STEMS):
        fail(f"Model {model_name} gives {model.sources}, not {STEMS}.")

    data, rate = soundfile.read(source, dtype="float32", always_2d=True)
    if rate != model.samplerate:
        fail(f"Expected {model.samplerate} Hz audio, got {rate} Hz.")
    wav = torch.from_numpy(data.T.copy())
    if wav.shape[0] == 1:
        wav = wav.repeat(2, 1)
    wav = wav[:2]

    # apply_model reports progress through tqdm; this stand-in reports it on stdout.
    class Progress:
        def __init__(self, iterable, **_):
            self.items = list(iterable)

        def __iter__(self):
            total = max(1, len(self.items))
            for i, item in enumerate(self.items):
                yield item
                emit(stage="separate", progress=round((i + 1) / total, 4))

    demucs.apply.tqdm.tqdm = Progress

    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std()
    if float(std) < 1e-8:
        fail("That track is silent.")
    with torch.no_grad():
        sources = demucs.apply.apply_model(model, ((wav - mean) / std)[None], split=True, overlap=0.25, progress=True)[0]
    sources = sources * std + mean

    os.makedirs(out_dir, exist_ok=True)
    files = {}
    for audio, name in zip(sources, model.sources):
        target = os.path.join(out_dir, f"{name}.wav")
        tmp = target + ".part.wav"
        save_audio(audio, tmp, samplerate=model.samplerate, clip="clamp", bits_per_sample=24)
        os.replace(tmp, target)
        files[name] = target
    emit(done=True, stems=files, samplerate=model.samplerate)


# ---------------------------------------------------------------------------
# fetch
# ---------------------------------------------------------------------------


def fetch(out_dir, url, max_seconds, ffmpeg):
    import yt_dlp

    os.makedirs(out_dir, exist_ok=True)

    def too_long(info, *, incomplete):
        duration = info.get("duration")
        if info.get("is_live"):
            return "Live streams can't be loaded."
        if duration and duration > max_seconds:
            return f"That video is {round(duration / 60)} min long; the limit is {round(max_seconds / 60)} min."
        return None

    def hook(status):
        if status.get("status") == "downloading":
            total = status.get("total_bytes") or status.get("total_bytes_estimate") or 0
            if total:
                emit(stage="download", progress=round(min(1, status.get("downloaded_bytes", 0) / total), 4))

    options = {
        "format": "bestaudio/best",
        "outtmpl": os.path.join(out_dir, "%(id)s.%(ext)s"),
        "noplaylist": True,
        "playlist_items": "1",
        "allowed_extractors": ["youtube"],
        "match_filter": too_long,
        "max_filesize": 250 * 1024 * 1024,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "progress_hooks": [hook],
        "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
        "restrictfilenames": True,
    }
    if ffmpeg:
        options["ffmpeg_location"] = ffmpeg
    # yt-dlp prints its own messages to stdout unless told otherwise; keep stdout ours.
    options["logger"] = Logger()
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
    except yt_dlp.utils.DownloadError as error:
        fail(clean_error(str(error)))
    if not info:
        fail("Nothing was downloaded.")
    if info.get("_type") == "playlist":
        entries = [e for e in info.get("entries") or [] if e]
        if not entries:
            fail("That playlist has nothing to load.")
        info = entries[0]
    rejected = too_long(info, incomplete=False)
    if rejected:
        fail(rejected)
    target = os.path.join(out_dir, f"{info['id']}.wav")
    if not os.path.exists(target):
        fail("The download finished but no audio file came out.")
    emit(done=True, file=target, title=info.get("title") or info["id"], duration=info.get("duration"), id=info["id"])


class Logger:
    def debug(self, message):
        pass

    def info(self, message):
        pass

    def warning(self, message):
        sys.stderr.write(f"[yt-dlp] {message}\n")

    def error(self, message):
        sys.stderr.write(f"[yt-dlp] {message}\n")


def clean_error(text):
    text = text.replace("ERROR: ", "").strip()
    if "Video unavailable" in text or "Private video" in text:
        return "That video is unavailable or private."
    if "Sign in to confirm" in text:
        return "YouTube wants a sign-in for that video. Try another link, or update yt-dlp."
    if "does not pass filter" in text or "limit is" in text:
        return text.split(": ", 1)[-1]
    return text[:300]


# ---------------------------------------------------------------------------


def versions():
    out = {"python": sys.version.split()[0]}
    for name in ("torch", "demucs", "yt_dlp", "soundfile", "numpy"):
        try:
            module = __import__(name)
            version = getattr(module, "__version__", None)
            if name == "yt_dlp":
                from yt_dlp.version import __version__ as version
            out[name] = version
        except Exception as error:  # noqa: BLE001 - report, don't crash
            out[name] = None
            out[f"{name}_error"] = str(error)[:200]
    emit(done=True, **out)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="remix_worker")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("separate")
    p.add_argument("source")
    p.add_argument("out_dir")
    p.add_argument("--model", default="htdemucs")
    p = sub.add_parser("fetch")
    p.add_argument("out_dir")
    p.add_argument("url")
    p.add_argument("--max-seconds", type=int, default=12 * 60)
    p.add_argument("--ffmpeg", default="")
    sub.add_parser("versions")
    args = parser.parse_args(argv)
    try:
        if args.command == "separate":
            separate(args.source, args.out_dir, args.model)
        elif args.command == "fetch":
            fetch(args.out_dir, args.url, args.max_seconds, args.ffmpeg)
        else:
            versions()
    except SystemExit:
        raise
    except Exception as error:  # noqa: BLE001 - the server shows the message
        sys.stderr.write(f"[worker] {type(error).__name__}: {error}\n")
        fail(f"{type(error).__name__}: {error}"[:300])


if __name__ == "__main__":
    main()
