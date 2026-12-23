"""Exercise the API only on the disposable seed verification database."""
from sqlalchemy import text
from fastapi.testclient import TestClient
from app.database import SessionLocal
from app.main import app

with SessionLocal() as db:
    name=db.execute(text("select current_database()")).scalar_one()
    if not name.startswith("vg_seed_verify_"):
        raise SystemExit("Disposable database required")

client=TestClient(app)
def call(method,path,**kwargs):
    response=client.request(method,path,**kwargs)
    if response.is_error:
        raise RuntimeError(f"{method} {path}: {response.status_code} {response.text[:300]}")
    return response.json()

new=call("POST","/clients",json={"name":"Verification Studio","industry":"Testing","brand_voice":"Clear"})
cid=new["id"]
other=call("GET","/clients")[0]["id"]
assert cid!=other
upload=call("POST",f"/clients/{cid}/guides",files={"file":("guide.md",
    b"# Verification Studio\n\nAlways write Verification Studio.\n\nNever use the words miracle or guaranteed.\n",
    "text/markdown")})
gid=upload["guide_id"]
job=call("GET",f"/clients/{cid}/guides/{gid}/ingestion")
assert job["status"]=="completed",job
assert len(job["steps"])==7
draft=call("POST",f"/clients/{cid}/drafts",json={"title":"Verification copy","current_text":"A draft."})
did=draft["id"]
call("PATCH",f"/clients/{cid}/drafts/{did}",json={"current_text":"A miracle with guaranteed results."})
review=call("POST",f"/clients/{cid}/drafts/{did}/review")
for suggestion in review["suggestions"][:2]:
    call("PATCH",f"/suggestions/{suggestion['id']}",json={"status":"accepted"})
versions=call("GET",f"/clients/{cid}/drafts/{did}/versions")
assert len(versions)>=2
for path in (f"/clients/{other}/drafts/{did}",f"/clients/{other}/guides/{gid}/chunks",
             f"/clients/{other}/guides/{gid}/ingestion",f"/clients/{other}/guides/{gid}/text"):
    assert client.get(path).status_code==404,path
stats=call("GET",f"/clients/{cid}/workspace")
assert stats["active_drafts"]==1 and stats["reviews_count"]==1
call("POST",f"/clients/{cid}/drafts/{did}/archive")
assert call("GET",f"/clients/{cid}/workspace")["active_drafts"]==0
assert call("GET","/data-revision")
print("API flow passed; suggestions:",len(review["suggestions"]),"versions:",len(versions))
