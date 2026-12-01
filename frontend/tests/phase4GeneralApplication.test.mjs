import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NO_SUITABLE_JOBS_MESSAGE,
  sanitizeRecommendationReasons,
  buildChosenJobFollowupsUrl,
  canChooseRecommendedJob,
} from '../src/utils/generalApplicationHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Phase 4 empty state message matches exact brief copy with zero percentages', () => {
  assert.equal(
    NO_SUITABLE_JOBS_MESSAGE,
    "We couldn't find an open position that matches your profile right now. You can check again when new positions are posted."
  );
  assert.equal(NO_SUITABLE_JOBS_MESSAGE.includes('%'), false);
});

test('sanitizeRecommendationReasons limits to 1-2 plain-language reasons and strips percentages', () => {
  const cleaned = sanitizeRecommendationReasons([
    'Your skills in AutoCAD and PLC align with a 92% match for this role',
    'Your plant maintenance experience supports the core duties',
    'Third reason that should be omitted',
  ]);
  assert.equal(cleaned.length, 2);
  for (const r of cleaned) {
    assert.equal(r.includes('%'), false);
    assert.match(r, /[.!?]$/);
  }
});

test('buildChosenJobFollowupsUrl routes directly to Specific Job follow-up questions without second upload', () => {
  assert.equal(
    buildChosenJobFollowupsUrl('JOB-2026-01'),
    '/candidate/apply/JOB-2026-01?stage=followups'
  );
  assert.equal(buildChosenJobFollowupsUrl(''), '/candidate/findjobs');
});

test('canChooseRecommendedJob blocks selection when 3-active-application limit is reached', () => {
  assert.equal(canChooseRecommendedJob({ atApplicationLimit: false, jobId: 'J1' }), true);
  assert.equal(canChooseRecommendedJob({ atApplicationLimit: true, jobId: 'J1' }), false);
  assert.equal(canChooseRecommendedJob({ atApplicationLimit: false, jobId: '' }), false);
});

test('GeneralApplicationFlow view contains no match percentage badges and wires notify-openings & followups handoff', () => {
  const viewPath = path.join(__dirname, '..', 'src', 'views', 'candidate', 'GeneralApplicationFlow.tsx');
  const src = fs.readFileSync(viewPath, 'utf8');
  assert.equal(/match_percentage|match_score|\d+\s*%/.test(src), false);
  assert.equal(src.includes('Notify me of new openings'), true);
  assert.equal(src.includes('buildChosenJobFollowupsUrl'), true);
});
