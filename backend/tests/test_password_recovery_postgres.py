"""Recovery integration tests require a disposable vg_auth_verify_* database."""
import os
import json
from urllib.request import urlopen
from urllib.parse import parse_qs, urlsplit
import re
from unittest.mock import patch
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from app.main import app

pytestmark=pytest.mark.skipif(
    not os.getenv("DATABASE_URL","").split("/")[-1].startswith("vg_auth_verify_"),
    reason="Requires disposable PostgreSQL database")

def test_password_recovery_is_single_use_and_revokes_sessions():
    c=TestClient(app)
    email=f"recovery-{uuid4()}@example.com"
    r=c.post("/auth/register",json={"name":"Recovery","email":email,"password":"old-password-123"})
    assert r.status_code==200
    old={"Authorization":"Bearer "+r.json()["access_token"]}
    delivered=[]
    with patch("app.services.password_recovery.configured",return_value=True), \
         patch("app.services.password_recovery.send_reset",side_effect=lambda e,t:delivered.append((e,t))):
        unknown=c.post("/auth/forgot-password",json={"email":"missing@example.com"})
        known=c.post("/auth/forgot-password",json={"email":email})
    assert unknown.status_code==known.status_code==200
    assert unknown.json()==known.json()
    assert len(delivered)==1 and delivered[0][0]==email
    token=delivered[0][1]
    assert c.post("/auth/reset-password",json={"token":token,"password":"new-password-456"}).status_code==200
    assert c.post("/auth/reset-password",json={"token":token,"password":"new-password-789"}).status_code==400
    assert c.get("/auth/me",headers=old).status_code==401
    r=c.post("/auth/login",json={"email":email,"password":"new-password-456"})
    assert r.status_code==200
    c.delete("/auth/me",headers={"Authorization":"Bearer "+r.json()["access_token"]})

def test_unconfigured_recovery_is_generic():
    with patch("app.services.password_recovery.configured",return_value=False):
        assert TestClient(app).post("/auth/forgot-password",json={"email":"any@example.com"}).status_code==503

@pytest.mark.skipif(not os.getenv("MAILPIT_TEST_URL"), reason="Requires local Mailpit")
def test_recovery_email_via_smtp():
    def mail_json(path):
        with urlopen(os.environ["MAILPIT_TEST_URL"].rstrip("/") + path, timeout=10) as response:
            return json.load(response)

    c=TestClient(app)
    email=f"smtp-recovery-{uuid4()}@example.com"
    assert c.post("/auth/register",json={"name":"SMTP Test","email":email,"password":"old-password-123"}).status_code==200
    assert c.post("/auth/forgot-password",json={"email":email}).status_code==200
    messages=mail_json("/api/v1/messages")["messages"]
    message=next(m for m in messages if any(t["Address"]==email for t in m["To"]))
    body=mail_json("/api/v1/message/"+message["ID"])["Text"]
    link=re.search(r"https?://\S+/reset-password#\S+",body).group()
    token=parse_qs(urlsplit(link).fragment)["token"][0]
    payload={"token":token,"password":"new-password-456"}
    assert c.post("/auth/reset-password",json=payload).status_code==200
    assert c.post("/auth/reset-password",json=payload).status_code==400
    login=c.post("/auth/login",json={"email":email,"password":"new-password-456"})
    assert login.status_code==200
    assert c.delete("/auth/me",headers={"Authorization":"Bearer "+login.json()["access_token"]}).status_code==200
