"""SMTP delivery and short-lived, single-use password reset tokens."""
import hashlib
import logging
import secrets
import smtplib
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from threading import Lock
from time import monotonic
from urllib.parse import urlencode, urlsplit

from app.config import get_settings
from app.models.user import PasswordReset

log = logging.getLogger(__name__)
_limits = OrderedDict()
_lock = Lock()

def allowed(key: str) -> bool:
    """Bounded per-process five-minute window; callers also limit by IP."""
    now = monotonic()
    with _lock:
        while _limits and next(iter(_limits.values()))[0] <= now:
            _limits.popitem(last=False)
        until, count = _limits.get(key, (now + 300, 0))
        if count >= 5:
            return False
        _limits[key] = (until, count + 1)
        if len(_limits) > 10000:
            _limits.popitem(last=False)
        return True

def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()

def configured() -> bool:
    s = get_settings()
    url = urlsplit(s.public_app_url)
    return bool(s.smtp_host and s.smtp_from and url.scheme in ("http", "https")
                and url.netloc and not url.query and not url.fragment
                and (url.scheme == "https" or url.hostname in ("localhost", "127.0.0.1")))

def create_reset(db, user):
    token = secrets.token_urlsafe(32)
    db.query(PasswordReset).filter(PasswordReset.user_id == user.id).delete(synchronize_session=False)
    db.add(PasswordReset(token_hash=digest(token), user_id=user.id,
                         expires_at=datetime.now(timezone.utc) + timedelta(minutes=30)))
    db.commit()
    return token

def send_reset(email: str, token: str):
    s = get_settings()
    try:
        msg = EmailMessage()
        msg["From"] = s.smtp_from
        msg["To"] = email
        msg["Subject"] = "Reset your VoiceGuard password"
        link = s.public_app_url.rstrip("/") + "/reset-password#" + urlencode({"token": token})
        msg.set_content("Use this link to reset your VoiceGuard password. It expires in 30 minutes.\n\n"
                        + link + "\n\nIf you did not request this, you can ignore this email.")
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
            if s.smtp_starttls:
                import ssl
                smtp.starttls(context=ssl.create_default_context())
            if s.smtp_username:
                smtp.login(s.smtp_username, s.smtp_password)
            smtp.send_message(msg)
    except Exception as exc:
        # SMTP exceptions can contain addresses or message content.
        log.error("Password reset delivery failed (%s)", type(exc).__name__)
