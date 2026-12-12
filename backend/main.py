"""Afterglow API, public la https://api-afterglow.erainnovations.ro. Toate rutele încep cu /api/."""

import os
import shutil
import time

from dotenv import find_dotenv, load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv(find_dotenv())

VERSION = "0.2.1"
STARTED = time.time()

app = FastAPI(title="Afterglow API", version=VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json")

# Frontend-ul static stă pe alt domeniu (DirectAdmin), deci are nevoie de CORS.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("FRONTEND_ORIGINS", "http://localhost:3000").split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    data_dir = os.getenv("DATA_DIR", "")
    return {
        "ok": True,
        "service": "afterglow-api",
        "version": VERSION,
        "uptime_s": round(time.time() - STARTED),
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "data_dir_writable": bool(data_dir) and os.access(data_dir, os.W_OK),
    }
