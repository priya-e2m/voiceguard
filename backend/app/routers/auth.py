import secrets,os,time
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, InvalidHashError
from fastapi import APIRouter,Depends,HTTPException,Response,Request,BackgroundTasks
from pydantic import BaseModel,Field
from sqlalchemy.orm import Session,with_loader_criteria
from sqlalchemy import event
from app.database import get_db
from app.models.user import User, AuthSession, PasswordReset
from app.models.entities import Client, Draft, DraftVersion, BrandGuide, GuideChunk, Rule, Review, Suggestion, Rewrite, ActivityEvent, IngestionJob, IngestionStep

router=APIRouter(prefix="/auth")
secret=os.environ.get("AUTH_SECRET") or secrets.token_hex(32)
hasher=PasswordHasher()
def password_hash(p):
    return hasher.hash(p)
def verify(p,h):
    try:
        return hasher.verify(h,p)
    except (VerificationError,InvalidHashError): return False
def token(u,kind,ttl,sid,remember=False):
    return jwt.encode({"sub":u.id,"sid":sid,"v":u.token_version,"kind":kind,"remember":remember,"exp":int(time.time())+ttl},secret,algorithm="HS256")
def decode(t,kind,db):
    try:
        p=jwt.decode(t,secret,algorithms=["HS256"],options={"require":["sub","sid","v","kind","exp"]})
        if p["kind"]!=kind: raise ValueError()
        u=db.get(User,p["sub"])
        session=db.get(AuthSession,p["sid"])
        if not u or not session or session.user_id!=u.id or u.token_version!=p["v"]: raise ValueError()
        return u
    except (jwt.PyJWTError,ValueError,KeyError,TypeError): raise HTTPException(401,"Invalid or expired session")
def get_current_user(request:Request,db:Session=Depends(get_db)):
    h=request.headers.get("authorization","")
    if not h.startswith("Bearer "): raise HTTPException(401,"Authentication required")
    u=decode(h[7:],"access",db)
    db.info["owner_id"]=u.id
    return u

@event.listens_for(Session,"do_orm_execute")
def scope_queries(state):
    uid=state.session.info.get("owner_id")
    if not uid or not state.is_select: return
    owned=Client.id.in_(select_client_ids(uid))
    ids=select_client_ids(uid)
    reviews=__import__("sqlalchemy").select(Review.__table__.c.id).where(Review.__table__.c.client_id.in_(ids))
    jobs=__import__("sqlalchemy").select(IngestionJob.__table__.c.id).where(IngestionJob.__table__.c.client_id.in_(ids))
    for cls in (Draft,DraftVersion,BrandGuide,GuideChunk,Rule,Review,ActivityEvent,IngestionJob):
        state.statement=state.statement.options(with_loader_criteria(cls,cls.client_id.in_(ids),include_aliases=True))
    state.statement=state.statement.options(
        with_loader_criteria(Client,Client.owner_id==uid,include_aliases=True),
        with_loader_criteria(Suggestion,Suggestion.review_id.in_(reviews),include_aliases=True),
        with_loader_criteria(Rewrite,Rewrite.review_id.in_(reviews),include_aliases=True),
        with_loader_criteria(IngestionStep,IngestionStep.job_id.in_(jobs),include_aliases=True))
def select_client_ids(uid):
    # Core table avoids recursive ORM loader criteria.
    from sqlalchemy import select
    return select(Client.__table__.c.id).where(Client.__table__.c.owner_id==uid)

class Credentials(BaseModel):
    email:str=Field(min_length=3,max_length=255)
    password:str=Field(min_length=10,max_length=256)
    name:str|None=Field(default=None,max_length=255)
    remember:bool=False
def public(u): return {"id":u.id,"name":u.name,"email":u.email}
def cookie_options():
    secure=os.getenv("COOKIE_SECURE","false").lower()=="true"
    same_site=os.getenv("COOKIE_SAMESITE","strict").lower()
    if same_site not in ("strict","lax","none") or (same_site=="none" and not secure):
        raise RuntimeError("COOKIE_SAMESITE must be strict, lax, or none; none requires COOKIE_SECURE=true")
    return {"secure":secure,"samesite":same_site,"path":"/auth"}

def issue(u,response,db,remember=False,sid=None):
    if sid is None:
        session=AuthSession(user_id=u.id)
        db.add(session);db.commit();sid=session.id
    response.set_cookie("vg_refresh",token(u,"refresh",2592000 if remember else 1800,sid,remember),httponly=True,
       **cookie_options(),
       max_age=2592000 if remember else None)
    return {"access_token":token(u,"access",900,sid),"token_type":"bearer","user":public(u)}
def email_address(e):
    e=e.strip().lower()
    if "@" not in e or "." not in e.split("@")[-1]: raise HTTPException(422,"Invalid email")
    return e
@router.post("/register")
def register(p:Credentials,response:Response,db:Session=Depends(get_db)):
    email=email_address(p.email)
    if not p.name or not p.name.strip(): raise HTTPException(422,"Name required")
    if db.query(User).filter(User.email==email).first(): raise HTTPException(409,"Email already registered")
    u=User(name=p.name.strip(),email=email,password_hash=password_hash(p.password))
    db.add(u);db.commit();db.refresh(u)
    return issue(u,response,db,p.remember)
fails={}
@router.post("/login")
def login(p:Credentials,request:Request,response:Response,db:Session=Depends(get_db)):
    email=email_address(p.email); key=(request.client.host if request.client else "",email)
    n,until=fails.get(key,(0,0))
    if until>time.time(): raise HTTPException(429,"Try again later")
    u=db.query(User).filter(User.email==email).first()
    if not u or not verify(p.password,u.password_hash):
        n+=1;fails[key]=(n,time.time()+min(300,2**min(n-5,8)) if n>=5 else 0)
        raise HTTPException(401,"Invalid email or password")
    fails.pop(key,None)
    return issue(u,response,db,p.remember)

class RecoveryRequest(BaseModel):
    email:str=Field(min_length=3,max_length=255)

class ResetPassword(BaseModel):
    token:str=Field(min_length=32,max_length=128)
    password:str=Field(min_length=10,max_length=256)

@router.post("/forgot-password")
def forgot_password(p:RecoveryRequest,request:Request,tasks:BackgroundTasks,db:Session=Depends(get_db)):
    from app.services.password_recovery import allowed,configured,create_reset,digest,send_reset
    email=email_address(p.email)
    if not configured():
        raise HTTPException(503,"Password recovery email is currently unavailable")
    ip=request.client.host if request.client else "unknown"
    if not allowed("ip:"+digest(ip)) or not allowed("email:"+digest(email)):
        raise HTTPException(429,"Please try again later")
    # Lock the account while replacing its outstanding reset token.
    u=db.query(User).filter(User.email==email).with_for_update().first()
    if u:
        token=create_reset(db,u)
        tasks.add_task(send_reset,u.email,token)
    return {"message":"If an account exists, a password reset link has been sent."}

@router.post("/reset-password")
def reset_password(p:ResetPassword,request:Request,response:Response,db:Session=Depends(get_db)):
    from datetime import datetime,timezone
    from app.services.password_recovery import allowed,digest
    ip=request.client.host if request.client else "unknown"
    if not allowed("reset:"+digest(ip)):
        raise HTTPException(429,"Please try again later")
    # Lock the user first, matching the request path's lock order.
    reset=db.query(PasswordReset).filter(PasswordReset.token_hash==digest(p.token)).first()
    if not reset: raise HTTPException(400,"Invalid or expired reset link")
    u=db.query(User).filter(User.id==reset.user_id).with_for_update().first()
    reset=db.query(PasswordReset).filter(PasswordReset.token_hash==digest(p.token)).populate_existing().first()
    if not u or not reset or reset.expires_at<=datetime.now(timezone.utc):
        raise HTTPException(400,"Invalid or expired reset link")
    u.password_hash=password_hash(p.password)
    u.token_version+=1
    db.query(AuthSession).filter(AuthSession.user_id==u.id).delete(synchronize_session=False)
    db.query(PasswordReset).filter(PasswordReset.user_id==u.id).delete(synchronize_session=False)
    db.commit()
    response.delete_cookie("vg_refresh",**cookie_options())
    return {"ok":True}
@router.post("/refresh")
def refresh(request:Request,response:Response,db:Session=Depends(get_db)):
    t=request.cookies.get("vg_refresh","")
    u=decode(t,"refresh",db)
    claims=jwt.decode(t,secret,algorithms=["HS256"])
    return issue(u,response,db,bool(claims.get("remember")),claims["sid"])
@router.post("/logout")
def logout(request:Request,response:Response,db:Session=Depends(get_db)):
    t=request.cookies.get("vg_refresh","")
    try:
        decode(t,"refresh",db)
        sid=jwt.decode(t,secret,algorithms=["HS256"])["sid"]
        session=db.get(AuthSession,sid)
        if session: db.delete(session);db.commit()
    except HTTPException:
        pass
    response.delete_cookie("vg_refresh",**cookie_options())
    return {"ok":True}
@router.get("/me")
def me(u=Depends(get_current_user)): return public(u)
class ProfileUpdate(BaseModel):
    name:str=Field(min_length=1,max_length=255)
@router.patch("/me")
def profile(p:ProfileUpdate,u=Depends(get_current_user),db:Session=Depends(get_db)):
    if not p.name.strip(): raise HTTPException(422,"Name required")
    u.name=p.name.strip();db.commit()
    return public(u)
class PasswordChange(BaseModel):
    current_password:str
    new_password:str=Field(min_length=10,max_length=256)
@router.patch("/password")
def change(p:PasswordChange,response:Response,u=Depends(get_current_user),db:Session=Depends(get_db)):
    if not verify(p.current_password,u.password_hash): raise HTTPException(400,"Incorrect password")
    u.password_hash=password_hash(p.new_password);u.token_version+=1
    db.query(AuthSession).filter(AuthSession.user_id==u.id).delete(synchronize_session=False)
    db.query(PasswordReset).filter(PasswordReset.user_id==u.id).delete(synchronize_session=False)
    db.commit()
    return issue(u,response,db)
@router.delete("/me")
def remove(response:Response,u=Depends(get_current_user),db:Session=Depends(get_db)):
    from app.services.workspace_setup import cancel_seed_owner
    from app.services.operations import deleting
    from app.services.cache import invalidate_rules_cache
    from contextlib import ExitStack
    cancel_seed_owner(u.id)
    with ExitStack() as stack:
        for c in sorted(db.query(Client).all(),key=lambda c:c.id):
            stack.enter_context(deleting(c.id))
            invalidate_rules_cache(c.id)
        db.delete(u);db.commit()
    response.delete_cookie("vg_refresh",**cookie_options())
    return {"ok":True}
