/**
 * System-design practice exercises (11.09). Deterministic catalogue plus a
 * rules-based coverage review of a candidate's written answer. No model or
 * network call, no score and no hiring prediction: the review only reports
 * which expected design sections the answer mentions and which are missing,
 * so the candidate can revise before an interview.
 */

import { answerMentionsTerm } from './interview-preparation.js';

export interface SystemDesignExercise {
  id: string;
  title: string;
  prompt: string;
  constraints: string[];
  /** Worked structure the candidate can follow; not a model answer to copy. */
  structure: string[];
  /** Rubric sections the coverage review looks for, with match terms. */
  rubric: { id: string; label: string; terms: string[] }[];
}

const baseRubric = [
  {
    id: 'requirements',
    label: 'Requirements and scale estimates',
    terms: [
      'requirement',
      'scale',
      'user',
      'requests per',
      'request per',
      'qps',
      'estimate',
      'traffic',
    ],
  },
  {
    id: 'api',
    label: 'API or interface design',
    terms: ['api', 'endpoint', 'interface', 'request', 'response'],
  },
  {
    id: 'data',
    label: 'Data model and storage choice',
    terms: ['database', 'table', 'schema', 'storage', 'postgres', 'redis', 'index'],
  },
  {
    id: 'scaling',
    label: 'Scaling and bottlenecks',
    terms: ['cache', 'queue', 'shard', 'replica', 'load balancer', 'bottleneck', 'scale'],
  },
  {
    id: 'reliability',
    label: 'Reliability and failure handling',
    terms: ['retry', 'timeout', 'failure', 'idempot', 'backup', 'availability', 'fallback'],
  },
  {
    id: 'tradeoffs',
    label: 'Trade-offs and alternatives',
    terms: ['trade-off', 'tradeoff', 'alternative', 'instead', 'consistency', 'latency'],
  },
];

export const SYSTEM_DESIGN_EXERCISES: SystemDesignExercise[] = [
  {
    id: 'url-shortener',
    title: 'Design a URL shortener',
    prompt:
      'Design a service that turns a long URL into a short code and redirects visitors. Cover code generation, collision handling, redirect latency and abuse controls.',
    constraints: ['Reads far outnumber writes', 'Codes must not be guessable in sequence'],
    structure: [
      'Clarify scale',
      'API',
      'Code generation',
      'Storage',
      'Redirect path and caching',
      'Abuse and expiry',
    ],
    rubric: baseRubric,
  },
  {
    id: 'job-feed',
    title: 'Design a job-search feed',
    prompt:
      'Design a feed that shows each candidate relevant new job postings from many sources, deduplicated, with saved-search alerts. Cover ingestion, ranking inputs you can justify, and alert delivery without spam.',
    constraints: ['Source data is untrusted', 'Never auto-apply on behalf of a candidate'],
    structure: [
      'Clarify scale',
      'Ingestion',
      'Deduplication',
      'Index and ranking',
      'Alerts',
      'Privacy',
    ],
    rubric: baseRubric,
  },
  {
    id: 'notifications',
    title: 'Design a notification system',
    prompt:
      'Design email and in-app notifications with per-user preferences, quiet hours, deduplication and delivery tracking. Cover what happens when the email provider is down.',
    constraints: ['No duplicate sends', 'Respect opt-out immediately'],
    structure: [
      'Clarify scale',
      'Event intake',
      'Preferences',
      'Queue and workers',
      'Delivery and retries',
      'Observability',
    ],
    rubric: baseRubric,
  },
  {
    id: 'rate-limiter',
    title: 'Design an API rate limiter',
    prompt:
      'Design rate limiting for a public API: per-user and per-IP limits, burst handling, and clear 429 responses. Cover distributed counting and clock issues.',
    constraints: ['Low added latency', 'Limits must hold across many servers'],
    structure: [
      'Clarify scale',
      'Algorithm choice',
      'Storage',
      'Response contract',
      'Failure mode',
      'Abuse cases',
    ],
    rubric: baseRubric,
  },
  {
    id: 'file-upload',
    title: 'Design private resume uploads',
    prompt:
      'Design private document upload and storage: validation, malware scanning, encrypted storage, owner-only download and deletion. Cover large files and partial uploads.',
    constraints: ['Files are private by default', 'Deletion must remove stored objects'],
    structure: [
      'Clarify scale',
      'Upload flow',
      'Validation',
      'Storage and encryption',
      'Download authorisation',
      'Deletion',
    ],
    rubric: baseRubric,
  },
  {
    id: 'chat',
    title: 'Design a candidate–recruiter chat',
    prompt:
      'Design consent-based messaging where a recruiter can only message a candidate who accepted an invitation. Cover ordering, offline delivery, blocking and reporting.',
    constraints: ['Consent before first message', 'Either side can block and report'],
    structure: [
      'Clarify scale',
      'Consent model',
      'Message flow',
      'Storage and ordering',
      'Offline delivery',
      'Safety controls',
    ],
    rubric: baseRubric,
  },
];

export function getSystemDesignExercise(id: string): SystemDesignExercise | null {
  return SYSTEM_DESIGN_EXERCISES.find((exercise) => exercise.id === id) ?? null;
}

export interface SystemDesignReview {
  exerciseId: string;
  method: 'rules-v1';
  wordCount: number;
  covered: { id: string; label: string }[];
  missing: { id: string; label: string; hint: string }[];
  limitations: string[];
}

/** Coverage review only: mentions are detected by term, quality is not judged. */
export function reviewSystemDesignAnswer(
  exercise: SystemDesignExercise,
  answer: string,
): SystemDesignReview {
  const covered: SystemDesignReview['covered'] = [];
  const missing: SystemDesignReview['missing'] = [];
  for (const section of exercise.rubric) {
    // Whole-word mentions only, like the other preparation reviews:
    // "capital" is not an API and "suitable" is not a table.
    if (section.terms.some((term) => answerMentionsTerm(answer, term))) {
      covered.push({ id: section.id, label: section.label });
    } else {
      missing.push({
        id: section.id,
        label: section.label,
        hint: `Add a short section on ${section.label.toLowerCase()} before you practise aloud.`,
      });
    }
  }
  return {
    exerciseId: exercise.id,
    method: 'rules-v1',
    wordCount: answer.trim() ? answer.trim().split(/\s+/).length : 0,
    covered,
    missing,
    limitations: [
      'Rules-based coverage check, not an AI assessment or hiring prediction.',
      'Mentioning a topic is not the same as designing it well; review each section yourself.',
    ],
  };
}
