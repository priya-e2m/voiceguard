from fastapi import APIRouter,Depends,HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel,Field
from app.database import get_db
from app.routers.auth import get_current_user
from app.models.entities import *
from app.services.cache import invalidate_rules_cache
router=APIRouter()
def client(db,cid):
    c=db.query(Client).filter(Client.id==cid).first()
    if not c: raise HTTPException(404,"Client not found")
    return c
def rows(db,cls,cid):
    return db.query(cls).filter(cls.client_id==cid).all()
def serial(obj):
    from sqlalchemy import inspect
    def normalize(v):
        return v.tolist() if hasattr(v,"tolist") else v
    return {c.key:normalize(getattr(obj,inspect(obj).mapper.get_property_by_column(c).key)) for c in obj.__table__.columns}
def bundle(db,c):
    cid=c.id
    result={"client":serial(c)}
    for cls in (BrandGuide,GuideChunk,Rule,Draft,DraftVersion,Review,ActivityEvent,IngestionJob):
        result[cls.__tablename__]=[serial(x) for x in rows(db,cls,cid)]
    review_ids=[r["id"] for r in result["reviews"]]
    job_ids=[r["id"] for r in result["ingestion_jobs"]]
    for cls,col,ids in ((Suggestion,Suggestion.review_id,review_ids),(Rewrite,Rewrite.review_id,review_ids),(IngestionStep,IngestionStep.job_id,job_ids)):
        result[cls.__tablename__]=[serial(x) for x in db.query(cls).filter(col.in_(ids)).all()]
    return result
@router.get("/settings/clients")
def settings_clients(db:Session=Depends(get_db),u=Depends(get_current_user)):
    out=[]
    for c in db.query(Client).order_by(Client.name).all():
        guides=db.query(BrandGuide).filter(BrandGuide.client_id==c.id).order_by(BrandGuide.version.desc()).all()
        status=("Indexed" if guides[0].status=="indexed" else "Failed" if guides[0].status=="failed" else "Processing") if guides else "None"
        events=rows(db,ActivityEvent,c.id)
        out.append(dict(id=c.id,name=c.name,industry=c.industry,brand_voice=c.brand_voice,guide_status=status,
          drafts_count=len(rows(db,Draft,c.id)),reviews_count=len(rows(db,Review,c.id)),rules_count=len(rows(db,Rule,c.id)),
          last_activity=max((e.created_at for e in events),default=None),created_at=c.created_at,archived=c.archived,max_length=c.max_length,
          storage_bytes=len(str(bundle(db,c)).encode())))
    return out
class Edit(BaseModel):
    name:str|None=Field(default=None,min_length=1,max_length=255)
    industry:str|None=Field(default=None,min_length=1,max_length=255)
    brand_voice:str|None=None
    max_length:int|None=Field(default=None,gt=0)
class Archive(BaseModel):
    archived:bool
class Bulk(BaseModel):
    ids:list[str]
@router.patch("/clients/{cid}")
def edit(cid:str,p:Edit,db:Session=Depends(get_db),u=Depends(get_current_user)):
    c=client(db,cid)
    for k,v in p.model_dump(exclude_unset=True).items(): setattr(c,k,v)
    db.commit()
    return serial(c)
@router.post("/clients/{cid}/archive")
def archive(cid:str,p:Archive,db:Session=Depends(get_db),u=Depends(get_current_user)):
    c=client(db,cid);c.archived=p.archived;db.commit()
    return {"ok":True}
@router.get("/clients/{cid}/deletion-counts")
def deletion_counts(cid:str,db:Session=Depends(get_db),u=Depends(get_current_user)):
    return {k:len(v) for k,v in bundle(db,client(db,cid)).items() if k!="client"}
@router.get("/clients/{cid}/export")
def export(cid:str,db:Session=Depends(get_db),u=Depends(get_current_user)):
    return bundle(db,client(db,cid))
def remove(db,c):
    from app.services.workspace_setup import cancel_seed_client
    cancel_seed_client(c.owner_id,c.id)
    invalidate_rules_cache(c.id)
    db.delete(c)
@router.delete("/clients/{cid}")
def delete(cid:str,db:Session=Depends(get_db),u=Depends(get_current_user)):
    from app.services.operations import deleting
    c=client(db,cid)
    with deleting(cid):
        remove(db,c);db.commit()
    return {"ok":True}
@router.delete("/clients")
def bulk(p:Bulk,db:Session=Depends(get_db),u=Depends(get_current_user)):
    from contextlib import ExitStack
    from app.services.operations import deleting
    cs=[client(db,cid) for cid in set(p.ids)]
    with ExitStack() as stack:
        for c in sorted(cs,key=lambda c:c.id): stack.enter_context(deleting(c.id))
        for c in cs: remove(db,c)
        db.commit()
    return {"ok":True}
@router.delete("/settings/clients/all")
def delete_all(db:Session=Depends(get_db),u=Depends(get_current_user)):
    from contextlib import ExitStack
    from app.services.operations import deleting
    cs=db.query(Client).all()
    with ExitStack() as stack:
        for c in sorted(cs,key=lambda c:c.id): stack.enter_context(deleting(c.id))
        for c in cs: remove(db,c)
        db.commit()
    return {"ok":True}
@router.get("/settings/export")
def export_all(db:Session=Depends(get_db),u=Depends(get_current_user)):
    return {"clients":[bundle(db,c) for c in db.query(Client).all()]}

@router.get("/settings/about")
def about(u=Depends(get_current_user)):
    from app.config import get_settings
    s=get_settings()
    return {"embedding_model":s.embedding_model,"reviewer_model":s.llm_model,"version":"0.1.0","storage":"PostgreSQL"}

class ImportData(BaseModel):
    clients:list[dict]

@router.post("/settings/import")
def import_all(p:ImportData,db:Session=Depends(get_db),u=Depends(get_current_user)):
    from uuid import uuid4
    from datetime import datetime
    from sqlalchemy import DateTime
    order=(BrandGuide,Draft,DraftVersion,Rule,GuideChunk,Review,IngestionJob,IngestionStep,Suggestion,Rewrite,ActivityEvent)
    try:
        for b in p.clients:
            source=b["client"]
            mapping={source["id"]:str(uuid4())}
            for cls in order:
                for row in b.get(cls.__tablename__,[]):
                    mapping[row["id"]]=str(uuid4())
            c=Client(id=mapping[source["id"]],owner_id=u.id,name=source["name"],
                industry=source["industry"],brand_voice=source["brand_voice"],
                archived=bool(source.get("archived",False)),max_length=source.get("max_length"))
            if db.query(Client).filter(Client.name==c.name).first():
                c.name=c.name[:240]+" (import "+str(uuid4())[:6]+")"
            db.add(c);db.flush()
            for cls in order:
                for row in b.get(cls.__tablename__,[]):
                    values={}
                    for col in cls.__table__.columns:
                        key=col.key
                        if key not in row: continue
                        val=row[key]
                        if key=="id" or col.foreign_keys:
                            if val is not None and val not in mapping: raise ValueError()
                            val=mapping.get(val)
                        if isinstance(col.type,DateTime) and isinstance(val,str):
                            val=datetime.fromisoformat(val.replace("Z","+00:00"))
                        values[key]=val
                    if "client_id" in cls.__table__.columns: values["client_id"]=c.id
                    db.add(cls(**values))
                db.flush()
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(422,"Invalid workspace backup")
    return {"imported":len(p.clients)}
