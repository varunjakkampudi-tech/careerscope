import '../lib/zod-config';
import { isValidResumeCorrectionValue, type ResumeImportField } from '@careerscope/shared';

export type ResumeCorrectionField = ResumeImportField;

/**
 * Validate a correction against the same field schema used when saving the
 * profile. The rule lives in `@careerscope/shared` so the browser, the API
 * and stored corrections all enforce exactly the same validation.
 */
export function isValidResumeCorrection(field: ResumeCorrectionField, value: string): boolean {
  return isValidResumeCorrectionValue(field, value);
}
