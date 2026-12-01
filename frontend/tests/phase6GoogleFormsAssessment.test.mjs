import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ASSESSMENT_STATUS_STEPS,
  validateGoogleFormResponderLink,
  extractGoogleFormId,
  extractPrefillEntryKey,
  computeAssessmentPercentage,
  getApplicantAssessmentCompletionLabel,
  sanitizeAssessmentForApplicantView,
} from '../src/utils/googleFormsAssessmentHelpers.js';

test('validateGoogleFormResponderLink accepts empty, docs.google.com/forms viewform, and forms.gle links', () => {
  assert.deepEqual(validateGoogleFormResponderLink(''), {
    valid: true,
    normalizedUrl: null,
    error: null,
  });

  const viewform = validateGoogleFormResponderLink(
    'https://docs.google.com/forms/d/e/1FAIpQLSeAbc123456/viewform?usp=pp_url&entry.112233=CODE'
  );
  assert.equal(viewform.valid, true);
  assert.equal(
    viewform.normalizedUrl,
    'https://docs.google.com/forms/d/e/1FAIpQLSeAbc123456/viewform?usp=pp_url&entry.112233=CODE'
  );

  const shortLink = validateGoogleFormResponderLink('forms.gle/XyZ987AbC');
  assert.equal(shortLink.valid, true);
  assert.equal(shortLink.normalizedUrl, 'https://forms.gle/XyZ987AbC');
});

test('validateGoogleFormResponderLink rejects /edit links, http://, and non-Google domains', () => {
  const editLink = validateGoogleFormResponderLink(
    'https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrStUv/edit'
  );
  assert.equal(editLink.valid, false);
  assert.match(editLink.error || '', /responder link/i);

  const insecure = validateGoogleFormResponderLink(
    'http://docs.google.com/forms/d/e/1FAIpQLSeAbc123456/viewform'
  );
  assert.equal(insecure.valid, false);

  const external = validateGoogleFormResponderLink('https://example.com/forms/d/e/123/viewform');
  assert.equal(external.valid, false);
});

test('extractGoogleFormId and extractPrefillEntryKey parse form IDs and prefill entry keys cleanly', () => {
  assert.equal(
    extractGoogleFormId('https://docs.google.com/forms/d/1RealEditFormId_1234567890/edit'),
    '1RealEditFormId_1234567890'
  );
  // Published /d/e/<PUB_ID>/viewform is NOT an edit Form ID
  assert.equal(
    extractGoogleFormId('https://docs.google.com/forms/d/e/1FAIpQLSePublishedSlug12345/viewform'),
    null
  );
  assert.equal(
    extractPrefillEntryKey(
      'https://docs.google.com/forms/d/e/1FAIpQLSePublishedSlug12345/viewform?usp=pp_url&entry.445566=MRC-00001-AA11'
    ),
    'entry.445566'
  );
});

test('computeAssessmentPercentage converts earned / max points to 0-100', () => {
  assert.equal(computeAssessmentPercentage(18, 20), 90);
  assert.equal(computeAssessmentPercentage(17, 24), 70.83);
  assert.equal(computeAssessmentPercentage(0, 20), 0);
  assert.equal(computeAssessmentPercentage(10, 0), null);
});

test('sanitizeAssessmentForApplicantView strips scores/answers and shows "Assessment completed" once submitted or scored', () => {
  assert.deepEqual(ASSESSMENT_STATUS_STEPS, ['Assigned', 'In progress', 'Submitted', 'Scored']);
  assert.equal(getApplicantAssessmentCompletionLabel('Assigned'), null);
  assert.equal(getApplicantAssessmentCompletionLabel('In progress'), null);
  assert.equal(getApplicantAssessmentCompletionLabel('Submitted'), 'Assessment completed');
  assert.equal(getApplicantAssessmentCompletionLabel('Scored'), 'Assessment completed');

  const sanitized = sanitizeAssessmentForApplicantView({
    assignment_id: 7,
    application_id: 42,
    job_id: 3,
    job_code: 'JOB-2026-01',
    job_title: 'QA Chemist',
    application_code: 'MRC-00042-AB12',
    status: 'Scored',
    assessment_score: 92.5,
    total_earned_points: 18.5,
    total_max_points: 20,
    raw_answers: [{ question_id: 'q1', answer_text: 'Secret' }],
    hr_notes: 'Confidential HR note',
    embed_url: 'https://docs.google.com/forms/d/e/slug/viewform?embedded=true',
    open_in_new_tab_url: 'https://docs.google.com/forms/d/e/slug/viewform',
  });

  assert.ok(sanitized);
  assert.equal(sanitized.status, 'Scored');
  assert.equal(sanitized.completed, true);
  assert.equal(sanitized.completed_label, 'Assessment completed');
  assert.equal('assessment_score' in sanitized, false);
  assert.equal('raw_answers' in sanitized, false);
  assert.equal('total_earned_points' in sanitized, false);
  assert.equal('hr_notes' in sanitized, false);
});
