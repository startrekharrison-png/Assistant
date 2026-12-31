FROM python:3.10-slim

# Install ffmpeg so browser audio (WebM/MP4/OGG) converts cleanly to 16kHz WAV
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg gcc g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt . 
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py .

# Render injects $PORT automatically
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
