/**
 * Talent pipeline board grouping (13.12): applicants grouped by pipeline
 * stage in lifecycle order for the employer dashboard. Only stages that
 * hold at least one applicant are returned, applicant order inside a
 * stage is preserved, and no applicant is dropped or duplicated — the
 * board is a view over the applicant review list, never a second source
 * of truth, and stage moves still go through the pipeline route.
 */
export const recruiterPipelineStageOrder = [
  'sourced',
  'invited',
  'screening',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
] as const;

export type RecruiterPipelineStage = (typeof recruiterPipelineStageOrder)[number];

export interface PipelineBoardGroup<Applicant> {
  stage: RecruiterPipelineStage;
  applicants: Applicant[];
}

export function groupApplicantsByPipelineStage<Applicant extends { pipelineStage: string }>(
  applicants: readonly Applicant[],
): Array<PipelineBoardGroup<Applicant>> {
  return recruiterPipelineStageOrder
    .map((stage) => ({
      stage,
      applicants: applicants.filter((applicant) => applicant.pipelineStage === stage),
    }))
    .filter((group) => group.applicants.length > 0);
}
