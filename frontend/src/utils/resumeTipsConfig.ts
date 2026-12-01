import api, { API_BASE_URL } from '../services/api';

export interface ResumeTipsConfig {
  title: string;
  tooltip: string;
  intro: string;
  bullets: string[];
  honesty_reminder: string;
  apply_skills_reminder: string;
}

export const DEFAULT_RESUME_TIPS: ResumeTipsConfig = {
  title: 'Tips for a clear resume',
  tooltip:
    'Clear formatting helps read your resume accurately if you choose to auto-fill the form.',
  intro:
    'Uploading a resume is optional. If you upload one, clear formatting helps fill in your form accurately.',
  bullets: [
    'Use a simple one-column layout with clear headings: Education, Skills, Work Experience, Certifications.',
    'Upload a text-based PDF or DOCX, not a blurry photo.',
    'Write dates and job titles clearly, for example "Quality Control Inspector, June 2023 - Present".',
    'List the skills, tools, certifications, and trainings that genuinely apply to you.',
  ],
  honesty_reminder: 'Only include what is true and accurate.',
  apply_skills_reminder:
    'Review every pre-filled field carefully and complete any blank or highlighted fields before continuing.',
};

let cachedTipsPromise: Promise<ResumeTipsConfig> | null = null;

export function clearResumeTipsCache(): void {
  cachedTipsPromise = null;
}

export async function fetchResumeTipsConfig(): Promise<ResumeTipsConfig> {
  if (!cachedTipsPromise) {
    cachedTipsPromise = api
      .get<ResumeTipsConfig>('/system-config/resume-tips')
      .then((res) => {
        const d = res.data;
        if (d && Array.isArray(d.bullets) && d.bullets.length > 0) {
          return {
            ...DEFAULT_RESUME_TIPS,
            ...d,
          };
        }
        return DEFAULT_RESUME_TIPS;
      })
      .catch(() => DEFAULT_RESUME_TIPS);
  }
  return cachedTipsPromise;
}

export function getAtsTemplateDownloadUrl(): string {
  return `${API_BASE_URL.replace(/\/$/, '')}/resumes/ats-template`;
}
