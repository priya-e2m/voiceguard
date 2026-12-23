from sqlalchemy import Column, Boolean, Integer, String, Text, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID
from uuid import uuid4
from app.database import Base
from datetime import datetime, timezone
class User(Base):
    __tablename__="users"
    id=Column(UUID(as_uuid=False),primary_key=True,default=lambda:str(uuid4()))
    name=Column(String(255),nullable=False)
    email=Column(String(255),unique=True,nullable=False)
    password_hash=Column(Text,nullable=False)
    token_version=Column(Integer,default=0,nullable=False)
    created_at=Column(DateTime(timezone=True),default=lambda:datetime.now(timezone.utc))

class AuthSession(Base):
    __tablename__="auth_sessions"
    id=Column(UUID(as_uuid=False),primary_key=True,default=lambda:str(uuid4()))
    user_id=Column(UUID(as_uuid=False),ForeignKey("users.id",ondelete="CASCADE"),nullable=False,index=True)
    created_at=Column(DateTime(timezone=True),default=lambda:datetime.now(timezone.utc),nullable=False)

class PasswordReset(Base):
    __tablename__="password_resets"
    token_hash=Column(String(64),primary_key=True)
    user_id=Column(UUID(as_uuid=False),ForeignKey("users.id",ondelete="CASCADE"),nullable=False,index=True)
    expires_at=Column(DateTime(timezone=True),nullable=False)
