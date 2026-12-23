import pytest
from types import SimpleNamespace

@pytest.fixture(autouse=True)
def legacy_unit_auth(request):
    # Older unit tests mock the database and exercise individual route behavior.
    if request.module.__name__.split(".")[-1] not in {
        "test_ingestion_pipeline", "test_redis_layer",
        "test_reviews_integration", "test_workspaces",
    }:
        yield
        return
    from app.main import app
    from app.auth.jwt import get_current_user
    from app.rate_limit import enforce
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id="test-user")
    app.dependency_overrides[enforce] = lambda: None
    yield
    app.dependency_overrides.pop(get_current_user, None)
    app.dependency_overrides.pop(enforce, None)
