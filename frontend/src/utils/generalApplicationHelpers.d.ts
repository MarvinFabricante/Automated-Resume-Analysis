export const NO_SUITABLE_JOBS_MESSAGE: string;

export function sanitizeRecommendationReasons(reasons: unknown): string[];

export function buildChosenJobFollowupsUrl(jobId: string | number): string;

export function canChooseRecommendedJob(opts?: {
  atApplicationLimit?: boolean;
  jobId?: string | number;
}): boolean;
