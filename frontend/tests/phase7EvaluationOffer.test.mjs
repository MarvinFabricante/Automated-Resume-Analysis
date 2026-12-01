import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_FINAL_PERFORMANCE_WEIGHTS,
  validateFinalPerformanceWeights,
  computeRubricScore100,
  computeFinalPerformanceBreakdownClient,
  sanitizeOfferForApplicantView,
} from '../src/utils/phase7Helpers.js';

test('validateFinalPerformanceWeights accepts 25/35/10/30 = 100 and rejects unbalanced sums', () => {
  assert.deepEqual(validateFinalPerformanceWeights(DEFAULT_FINAL_PERFORMANCE_WEIGHTS), {
    valid: true,
    sum: 100,
    error: null,
  });

  const bad = validateFinalPerformanceWeights({
    job_match: 25,
    assessment: 35,
    initial_interview: 10,
    final_interview: 20,
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.sum, 90);
});

test('computeRubricScore100 converts 1-5 ratings to 0-100 cleanly', () => {
  assert.equal(computeRubricScore100([5, 5, 5, 5, 5]), 100);
  assert.equal(computeRubricScore100([4, 4, 4, 4, 4]), 80);
  assert.equal(computeRubricScore100([3.5, 3.5, 3.5, 3.5, 3.5]), 70);
  assert.equal(computeRubricScore100([4.25, 4.25, 4.25, 4.25, 4.25]), 85);
});

test('computeFinalPerformanceBreakdownClient matches exact 84.0 hand-computed check and missing component policies', () => {
  const full = computeFinalPerformanceBreakdownClient({
    configuredWeights: { job_match: 25, assessment: 35, initial_interview: 10, final_interview: 30 },
    jobHasAssessment: true,
    jobMatchScore: 80,
    assessmentScore: 90,
    initialInterviewScore: 70,
    finalInterviewScore: 85,
  });
  assert.equal(full.status, 'Complete');
  assert.equal(full.final_score, 84);

  const pending = computeFinalPerformanceBreakdownClient({
    configuredWeights: { job_match: 25, assessment: 35, initial_interview: 10, final_interview: 30 },
    jobHasAssessment: true,
    jobMatchScore: 80,
    assessmentScore: 90,
    initialInterviewScore: 70,
    finalInterviewScore: null,
  });
  assert.equal(pending.status, 'Pending');
  assert.equal(pending.final_score, null);
  assert.equal(pending.partial_score, 58.5);

  const noAssessment = computeFinalPerformanceBreakdownClient({
    configuredWeights: { job_match: 25, assessment: 35, initial_interview: 10, final_interview: 30 },
    jobHasAssessment: false,
    jobMatchScore: 80,
    assessmentScore: null,
    initialInterviewScore: 70,
    finalInterviewScore: 85,
  });
  assert.equal(noAssessment.status, 'Complete');
  assert.equal(noAssessment.final_score, 80.77);
  const assessRow = noAssessment.breakdown.find((r) => r.key === 'assessment');
  assert.equal(assessRow?.status_label, 'Not applicable');
});

test('sanitizeOfferForApplicantView strips any internal scores or weights', () => {
  const clean = sanitizeOfferForApplicantView({
    offer_id: 9,
    application_id: 44,
    job_id: 5,
    position_title: 'QA Engineer',
    salary: '₱45,000 / month',
    start_date: '2027-01-10',
    status: 'Offer Sent',
    final_score: 91.2,
    weights_used: { job_match: 25 },
  });
  assert.ok(clean);
  assert.equal(clean.status, 'Offer Sent');
  assert.equal('final_score' in clean, false);
  assert.equal('weights_used' in clean, false);
});
