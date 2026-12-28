import { describe, expect, it } from 'vitest';
import {
  candidateSeniority,
  levelOf,
  levelToLabel,
  seniorityOf,
  yearsToLevel,
} from './seniority.js';

describe('seniorityOf', () => {
  it('reads the plain labels', () => {
    expect(seniorityOf('Senior Software Engineer')).toBe('senior');
    expect(seniorityOf('Junior Developer')).toBe('junior');
    expect(seniorityOf('Principal Engineer')).toBe('principal');
    expect(seniorityOf('Software Engineering Intern')).toBe('intern');
  });

  it('takes the highest rung when a title names two', () => {
    // "Senior Staff" is a staff-level title, not a senior one.
    expect(seniorityOf('Senior Staff Software Engineer')).toBe('staff');
    expect(seniorityOf('Principal Staff Architect')).toBe('principal');
  });

  it('reads Amazon-style ladder titles', () => {
    expect(seniorityOf('SDE I')).toBe('junior');
    expect(seniorityOf('SDE II')).toBe('senior');
    expect(seniorityOf('SDE III')).toBe('staff');
  });

  it('reads hyphenated SDE levels and L7/L8 ladder levels', () => {
    expect(seniorityOf('SDE-3')).toBe('staff');
    expect(seniorityOf('Software Engineer, SDE-2')).toBe('senior');
    expect(seniorityOf('Software Engineer (L7)')).toBe('principal');
    expect(seniorityOf('Software Engineer (L8)')).toBe('principal');
  });

  it('treats architect and head-of as principal', () => {
    expect(seniorityOf('Solutions Architect')).toBe('principal');
    expect(seniorityOf('Head of Engineering')).toBe('principal');
  });

  it('reads "lead" and "manager" only as engineering leadership titles', () => {
    expect(seniorityOf('Lead Software Engineer')).toBe('staff');
    expect(seniorityOf('Tech Lead')).toBe('staff');
    expect(seniorityOf('Engineering Manager')).toBe('staff');
    expect(seniorityOf('Backend Engineer, Lead')).toBe('staff');
    expect(seniorityOf('Lead Generation Executive')).toBeNull();
    expect(seniorityOf('Account Manager')).toBeNull();
    expect(seniorityOf('Lead Nurturing Specialist')).toBeNull();
  });

  it('reads "fellow" as principal only when it is a title word', () => {
    expect(seniorityOf('Distinguished Fellow')).toBe('principal');
    expect(seniorityOf('Engineering Fellow')).toBe('principal');
    expect(seniorityOf('Fellow, Machine Learning')).toBe('principal');
    expect(seniorityOf('Fellowship Program Coordinator')).toBeNull();
    expect(seniorityOf('Support Engineer for Fellow Travellers App')).toBeNull();
  });

  it('returns null when the title says nothing about level', () => {
    expect(seniorityOf('Software Engineer')).toBeNull();
    expect(seniorityOf('Full Stack Developer')).toBeNull();
  });
});

describe('yearsToLevel', () => {
  it('maps the conventional ladder', () => {
    expect(yearsToLevel(0.5)).toBe('intern');
    expect(yearsToLevel(2)).toBe('junior');
    expect(yearsToLevel(4)).toBe('mid');
    expect(yearsToLevel(7)).toBe('senior');
    expect(yearsToLevel(11)).toBe('staff');
    expect(yearsToLevel(20)).toBe('principal');
  });
});

describe('candidateSeniority', () => {
  it('lets experience raise a modest title', () => {
    // Consultancies hand "Associate" to people with six years behind them.
    expect(candidateSeniority(['Associate Engineer'], 7)).toBe('senior');
  });

  it('lets a title outrank thin experience', () => {
    expect(candidateSeniority(['Staff Engineer'], 3)).toBe('staff');
  });

  it('falls back to years when no title carries a level', () => {
    expect(candidateSeniority(['Full Stack Software Engineer'], 4)).toBe('mid');
  });

  it('handles an empty title list', () => {
    expect(candidateSeniority([], 4)).toBe('mid');
  });

  it('returns unknown when neither title nor experience is known', () => {
    expect(candidateSeniority([], null)).toBeNull();
  });

  it('never reads non-finite years as principal-level experience', () => {
    expect(candidateSeniority([], Number.NaN)).toBeNull();
    expect(candidateSeniority(['Senior Engineer'], Number.NaN)).toBe('senior');
    expect(candidateSeniority([], Number.POSITIVE_INFINITY)).toBeNull();
    expect(yearsToLevel(Number.NaN)).toBeNull();
  });

  it('uses an explicitly stated title when years are unknown', () => {
    expect(candidateSeniority(['Senior Engineer'], null)).toBe('senior');
  });
});

describe('levelToLabel / levelOf', () => {
  it('round-trips every rung', () => {
    for (const label of ['intern', 'junior', 'mid', 'senior', 'staff', 'principal'] as const) {
      expect(levelToLabel(levelOf(label))).toBe(label);
    }
  });

  it('clamps out-of-range levels rather than returning undefined', () => {
    expect(levelToLabel(-4)).toBe('intern');
    expect(levelToLabel(99)).toBe('principal');
  });
});

describe('seniority false positives', () => {
  it('graduate/phase numerals naming an audience or phase are not levels', () => {
    expect(seniorityOf('Graduate Admissions Officer')).toBeNull();
    expect(seniorityOf('Post Graduate Teacher')).toBeNull();
    expect(seniorityOf('Phase III Clinical Coordinator')).toBeNull();
    expect(seniorityOf('Graduate Engineer Trainee')).toBe('junior');
    expect(seniorityOf('Software Engineer III')).toBe('senior');
    expect(seniorityOf('Fresher Hiring Manager')).toBeNull();
  });
  it('NaN level is not a mid-level candidate', () => {
    expect(levelToLabel(Number.NaN)).toBe('intern');
  });
});

describe('explicit junior/intern marker wins over role noun', () => {
  it('junior architect and senior intern read at their marked rung', () => {
    expect(seniorityOf('Junior Solutions Architect')).toBe('junior');
    expect(seniorityOf('Senior Intern')).toBe('intern');
    expect(seniorityOf('Principal Intern')).toBe('intern');
    expect(seniorityOf('Solutions Architect')).toBe('principal');
    expect(seniorityOf('Senior Staff Software Engineer')).toBe('staff');
  });
});

describe('entry-program management titles are not entry level', () => {
  it('managing an internship/graduate programme names the audience, not the rung', () => {
    expect(seniorityOf('Internship Program Manager')).toBeNull();
    expect(seniorityOf('Intern Program Coordinator')).toBeNull();
    expect(seniorityOf('Graduate Programme Manager')).toBeNull();
    expect(seniorityOf('Trainee Program Manager')).toBeNull();
    expect(seniorityOf('Senior Internship Program Manager')).toBe('senior');
    expect(seniorityOf('Head of Internship Program')).toBe('principal');
    expect(seniorityOf('Director, Graduate Program')).toBe('principal');
  });
  it('genuine entry markers still read at their rung', () => {
    expect(seniorityOf('Software Engineer Intern')).toBe('intern');
    expect(seniorityOf('Intern - Software Engineer')).toBe('intern');
    expect(seniorityOf('Graduate Engineer')).toBe('junior');
    expect(seniorityOf('Junior Program Manager')).toBe('junior');
  });
});
