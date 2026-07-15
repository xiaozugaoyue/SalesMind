"""Centralized configuration for SalesMind backend.

Loads settings.json (same file the AI provider reads) and exposes typed
accessors. Keeps environment-agnostic defaults so the app still runs if the
file is missing or a key is absent.
"""
import json
import os

_settings = {}
_path = os.path.join(os.path.dirname(__file__), "settings.json")
try:
    if os.path.exists(_path):
        with open(_path, "r", encoding="utf-8") as f:
            _settings = json.load(f)
except Exception:
    _settings = {}


def get_setting(key, default=None):
    return _settings.get(key, default)


def enterprise_protect_days() -> int:
    """Default protection window (days) for a freshly queried enterprise."""
    try:
        return int(_settings.get("enterprise_protect_days", 20))
    except (TypeError, ValueError):
        return 20


def manual_protect_days() -> int:
    """Protection window (days) reset when a follow-up is logged manually."""
    try:
        return int(_settings.get("manual_protect_days", 30))
    except (TypeError, ValueError):
        return 30
