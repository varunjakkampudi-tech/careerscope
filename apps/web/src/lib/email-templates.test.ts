import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emailTemplateStage, stageEmailTemplate } from './email-templates';

describe('stage email templates', () => {
  it('maps lead statuses to a template stage', () => {
    assert.equal(emailTemplateStage('saved'), 'saved');
    assert.equal(emailTemplateStage('applied'), 'applied');
    assert.equal(emailTemplateStage('interviewing'), 'interviewing');
    assert.equal(emailTemplateStage('offer'), 'offer');
    assert.equal(emailTemplateStage('rejected'), 'other');
  });

  it('fills role and company without inventing facts', () => {
    for (const status of ['saved', 'applied', 'interviewing', 'offer', 'archived']) {
      const template = stageEmailTemplate(status, 'Frontend Engineer', 'Example Labs');
      assert.match(template.subject, /Frontend Engineer/);
      assert.match(template.body, /Example Labs/);
      assert.match(template.body, /\[Your name\]/);
      assert.doesNotMatch(template.body, /\b\d+ years\b|guarantee|placed|selected for/i);
    }
    const blank = stageEmailTemplate('applied', '  ', '');
    assert.match(blank.body, /the role/);
    assert.match(blank.body, /your team/);
  });
});
