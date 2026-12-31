import os
import tempfile
import subprocess
from typing import List

import numpy as np
from fastapi import FastAPI, UploadFile, File, Form, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from resemblyzer import VoiceEncoder, preprocess_wav

app = FastAPI(title="J.A.R.V.I.S. Speaker ID Service")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Optional shared secret so only your Cloudflare Worker can call this service
API_SECRET = os.environ.get("VOICE_ID_SECRET", "").strip()

# Lazy-load the voice encoder on first request to keep startup fast
_encoder = None


def get_encoder() -> VoiceEncoder:
    global _encoder
    if _encoder is None:
        _encoder = VoiceEncoder()
    return _encoder


def check_auth(x_voice_secret: str):
    if API_SECRET and x_voice_secret != API_SECRET:
        raise HTTPException(status_code=401, detail="Unauthorized")


def convert_to_wav(input_bytes: bytes, suffix: str = ".webm") -> str:
    """Convert any browser audio (webm, ogg, mp4, wav) to 16kHz mono WAV using ffmpeg."""
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as src:
        src.write(input_bytes)
        src_path = src.name

    dst_path = src_path + ".wav"
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", src_path, "-ac", "1", "-ar", "16000", dst_path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )
    finally:
        if os.path.exists(src_path):
            os.remove(src_path)

    return dst_path


def compute_embedding(audio_bytes: bytes, filename: str) -> List[float]:
    ext = os.path.splitext(filename or "audio.webm")[1] or ".webm"
    wav_path = convert_to_wav(audio_bytes, suffix=ext)
    try:
        wav = preprocess_wav(wav_path)
        if len(wav) < 16000 * 0.5:
            raise HTTPException(status_code=400, detail="Audio clip too short. Please speak for at least 1-2 seconds.")
        encoder = get_encoder()
        embed = encoder.embed_utterance(wav)
        return embed.astype(float).tolist()
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)


@app.get("/health")
def health():
    return {"status": "ok", "service": "jarvis-voice-id"}


@app.post("/embed")
async def embed_voice(
    file: UploadFile = File(...),
    x_voice_secret: str = Header(default=""),
):
    """Enroll step: send an audio clip, get back a 256-float voiceprint vector."""
    check_auth(x_voice_secret)
    audio_bytes = await file.read()
    embedding = compute_embedding(audio_bytes, file.filename)
    return {"embedding": embedding, "dimensions": len(embedding)}


@app.post("/verify")
async def verify_voice(
    file: UploadFile = File(...),
    reference: str = Form(...),
    threshold: float = Form(0.75),
    x_voice_secret: str = Header(default=""),
):
    """Verify step: compare live audio clip against a saved JSON embedding array."""
    check_auth(x_voice_secret)
    import json

    try:
        ref_vec = np.array(json.loads(reference), dtype=float)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid reference embedding JSON.")

    audio_bytes = await file.read()
    live_vec = np.array(compute_embedding(audio_bytes, file.filename), dtype=float)

    # Cosine similarity between normalized voice embeddings
    denom = float(np.linalg.norm(ref_vec) * np.linalg.norm(live_vec))
    score = float(np.dot(ref_vec, live_vec) / denom) if denom > 0 else 0.0

    return {
        "verified": score >= threshold,
        "confidence": round(score, 4),
        "threshold": threshold,
    }
