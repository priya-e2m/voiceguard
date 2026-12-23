"""Coordinate client deletion with in-flight ingestion and review work."""
from contextlib import contextmanager
from contextvars import ContextVar
from threading import Condition, Event

class OperationCancelled(Exception):
    pass

_condition = Condition()
_active = {}
_deleting = set()
_current = ContextVar("client_operation", default=None)

def checkpoint():
    event = _current.get()
    if event and event.is_set():
        raise OperationCancelled()

@contextmanager
def operation(client_id):
    event = Event()
    with _condition:
        if client_id in _deleting:
            raise OperationCancelled()
        _active.setdefault(client_id, set()).add(event)
    token = _current.set(event)
    try:
        yield
    finally:
        _current.reset(token)
        with _condition:
            _active[client_id].discard(event)
            if not _active[client_id]:
                del _active[client_id]
            _condition.notify_all()

@contextmanager
def deleting(client_id):
    with _condition:
        _deleting.add(client_id)
        for event in _active.get(client_id, ()):
            event.set()
        _condition.wait_for(lambda: not _active.get(client_id))
    try:
        yield
    finally:
        with _condition:
            _deleting.discard(client_id)
