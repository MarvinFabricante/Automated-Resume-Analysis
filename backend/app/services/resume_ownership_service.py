"""
Resume & Candidate Identity Ownership Validation Service
--------------------------------------------------------
Ensures candidates can only upload resumes and submit personal details belonging
to their own registered account, preventing HR-side identity inconsistencies.

Validation pipeline:
1. Fast deterministic name normalization & comparison (handles casing, accents,
   comma-inverted "Last, First", honorifics/suffixes, middle names/initials,
   compound Filipino surnames, and minor typos) with zero API cost.
2. Semantic Gemini verification (`verify_resume_ownership_with_gemini`) for
   ambiguous variations (nicknames, initials-only, noisy OCR/headers, partial
   matches) and high-confidence confirmation of mismatches.
3. Safe fallback on Gemini API failures or ambiguous results:
   - Clear deterministic mismatches are ALWAYS rejected even if Gemini is down.
   - Ambiguous results or Gemini outages on uncertain resumes are NEVER falsely
     accused of impersonation and NEVER silently stored/forwarded to HR.
"""

from __future__ import annotations

import asyncio
from dataclasses import asdict, dataclass
from difflib import SequenceMatcher
import logging
import os
import re
import tempfile
import unicodedata
from typing import Any, Dict, List, Optional, Sequence, Tuple

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.services import gemini_service

logger = logging.getLogger(__name__)


# Generic placeholder account names that should not be treated as a real identity
_PLACEHOLDER_ACCOUNT_NAMES = {
    "",
    "user",
    "candidate",
    "applicant",
    "applicant user",
    "candidate user",
    "test",
    "unknown",
    "n/a",
}

_NAME_PREFIXES = {
    "mr", "mrs", "ms", "miss", "dr", "engr", "atty", "arch", "prof",
    "sir", "hon", "rev", "capt", "col", "gen", "lt", "sgt",
}

_NAME_SUFFIXES = {
    "jr", "sr", "ii", "iii", "iv", "v", "vi",
    "phd", "md", "mba", "cpa", "rn", "lpt", "rce", "ree", "rme", "ece",
    "rph", "rmt", "rsw", "rl", "jd", "llb", "llm", "esq",
}

_COMPOUND_PARTICLES = {
    "de", "del", "dela", "di", "da", "dos", "das",
    "la", "las", "los", "san", "santa", "sto", "sta",
    "van", "von", "mc", "mac", "st",
}

_TOKEN_EQUIVALENTS = {
    "ma": "maria",
}


@dataclass
class OwnershipValidationResult:
    status: str  # "verified" | "mismatch" | "ambiguous" | "verification_unavailable"
    allowed: bool
    confidence: float
    source: str  # "deterministic" | "gemini" | "deterministic_fallback" | "skipped"
    registered_name: str
    extracted_name: str = ""
    extracted_email: str = ""
    extracted_phone: str = ""
    error_code: Optional[str] = None
    user_message: str = ""
    reasoning: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def _normalize_email(email: Optional[str]) -> str:
    return (email or "").strip().lower()


def _normalize_phone(phone: Optional[str]) -> str:
    digits = re.sub(r"\D+", "", phone or "")
    if not digits:
        return ""
    if digits.startswith("63") and len(digits) >= 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    return digits[-10:] if len(digits) >= 10 else digits


def _is_placeholder_name(name: Optional[str]) -> bool:
    cleaned = re.sub(r"\s+", " ", (name or "").strip().lower())
    return cleaned in _PLACEHOLDER_ACCOUNT_NAMES


def normalize_name_tokens(raw_name: Optional[str]) -> Tuple[List[str], List[str], str]:
    """
    Normalize a person's name into:
    - full_tokens: significant name words (length >= 2)
    - initials: single-letter initials (length == 1)
    - canonical_str: joined normalized string
    Handles "Last, First Middle", accents, honorifics, suffixes, and hyphens.
    """
    text = _strip_accents(raw_name or "").strip()
    if not text:
        return [], [], ""

    # Handle "Last, First Middle" (single comma inversion when not a suffix like ", Jr.")
    if "," in text:
        parts = [p.strip() for p in text.split(",") if p.strip()]
        if len(parts) == 2:
            right_clean = re.sub(r"[^a-zA-Z]", "", parts[1]).lower()
            if right_clean not in _NAME_SUFFIXES:
                text = f"{parts[1]} {parts[0]}"

    # Replace hyphens/slashes/dots/punctuation with spaces
    text = re.sub(r"['’`]", "", text)
    text = re.sub(r"[^a-zA-Z0-9\s]", " ", text)
    raw_tokens = [t.lower() for t in text.split() if t.strip() and not t.isdigit()]

    # Strip leading prefixes
    while raw_tokens and raw_tokens[0] in _NAME_PREFIXES:
        raw_tokens.pop(0)

    # Strip trailing suffixes
    while raw_tokens and raw_tokens[-1] in _NAME_SUFFIXES:
        raw_tokens.pop()

    # Expand common abbreviations (e.g. "Ma." -> "Maria")
    expanded = [_TOKEN_EQUIVALENTS.get(t, t) for t in raw_tokens]

    full_tokens = [t for t in expanded if len(t) >= 2]
    initials = [t for t in expanded if len(t) == 1]
    canonical = " ".join(expanded)
    return full_tokens, initials, canonical


def _collapse_compound_tokens(tokens: List[str]) -> List[str]:
    """Collapse compound surname particles like ['de', 'la', 'cruz'] -> ['delacruz'] for comparison."""
    out: List[str] = []
    i = 0
    while i < len(tokens):
        if tokens[i] in _COMPOUND_PARTICLES and i + 1 < len(tokens):
            buf = tokens[i]
            j = i + 1
            while j < len(tokens) and tokens[j] in _COMPOUND_PARTICLES and j + 1 < len(tokens):
                buf += tokens[j]
                j += 1
            if j < len(tokens):
                buf += tokens[j]
                out.append(buf)
                i = j + 1
                continue
        out.append(tokens[i])
        i += 1
    return out


def _token_similarity(a: str, b: str) -> float:
    if a == b:
        return 1.0
    return SequenceMatcher(None, a, b).ratio()


def compare_names_deterministic(
    registered_name: str,
    candidate_name: str,
) -> Tuple[str, float, str]:
    """
    Compare a candidate/resume name against the registered account name.
    Returns (verdict, confidence, reasoning) where verdict is:
    - "match"
    - "mismatch"
    - "ambiguous"
    """
    if _is_placeholder_name(registered_name):
        return "match", 1.0, "Registered account name is not set; skipping name mismatch gate."

    reg_full, reg_init, reg_canon = normalize_name_tokens(registered_name)
    cand_full, cand_init, cand_canon = normalize_name_tokens(candidate_name)

    if not reg_full:
        return "match", 1.0, "Registered account name has no comparable tokens."

    if not cand_full and not cand_init:
        return "ambiguous", 0.2, "No name could be extracted from the resume."

    # 1. Exact canonical match (handles casing, accents, comma inversion, honorifics/suffixes)
    if reg_canon == cand_canon:
        return "match", 0.99, "Exact normalized name match."

    reg_collapsed = _collapse_compound_tokens(reg_full)
    cand_collapsed = _collapse_compound_tokens(cand_full)
    if reg_collapsed == cand_collapsed and len(reg_collapsed) >= 2:
        if reg_init and cand_init and not (set(reg_init) & set(cand_init)):
            return "ambiguous", 0.55, "First and last name match, but middle initials differ."
        return "match", 0.98, "Exact normalized name match (compound surname normalized)."

    # 2. Check full-token overlap / subset (handles middle names & middle initials)
    reg_set = set(reg_collapsed)
    cand_set = set(cand_collapsed)
    shorter = reg_collapsed if len(reg_collapsed) <= len(cand_collapsed) else cand_collapsed
    longer = cand_collapsed if len(reg_collapsed) <= len(cand_collapsed) else reg_collapsed
    longer_set = set(longer)

    # Check if every significant token in the shorter name matches a token in the longer name
    # (either exact or high-similarity typo >= 0.86)
    if len(shorter) >= 2:
        matched_pairs = 0
        used_longer: set[int] = set()
        for st in shorter:
            best_idx = -1
            best_sim = 0.0
            for idx, lt in enumerate(longer):
                if idx in used_longer:
                    continue
                sim = _token_similarity(st, lt)
                if sim > best_sim:
                    best_sim = sim
                    best_idx = idx
            if best_idx >= 0 and best_sim >= 0.86:
                matched_pairs += 1
                used_longer.add(best_idx)

        if matched_pairs == len(shorter):
            # Verify middle initials (if both sides have single-letter initials) do not conflict
            if reg_init and cand_init:
                # If neither initial matches any initial or extra token on the other side, treat as ambiguous
                reg_extra_first_letters = {t[0] for t in reg_collapsed} | set(reg_init)
                cand_extra_first_letters = {t[0] for t in cand_collapsed} | set(cand_init)
                if not (set(reg_init) & cand_extra_first_letters) and not (set(cand_init) & reg_extra_first_letters):
                    return "ambiguous", 0.55, "First and last name match, but middle initials differ."
            # Also check if one side has an initial that matches an extra middle name on the other
            if reg_init and not cand_init and len(cand_collapsed) > len(reg_collapsed):
                extra_tokens = [t for t in cand_collapsed if t not in reg_set]
                if extra_tokens and not any(t[0] in reg_init for t in extra_tokens):
                    return "ambiguous", 0.55, "First and last name match, but middle initial does not match middle name."
            if cand_init and not reg_init and len(reg_collapsed) > len(cand_collapsed):
                extra_tokens = [t for t in reg_collapsed if t not in cand_set]
                if extra_tokens and not any(t[0] in cand_init for t in extra_tokens):
                    return "ambiguous", 0.55, "First and last name match, but middle initial does not match middle name."

            return "match", 0.95, "All core name tokens match (middle name/initial/formatting variation)."

    # 3. Single-token registered name edge case
    if len(reg_collapsed) == 1 and len(cand_collapsed) >= 1:
        if any(_token_similarity(reg_collapsed[0], ct) >= 0.88 for ct in cand_collapsed):
            return "match", 0.90, "Registered name token matches resume name."

    # 4. Initial + surname match (e.g. "M. Fabricante" vs "Marvin Fabricante") -> ambiguous for Gemini
    if len(cand_collapsed) == 1 and cand_init and len(reg_collapsed) >= 2:
        if _token_similarity(cand_collapsed[0], reg_collapsed[-1]) >= 0.88 and reg_collapsed[0][0] in cand_init:
            return "ambiguous", 0.65, "Surname and first initial match; requires verification."

    # 5. Count partial token overlaps (exact or fuzzy >= 0.78)
    shared_count = 0
    for rt in reg_collapsed:
        if any(_token_similarity(rt, ct) >= 0.78 for ct in cand_collapsed):
            shared_count += 1

    # Also check uncollapsed tokens (in case of "Dela" / "Cruz" split)
    if shared_count == 0:
        for rt in reg_full:
            if rt not in _COMPOUND_PARTICLES and any(_token_similarity(rt, ct) >= 0.82 for ct in cand_full):
                shared_count += 1

    full_ratio = _token_similarity(" ".join(reg_collapsed), " ".join(cand_collapsed))

    if shared_count >= 1 or full_ratio >= 0.62:
        return "ambiguous", 0.50, "Partial name overlap detected; requires semantic verification."

    # 6. Clear mismatch: both sides have at least 2 full name tokens, zero overlap, low similarity
    if len(reg_collapsed) >= 2 and len(cand_collapsed) >= 2 and shared_count == 0 and full_ratio < 0.55:
        return "mismatch", 0.92, "Extracted name has no overlap with registered account name."

    return "ambiguous", 0.40, "Name comparison is inconclusive."


def extract_identity_signals_from_text(raw_text: str) -> Dict[str, str]:
    """Locally extract name, email, and phone from raw resume text."""
    text = (raw_text or "").strip()
    if not text:
        return {"name": "", "email": "", "phone": ""}

    ext_email = ""
    ext_phone = ""
    ext_name = ""
    try:
        from app.extractors.content.email_extractor import extract_email
        ext_email = (extract_email(text) or "").strip()
    except Exception:
        pass
    try:
        from app.extractors.content.phone_extractor import extract_phone
        ext_phone = (extract_phone(text) or "").strip()
    except Exception:
        pass
    try:
        from app.extractors.content.name_extractor import extract_fullname
        ext_name = (extract_fullname(text, email=ext_email) or "").strip()
    except Exception:
        pass

    return {
        "name": ext_name,
        "email": ext_email,
        "phone": ext_phone,
    }


def _extract_raw_text_from_bytes(file_bytes: bytes, filename: str) -> Tuple[str, List[str]]:
    """Extract raw text (and page images for image-only PDFs) from uploaded bytes."""
    file_ext = os.path.splitext(filename or "resume.pdf")[1].lower().strip(".") or "pdf"
    tmp_dir = tempfile.mkdtemp()
    tmp_path = os.path.join(tmp_dir, f"ownership_check.{file_ext}")
    raw_text = ""
    page_images: List[str] = []
    try:
        with open(tmp_path, "wb") as f:
            f.write(file_bytes)
        from app.extractors.file.file_extractor import extract_file_content
        raw_text = (extract_file_content(tmp_path, file_ext) or "").strip()
        if file_ext == "pdf" and len(raw_text) < 40:
            try:
                import base64
                import fitz
                doc = fitz.open(stream=file_bytes, filetype="pdf")
                for idx, page in enumerate(doc):
                    if idx >= 2:
                        break
                    pix = page.get_pixmap(dpi=150)
                    page_images.append(base64.b64encode(pix.tobytes("jpeg")).decode("ascii"))
                doc.close()
            except Exception as img_exc:
                logger.debug("Could not render PDF pages for ownership check: %s", img_exc)
    except Exception as exc:
        logger.warning("Raw text extraction failed during ownership check (%s): %s", file_ext, exc)
    finally:
        try:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            os.rmdir(tmp_dir)
        except OSError:
            pass
    return raw_text, page_images


_EMAIL_REGEX = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")

_RESUME_FILENAME_RE = re.compile(
    r"(?:^|[_\-\s./])(resume|cv|curriculum[_\-\s]*vitae|biodata|bio[_\-\s]*data)(?:[_\-\s./\d]|$)",
    re.IGNORECASE,
)


def _extract_all_emails_from_text(raw_text: str, extra_email: str = "") -> List[str]:
    """Collect all unique normalized email addresses from extracted fields and raw text."""
    seen: set[str] = set()
    out: List[str] = []

    def _add(val: str) -> None:
        norm = _normalize_email(val)
        if norm and "@" in norm and norm not in seen:
            seen.add(norm)
            out.append(norm)

    if extra_email:
        _add(extra_email)
    if raw_text:
        try:
            from app.extractors.content.email_extractor import extract_all_emails
            for em in (extract_all_emails(raw_text) or []):
                _add(em)
        except Exception:
            pass
        for m in _EMAIL_REGEX.findall(raw_text):
            _add(m)
    return out


def _check_registered_email_in_resume(
    registered_email: str,
    raw_text: str,
    extracted_email: str = "",
) -> Tuple[bool, List[str]]:
    """
    Verify whether the candidate's registered account email address is present in the resume.
    Handles line-wrapped PDF emails (e.g. 'user@\\ngmail.com') as well as standard formats.
    """
    reg_email = _normalize_email(registered_email)
    found_emails = _extract_all_emails_from_text(raw_text, extra_email=extracted_email)
    if not reg_email:
        return True, found_emails

    if reg_email in found_emails:
        return True, found_emails

    if raw_text:
        lowered = raw_text.lower()
        if reg_email in lowered:
            return True, found_emails
        # Handle PDFs that wrap an email address across lines/spaces
        compact = re.sub(r"\s+", "", lowered)
        if reg_email in compact:
            return True, found_emails

    return False, found_emails


def _build_mismatch_message(
    registered_name: str,
    extracted_name: str = "",
    *,
    registered_email: str = "",
    found_emails: Optional[Sequence[str]] = None,
    name_mismatched: bool = True,
    email_mismatched: bool = False,
) -> str:
    other_emails = [
        e for e in (found_emails or [])
        if _normalize_email(e) and _normalize_email(e) != _normalize_email(registered_email)
    ]
    other_email_str = other_emails[0] if other_emails else ""

    if name_mismatched and email_mismatched:
        parts = []
        if extracted_name:
            parts.append(f"name '{extracted_name}' (registered: '{registered_name}')")
        else:
            parts.append(f"registered name '{registered_name}' was not found")
        if other_email_str:
            parts.append(f"email '{other_email_str}' (registered: '{registered_email}')")
        elif registered_email:
            parts.append(f"registered email '{registered_email}' was not found")
        return (
            f"Resume upload rejected (mismatched identity): The uploaded document does not match your "
            f"registered candidate account — {'; '.join(parts)}. "
            "You may only upload your own resume containing your registered name and account email address."
        )

    if email_mismatched and registered_email:
        if other_email_str:
            return (
                f"Resume upload rejected (mismatched identity): The email address in the uploaded resume "
                f"('{other_email_str}') does not match your registered account email ('{registered_email}'). "
                "Please upload your own resume that includes your registered account name and email address."
            )
        return (
            f"Resume upload rejected (mismatched identity): Your registered account email address "
            f"('{registered_email}') was not found in the uploaded resume. "
            "Please upload your own resume that includes both your registered account name and email address."
        )

    if extracted_name:
        return (
            f"Resume upload rejected (mismatched identity): The uploaded resume appears to belong to "
            f"'{extracted_name}', which does not match your registered account name ('{registered_name}'). "
            "Candidates may only upload their own resume and personal information."
        )
    return (
        f"Resume upload rejected (mismatched identity): The personal information in this resume does not match "
        f"your registered candidate account ('{registered_name}' / '{registered_email}'). "
        "Candidates may only upload their own resume and personal information."
    )


def _build_ambiguous_message(registered_name: str, registered_email: str = "") -> str:
    acct = f"'{registered_name}' ({registered_email})" if registered_email else f"'{registered_name}'"
    return (
        f"We could not clearly verify that this resume belongs to {acct}. "
        "To prevent mismatched identities on HR records, please upload a resume that clearly displays "
        "your registered full name and account email address, or enter your details manually."
    )


def _build_unavailable_message(registered_name: str) -> str:
    return (
        f"We could not automatically verify resume ownership for '{registered_name}' right now "
        "because the verification service is temporarily unavailable. Please try again in a moment, "
        "upload a resume that clearly shows your registered full name and account email address, "
        "or complete the form manually."
    )


async def validate_resume_ownership(
    *,
    registered_name: str,
    registered_email: str = "",
    registered_phone: str = "",
    raw_text: str = "",
    extracted_name: str = "",
    extracted_email: str = "",
    extracted_phone: str = "",
    page_images_b64: Optional[Sequence[str]] = None,
    allow_gemini: bool = True,
) -> OwnershipValidationResult:
    """
    Validate that an uploaded resume belongs to the registered candidate account.
    Requires BOTH:
      1. Candidate's registered account name matches the resume owner's name
         (allowing minor variations: middle names, initials, accents, suffixes, ordering).
      2. Candidate's registered account email address is present in the resume.
    Combines deterministic NLP checks with Gemini semantic verification.
    """
    reg_name = (registered_name or "").strip()
    reg_email = _normalize_email(registered_email)
    reg_phone = _normalize_phone(registered_phone)

    if _is_placeholder_name(reg_name) and not reg_email:
        return OwnershipValidationResult(
            status="verified",
            allowed=True,
            confidence=1.0,
            source="skipped",
            registered_name=reg_name,
            extracted_name=(extracted_name or "").strip(),
            extracted_email=(extracted_email or "").strip(),
            extracted_phone=(extracted_phone or "").strip(),
            reasoning="Account does not have registered identity details to compare against.",
        )

    # Supplement missing extracted signals from local NLP extractors
    ext_name = (extracted_name or "").strip()
    ext_email = (extracted_email or "").strip()
    ext_phone = (extracted_phone or "").strip()
    if raw_text and (not ext_name or not ext_email or not ext_phone):
        local_signals = extract_identity_signals_from_text(raw_text)
        ext_name = ext_name or local_signals["name"]
        ext_email = ext_email or local_signals["email"]
        ext_phone = ext_phone or local_signals["phone"]

    # Check registered email presence in resume text / extracted email
    is_image_only_scan = bool(page_images_b64) and len((raw_text or "").strip()) < 20 and not ext_email
    email_matched, found_emails = _check_registered_email_in_resume(
        reg_email, raw_text, extracted_email=ext_email
    )

    # Step 1: Fast deterministic name comparison
    det_verdict, det_conf, det_reason = compare_names_deterministic(reg_name, ext_name)

    # Strict email gate for text-readable resumes:
    # If the registered account email is NOT present in the resume, reject immediately as mismatched identity.
    if reg_email and not email_matched and not is_image_only_scan:
        return OwnershipValidationResult(
            status="mismatch",
            allowed=False,
            confidence=0.98,
            source="deterministic",
            registered_name=reg_name,
            extracted_name=ext_name,
            extracted_email=found_emails[0] if found_emails else ext_email,
            extracted_phone=ext_phone,
            error_code="RESUME_OWNERSHIP_MISMATCH",
            user_message=_build_mismatch_message(
                reg_name,
                ext_name,
                registered_email=reg_email,
                found_emails=found_emails,
                name_mismatched=(det_verdict != "match"),
                email_mismatched=True,
            ),
            reasoning=(
                f"Registered account email '{reg_email}' was not found in the uploaded resume "
                f"(found emails: {found_emails or ['none']})."
            ),
        )

    # Fast path: BOTH registered name AND registered email matched deterministically!
    if det_verdict == "match" and det_conf >= 0.88 and (email_matched or not reg_email):
        return OwnershipValidationResult(
            status="verified",
            allowed=True,
            confidence=det_conf,
            source="deterministic",
            registered_name=reg_name,
            extracted_name=ext_name,
            extracted_email=reg_email or ext_email,
            extracted_phone=ext_phone,
            reasoning=f"{det_reason} Registered account email matched.",
        )

    # Step 2: Gemini semantic verification for ambiguous names, image-only scans, & mismatch confirmation
    gemini_attempted = False
    if allow_gemini and gemini_service.is_gemini_enabled():
        gemini_attempted = True
        task_res = await asyncio.to_thread(
            gemini_service.verify_resume_ownership_with_gemini,
            registered_name=reg_name,
            registered_email=reg_email,
            registered_phone=reg_phone,
            extracted_name=ext_name,
            extracted_email=ext_email,
            extracted_phone=ext_phone,
            raw_text=raw_text,
            page_images_b64=page_images_b64,
        )
        if task_res.ok and isinstance(task_res.data, dict):
            g_verdict = str(task_res.data.get("verdict") or "ambiguous").strip().lower()
            g_conf = float(task_res.data.get("confidence") or 0.5)
            g_name = str(task_res.data.get("extracted_owner_name") or "").strip() or ext_name
            g_email = str(task_res.data.get("extracted_email") or "").strip() or ext_email
            g_phone = str(task_res.data.get("extracted_phone") or "").strip() or ext_phone
            g_reason = str(task_res.data.get("reasoning") or "").strip()

            # Re-verify registered email with Gemini's extracted email (critical for scanned PDFs)
            g_email_matched = email_matched or (
                bool(reg_email) and _normalize_email(g_email) == reg_email
            )
            all_found_emails = list(found_emails)
            if g_email and _normalize_email(g_email) not in all_found_emails:
                all_found_emails.insert(0, _normalize_email(g_email))

            if reg_email and not g_email_matched:
                return OwnershipValidationResult(
                    status="mismatch",
                    allowed=False,
                    confidence=max(g_conf, 0.90),
                    source="gemini",
                    registered_name=reg_name,
                    extracted_name=g_name,
                    extracted_email=g_email,
                    extracted_phone=g_phone,
                    error_code="RESUME_OWNERSHIP_MISMATCH",
                    user_message=_build_mismatch_message(
                        reg_name,
                        g_name,
                        registered_email=reg_email,
                        found_emails=all_found_emails,
                        name_mismatched=(g_verdict != "match"),
                        email_mismatched=True,
                    ),
                    reasoning=g_reason or "Registered account email was not found in the resume.",
                )

            if g_verdict == "match" and g_conf >= 0.65:
                return OwnershipValidationResult(
                    status="verified",
                    allowed=True,
                    confidence=g_conf,
                    source="gemini",
                    registered_name=reg_name,
                    extracted_name=g_name,
                    extracted_email=g_email,
                    extracted_phone=g_phone,
                    reasoning=g_reason or "Verified by Gemini semantic identity check.",
                )

            if g_verdict == "mismatch" and g_conf >= 0.65:
                return OwnershipValidationResult(
                    status="mismatch",
                    allowed=False,
                    confidence=g_conf,
                    source="gemini",
                    registered_name=reg_name,
                    extracted_name=g_name,
                    extracted_email=g_email,
                    extracted_phone=g_phone,
                    error_code="RESUME_OWNERSHIP_MISMATCH",
                    user_message=_build_mismatch_message(
                        reg_name,
                        g_name,
                        registered_email=reg_email,
                        found_emails=all_found_emails,
                        name_mismatched=True,
                        email_mismatched=not g_email_matched,
                    ),
                    reasoning=g_reason or "Clear identity mismatch detected by Gemini.",
                )

            return OwnershipValidationResult(
                status="ambiguous",
                allowed=False,
                confidence=g_conf,
                source="gemini",
                registered_name=reg_name,
                extracted_name=g_name,
                extracted_email=g_email,
                extracted_phone=g_phone,
                error_code="RESUME_OWNERSHIP_AMBIGUOUS",
                user_message=_build_ambiguous_message(reg_name, reg_email),
                reasoning=g_reason or "Resume ownership could not be conclusively verified.",
            )

    # Step 3: Safe deterministic fallback when Gemini is disabled or unavailable
    if det_verdict == "mismatch":
        return OwnershipValidationResult(
            status="mismatch",
            allowed=False,
            confidence=det_conf,
            source="deterministic_fallback",
            registered_name=reg_name,
            extracted_name=ext_name,
            extracted_email=ext_email,
            extracted_phone=ext_phone,
            error_code="RESUME_OWNERSHIP_MISMATCH",
            user_message=_build_mismatch_message(
                reg_name,
                ext_name,
                registered_email=reg_email,
                found_emails=found_emails,
                name_mismatched=True,
                email_mismatched=bool(reg_email and not email_matched),
            ),
            reasoning=det_reason,
        )

    if gemini_attempted:
        return OwnershipValidationResult(
            status="verification_unavailable",
            allowed=False,
            confidence=det_conf,
            source="deterministic_fallback",
            registered_name=reg_name,
            extracted_name=ext_name,
            extracted_email=ext_email,
            extracted_phone=ext_phone,
            error_code="OWNERSHIP_VERIFICATION_UNAVAILABLE",
            user_message=_build_unavailable_message(reg_name),
            reasoning="Gemini verification failed on an ambiguous resume; not accepting or falsely rejecting.",
        )

    return OwnershipValidationResult(
        status="ambiguous",
        allowed=False,
        confidence=det_conf,
        source="deterministic_fallback",
        registered_name=reg_name,
        extracted_name=ext_name,
        extracted_email=ext_email,
        extracted_phone=ext_phone,
        error_code="RESUME_OWNERSHIP_AMBIGUOUS",
        user_message=_build_ambiguous_message(reg_name, reg_email),
        reasoning=det_reason,
    )


def is_likely_resume_document(
    file_bytes: bytes,
    filename: str,
    doc_type: str = "other",
) -> bool:
    """
    Detect whether an uploaded supporting document is a resume/CV regardless of
    which doc_type dropdown option the candidate selected (e.g. 'Other Supporting Document').
    """
    if (doc_type or "").strip().lower() in ("resume", "cv"):
        return True
    if _RESUME_FILENAME_RE.search(filename or ""):
        return True
    file_ext = os.path.splitext(filename or "")[1].lower().strip(".")
    if file_ext in ("pdf", "docx", "doc", "txt", "text"):
        try:
            from app.extractors.resume_validator import validate_resume_file_bytes
            is_res, _ = validate_resume_file_bytes(file_bytes, filename or "document.pdf")
            if is_res:
                return True
        except Exception:
            pass
    return False


async def validate_supporting_document_for_user(
    db: AsyncSession,
    user_id: int,
    file_bytes: bytes,
    filename: str,
    doc_type: str = "other",
    *,
    allow_gemini: bool = True,
) -> OwnershipValidationResult:
    """
    Validate ownership for ANY file uploaded to `/applicant-profile/documents`.
    - If the file is a resume/CV (by doc_type, filename, OR document content),
      enforces full strict resume ownership validation (registered name AND email).
    - If it is another supporting document (certificate, transcript, etc.),
      checks extracted text and rejects clear mismatched identities (different email or name).
    """
    user = await get_registered_user(db, user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate account not found.",
        )

    reg_name = (getattr(user, "fullname", "") or "").strip()
    reg_email = _normalize_email(getattr(user, "email", "") or "")
    reg_phone = (getattr(user, "phone", "") or "").strip()

    # 1. If the file is a resume/CV (even if uploaded under "Other Supporting Document"),
    #    enforce the full strict resume ownership check!
    if is_likely_resume_document(file_bytes, filename, doc_type=doc_type):
        raw_text, page_images = await asyncio.to_thread(_extract_raw_text_from_bytes, file_bytes, filename)
        return await validate_resume_ownership(
            registered_name=reg_name,
            registered_email=reg_email,
            registered_phone=reg_phone,
            raw_text=raw_text,
            page_images_b64=page_images or None,
            allow_gemini=allow_gemini,
        )

    # 2. For non-resume supporting documents (certificates, licenses, transcripts, etc.),
    #    extract text (if text-based format) and reject if it clearly belongs to someone else.
    file_ext = os.path.splitext(filename or "")[1].lower().strip(".")
    if file_ext not in ("pdf", "docx", "doc", "txt", "text"):
        return OwnershipValidationResult(
            status="verified",
            allowed=True,
            confidence=1.0,
            source="skipped",
            registered_name=reg_name,
            reasoning="Non-resume image supporting document.",
        )

    raw_text, _ = await asyncio.to_thread(_extract_raw_text_from_bytes, file_bytes, filename)
    if not raw_text:
        return OwnershipValidationResult(
            status="verified",
            allowed=True,
            confidence=1.0,
            source="skipped",
            registered_name=reg_name,
            reasoning="No selectable text in non-resume supporting document.",
        )

    # Check if the document contains emails belonging to someone else (without registered email)
    email_matched, found_emails = _check_registered_email_in_resume(reg_email, raw_text)
    if found_emails and reg_email and not email_matched:
        return OwnershipValidationResult(
            status="mismatch",
            allowed=False,
            confidence=0.95,
            source="deterministic",
            registered_name=reg_name,
            extracted_email=found_emails[0],
            error_code="RESUME_OWNERSHIP_MISMATCH",
            user_message=_build_mismatch_message(
                reg_name,
                "",
                registered_email=reg_email,
                found_emails=found_emails,
                name_mismatched=False,
                email_mismatched=True,
            ),
            reasoning="Supporting document contains an email address that does not match the registered account.",
        )

    # Check if a clear personal name belonging to another individual is present
    signals = extract_identity_signals_from_text(raw_text)
    ext_name = signals.get("name") or ""
    if ext_name and not _is_placeholder_name(reg_name):
        det_verdict, det_conf, det_reason = compare_names_deterministic(reg_name, ext_name)
        if det_verdict == "mismatch":
            return OwnershipValidationResult(
                status="mismatch",
                allowed=False,
                confidence=det_conf,
                source="deterministic",
                registered_name=reg_name,
                extracted_name=ext_name,
                error_code="RESUME_OWNERSHIP_MISMATCH",
                user_message=_build_mismatch_message(
                    reg_name,
                    ext_name,
                    registered_email=reg_email,
                    found_emails=found_emails,
                    name_mismatched=True,
                    email_mismatched=False,
                ),
                reasoning=det_reason,
            )

    return OwnershipValidationResult(
        status="verified",
        allowed=True,
        confidence=0.9,
        source="deterministic",
        registered_name=reg_name,
        extracted_name=ext_name,
        reasoning="Supporting document passed ownership check.",
    )


async def validate_resume_bytes_for_user(
    db: AsyncSession,
    user_id: int,
    file_bytes: bytes,
    filename: str,
    *,
    allow_gemini: bool = True,
) -> OwnershipValidationResult:
    """Load registered user from DB, extract text/images from file bytes, and validate ownership."""
    user = await get_registered_user(db, user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate account not found.",
        )
    raw_text, page_images = await asyncio.to_thread(_extract_raw_text_from_bytes, file_bytes, filename)
    return await validate_resume_ownership(
        registered_name=getattr(user, "fullname", "") or "",
        registered_email=getattr(user, "email", "") or "",
        registered_phone=getattr(user, "phone", "") or "",
        raw_text=raw_text,
        page_images_b64=page_images or None,
        allow_gemini=allow_gemini,
    )


async def validate_submitted_name_ownership(
    *,
    registered_name: str,
    submitted_name: str,
    registered_email: str = "",
    registered_phone: str = "",
    allow_gemini: bool = True,
) -> OwnershipValidationResult:
    """
    Validate a candidate-submitted full_name (e.g. in profile update or application submission)
    against the registered account name. Rejects clear impersonation while permitting
    middle names, initials, suffixes, and legitimate variations.
    """
    reg_name = (registered_name or "").strip()
    sub_name = (submitted_name or "").strip()

    if _is_placeholder_name(reg_name) or not sub_name:
        return OwnershipValidationResult(
            status="verified",
            allowed=True,
            confidence=1.0,
            source="skipped",
            registered_name=reg_name,
            extracted_name=sub_name,
        )

    det_verdict, det_conf, det_reason = compare_names_deterministic(reg_name, sub_name)
    if det_verdict == "match":
        return OwnershipValidationResult(
            status="verified",
            allowed=True,
            confidence=det_conf,
            source="deterministic",
            registered_name=reg_name,
            extracted_name=sub_name,
            reasoning=det_reason,
        )

    # For partial overlaps (e.g. nickname + same surname) or clear mismatches, optionally consult Gemini
    if allow_gemini and gemini_service.is_gemini_enabled():
        task_res = await asyncio.to_thread(
            gemini_service.verify_resume_ownership_with_gemini,
            registered_name=reg_name,
            registered_email=registered_email,
            registered_phone=registered_phone,
            extracted_name=sub_name,
            raw_text=f"Applicant Name: {sub_name}",
        )
        if task_res.ok and isinstance(task_res.data, dict):
            g_verdict = str(task_res.data.get("verdict") or "ambiguous").strip().lower()
            g_conf = float(task_res.data.get("confidence") or 0.5)
            g_reason = str(task_res.data.get("reasoning") or "").strip()
            if g_verdict == "match" and g_conf >= 0.65:
                return OwnershipValidationResult(
                    status="verified",
                    allowed=True,
                    confidence=g_conf,
                    source="gemini",
                    registered_name=reg_name,
                    extracted_name=sub_name,
                    reasoning=g_reason,
                )
            if g_verdict == "mismatch" and g_conf >= 0.65:
                return OwnershipValidationResult(
                    status="mismatch",
                    allowed=False,
                    confidence=g_conf,
                    source="gemini",
                    registered_name=reg_name,
                    extracted_name=sub_name,
                    error_code="CANDIDATE_IDENTITY_MISMATCH",
                    user_message=(
                        f"Personal information rejected: The submitted name '{sub_name}' does not match "
                        f"your registered account name ('{reg_name}'). Candidates may only submit their own personal details."
                    ),
                    reasoning=g_reason,
                )

    if det_verdict == "mismatch":
        return OwnershipValidationResult(
            status="mismatch",
            allowed=False,
            confidence=det_conf,
            source="deterministic_fallback",
            registered_name=reg_name,
            extracted_name=sub_name,
            error_code="CANDIDATE_IDENTITY_MISMATCH",
            user_message=(
                f"Personal information rejected: The submitted name '{sub_name}' does not match "
                f"your registered account name ('{reg_name}'). Candidates may only submit their own personal details."
            ),
            reasoning=det_reason,
        )

    # Ambiguous typed name (e.g. partial overlap like nickname + same last name when Gemini is unavailable):
    # Do not lock out the candidate from editing their own form.
    return OwnershipValidationResult(
        status="verified",
        allowed=True,
        confidence=det_conf,
        source="deterministic_fallback",
        registered_name=reg_name,
        extracted_name=sub_name,
        reasoning=det_reason,
    )


async def get_registered_user(db: AsyncSession, user_id: int) -> Optional[User]:
    res = await db.execute(select(User).where(User.id == int(user_id)))
    return res.scalar_one_or_none()


def raise_for_ownership_failure(result: OwnershipValidationResult) -> None:
    """Raise the appropriate HTTPException when a resume/identity check fails."""
    if result.allowed:
        return
    if result.status == "verification_unavailable":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=result.user_message,
        )
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail=result.user_message,
    )
