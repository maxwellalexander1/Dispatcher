from fastapi import FastAPI
from pydantic import BaseModel
import os

import db

app = FastAPI(title="dispatcher")

# Config comes from .env / compose env - one place for host, port, name.
DB_HOST = os.getenv("DB_HOST", "db")
DB_PORT = os.getenv("DB_PORT", "5432")
POSTGRES_DB = os.getenv("POSTGRES_DB", "dispatcher")


@app.get("/")
def root():
    return {"status": "ok", "service": "dispatcher"}


@app.get("/health")
def health():
    # Step 0: just prove the app is up. DB check comes in Step 1.
    return {
        "app": "up",
        "db_host": DB_HOST,
        "db_port": DB_PORT,
        "db_name": POSTGRES_DB,
    }


class JobIn(BaseModel):
    lon: float
    lat: float


@app.post("/jobs")
def create_job(job: JobIn):
    # Step 4: fixed version (txn + FOR UPDATE SKIP LOCKED). Naive kept in db.py for the race test.
    return db.assign_fixed(job.lon, job.lat)
