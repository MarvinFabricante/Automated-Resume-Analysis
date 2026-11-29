"""
Versioned Prompt Loader for Gemini Service Layer.
Prompts are stored as plain text files under `backend/app/prompts/<version>/`.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Tuple

DEFAULT_PROMPT_VERSION = "v1"
_PROMPTS_DIR = Path(__file__).resolve().parent


@lru_cache(maxsize=64)
def load_prompt(name: str, version: str = DEFAULT_PROMPT_VERSION) -> Tuple[str, str]:
    """Return `(prompt_text, version)` for the named prompt file."""
    safe_ver = version.strip().replace("/", "").replace("..", "") or DEFAULT_PROMPT_VERSION
    safe_name = name.strip().replace("/", "").replace("..", "")
    if not safe_name.endswith(".txt"):
        safe_name = f"{safe_name}.txt"
    path = _PROMPTS_DIR / safe_ver / safe_name
    if not path.is_file():
        raise FileNotFoundError(f"Prompt file not found: {safe_ver}/{safe_name}")
    return path.read_text(encoding="utf-8").strip(), safe_ver
