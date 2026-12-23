"""Run only against a newly created, disposable PostgreSQL database."""
import os
import time
from sqlalchemy import text
from app.database import SessionLocal
from app.models import Client, Draft, DraftVersion, Review, BrandGuide, IngestionJob, ActivityEvent
from app.services.workspace_setup import start_setup, read_state

with SessionLocal() as db:
    name=db.execute(text("select current_database()")).scalar_one()
    if not name.startswith("vg_seed_verify_") or (db.query(Client).count() and not read_state()):
        raise SystemExit("A disposable vg_seed_verify_ database with seed state is required.")
start_setup()
deadline=time.monotonic()+1200
previous=None
while time.monotonic()<deadline:
    state=read_state()
    progress=[(c["name"],c["status"],c["stage"]) for c in state["clients"]]
    if progress!=previous:
        print(progress,flush=True)
        previous=progress
    if all(c["status"] in ("completed","failed") for c in state["clients"]):
        for c in state["clients"]:
            if c["status"]=="failed":print(c["name"],c.get("error"),flush=True)
        break
    time.sleep(3)
else:
    raise SystemExit("Setup timed out")
with SessionLocal() as db:
    counts={m.__tablename__:db.query(m).count() for m in
        (Client,Draft,DraftVersion,Review,BrandGuide,IngestionJob,ActivityEvent)}
    print(counts,flush=True)
    if counts["clients"]!=7 or counts["drafts"]!=14 or any(c["status"]!="completed" for c in state["clients"]):
        raise SystemExit(1)
