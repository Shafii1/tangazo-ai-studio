#!/usr/bin/env python3
"""
Tangazo AI - RunPod Serverless GPU worker.

One container, one handler:
  1. Edge-TTS (sw-TZ) with Azure Speech and MMS-TTS fallbacks
  2. Lip-sync through EchoMimicV3 / Hallo2 / any external command
  3. Faster-Whisper large-v3 -> styled Swahili .ass captions
  4. FFmpeg layouts: 9:16 talking head, mobile app demo, desktop app demo
  5. Upload the final MP4 to Cloudflare R2 (presigned PUT or boto3)

Environment (see README):
  LIPSYNC_MODE=auto|echomimic|external|none
  LIPSYNC_CMD="python /runpod-volume/EchoMimicV3/infer.py --ref_image {avatar} --audio {audio} --output {output}"
  ECHOMIMIC_DIR=/runpod-volume/EchoMimicV3
  WHISPER_MODEL=large-v3
  EDGE_TTS_TIMEOUT=45
  MMS_TTS_ENABLED=true
  AZURE_SPEECH_KEY / AZURE_SPEECH_REGION (optional)
  R2_ENDPOINT_URL / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET_NAME / R2_PUBLIC_URL
"""

from __future__ import annotations

import asyncio
import json
import math
import os
import shlex
import shutil
import subprocess
import tempfile
import threading
import traceback
import uuid
from pathlib import Path
from urllib.parse import urlparse
from xml.sax.saxutils import escape as xml_escape

import edge_tts
import requests
import runpod
from faster_whisper import WhisperModel

FFMPEG = os.getenv("FFMPEG_BIN", "ffmpeg")
FFPROBE = os.getenv("FFPROBE_BIN", "ffprobe")
MAX_DOWNLOAD_BYTES = int(os.getenv("MAX_DOWNLOAD_BYTES", str(600 * 1024 * 1024)))
DEFAULT_VOICE = os.getenv("DEFAULT_VOICE", "sw-TZ-DaudiNeural")
SUBTITLE_FONT = os.getenv("SUBTITLE_FONT", "DejaVu Sans")

_whisper: WhisperModel | None = None
_whisper_lock = threading.Lock()
_mms_pipe = None
_mms_lock = threading.Lock()
_gpu_lock = threading.Lock()


def log(message: str) -> None:
    print(f"[tangazo] {message}", flush=True)


def progress(job: dict | None, percent: int, message: str) -> None:
    log(f"{percent}% {message}")
    if not job:
        return
    try:
        runpod.serverless.progress_update(job, f"{percent}% - {message}")
    except Exception:
        # progress updates are best effort
        pass


def run(cmd: list[str], cwd: Path | None = None, timeout: int | None = None) -> str:
    printable = " ".join(shlex.quote(str(part)) for part in cmd)
    log(f"$ {printable}")
    proc = subprocess.run(
        [str(part) for part in cmd],
        cwd=str(cwd) if cwd else None,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=timeout,
    )
    output = proc.stdout or ""
    if proc.returncode != 0:
        tail = output[-3000:]
        raise RuntimeError(f"Command failed ({proc.returncode}): {printable}\n{tail}")
    return output


def ffprobe_duration(path: Path) -> float:
    output = run(
        [
            FFPROBE,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=nw=1:nk=1",
            str(path),
        ],
        timeout=60,
    )
    try:
        return max(0.1, float(output.strip().splitlines()[0]))
    except Exception:
        return 0.1


def has_video_stream(path: Path) -> bool:
    if not path.exists() or path.stat().st_size < 1024:
        return False
    try:
        output = run(
            [
                FFPROBE,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "csv=p=0",
                str(path),
            ],
            timeout=60,
        )
        return "video" in output
    except Exception:
        return False


def has_audio_stream(path: Path) -> bool:
    try:
        output = run(
            [
                FFPROBE,
                "-v",
                "error",
                "-select_streams",
                "a:0",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "csv=p=0",
                str(path),
            ],
            timeout=60,
        )
        return "audio" in output
    except Exception:
        return False


def ensure_audio(video_path: Path, audio_path: Path, work_dir: Path) -> None:
    """EchoMimic/Hallo2 usually return a silent video. Mux the TTS audio in."""
    if has_audio_stream(video_path):
        return
    merged = work_dir / f"{video_path.stem}_with_audio.mp4"
    run(
        [
            FFMPEG,
            "-y",
            "-i",
            video_path.name,
            "-i",
            audio_path.name,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            "-movflags",
            "+faststart",
            merged.name,
        ],
        cwd=work_dir,
        timeout=600,
    )
    if not has_audio_stream(merged):
        raise RuntimeError("Imeshindwa kuunganisha sauti kwenye video ya lip-sync")
    shutil.move(str(merged), str(video_path))


def download(url: str, path: Path) -> Path:
    if not url:
        raise ValueError("URL tupu")
    if url.startswith("file://"):
        shutil.copy2(url[7:], path)
        return path
    if os.path.exists(url):
        shutil.copy2(url, path)
        return path

    total = 0
    with requests.get(
        url,
        stream=True,
        timeout=(15, 180),
        headers={"User-Agent": "TangazoAI/1.0"},
    ) as response:
        response.raise_for_status()
        with open(path, "wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if not chunk:
                    continue
                total += len(chunk)
                if total > MAX_DOWNLOAD_BYTES:
                    raise RuntimeError("Faili ni kubwa kupita kikomo cha download")
                handle.write(chunk)

    if not path.exists() or path.stat().st_size == 0:
        raise RuntimeError(f"Download imeshindwa: {url}")
    return path


def extension_for(url: str, fallback: str) -> str:
    suffix = Path(urlparse(url).path).suffix.lower()
    allowed = {".jpg", ".jpeg", ".png", ".webp", ".mp4", ".mov", ".webm"}
    return suffix if suffix in allowed else fallback


def split_text(text: str, max_chars: int = 1800) -> list[str]:
    text = text.strip()
    if len(text) <= max_chars:
        return [text] if text else []
    chunks: list[str] = []
    current = ""
    for sentence in text.replace("\n", " ").split(". "):
        piece = sentence.strip()
        if not piece:
            continue
        candidate = f"{current}. {piece}" if current else piece
        if len(candidate) > max_chars and current:
            chunks.append(current + ".")
            current = piece
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks


async def _edge_save(text: str, voice: str, output: Path, timeout: float) -> None:
    communicate = edge_tts.Communicate(
        text,
        voice,
        rate=os.getenv("TTS_RATE", "+5%"),
        volume=os.getenv("TTS_VOLUME", "+0%"),
        pitch=os.getenv("TTS_PITCH", "+0Hz"),
    )
    await asyncio.wait_for(communicate.save(str(output)), timeout=timeout)


def edge_synthesize(text: str, voice: str, output: Path) -> None:
    timeout = float(os.getenv("EDGE_TTS_TIMEOUT", "45"))
    # RunPod invokes the handler from an asyncio event loop. asyncio.run()
    # cannot be nested there, so run edge-tts in a short-lived worker thread.
    import concurrent.futures

    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        pool.submit(asyncio.run, _edge_save(text, voice, output, timeout)).result()
    if not output.exists() or output.stat().st_size < 1024:
        raise RuntimeError("Edge-TTS imerudisha faili tupu")


def azure_tts(text: str, voice: str, output: Path) -> None:
    key = os.getenv("AZURE_SPEECH_KEY", "").strip()
    region = os.getenv("AZURE_SPEECH_REGION", "").strip()
    if not key or not region:
        raise RuntimeError("Azure Speech haijasanidiwa")

    ssml = (
        "<speak version='1.0' xml:lang='sw-TZ'>"
        f"<voice name='{xml_escape(voice)}'>{xml_escape(text)}</voice>"
        "</speak>"
    )
    response = requests.post(
        f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
        headers={
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
            "User-Agent": "TangazoAI/1.0",
        },
        data=ssml.encode("utf-8"),
        timeout=90,
    )
    response.raise_for_status()
    output.write_bytes(response.content)
    if output.stat().st_size < 1024:
        raise RuntimeError("Azure TTS imerudisha faili tupu")


def _cuda_available() -> bool:
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def mms_tts(text: str, output_wav: Path) -> None:
    if os.getenv("MMS_TTS_ENABLED", "true").lower() not in ("1", "true", "yes"):
        raise RuntimeError("MMS-TTS imezimwa")
    global _mms_pipe
    with _mms_lock:
        if _mms_pipe is None:
            from transformers import pipeline

            model = os.getenv("MMS_MODEL", "facebook/mms-tts-swh")
            log(f"Loading MMS-TTS fallback: {model}")
            _mms_pipe = pipeline(
                "text-to-speech",
                model=model,
                device=0 if _cuda_available() else -1,
            )

        result = _mms_pipe(text)
        audio = result["audio"]
        sample_rate = int(result["sampling_rate"])

    import numpy as np
    import soundfile as sf

    array = np.asarray(audio).squeeze()
    sf.write(str(output_wav), array, sample_rate)


def synthesize(text: str, voice: str, output: Path, work_dir: Path) -> Path:
    text = text.strip()
    if not text:
        raise ValueError("Narration tupu")

    chunks = split_text(text)
    chunk_files: list[Path] = []
    errors: list[str] = []

    for index, chunk in enumerate(chunks):
        target = work_dir / f"tts_{output.stem}_{index}.mp3"
        saved = False

        try:
            edge_synthesize(chunk, voice, target)
            saved = target.exists() and target.stat().st_size > 1024
        except Exception as exc:
            errors.append(f"edge-tts: {exc}")
            log(f"Edge-TTS failed, trying fallback: {exc}")

        if not saved:
            try:
                azure_tts(chunk, voice, target)
                saved = target.exists() and target.stat().st_size > 1024
            except Exception as exc:
                errors.append(f"azure: {exc}")
                log(f"Azure TTS failed: {exc}")

        if not saved:
            try:
                wav = work_dir / f"tts_{output.stem}_{index}.wav"
                mms_tts(chunk, wav)
                run(
                    [
                        FFMPEG,
                        "-y",
                        "-i",
                        str(wav),
                        "-codec:a",
                        "libmp3lame",
                        "-q:a",
                        "4",
                        str(target),
                    ],
                    timeout=180,
                )
                saved = target.exists() and target.stat().st_size > 1024
            except Exception as exc:
                errors.append(f"mms: {exc}")
                log(f"MMS-TTS failed: {exc}")

        if not saved:
            raise RuntimeError("TTS imeshindwa. " + " | ".join(errors[-3:]))
        chunk_files.append(target)

    if len(chunk_files) == 1:
        shutil.copy2(chunk_files[0], output)
    else:
        concat_audio(chunk_files, output, work_dir)

    return output


def get_whisper() -> WhisperModel:
    global _whisper
    with _whisper_lock:
        if _whisper is None:
            model_name = os.getenv("WHISPER_MODEL", "large-v3")
            device = os.getenv("WHISPER_DEVICE", "cuda")
            compute = os.getenv("WHISPER_COMPUTE_TYPE", "float16")
            log(f"Loading Faster-Whisper {model_name} on {device}/{compute}")
            try:
                _whisper = WhisperModel(
                    model_name,
                    device=device,
                    compute_type=compute,
                    download_root=os.getenv("WHISPER_CACHE", "/tmp/whisper"),
                )
            except Exception as exc:
                log(f"Whisper CUDA load failed, falling back to CPU int8: {exc}")
                _whisper = WhisperModel(
                    model_name,
                    device="cpu",
                    compute_type="int8",
                    download_root=os.getenv("WHISPER_CACHE", "/tmp/whisper"),
                )
    return _whisper


def ass_timestamp(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    centis = int(round((seconds - int(seconds)) * 100))
    if centis >= 100:
        secs += 1
        centis -= 100
    return f"{hours}:{minutes:02}:{secs:02}.{centis:02}"


def ass_escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace("{", "\\{")
        .replace("}", "\\}")
        .replace("\n", " ")
        .strip()
    )


def wrap_caption(text: str, width: int = 32, max_lines: int = 3) -> str:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if len(candidate) > width and current:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] = lines[-1].rstrip(".") + "..."
    return r"\N".join(ass_escape(line) for line in lines)


ASS_HEADER = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Swahili,{SUBTITLE_FONT},64,&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,70,70,240,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def write_ass(audio_path: Path, ass_path: Path, script_fallback: str = "") -> None:
    model = get_whisper()
    duration = ffprobe_duration(audio_path)
    lines: list[str] = []
    count = 0

    try:
        segments, _info = model.transcribe(
            str(audio_path),
            language=os.getenv("WHISPER_LANGUAGE", "sw"),
            vad_filter=True,
            beam_size=int(os.getenv("WHISPER_BEAM_SIZE", "5")),
            condition_on_previous_text=False,
        )
        for segment in segments:
            text = (segment.text or "").strip()
            if not text:
                continue
            start = max(0.0, float(segment.start))
            end = max(start + 0.4, float(segment.end))
            lines.append(
                f"Dialogue: 0,{ass_timestamp(start)},{ass_timestamp(end)},Swahili,,0,0,0,,{wrap_caption(text.upper())}"
            )
            count += 1
    except Exception as exc:
        log(f"Whisper transcription failed: {exc}")

    if count == 0 and script_fallback.strip():
        # Whisper failed or returned nothing: split the script evenly so the
        # video still has readable captions.
        words = script_fallback.split()
        chunk_size = 22
        chunks = [" ".join(words[i : i + chunk_size]) for i in range(0, len(words), chunk_size)]
        if chunks:
            step = max(1.0, duration / len(chunks))
            for index, chunk in enumerate(chunks):
                start = index * step
                end = min(duration, start + step * 0.94)
                lines.append(
                    f"Dialogue: 0,{ass_timestamp(start)},{ass_timestamp(end)},Swahili,,0,0,0,,{wrap_caption(chunk.upper())}"
                )

    ass_path.write_text(ASS_HEADER + "\n".join(lines) + "\n", encoding="utf-8")
    log(f"Subtitles: {len(lines)} lines -> {ass_path.name}")


def fallback_still_video(avatar_path: Path, audio_path: Path, output: Path, work_dir: Path) -> None:
    duration = ffprobe_duration(audio_path)
    base_filter = (
        "scale=1080:1920:force_original_aspect_ratio=increase,"
        "crop=1080:1920,format=yuv420p"
    )
    zoom_filter = (
        "scale=1080:1920:force_original_aspect_ratio=increase,"
        "crop=1080:1920,"
        "zoompan=z='min(zoom+0.00035,1.06)':d=1:s=1080x1920:fps=30,"
        "format=yuv420p"
    )
    commands = [
        [
            FFMPEG,
            "-y",
            "-loop",
            "1",
            "-framerate",
            "30",
            "-i",
            str(avatar_path),
            "-i",
            str(audio_path),
            "-t",
            f"{duration:.3f}",
            "-vf",
            zoom_filter,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            "-movflags",
            "+faststart",
            str(output),
        ],
        [
            FFMPEG,
            "-y",
            "-loop",
            "1",
            "-framerate",
            "30",
            "-i",
            str(avatar_path),
            "-i",
            str(audio_path),
            "-t",
            f"{duration:.3f}",
            "-vf",
            base_filter,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            "-movflags",
            "+faststart",
            str(output),
        ],
    ]
    for index, cmd in enumerate(commands):
        try:
            run(cmd, cwd=work_dir, timeout=600)
            if has_video_stream(output):
                return
        except Exception as exc:
            log(f"Still-avatar render attempt {index + 1} failed: {exc}")
    raise RuntimeError("Imeshindwa kutengeneza video ya avatar")


def lipsync(avatar_path: Path, audio_path: Path, output: Path, work_dir: Path, job: dict | None) -> None:
    mode = os.getenv("LIPSYNC_MODE", "auto").lower()
    if mode == "none":
        fallback_still_video(avatar_path, audio_path, output, work_dir)
        return

    cmd_template = os.getenv("LIPSYNC_CMD", "").strip()
    echomimic_dir = os.getenv("ECHOMIMIC_DIR", "").strip()
    if not cmd_template and echomimic_dir:
        cmd_template = (
            f"python {echomimic_dir}/infer.py "
            "--ref_image {avatar} --audio {audio} --output {output}"
        )

    if cmd_template:
        parts = [
            part.format(
                avatar=str(avatar_path),
                audio=str(audio_path),
                output=str(output),
                work_dir=str(work_dir),
                echomimic_dir=echomimic_dir,
            )
            for part in shlex.split(cmd_template)
        ]
        try:
            progress(job, 25, "Lip-sync inaendesha...")
            run(parts, cwd=work_dir, timeout=int(os.getenv("LIPSYNC_TIMEOUT", "1200")))
            if has_video_stream(output):
                return
            # Some inference scripts write a different filename. Adopt the
            # newest MP4 in the work directory that is not one of our inputs.
            candidates = sorted(
                (
                    path
                    for path in work_dir.glob("*.mp4")
                    if path != output and path.stat().st_size > 1024
                ),
                key=lambda path: path.stat().st_mtime,
                reverse=True,
            )
            if candidates:
                shutil.copy2(candidates[0], output)
                if has_video_stream(output):
                    return
        except Exception as exc:
            log(f"Lip-sync command failed, using still-avatar fallback: {exc}")

    log("Using still-avatar fallback (no lip movement). Mount EchoMimicV3 to enable lip-sync.")
    fallback_still_video(avatar_path, audio_path, output, work_dir)


def concat_audio(paths: list[Path], output: Path, work_dir: Path) -> None:
    if len(paths) == 1:
        shutil.copy2(paths[0], output)
        return
    list_file = work_dir / f"{output.stem}_audio_concat.txt"
    list_file.write_text(
        "\n".join(f"file '{path.name}'" for path in paths) + "\n",
        encoding="utf-8",
    )
    run(
        [
            FFMPEG,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            list_file.name,
            "-c:a",
            "libmp3lame",
            "-q:a",
            "4",
            output.name,
        ],
        cwd=work_dir,
        timeout=600,
    )


def concat_video(paths: list[Path], output: Path, work_dir: Path) -> None:
    if len(paths) == 1:
        shutil.copy2(paths[0], output)
        return
    list_file = work_dir / f"{output.stem}_video_concat.txt"
    list_file.write_text(
        "\n".join(f"file '{path.name}'" for path in paths) + "\n",
        encoding="utf-8",
    )
    run(
        [
            FFMPEG,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            list_file.name,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            output.name,
        ],
        cwd=work_dir,
        timeout=1800,
    )


def composite_talking(avatar_video: Path, ass_file: Path, output: Path, work_dir: Path, subtitles: bool = True) -> None:
    video_filter = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
    if subtitles and ass_file.exists():
        video_filter += f",ass={ass_file.name}"
    video_filter += ",format=yuv420p"
    run(
        [
            FFMPEG,
            "-y",
            "-i",
            avatar_video.name,
            "-vf",
            video_filter,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-movflags",
            "+faststart",
            output.name,
        ],
        cwd=work_dir,
        timeout=1800,
    )


def composite_desktop(
    avatar_video: Path,
    screen_video: Path,
    ass_file: Path,
    output: Path,
    work_dir: Path,
    subtitles: bool = True,
) -> None:
    duration = ffprobe_duration(avatar_video)
    filter_parts = [
        "[0:v]scale=1080:1152:force_original_aspect_ratio=decrease,"
        "pad=1080:1152:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[top]",
        "[1:v]scale=1080:768:force_original_aspect_ratio=increase,"
        "crop=1080:768,setsar=1[bot]",
        "[top][bot]vstack=inputs=2[base]",
    ]
    final_label = "base"
    if subtitles and ass_file.exists():
        filter_parts.append(f"[base]ass={ass_file.name}[vout]")
        final_label = "vout"
    else:
        filter_parts.append("[base]format=yuv420p[vout]")
        final_label = "vout"

    run(
        [
            FFMPEG,
            "-y",
            "-stream_loop",
            "-1",
            "-i",
            screen_video.name,
            "-i",
            avatar_video.name,
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            f"[{final_label}]",
            "-map",
            "1:a",
            "-t",
            f"{duration:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            "-movflags",
            "+faststart",
            output.name,
        ],
        cwd=work_dir,
        timeout=1800,
    )


def composite_mobile(
    avatar_video: Path,
    screen_video: Path,
    ass_file: Path,
    output: Path,
    work_dir: Path,
    subtitles: bool = True,
) -> None:
    duration = ffprobe_duration(avatar_video)
    circle = (
        "if(lte((X-160)*(X-160)+(Y-160)*(Y-160),25600),255,0)"
    )
    filter_parts = [
        "[0:v]split=2[scr1][scr2]",
        "[scr1]scale=1080:1920:force_original_aspect_ratio=increase,"
        "crop=1080:1920,boxblur=24:12[bg]",
        "[scr2]scale=900:1600:force_original_aspect_ratio=decrease,"
        "pad=900:1600:(ow-iw)/2:(oh-ih)/2:color=black,"
        "drawbox=x=0:y=0:w=iw:h=ih:color=white@0.9:t=12[fg]",
        "[bg][fg]overlay=(W-w)/2:(H-h)/2[base]",
        "[1:v]scale=320:320,format=rgba,"
        f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='{circle}'[pip]",
        "[base][pip]overlay=W-w-32:H-h-32[comp]",
    ]
    if subtitles and ass_file.exists():
        filter_parts.append(f"[comp]ass={ass_file.name}[vout]")
    else:
        filter_parts.append("[comp]format=yuv420p[vout]")

    run(
        [
            FFMPEG,
            "-y",
            "-stream_loop",
            "-1",
            "-i",
            screen_video.name,
            "-i",
            avatar_video.name,
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            "[vout]",
            "-map",
            "1:a",
            "-t",
            f"{duration:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            "-movflags",
            "+faststart",
            output.name,
        ],
        cwd=work_dir,
        timeout=1800,
    )


def render_final(
    avatar_video: Path,
    screen_video: Path | None,
    ass_file: Path,
    output: Path,
    work_dir: Path,
    device_type: str,
    mode: str,
) -> None:
    use_subs = os.getenv("BURN_SUBTITLES", "true").lower() in ("1", "true", "yes")

    if device_type == "desktop" and screen_video:
        try:
            composite_desktop(avatar_video, screen_video, ass_file, output, work_dir, use_subs)
            return
        except Exception as exc:
            log(f"Desktop composite failed, retrying without subtitles: {exc}")
            composite_desktop(avatar_video, screen_video, ass_file, output, work_dir, False)
            return

    if device_type == "mobile" and screen_video:
        try:
            composite_mobile(avatar_video, screen_video, ass_file, output, work_dir, use_subs)
            return
        except Exception as exc:
            log(f"Mobile composite failed, retrying without PiP blur: {exc}")
            # Simpler layout: screen on top, avatar at the bottom.
            try:
                composite_desktop(avatar_video, screen_video, ass_file, output, work_dir, use_subs)
                return
            except Exception as second:
                log(f"Mobile fallback composite failed: {second}")
            try:
                composite_mobile(avatar_video, screen_video, ass_file, output, work_dir, False)
                return
            except Exception as third:
                log(f"Mobile fallback without subtitles failed: {third}")
            composite_talking(avatar_video, ass_file, output, work_dir, use_subs)
            return

    composite_talking(avatar_video, ass_file, output, work_dir, use_subs)


def r2_client():
    import boto3

    return boto3.client(
        "s3",
        endpoint_url=os.getenv("R2_ENDPOINT_URL"),
        aws_access_key_id=os.getenv("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=os.getenv("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
    )


def upload_output(final_path: Path, job_input: dict) -> dict:
    key = job_input.get("output_key") or f"videos/{job_input.get('video_id', uuid.uuid4().hex)}.mp4"
    upload_url = job_input.get("output_upload_url")
    content_type = job_input.get("output_content_type", "video/mp4")

    if upload_url:
        log("Uploading final MP4 via presigned R2 PUT")
        with open(final_path, "rb") as handle:
            response = requests.put(
                upload_url,
                data=handle,
                headers={"Content-Type": content_type},
                timeout=900,
            )
        if response.status_code >= 300:
            raise RuntimeError(f"R2 presigned upload failed ({response.status_code}): {response.text[:400]}")
    else:
        bucket = os.getenv("R2_BUCKET_NAME")
        if not bucket:
            raise RuntimeError("R2_BUCKET_NAME haipo na hakuna presigned URL")
        log("Uploading final MP4 via boto3")
        r2_client().upload_file(
            str(final_path),
            bucket,
            key,
            ExtraArgs={"ContentType": content_type},
        )

    public_base = os.getenv("R2_PUBLIC_URL", "").rstrip("/")
    video_url = f"{public_base}/{key}" if public_base else None
    return {
        "status": "completed",
        "video_url": video_url,
        "key": key,
        "duration_seconds": round(ffprobe_duration(final_path), 2),
    }


def build_scenes(job_input: dict) -> list[dict]:
    scenes = job_input.get("scenes") or []
    if not isinstance(scenes, list) or not scenes:
        return [
            {
                "index": 0,
                "narration": job_input.get("script_text", ""),
                "duration_seconds": job_input.get("duration_seconds", 60),
            }
        ]

    normalized: list[dict] = []
    for index, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            continue
        narration = str(
            scene.get("narration")
            or scene.get("text")
            or scene.get("script")
            or ""
        ).strip()
        if not narration:
            continue
        normalized.append(
            {
                "index": index,
                "narration": narration,
                "visual": str(scene.get("visual") or ""),
                "duration_seconds": float(scene.get("duration_seconds") or 60),
            }
        )
    return normalized


def handler(job: dict) -> dict:
    job_input = job.get("input") or {}
    action = str(job_input.get("action", "generate_video")).lower()

    if action == "warmup":
        get_whisper()
        return {
            "status": "warm",
            "message": "GPU iko tayari, Whisper imepakiwa.",
        }

    video_id = str(job_input.get("video_id") or uuid.uuid4().hex)
    work_dir = Path(
        tempfile.mkdtemp(
            prefix=f"tangazo-{video_id[:12]}-",
            dir=os.getenv("TMPDIR", "/tmp"),
        )
    )

    try:
        script_text = str(job_input.get("script_text") or "").strip()
        scenes = build_scenes(job_input)
        if not scenes:
            raise ValueError("Hakuna script/scenes kwenye job input")

        voice = str(job_input.get("voice") or DEFAULT_VOICE)
        avatar_url = str(job_input.get("avatar_url") or "").strip()
        screen_url = str(job_input.get("screen_recording_url") or "").strip()
        device_type = str(job_input.get("device_type") or "none").lower()
        mode = str(job_input.get("mode") or "1min_ad")
        if mode == "app_demo_mobile":
            device_type = "mobile"
        elif mode == "app_demo_desktop":
            device_type = "desktop"

        if not avatar_url:
            raise ValueError("avatar_url inahitajika")

        progress(job, 5, "Inapakua avatar na screen recording...")
        avatar_ext = extension_for(avatar_url, ".jpg")
        avatar_path = download(avatar_url, work_dir / f"avatar{avatar_ext}")

        screen_path: Path | None = None
        if device_type in ("mobile", "desktop"):
            if not screen_url:
                raise ValueError(f"device_type={device_type} inahitaji screen_recording_url")
            screen_ext = extension_for(screen_url, ".mp4")
            screen_path = download(screen_url, work_dir / f"screen{screen_ext}")

        scene_videos: list[Path] = []
        scene_audios: list[Path] = []

        for index, scene in enumerate(scenes):
            narration = scene["narration"]
            progress(
                job,
                10 + int((index / max(1, len(scenes))) * 55),
                f"Scene {index + 1}/{len(scenes)}: sauti na lip-sync...",
            )
            audio_path = work_dir / f"scene_{index}.mp3"
            synthesize(narration, voice, audio_path, work_dir)
            scene_audios.append(audio_path)

            video_path = work_dir / f"scene_{index}.mp4"
            with _gpu_lock:
                lipsync(avatar_path, audio_path, video_path, work_dir, job)
            if not has_video_stream(video_path):
                raise RuntimeError(f"Scene {index + 1} haina video stream")
            ensure_audio(video_path, audio_path, work_dir)
            scene_videos.append(video_path)

        progress(job, 68, "Inaunganisha scenes...")
        voice_path = work_dir / "voice.mp3"
        concat_audio(scene_audios, voice_path, work_dir)

        avatar_video = work_dir / "avatar.mp4"
        concat_video(scene_videos, avatar_video, work_dir)

        subs_path = work_dir / "subs.ass"
        if os.getenv("BURN_SUBTITLES", "true").lower() in ("1", "true", "yes"):
            progress(job, 74, "Whisper inaandika captions za Kiswahili...")
            write_ass(voice_path, subs_path, script_fallback=script_text or scenes[0]["narration"])
        else:
            log("Subtitles disabled; skipping Whisper/captions")

        progress(job, 84, "FFmpeg inaunganisha video ya mwisho...")
        final_path = work_dir / "final.mp4"
        with _gpu_lock:
            render_final(
                avatar_video,
                screen_path,
                subs_path,
                final_path,
                work_dir,
                device_type,
                mode,
            )

        if not has_video_stream(final_path):
            raise RuntimeError("Video ya mwisho haina video stream")

        progress(job, 94, "Inapakia video kwenye Cloudflare R2...")
        result = upload_output(final_path, job_input)
        progress(job, 100, "Video imekamilika")
        log(json.dumps(result))
        return result

    except Exception as exc:
        log("JOB FAILED")
        log(traceback.format_exc())
        # Re-raise so RunPod marks the job FAILED and the API can refund credits.
        raise RuntimeError(f"Tangazo render failed: {exc}") from exc
    finally:
        if os.getenv("KEEP_WORKDIR", "false").lower() in ("1", "true", "yes"):
            log(f"Keeping work dir: {work_dir}")
        else:
            shutil.rmtree(work_dir, ignore_errors=True)


if __name__ == "__main__":
    log("Tangazo AI worker starting")
    runpod.serverless.start({"handler": handler})

