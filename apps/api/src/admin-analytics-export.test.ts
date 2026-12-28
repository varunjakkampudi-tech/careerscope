import assert from 'node:assert/strict';
import test from 'node:test';
import { adminAnalyticsCsv } from './admin-analytics-export.js';

test('admin analytics CSV lists sorted group counts with totals', () => {
  const csv = adminAnalyticsCsv({
    usersByRole: { candidate: 12, admin: 1 },
    leadsByStatus: { saved: 30, applied: 4 },
    moderationByStatus: {},
    privacyByStatus: { received: 2 },
  });
  assert.equal(
    csv,
    '\uFEFF"Group","Key","Count"\r\n' +
      '"users","admin","1"\r\n' +
      '"users","candidate","12"\r\n' +
      '"users","total","13"\r\n' +
      '"leads","applied","4"\r\n' +
      '"leads","saved","30"\r\n' +
      '"leads","total","34"\r\n' +
      '"moderation","total","0"\r\n' +
      '"privacy","received","2"\r\n' +
      '"privacy","total","2"\r\n',
  );
});

test('admin analytics CSV neutralises formula-shaped keys and malformed counts', () => {
  const csv = adminAnalyticsCsv({
    usersByRole: { '=cmd': 1, 'a"b': Number.NaN },
    leadsByStatus: { saved: -3 },
    moderationByStatus: { open: 2.9 },
    privacyByStatus: {},
  });
  assert.ok(csv.includes('"users","\'=cmd","1"'));
  assert.ok(csv.includes('"users","a""b","0"'));
  assert.ok(csv.includes('"leads","saved","0"'));
  assert.ok(csv.includes('"moderation","open","2"'));
});
