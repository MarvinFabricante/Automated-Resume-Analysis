import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canManageJobsForRole,
  formatApplicantClosingLabel,
  isJobClosingSoon,
  formatClosedReasonLabel,
} from '../src/utils/phase5JobAutoCloseHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Phase 5 role permissions: only HR can manage jobs; Admin, Candidate, and Guest cannot', () => {
  assert.equal(canManageJobsForRole('HR'), true);
  assert.equal(canManageJobsForRole('hr'), true);
  assert.equal(canManageJobsForRole('ADMIN'), false);
  assert.equal(canManageJobsForRole('CANDIDATE'), false);
  assert.equal(canManageJobsForRole('Guest'), false);
  assert.equal(canManageJobsForRole(null), false);
});

test('formatApplicantClosingLabel formats Applications close on [date] without counts', () => {
  const label = formatApplicantClosingLabel('2026-12-15T09:00:00Z');
  assert.ok(label && label.startsWith('Applications close on '));
  assert.equal(formatApplicantClosingLabel(null), null);
});

test('isJobClosingSoon detects active jobs closing within 3 days', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(
    isJobClosingSoon({ status: 'ACTIVE', closing_at: '2026-12-03T00:00:00Z' }, now),
    true
  );
  assert.equal(
    isJobClosingSoon({ status: 'ACTIVE', closing_at: '2026-12-10T00:00:00Z' }, now),
    false
  );
  assert.equal(
    isJobClosingSoon({ status: 'CLOSED', closing_at: '2026-12-02T00:00:00Z' }, now),
    false
  );
});

test('formatClosedReasonLabel maps deadline_reached, cap_reached, and manual cleanly', () => {
  assert.equal(formatClosedReasonLabel('deadline_reached'), 'Auto-closed (deadline reached)');
  assert.equal(formatClosedReasonLabel('cap_reached'), 'Auto-closed (application cap reached)');
  assert.equal(formatClosedReasonLabel('manual'), 'Closed by HR');
  assert.equal(formatClosedReasonLabel(null), null);
});

test('Sidebar places Job Postings under HR and read-only Job Oversight under Admin without Create/Edit modals', () => {
  const sidebarSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'layout', 'Sidebar.tsx'),
    'utf8'
  );
  assert.equal(sidebarSrc.includes("path: '/hr/jobs'"), true);
  assert.equal(sidebarSrc.includes("label: 'Job Oversight'"), true);

  const adminOversightSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'views', 'admin', 'JobManagement.tsx'),
    'utf8'
  );
  assert.equal(adminOversightSrc.includes('CreateJobModal'), false);
  assert.equal(adminOversightSrc.includes('EditJobModal'), false);
  assert.equal(adminOversightSrc.includes('Read-only Administrator Oversight'), true);
});
