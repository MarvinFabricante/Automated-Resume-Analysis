import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  hasAttachedResume,
  validateApplicationStep,
} from '../src/utils/applicationFormHelpers.js';
import {
  analyzeExtractedResume,
  applySelectedAutofill,
} from '../src/utils/autofillHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('validateApplicationStep blocks Step 1 without resume only when requireResumeUpload=true', () => {
  const baseProfile = {
    personal_info: {
      full_name: 'Juan Dela Cruz',
      phone: '09171234567',
      location: 'Batangas',
    },
    education_entries: [],
    work_experience_entries: [],
    skills: [],
    documents: [],
  };

  assert.equal(hasAttachedResume(baseProfile), false);
  // Not required -> Step 1 passes without resume
  assert.deepEqual(
    validateApplicationStep(baseProfile, 1, false, { requireResumeUpload: false }),
    {}
  );

  // Required -> Step 1 blocks until resume uploaded
  const requiredErrors = validateApplicationStep(baseProfile, 1, false, {
    requireResumeUpload: true,
  });
  assert.ok(requiredErrors.resume_upload);

  // Required + resume attached -> Step 1 passes
  const withResume = {
    ...baseProfile,
    documents: [{ type: 'resume', filename: 'juan_cv.pdf', url: '/uploads/resumes/juan.pdf' }],
  };
  assert.equal(hasAttachedResume(withResume), true);
  assert.deepEqual(
    validateApplicationStep(withResume, 1, false, { requireResumeUpload: true }),
    {}
  );
});

test('analyzeExtractedResume builds summary counts and already-filled count cleanly', () => {
  const curProfile = {
    personal_info: { full_name: 'Juan Dela Cruz', phone: '', location: 'Batangas' },
    education_entries: [],
    work_experience_entries: [],
    skills: [{ name: 'Manual Skill', proficiency: 'Intermediate' }],
    certifications_trainings: [],
    languages: [],
    availability: {},
  };
  const extracted = {
    personal_info: { full_name: 'Juan D.', phone: '09171112222', location: 'Manila', summary: 'Dev' },
    education_entries: [
      { level: "Bachelor's Degree", institution: 'State U' },
      { level: 'Senior High School', institution: 'Nat High' },
    ],
    work_experience_entries: [
      { job_title: 'Dev 1', company: 'A' },
      { job_title: 'Dev 2', company: 'B' },
      { job_title: 'Dev 3', company: 'C' },
    ],
    skills: [{ name: 'Python' }, { name: 'SQL' }],
    certifications_trainings: [],
    languages: [],
    availability: {},
  };

  const summary = analyzeExtractedResume(curProfile, extracted);
  assert.ok(summary.summaryText.includes('Personal details'));
  assert.ok(summary.summaryText.includes('2 education entries'));
  assert.ok(summary.summaryText.includes('3 work experiences'));
  assert.ok(summary.summaryText.includes('2 skills'));
  assert.ok(summary.totalAlreadyFilled > 0);
  assert.ok(summary.preservedNoticeText.includes('left as'));
});

test('applySelectedAutofill fills only empty fields, respects checkboxes, marks provenance, and protects contact_email', () => {
  const curProfile = {
    account_email: 'account@example.com',
    personal_info: {
      full_name: 'Maria Clara',
      contact_email: 'account@example.com',
      phone: '',
      location: 'Quezon City',
      summary: '',
    },
    education_entries: [],
    work_experience_entries: [],
    skills: [{ name: 'Existing Typed Skill', proficiency: 'Advanced' }],
    certifications_trainings: [],
    languages: [],
    availability: {},
    field_sources: { 'personal.location': 'typed', skills: 'typed' },
    uncertain_fields: [],
  };

  const extracted = {
    personal_info: {
      full_name: 'Different Extracted Name',
      contact_email: 'resume@other.com',
      phone: '09170001111',
      location: 'Davao',
      summary: 'Experienced engineer',
    },
    education_entries: [{ level: "Bachelor's Degree", institution: 'UP Diliman' }],
    work_experience_entries: [{ job_title: 'Engineer', company: 'Mariwasa' }],
    skills: [{ name: 'Python', proficiency: 'Intermediate' }],
    certifications_trainings: [{ name: 'BOSH', kind: 'training' }],
  };

  // Partial selection: only 'personal' and 'experience' checked (skip 'education' and 'certifications')
  const { profile: updated, filledCount, skippedCount } = applySelectedAutofill(
    curProfile,
    extracted,
    ['personal', 'experience'],
    { allowContactEmail: false }
  );

  assert.ok(filledCount > 0);
  assert.ok(skippedCount >= 2); // full_name and location already filled
  // Already-typed values preserved
  assert.equal(updated.personal_info.full_name, 'Maria Clara');
  assert.equal(updated.personal_info.location, 'Quezon City');
  assert.equal(updated.personal_info.contact_email, 'account@example.com');
  assert.deepEqual(updated.skills, [{ name: 'Existing Typed Skill', proficiency: 'Advanced' }]);
  // Selected empty fields filled and marked filled_from_resume
  assert.equal(updated.personal_info.phone, '09170001111');
  assert.equal(updated.personal_info.summary, 'Experienced engineer');
  assert.equal(updated.field_sources['personal.phone'], 'filled_from_resume');
  assert.equal(updated.work_experience_entries.length, 1);
  assert.equal(updated.field_sources.work_experience_entries, 'filled_from_resume');
  // Unchecked sections stayed empty!
  assert.equal(updated.education_entries.length, 0);
  assert.equal(updated.certifications_trainings.length, 0);
});

test('no optional wording remains on resume upload UI and no Gemini labels appear in AutofillConfirmModal', () => {
  const wizardSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/application/ApplicationFormWizard.tsx'),
    'utf8'
  );
  const modalSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/application/AutofillConfirmModal.tsx'),
    'utf8'
  );
  const reminderSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/application/ReminderModal.tsx'),
    'utf8'
  );
  const tipsSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/utils/resumeTipsConfig.ts'),
    'utf8'
  );
  const profileFormSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/views/candidate/CandidateProfileForm.tsx'),
    'utf8'
  );

  const viewJobSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/components/modals/hr/ViewJobDetailsModal.tsx'),
    'utf8'
  );

  assert.equal(/upload resume \(optional\)/i.test(wizardSrc), false);
  assert.equal(/uploading a resume is optional/i.test(reminderSrc), false);
  assert.equal(/uploading a resume is optional/i.test(tipsSrc), false);
  assert.equal(/upload a resume optionally/i.test(profileFormSrc), false);
  assert.equal(/gemini/i.test(modalSrc), false);

  // HR job summary uses "Not required" (never "Optional") next to Resume/CV upload
  assert.ok(viewJobSrc.includes("'Required' : 'Not required'"));
  // Applicant upload uses exact non-required helper text and conditional * Required legend
  assert.ok(wizardSrc.includes('Upload your resume to help fill in this form'));
  assert.ok(wizardSrc.includes('{requireResumeUpload && ('));
  // AutofillConfirmModal uses exact brief prompt, button copy, Escape -> onDecline, and stable picker state
  assert.ok(modalSrc.includes('We found information in your resume that we can use to fill in parts of this form.'));
  assert.ok(modalSrc.includes('Fill in my form'));
  assert.ok(modalSrc.includes('Choose what to fill'));
  assert.ok(modalSrc.includes("Don&apos;t fill in"));
  assert.ok(modalSrc.includes('wasOpenRef'));
});

test('applySelectedAutofill replaces untyped Google account full_name default with resume extracted full_name', () => {
  const googlePrefilledProfile = {
    account_email: 'marvin@gmail.com',
    account_fullname: 'Marvin Fabricante',
    account_prefilled_fields: ['personal.full_name'],
    personal_info: {
      full_name: 'Marvin Fabricante',
      contact_email: 'marvin@gmail.com',
      phone: '',
      location: '',
    },
    education_entries: [],
    work_experience_entries: [],
    skills: [],
    certifications_trainings: [],
    languages: [],
    availability: {},
    field_sources: {},
    uncertain_fields: [],
  };
  const extracted = {
    personal_info: {
      full_name: 'Marvin Angeles Fabricante',
      phone: '09171234567',
      location: 'Sto. Tomas, Batangas',
    },
    education_entries: [],
    work_experience_entries: [],
    skills: [],
  };

  // Untyped Google default should be counted as fillable (NOT already filled by user)
  const summary = analyzeExtractedResume(googlePrefilledProfile, extracted, {
    allowContactEmail: false,
  });
  assert.equal(summary.totalAlreadyFilled, 0);
  assert.equal(summary.totalWillFill, 3);

  // Applying auto-fill replaces the Google display name with the resume's extracted full name
  const { profile: updated, filledCount, skippedCount } = applySelectedAutofill(
    googlePrefilledProfile,
    extracted,
    ['personal'],
    { allowContactEmail: false }
  );
  assert.equal(filledCount, 3);
  assert.equal(skippedCount, 0);
  assert.equal(updated.personal_info.full_name, 'Marvin Angeles Fabricante');
  assert.equal(updated.field_sources['personal.full_name'], 'filled_from_resume');
  assert.equal(updated.account_prefilled_fields.includes('personal.full_name'), false);

  // If the user explicitly typed a Full Name instead, auto-fill still NEVER overwrites it
  const manuallyTypedProfile = {
    ...googlePrefilledProfile,
    account_prefilled_fields: [],
    field_sources: { 'personal.full_name': 'typed' },
  };
  const { profile: kept } = applySelectedAutofill(
    manuallyTypedProfile,
    extracted,
    ['personal'],
    { allowContactEmail: false }
  );
  assert.equal(kept.personal_info.full_name, 'Marvin Fabricante');
  assert.equal(kept.field_sources['personal.full_name'], 'typed');
});
