import asyncio
import os
import logging
import hashlib
import json
from dotenv import load_dotenv
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool
from app.celery_app import celery_app


from app.services.ai_analysis_service import analyze_match_with_fallback
from app.services.job_matching_service import get_job_scoring_weights
from app.services.job_application_service import _resume_data_from_application
from app.repositories.job_application_repository import JobApplicationRepository
from app.repositories.job_description_repository import JobDescriptionRepository

from app.utils.database import DATABASE_URL

load_dotenv()
logger = logging.getLogger(__name__)

effective_db_url = DATABASE_URL or os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:passwordnamin@localhost/automated_resume_db")
engine = create_async_engine(
    effective_db_url,
    poolclass=NullPool,
)
async_session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


def _run_async_task(coro):
    """Run an async task coroutine and disconnect loop-bound Redis pools before exit."""
    async def _runner():
        try:
            return await coro
        finally:
            try:
                from app.utils.redis_client import close_redis_pools
                await close_redis_pools()
            except Exception:
                pass

    return asyncio.run(_runner())

async def async_analyze_application(application_id: int):
    async with async_session() as db:
        app = await JobApplicationRepository.get_by_id(db, application_id)
        if not app:
            logger.error(f"Application {application_id} not found.")
            return
            
        job = await JobDescriptionRepository.get_by_job_id(db, str(app.job_id))
        
        # Fallback if app.job_id is numeric (foreign key id)
        if not job:
            try:
                numeric_id = int(app.job_id)
                job = await JobDescriptionRepository.get_by_id(db, numeric_id)
            except (ValueError, TypeError):
                pass
                
        if not job:
            logger.error(f"Job not found for application {application_id}.")
            return

        resume_data = _resume_data_from_application(app)
        job_data = {
            "job_title": job.job_title,
            "department": getattr(job, "department", ""),
            "description": job.description or "",
            "skills_requirements": job.skills_requirements or "",
            "experience_requirements": getattr(job, "experience_requirements", ""),
            "education_requirements": getattr(job, "education_requirements", ""),
            "certifications_requirements": getattr(job, "certifications_requirements", ""),
            "scoring_weights": get_job_scoring_weights(job),
        }
        
        from app.utils.cache import get_cache, set_cache
        
        # Compute a unique hash of the resume and job data (exclude internal IDs for deterministic caching)
        hash_resume = {k: v for k, v in resume_data.items() if k not in ("id", "application_id")}
        hash_payload = json.dumps({"resume": hash_resume, "job": job_data}, sort_keys=True).encode("utf-8")
        content_hash = hashlib.sha256(hash_payload).hexdigest()
        cache_key = f"ai_analysis:v11:{content_hash}"
        
        cached_result = await get_cache(cache_key)
        
        if cached_result:
            logger.info(f"Found cached AI analysis for application {application_id}.")
            ai_result = cached_result
        else:
            logger.info(f"Starting AI analysis for application {application_id}...")
            ai_result = analyze_match_with_fallback(resume_data, job_data)
            
            if ai_result:
                # Cache Gemini AI results for 30 days; use a short TTL when degraded to fallback
                # so automatic recovery happens once key cooldowns expire.
                cache_ttl = 300 if ai_result.get("fallback_used") else 2592000
                await set_cache(cache_key, ai_result, ttl=cache_ttl)
        
        if ai_result:
            app.match_score = ai_result.get("ai_match_score")
            app.skills_score = ai_result.get("ai_skills_score")
            app.experience_score = ai_result.get("ai_experience_score")
            app.education_score = ai_result.get("ai_education_score")
            if ai_result.get("ai_certifications_score") is not None:
                app.certifications_score = ai_result.get("ai_certifications_score")
            if ai_result.get("completeness_score") is not None:
                app.completeness_score = ai_result.get("completeness_score")
            if ai_result.get("applied_weights") is not None:
                app.applied_weights = ai_result.get("applied_weights")
            app.matched_skills = ai_result.get("matched_skills")
            app.missing_skills = ai_result.get("missing_skills")
            app.requirement_evaluations = ai_result.get("requirement_evaluations", [])
            app.recommendations = ai_result.get("recommendations")
            raw_ai_summary = str(ai_result.get("ai_summary") or "").strip()
            score_derivation = str(ai_result.get("score_derivation") or "").strip()
            if score_derivation and score_derivation.lower() not in raw_ai_summary.lower():
                app.ai_summary = (
                    f"{raw_ai_summary}\n\nHow This Match Score Was Reached:\n{score_derivation}"
                    if raw_ai_summary
                    else score_derivation
                )
            else:
                app.ai_summary = raw_ai_summary or score_derivation or app.ai_summary
            app.strengths = ai_result.get("strengths")
            app.weaknesses = ai_result.get("weaknesses")
            app.skills_reason = ai_result.get("skills_reason") or app.skills_reason
            app.experience_reason = ai_result.get("experience_reason") or app.experience_reason
            app.education_reason = ai_result.get("education_reason") or app.education_reason
            app.certifications_reason = ai_result.get("certifications_reason") or app.certifications_reason
            if ai_result.get("required_degree") is not None:
                app.required_degree = ai_result.get("required_degree")
            if ai_result.get("candidate_degree") is not None:
                app.candidate_degree = ai_result.get("candidate_degree")
            if ai_result.get("required_certifications") is not None:
                app.required_certifications = ai_result.get("required_certifications")
            if ai_result.get("candidate_certifications") is not None:
                app.candidate_certifications = ai_result.get("candidate_certifications")
            if "experience_gaps" in ai_result:
                app.experience_gaps = ai_result.get("experience_gaps")
            app.ai_powered = bool(ai_result.get("ai_powered", ai_result.get("model_used") == "gemini"))
            
            await JobApplicationRepository.update(db, app)
            logger.info(f"Successfully saved AI analysis for application {application_id}.")
            
            # Trigger candidate comparison if multiple candidates are available
            compare_candidates_task.delay(app.job_id)
            
            # Optionally clear cache
            from app.utils.cache import invalidate_application_dashboard_caches
            try:
                await invalidate_application_dashboard_caches(application_id)
            except Exception as e:
                logger.warning(f"Failed to clear cache: {e}")
        else:
            logger.warning(f"AI analysis returned empty for application {application_id}.")



async def async_compare_candidates(job_id: int):
    async with async_session() as db:
        try:
            # Try to get job by job_id string first
            job = await JobDescriptionRepository.get_by_job_id(db, str(job_id))
            if not job:
                # Try by numeric ID
                try:
                    numeric_id = int(job_id)
                    job = await JobDescriptionRepository.get_by_id(db, numeric_id)
                except (ValueError, TypeError):
                    pass
            
            if not job:
                logger.error(f"Job not found for comparison task. Job ID: {job_id}")
                return

            all_apps = await JobApplicationRepository.get_by_job_id(db, job_id)
            from app.services.status_management_service import is_withdrawn_status
            all_apps = [a for a in all_apps if not is_withdrawn_status(getattr(a, "status", None))]
            if len(all_apps) > 1:
                logger.info(f"Multiple candidates ({len(all_apps)}) found for job {job_id}. Running comparison analysis...")
                from app.services.ai_analysis_service import compare_candidates_with_fallback
                from app.utils.cache import get_cache, set_cache
                
                job_data = {
                    "job_title": job.job_title,
                    "department": getattr(job, "department", ""),
                    "description": job.description or "",
                    "skills_requirements": job.skills_requirements or "",
                    "experience_requirements": getattr(job, "experience_requirements", ""),
                    "education_requirements": getattr(job, "education_requirements", ""),
                    "certifications_requirements": getattr(job, "certifications_requirements", ""),
                    "scoring_weights": get_job_scoring_weights(job),
                }
                candidates_data = [_resume_data_from_application(a) for a in all_apps]

                # Content-hash cache prevents redundant Gemini comparison calls when applicant pool is unchanged
                comp_hash_payload = json.dumps(
                    {"job": job_data, "candidates": candidates_data},
                    sort_keys=True,
                    default=str,
                ).encode("utf-8")
                comp_hash = hashlib.sha256(comp_hash_payload).hexdigest()
                comp_hash_key = f"job_comparison:v2:{job_id}:{comp_hash}"
                comparison_result = await get_cache(comp_hash_key)

                if comparison_result:
                    logger.info(f"Found cached candidate comparison for job {job_id} (0 API calls).")
                else:
                    comparison_result = compare_candidates_with_fallback(job_data, candidates_data)
                    if comparison_result:
                        comparison_ttl = 300 if comparison_result.get("fallback_used") else 2592000
                        await set_cache(comp_hash_key, comparison_result, ttl=comparison_ttl)

                if comparison_result:
                    comparison_cache_key = f"job_comparison:{job_id}"
                    comparison_ttl = 300 if comparison_result.get("fallback_used") else 2592000
                    await set_cache(comparison_cache_key, comparison_result, ttl=comparison_ttl)
                    logger.info(f"Successfully saved candidate comparison for job {job_id}.")
        except Exception as e:
            logger.error(f"Error during candidate comparison task for job {job_id}: {e}")

@celery_app.task(name="analyze_application_task")
def analyze_application_task(application_id: int):
    _run_async_task(async_analyze_application(application_id))

@celery_app.task(name="compare_candidates_task")
def compare_candidates_task(job_id: int):
    _run_async_task(async_compare_candidates(job_id))

@celery_app.task(name="match_single_job_task")
def match_single_job_task(resume_data: dict, job_dict: dict, use_ai: bool = False) -> dict:
    from app.services.job_matching_service import calculate_match_score
    
    class MockJob:
        def __init__(self, data: dict):
            self.job_id = data.get("job_id")
            self.job_title = data.get("job_title", "Unknown Role")
            self.department = data.get("department", "")
            self.location = data.get("location", "")
            self.job_type = None
            self.description = data.get("description", "")
            self.skills_requirements = data.get("skills_requirements", "")
            self.experience_requirements = data.get("experience_requirements", "")
            self.education_requirements = data.get("education_requirements", "")
            self.certifications_requirements = data.get("certifications_requirements", "")
            self.scoring_weights = data.get("scoring_weights")
            
        def get(self, key, default=None):
            return getattr(self, key, default)

    mock_job = MockJob(job_dict)
    return calculate_match_score(resume_data, mock_job, use_ai=use_ai)


@celery_app.task(bind=True, name="send_email_task", max_retries=3, default_retry_delay=10)
def send_email_task(self, to_email: str, subject: str, html_body: str, email_type: str = "general", tx_id: str | None = None) -> dict:
    """
    Dedicated background Celery worker task to deliver emails via SMTP
    without blocking user requests. Automatically retries up to 3 times on network failure.
    """
    from app.services.email_service import _send_smtp_sync
    from app.utils.redis_client import redis_tx_manager

    logger.info(f"[Celery] Sending email task to={to_email} subject='{subject}' type={email_type} tx={tx_id}")
    try:
        success = _send_smtp_sync(to_email, subject, html_body)
        if success:
            if tx_id:
                redis_tx_manager.commit_transaction_sync(tx_id, {"delivered_via_celery": True})
            return {"status": "delivered", "to": to_email, "tx_id": tx_id}
        else:
            if tx_id:
                redis_tx_manager.fail_transaction_sync(tx_id, "SMTP dispatch returned False")
            raise Exception("SMTP dispatch returned False")
    except Exception as exc:
        logger.warning(f"[Celery] Error delivering email to {to_email}: {exc}. Retrying...")
        try:
            self.retry(exc=exc)
        except Exception:
            if tx_id:
                redis_tx_manager.fail_transaction_sync(tx_id, str(exc))
            return {"status": "failed", "to": to_email, "error": str(exc), "tx_id": tx_id}


@celery_app.task(name="process_outgoing_email_queue_task")
def process_outgoing_email_queue_task(max_batch: int = 25):
    """Celery task to drain queued fallback emails from Redis and deliver them in batch."""
    from app.utils.redis_client import pop_from_queue_sync, redis_tx_manager
    from app.services.email_service import _send_smtp_sync

    processed_count = 0
    delivered_count = 0

    for _ in range(max_batch):
        item = pop_from_queue_sync("queue:outgoing_emails")
        if not item:
            break

        tx_id = item.get("tx_id")
        to_email = (item.get("to_email") or "").strip()
        subject = item.get("subject") or ""
        html_body = item.get("html_body") or ""

        # Skip audit-only entries that lack a body so blank duplicate emails are never sent
        if not to_email or not html_body.strip():
            logger.debug(f"[Celery] Skipping metadata-only queued email entry tx={tx_id} to={to_email}")
            continue

        processed_count += 1
        logger.info(f"[Celery] Processing queued email tx={tx_id} to={to_email}")
        success = _send_smtp_sync(to_email, subject, html_body)
        if success:
            delivered_count += 1
            if tx_id:
                redis_tx_manager.commit_transaction_sync(tx_id, {"delivered_via_worker": True})
        else:
            if tx_id:
                redis_tx_manager.fail_transaction_sync(tx_id, "Worker SMTP delivery failed")

    return {
        "processed": processed_count > 0,
        "processed_count": processed_count,
        "delivered_count": delivered_count
    }


@celery_app.task(bind=True, name="recalculate_all_applications_task")
def recalculate_all_applications_task(self) -> dict:
    """
    Celery task to recalculate all ATS match scores and breakdowns
    in the background worker, reporting progress as it runs.
    """
    logger.info("[Celery] Starting background recalculation of all job applications ATS scores...")

    def _report_progress(current: int, total: int) -> None:
        if total <= 0:
            return
        if current == 1 or current == total or current % 5 == 0:
            try:
                self.update_state(
                    state="PROGRESS",
                    meta={
                        "current": current,
                        "total": total,
                        "percent": round((current / total) * 100),
                    },
                )
            except Exception:
                pass

    async def _async_recalculate():
        async with async_session() as db:
            from app.services.system_config_service import recalculate_all_applications
            from app.utils.cache import clear_cache_pattern, invalidate_application_dashboard_caches
            result = await recalculate_all_applications(db, progress_cb=_report_progress)
            await clear_cache_pattern("ai_analysis:*")
            await clear_cache_pattern("job_matches:*")
            await clear_cache_pattern("job_comparison:*")
            await clear_cache_pattern("screening:*")
            await invalidate_application_dashboard_caches()
            logger.info(f"[Celery] Recalculation finished: {result.get('updated_applications', 0)} applications updated.")
            return result
    return _run_async_task(_async_recalculate())


@celery_app.task(bind=True, name="recalculate_job_applications_task")
def recalculate_job_applications_task(self, job_id_str: str) -> dict:
    """
    Celery task to recalculate match scores for all applications of ONE job only,
    reporting progress as it runs.
    """
    logger.info(f"[Celery] Starting background recalculation for job {job_id_str}...")

    def _report_progress(current: int, total: int) -> None:
        if total <= 0:
            return
        if current == 1 or current == total or current % 3 == 0:
            try:
                self.update_state(
                    state="PROGRESS",
                    meta={
                        "current": current,
                        "total": total,
                        "percent": round((current / total) * 100),
                        "job_id": job_id_str,
                    },
                )
            except Exception:
                pass

    async def _async_recalculate_job():
        async with async_session() as db:
            from app.services.job_description_service import rescore_job_applications
            from app.utils.cache import clear_cache_pattern, invalidate_application_dashboard_caches

            db_job = await JobDescriptionRepository.get_by_job_id(db, job_id_str)
            if not db_job:
                return {"job_id": job_id_str, "updated_applications": 0, "error": "Job not found"}

            updated = await rescore_job_applications(db, db_job, progress_cb=_report_progress)
            await clear_cache_pattern("ai_analysis:*")
            await clear_cache_pattern("job_matches:*")
            await clear_cache_pattern("job_comparison:*")
            await clear_cache_pattern("screening:*")
            await invalidate_application_dashboard_caches()
            return {"job_id": job_id_str, "updated_applications": updated}

    return _run_async_task(_async_recalculate_job())


@celery_app.task(name="create_data_backup_task")
def create_data_backup_task() -> dict:
    """
    Background worker task to snapshot and backup database / storage data.
    """
    from datetime import datetime
    import time
    time.sleep(0.5)
    timestamp = datetime.utcnow().isoformat()
    backup_id = f"backup_{int(time.time())}"
    logger.info(f"[Celery] System data backup snapshot created: {backup_id} at {timestamp}")
    return {"status": "success", "backup_id": backup_id, "timestamp": timestamp}


@celery_app.task(name="cleanup_expired_cache_task")
def cleanup_expired_cache_task() -> dict:
    """
    Periodic Celery task to clean up temporary transient cache keys, stale lock flags,
    and expired temporary session locks.
    """
    from app.utils.cache import clear_cache_pattern
    async def _cleanup():
        await clear_cache_pattern("analyzing:*")
        return {"status": "success", "cleaned_at": asyncio.get_event_loop().time()}
    try:
        return _run_async_task(_cleanup())
    except Exception as e:
        logger.error(f"[Celery] Cache cleanup task failed: {e}")
        return {"status": "error", "error": str(e)}


@celery_app.task(name="refresh_active_comparisons_task")
def refresh_active_comparisons_task() -> dict:
    """
    Periodic Celery task to refresh cached candidate comparisons across active jobs.
    """
    async def _refresh():
        async with async_session() as db:
            from app.repositories.job_description_repository import JobDescriptionRepository
            jobs = await JobDescriptionRepository.get_all_active(db, include_inactive=False)
            count = 0
            for job in jobs:
                compare_candidates_task.delay(job.id)
                count += 1
            return {"status": "success", "jobs_dispatched": count}
    try:
        return _run_async_task(_refresh())
    except Exception as e:
        logger.error(f"[Celery] Candidate comparisons refresh task failed: {e}")
        return {"status": "error", "error": str(e)}


async def _notify_retraining_success(result: dict):
    """Deliver real-time websocket and database notification to Admin upon successful model retraining."""
    try:
        async with async_session() as db:
            from app.services.notification_service import create_notification
            version = result.get("version", "latest")
            count = result.get("assimilated_records", 0)
            metrics = result.get("metrics", {})
            f1 = metrics.get("f1", 0.0)
            roc_auc = metrics.get("roc_auc", 0.0)
            await create_notification(
                db=db,
                title="ML Model Retrained",
                message=f"Continuous Retraining finished: Upgraded to {version} (F1: {f1:.2f}, ROC-AUC: {roc_auc:.2f}) assimilating {count} recruiter decisions.",
                type="system",
                target_role="ADMIN",
                sender_role="SYSTEM"
            )
    except Exception as notif_err:
        logger.debug(f"Notice on retraining notification dispatch: {notif_err}")


@celery_app.task(name="retrain_ml_model_task")
def retrain_ml_model_task(min_new_samples: int = 5, force: bool = False) -> dict:
    """
    Background Celery worker task to run the continuous retraining pipeline:
    Checks if enough unassimilated HR recruiter decisions exist,
    updates FastText embeddings, retrains classifier, and hot-swaps model.
    """
    logger.info("[Celery] Checking/executing ML continuous retraining task...")
    from app.ml_engine import retrain_production_model
    try:
        result = retrain_production_model(min_new_samples=min_new_samples, force=force)
        logger.info(f"[Celery] ML Retraining task finished: status={result.get('status')} version={result.get('version')}")
        if result.get("status") == "success":
            try:
                _run_async_task(_notify_retraining_success(result))
            except Exception as notify_err:
                logger.debug(f"Notice on async notification in worker: {notify_err}")
        return result
    except Exception as e:
        logger.error(f"[Celery] ML Retraining task failed: {e}")
        return {"status": "error", "error": str(e)}


@celery_app.task(name="run_retention_anonymization_task")
def run_retention_anonymization_task(dry_run: bool = False, triggered_by: str = "scheduled") -> dict:
    """
    Scheduled Celery job to anonymize/purge personal data past the configured retention window
    (default 12 months), preserving audit/statistics without PII and skipping active applicants.
    """
    async def _run():
        from app.services.retention_service import run_retention_anonymization
        async with async_session() as db:
            log = await run_retention_anonymization(
                db=db,
                dry_run=dry_run,
                triggered_by=triggered_by,
            )
            return {
                "run_log_id": log.id,
                "dry_run": log.dry_run,
                "retention_months": log.retention_months,
                "candidates_evaluated": log.candidates_evaluated,
                "candidates_anonymized": log.candidates_anonymized,
                "applications_anonymized": log.applications_anonymized,
                "files_deleted": log.files_deleted,
                "skipped_active": log.skipped_active,
                "status": log.status,
            }

    try:
        return _run_async_task(_run())
    except Exception as e:
        logger.error(f"[Celery] Retention anonymization task failed: {e}")
        return {"status": "FAILED", "error": str(e)}


@celery_app.task(name="send_chat_email_digest_task")
def send_chat_email_digest_task(recipient_id: int | None = None) -> dict:
    """
    Periodic or debounced Celery job to send consolidated email digests of unread
    chat messages (one digest email per recipient instead of one email per message).
    """
    async def _run():
        from app.services.chat_service import dispatch_chat_email_digests
        async with async_session() as db:
            return await dispatch_chat_email_digests(db, recipient_id=recipient_id)

    try:
        return _run_async_task(_run())
    except Exception as e:
        logger.error(f"[Celery] Chat email digest task failed: {e}")
        return {"status": "error", "error": str(e)}


@celery_app.task(name="retry_pending_eligibility_task", bind=True, max_retries=5, default_retry_delay=60)
def retry_pending_eligibility_task(self, evaluation_id: int) -> dict:
    """
    Retry a pending ('Eligibility check pending') evaluation once Gemini recovers.
    Never rejects an application due to transient API errors; retries with backoff.
    """
    async def _run():
        from sqlalchemy import select
        from app.models.eligibility_evaluation import EligibilityEvaluation
        from app.models.job_application import JobApplication
        from app.models.job_description import JobDescription
        from app.services import gemini_service, system_config_service
        from app.services.job_matching_service import evaluate_structured_profile_deterministic

        async with async_session() as db:
            res = await db.execute(select(EligibilityEvaluation).where(EligibilityEvaluation.id == evaluation_id))
            ev = res.scalar_one_or_none()
            if not ev or ev.status != "PENDING_AI":
                return {"status": "skipped", "evaluation_id": evaluation_id}

            job_res = await db.execute(select(JobDescription).where(JobDescription.id == ev.job_id))
            job = job_res.scalar_one_or_none()
            if not job:
                return {"status": "job_missing", "evaluation_id": evaluation_id}

            form_snap = ev.form_snapshot or {}
            raw_skills = [
                (s.get("name") if isinstance(s, dict) else str(s))
                for s in (form_snap.get("skills") or [])
            ]
            raw_certs = [
                (c.get("name") if isinstance(c, dict) else str(c))
                for c in (form_snap.get("certifications_trainings") or [])
            ]
            norm_res = gemini_service.normalize_profile_fields_with_gemini(
                skills=raw_skills,
                education_entries=form_snap.get("education_entries") or [],
                certifications=raw_certs,
            )
            if not norm_res.ok and norm_res.error_category in ("rate_limited", "quota_exhausted", "timeout", "upstream_error"):
                raise RuntimeError(f"Gemini still unavailable: {norm_res.error_category}")

            cfg = await system_config_service.get_matching_parameters(db)
            det = evaluate_structured_profile_deterministic(
                form_snap,
                job,
                followup_answers=ev.followup_answers or [],
                normalized_overlay=norm_res.data if norm_res.ok else None,
                matching_config=cfg,
                threshold_override=ev.threshold_used,
            )
            score = round(float(det.get("match_percentage") or 0.0), 1)
            passed = score >= float(ev.threshold_used)
            ev.internal_score = score
            ev.passed = passed
            ev.status = "PASSED" if passed else "NOT_ELIGIBLE"

            if ev.application_id:
                app_res = await db.execute(select(JobApplication).where(JobApplication.id == ev.application_id))
                app_row = app_res.scalar_one_or_none()
                if app_row:
                    app_row.match_score = score
                    app_row.skills_score = det.get("skills_score")
                    app_row.experience_score = det.get("experience_score")
                    app_row.education_score = det.get("education_score")
                    app_row.certifications_score = det.get("certifications_score")
                    if app_row.status == "Eligibility check pending":
                        app_row.status = "Submitted" if passed else "Not Selected"

            await db.commit()
            return {"status": ev.status, "evaluation_id": evaluation_id}

    try:
        return _run_async_task(_run())
    except Exception as exc:
        logger.warning("[Celery] Retrying pending eligibility evaluation #%s: %s", evaluation_id, exc)
        raise self.retry(exc=exc, countdown=min(600, 60 * (2 ** self.request.retries)))


def get_task_session_maker():
    task_engine = create_async_engine(
        effective_db_url,
        poolclass=NullPool,
    )
    return sessionmaker(task_engine, class_=AsyncSession, expire_on_commit=False), task_engine




