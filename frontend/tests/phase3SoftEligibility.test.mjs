import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BELOW_MINIMUM_HR_FLAG,
  NEUTRAL_BELOW_MINIMUM_MESSAGE,
  SUBMIT_ANYWAY_CONFIRMATION_TEXT,
  areAllFollowupsAnswered,
  buildApplicationSubmitPayload,
  buildFollowupAnswersPayload,
  canProceedToSubmit,
  stripApplicantPercentages,
} from '../src/utils/softEligibilityHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '../src');

test('Phase 3 constants match exact brief copy and contain zero percentages', () => {
  assert.equal(BELOW_MINIMUM_HR_FLAG, 'Below minimum – applicant chose to proceed');
  assert.equal(
    NEUTRAL_BELOW_MINIMUM_MESSAGE,
    'Your profile does not meet the minimum requirements for this position.'
  );
  assert.equal(
    SUBMIT_ANYWAY_CONFIRMATION_TEXT,
    'Your profile may not meet the minimum requirements. HR reviews every application and makes the final decision, but your application may be less likely to move forward. Do you still want to submit?'
  );
  assert.doesNotMatch(NEUTRAL_BELOW_MINIMUM_MESSAGE, /\d+\s*%/);
  assert.doesNotMatch(SUBMIT_ANYWAY_CONFIRMATION_TEXT, /\d+\s*%/);
});

test('stripApplicantPercentages removes percentages from applicant-facing text', () => {
  assert.equal(
    stripApplicantPercentages('Your profile scored 72.5% against the 80% requirement.'),
    'Your profile scored against the requirement.'
  );
  assert.equal(
    stripApplicantPercentages('Top Match (92%) for QA Engineer'),
    'Top Match for QA Engineer'
  );
});

test('areAllFollowupsAnswered requires every unconfirmed question to be answered before check', () => {
  const questions = [
    { id: 'fq_1', field: 'skills', requirement: 'AutoCAD' },
    { id: 'fq_2', field: 'certifications', requirement: 'PRC Mechanical Engineer' },
  ];
  assert.equal(areAllFollowupsAnswered([], {}), true);
  assert.equal(areAllFollowupsAnswered(questions, { fq_1: { answer: 'yes' } }), false);
  assert.equal(
    areAllFollowupsAnswered(questions, {
      fq_1: { answer: 'some', details: '1 year internship' },
      fq_2: { answer: 'no' },
    }),
    true
  );
});

test('buildFollowupAnswersPayload normalizes answers, details, and optional years', () => {
  const questions = [
    { id: 'fq_1', field: 'experience', category: 'experience', requirement: 'At least 3 years of relevant work experience' },
    { id: 'fq_2', field: 'skills', category: 'skills', requirement: 'Excel' },
  ];
  const payload = buildFollowupAnswersPayload(questions, {
    fq_1: { answer: 'YES', details: 'Plant maintenance', years: '3.5' },
    fq_2: { answer: 'some', details: 'Used Google Sheets daily', years: '' },
  });
  assert.equal(payload.length, 2);
  assert.deepEqual(payload[0], {
    id: 'fq_1',
    field: 'experience',
    category: 'experience',
    requirement: 'At least 3 years of relevant work experience',
    answer: 'yes',
    details: 'Plant maintenance',
    years: 3.5,
  });
  assert.equal(payload[1].answer, 'some');
  assert.equal(payload[1].years, null);
});

test('canProceedToSubmit enforces acknowledgement for below-threshold results', () => {
  assert.equal(canProceedToSubmit(null, null), false);
  assert.equal(
    canProceedToSubmit({ evaluation_id: 10, inputs_hash: 'abc123', passed: true }, null),
    true
  );
  assert.equal(
    canProceedToSubmit({ evaluation_id: 11, inputs_hash: 'def456', passed: false }, null),
    false
  );
  assert.equal(
    canProceedToSubmit(
      { evaluation_id: 11, inputs_hash: 'def456', passed: false },
      '2026-12-01T02:00:00Z'
    ),
    true
  );
});

test('buildApplicationSubmitPayload includes evaluation_id, inputs_hash, and structured snapshot without scores', () => {
  const profile = {
    account_email: 'applicant@example.com',
    personal_info: {
      full_name: 'Maria Clara',
      contact_email: 'applicant@example.com',
      phone: '09171234567',
      location: 'Batangas',
    },
    education_entries: [{ level: "Bachelor's Degree", degree_or_course: 'BS IE', institution: 'BSU' }],
    work_experience_entries: [{ job_title: 'QA Analyst', company: 'Ceramics Inc' }],
    skills: [{ name: 'ISO 9001' }, { name: 'Six Sigma' }],
    certifications_trainings: [{ name: 'Lean Six Sigma Yellow Belt' }],
    documents: [{ type: 'resume', filename: 'cv.pdf', url: '/uploads/resumes/cv.pdf' }],
    field_sources: { 'personal.phone': 'typed' },
  };
  const snapshot = { personal_info: profile.personal_info, skills: profile.skills };
  const body = buildApplicationSubmitPayload({
    jobId: 'JOB-101',
    profile,
    formSnapshot: snapshot,
    followupQuestions: [{ id: 'fq_1', requirement: 'SAP' }],
    followupAnswers: [{ id: 'fq_1', field: 'skills', requirement: 'SAP', answer: 'no' }],
    evaluationId: 42,
    inputsHash: 'sha256hashvalue',
  });

  assert.equal(body.job_id, 'JOB-101');
  assert.equal(body.eligibility_evaluation_id, 42);
  assert.equal(body.eligibility_inputs_hash, 'sha256hashvalue');
  assert.equal(body.form_snapshot, snapshot);
  assert.equal('match_score' in body, false);
});

test('Applicant-facing Phase 3 views do not render match percentage badges or rings', () => {
  const filesToCheck = [
    'views/candidate/SpecificJobApplyFlow.tsx',
    'views/candidate/GeneralApplicationFlow.tsx',
    'views/candidate/ApplicationTracking.tsx',
    'views/candidate/TakeAssessmentFlow.tsx',
    'views/publicPages/jobApplicationPages/JobDetailsPage.tsx',
  ];

  for (const relPath of filesToCheck) {
    const src = fs.readFileSync(path.join(SRC_DIR, relPath), 'utf8');
    assert.doesNotMatch(src, /%\s*Match\b/i, `${relPath} must not show "% Match" to applicants`);
    assert.doesNotMatch(src, /fit score of\s*\$\{/i, `${relPath} must not show numeric fit score`);
    assert.doesNotMatch(src, /Overall Match<\/span>/i, `${relPath} must not render Overall Match percentage ring`);
  }

  // Legacy inline score/blocker components stay removed in Phase 8
  assert.equal(fs.existsSync(path.join(SRC_DIR, 'components/candidate/DetailedAnalysisDrawer.tsx')), false);
  assert.equal(fs.existsSync(path.join(SRC_DIR, 'components/common/MinimumRequirementBlocker.tsx')), false);
});
