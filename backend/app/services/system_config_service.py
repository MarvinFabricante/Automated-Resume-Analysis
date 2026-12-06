import json
import logging
from sqlalchemy.ext.asyncio import AsyncSession
from typing import List, Optional, Dict, Any

from app.repositories.system_config_repository import SystemConfigRepository
from app.schemas.system_config_schema import FormTemplateCreate, FormTemplateUpdate


# ─── System Configurations ───────────────────────────────────────────────

async def get_all_configs(db: AsyncSession):
    return await SystemConfigRepository.get_all_configs(db)


async def get_configs_by_category(db: AsyncSession, category: str):
    return await SystemConfigRepository.get_configs_by_category(db, category)


async def update_config(db: AsyncSession, key: str, value: str, category: str, description: str = None, user_id: int = None):
    return await SystemConfigRepository.upsert_config(
        db=db, key=key, value=value, category=category, description=description, updated_by=user_id
    )


logger = logging.getLogger(__name__)

# Global default weights = thesis distribution (Skills 40%, Experience 30%,
# Education 15%, Certifications 10%, Resume Completeness 5%; total 100%).
from app.services.job_matching_service import THESIS_DEFAULT_WEIGHTS

DEFAULT_WEIGHTS = dict(THESIS_DEFAULT_WEIGHTS)

DEFAULT_THRESHOLDS = {
    "fuzzy_match_threshold": 0.75,
    "minimum_match_score": 80.0,
    "eligibility_threshold": 80.0,
    "ai_score_weight": 0.4,
    "rule_score_weight": 0.6,
    "transferable_skills_cap": 2
}

DEFAULT_RECRUITMENT_CONFIG = {
    "max_active_applications": 3,
    "retention_months": 12,
    "reapplication_cooldown_days": 90,
    "messaging_closure_days": 30,
    "allow_hired_elsewhere_withdrawal": False,
    "eligibility_threshold": 80.0,
    "guest_session_ttl_hours": 24,
    "guest_max_ai_calls": 3,
}

RESUME_TIPS_CONFIG_KEY = "ats_resume_tips"

DEFAULT_RESUME_TIPS: Dict[str, Any] = {
    "title": "Tips for a better match",
    "tooltip": "Clear formatting helps our system read your resume accurately so your match reflects your actual experience.",
    "intro": "A clean, easy-to-read resume helps the system read your details accurately.",
    "bullets": [
        "Use a simple one-column layout with clear headings: Education, Skills, Work Experience, Certifications.",
        "Upload a text-based PDF or DOCX, not a photo or scanned image.",
        "Use standard fonts and avoid text inside images, tables, text boxes, headers and footers.",
        'Write dates and job titles clearly, for example "Customer Service Representative, June 2023 - Present".',
        "List your skills and tools by name (for example Excel, Shopify, data entry) and use the same words as in the job posting when they truly apply to you.",
        "Include your certifications and trainings, and keep the resume up to date.",
    ],
    "honesty_reminder": "Only include what is true.",
    "apply_skills_reminder": "Review the required skills for this position and make sure your resume mentions the skills and matching experience you actually have.",
}


async def get_resume_tips_config(db: AsyncSession) -> Dict[str, Any]:
    """Retrieve applicant-facing ATS resume tips, merged with Admin SystemConfig overrides."""
    merged = {
        **DEFAULT_RESUME_TIPS,
        "bullets": list(DEFAULT_RESUME_TIPS["bullets"]),
    }
    try:
        cfg = await SystemConfigRepository.get_config_by_key(db, RESUME_TIPS_CONFIG_KEY)
        if cfg and cfg.value:
            saved = json.loads(cfg.value)
            if isinstance(saved, dict):
                for field in ("title", "tooltip", "intro", "honesty_reminder", "apply_skills_reminder"):
                    if isinstance(saved.get(field), str) and saved[field].strip():
                        merged[field] = saved[field].strip()
                if isinstance(saved.get("bullets"), list):
                    cleaned_bullets = [str(b).strip() for b in saved["bullets"] if str(b).strip()]
                    if cleaned_bullets:
                        merged["bullets"] = cleaned_bullets[:10]
    except Exception as exc:
        logger.warning(f"Failed loading custom ATS resume tips, using defaults: {exc}")
    return merged


async def update_resume_tips_config(
    db: AsyncSession,
    updates: Dict[str, Any],
    user_id: Optional[int] = None,
) -> Dict[str, Any]:
    current = await get_resume_tips_config(db)
    for field in ("title", "tooltip", "intro", "honesty_reminder", "apply_skills_reminder"):
        if field in updates and updates[field] is not None:
            val = str(updates[field]).strip()
            if val:
                current[field] = val
    if "bullets" in updates and updates["bullets"] is not None:
        cleaned_bullets = [str(b).strip() for b in updates["bullets"] if str(b).strip()]
        if cleaned_bullets:
            current["bullets"] = cleaned_bullets[:10]

    await update_config(
        db=db,
        key=RESUME_TIPS_CONFIG_KEY,
        value=json.dumps(current),
        category="resume_tips",
        description="Applicant-facing ATS-friendly resume tips shown on upload and review screens",
        user_id=user_id,
    )
    return current


async def reset_resume_tips_config(db: AsyncSession, user_id: Optional[int] = None) -> Dict[str, Any]:
    await SystemConfigRepository.delete_config(db, RESUME_TIPS_CONFIG_KEY)
    return {
        **DEFAULT_RESUME_TIPS,
        "bullets": list(DEFAULT_RESUME_TIPS["bullets"]),
    }


# ─── Matching Parameters & Recruitment Rules ────────────────────────────

async def _get_int_config(db: AsyncSession, key: str, default: int, min_val: int, max_val: int) -> int:
    config = await SystemConfigRepository.get_config_by_key(db, key)
    if config and config.value is not None:
        try:
            raw_val = config.value
            if isinstance(raw_val, str) and (raw_val.startswith('"') or raw_val.startswith('{')):
                raw_val = json.loads(raw_val)
            return max(min_val, min(max_val, int(raw_val)))
        except Exception:
            pass
    return default


async def _get_bool_config(db: AsyncSession, key: str, default: bool) -> bool:
    config = await SystemConfigRepository.get_config_by_key(db, key)
    if config and config.value is not None:
        raw = str(config.value).strip().lower()
        if raw in ("true", "1", "yes", "on"):
            return True
        if raw in ("false", "0", "no", "off"):
            return False
    return default


async def get_max_active_applications(db: AsyncSession) -> int:
    """Retrieve maximum number of active applications allowed per candidate (REQ081, REQ082)."""
    return await _get_int_config(db, "max_active_applications", 3, 1, 20)


async def update_max_active_applications(db: AsyncSession, limit: int, user_id: int = None):
    """Adjust maximum number of active applications allowed per candidate (REQ082)."""
    safe_limit = max(1, min(20, int(limit)))
    return await update_config(
        db=db,
        key="max_active_applications",
        value=str(safe_limit),
        category="recruitment",
        description="Maximum active applications allowed per candidate",
        user_id=user_id
    )


async def get_retention_months(db: AsyncSession) -> int:
    """Data retention window in months (default 12)."""
    return await _get_int_config(db, "retention_months", 12, 1, 120)


async def get_reapplication_cooldown_days(db: AsyncSession) -> int:
    """Reapplication cooldown in days after a Not Selected decision (default 90 = 3 months; 0 = none)."""
    return await _get_int_config(db, "reapplication_cooldown_days", 90, 0, 365)


async def get_messaging_closure_days(db: AsyncSession) -> int:
    """Days after application resolution before messaging thread closes (default 30)."""
    return await _get_int_config(db, "messaging_closure_days", 30, 1, 365)


async def get_allow_hired_elsewhere_withdrawal(db: AsyncSession) -> bool:
    """Whether HR can mark remaining applications as 'Withdrawn – hired elsewhere in company' (default False)."""
    return await _get_bool_config(db, "allow_hired_elsewhere_withdrawal", False)


async def get_eligibility_threshold(db: AsyncSession) -> float:
    """Global default eligibility check threshold (default 80.0; configurable in System Configuration)."""
    config = await SystemConfigRepository.get_config_by_key(db, "eligibility_threshold")
    if config and config.value is not None:
        try:
            return max(0.0, min(100.0, float(config.value)))
        except Exception:
            pass
    try:
        params = await get_matching_parameters(db)
        raw = (params.get("thresholds") or {}).get("eligibility_threshold")
        if raw is not None:
            return max(0.0, min(100.0, float(raw)))
    except Exception:
        pass
    return 80.0


async def get_guest_session_ttl_hours(db: AsyncSession) -> int:
    """Inactivity TTL in hours for temporary guest sessions and files (default 24)."""
    return await _get_int_config(db, "guest_session_ttl_hours", 24, 1, 168)


async def get_guest_max_ai_calls(db: AsyncSession) -> int:
    """Maximum AI resume analyses per guest session (default 3)."""
    return await _get_int_config(db, "guest_max_ai_calls", 3, 1, 20)


async def get_recruitment_config(db: AsyncSession) -> Dict[str, Any]:
    return {
        "max_active_applications": await get_max_active_applications(db),
        "retention_months": await get_retention_months(db),
        "reapplication_cooldown_days": await get_reapplication_cooldown_days(db),
        "messaging_closure_days": await get_messaging_closure_days(db),
        "allow_hired_elsewhere_withdrawal": await get_allow_hired_elsewhere_withdrawal(db),
        "eligibility_threshold": await get_eligibility_threshold(db),
        "guest_session_ttl_hours": await get_guest_session_ttl_hours(db),
        "guest_max_ai_calls": await get_guest_max_ai_calls(db),
    }


async def update_recruitment_config(
    db: AsyncSession,
    updates: Dict[str, Any],
    user_id: Optional[int] = None,
) -> Dict[str, Any]:
    if updates.get("max_active_applications") is not None:
        await update_max_active_applications(db, int(updates["max_active_applications"]), user_id=user_id)
    if updates.get("retention_months") is not None:
        val = max(1, min(120, int(updates["retention_months"])))
        await update_config(db, "retention_months", str(val), "recruitment", "Data retention window in months before anonymization", user_id)
    if updates.get("reapplication_cooldown_days") is not None:
        val = max(0, min(365, int(updates["reapplication_cooldown_days"])))
        await update_config(db, "reapplication_cooldown_days", str(val), "recruitment", "Reapplication cooldown period in days after Not Selected (default 90 = 3 months; 0 = none)", user_id)
    if updates.get("messaging_closure_days") is not None:
        val = max(1, min(365, int(updates["messaging_closure_days"])))
        await update_config(db, "messaging_closure_days", str(val), "recruitment", "Days after resolution before application messaging closes", user_id)
    if updates.get("allow_hired_elsewhere_withdrawal") is not None:
        val = "true" if bool(updates["allow_hired_elsewhere_withdrawal"]) else "false"
        await update_config(db, "allow_hired_elsewhere_withdrawal", val, "recruitment", "Allow HR to mark remaining apps as Withdrawn – hired elsewhere in company", user_id)
    if updates.get("eligibility_threshold") is not None:
        val = max(0.0, min(100.0, float(updates["eligibility_threshold"])))
        await update_config(db, "eligibility_threshold", str(val), "recruitment", "Default minimum eligibility check threshold (default 80%)", user_id)
        await update_matching_parameters(db, thresholds={"eligibility_threshold": val}, user_id=user_id)
    if updates.get("guest_session_ttl_hours") is not None:
        val = max(1, min(168, int(updates["guest_session_ttl_hours"])))
        await update_config(db, "guest_session_ttl_hours", str(val), "recruitment", "Guest session and temporary file inactivity TTL in hours", user_id)
    if updates.get("guest_max_ai_calls") is not None:
        val = max(1, min(20, int(updates["guest_max_ai_calls"])))
        await update_config(db, "guest_max_ai_calls", str(val), "recruitment", "Maximum AI resume analyses allowed per guest session", user_id)
    return await get_recruitment_config(db)

async def get_matching_parameters(db: AsyncSession) -> dict:
    weights_config = await SystemConfigRepository.get_config_by_key(db, "matching_weights")
    thresholds_config = await SystemConfigRepository.get_config_by_key(db, "matching_thresholds")

    weights = json.loads(weights_config.value) if weights_config else dict(DEFAULT_WEIGHTS)
    thresholds = json.loads(thresholds_config.value) if thresholds_config else dict(DEFAULT_THRESHOLDS)

    # Ensure all default keys exist
    for k, v in DEFAULT_WEIGHTS.items():
        if k not in weights:
            weights[k] = v

    for k, v in DEFAULT_THRESHOLDS.items():
        if k not in thresholds:
            thresholds[k] = v

    config_data = {
        "weights": weights,
        "thresholds": thresholds
    }

    # Store in Redis for instant sync & async access
    try:
        from app.utils.redis_client import get_async_redis
        client = get_async_redis()
        await client.set("matching_config:active", json.dumps(config_data))
    except Exception as e:
        logger.debug(f"Failed to sync matching config to Redis: {e}")

    return config_data


async def update_matching_parameters(db: AsyncSession, weights: dict = None, thresholds: dict = None, user_id: int = None):
    current = await get_matching_parameters(db)
    current_weights = dict(current.get("weights", DEFAULT_WEIGHTS))
    current_thresholds = dict(current.get("thresholds", DEFAULT_THRESHOLDS))

    if weights:
        current_weights.update(weights)
        await update_config(db, "matching_weights", json.dumps(current_weights), "matching", "Weights for job matching algorithm components", user_id)
    if thresholds:
        current_thresholds.update(thresholds)
        await update_config(db, "matching_thresholds", json.dumps(current_thresholds), "matching", "Thresholds and limits for job matching algorithm", user_id)
    
    updated_data = {
        "weights": current_weights,
        "thresholds": current_thresholds
    }

    try:
        from app.utils.redis_client import get_async_redis
        client = get_async_redis()
        await client.set("matching_config:active", json.dumps(updated_data))
    except Exception as e:
        logger.debug(f"Failed to update active matching config in Redis: {e}")

    return updated_data


async def recalculate_all_applications(db: AsyncSession, progress_cb=None) -> dict:
    """
    Recalculate match scores and ATS breakdowns for all existing job applications.
    Each application is scored with its job's own weights (or the global default
    weights when the job has none) and the active thresholds.
    Never modifies application status or shortlist rosters.
    """
    from sqlalchemy import select
    from sqlalchemy.orm import selectinload
    from app.models.job_application import JobApplication
    from app.services.job_matching_service import calculate_match_score
    from app.services.job_application_service import _resume_data_from_application
    from app.services.job_description_service import apply_match_result_to_application

    config = await get_matching_parameters(db)

    result = await db.execute(
        select(JobApplication).options(selectinload(JobApplication.job))
    )
    apps = result.scalars().all()
    total = len(apps)

    updated_count = 0
    for idx, app in enumerate(apps, start=1):
        if not app.job:
            continue

        resume_data = _resume_data_from_application(app)
        scores = calculate_match_score(resume_data, app.job, matching_config=config)
        apply_match_result_to_application(app, scores)
        updated_count += 1
        if progress_cb:
            progress_cb(idx, total)

    await db.commit()
    logger.info(f"Recalculated match scores for {updated_count} applications.")
    return {"total_applications": total, "updated_applications": updated_count}


# ─── Role Permissions ───────────────────────────────────────────────────

async def get_users_by_role(db: AsyncSession, role: str):
    return await SystemConfigRepository.get_users_by_role(db, role)


async def update_user_role(db: AsyncSession, user_id: int, new_role: str):
    return await SystemConfigRepository.update_user_role(db, user_id, new_role)


# ─── Form Templates ─────────────────────────────────────────────────────

async def get_all_templates(db: AsyncSession):
    return await SystemConfigRepository.get_all_templates(db)


async def get_template_by_id(db: AsyncSession, template_id: int):
    return await SystemConfigRepository.get_template_by_id(db, template_id)


async def create_template(db: AsyncSession, template_in: FormTemplateCreate, user_id: int):
    data = template_in.model_dump()
    data["created_by"] = user_id
    return await SystemConfigRepository.create_template(db, data)


async def update_template(db: AsyncSession, template_id: int, template_in: FormTemplateUpdate):
    data = template_in.model_dump(exclude_unset=True)
    return await SystemConfigRepository.update_template(db, template_id, data)


async def delete_template(db: AsyncSession, template_id: int):
    return await SystemConfigRepository.delete_template(db, template_id)


# ─── Performance Monitoring ──────────────────────────────────────────────

async def get_performance_stats(db: AsyncSession):
    return await SystemConfigRepository.get_performance_stats(db)


# ─── Phase 7: Interview Rubric Criteria & Final Performance Score Config ──────

INTERVIEW_RUBRIC_CONFIG_KEY = "interview_rubric_criteria"
FINAL_PERFORMANCE_WEIGHTS_KEY = "final_performance_weights"
FINAL_PERFORMANCE_POLICY_KEY = "final_performance_missing_policy"

DEFAULT_INTERVIEW_RUBRIC_CRITERIA: List[Dict[str, str]] = [
    {
        "id": "communication",
        "label": "Communication & Clarity",
        "description": "Articulates thoughts clearly, listens actively, and responds professionally.",
    },
    {
        "id": "technical_knowledge",
        "label": "Role & Technical Knowledge",
        "description": "Demonstrates solid understanding of core tools, procedures, and role fundamentals.",
    },
    {
        "id": "problem_solving",
        "label": "Problem Solving & Judgment",
        "description": "Approaches operational challenges logically and safely.",
    },
    {
        "id": "relevant_experience",
        "label": "Relevant Experience & Examples",
        "description": "Provides concrete, verifiable examples matching submitted qualifications.",
    },
    {
        "id": "attitude_fit",
        "label": "Work Attitude & Team Fit",
        "description": "Shows reliability, accountability, and alignment with workplace values.",
    },
]

DEFAULT_FINAL_PERFORMANCE_WEIGHTS: Dict[str, float] = {
    "job_match": 25.0,
    "assessment": 35.0,
    "initial_interview": 10.0,
    "final_interview": 30.0,
}

ALLOWED_MISSING_COMPONENT_POLICIES = {
    "renormalize_na_pending_incomplete",
    "renormalize_available",
}
DEFAULT_MISSING_COMPONENT_POLICY = "renormalize_na_pending_incomplete"


def validate_final_performance_weights(raw_weights: Any) -> Dict[str, float]:
    """
    Validate that Final Performance Score weights cover all 4 components
    (`job_match`, `assessment`, `initial_interview`, `final_interview`),
    are each >= 0, and total EXACLY 100.0 (within floating-point tolerance 0.01).
    """
    if not isinstance(raw_weights, dict):
        raise ValueError("Final performance weights must be an object with job_match, assessment, initial_interview, and final_interview.")

    required_keys = ("job_match", "assessment", "initial_interview", "final_interview")
    parsed: Dict[str, float] = {}
    for k in required_keys:
        if k not in raw_weights or raw_weights[k] is None:
            raise ValueError(f"Missing weight for '{k}'.")
        try:
            val = float(raw_weights[k])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Invalid numeric weight for '{k}'.") from exc
        if val < 0.0 or val > 100.0:
            raise ValueError(f"Weight for '{k}' must be between 0 and 100.")
        parsed[k] = round(val, 4)

    total = sum(parsed.values())
    # Support 0-1 fractions ONLY if caller sent fractions summing to 1.0
    if abs(total - 1.0) < 1e-4 and all(v <= 1.0 for v in parsed.values()):
        parsed = {k: round(v * 100.0, 2) for k, v in parsed.items()}
        total = sum(parsed.values())

    if abs(total - 100.0) > 0.01:
        raise ValueError(
            f"Final performance weights must total exactly 100% (got {round(total, 2)}%)."
        )
    return {k: round(v, 2) for k, v in parsed.items()}


def validate_interview_rubric_criteria(raw_criteria: Any) -> List[Dict[str, str]]:
    if not isinstance(raw_criteria, list) or len(raw_criteria) < 1 or len(raw_criteria) > 15:
        raise ValueError("Interview rubric must contain between 1 and 15 criteria.")
    cleaned: List[Dict[str, str]] = []
    seen_ids = set()
    import re
    for idx, item in enumerate(raw_criteria, start=1):
        if not isinstance(item, dict):
            raise ValueError("Each rubric criterion must be an object with id and label.")
        label = str(item.get("label") or "").strip()
        if not label:
            raise ValueError(f"Criterion #{idx} label cannot be empty.")
        raw_id = str(item.get("id") or "").strip()
        slug = re.sub(r"[^a-z0-9_]+", "_", (raw_id or label).lower()).strip("_") or f"criterion_{idx}"
        if slug in seen_ids:
            slug = f"{slug}_{idx}"
        seen_ids.add(slug)
        cleaned.append(
            {
                "id": slug[:64],
                "label": label[:120],
                "description": str(item.get("description") or "").strip()[:300],
            }
        )
    return cleaned


async def get_interview_rubric_config(db: AsyncSession) -> Dict[str, Any]:
    cfg = await SystemConfigRepository.get_config_by_key(db, INTERVIEW_RUBRIC_CONFIG_KEY)
    criteria = [dict(c) for c in DEFAULT_INTERVIEW_RUBRIC_CRITERIA]
    if cfg and cfg.value:
        try:
            loaded = json.loads(cfg.value)
            if isinstance(loaded, list) and loaded:
                criteria = validate_interview_rubric_criteria(loaded)
        except Exception as exc:
            logger.warning("Failed loading custom interview rubric criteria: %s", exc)
    return {
        "criteria": criteria,
        "scale_min": 1,
        "scale_max": 5,
    }


async def update_interview_rubric_config(
    db: AsyncSession,
    criteria: List[Dict[str, Any]],
    user_id: Optional[int] = None,
) -> Dict[str, Any]:
    validated = validate_interview_rubric_criteria(criteria)
    await update_config(
        db=db,
        key=INTERVIEW_RUBRIC_CONFIG_KEY,
        value=json.dumps(validated),
        category="interview_rubric",
        description="1-5 interview scoring rubric criteria for Initial and Final interviews",
        user_id=user_id,
    )
    return {
        "criteria": validated,
        "scale_min": 1,
        "scale_max": 5,
    }


async def reset_interview_rubric_config(
    db: AsyncSession, user_id: Optional[int] = None
) -> Dict[str, Any]:
    await SystemConfigRepository.delete_config(db, INTERVIEW_RUBRIC_CONFIG_KEY)
    return {
        "criteria": [dict(c) for c in DEFAULT_INTERVIEW_RUBRIC_CRITERIA],
        "scale_min": 1,
        "scale_max": 5,
    }


async def get_final_performance_config(db: AsyncSession) -> Dict[str, Any]:
    w_cfg = await SystemConfigRepository.get_config_by_key(db, FINAL_PERFORMANCE_WEIGHTS_KEY)
    p_cfg = await SystemConfigRepository.get_config_by_key(db, FINAL_PERFORMANCE_POLICY_KEY)

    weights = dict(DEFAULT_FINAL_PERFORMANCE_WEIGHTS)
    if w_cfg and w_cfg.value:
        try:
            loaded = json.loads(w_cfg.value)
            weights = validate_final_performance_weights(loaded)
        except Exception as exc:
            logger.warning("Failed loading final performance weights: %s", exc)

    policy = DEFAULT_MISSING_COMPONENT_POLICY
    if p_cfg and p_cfg.value:
        cand_pol = str(p_cfg.value).strip()
        if cand_pol in ALLOWED_MISSING_COMPONENT_POLICIES:
            policy = cand_pol

    return {
        "weights": weights,
        "missing_component_policy": policy,
    }


async def update_final_performance_config(
    db: AsyncSession,
    *,
    weights: Optional[Dict[str, Any]] = None,
    missing_component_policy: Optional[str] = None,
    user_id: Optional[int] = None,
) -> Dict[str, Any]:
    if weights is not None:
        validated_w = validate_final_performance_weights(weights)
        await update_config(
            db=db,
            key=FINAL_PERFORMANCE_WEIGHTS_KEY,
            value=json.dumps(validated_w),
            category="final_performance",
            description="Global default Final Performance Score weights (Job Match / Assessment / Initial Interview / Final Interview = 100%)",
            user_id=user_id,
        )
    if missing_component_policy is not None:
        pol = str(missing_component_policy).strip()
        if pol not in ALLOWED_MISSING_COMPONENT_POLICIES:
            raise ValueError(
                f"missing_component_policy must be one of {sorted(ALLOWED_MISSING_COMPONENT_POLICIES)}."
            )
        await update_config(
            db=db,
            key=FINAL_PERFORMANCE_POLICY_KEY,
            value=pol,
            category="final_performance",
            description="Missing / incomplete component behavior for Final Performance Score",
            user_id=user_id,
        )
    return await get_final_performance_config(db)


import sys
system_config_service = sys.modules[__name__]
config_service = sys.modules[__name__]
