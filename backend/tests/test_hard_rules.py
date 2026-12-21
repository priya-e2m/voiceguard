from app.models import Rule
from app.services.hard_rules import check_hard_rules


def _make_rule(
    rule_type: str,
    pattern: str,
    replacement: str | None = None,
    original_quote: str = "Test quote",
    rule_id: str = "rule-1",
) -> Rule:
    return Rule(
        id=rule_id,
        client_id="client-1",
        guide_id="guide-1",
        rule_type=rule_type,
        pattern=pattern,
        replacement=replacement,
        original_quote=original_quote,
        severity="warning",
    )


def test_banned_word_case_insensitive_and_word_boundary() -> None:
    rules = [
        _make_rule(
            rule_type="banned_word",
            pattern="miracle",
            replacement="effective",
            original_quote="Banned words: miracle, guaranteed.",
        )
    ]
    draft = "This MIRACLE cream gives miraculous results, not a miracle."
    violations = check_hard_rules(draft, rules)

    assert len(violations) == 2
    assert violations[0].original_text == "MIRACLE"
    assert violations[0].start_offset == 5
    assert violations[0].end_offset == 12
    assert violations[1].original_text == "miracle"
    assert draft[violations[1].start_offset : violations[1].end_offset] == "miracle"


def test_product_name_casing_flagged_only_when_wrong() -> None:
    rules = [
        _make_rule(
            rule_type="product_name",
            pattern="GlowNest",
            replacement="GlowNest",
            original_quote="Always write 'GlowNest' (never 'Glownest').",
        )
    ]
    draft = "GlowNest is great, but Glownest and glownest are wrong."
    violations = check_hard_rules(draft, rules)

    assert len(violations) == 2
    assert [v.original_text for v in violations] == ["Glownest", "glownest"]
    assert all(v.suggested_fix == "GlowNest" for v in violations)


def test_max_length_rule() -> None:
    rules = [
        _make_rule(
            rule_type="max_length",
            pattern="20",
            original_quote="Max 20 characters.",
        )
    ]
    draft = "12345678901234567890EXTRA"
    violations = check_hard_rules(draft, rules)

    assert len(violations) == 1
    assert violations[0].start_offset == 20
    assert violations[0].end_offset == 25
    assert violations[0].original_text == "EXTRA"
