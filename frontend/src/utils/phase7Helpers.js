/**
 * Phase 7 Helpers:
 * - Interview rubric 1-5 -> 0-100 score conversion
 * - Final Performance Score weight validation (25/35/10/30 = 100%) & deterministic breakdown calculation
 * - Applicant-safe Job Offer sanitizer (zero scores, weights, or internal notes)
 */

export const DEFAULT_FINAL_PERFORMANCE_WEIGHTS = {
  job_match: 25,
  assessment: 35,
  initial_interview: 10,
  final_interview: 30,
};

export function validateFinalPerformanceWeights(weights) {
  if (!weights || typeof weights !== 'object') {
    return {
      valid: false,
      sum: 0,
      error: 'Final performance weights are required.',
    };
  }
  const keys = ['job_match', 'assessment', 'initial_interview', 'final_interview'];
  let sum = 0;
  for (const k of keys) {
    const val = Number(weights[k]);
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      return {
        valid: false,
        sum,
        error: `Weight for ${k.replace('_', ' ')} must be between 0 and 100.`,
      };
    }
    sum += val;
  }
  const roundedSum = Math.round(sum * 100) / 100;
  if (Math.abs(roundedSum - 100) > 0.01) {
    return {
      valid: false,
      sum: roundedSum,
      error: `Final performance weights must total exactly 100% (currently ${roundedSum}%).`,
    };
  }
  return { valid: true, sum: 100, error: null };
}

export function computeRubricScore100(ratings) {
  if (!Array.isArray(ratings) || ratings.length === 0) return 0;
  let total = 0;
  for (const r of ratings) {
    const val = Number(typeof r === 'object' && r !== null ? r.rating : r);
    if (!Number.isFinite(val) || val < 1 || val > 5) {
      throw new Error('Each interview rubric criterion must be rated between 1 and 5.');
    }
    total += val;
  }
  const pct = (total / (5 * ratings.length)) * 100;
  return Math.round(Math.max(0, Math.min(100, pct)) * 100) / 100;
}

export function computeFinalPerformanceBreakdownClient({
  configuredWeights = DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  jobHasAssessment = true,
  jobMatchScore = null,
  assessmentScore = null,
  initialInterviewScore = null,
  finalInterviewScore = null,
  missingComponentPolicy = 'renormalize_na_pending_incomplete',
} = {}) {
  const check = validateFinalPerformanceWeights(configuredWeights);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid final performance weights.');
  }

  const order = [
    ['job_match', 'Job Match'],
    ['assessment', 'Assessment'],
    ['initial_interview', 'Initial Interview'],
    ['final_interview', 'Final Interview'],
  ];

  const applicability = {
    job_match: true,
    assessment: Boolean(jobHasAssessment),
    initial_interview: true,
    final_interview: true,
  };

  const rawScores = {
    job_match: jobMatchScore !== null && jobMatchScore !== undefined ? Number(jobMatchScore) : null,
    assessment:
      assessmentScore !== null && assessmentScore !== undefined ? Number(assessmentScore) : null,
    initial_interview:
      initialInterviewScore !== null && initialInterviewScore !== undefined
        ? Number(initialInterviewScore)
        : null,
    final_interview:
      finalInterviewScore !== null && finalInterviewScore !== undefined
        ? Number(finalInterviewScore)
        : null,
  };

  const applicableKeys = order.map(([k]) => k).filter((k) => applicability[k]);
  const applicableWeightSum = applicableKeys.reduce(
    (acc, k) => acc + Number(configuredWeights[k]),
    0
  );

  const effectiveWeights = {};
  for (const [k] of order) {
    effectiveWeights[k] =
      applicability[k] && applicableWeightSum > 0
        ? (Number(configuredWeights[k]) / applicableWeightSum) * 100
        : 0;
  }

  const completedKeys = applicableKeys.filter(
    (k) => rawScores[k] !== null && Number.isFinite(rawScores[k]) && Number(configuredWeights[k]) > 0
  );
  const missingApplicableKeys = applicableKeys.filter(
    (k) => (rawScores[k] === null || !Number.isFinite(rawScores[k])) && Number(configuredWeights[k]) > 0
  );

  const activeWeights = {};
  if (missingComponentPolicy === 'renormalize_available' && completedKeys.length > 0) {
    const availSum = completedKeys.reduce((acc, k) => acc + Number(configuredWeights[k]), 0);
    for (const [k] of order) {
      activeWeights[k] =
        completedKeys.includes(k) && availSum > 0
          ? (Number(configuredWeights[k]) / availSum) * 100
          : 0;
    }
  } else {
    for (const [k] of order) {
      activeWeights[k] = effectiveWeights[k];
    }
  }

  let partialSum = 0;
  let completedWeightPct = 0;
  const breakdown = order.map(([key, label]) => {
    const cfgW = Math.round(Number(configuredWeights[key]) * 100) / 100;
    if (!applicability[key]) {
      return {
        key,
        label,
        applicable: false,
        completed: false,
        raw_score: null,
        configured_weight: cfgW,
        effective_weight: 0,
        contribution: null,
        status_label: 'Not applicable',
      };
    }
    const val = rawScores[key];
    if (val === null || !Number.isFinite(val)) {
      return {
        key,
        label,
        applicable: true,
        completed: false,
        raw_score: null,
        configured_weight: cfgW,
        effective_weight: Math.round(effectiveWeights[key] * 100) / 100,
        contribution: null,
        status_label: 'Pending',
      };
    }
    const contrib = (val * activeWeights[key]) / 100;
    partialSum += contrib;
    completedWeightPct += effectiveWeights[key];
    return {
      key,
      label,
      applicable: true,
      completed: true,
      raw_score: Math.round(val * 100) / 100,
      configured_weight: cfgW,
      effective_weight: Math.round(activeWeights[key] * 100) / 100,
      contribution: Math.round(contrib * 100) / 100,
      status_label: 'Scored',
    };
  });

  const allCompleted = missingApplicableKeys.length === 0;
  const isComplete =
    allCompleted ||
    (missingComponentPolicy === 'renormalize_available' && completedKeys.length > 0);
  const roundedSum = Math.round(Math.max(0, Math.min(100, partialSum)) * 100) / 100;

  return {
    status: isComplete ? 'Complete' : 'Pending',
    final_score: isComplete ? roundedSum : null,
    partial_score: roundedSum,
    completed_weight_pct: Math.round(Math.min(100, completedWeightPct) * 100) / 100,
    missing_component_policy: missingComponentPolicy,
    weights_used: {
      job_match: Number(configuredWeights.job_match),
      assessment: Number(configuredWeights.assessment),
      initial_interview: Number(configuredWeights.initial_interview),
      final_interview: Number(configuredWeights.final_interview),
    },
    breakdown,
  };
}

export function sanitizeOfferForApplicantView(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    offer_id: Number(raw.offer_id || raw.id || 0),
    application_id: Number(raw.application_id || 0),
    job_id: Number(raw.job_id || 0),
    job_code: String(raw.job_code || ''),
    position_title: String(raw.position_title || ''),
    salary: String(raw.salary || ''),
    start_date: String(raw.start_date || ''),
    expiry_at: raw.expiry_at || null,
    is_expired: Boolean(raw.is_expired || raw.status === 'Expired'),
    notes: String(raw.notes || ''),
    offer_file_url: raw.offer_file_url ? String(raw.offer_file_url) : null,
    status: String(raw.status || 'Offer Sent'),
    applicant_response_note: raw.applicant_response_note || null,
    sent_at: raw.sent_at || null,
    responded_at: raw.responded_at || null,
  };
}
