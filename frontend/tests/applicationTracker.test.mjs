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

test('8-stage tracker: Skipped Shortlisted stage is marked Done with Skipped by HR note when Initial Interview Scheduled', () => {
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
    ['Submitted', 'Under Review', 'Shortlisted', 'Initial Interview', 'Assessment', 'Final Interview', 'Decision', 'Offer']
  );

  // Submitted, Under Review, and skipped Shortlisted are all Done
  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[2].state, 'done');
  assert.equal(tracker.stages[2].skipped, true);
  assert.equal(tracker.stages[2].skippedNote, 'Skipped by HR');

  // Initial Interview is Active, Assessment through Offer are Upcoming
  assert.equal(tracker.stages[3].state, 'active');
  assert.equal(tracker.stages[4].state, 'upcoming');
  assert.equal(tracker.stages[7].state, 'upcoming');
  assert.deepEqual(tracker.skippedStageKeys, ['shortlisted']);
});

test('8-stage tracker: Under Review with a booked interview computes Initial Interview Active and Shortlisted Done (Skipped by HR)', () => {
  const futureStart = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const futureEnd = new Date(Date.now() + 25 * 3600 * 1000).toISOString();

  const tracker = computeApplicationTracker({
    status: 'Under Review',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-20T08:00:00Z' },
    ],
    interviews: [
      { id: 11, stage: 'INITIAL', status: 'SCHEDULED', start_time: futureStart, end_time: futureEnd },
    ],
    createdAt: '2026-11-19T10:00:00Z',
  });

  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[2].state, 'done');
  assert.equal(tracker.stages[2].skipped, true);
  assert.equal(tracker.stages[3].state, 'active');
  assert.equal(tracker.stages[4].state, 'upcoming');
});

test('8-stage tracker: Initial Interview becomes Awaiting result once interview time has passed without a recorded result', () => {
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

  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[2].state, 'done');
  assert.equal(tracker.stages[2].skipped, false);
  assert.equal(tracker.stages[3].state, 'active');
  assert.equal(tracker.stages[3].outcome, 'awaiting');
  assert.equal(tracker.stages[3].badgeText, 'Awaiting result');
  assert.equal(tracker.isPassed, false);
  assert.equal(tracker.isNotSelected, false);
});

test('8-stage tracker: Passed Initial Interview continues pipeline (NOT read-only) and shows Assessment Not required when disabled', () => {
  const tracker = computeApplicationTracker({
    status: 'Passed initial interview',
    assessmentEnabled: false,
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Shortlisted', created_at: '2026-11-19T08:00:00Z' },
      { old_status: 'Shortlisted', new_status: 'Interview Scheduled', created_at: '2026-11-20T08:00:00Z' },
      { old_status: 'Interview Scheduled', new_status: 'Passed initial interview', created_at: '2026-11-22T08:00:00Z' },
    ],
    createdAt: '2026-11-17T10:00:00Z',
  });

  assert.equal(tracker.isPassed, true);
  assert.equal(tracker.isActive, true);
  assert.equal(tracker.isReadOnly, false);
  assert.equal(tracker.stages[3].state, 'done');
  assert.equal(tracker.stages[3].outcome, 'passed');
  assert.equal(tracker.stages[4].state, 'not_applicable');
  assert.equal(tracker.stages[4].badgeText, 'Not required');
  assert.doesNotMatch(tracker.stages[3].subtitle, /outside the system/i);
});

test('8-stage tracker: Offer Accepted completes all stages and notes onboarding happens outside the system', () => {
  const tracker = computeApplicationTracker({
    status: 'Offer Accepted',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Selected', created_at: '2026-11-20T08:00:00Z' },
      { old_status: 'Selected', new_status: 'Offer Sent', created_at: '2026-11-21T08:00:00Z' },
      { old_status: 'Offer Sent', new_status: 'Offer Accepted', created_at: '2026-11-22T08:00:00Z' },
    ],
    createdAt: '2026-11-17T10:00:00Z',
  });

  assert.equal(tracker.isResolved, true);
  assert.equal(tracker.isReadOnly, true);
  assert.equal(tracker.stages[7].state, 'done');
  assert.equal(tracker.stages[7].badgeText, 'Accepted');
  assert.match(tracker.stages[7].subtitle, /onboarding/i);
});

test('8-stage tracker: Not selected marks Decision stage done with Not selected outcome', () => {
  const tracker = computeApplicationTracker({
    status: 'Not Selected',
    statusHistory: [
      { old_status: 'Submitted', new_status: 'Under Review', created_at: '2026-11-18T08:00:00Z' },
      { old_status: 'Under Review', new_status: 'Not Selected', created_at: '2026-11-20T08:00:00Z' },
    ],
    createdAt: '2026-11-17T10:00:00Z',
  });

  assert.equal(tracker.isNotSelected, true);
  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[6].state, 'done');
  assert.equal(tracker.stages[6].outcome, 'not_selected');
  assert.equal(tracker.stages[6].badgeText, 'Not selected');
});

test('Withdrawn end state replaces active tracker with date + reason, zero active stages, and Not applicable later stages', () => {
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
  assert.equal(tracker.withdrawalInfo?.reasonCategory, 'Withdrawn by applicant');
  assert.ok(tracker.withdrawalInfo?.withdrawnDateLabel);
  assert.equal(tracker.stages.filter((s) => s.state === 'active').length, 0);
  assert.equal(tracker.stages[0].state, 'done');
  assert.equal(tracker.stages[1].state, 'done');
  assert.equal(tracker.stages[2].state, 'done');
  assert.equal(tracker.stages[2].skipped, true);
  assert.equal(tracker.stages[3].state, 'done');
  assert.equal(tracker.stages[4].state, 'not_applicable');
});

test('Withdrawn reasons map cleanly for Account deletion requested and Hired elsewhere in company', () => {
  const acctDel = computeApplicationTracker({
    status: 'Withdrawn by applicant',
    statusHistory: [
      {
        old_status: 'Submitted',
        new_status: 'Withdrawn by applicant',
        reason: 'Account deletion requested',
        created_at: '2026-11-22T09:00:00Z',
      },
    ],
    createdAt: '2026-11-20T09:00:00Z',
  });
  assert.equal(acctDel.withdrawalInfo?.reasonCategory, 'Account deletion requested');
  assert.equal(acctDel.stages[0].state, 'done');
  assert.equal(acctDel.stages[1].state, 'not_applicable');

  const hiredElsewhere = computeApplicationTracker({
    status: 'Withdrawn – hired elsewhere in company',
    statusHistory: [
      {
        old_status: 'Under Review',
        new_status: 'Withdrawn – hired elsewhere in company',
        reason: 'Hired elsewhere in company',
        created_at: '2026-11-22T10:00:00Z',
      },
    ],
    createdAt: '2026-11-20T09:00:00Z',
  });
  assert.equal(hiredElsewhere.withdrawalInfo?.reasonCategory, 'Hired elsewhere in company');
  assert.equal(hiredElsewhere.stages.filter((s) => s.state === 'active').length, 0);
});

test('Status classification helpers separate active, shortlist-eligible, and resolved full-pipeline states', () => {
  assert.equal(isWithdrawnStatus('Withdrawn by applicant'), true);
  assert.equal(isWithdrawnStatus('Withdrawn – hired elsewhere in company'), true);
  assert.equal(isWithdrawnStatus('WITHDRAWN'), true);

  for (const resolved of [
    'Withdrawn by applicant',
    'Withdrawn – hired elsewhere in company',
    'Not Selected',
    'Offer Accepted',
    'Offer Declined',
    'Offer Expired',
    'Archived',
    'Rejected',
  ]) {
    assert.equal(isResolvedStatus(resolved), true, `${resolved} should be resolved`);
    assert.equal(isActiveApplicationStatus(resolved), false, `${resolved} should NOT be active`);
    assert.equal(isShortlistEligibleStatus(resolved), false, `${resolved} should NOT be shortlist-eligible`);
  }

  for (const postInitial of ['Passed initial interview', 'Assessment Sent', 'Final Interview Scheduled', 'Selected', 'Offer Sent']) {
    assert.equal(isActiveApplicationStatus(postInitial), true, `${postInitial} should stay active`);
    assert.equal(isShortlistEligibleStatus(postInitial), false, `${postInitial} should NOT be in initial shortlist pool`);
  }

  for (const active of ['Submitted', 'Pending', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Interviewed']) {
    assert.equal(isActiveApplicationStatus(active), true, `${active} should be active`);
    assert.equal(isShortlistEligibleStatus(active), true, `${active} should be shortlist-eligible`);
  }

  assert.equal(normalizeAppStatus('Reviewed'), 'Under Review');
  assert.equal(normalizeAppStatus('Pending'), 'Submitted');
});
