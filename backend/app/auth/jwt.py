"""Verify Supabase access tokens using an explicitly configured signing mode."""
import os
import threading
import time
from dataclasses import dataclass
from uuid import UUID

import httpx
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.auth import scope  # registers tenant filters
from app.database import get_db


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str
    role: str


_lock = threading.Lock()
_keys = {}
_expires = 0.0
_last_fetch = 0.0
bearer = HTTPBearer(auto_error=False)


def _key(kid: str, alg: str, issuer: str):
    global _keys, _expires, _last_fetch
    with _lock:
        now = time.monotonic()
        # Bound unknown-kid refreshes to prevent attacker-driven fetch storms.
        if now >= _expires or (kid not in _keys and now - _last_fetch > 5):
            response = httpx.get(issuer + "/.well-known/jwks.json", timeout=5)
            response.raise_for_status()
            keys = response.json()["keys"]
            _keys = {k["kid"]: k for k in keys if k.get("kid") and k.get("use", "sig") == "sig"}
            _last_fetch = now
            _expires = now + int(os.getenv("JWKS_CACHE_SECONDS", "600"))
        jwk = _keys.get(kid)
        expected = {"ES256": ("EC", "P-256"), "RS256": ("RSA", None)}
        if not jwk or alg not in expected or jwk.get("alg", alg) != alg:
            raise ValueError()
        kty, curve = expected[alg]
        if jwk.get("kty") != kty or (curve and jwk.get("crv") != curve):
            raise ValueError()
        return jwt.PyJWK.from_dict(jwk, algorithm=alg).key


def verify_token(token: str) -> CurrentUser:
    issuer = os.environ.get("SUPABASE_URL", "").rstrip("/") + "/auth/v1"
    if issuer == "/auth/v1":
        raise ValueError()
    mode = os.getenv("SUPABASE_JWT_MODE", "jwks").lower()
    header = jwt.get_unverified_header(token)
    if mode == "hs256":
        alg = "HS256"
        secret = os.environ.get("SUPABASE_JWT_SECRET", "")
        if not secret or header.get("alg") != alg:
            raise ValueError()
        key = secret
    elif mode == "jwks":
        alg = header.get("alg")
        if alg not in ("ES256", "RS256") or not isinstance(header.get("kid"), str):
            raise ValueError()
        key = _key(header["kid"], alg, issuer)
    else:
        raise ValueError()
    claims = jwt.decode(token, key, algorithms=[alg], issuer=issuer, audience="authenticated",
                        leeway=30, options={"require": ["exp", "iss", "aud", "sub"]})
    uid = str(UUID(claims["sub"]))
    if claims.get("role") != "authenticated":
        raise ValueError()
    return CurrentUser(uid, claims.get("email", ""), claims["role"])


def get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
                     db: Session = Depends(get_db)) -> CurrentUser:
    error = HTTPException(401, "Unauthorized", headers={"WWW-Authenticate": "Bearer"})
    if not credentials or credentials.scheme.lower() != "bearer":
        raise error
    try:
        user = verify_token(credentials.credentials)
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "token_expired", headers={"WWW-Authenticate": "Bearer"}) from None
    except (jwt.PyJWTError, ValueError, TypeError, KeyError, httpx.HTTPError):
        raise error from None
    db.info["owner_id"] = user.id
    return user


def get_owned_client(client_id: str, user: CurrentUser, db: Session):
    from app.models import Client
    if not isinstance(client_id, str):
        raise HTTPException(404, "Client not found")
    try:
        UUID(client_id)
    except ValueError:
        raise HTTPException(404, "Client not found") from None
    client = db.query(Client).filter(Client.id == client_id, Client.owner_id == user.id).first()
    if not client:
        raise HTTPException(404, "Client not found")
    return client
