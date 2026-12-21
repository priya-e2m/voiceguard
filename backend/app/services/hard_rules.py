from dataclasses import dataclass
import re
from typing import Optional, Sequence

from app.models import Rule


@dataclass
class HardRuleViolation:
    rule_id: Optional[str]
    source: str
    issue_type: str
    start_offset: int
    end_offset: int
    original_text: str
    rule_quote: str
    explanation: str
    suggested_fix: str


def check_hard_rules(draft: str, rules: Sequence[Rule]) -> list[HardRuleViolation]:
    """Check deterministic hard rules against the draft using regex and length checks."""
    violations: list[HardRuleViolation] = []

    for rule in rules:
        if rule.rule_type == "banned_word":
            pattern = re.compile(rf"\b{re.escape(rule.pattern)}\b", re.IGNORECASE)
            for match in pattern.finditer(draft):
                replacement = rule.replacement or ""
                violations.append(
                    HardRuleViolation(
                        rule_id=rule.id,
                        source="code",
                        issue_type="banned_word",
                        start_offset=match.start(),
                        end_offset=match.end(),
                        original_text=match.group(0),
                        rule_quote=rule.original_quote,
                        explanation=f"Banned term '{match.group(0)}' violates brand guidelines.",
                        suggested_fix=replacement,
                    )
                )

        elif rule.rule_type == "product_name":
            target = rule.replacement or rule.pattern
            pattern = re.compile(rf"\b{re.escape(rule.pattern)}\b", re.IGNORECASE)
            for match in pattern.finditer(draft):
                if match.group(0) == target:
                    continue
                violations.append(
                    HardRuleViolation(
                        rule_id=rule.id,
                        source="code",
                        issue_type="product_name",
                        start_offset=match.start(),
                        end_offset=match.end(),
                        original_text=match.group(0),
                        rule_quote=rule.original_quote,
                        explanation=f"Product name '{match.group(0)}' must be written as '{target}'.",
                        suggested_fix=target,
                    )
                )

        elif rule.rule_type == "max_length":
            try:
                limit = int(rule.pattern)
            except ValueError:
                continue
            if len(draft) > limit:
                violations.append(
                    HardRuleViolation(
                        rule_id=rule.id,
                        source="code",
                        issue_type="max_length",
                        start_offset=limit,
                        end_offset=len(draft),
                        original_text=draft[limit:],
                        rule_quote=rule.original_quote,
                        explanation=f"Draft is {len(draft)} characters, exceeding the {limit}-character limit.",
                        suggested_fix=draft[:limit],
                    )
                )

        elif rule.rule_type == "style":
            try:
                pattern = re.compile(rule.pattern, re.IGNORECASE)
            except re.error:
                continue
            for match in pattern.finditer(draft):
                violations.append(
                    HardRuleViolation(
                        rule_id=rule.id,
                        source="code",
                        issue_type="style",
                        start_offset=match.start(),
                        end_offset=match.end(),
                        original_text=match.group(0),
                        rule_quote=rule.original_quote,
                        explanation=f"Style rule violation for '{match.group(0)}'.",
                        suggested_fix=rule.replacement or "",
                    )
                )

    return violations
