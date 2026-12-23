"""Run workspace examples through the same services used by the API."""
import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from fastapi import HTTPException
from sqlalchemy import text
from app.database import SessionLocal
from app.models import Client, BrandGuide, Draft, DraftVersion, Review, ActivityEvent, IngestionJob, IngestionStep
from app.routers.clients import create_client
from app.routers.workspaces import create_draft, update_draft, review_workspace_draft, archive_draft
from app.routers.suggestions import update_suggestion_status
from app.routers.reviews import finalize_review, rewrite_review, _to_review_out
from app.schemas import ClientCreate, DraftCreate, DraftUpdate, SuggestionStatusUpdate, ReviewFinalize
from app.services.ingestion import ingest_brand_guide, run_ingestion_pipeline

VERSION = 1
ROOT = Path("/app/seed")
lock = threading.RLock()
llm_lock = threading.Lock()
running = {}
active = {}
cancelled = set()
log = logging.getLogger(__name__)

def read_state(owner_id):
    with SessionLocal() as db:
        row=db.execute(text("SELECT state FROM workspace_setup WHERE owner_id=:u AND version=:v"),{"u":owner_id,"v":VERSION}).first()
        return row[0] if row else None

def save_state(owner_id,state):
    with SessionLocal() as db:
        db.execute(text("INSERT INTO workspace_setup(owner_id,version,state) VALUES (:u,:v,CAST(:s AS json)) ON CONFLICT(owner_id,version) DO UPDATE SET state=EXCLUDED.state"),
                   {"u":owner_id,"v":VERSION,"s":json.dumps(state)})
        db.commit()

def cancel_seed_client(owner_id,client_id):
    key=(str(owner_id),str(client_id))
    with lock:
        cancelled.add(key)
        done=active.get(key)
    if done:
        done.wait()
    with lock:
        task=running.get(str(owner_id))
        state=task["state"] if task else read_state(owner_id)
        if state:
            for item in state["clients"]:
                if str(item.get("client_id"))==str(client_id):
                    item.update(status="cancelled",stage="Deleted")
            save_state(owner_id,state)

def cancel_seed_owner(owner_id):
    with lock:
        task=running.get(str(owner_id))
        if task:
            task["cancel"].set()
        done=task["done"] if task else None
    if done:
        done.wait()

def retry_call(fn):
    for attempt in range(4):
        try:
            with llm_lock:
                return fn()
        except Exception as exc:
            code=getattr(exc,"code",None)
            if code != 429 or attempt == 3:
                raise
            time.sleep(2 ** attempt)

def run_setup(owner_id,state,task):
    specs=json.loads((ROOT/"workspace.json").read_text())
    def mark(index, **updates):
        with lock:
            state["clients"][index].update(updates)
            save_state(owner_id,state)
    def process(index):
        spec=specs[index]
        item=state["clients"][index]
        if item["status"] in ("completed","cancelled"):
            return
        done=threading.Event()
        key=None
        try:
            if task["cancel"].is_set():
                return
            key=(str(owner_id),str(item.get("client_id")))
            with lock:
                if key in cancelled:
                    return
                if item.get("client_id"):
                    active[key]=done
            mark(index,status="processing",stage="Ingestion",error=None)
            with SessionLocal() as db:
                db.info["owner_id"]=str(owner_id)
                if item.get("client_id"):
                    client=db.get(Client,item["client_id"])
                else:
                    client=create_client(ClientCreate(name=spec["name"],industry=spec["industry"],brand_voice=spec["brand_voice"]),db,SimpleNamespace(id=owner_id))
                    key=(str(owner_id),str(client.id))
                    with lock:
                        active[key]=done
                    mark(index,client_id=client.id)
                if not client or task["cancel"].is_set() or key in cancelled:
                    return
                if not db.query(BrandGuide).filter(BrandGuide.client_id==client.id, BrandGuide.is_active.is_(True)).first():
                    guide=db.query(BrandGuide).filter(BrandGuide.client_id==client.id).order_by(BrandGuide.version.desc()).first()
                    job=db.query(IngestionJob).filter(IngestionJob.guide_id==guide.id).order_by(IngestionJob.started_at.desc()).first() if guide else None
                    if guide and job:
                        failed=db.query(IngestionStep).filter(IngestionStep.job_id==job.id,IngestionStep.status=="failed").first()
                        retry_call(lambda: run_ingestion_pipeline(db,guide,job,from_step=failed.step_key if failed else "uploaded"))
                    else:
                        retry_call(lambda: ingest_brand_guide(db,client.id,spec["guide"],(ROOT/"brand_guides"/spec["guide"]).read_bytes()))
                mark(index,stage="Creating drafts")
                for j, entry in enumerate(spec["drafts"]):
                    if task["cancel"].is_set() or key in cancelled:
                        return
                    if j < item.get("finished_drafts",0):
                        continue
                    ids=dict(item.get("draft_ids",{}))
                    if str(j) in ids:
                        draft=db.get(Draft,ids[str(j)])
                    else:
                        draft=create_draft(client.id,DraftCreate(title=entry["title"],current_text=entry["initial"],writer_name=entry["writer"]),db)
                        ids[str(j)]=draft.id
                        mark(index,draft_ids=ids)
                    if draft.current_text!=entry["text"]:
                        update_draft(client.id,draft.id,DraftUpdate(current_text=entry["text"],change_type="manual_edit"),db,collapse_autosave=False)
                    if (index,j) not in ((0,0),(5,1)):
                        mark(index,stage="Running reviews")
                        prior=db.query(Review).filter(Review.draft_id==draft.id).order_by(Review.created_at.desc()).first()
                        result=_to_review_out(prior) if prior else retry_call(lambda: review_workspace_draft(client.id,draft.id,db))
                        current=entry["text"]
                        for n,s in enumerate(result.suggestions):
                            if (index,j) not in ((0,1),(2,1),(6,0),(4,1)):
                                status="accepted" if n==0 else "dismissed"
                                update_suggestion_status(s.id,SuggestionStatusUpdate(status=status),db)
                                if status=="accepted" and s.original_text in current:
                                    current=current.replace(s.original_text,s.suggested_fix,1)
                                    update_draft(client.id,draft.id,DraftUpdate(current_text=current,change_type="accepted_suggestion"),db)
                        if (index,j) in ((1,0),(3,0)):
                            try:
                                rewritten=retry_call(lambda: rewrite_review(result.id,ReviewFinalize(final_draft=current),db))
                                if index==1:
                                    current=rewritten.rewritten_text
                                    update_draft(client.id,draft.id,DraftUpdate(current_text=current,change_type="rewrite_applied"),db)
                            except Exception as exc:
                                log.warning("Seed rewrite unavailable for %s: %s",draft.id,exc)
                        if (index+j)%3==1:
                            finalize_review(result.id,ReviewFinalize(final_draft=current),db)
                            update_draft(client.id,draft.id,DraftUpdate(status="finalized"),db)
                    if index==6 and j==1:
                        archive_draft(client.id,draft.id,db)
                    # Seed clock applies to the created records and their event history.
                    clock=datetime.now(timezone.utc)-timedelta(days=(index*2+j)%21)
                    draft_row=db.get(Draft,draft.id)
                    draft_row.created_at=clock
                    draft_row.updated_at=clock+timedelta(minutes=20)
                    for version in db.query(DraftVersion).filter(DraftVersion.draft_id==draft.id):
                        version.created_at=clock+timedelta(minutes=version.version_number)
                    for event in db.query(ActivityEvent).filter(ActivityEvent.draft_id==draft.id):
                        event.created_at=clock+timedelta(minutes=15)
                    for review in db.query(Review).filter(Review.draft_id==draft.id):
                        review.created_at=clock+timedelta(minutes=10)
                    db.commit()
                    mark(index,finished_drafts=j+1,stage="Creating drafts")
            mark(index,status="completed",stage="Ready")
        except Exception as exc:
            log.warning("Workspace setup failed for row %s (%s)",index,type(exc).__name__)
            mark(index,status="failed",error=type(exc).__name__)
        finally:
            with lock:
                if key:
                    active.pop(key,None)
                done.set()
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(process,range(len(specs))))
    finally:
        with lock:
            running.pop(str(owner_id),None)
            cancelled.difference_update(k for k in list(cancelled) if k[0]==str(owner_id))
            task["done"].set()

def start_setup(owner_id,reset=False):
    owner_id=str(owner_id)
    with lock:
        if owner_id in running:
            return read_state(owner_id)
        state=read_state(owner_id)
        with SessionLocal() as db:
            db.info["owner_id"]=owner_id
            count=db.query(Client).filter(Client.owner_id==owner_id).count()
            if reset and state:
                ids=[c["client_id"] for c in state["clients"] if c.get("client_id")]
                db.query(Client).filter(Client.owner_id==owner_id,Client.id.in_(ids)).delete(synchronize_session=False)
                db.commit()
                count=db.query(Client).filter(Client.owner_id==owner_id).count()
                state=None
        if count==0 and state and all(c["status"] in ("completed","cancelled") for c in state["clients"]):
            state=None
        if count and not state:
            raise HTTPException(409,"Load the demo workspace only when your workspace is empty.")
        if state and all(c["status"]=="completed" for c in state["clients"]):
            return state
        if not state:
            specs=json.loads((ROOT/"workspace.json").read_text())
            state={"version":VERSION,"clients":[{"name":s["name"],"status":"waiting","stage":"Waiting"} for s in specs]}
        save_state(owner_id,state)
        task={"cancel":threading.Event(),"done":threading.Event(),"state":state}
        running[owner_id]=task
        threading.Thread(target=run_setup,args=(owner_id,state,task),daemon=True).start()
        return state
