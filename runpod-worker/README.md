# Tangazo AI — RunPod GPU Worker

One serverless GPU container that turns a Tangazo job into a finished
**1080×1920 30fps MP4**:

1. **Edge-TTS** `sw-TZ-DaudiNeural` / `sw-TZ-RehemaNeural` (with Azure Speech
   and MMS-TTS `facebook/mms-tts-swh` fallbacks)
2. **Lip-sync** through EchoMimicV3 / Hallo2 / any external command
3. **Faster-Whisper** `large-v3` → styled yellow Swahili `.ass` captions
4. **FFmpeg** compositing for talking-head, mobile app demo and desktop app demo
5. **Cloudflare R2** upload via presigned PUT (preferred) or boto3

> **Out of the box:** if EchoMimicV3 is not mounted, the worker uses a
> still-avatar + audio fallback so the whole pipeline (TTS, captions, layouts,
> upload) can be tested. Add the model to get real lip movement.

---

## 1. Build and push the image

```bash
cd runpod-worker
docker build -t YOUR_DOCKERHUB/tangazo-worker:0.1.0 .
docker push YOUR_DOCKERHUB/tangazo-worker:0.1.0
```

The base image already contains CUDA + PyTorch. The image is large (models are
downloaded at runtime unless you bake them in). A 30–50 GB container disk is a
safe default.

### Recommended GPU

| GPU | VRAM | Use |
|---|---:|---|
| RTX 4090 | 24 GB | 1-minute videos, still-avatar fallback |
| L40S / A6000 | 48 GB | EchoMimicV3 + Whisper large-v3 |
| A100 80GB | 80 GB | 5-minute stories, Wan 2.2 B-roll experiments |

EchoMimicV3 + Whisper large-v3 + FFmpeg on one 24 GB card is tight. If you hit
CUDA OOM, use a 48 GB card, switch Whisper to `medium`, or run lip-sync and
Whisper as separate endpoints.

---

## 2. Create the RunPod Serverless endpoint

1. **Network volume:** create a 30 GB volume in the same region as the endpoint.
2. **Template:** use your pushed image, expose no HTTP ports, container disk
   `40 GB`, network volume mounted at `/runpod-volume`.
3. **Endpoint:** Serverless → GPU → choose the template.
   - **Active Workers:** `0`
   - **Max Workers:** start with `3–5` (new accounts are often capped at 5)
   - **Idle Timeout:** `60–300` seconds during business hours. A 5-second idle
     timeout means every job pays a cold start.
   - **Execution Timeout:** `1800` seconds for 5-minute stories.
4. **Environment variables** (see below).
5. Copy the endpoint ID into the Cloudflare Worker:
   `wrangler secret put RUNPOD_ENDPOINT_ID`.

### Warm-up

Cold starts for a custom image with model downloads can take 2–6 minutes.
Warm the endpoint before peak hours:

```bash
curl -X POST "https://api.runpod.ai/v2/$RUNPOD_ENDPOINT_ID/run" \
  -H "Authorization: Bearer $RUNPOD_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"input":{"action":"warmup"}}'
```

Schedule this from cron at 07:30 EAT (04:30 UTC) if your customers post in the
morning. Keep one warm worker during business hours if the UX matters more than
the small idle cost.

---

## 3. Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `LIPSYNC_MODE` | `auto` | `auto`, `echomimic`, `external`, `none` |
| `LIPSYNC_CMD` | empty | Command template with `{avatar}`, `{audio}`, `{output}`, `{work_dir}` |
| `ECHOMIMIC_DIR` | empty | If set and `LIPSYNC_CMD` is empty, runs `$ECHOMIMIC_DIR/infer.py` |
| `LIPSYNC_TIMEOUT` | `1200` | Seconds |
| `WHISPER_MODEL` | `large-v3` | `large-v3`, `medium`, `small` |
| `WHISPER_COMPUTE_TYPE` | `float16` | `float16`, `int8_float16` |
| `WHISPER_LANGUAGE` | `sw` | Swahili |
| `EDGE_TTS_TIMEOUT` | `45` | Seconds before Azure/MMS fallback |
| `AZURE_SPEECH_KEY` | empty | Official Microsoft fallback |
| `AZURE_SPEECH_REGION` | empty | e.g. `southafricanorth` |
| `MMS_TTS_ENABLED` | `true` | Meta MMS Swahili fallback |
| `BURN_SUBTITLES` | `true` | Burn `.ass` captions |
| `SUBTITLE_FONT` | `DejaVu Sans` | Installed in the image |
| `R2_ENDPOINT_URL` | empty | `https://<account>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | empty | Only needed for boto3 uploads |
| `R2_SECRET_ACCESS_KEY` | empty | Only needed for boto3 uploads |
| `R2_BUCKET_NAME` | empty | Only needed for boto3 uploads |
| `R2_PUBLIC_URL` | empty | Public custom domain, e.g. `https://media.tangazo.co.tz` |
| `KEEP_WORKDIR` | `false` | Keep `/tmp` files for debugging |
| `TMPDIR` | `/tmp` | Work directory root |

The API sends a **presigned PUT URL** in `output_upload_url`, so the worker does
not need R2 credentials in the normal flow. Keep boto3 credentials only if you
prefer direct uploads.

---

## 4. Enable EchoMimicV3 / Hallo2

The worker does not ship model weights (they are large and have their own
licenses). Mount them on the network volume:

```bash
# On a temporary GPU pod with the volume mounted:
cd /runpod-volume
git clone https://github.com/antgroup/echomimic_v3 EchoMimicV3
cd EchoMimicV3
# Follow the upstream README to download weights into ./pretrained_weights
```

Then set one of:

```env
ECHOMIMIC_DIR=/runpod-volume/EchoMimicV3
# or, if the CLI differs:
LIPSYNC_CMD=python /runpod-volume/EchoMimicV3/infer.py --ref_image {avatar} --audio {audio} --output {output}
```

**Contract:** the command must write an MP4 with a video stream to `{output}`.
If it writes another filename, the worker adopts the newest `.mp4` in the work
directory.

> **Licensing:** EchoMimic, Hallo2, InsightFace, SD-based weights and Wan 2.2
> each have their own licenses. Some are non-commercial or require attribution.
> Review them before selling the service. The same applies to the avatar images
> and voices you upload.

### Optional B-roll (Wan 2.2)

Wan 2.2 is not wired by default because it competes with EchoMimic for VRAM.
If you add it, run it as a separate endpoint or unload EchoMimic first. The
`scenes[].visual` field is already passed to the worker for this purpose.

---

## 5. Test locally (CPU, no GPU)

You can test TTS + FFmpeg on a machine with Python 3.10+ and FFmpeg:

```bash
cd runpod-worker
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements.txt
# Edge-TTS is network-only; Whisper will download large-v3 (several GB).
LIPSYNC_MODE=none WHISPER_MODEL=small KEEP_WORKDIR=true python handler.py
```

For a quick syntax check without installing the heavy dependencies:

```bash
python -m py_compile handler.py
```

Submit a job to a local RunPod-compatible runner, or use the RunPod dashboard
with `test_input.json` (replace the avatar URL with a real public image and set
`output_upload_url` from the API).

---

## 6. Webhook contract

The API calls RunPod at:

```
POST https://api.runpod.ai/v2/{ENDPOINT_ID}/run
```

It stores the returned job ID and receives the result at:

```
POST https://api.tangazo.co.tz/api/webhooks/runpod?token=RUNPOD_WEBHOOK_SECRET
```

The worker returns:

```json
{
  "status": "completed",
  "video_url": "https://media.tangazo.co.tz/videos/...mp4",
  "key": "videos/...mp4",
  "duration_seconds": 61.2
}
```

If the job raises, RunPod marks it `FAILED` and the API automatically refunds
the customer's credits (idempotently).

---

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| Cold start 3–6 min | Pre-download Whisper/model weights into the network volume; set `WHISPER_CACHE=/runpod-volume/whisper`; warm the endpoint before peak. |
| `CUDA out of memory` | Use a 48 GB GPU, `WHISPER_MODEL=medium`, or separate lip-sync/Whisper endpoints. |
| `ass` filter fails | Check `fonts-dejavu-core` is installed; the worker retries without subtitles. |
| Edge-TTS 403/timeout | Set `AZURE_SPEECH_KEY`/`REGION`; keep `MMS_TTS_ENABLED=true`. |
| R2 upload 403 | The presigned URL expired (6h) or the content type differs. Re-dispatch the job. |
| No lip movement | EchoMimic is not mounted; the still-avatar fallback is running. |
| 5-minute story times out | Increase endpoint execution timeout to 1800–3600s; split into scenes (already done) and use a 48–80 GB GPU. |

---

## 8. Cost notes

- RunPod bills per second while a worker is running. A 1-minute video with
  lip-sync + Whisper + FFmpeg can take **3–8 minutes**; a 5-minute story
  **20–60+ minutes**. Price credits by GPU-minute, not by "one video".
- Keeping one 4090 warm 24/7 costs hundreds of dollars per month. Keep
  `Active Workers=0` off-peak, warm during business hours only.
- The 30 GB network volume costs a few dollars per month even when idle.
- R2 egress is free; storage is cheap. Use a 14-day lifecycle rule and tell
  customers to download early.
