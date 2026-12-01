/**
 * Pure helper utilities for Phase 3 Specific Job Flow & Soft Eligibility Check.
 * Applicant-facing helpers strictly strip any numeric match percentages or weights.
 */

export const BELOW_MINIMUM_HR_FLAG = 'Below minimum – applicant chose to proceed';

export const NEUTRAL_BELOW_MINIMUM_MESSAGE =
  'Your profile does not meet the minimum requirements for this position.';

export const SUBMIT_ANYWAY_CONFIRMATION_TEXT =
  'Your profile may not meet the minimum requirements. HR reviews every application and makes the final decision, but your application may be less likely to move forward. Do you still want to submit?';

export function stripApplicantPercentages(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\b\d+(?:\.\d+)?\s*%/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function areAllFollowupsAnswered(questions, answersById) {
  if (!Array.isArray(questions) || questions.length === 0) return true;
  const map = answersById && typeof answersById === 'object' ? answersById : {};
  return questions.every((q) => {
    if (!q || !q.id) return true;
    const entry = map[q.id];
    const ans = entry && typeof entry.answer === 'string' ? entry.answer.trim().toLowerCase() : '';
    return ans === 'yes' || ans === 'some' || ans === 'no';
  });
}

export function buildFollowupAnswersPayload(questions, answersById) {
  if (!Array.isArray(questions)) return [];
  const map = answersById && typeof answersById === 'object' ? answersById : {};
  return questions.map((q) => {
    const entry = map[q.id] || {};
    const yearsRaw = entry.years;
    let parsedYears = null;
    if (yearsRaw !== undefined && yearsRaw !== null && String(yearsRaw).trim() !== '') {
      const n = Number(yearsRaw);
      if (!Number.isNaN(n) && n >= 0) {
        parsedYears = n;
      }
    }
    return {
      id: q.id,
      field: q.field || q.category || 'skills',
      category: q.category || q.field || 'skills',
      requirement: q.requirement || '',
      answer: String(entry.answer || '').trim().toLowerCase(),
      details: String(entry.details || '').trim(),
      years: parsedYears,
    };
  });
}

export function canProceedToSubmit(eligibilityResult, acknowledgedAt) {
  if (!eligibilityResult || !eligibilityResult.evaluation_id || !eligibilityResult.inputs_hash) {
    return false;
  }
  if (eligibilityResult.passed) {
    return true;
  }
  return Boolean(acknowledgedAt);
}

export function buildApplicationSubmitPayload({
  jobId,
  profile,
  formSnapshot,
  followupQuestions,
  followupAnswers,
  evaluationId,
  inputsHash,
}) {
  const personal = (profile && profile.personal_info) || {};
  const eduList = Array.isArray(profile && profile.education_entries) ? profile.education_entries : [];
  const workList = Array.isArray(profile && profile.work_experience_entries)
    ? profile.work_experience_entries
    : [];
  const skillsList = Array.isArray(profile && profile.skills)
    ? profile.skills
        .map((s) => (typeof s === 'string' ? s.trim() : String((s && s.name) || '').trim()))
        .filter(Boolean)
    : [];
  const certsList = Array.isArray(profile && profile.certifications_trainings)
    ? profile.certifications_trainings
        .map((c) => (typeof c === 'string' ? c.trim() : String((c && c.name) || '').trim()))
        .filter(Boolean)
    : [];
  const docs = Array.isArray(profile && profile.documents) ? profile.documents : [];
  const resumeDoc = docs.find((d) => d && d.type === 'resume' && d.url) || null;

  const primaryEdu = eduList[0] || {};
  const primaryWork = workList[0] || {};
  const contactEmail = String(personal.contact_email || (profile && profile.account_email) || '').trim();

  return {
    job_id: String(jobId),
    candidate_name: String(personal.full_name || '').trim() || 'Applicant',
    candidate_email: contactEmail,
    contact_email: contactEmail,
    phone: String(personal.phone || '').trim() || undefined,
    location: String(personal.location || personal.address || '').trim() || undefined,
    job_title: String(primaryWork.job_title || '').trim() || undefined,
    company: String(primaryWork.company || '').trim() || undefined,
    degree: String(primaryEdu.degree_or_course || primaryEdu.level || '').trim() || undefined,
    college: String(primaryEdu.institution || '').trim() || undefined,
    highest_educational_attainment: String(primaryEdu.level || primaryEdu.degree_or_course || '').trim() || undefined,
    skills: skillsList,
    certifications: certsList.length > 0 ? certsList.join(' | ') : undefined,
    resume_url: resumeDoc ? resumeDoc.url : undefined,
    form_snapshot: formSnapshot,
    field_sources: (profile && profile.field_sources) || {},
    followup_questions: Array.isArray(followupQuestions) ? followupQuestions : [],
    followup_answers: Array.isArray(followupAnswers) ? followupAnswers : [],
    clarification_responses: Array.isArray(followupAnswers) ? followupAnswers : [],
    eligibility_evaluation_id: evaluationId,
    eligibility_inputs_hash: inputsHash,
  };
}
