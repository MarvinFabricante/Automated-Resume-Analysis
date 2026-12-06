/**
 * Pure helper utilities for Phase 2 Structured Application Form, Auto-Fill Provenance,
 * Validation, and Once-Per-Application Reminder Modal State.
 * Written in plain ES module syntax so Node's native test runner can test it directly.
 */

export const APPLICATION_FORM_STEPS = [
  { id: 1, title: 'Personal and contact', short: 'Personal' },
  { id: 2, title: 'Education', short: 'Education' },
  { id: 3, title: 'Work experience', short: 'Experience' },
  { id: 4, title: 'Skills', short: 'Skills' },
  { id: 5, title: 'Certifications and trainings', short: 'Certifications' },
  { id: 6, title: 'Languages and availability', short: 'Availability' },
  { id: 7, title: 'Documents', short: 'Documents' },
  { id: 8, title: 'Review', short: 'Review' },
];

export const REMINDER_CONTEXTS = [
  'before_upload',
  'before_followups',
  'before_submit',
  'before_assessment',
];

export function canonicalizeFieldKey(fieldKey) {
  const raw = String(fieldKey || '').trim();
  if (raw.startsWith('personal_info.')) {
    return raw.replace('personal_info.', 'personal.');
  }
  return raw;
}

export function isFieldFilledFromResume(fieldSources, fieldKey) {
  if (!fieldSources || typeof fieldSources !== 'object') return false;
  const canon = canonicalizeFieldKey(fieldKey);
  const legacy = canon.startsWith('personal.') ? canon.replace('personal.', 'personal_info.') : canon;
  const val = fieldSources[canon] || fieldSources[legacy];
  return val === 'filled_from_resume' || val === 'resume';
}

export function isFieldUncertain(uncertainFields, fieldKey) {
  if (!Array.isArray(uncertainFields)) return false;
  const canon = canonicalizeFieldKey(fieldKey);
  const legacy = canon.startsWith('personal.') ? canon.replace('personal.', 'personal_info.') : canon;
  return uncertainFields.includes(canon) || uncertainFields.includes(legacy);
}

export function markProfileFieldTyped(profile, fieldKey) {
  const canon = canonicalizeFieldKey(fieldKey);
  const legacy = canon.startsWith('personal.') ? canon.replace('personal.', 'personal_info.') : canon;
  const nextSources = { ...(profile.field_sources || {}), [canon]: 'typed' };
  if (legacy !== canon && legacy in nextSources) {
    delete nextSources[legacy];
  }
  const nextUncertain = Array.isArray(profile.uncertain_fields)
    ? profile.uncertain_fields.filter((f) => f !== canon && f !== legacy)
    : [];
  const nextPrefilled = Array.isArray(profile.account_prefilled_fields)
    ? profile.account_prefilled_fields.filter((f) => f !== canon && f !== legacy)
    : [];
  return {
    ...profile,
    field_sources: nextSources,
    uncertain_fields: nextUncertain,
    account_prefilled_fields: nextPrefilled,
  };
}

export function clearProfileFieldSource(profile, fieldKey) {
  const canon = canonicalizeFieldKey(fieldKey);
  const legacy = canon.startsWith('personal.') ? canon.replace('personal.', 'personal_info.') : canon;
  const nextSources = { ...(profile.field_sources || {}) };
  delete nextSources[canon];
  if (legacy !== canon) {
    delete nextSources[legacy];
  }
  return {
    ...profile,
    field_sources: nextSources,
  };
}

export function hasAttachedResume(profile) {
  const docs = Array.isArray(profile && profile.documents) ? profile.documents : [];
  return docs.some(
    (d) => d && String(d.type || '').toLowerCase() === 'resume' && Boolean(d.url || d.filename)
  );
}

export function validateApplicationStep(profile, step, confirmedCorrect = false, options = {}) {
  const errors = {};
  const personal = (profile && profile.personal_info) || {};
  const edu = Array.isArray(profile && profile.education_entries) ? profile.education_entries : [];
  const work = Array.isArray(profile && profile.work_experience_entries)
    ? profile.work_experience_entries
    : [];
  const skills = Array.isArray(profile && profile.skills) ? profile.skills : [];
  const requireResumeUpload = Boolean(options && options.requireResumeUpload);

  if (step === 1) {
    if (requireResumeUpload && !hasAttachedResume(profile)) {
      errors['resume_upload'] = 'Please upload your resume or CV before continuing.';
    }
    if (!String(personal.full_name || '').trim()) {
      errors['personal.full_name'] = 'Please enter your full name.';
    }
    if (!String(personal.phone || '').trim()) {
      errors['personal.phone'] = 'Please enter a mobile or contact number.';
    }
    if (!String(personal.location || '').trim()) {
      errors['personal.location'] = 'Please enter your city or province.';
    }
  }

  if (step === 2) {
    if (edu.length === 0) {
      errors['education_entries'] =
        'Please add at least one education entry (for example High School, Vocational, or College).';
    } else {
      edu.forEach((entry, idx) => {
        if (!String(entry.level || '').trim()) {
          errors[`education.${idx}.level`] = 'Select an education level.';
        }
        if (!String(entry.institution || '').trim()) {
          errors[`education.${idx}.institution`] = 'Enter school or institution name.';
        }
      });
    }
  }

  if (step === 3) {
    work.forEach((exp, idx) => {
      if (!String(exp.job_title || '').trim()) {
        errors[`work.${idx}.job_title`] = 'Enter your job title or role.';
      }
      if (!String(exp.company || '').trim()) {
        errors[`work.${idx}.company`] = 'Enter the company or organization name.';
      }
    });
  }

  if (step === 4) {
    if (skills.length === 0) {
      errors['skills'] = 'Please add at least one skill relevant to your work or training.';
    }
  }

  if (step === 8) {
    if (!confirmedCorrect) {
      errors['confirm'] = 'Please check "These details are correct." before continuing.';
    }
  }

  return errors;
}

export function shouldAutoShowReminderModal({
  context,
  shownInApplication,
  dismissedTipModals,
  force = false,
}) {
  if (force) return true;
  if (shownInApplication && shownInApplication[context]) return false;
  if (
    context !== 'before_submit' &&
    context !== 'before_assessment' &&
    dismissedTipModals &&
    dismissedTipModals[context]
  ) {
    return false;
  }
  return true;
}
