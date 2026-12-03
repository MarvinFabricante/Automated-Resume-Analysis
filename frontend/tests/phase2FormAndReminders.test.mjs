import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  APPLICATION_FORM_STEPS,
  REMINDER_CONTEXTS,
  clearProfileFieldSource,
  isFieldFilledFromResume,
  isFieldUncertain,
  markProfileFieldTyped,
  shouldAutoShowReminderModal,
  validateApplicationStep,
} from '../src/utils/applicationFormHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('8-step application form matches required sections and order', () => {
  assert.equal(APPLICATION_FORM_STEPS.length, 8);
  assert.deepEqual(
    APPLICATION_FORM_STEPS.map((s) => s.title),
    [
      'Personal and contact',
      'Education',
      'Work experience',
      'Skills',
      'Certifications and trainings',
      'Languages and availability',
      'Documents',
      'Review',
    ]
  );
});

test('all 4 modal reminder contexts exist and legacy inline ResumeTipsPanel is removed', () => {
  assert.deepEqual(REMINDER_CONTEXTS, [
    'before_upload',
    'before_followups',
    'before_submit',
    'before_assessment',
  ]);
  const legacyInlinePath = path.resolve(__dirname, '../src/components/common/ResumeTipsPanel.tsx');
  assert.equal(fs.existsSync(legacyInlinePath), false);
});

test('step validation enforces required fields, allows empty work experience for fresh grads, and requires Review confirmation', () => {
  const emptyProfile = {
    personal_info: { full_name: '', phone: '', location: '' },
    education_entries: [],
    work_experience_entries: [],
    skills: [],
  };

  const step1Errs = validateApplicationStep(emptyProfile, 1);
  assert.ok(step1Errs['personal.full_name']);
  assert.ok(step1Errs['personal.phone']);
  assert.ok(step1Errs['personal.location']);

  const filledStep1 = {
    ...emptyProfile,
    personal_info: {
      full_name: 'Maria Santos',
      phone: '09171234567',
      location: 'Sto. Tomas, Batangas',
    },
  };
  assert.deepEqual(validateApplicationStep(filledStep1, 1), {});

  // Step 2 requires at least one education entry
  assert.ok(validateApplicationStep(filledStep1, 2)['education_entries']);

  // Step 3 allows 0 work experience entries (fresh graduate / no resume)
  assert.deepEqual(validateApplicationStep(filledStep1, 3), {});

  // Step 4 requires at least one skill
  assert.ok(validateApplicationStep(filledStep1, 4)['skills']);

  // Step 8 requires "These details are correct."
  assert.ok(validateApplicationStep(filledStep1, 8, false)['confirm']);
  assert.deepEqual(validateApplicationStep(filledStep1, 8, true), {});
});

test('auto-fill provenance marks Filled from your resume, highlights uncertain fields, and switches to typed on edit', () => {
  const profile = {
    field_sources: {
      'personal.phone': 'filled_from_resume',
      skills: 'filled_from_resume',
    },
    uncertain_fields: ['personal.location'],
  };

  assert.equal(isFieldFilledFromResume(profile.field_sources, 'personal.phone'), true);
  assert.equal(isFieldFilledFromResume(profile.field_sources, 'personal_info.phone'), true);
  assert.equal(isFieldUncertain(profile.uncertain_fields, 'personal.location'), true);

  const edited = markProfileFieldTyped(
    markProfileFieldTyped(profile, 'personal.phone'),
    'personal.location'
  );
  assert.equal(isFieldFilledFromResume(edited.field_sources, 'personal.phone'), false);
  assert.equal(edited.field_sources['personal.phone'], 'typed');
  assert.equal(edited.field_sources['personal.location'], 'typed');
  assert.equal(isFieldUncertain(edited.uncertain_fields, 'personal.location'), false);
});

test('reminder modals show once per application and can always be reopened manually via tips icon', () => {
  assert.equal(
    shouldAutoShowReminderModal({
      context: 'before_upload',
      shownInApplication: {},
      dismissedTipModals: {},
    }),
    true
  );
  // Second render in same application -> suppressed
  assert.equal(
    shouldAutoShowReminderModal({
      context: 'before_upload',
      shownInApplication: { before_upload: true },
      dismissedTipModals: {},
    }),
    false
  );
  // Clicking the small tips icon (force=true) always reopens
  assert.equal(
    shouldAutoShowReminderModal({
      context: 'before_upload',
      shownInApplication: { before_upload: true },
      dismissedTipModals: { before_upload: true },
      force: true,
    }),
    true
  );
  // before_submit and before_assessment ignore dismissedTipModals so critical rules show once per application
  assert.equal(
    shouldAutoShowReminderModal({
      context: 'before_assessment',
      shownInApplication: {},
      dismissedTipModals: { before_assessment: true },
    }),
    true
  );
});

test('clearProfileFieldSource removes canonical and legacy provenance keys without touching others', () => {
  const profile = {
    field_sources: {
      'personal.phone': 'typed',
      'personal_info.phone': 'typed',
      work_experience_entries: 'typed',
      skills: 'filled_from_resume',
    },
  };
  const afterPhoneClear = clearProfileFieldSource(profile, 'personal.phone');
  assert.equal('personal.phone' in afterPhoneClear.field_sources, false);
  assert.equal('personal_info.phone' in afterPhoneClear.field_sources, false);
  assert.equal(afterPhoneClear.field_sources.work_experience_entries, 'typed');
  assert.equal(afterPhoneClear.field_sources.skills, 'filled_from_resume');

  const afterWorkClear = clearProfileFieldSource(afterPhoneClear, 'work_experience_entries');
  assert.equal('work_experience_entries' in afterWorkClear.field_sources, false);
  assert.equal(afterWorkClear.field_sources.skills, 'filled_from_resume');
});
