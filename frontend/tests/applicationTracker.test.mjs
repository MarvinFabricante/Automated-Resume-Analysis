import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(
  new URL('../src/utils/applicationTracker.ts', import.meta.url),
  'utf8'
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const {
  computeApplicationTracker,
  isWithdrawnStatus,
  isResolvedStatus,
  isActiveApplicationStatus,
  isShortlistEligibleStatus,
  normalizeAppStatus,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

test('8-stage tracker defines exact Phase 7 stage order and marks skipped Shortlisted as Done (Skipped by HR)', () => {
  const futureStart = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
  const futureEnd = new Date(Date.now() + 49 * 3600 * 1000).toISOString();

  const tracker = computeApplicationTracker({
    status: 'Interview Scheduled',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-20T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Interview Scheduled', created_at: '2026-11-21T09:00:00Z' },
    ],
    interviews: [
      { id: 10, stage: 'INITIAL', status: 'SCHEDULED', start_time: futureStart, end_time: futureEnd },
    ],
    createdAt: '2026-11-19T10:00:00Z',
  });

  assert.equal(tracker.stages.length, 8);
  assert.deepEqual(
    tracker.stages.map((s) => s.label),
    [
      'Submitted',
      'Under Review',
      'Shortlisted',
      'Initial Interview',
      'Assessment',
      'Final Interview',
      'Decision',
      'Offer',
    ]
  );

  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[2].state, 'done');
  assert.equal(tracker.stages[2].skipped, true);
  assert.equal(tracker.stages[2].skippedNote, 'Skipped by HR');
  assert.equal(tracker.stages[3].state, 'active');
  assert.equal(tracker.stages[4].state, 'upcoming');
  assert.equal(tracker.stages[7].state, 'upcoming');
  assert.deepEqual(tracker.skippedStageKeys, ['shortlisted']);
});

test('Job without an assessment shows "Not required" on Assessment stage and advances Passed Initial Interview to Final Interview', () => {
  const tracker = computeApplicationTracker({
    status: 'Passed initial interview',
    jobHasAssessment: false,
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Shortlisted', created_at: '2026-11-19T08:00:00Z' },
      { old_status: 'Shortlisted', new_status: 'Interview Scheduled', created_at: '2026-11-20T08:00:00Z' },
      { old_status: 'Interview Scheduled', new_status: 'Passed initial interview', created_at: '2026-11-22T08:00:00Z' },
    ],
    createdAt: '2026-11-17T10:00:00Z',
  });

  assert.equal(tracker.isActive, true);
  assert.equal(tracker.isResolved, false);
  assert.equal(tracker.stages[3].state, 'done');
  assert.equal(tracker.stages[4].state, 'not_required');
  assert.equal(tracker.stages[4].badgeText, 'Not required');
  assert.equal(tracker.stages[5].state, 'active');
});

test('Initial Interview shows Awaiting result once interview time has passed without a recorded result', () => {
  const pastStart = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
  const pastEnd = new Date(Date.now() - 3 * 3600 * 1000).toISOString();

  const tracker = computeApplicationTracker({
    status: 'Interview Scheduled',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Shortlisted', created_at: '2026-11-19T08:00:00Z' },
      { old_status: 'Shortlisted', new_status: 'Interview Scheduled', created_at: '2026-11-20T08:00:00Z' },
    ],
    interviews: [
      { id: 12, stage: 'INITIAL', status: 'SCHEDULED', start_time: pastStart, end_time: pastEnd },
    ],
    createdAt: '2026-11-17T10:00:00Z',
  });

  assert.equal(tracker.stages[3].state, 'active');
  assert.equal(tracker.stages[3].outcome, 'awaiting');
  assert.equal(tracker.stages[3].badgeText, 'Awaiting result');
});

test('Not Selected marks Decision done with Not selected outcome and Offer Not applicable', () => {
  const tracker = computeApplicationTracker({
    status: 'Not Selected',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Not Selected', created_at: '2026-11-20T08:00:00Z' },
    ],
    createdAt: '2026-11-17T10:00:00Z',
  });

  assert.equal(tracker.isNotSelected, true);
  assert.equal(tracker.isResolved, true);
  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[6].state, 'done');
  assert.equal(tracker.stages[6].outcome, 'not_selected');
  assert.equal(tracker.stages[6].badgeText, 'Not selected');
  assert.equal(tracker.stages[7].state, 'not_applicable');
});

test('Offer Sent stays active on Offer stage, and Offer Accepted marks all stages complete and read-only', () => {
  const offerSent = computeApplicationTracker({
    status: 'Offer Sent',
    jobHasAssessment: true,
    createdAt: '2026-11-17T10:00:00Z',
  });
  assert.equal(offerSent.isActive, true);
  assert.equal(offerSent.isResolved, false);
  assert.equal(offerSent.stages[6].state, 'done');
  assert.equal(offerSent.stages[6].badgeText, 'Selected');
  assert.equal(offerSent.stages[7].state, 'active');
  assert.equal(offerSent.stages[7].badgeText, 'Offer Sent');

  const offerAccepted = computeApplicationTracker({
    status: 'Offer Accepted',
    jobHasAssessment: true,
    createdAt: '2026-11-17T10:00:00Z',
  });
  assert.equal(offerAccepted.isOfferAccepted, true);
  assert.equal(offerAccepted.isResolved, true);
  assert.equal(offerAccepted.isReadOnly, true);
  assert.equal(offerAccepted.stages[7].state, 'done');
  assert.equal(offerAccepted.stages[7].badgeText, 'Accepted');
});

test('Withdrawn end state stays read-only with date + reason, zero active stages, and Not applicable later stages', () => {
  const tracker = computeApplicationTracker({
    status: 'Withdrawn by applicant',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Interview Scheduled', created_at: '2026-11-19T08:00:00Z' },
      {
        old_status: 'Interview Scheduled',
        new_status: 'Withdrawn by applicant',
        reason: 'Applicant withdrew application',
        created_at: '2026-11-21T12:00:00Z',
      },
    ],
    createdAt: '2026-11-17T10:00:00Z',
    resolvedAt: '2026-11-21T12:00:00Z',
  });

  assert.equal(tracker.isWithdrawn, true);
  assert.equal(tracker.isReadOnly, true);
  assert.equal(tracker.currentStageIndex, -1);
  assert.equal(tracker.stages.filter((s) => s.state === 'active').length, 0);
  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[2].state, 'done');
  assert.equal(tracker.stages[2].skipped, true);
  assert.equal(tracker.stages[3].state, 'done');
  assert.equal(tracker.stages[4].state, 'not_applicable');
});

test('Status classification helpers align active/resolved/shortlist rules across 8 stages', () => {
  assert.equal(isWithdrawnStatus('Withdrawn by applicant'), true);
  assert.equal(isWithdrawnStatus('Withdrawn – hired elsewhere in company'), true);

  for (const resolved of [
    'Withdrawn by applicant',
    'Withdrawn – hired elsewhere in company',
    'Not Selected',
    'Offer Accepted',
    'Offer Declined',
    'Offer Expired',
  ]) {
    assert.equal(isResolvedStatus(resolved), true, `${resolved} should be resolved`);
    assert.equal(isActiveApplicationStatus(resolved), false, `${resolved} should NOT be active`);
    assert.equal(isShortlistEligibleStatus(resolved), false, `${resolved} should NOT be shortlist-eligible`);
  }

  for (const inProgressPostPass of [
    'Passed initial interview',
    'Assessment',
    'Final Interview',
    'Selected',
    'Offer Sent',
  ]) {
    assert.equal(isActiveApplicationStatus(inProgressPostPass), true);
    assert.equal(isShortlistEligibleStatus(inProgressPostPass), false);
  }

  for (const activeScreening of [
    'Submitted',
    'Pending',
    'Under Review',
    'Shortlisted',
    'Interview Scheduled',
    'Interviewed',
  ]) {
    assert.equal(isActiveApplicationStatus(activeScreening), true);
    assert.equal(isShortlistEligibleStatus(activeScreening), true);
  }

  assert.equal(normalizeAppStatus('Reviewed'), 'Under Review');
  assert.equal(normalizeAppStatus('Pending'), 'Submitted');
});
