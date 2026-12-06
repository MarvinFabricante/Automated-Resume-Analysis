/**
 * Pure helper utilities for Part 2B Opt-In Auto-Fill Confirmation Modal.
 * Plain ES module syntax so Node's native test runner can test directly.
 */

export const AUTOFILL_SECTIONS = [
  'personal',
  'education',
  'experience',
  'skills',
  'certifications',
  'languages',
  'availability',
];

const PERSONAL_KEYS = [
  'full_name',
  'contact_email',
  'phone',
  'location',
  'address',
  'summary',
  'linkedin_url',
  'portfolio_url',
];

function cleanStr(val) {
  return String(val || '').trim();
}

function hasAvailabilityValue(avail) {
  if (!avail || typeof avail !== 'object') return false;
  return Boolean(
    cleanStr(avail.start_availability) ||
      cleanStr(avail.work_setup) ||
      cleanStr(avail.preferred_schedule) ||
      cleanStr(avail.notice_period) ||
      avail.willing_to_relocate !== null && avail.willing_to_relocate !== undefined && avail.willing_to_relocate !== ''
  );
}

function isUntypedAccountDefault(profileObj, fieldKey, currentVal) {
  const sources =
    profileObj && profileObj.field_sources && typeof profileObj.field_sources === 'object'
      ? profileObj.field_sources
      : {};
  const legacyKey = fieldKey.startsWith('personal.')
    ? fieldKey.replace('personal.', 'personal_info.')
    : fieldKey;
  const src = sources[fieldKey] || sources[legacyKey];
  if (src === 'typed' || src === 'filled_from_resume' || src === 'resume') {
    return false;
  }
  const prefilled = Array.isArray(profileObj?.account_prefilled_fields)
    ? profileObj.account_prefilled_fields
    : [];
  if (prefilled.includes(fieldKey) || prefilled.includes(legacyKey)) {
    return true;
  }
  if (fieldKey === 'personal.full_name') {
    const accName = cleanStr(profileObj?.account_fullname);
    if (accName && cleanStr(currentVal) === accName) {
      return true;
    }
  }
  return false;
}

/**
 * Summarize what was found in `extractedData` and compare against `currentProfile`
 * without mutating `currentProfile`.
 */
export function analyzeExtractedResume(currentProfile, extractedData, opts = {}) {
  const allowContactEmail = Boolean(opts && opts.allowContactEmail);
  const ext = extractedData && typeof extractedData === 'object' ? extractedData : {};
  const cur = currentProfile && typeof currentProfile === 'object' ? currentProfile : {};

  const curPersonal = cur.personal_info && typeof cur.personal_info === 'object' ? cur.personal_info : {};
  const extPersonal = ext.personal_info && typeof ext.personal_info === 'object' ? ext.personal_info : {};

  let personalFound = 0;
  let personalWillFill = 0;
  let personalAlreadyFilled = 0;

  for (const k of PERSONAL_KEYS) {
    if (k === 'contact_email' && !allowContactEmail) continue;
    const extVal = cleanStr(extPersonal[k]);
    if (!extVal) continue;
    personalFound += 1;
    const fieldKey = `personal.${k}`;
    const curVal = cleanStr(curPersonal[k]);
    if (curVal && !isUntypedAccountDefault(cur, fieldKey, curVal)) {
      personalAlreadyFilled += 1;
    } else {
      personalWillFill += 1;
    }
  }

  const extEdu = Array.isArray(ext.education_entries) ? ext.education_entries : [];
  const curEdu = Array.isArray(cur.education_entries) ? cur.education_entries : [];

  const extWork = Array.isArray(ext.work_experience_entries) ? ext.work_experience_entries : [];
  const curWork = Array.isArray(cur.work_experience_entries) ? cur.work_experience_entries : [];

  const extSkills = Array.isArray(ext.skills) ? ext.skills : [];
  const curSkills = Array.isArray(cur.skills) ? cur.skills : [];

  const extCerts = Array.isArray(ext.certifications_trainings) ? ext.certifications_trainings : [];
  const curCerts = Array.isArray(cur.certifications_trainings) ? cur.certifications_trainings : [];

  const extLangs = Array.isArray(ext.languages) ? ext.languages : [];
  const curLangs = Array.isArray(cur.languages) ? cur.languages : [];

  const extAvail = ext.availability && typeof ext.availability === 'object' ? ext.availability : {};
  const curAvail = cur.availability && typeof cur.availability === 'object' ? cur.availability : {};
  const availFound = hasAvailabilityValue(extAvail) ? 1 : 0;
  const availFilledAlready = availFound > 0 && hasAvailabilityValue(curAvail) ? 1 : 0;

  const sections = [
    {
      key: 'personal',
      label: 'Personal details',
      foundCount: personalFound,
      willFillCount: personalWillFill,
      alreadyFilledCount: personalAlreadyFilled,
      detailText:
        personalFound > 0
          ? `${personalFound} ${personalFound === 1 ? 'field' : 'fields'}`
          : '',
    },
    {
      key: 'education',
      label: 'Education',
      foundCount: extEdu.length,
      willFillCount: extEdu.length > 0 && curEdu.length === 0 ? extEdu.length : 0,
      alreadyFilledCount: extEdu.length > 0 && curEdu.length > 0 ? 1 : 0,
      detailText:
        extEdu.length > 0
          ? `${extEdu.length} ${extEdu.length === 1 ? 'education entry' : 'education entries'}`
          : '',
    },
    {
      key: 'experience',
      label: 'Work experience',
      foundCount: extWork.length,
      willFillCount: extWork.length > 0 && curWork.length === 0 ? extWork.length : 0,
      alreadyFilledCount: extWork.length > 0 && curWork.length > 0 ? 1 : 0,
      detailText:
        extWork.length > 0
          ? `${extWork.length} ${extWork.length === 1 ? 'work experience' : 'work experiences'}`
          : '',
    },
    {
      key: 'skills',
      label: 'Skills',
      foundCount: extSkills.length,
      willFillCount: extSkills.length > 0 && curSkills.length === 0 ? extSkills.length : 0,
      alreadyFilledCount: extSkills.length > 0 && curSkills.length > 0 ? 1 : 0,
      detailText:
        extSkills.length > 0
          ? `${extSkills.length} ${extSkills.length === 1 ? 'skill' : 'skills'}`
          : '',
    },
    {
      key: 'certifications',
      label: 'Certifications & trainings',
      foundCount: extCerts.length,
      willFillCount: extCerts.length > 0 && curCerts.length === 0 ? extCerts.length : 0,
      alreadyFilledCount: extCerts.length > 0 && curCerts.length > 0 ? 1 : 0,
      detailText:
        extCerts.length > 0
          ? `${extCerts.length} ${extCerts.length === 1 ? 'certification/training' : 'certifications/trainings'}`
          : '',
    },
    {
      key: 'languages',
      label: 'Languages',
      foundCount: extLangs.length,
      willFillCount: extLangs.length > 0 && curLangs.length === 0 ? extLangs.length : 0,
      alreadyFilledCount: extLangs.length > 0 && curLangs.length > 0 ? 1 : 0,
      detailText:
        extLangs.length > 0
          ? `${extLangs.length} ${extLangs.length === 1 ? 'language' : 'languages'}`
          : '',
    },
    {
      key: 'availability',
      label: 'Availability',
      foundCount: availFound,
      willFillCount: availFound > 0 && availFilledAlready === 0 ? 1 : 0,
      alreadyFilledCount: availFilledAlready,
      detailText: availFound > 0 ? 'Availability preferences' : '',
    },
  ].filter((s) => s.foundCount > 0);

  const summaryParts = sections.map((s) => (s.key === 'personal' ? 'Personal details' : s.detailText));
  const totalFound = sections.reduce((acc, s) => acc + s.foundCount, 0);
  const totalWillFill = sections.reduce((acc, s) => acc + s.willFillCount, 0);
  const totalAlreadyFilled = sections.reduce((acc, s) => acc + s.alreadyFilledCount, 0);

  const preservedNoticeText =
    totalAlreadyFilled > 0
      ? `${totalAlreadyFilled} ${
          totalAlreadyFilled === 1 ? 'field or section' : 'fields or sections'
        } you already filled will be left as ${totalAlreadyFilled === 1 ? 'it is' : 'they are'}.`
      : '';

  return {
    sections,
    totalFound,
    totalWillFill,
    totalAlreadyFilled,
    summaryText: summaryParts.join(', '),
    preservedNoticeText,
  };
}

/**
 * Apply only the user-selected sections into EMPTY fields and empty list sections
 * of `currentProfile`, leaving every already-filled field intact.
 */
export function applySelectedAutofill(
  currentProfile,
  extractedData,
  selectedSections = AUTOFILL_SECTIONS,
  opts = {}
) {
  const allowContactEmail = Boolean(opts && opts.allowContactEmail);
  const selected = new Set(Array.isArray(selectedSections) ? selectedSections : AUTOFILL_SECTIONS);
  const ext = extractedData && typeof extractedData === 'object' ? extractedData : {};

  const next = {
    ...(currentProfile || {}),
    personal_info: { ...((currentProfile && currentProfile.personal_info) || {}) },
    education_entries: Array.isArray(currentProfile?.education_entries)
      ? [...currentProfile.education_entries]
      : [],
    work_experience_entries: Array.isArray(currentProfile?.work_experience_entries)
      ? [...currentProfile.work_experience_entries]
      : [],
    skills: Array.isArray(currentProfile?.skills) ? [...currentProfile.skills] : [],
    certifications_trainings: Array.isArray(currentProfile?.certifications_trainings)
      ? [...currentProfile.certifications_trainings]
      : [],
    languages: Array.isArray(currentProfile?.languages) ? [...currentProfile.languages] : [],
    availability: { ...((currentProfile && currentProfile.availability) || {}) },
    field_sources: { ...((currentProfile && currentProfile.field_sources) || {}) },
    account_prefilled_fields: Array.isArray(currentProfile?.account_prefilled_fields)
      ? [...currentProfile.account_prefilled_fields]
      : [],
    uncertain_fields: Array.isArray(currentProfile?.uncertain_fields)
      ? [...currentProfile.uncertain_fields]
      : [],
  };

  let filledCount = 0;
  let skippedCount = 0;

  if (selected.has('personal')) {
    const extPersonal = ext.personal_info && typeof ext.personal_info === 'object' ? ext.personal_info : {};
    for (const k of PERSONAL_KEYS) {
      if (k === 'contact_email' && !allowContactEmail) continue;
      const val = cleanStr(extPersonal[k]);
      if (!val) continue;
      const fieldKey = `personal.${k}`;
      const curVal = cleanStr(next.personal_info[k]);
      if (curVal && !isUntypedAccountDefault(next, fieldKey, curVal)) {
        skippedCount += 1;
      } else {
        next.personal_info[k] = val;
        next.field_sources[fieldKey] = 'filled_from_resume';
        next.account_prefilled_fields = next.account_prefilled_fields.filter((f) => f !== fieldKey);
        filledCount += 1;
      }
    }
  }

  if (selected.has('education') && Array.isArray(ext.education_entries) && ext.education_entries.length > 0) {
    if (next.education_entries.length > 0) {
      skippedCount += 1;
    } else {
      next.education_entries = [...ext.education_entries];
      next.field_sources.education_entries = 'filled_from_resume';
      filledCount += ext.education_entries.length;
    }
  }

  if (selected.has('experience') && Array.isArray(ext.work_experience_entries) && ext.work_experience_entries.length > 0) {
    if (next.work_experience_entries.length > 0) {
      skippedCount += 1;
    } else {
      next.work_experience_entries = [...ext.work_experience_entries];
      next.field_sources.work_experience_entries = 'filled_from_resume';
      filledCount += ext.work_experience_entries.length;
    }
  }

  if (selected.has('skills') && Array.isArray(ext.skills) && ext.skills.length > 0) {
    if (next.skills.length > 0) {
      skippedCount += 1;
    } else {
      next.skills = ext.skills.map((s) =>
        typeof s === 'string'
          ? { name: s, proficiency: 'Intermediate', years: null }
          : s
      );
      next.field_sources.skills = 'filled_from_resume';
      filledCount += next.skills.length;
    }
  }

  if (selected.has('certifications') && Array.isArray(ext.certifications_trainings) && ext.certifications_trainings.length > 0) {
    if (next.certifications_trainings.length > 0) {
      skippedCount += 1;
    } else {
      next.certifications_trainings = [...ext.certifications_trainings];
      next.field_sources.certifications_trainings = 'filled_from_resume';
      filledCount += ext.certifications_trainings.length;
    }
  }

  if (selected.has('languages') && Array.isArray(ext.languages) && ext.languages.length > 0) {
    if (next.languages.length > 0) {
      skippedCount += 1;
    } else {
      next.languages = [...ext.languages];
      next.field_sources.languages = 'filled_from_resume';
      filledCount += ext.languages.length;
    }
  }

  if (selected.has('availability') && ext.availability && hasAvailabilityValue(ext.availability)) {
    if (hasAvailabilityValue(next.availability)) {
      skippedCount += 1;
    } else {
      next.availability = { ...next.availability, ...ext.availability };
      next.field_sources.availability = 'filled_from_resume';
      filledCount += 1;
    }
  }

  if (Array.isArray(ext.uncertain_fields)) {
    for (const u of ext.uncertain_fields) {
      const cu = String(u || '').startsWith('personal_info.')
        ? String(u).replace('personal_info.', 'personal.')
        : String(u || '');
      if (cu && !next.uncertain_fields.includes(cu) && next.field_sources[cu] !== 'typed') {
        next.uncertain_fields.push(cu);
      }
    }
  }

  return { profile: next, filledCount, skippedCount };
}
