"""Afterglow API, public la https://api-afterglow.erainnovations.ro. Toate rutele încep cu /api/."""

import os
import secrets
import shutil
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

from dotenv import find_dotenv, load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import db

load_dotenv(find_dotenv())

VERSION = "0.3.0"
STARTED = time.time()


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init()
    yield


app = FastAPI(title="Afterglow API", version=VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json", lifespan=lifespan)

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


# ---------- F1: proiectul evenimentului ----------


class ProjectIn(BaseModel):
    model_config = {"str_strip_whitespace": True}

    name: str = Field(min_length=1, max_length=120)
    artist: str = Field(default="", max_length=120)
    date: str = Field(default="", max_length=40)
    city: str = Field(default="", max_length=120)
    tickets: str = Field(default="", max_length=300)
    language: Literal["ro", "en", "both"] = "ro"
    tone: Literal["energic", "elegant", "amuzant"] = "energic"


class Project(ProjectIn):
    id: str
    status: str
    created_at: str
    updated_at: str


@app.post("/api/projects", status_code=201)
def create_project(data: ProjectIn) -> Project:
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    project = Project(**data.model_dump(), id=secrets.token_hex(6), status="created", created_at=now, updated_at=now)
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO projects (id, name, artist, date, city, tickets, language, tone, status, created_at, updated_at) "
            "VALUES (:id, :name, :artist, :date, :city, :tickets, :language, :tone, :status, :created_at, :updated_at)",
            project.model_dump(),
        )
    return project


@app.get("/api/projects/{project_id}")
def get_project(project_id: str) -> Project:
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Proiectul nu există.")
    return Project(**dict(row))
