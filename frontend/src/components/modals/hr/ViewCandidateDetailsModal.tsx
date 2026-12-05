import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileText,
  Globe,
  GraduationCap,
  History,
  Layers,
  Lightbulb,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  User,
  Video,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import RequirementEvidence from '../../common/RequirementEvidence';
import { getAssetUrl } from '../../../services/api';
import {
  useGetApplicationByIdQuery,
  useGetApplicationHistoryQuery,
  useGetApplicationInterviewsQuery,
  useGetCandidateInterviewsQuery,
  useRecordApplicationViewedMutation,
  useUndoAutoStatusMutation,
} from '../../../redux/api/apiSlice';
import {
  extractMessageLogs,
  filterAndSortUpcomingInterviews,
  formatUtcLogTimestamp,
  getInterviewSmsStatus,
  isUpcomingInterview,
  mergeInterviewsById,
} from '../../../utils/interviewUtils';
import {
  CriterionStatus,
  getCriterionStatusBadgeStyle,
  resolveCriterionStatus,
} from '../../../utils/criterionStatus';
import {
  computeApplicationTracker,
  getStageIndexForNormalizedStatus,
  normalizeAppStatus,
} from '../../../utils/applicationTracker';
import ApplicationStageTracker from '../../common/ApplicationStageTracker';
import MessageApplicantModal from './MessageApplicantModal';
import AssessmentHRPanel from '../../hr/AssessmentHRPanel';
import Phase7EvaluationHRPanel from '../../hr/Phase7EvaluationHRPanel';
import { getJoinButtonLabel } from '../../../utils/meetingPlatform';
import {
  CompactScoreRing,
  ExpandableSkillChips,
  extractCandidateCertifications,
  formatInterviewSlot,
  formatMonths,
  getCertCategoryBadge,
  getEduLevelBadge,
  getEduStatusBadge,
  getEmpTypeBadge,
  getFitTier,
  getInitials,
} from './candidateDetailsHelpers';

export interface ViewCandidateDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  candidate: any;
  onOpenInterview?: (candidate: any) => void;
  onScheduleInterview?: (candidate: any) => void;
  onUpdateStatus?: (id: string | number, status: string) => Promise<any> | void;
}

type TabType =
  | 'overview'
  | 'skills'
  | 'experience'
  | 'education'
  | 'schedule_calls'
  | 'assessment'
  | 'evaluation'
  | 'recommendations'
  | 'all';

const STATUS_OPTIONS = [
  'Submitted',
  'Under Review',
  'Shortlisted',
  'Interview Scheduled',
  'Interviewed',
  'Passed initial interview',
  'Not Selected',
];

const ViewCandidateDetailsModal: React.FC<ViewCandidateDetailsModalProps> = ({
  isOpen,
  onClose,
  candidate: initialCandidate,
  onOpenInterview,
  onScheduleInterview,
  onUpdateStatus,
}) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [showStatusHistory, setShowStatusHistory] = useState<boolean>(false);
  const [showOtherApps, setShowOtherApps] = useState<boolean>(false);
  const [showFormula, setShowFormula] = useState<boolean>(false);
  const [showMessageModal, setShowMessageModal] = useState<boolean>(false);
  const [imgError, setImgError] = useState<boolean>(false);

  const hasTriggeredViewedRef = useRef<boolean>(false);
  const secondsElapsedRef = useRef<number>(0);
  const hasEngagedRef = useRef<boolean>(false);
  const backdropRef = useRef<HTMLDivElement>(null);

  const candidateAppId = initialCandidate?.id;
  const queryOpts = { refetchOnMountOrArgChange: true, refetchOnFocus: true };
  const { data: fullApplication, refetch: refetchApplication } = useGetApplicationByIdQuery(
    candidateAppId,
    {
      skip: !isOpen || !candidateAppId,
      ...queryOpts,
    }
  );

  const [recordViewed] = useRecordApplicationViewedMutation();
  const { data: statusHistory = [], refetch: refetchHistory } = useGetApplicationHistoryQuery(
    candidateAppId,
    { skip: !isOpen || !candidateAppId, refetchOnMountOrArgChange: true }
  );
  const [undoAutoStatus, { isLoading: isUndoing }] = useUndoAutoStatusMutation();

  const handleUserEngagement = React.useCallback(() => {
    hasEngagedRef.current = true;
  }, []);

  const statusRef = useRef<string>('');
  useEffect(() => {
    statusRef.current = (fullApplication?.status || initialCandidate?.status || '').toUpperCase();
  }, [fullApplication?.status, initialCandidate?.status]);

  // Reset UI state whenever the drawer opens for an application
  useEffect(() => {
    if (isOpen) {
      setActiveTab('overview');
      setShowStatusHistory(false);
      setShowOtherApps(false);
      setShowFormula(false);
      setImgError(false);
      secondsElapsedRef.current = 0;
      hasEngagedRef.current = false;
      hasTriggeredViewedRef.current = false;
    }
  }, [isOpen, candidateAppId]);

  // Lock root html + body scroll cleanly while drawer is open (overrides html { overflow-y: scroll } in index.css)
  useEffect(() => {
    if (!isOpen || !initialCandidate || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.getPropertyValue('overflow');
    const prevHtmlOverflowPriority = html.style.getPropertyPriority('overflow');
    const prevHtmlOverflowY = html.style.getPropertyValue('overflow-y');
    const prevHtmlOverflowYPriority = html.style.getPropertyPriority('overflow-y');
    const prevHtmlOverscroll = html.style.getPropertyValue('overscroll-behavior');
    const prevBodyOverflow = body.style.getPropertyValue('overflow');
    const prevBodyOverflowY = body.style.getPropertyValue('overflow-y');
    const prevBodyOverscroll = body.style.getPropertyValue('overscroll-behavior');

    html.style.setProperty('overflow', 'hidden', 'important');
    html.style.setProperty('overflow-y', 'hidden', 'important');
    html.style.setProperty('overscroll-behavior', 'none');
    body.style.setProperty('overflow', 'hidden', 'important');
    body.style.setProperty('overflow-y', 'hidden', 'important');
    body.style.setProperty('overscroll-behavior', 'none');

    return () => {
      if (prevHtmlOverflow) {
        html.style.setProperty('overflow', prevHtmlOverflow, prevHtmlOverflowPriority);
      } else {
        html.style.removeProperty('overflow');
      }
      if (prevHtmlOverflowY) {
        html.style.setProperty('overflow-y', prevHtmlOverflowY, prevHtmlOverflowYPriority);
      } else {
        html.style.removeProperty('overflow-y');
      }
      if (prevHtmlOverscroll) {
        html.style.setProperty('overscroll-behavior', prevHtmlOverscroll);
      } else {
        html.style.removeProperty('overscroll-behavior');
      }
      if (prevBodyOverflow) {
        body.style.setProperty('overflow', prevBodyOverflow);
      } else {
        body.style.removeProperty('overflow');
      }
      if (prevBodyOverflowY) {
        body.style.setProperty('overflow-y', prevBodyOverflowY);
      } else {
        body.style.removeProperty('overflow-y');
      }
      if (prevBodyOverscroll) {
        body.style.setProperty('overscroll-behavior', prevBodyOverscroll);
      } else {
        body.style.removeProperty('overscroll-behavior');
      }
    };
  }, [isOpen, initialCandidate]);

  // Block wheel/touch scrolling on the dimmed backdrop itself (mobile Safari & trackpad guard)
  useEffect(() => {
    if (!isOpen || !initialCandidate) return;
    const backdropEl = backdropRef.current;
    if (!backdropEl) return;

    const blockScroll = (e: Event) => {
      e.preventDefault();
    };
    backdropEl.addEventListener('wheel', blockScroll, { passive: false });
    backdropEl.addEventListener('touchmove', blockScroll, { passive: false });
    return () => {
      backdropEl.removeEventListener('wheel', blockScroll);
      backdropEl.removeEventListener('touchmove', blockScroll);
    };
  }, [isOpen, initialCandidate]);

  // Handle Escape key to close drawer (ignored while nested message modal is open)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showMessageModal) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, showMessageModal, onClose]);

  // Automatic status update: Submitted -> Under Review after >= 8s of visible, focused engagement
  useEffect(() => {
    if (!isOpen || !candidateAppId) return;

    const interval = setInterval(() => {
      const isVisible = typeof document !== 'undefined' && document.visibilityState === 'visible';
      const isFocused =
        typeof document !== 'undefined' && (document.hasFocus ? document.hasFocus() : true);

      if (isVisible && isFocused) {
        secondsElapsedRef.current += 1;
        const norm = (statusRef.current || '').trim().toUpperCase();
        const isSubmitted = !norm || norm === 'SUBMITTED' || norm === 'PENDING';

        if (
          secondsElapsedRef.current >= 8 &&
          hasEngagedRef.current &&
          isSubmitted &&
          !hasTriggeredViewedRef.current
        ) {
          hasTriggeredViewedRef.current = true;
          recordViewed({
            id: candidateAppId,
            view_duration_seconds: secondsElapsedRef.current,
            visible_focused: true,
            engaged: true,
          })
            .unwrap()
            .then(() => {
              refetchHistory();
              refetchApplication();
            })
            .catch(() => {
              // Silent fallback for non-blocking engagement telemetry
            });
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, candidateAppId, recordViewed, refetchHistory, refetchApplication]);

  const resolvedEmailSource = fullApplication || initialCandidate;
  const rawCandidateEmail = String(
    resolvedEmailSource?.email || resolvedEmailSource?.candidate_email || ''
  ).trim();
  const validCandidateEmail =
    rawCandidateEmail &&
    rawCandidateEmail !== 'Not provided' &&
    rawCandidateEmail !== 'N/A' &&
    rawCandidateEmail.includes('@')
      ? rawCandidateEmail
      : '';

  const { data: appInterviews = [], isLoading: isLoadingAppInterviews } =
    useGetApplicationInterviewsQuery(candidateAppId, {
      skip: !isOpen || !candidateAppId,
      ...queryOpts,
    });
  const { data: emailInterviews = [], isLoading: isLoadingEmailInterviews } =
    useGetCandidateInterviewsQuery(validCandidateEmail, {
      skip: !isOpen || !validCandidateEmail,
      ...queryOpts,
    });

  const candidate = useMemo(
    () => (fullApplication ? { ...initialCandidate, ...fullApplication } : initialCandidate),
    [fullApplication, initialCandidate]
  );

  const matchedSkills: string[] = useMemo(
    () => (Array.isArray(candidate?.matched_skills) ? candidate.matched_skills : []),
    [candidate?.matched_skills]
  );
  const matchedSkillSet = useMemo(
    () => new Set(matchedSkills.map((s) => String(s).trim().toLowerCase())),
    [matchedSkills]
  );

  if (!isOpen || !initialCandidate) return null;

  const allCandidateInterviews = mergeInterviewsById(appInterviews, emailInterviews);
  const trackerInterviews = allCandidateInterviews.filter((iv: any) =>
    candidateAppId != null && iv?.job_application_id != null
      ? Number(iv.job_application_id) === Number(candidateAppId)
      : appInterviews.includes(iv)
  );
  const upcomingInterviews = filterAndSortUpcomingInterviews(allCandidateInterviews);
  const pastOrCompletedInterviews = allCandidateInterviews.filter((iv) => !isUpcomingInterview(iv));
  const messageLogs = extractMessageLogs(
    allCandidateInterviews,
    [],
    candidate.phone,
    candidate.email || candidate.candidate_email
  );
  const queuedSmsCount = messageLogs.filter(
    (m) => m.channel === 'SMS' && m.status !== 'FAILED'
  ).length;
  const failedSmsCount = messageLogs.filter(
    (m) => m.channel === 'SMS' && m.status === 'FAILED'
  ).length;
  const isLoadingHistory = isLoadingAppInterviews || isLoadingEmailInterviews;

  const handleCopy = (text?: string, field?: string) => {
    if (!text || text === 'N/A' || !field) return;
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleInterviewAction = onOpenInterview || onScheduleInterview;

  // Normalized Candidate Identity
  const candidateName = candidate.name || candidate.candidate_name || 'Candidate';
  const candidateRole =
    candidate.preferredJob || candidate.job_title || candidate.job?.job_title || 'Position Applied';
  const candidateDept = candidate.jobDepartment || candidate.job?.department || '';
  const candidateLocation = candidate.location || '';
  const candidateEmail = candidate.email || candidate.candidate_email || '';
  const candidatePhone = candidate.phone || '';
  const candidateCompany = candidate.company || '';
  const resolvedProfileImage = candidate.profileImage || candidate.profile_image_url || '';
  const resolvedResumeUrl = candidate.resumeUrl || candidate.resume_url || '';
  const currentStatus = candidate.status || 'Submitted';
  const normalizedStatus = normalizeAppStatus(currentStatus);

  const jobHasAssessmentForTracker =
    candidate.job || fullApplication?.job
      ? Boolean(
          candidate.job?.assessment_form_url ||
            fullApplication?.job?.assessment_form_url ||
            candidate.job?.job_has_assessment ||
            fullApplication?.job?.job_has_assessment
        )
      : true;

  const tracker = computeApplicationTracker({
    status: currentStatus,
    statusHistory,
    interviews: trackerInterviews,
    jobHasAssessment: jobHasAssessmentForTracker,
    createdAt: candidate.created_at || candidate.date,
    resolvedAt: candidate.resolved_at || candidate.updated_at,
  });

  const isWithdrawn = tracker.isWithdrawn;
  const canScheduleInterview = !isWithdrawn && !tracker.isResolved;
  const currentStageIdx = getStageIndexForNormalizedStatus(normalizedStatus);

  const selectStatusValue =
    normalizedStatus === 'SUBMITTED'
      ? 'Submitted'
      : normalizedStatus === 'UNDER REVIEW'
        ? 'Under Review'
        : normalizedStatus === 'SHORTLISTED'
          ? 'Shortlisted'
          : normalizedStatus === 'INTERVIEW SCHEDULED'
            ? 'Interview Scheduled'
            : normalizedStatus === 'INTERVIEWED'
              ? 'Interviewed'
              : normalizedStatus === 'PASSED INITIAL INTERVIEW'
                ? 'Passed initial interview'
                : normalizedStatus === 'NOT SELECTED'
                  ? 'Not Selected'
                  : currentStatus;

  // Score Derivation & Weighted Formulation
  const rawMatchScore = Number(candidate.matchScore ?? candidate.match_score ?? 0);
  const rawSkillsScore = Number(candidate.skillsScore ?? candidate.skills_score ?? 0);
  const rawExperienceScore = Number(candidate.experienceScore ?? candidate.experience_score ?? 0);
  const rawEducationScore = Number(candidate.educationScore ?? candidate.education_score ?? 0);
  const rawCertsScore = candidate.certificationsScore ?? candidate.certifications_score;
  const rawCertsNumeric = Number(rawCertsScore ?? 0);

  const matchScore = Math.round(rawMatchScore);
  const skillsScore = Math.round(rawSkillsScore);
  const experienceScore = Math.round(rawExperienceScore);
  const educationScore = Math.round(rawEducationScore);

  const skillsStatus = resolveCriterionStatus({
    explicitStatus: candidate.skills_status,
    reason: candidate.skills_reason,
    score: skillsScore,
  });
  const expStatus = resolveCriterionStatus({
    explicitStatus: candidate.experience_status,
    reason: candidate.experience_reason,
    score: experienceScore,
    isBelowMinimum: Boolean(candidate.experience_below_minimum || candidate.experience_gaps),
  });
  const eduStatus = resolveCriterionStatus({
    explicitStatus: candidate.education_status,
    reason: candidate.education_reason,
    score: educationScore,
  });
  const certsStatus = resolveCriterionStatus({
    explicitStatus: candidate.certifications_status,
    reason: candidate.certifications_reason,
    score: rawCertsNumeric,
  });

  const appliedWeights = candidate.applied_weights || {
    skills: 40,
    experience: 30,
    education: 15,
    certifications: 10,
    completeness: 5,
  };
  const rawWSkills = Number(appliedWeights.skills ?? 40);
  const rawWExp = Number(appliedWeights.experience ?? 30);
  const rawWEdu = Number(appliedWeights.education ?? 15);
  const rawWCerts = Number(appliedWeights.certifications ?? 10);
  const rawWComp = Number(appliedWeights.completeness ?? 5);
  const rawWeightSum = rawWSkills + rawWExp + rawWEdu + rawWCerts + rawWComp || 100;

  const wSkillsPct = Math.round((rawWSkills / rawWeightSum) * 100);
  const wExpPct = Math.round((rawWExp / rawWeightSum) * 100);
  const wEduPct = Math.round((rawWEdu / rawWeightSum) * 100);
  const wCertsPct = Math.round((rawWCerts / rawWeightSum) * 100);
  const wCompPct = Math.round((rawWComp / rawWeightSum) * 100);

  const explicitCompleteness = candidate.completenessScore ?? candidate.completeness_score;
  const nonCompWeighted =
    (rawSkillsScore * rawWSkills +
      rawExperienceScore * rawWExp +
      rawEducationScore * rawWEdu +
      rawCertsNumeric * rawWCerts) /
    rawWeightSum;
  let rawCompletenessScore: number;
  if (explicitCompleteness !== null && explicitCompleteness !== undefined) {
    rawCompletenessScore = Number(explicitCompleteness);
  } else if (rawMatchScore > 0 && rawWComp > 0) {
    const implied = ((rawMatchScore - nonCompWeighted) * rawWeightSum) / rawWComp;
    rawCompletenessScore =
      implied >= -0.5 && implied <= 100.5 ? Math.max(0, Math.min(100, implied)) : 100;
  } else {
    rawCompletenessScore = 100;
  }
  const completenessScore = Math.round(rawCompletenessScore);

  const exactContributions = [
    (rawSkillsScore * rawWSkills) / rawWeightSum,
    (rawExperienceScore * rawWExp) / rawWeightSum,
    (rawEducationScore * rawWEdu) / rawWeightSum,
    (rawCertsNumeric * rawWCerts) / rawWeightSum,
    (rawCompletenessScore * rawWComp) / rawWeightSum,
  ];
  const exactTotal = exactContributions.reduce((acc, v) => acc + v, 0);

  const allocateIntegerContributions = (exact: number[], targetTotal: number): number[] => {
    const result = exact.map((v) => Math.floor(Math.max(0, v)));
    let diff = targetTotal - result.reduce((a, b) => a + b, 0);
    if (diff > 0) {
      const rankedUp = exact
        .map((v, idx) => ({ idx, rem: Math.max(0, v) - Math.floor(Math.max(0, v)) }))
        .sort((a, b) => b.rem - a.rem);
      for (let i = 0; i < rankedUp.length && diff > 0; i++) {
        result[rankedUp[i].idx] += 1;
        diff -= 1;
      }
    } else if (diff < 0) {
      const rankedDown = exact
        .map((v, idx) => ({ idx, rem: Math.max(0, v) - Math.floor(Math.max(0, v)) }))
        .sort((a, b) => a.rem - b.rem);
      for (let i = 0; i < rankedDown.length && diff < 0; i++) {
        if (result[rankedDown[i].idx] > 0) {
          result[rankedDown[i].idx] -= 1;
          diff += 1;
        }
      }
    }
    return result;
  };

  const integerContributions =
    Math.abs(exactTotal - rawMatchScore) <= 2.5
      ? allocateIntegerContributions(exactContributions, matchScore)
      : exactContributions.map((v) => Math.round(v));

  const [
    skillsContribution,
    experienceContribution,
    educationContribution,
    certsContribution,
    compContribution,
  ] = integerContributions;
  const calculatedContributionTotal =
    skillsContribution +
    experienceContribution +
    educationContribution +
    certsContribution +
    compContribution;

  const strengths: string[] = candidate.strengths || [];
  const weaknesses: string[] = candidate.weaknesses || [];
  const missingSkills: string[] = candidate.missing_skills || [];
  const candidateSkills: string[] =
    candidate.skills && candidate.skills.length > 0 ? candidate.skills : matchedSkills;

  const rawRecommendations: string[] = Array.isArray(candidate.recommendations)
    ? candidate.recommendations
    : [];
  const legacyApplicantRecPattern =
    /to your resume|tailor your resume|maximize ats|consider taking online courses|improve your candidacy|ensure your certifications section|so the ats can|to bridge the \d+(?:\.\d+)?-year gap|your resume reflects/i;
  const recommendations: string[] = rawRecommendations.filter(
    (rec) =>
      typeof rec === 'string' && rec.trim().length > 0 && !legacyApplicantRecPattern.test(rec)
  );
  const recommendedPositions: any[] = Array.isArray(candidate.recommended_positions)
    ? candidate.recommended_positions
    : [];

  const extractedCertifications = extractCandidateCertifications(candidate);
  const fitTier = getFitTier(matchScore);
  const fallbackAssessment = [
    candidate.skills_reason,
    candidate.experience_reason,
    candidate.education_reason,
  ]
    .filter(Boolean)
    .join(' ');

  const source = candidate.source || fullApplication?.source || 'Online';
  const isImported = !source.toLowerCase().includes('online');
  const importOrigin = candidate.import_origin || fullApplication?.import_origin;

  const otherApplications: any[] = Array.isArray(fullApplication?.other_applications)
    ? fullApplication.other_applications
    : [];

  const pillarRows = [
    {
      key: 'skills',
      label: 'Skills Alignment',
      score: skillsScore,
      weight: wSkillsPct,
      contribution: skillsContribution,
      status: skillsStatus,
      reason: candidate.skills_reason,
      barColor: 'bg-blue-500',
      icon: Zap,
      iconColor: 'text-blue-600',
    },
    {
      key: 'experience',
      label: 'Experience Fit',
      score: experienceScore,
      weight: wExpPct,
      contribution: experienceContribution,
      status: expStatus,
      reason: candidate.experience_reason,
      barColor: 'bg-violet-500',
      icon: Briefcase,
      iconColor: 'text-violet-600',
    },
    {
      key: 'education',
      label: 'Education Level',
      score: educationScore,
      weight: wEduPct,
      contribution: educationContribution,
      status: eduStatus,
      reason: candidate.education_reason,
      barColor: 'bg-amber-500',
      icon: GraduationCap,
      iconColor: 'text-amber-600',
    },
    {
      key: 'certifications',
      label: 'Certifications & Licenses',
      score: Math.round(rawCertsNumeric),
      weight: wCertsPct,
      contribution: certsContribution,
      status: certsStatus,
      reason: candidate.certifications_reason,
      barColor: 'bg-rose-500',
      icon: Award,
      iconColor: 'text-rose-600',
    },
    {
      key: 'completeness',
      label: 'Resume Completeness',
      score: completenessScore,
      weight: wCompPct,
      contribution: compContribution,
      status: null as CriterionStatus | null,
      reason: undefined as string | undefined,
      barColor: 'bg-emerald-500',
      icon: ShieldCheck,
      iconColor: 'text-emerald-600',
    },
  ];

  const tabs: {
    id: TabType;
    label: string;
    count?: number;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }[] = [
    { id: 'overview', label: 'Overview', icon: Target },
    {
      id: 'skills',
      label: 'Skills',
      count: missingSkills.length || undefined,
      icon: Zap,
    },
    {
      id: 'experience',
      label: 'Experience',
      count: candidate.work_experiences?.length || undefined,
      icon: Briefcase,
    },
    {
      id: 'education',
      label: 'Education',
      count: (candidate.education_entries?.length || 0) + extractedCertifications.length || undefined,
      icon: GraduationCap,
    },
    {
      id: 'schedule_calls',
      label: 'Interviews',
      count: upcomingInterviews.length + messageLogs.length || undefined,
      icon: Calendar,
    },
    { id: 'assessment', label: 'Assessment', icon: CheckCircle },
    { id: 'evaluation', label: 'Decision & Offer', icon: BarChart3 },
    {
      id: 'recommendations',
      label: 'Recommendations',
      count: recommendations.length + recommendedPositions.length || undefined,
      icon: Lightbulb,
    },
    { id: 'all', label: 'Full Report', icon: BookOpen },
  ];

  const effectiveStrengths =
    strengths.length > 0
      ? strengths
      : [
          skillsStatus === 'Meets requirement' || skillsStatus === 'Exceeds requirement'
            ? candidate.skills_reason
            : '',
          expStatus === 'Meets requirement' || expStatus === 'Exceeds requirement'
            ? candidate.experience_reason
            : '',
          eduStatus === 'Meets requirement' || eduStatus === 'Exceeds requirement'
            ? candidate.education_reason
            : '',
          certsStatus === 'Meets requirement' || certsStatus === 'Exceeds requirement'
            ? candidate.certifications_reason
            : '',
        ]
          .filter(Boolean)
          .slice(0, 4);

  const effectiveWeaknesses =
    weaknesses.length > 0
      ? weaknesses
      : [
          (skillsStatus === 'Does not meet' || skillsStatus === 'Partially meets') &&
          missingSkills.length
            ? `Missing required skills: ${missingSkills.slice(0, 3).join(', ')}.`
            : '',
          (expStatus === 'Does not meet' || expStatus === 'Partially meets') &&
          candidate.experience_gaps
            ? `Experience gap: ${candidate.experience_gaps}`
            : '',
          (eduStatus === 'Does not meet' || eduStatus === 'Partially meets') &&
          candidate.education_reason
            ? candidate.education_reason
            : '',
          (certsStatus === 'Does not meet' || certsStatus === 'Partially meets') &&
          candidate.certifications_reason
            ? candidate.certifications_reason
            : '',
        ]
          .filter(Boolean)
          .slice(0, 4);

  const renderRecommendedPositions = (compact: boolean) => {
    const displayedPositions = compact ? recommendedPositions.slice(0, 3) : recommendedPositions;

    return (
      <section
        data-testid={compact ? 'overview-recommended-positions' : 'recommendations-recommended-positions'}
        className="bg-white border border-slate-200/85 rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <TrendingUp size={15} />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-950">
                Recommended Alternative Positions ({recommendedPositions.length})
              </h4>
              <p className="text-xs text-slate-500">
                Other active openings ranked by candidate resume fit
              </p>
            </div>
          </div>

          {compact && recommendedPositions.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('recommendations')}
              className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
            >
              View all &rarr;
            </button>
          )}
        </div>

        {displayedPositions.length > 0 ? (
          <div className="space-y-3">
            {displayedPositions.map((pos: any) => {
              const pct = Math.round(Number(pos.match_percentage ?? 0));
              const tier = getFitTier(pct);
              const matchedList: string[] = Array.isArray(pos.matched_skills)
                ? pos.matched_skills
                : [];
              return (
                <div
                  key={pos.id ?? pos.job_id}
                  className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:border-slate-300 transition-colors space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="text-sm font-semibold text-slate-900">{pos.job_title}</h5>
                        {pos.already_applied && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            Already Applied
                            {pos.existing_application_status
                              ? ` · ${pos.existing_application_status}`
                              : ''}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {[pos.department, pos.location, pos.job_id].filter(Boolean).join(' · ')}
                      </p>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold border shrink-0 tabular-nums ${tier.badgeBg} ${tier.badgeText} ${tier.badgeBorder}`}
                    >
                      {pct}% · {pos.match_level || tier.label}
                    </span>
                  </div>

                  {!compact && (
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                        Skills <strong className="text-blue-700">{Math.round(Number(pos.skills_score ?? 0))}%</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                        Experience <strong className="text-violet-700">{Math.round(Number(pos.experience_score ?? 0))}%</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                        Education <strong className="text-amber-700">{Math.round(Number(pos.education_score ?? 0))}%</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                        Certifications <strong className="text-rose-700">{Math.round(Number(pos.certifications_score ?? 0))}%</strong>
                      </span>
                    </div>
                  )}

                  {pos.reason && (
                    <p className="text-xs text-slate-600 leading-relaxed">{pos.reason}</p>
                  )}

                  {matchedList.length > 0 && (
                    <ExpandableSkillChips skills={matchedList} initialCount={compact ? 4 : 6} />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500 py-2">
            No other active positions currently meet the match threshold based on this candidate&apos;s profile.
          </p>
        )}
      </section>
    );
  };

  const renderScheduleAndCallHistory = (compact: boolean) => {
    const displayedUpcoming = compact ? upcomingInterviews.slice(0, 3) : upcomingInterviews;
    const displayedPast = compact ? [] : pastOrCompletedInterviews;
    const displayedMessages = compact ? messageLogs.slice(0, 4) : messageLogs;

    return (
      <div className="space-y-4">
        {/* Upcoming Interviews */}
        <section
          data-testid={compact ? 'overview-upcoming-interviews' : 'candidate-profile-interviews'}
          className="bg-white border border-slate-200/85 rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-[#D10043] shrink-0">
                <Calendar size={15} />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-950">
                  Upcoming Interviews ({upcomingInterviews.length})
                </h4>
                <p className="text-xs text-slate-500">
                  Scheduled evaluation sessions for {candidateName}
                </p>
              </div>
            </div>

            {compact && (upcomingInterviews.length > 0 || messageLogs.length > 0) && (
              <button
                type="button"
                onClick={() => setActiveTab('schedule_calls')}
                className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
              >
                View full history &rarr;
              </button>
            )}
          </div>

          {isLoadingHistory ? (
            <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
          ) : displayedUpcoming.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                No upcoming interviews scheduled for this candidate yet.
              </p>
              {handleInterviewAction && canScheduleInterview && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    handleInterviewAction(candidate);
                  }}
                  className="h-8 px-3 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Schedule Interview
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {displayedUpcoming.map((iv: any) => {
                const ivSmsStatus = getInterviewSmsStatus(iv);
                const isSmsFailed = ivSmsStatus === 'FAILED';
                return (
                  <div
                    key={iv.id}
                    data-testid="candidate-upcoming-interview-item"
                    className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-slate-900">
                          {iv.title || 'Interview Session'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-[#D10043] border border-rose-200/80">
                          {iv.status || 'Scheduled'}
                        </span>
                        {ivSmsStatus && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                              isSmsFailed
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            SMS: {ivSmsStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 font-medium flex items-center gap-1.5">
                        <Clock size={12} className="text-[#D10043] shrink-0" />
                        <span>{formatInterviewSlot(iv.start_time, iv.end_time)}</span>
                      </p>
                      {iv.interviewer_name && (
                        <p className="text-xs text-slate-500 flex items-center gap-1.5">
                          <User size={12} className="text-slate-400 shrink-0" />
                          <span>Interviewer: {iv.interviewer_name}</span>
                        </p>
                      )}
                    </div>

                    {iv.meeting_link && (
                      <a
                        href={iv.meeting_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold shrink-0 whitespace-nowrap"
                      >
                        <Video size={13} />
                        <span>{getJoinButtonLabel(iv.meeting_link, iv.platform)}</span>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {displayedPast.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Past / Completed Interviews ({displayedPast.length})
              </p>
              <div className="space-y-1.5">
                {displayedPast.map((iv: any) => (
                  <div
                    key={iv.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800">
                      {iv.title || 'Interview Session'}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">
                        {formatInterviewSlot(iv.start_time, iv.end_time)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200/80 text-slate-700">
                        {iv.status || 'Completed'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Message Logs */}
        <section
          data-testid={compact ? 'overview-message-logs' : 'candidate-profile-message-logs'}
          className="bg-white border border-slate-200/85 rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
                <MessageSquare size={15} />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-950">
                  Message &amp; Notification Logs ({messageLogs.length})
                </h4>
                <p className="text-xs text-slate-500">
                  SMS interview alerts, notifications, and delivery status
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {queuedSmsCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 size={11} />
                  <span>SMS Sent/Queued ({queuedSmsCount})</span>
                </span>
              )}
              {failedSmsCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                  <AlertTriangle size={11} />
                  <span>SMS Failed ({failedSmsCount})</span>
                </span>
              )}
            </div>
          </div>

          {isLoadingHistory ? (
            <div className="h-14 rounded-xl bg-slate-100 animate-pulse" />
          ) : displayedMessages.length === 0 ? (
            <p className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500">
              No SMS or notification messages recorded for this candidate yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {displayedMessages.map((msg, idx) => {
                const isFailed = msg.status === 'FAILED';
                return (
                  <div
                    key={msg.id || `msg-${idx}`}
                    data-testid="candidate-message-log-item"
                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs ${
                      isFailed
                        ? 'bg-rose-50/60 border-rose-200'
                        : 'bg-slate-50/70 border-slate-200/70'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-slate-900">{msg.label}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            msg.channel === 'SMS'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {msg.channel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border inline-flex items-center gap-1 ${
                            isFailed
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {isFailed ? <AlertTriangle size={10} /> : <Check size={10} />}
                          <span>
                            {msg.status || (msg.channel === 'SMS' ? 'Queued' : 'Delivered')}
                          </span>
                        </span>
                      </div>
                      <p className="text-slate-500">
                        To {msg.recipient}
                        {msg.interview_title ? ` · ${msg.interview_title}` : ''}
                      </p>
                      {msg.details && (
                        <p className={`leading-relaxed ${isFailed ? 'text-rose-700 font-medium' : 'text-slate-600'}`}>
                          {msg.details}
                        </p>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono shrink-0">
                      {formatUtcLogTimestamp(msg.created_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  };

  const drawerMarkup = (
    <div className="fixed inset-0 z-[60] flex justify-end overflow-hidden overscroll-none">
      <Helmet>
        <title>{candidateName} | Application Details - Mariwasa Recruitment</title>
      </Helmet>

      {/* Subtle Dimmed Backdrop (Click to Close, Scroll Blocked) */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px] transition-opacity touch-none overscroll-none"
      />

      {/* Right-Side Executive Slide-Over Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Application details for ${candidateName}`}
        onClick={handleUserEngagement}
        onMouseMove={handleUserEngagement}
        onKeyDown={handleUserEngagement}
        className="relative z-10 w-full max-w-[920px] xl:max-w-[980px] h-full bg-white shadow-[-16px_0_48px_rgba(15,23,42,0.16)] border-l border-slate-200/90 flex flex-col overflow-hidden overscroll-contain animate-in slide-in-from-right duration-200"
      >
        {/* ═══════ 1. STICKY TOP UTILITY BAR ═══════ */}
        <header className="px-5 sm:px-6 py-3 border-b border-slate-200/80 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-slate-500 font-mono">
              APP-{candidate.id}
            </span>
            <span className="text-slate-300">·</span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                isImported
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
              title={isImported ? `Imported: ${importOrigin || 'Walk-in'}` : 'Online application'}
            >
              {isImported ? <FileText size={10} /> : <Globe size={10} />}
              <span>
                {isImported ? `Imported${importOrigin ? ` · ${importOrigin}` : ''}` : 'Online'}
              </span>
            </span>
            {candidate.ai_powered && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-50 text-violet-700 border border-violet-200/80 whitespace-nowrap">
                <Sparkles size={10} />
                <span>AI Verified</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onUpdateStatus && (
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="drawer-status-select"
                  className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  Stage
                </label>
                {isWithdrawn ? (
                  <span
                    data-testid="hr-withdrawn-badge"
                    className="inline-flex items-center px-2.5 h-8 bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold"
                  >
                    Withdrawn
                  </span>
                ) : (
                  <div className="relative">
                    <select
                      id="drawer-status-select"
                      value={selectStatusValue}
                      onChange={(e) => onUpdateStatus(candidate.id, e.target.value)}
                      className="h-8 pl-2.5 pr-7 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#D10043] appearance-none cursor-pointer transition-colors"
                    >
                      {STATUS_OPTIONS.map((st) => {
                        const optIdx = getStageIndexForNormalizedStatus(normalizeAppStatus(st));
                        const isBackward =
                          currentStageIdx >= 0 &&
                          optIdx >= 0 &&
                          optIdx < currentStageIdx &&
                          st !== 'Not Selected';
                        return (
                          <option key={st} value={st} disabled={isBackward}>
                            {st}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDown
                      size={13}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                  </div>
                )}

                {!isWithdrawn &&
                  statusHistory.length > 0 &&
                  statusHistory[0]?.change_type === 'auto' &&
                  statusHistory[0]?.can_undo && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await undoAutoStatus(candidateAppId).unwrap();
                          refetchHistory();
                        } catch (err) {
                          console.error('Failed to undo auto status:', err);
                        }
                      }}
                      disabled={isUndoing}
                      title={`Revert automatic change back to ${statusHistory[0]?.old_status}`}
                      className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw size={12} className={isUndoing ? 'animate-spin' : ''} />
                      <span>Undo</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setShowStatusHistory((prev) => !prev)}
                  title="View status change history"
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    showStatusHistory
                      ? 'bg-rose-50 text-[#D10043] border-rose-200'
                      : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                  }`}
                >
                  <History size={13} />
                  <span>History ({statusHistory.length})</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              title="Print report"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 hover:text-slate-900 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <Printer size={13} />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close application details drawer"
              title="Close (Esc)"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Collapsible Status Audit History Panel */}
        {showStatusHistory && (
          <div className="bg-slate-50 border-b border-slate-200 px-5 sm:px-6 py-4 shrink-0">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <History size={15} className="text-slate-700" />
                <h4 className="text-xs font-semibold text-slate-900">
                  Status Audit History
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowStatusHistory(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {tracker.skippedStageKeys.length > 0 && (
              <div className="mb-3 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
                Earlier stages skipped by HR (
                {tracker.skippedStageKeys
                  .map((k) =>
                    k === 'shortlisted'
                      ? 'Shortlisted'
                      : k === 'under_review'
                        ? 'Under Review'
                        : k
                  )
                  .join(', ')}
                ) are marked completed on the timeline.
              </div>
            )}

            {statusHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-1">No status changes recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {statusHistory.map((item: any, idx: number) => (
                  <div
                    key={item.id || idx}
                    className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                        {item.old_status}
                      </span>
                      <span className="text-slate-400">&rarr;</span>
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
                        {item.new_status}
                      </span>
                      <span className="text-slate-500">
                        {item.reason || item.change_type}
                        {item.changed_by ? ` · ${item.changed_by}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {new Date(item.created_at).toLocaleString()}
                      </span>
                      {item.can_undo && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await undoAutoStatus(candidateAppId).unwrap();
                              refetchHistory();
                            } catch (e) {
                              console.error(e);
                            }
                          }}
                          disabled={isUndoing}
                          className="px-2 py-0.5 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md cursor-pointer"
                        >
                          Undo
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ═══════ 2. EXECUTIVE CANDIDATE HERO STRIP ═══════ */}
        <div className="px-5 sm:px-6 py-4 bg-slate-50/75 border-b border-slate-200/80 shrink-0 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {/* Candidate Identity & Contact */}
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <div className="w-14 h-14 rounded-2xl overflow-hidden border border-slate-200/90 bg-gradient-to-br from-rose-50 to-slate-100 flex items-center justify-center shrink-0 shadow-2xs">
                {resolvedProfileImage && !imgError ? (
                  <img
                    src={getAssetUrl(resolvedProfileImage)}
                    alt={candidateName}
                    className="w-full h-full object-cover"
                    onError={() => setImgError(true)}
                  />
                ) : (
                  <span className="text-lg font-semibold text-[#D10043]">
                    {getInitials(candidateName)}
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h2 className="text-lg sm:text-xl font-semibold text-slate-950 tracking-tight leading-snug break-words">
                  {candidateName}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-sm">
                  <span className="font-medium text-slate-800 inline-flex items-center gap-1.5">
                    <Briefcase size={13} className="text-[#D10043] shrink-0" />
                    <span>{candidateRole}</span>
                  </span>
                  {candidateDept && (
                    <span className="text-xs text-slate-500">· {candidateDept}</span>
                  )}
                </div>

                {/* Clean Inline Contact Metadata */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-600">
                  {candidateEmail && candidateEmail !== 'Not provided' && (
                    <span className="inline-flex items-center gap-1.5">
                      <Mail size={12} className="text-slate-400 shrink-0" />
                      <span className="break-all">{candidateEmail}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(candidateEmail, 'email')}
                        title="Copy email"
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {copiedField === 'email' ? (
                          <Check size={11} className="text-emerald-600" />
                        ) : (
                          <Copy size={11} />
                        )}
                      </button>
                    </span>
                  )}
                  {candidatePhone && candidatePhone !== 'Not provided' && (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <Phone size={12} className="text-slate-400 shrink-0" />
                      <span>{candidatePhone}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(candidatePhone, 'phone')}
                        title="Copy phone"
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {copiedField === 'phone' ? (
                          <Check size={11} className="text-emerald-600" />
                        ) : (
                          <Copy size={11} />
                        )}
                      </button>
                    </span>
                  )}
                  {candidateLocation && candidateLocation !== 'Location Not Specified' && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={12} className="text-slate-400 shrink-0" />
                      <span>{candidateLocation}</span>
                    </span>
                  )}
                  {candidateCompany &&
                    candidateCompany !== 'Not provided' &&
                    candidateCompany !== 'N/A' && (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <Building2 size={12} className="text-slate-400 shrink-0" />
                        <span>Prev: {candidateCompany}</span>
                      </span>
                    )}
                </div>
              </div>
            </div>

            {/* Compact Score Ring + Fit Tier */}
            <div className="flex items-center gap-3.5 bg-white px-4 py-2.5 rounded-2xl border border-slate-200/80 shadow-2xs shrink-0 self-start sm:self-center">
              <CompactScoreRing score={matchScore} size={68} />
              <div>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${fitTier.badgeBg} ${fitTier.badgeText} ${fitTier.badgeBorder}`}
                >
                  {fitTier.label}
                </span>
                <p className="text-[11px] font-medium text-slate-500 mt-1 whitespace-nowrap">
                  {fitTier.tier}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
                  {candidate.ai_powered ? 'AI + ATS Hybrid' : 'ATS Rule Match'}
                </p>
              </div>
            </div>
          </div>

          {/* Contextual Alerts (Review Flag, Below Minimum, Other Applications) */}
          {(fullApplication?.is_flagged_for_review ||
            fullApplication?.below_minimum_proceeded ||
            candidate?.below_minimum_proceeded ||
            fullApplication?.eligibility_flag ||
            candidate?.eligibility_flag ||
            otherApplications.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {fullApplication?.is_flagged_for_review && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                  <AlertTriangle size={13} className="text-[#D10043] shrink-0" />
                  <span>
                    <strong>Flagged for Review:</strong>{' '}
                    {fullApplication.review_flag_reason ||
                      'Candidate was accepted or hired for another role.'}
                  </span>
                </div>
              )}

              {(fullApplication?.below_minimum_proceeded ||
                candidate?.below_minimum_proceeded ||
                fullApplication?.eligibility_flag ||
                candidate?.eligibility_flag) && (
                <div
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900"
                  title={
                    fullApplication?.below_minimum_acknowledged_at ||
                    candidate?.below_minimum_acknowledged_at
                      ? `Acknowledged ${new Date(fullApplication?.below_minimum_acknowledged_at || candidate?.below_minimum_acknowledged_at).toLocaleString()}`
                      : undefined
                  }
                >
                  <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                  <span>
                    {fullApplication?.eligibility_flag ||
                      candidate?.eligibility_flag ||
                      'Below minimum — applicant chose to proceed'}
                  </span>
                </div>
              )}

              {otherApplications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOtherApps((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                >
                  <Layers size={13} className="text-violet-600" />
                  <span>
                    {otherApplications.length} other{' '}
                    {otherApplications.length === 1 ? 'application' : 'applications'}
                  </span>
                  {showOtherApps ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </div>
          )}

          {showOtherApps && otherApplications.length > 0 && (
            <div className="rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
              {otherApplications.map((oa: any) => (
                <div
                  key={oa.id}
                  className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-slate-800">{oa.job_title}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 tabular-nums">
                      Match:{' '}
                      {oa.match_score !== null && oa.match_score !== undefined
                        ? `${Math.round(Number(oa.match_score))}%`
                        : 'N/A'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                        oa.is_active
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {oa.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ═══════ 3. STICKY NAVIGATION TABS ═══════ */}
        <nav
          aria-label="Application detail sections"
          className="px-5 sm:px-6 bg-white border-b border-slate-200/80 flex items-center gap-1 overflow-x-auto scrollbar-none shrink-0"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  handleUserEngagement();
                }}
                className={`py-3 px-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'border-[#D10043] text-[#D10043]'
                    : 'border-transparent text-slate-500 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums leading-none ${
                      isActive
                        ? 'bg-rose-50 text-[#D10043]'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* ═══════ 4. SCROLLABLE CONTENT BODY ═══════ */}
        <div
          onScroll={handleUserEngagement}
          className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6 py-6 bg-[#F8FAFC] space-y-6"
        >
          {/* ─── OVERVIEW ─── */}
          {(activeTab === 'overview' || activeTab === 'all') && (
            <div className="space-y-5">
              {/* Stage Progress Tracker */}
              <ApplicationStageTracker tracker={tracker} audience="hr" compact />

              {/* Unified Match Score Breakdown (Single Source of Truth — Zero Redundancy) */}
              <section className="bg-white rounded-2xl border border-slate-200/85 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-950">
                      Evaluation Criteria Breakdown
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Weighted contribution of each qualification pillar toward the {matchScore}% overall match
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFormula((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{showFormula ? 'Hide formula' : 'Scoring formula'}</span>
                    {showFormula ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                </div>

                {showFormula && (
                  <div className="p-3.5 rounded-xl bg-slate-900 text-slate-200 text-xs space-y-1.5">
                    {candidate.ai_powered && (
                      <p className="font-mono text-slate-300">
                        Hybrid Model: ATS Rule Grounding (60%) + Semantic AI Evaluation (40%)
                      </p>
                    )}
                    <p className="font-mono text-emerald-400 leading-relaxed">
                      Skills ({skillsScore}% × {wSkillsPct}% = {skillsContribution} pts) + Experience (
                      {experienceScore}% × {wExpPct}% = {experienceContribution} pts) + Education (
                      {educationScore}% × {wEduPct}% = {educationContribution} pts) + Certifications (
                      {Math.round(rawCertsNumeric)}% × {wCertsPct}% = {certsContribution} pts) +
                      Completeness ({completenessScore}% × {wCompPct}% = {compContribution} pts) ={' '}
                      {calculatedContributionTotal}%
                    </p>
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {pillarRows.map((row) => {
                    const Icon = row.icon;
                    const clamped = Math.max(0, Math.min(100, row.score));
                    return (
                      <div key={row.key} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Icon size={14} className={`${row.iconColor} shrink-0`} />
                            <span className="text-sm font-semibold text-slate-900">{row.label}</span>
                            <span className="text-xs text-slate-400 tabular-nums">
                              ({row.weight}% weight)
                            </span>
                            {row.status && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${getCriterionStatusBadgeStyle(row.status).badgeClass}`}
                              >
                                {row.status}
                              </span>
                            )}
                          </div>
                          <div className="flex items-baseline gap-2 shrink-0 tabular-nums">
                            <span className="text-sm font-bold text-slate-900">{row.score}%</span>
                            <span className="text-xs font-medium text-slate-400">
                              +{row.contribution} pts
                            </span>
                          </div>
                        </div>

                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${row.barColor}`}
                            style={{ width: `${clamped}%` }}
                          />
                        </div>

                        {row.reason && (
                          <p className="text-xs text-slate-600 leading-relaxed pt-0.5">
                            {row.reason}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Executive Assessment Narrative */}
              <section className="bg-white rounded-2xl border border-slate-200/85 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                    <Sparkles size={15} className="text-[#D10043]" />
                    <span>Executive Assessment</span>
                  </h3>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
                  {candidate.ai_summary ||
                    fallbackAssessment ||
                    "The candidate's resume was evaluated against the job description requirements using automated criteria matching."}
                </p>
              </section>

              {/* Strengths vs Gaps (Clean White Cards with Semantic Accents) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section className="bg-white rounded-2xl border border-slate-200/85 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                    <h4 className="text-sm font-semibold text-slate-950">
                      Key Strengths
                    </h4>
                  </div>
                  {effectiveStrengths.length > 0 ? (
                    <ul className="space-y-2.5">
                      {effectiveStrengths.map((item, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">
                      No standout strengths highlighted beyond standard criteria.
                    </p>
                  )}
                </section>

                <section className="bg-white rounded-2xl border border-slate-200/85 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
                  <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
                    <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                    <h4 className="text-sm font-semibold text-slate-950">
                      Gaps &amp; Attention Areas
                    </h4>
                  </div>
                  {effectiveWeaknesses.length > 0 ? (
                    <ul className="space-y-2.5">
                      {effectiveWeaknesses.map((item, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-1.5 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-emerald-700 font-medium">
                      No critical gaps identified against mandatory criteria.
                    </p>
                  )}
                </section>
              </div>

              {/* Candidate Skills Summary (Only on Overview — Avoids Duplicate in Full Report) */}
              {activeTab === 'overview' && candidateSkills.length > 0 && (
                <section className="bg-white rounded-2xl border border-slate-200/85 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-950">
                      Extracted Candidate Skills ({candidateSkills.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => setActiveTab('skills')}
                      className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
                    >
                      Skills gap analysis &rarr;
                    </button>
                  </div>
                  <ExpandableSkillChips
                    skills={candidateSkills}
                    variant="highlighted"
                    matchedSet={matchedSkillSet}
                    initialCount={12}
                  />
                </section>
              )}

              {activeTab === 'overview' && renderRecommendedPositions(true)}
              {activeTab === 'overview' && renderScheduleAndCallHistory(true)}
            </div>
          )}

          {/* ─── SKILLS GAP ANALYSIS ─── */}
          {(activeTab === 'skills' || activeTab === 'all') && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-950">
                    Skills Alignment &amp; Gap Analysis
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {skillsScore}% alignment score · {wSkillsPct}% weight in overall match
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold tabular-nums">
                    {matchedSkills.length} Confirmed
                  </span>
                  {(candidate.requirement_evaluations || []).filter(
                    (r: any) =>
                      r.field === 'skills' &&
                      (r.status === 'Not confirmed' || r.status === 'Possible match')
                  ).length > 0 && (
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold tabular-nums">
                      {
                        (candidate.requirement_evaluations || []).filter(
                          (r: any) =>
                            r.field === 'skills' &&
                            (r.status === 'Not confirmed' || r.status === 'Possible match')
                        ).length
                      }{' '}
                      Not confirmed
                    </span>
                  )}
                  <span className="px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold tabular-nums">
                    {missingSkills.length} Missing
                  </span>
                </div>
              </div>

              <RequirementEvidence
                items={candidate.requirement_evaluations}
                clarificationResponses={candidate.clarification_responses}
                confirmedAt={candidate.created_at || candidate.date}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section className="bg-white border border-slate-200/85 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-600" />
                    <h4 className="text-sm font-semibold text-slate-950">
                      Confirmed Skills ({matchedSkills.length})
                    </h4>
                  </div>
                  <ExpandableSkillChips
                    skills={matchedSkills}
                    variant="matched"
                    initialCount={12}
                    emptyText="No direct match found between extracted resume skills and explicit JD requirements."
                  />
                </section>

                <section className="bg-white border border-slate-200/85 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <XCircle size={16} className="text-rose-600" />
                    <h4 className="text-sm font-semibold text-slate-950">
                      Missing Required Skills ({missingSkills.length})
                    </h4>
                  </div>
                  {missingSkills.length > 0 ? (
                    <div className="space-y-2.5">
                      <ExpandableSkillChips
                        skills={missingSkills}
                        variant="missing"
                        initialCount={12}
                      />
                      <p className="text-xs text-slate-500">
                        Specified in the job posting but not detected in the submitted resume.
                      </p>
                    </div>
                  ) : (candidate.requirement_evaluations || []).some(
                      (r: any) =>
                        r.field === 'skills' &&
                        (r.status === 'Not confirmed' || r.status === 'Possible match')
                    ) ? (
                    <p className="text-xs text-slate-600">
                      No skills marked as failed. Unconfirmed skills remain neutral until verified.
                    </p>
                  ) : matchedSkills.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No required skills specified for this position.
                    </p>
                  ) : (
                    <p className="text-xs text-emerald-700 font-medium flex items-center gap-1.5">
                      <CheckCircle size={14} />
                      <span>All mandatory skills from the job posting are present.</span>
                    </p>
                  )}
                </section>
              </div>

              <section className="bg-white border border-slate-200/85 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-950">
                    All Extracted Resume Skills ({candidateSkills.length})
                  </h4>
                  <span className="text-xs text-slate-400">Green indicates JD match</span>
                </div>
                <ExpandableSkillChips
                  skills={candidateSkills}
                  variant="highlighted"
                  matchedSet={matchedSkillSet}
                  initialCount={16}
                  emptyText="No skills extracted from the resume."
                />
              </section>

              {candidate.skills_reason && (
                <div className="p-4 bg-white rounded-2xl border border-slate-200/85 text-xs text-slate-600 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Evaluation Notes
                  </p>
                  <p className="leading-relaxed">{candidate.skills_reason}</p>
                </div>
              )}
            </div>
          )}

          {/* ─── WORK EXPERIENCE ─── */}
          {(activeTab === 'experience' || activeTab === 'all') && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-semibold text-slate-950">
                      Work Experience &amp; Role History
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getCriterionStatusBadgeStyle(expStatus).badgeClass}`}
                    >
                      {expStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {experienceScore}% experience score · {wExpPct}% weight in overall match
                  </p>
                </div>

                {candidate.total_experience_months ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-violet-50 text-violet-700 rounded-full border border-violet-200 text-xs font-semibold">
                    <Clock size={12} />
                    <span>{formatMonths(candidate.total_experience_months)} Total</span>
                  </span>
                ) : null}
              </div>

              {candidate.experience_gaps && (
                <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-semibold text-amber-900">Experience Tenure Gap</h4>
                    <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                      {candidate.experience_gaps}
                    </p>
                  </div>
                </div>
              )}

              {candidate.work_experiences && candidate.work_experiences.length > 0 ? (
                <div className="space-y-3.5">
                  {candidate.work_experiences.map((exp: any, idx: number) => {
                    const badge = getEmpTypeBadge(exp.employment_type);
                    const durationFormatted = formatMonths(exp.duration_months);

                    return (
                      <div
                        key={idx}
                        className="bg-white rounded-2xl border border-slate-200/85 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] relative pl-6"
                      >
                        <div className="absolute left-0 top-5 bottom-5 w-1 bg-violet-300 rounded-r" />

                        <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-slate-950">
                                {exp.job_title}
                              </h4>
                              {badge && (
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${badge.bg}`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>
                            {exp.raw_job_title &&
                              exp.raw_job_title.toLowerCase() !== exp.job_title.toLowerCase() && (
                                <p className="text-xs text-slate-400 italic mt-0.5">
                                  Resume title: &ldquo;{exp.raw_job_title}&rdquo;
                                </p>
                              )}
                          </div>

                          <div className="text-right">
                            <span className="text-xs font-semibold text-slate-700 tabular-nums">
                              {[exp.start_date, exp.end_date || 'Present']
                                .filter(Boolean)
                                .join(' – ')}
                            </span>
                            {durationFormatted && (
                              <p className="text-xs font-medium text-violet-600 mt-0.5">
                                {durationFormatted}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                          {exp.company_name && (
                            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                              <Building2 size={13} className="text-slate-400" />
                              <span>{exp.company_name}</span>
                            </span>
                          )}
                          {exp.location && (
                            <span className="inline-flex items-center gap-1.5 text-slate-500">
                              <MapPin size={12} className="text-slate-400" />
                              <span>{exp.location}</span>
                            </span>
                          )}
                        </div>

                        {exp.responsibilities && exp.responsibilities.length > 0 && (
                          <div className="mt-3.5 pt-3 border-t border-slate-100">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                              Key Responsibilities &amp; Achievements
                            </p>
                            <ul className="space-y-1.5">
                              {exp.responsibilities.map((duty: string, dIdx: number) => (
                                <li
                                  key={dIdx}
                                  className="text-xs text-slate-600 flex items-start gap-2 leading-relaxed"
                                >
                                  <span className="w-1.5 h-1.5 rounded-full bg-violet-400 mt-1.5 shrink-0" />
                                  <span>{duty}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200/85 p-5 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Extracted Relevance
                  </p>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {candidate.relevant_experience ||
                      candidate.relevance ||
                      'No structured work experience entries were detected in the resume.'}
                  </p>
                </div>
              )}

              {candidate.experience_reason && (
                <div className="p-4 bg-white rounded-2xl border border-slate-200/85 text-xs text-slate-600 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Experience Assessment Rationale
                  </p>
                  <p className="leading-relaxed">{candidate.experience_reason}</p>
                </div>
              )}
            </div>
          )}

          {/* ─── EDUCATION & LICENSES ─── */}
          {(activeTab === 'education' || activeTab === 'all') && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-semibold text-slate-950">
                      Education &amp; Professional Credentials
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getCriterionStatusBadgeStyle(eduStatus).badgeClass}`}
                    >
                      {eduStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Education {educationScore}% ({wEduPct}% wt) · Certifications{' '}
                    {Math.round(rawCertsNumeric)}% ({wCertsPct}% wt)
                  </p>
                </div>

                {candidate.highest_educational_attainment && (
                  <span className="px-3 py-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-full text-xs font-semibold">
                    {candidate.highest_educational_attainment}
                  </span>
                )}
              </div>

              {eduStatus === 'Needs manual review' && (
                <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl p-4 flex items-start gap-3">
                  <AlertTriangle size={16} className="text-indigo-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-semibold text-indigo-900">
                      Manual Education Verification Needed
                    </h4>
                    <p className="text-xs text-indigo-800 mt-0.5 leading-relaxed">
                      {candidate.education_reason ||
                        'This credential could not be normalized automatically. Please verify manually.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="bg-white p-4 rounded-2xl border border-slate-200/85">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Required by Position
                  </span>
                  <p className="text-sm font-semibold text-slate-950 mt-1">
                    {candidate.required_degree || 'Standard Requirements'}
                  </p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-200/85">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Candidate Attainment
                  </span>
                  <p className="text-sm font-semibold text-slate-950 mt-1">
                    {candidate.candidate_degree || candidate.degree || 'Declared Attainment'}
                  </p>
                </div>
              </div>

              {candidate.education_entries && candidate.education_entries.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Educational Institutions ({candidate.education_entries.length})
                  </h4>
                  {candidate.education_entries.map((edu: any, idx: number) => {
                    const levelBadge = getEduLevelBadge(edu.education_level);
                    const statusBadge = getEduStatusBadge(edu.status);
                    const displayDegree = edu.degree_or_course || edu.raw_degree_or_course || '';
                    const yearsDisplay = [edu.start_year, edu.end_year]
                      .filter(Boolean)
                      .join(' – ');

                    return (
                      <div
                        key={idx}
                        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/85 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${levelBadge.bg}`}
                            >
                              {levelBadge.label}
                            </span>
                            {edu.status && (
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${statusBadge.bg}`}
                              >
                                {statusBadge.label}
                              </span>
                            )}
                          </div>
                          {yearsDisplay && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 tabular-nums">
                              <Calendar size={12} className="text-slate-400" />
                              <span>{yearsDisplay}</span>
                            </span>
                          )}
                        </div>

                        {displayDegree && (
                          <h5 className="text-sm font-semibold text-slate-950">{displayDegree}</h5>
                        )}

                        {edu.major_or_specialization && (
                          <p className="text-xs text-amber-700 font-medium">
                            Major / Specialization:{' '}
                            <strong className="font-semibold">{edu.major_or_specialization}</strong>
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                          {edu.institution_name && (
                            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                              <Building2 size={13} className="text-slate-400" />
                              <span>{edu.institution_name}</span>
                            </span>
                          )}
                          {edu.location && (
                            <span className="inline-flex items-center gap-1.5 text-slate-500">
                              <MapPin size={12} className="text-slate-400" />
                              <span>{edu.location}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Licenses & Certifications */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Licenses &amp; Government Credentials
                  </h4>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                    {extractedCertifications.length}{' '}
                    {extractedCertifications.length === 1 ? 'Credential' : 'Credentials'}
                  </span>
                </div>

                {extractedCertifications.length > 0 ? (
                  <div className="space-y-3">
                    {extractedCertifications.map((c: any, idx: number) => {
                      const catBadge = getCertCategoryBadge(c.category);
                      return (
                        <div
                          key={idx}
                          className="bg-white p-4 rounded-2xl border border-slate-200/85 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${catBadge.bg}`}
                              >
                                {catBadge.label}
                              </span>
                              {c.status && (
                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200">
                                  {c.status}
                                </span>
                              )}
                            </div>
                            {c.issue_date && (
                              <span className="text-xs font-medium text-slate-500">
                                {c.issue_date}
                              </span>
                            )}
                          </div>

                          <h5 className="text-sm font-semibold text-slate-950">
                            {c.canonical_name || c}
                          </h5>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            {c.issuing_organization && (
                              <span className="inline-flex items-center gap-1.5">
                                <ShieldCheck size={13} className="text-rose-500" />
                                <span>
                                  Issuer:{' '}
                                  <strong className="text-slate-800">
                                    {c.issuing_organization}
                                  </strong>
                                </span>
                              </span>
                            )}
                            {c.credential_id_or_details && (
                              <span className="text-rose-700 font-semibold">
                                {c.credential_id_or_details}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="bg-white p-6 rounded-2xl border border-slate-200/85 text-center">
                    <Award size={22} className="text-slate-300 mx-auto mb-1.5" />
                    <p className="text-xs font-semibold text-slate-700">
                      No Licenses or Certifications Detected
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Resume does not list PRC licenses, TESDA NC certificates, or safety accreditations.
                    </p>
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="p-4 bg-white rounded-2xl border border-slate-200/85 text-xs text-slate-600 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Education Rationale
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getCriterionStatusBadgeStyle(eduStatus).badgeClass}`}
                    >
                      {eduStatus}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    {candidate.education_reason ||
                      'Academic attainment was evaluated against the specified degree requirement.'}
                  </p>
                </div>

                <div className="p-4 bg-white rounded-2xl border border-slate-200/85 text-xs text-slate-600 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Certifications Rationale
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getCriterionStatusBadgeStyle(certsStatus).badgeClass}`}
                    >
                      {certsStatus}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    {candidate.certifications_reason ||
                      'Certifications were evaluated against the role license and accreditation requirements.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ─── INTERVIEWS & MESSAGE LOGS ─── */}
          {(activeTab === 'schedule_calls' || activeTab === 'all') && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-950">
                  Interviews &amp; Communication History
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upcoming sessions, completed interviews, and SMS / notification delivery logs
                </p>
              </div>
              {renderScheduleAndCallHistory(false)}
            </div>
          )}

          {/* ─── ASSESSMENT ─── */}
          {(activeTab === 'assessment' || activeTab === 'all') && candidate.id && (
            <div>
              <AssessmentHRPanel
                applicationId={candidate.id}
                jobId={candidate.job_id || candidate.job?.id || candidate.job?.job_id || null}
                jobHasAssessmentForm={jobHasAssessmentForTracker}
                candidateStatus={currentStatus}
                isWithdrawn={isWithdrawn}
              />
            </div>
          )}

          {/* ─── DECISION & OFFER ─── */}
          {(activeTab === 'evaluation' || activeTab === 'all') && candidate.id && (
            <div>
              <Phase7EvaluationHRPanel
                applicationId={candidate.id}
                jobId={candidate.job_id || candidate.job?.id || candidate.job?.job_id || null}
                defaultPositionTitle={
                  candidate.job?.job_title || candidate.job_title || candidate.preferredJob || ''
                }
                isWithdrawn={isWithdrawn}
                onStatusChanged={() => {
                  refetchApplication();
                  refetchHistory();
                }}
              />
            </div>
          )}

          {/* ─── RECOMMENDATIONS ─── */}
          {(activeTab === 'recommendations' || activeTab === 'all') && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold text-slate-950">
                  Interview &amp; Screening Recommendations
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Targeted focus points to verify qualifications during candidate interviews
                </p>
              </div>

              <section className="bg-white rounded-2xl border border-slate-200/85 p-5 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                {recommendations.length > 0 ? (
                  recommendations.map((rec, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70"
                    >
                      <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0 mt-0.5 tabular-nums">
                        {i + 1}
                      </span>
                      <p className="text-sm text-slate-700 leading-relaxed">{rec}</p>
                    </div>
                  ))
                ) : (
                  <div className="space-y-3">
                    {missingSkills.length > 0 && (
                      <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                        <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0 mt-0.5">
                          1
                        </span>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          Probe practical familiarity and onboarding needs for missing required skills:{' '}
                          <strong className="font-semibold text-slate-900">
                            {missingSkills.slice(0, 5).join(', ')}
                          </strong>
                          .
                        </p>
                      </div>
                    )}
                    {candidate.experience_gaps && (
                      <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                        <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0 mt-0.5">
                          {missingSkills.length > 0 ? 2 : 1}
                        </span>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          Evaluate whether hands-on projects or transferable training offset the experience gap ({candidate.experience_gaps}).
                        </p>
                      </div>
                    )}
                    {missingSkills.length === 0 && !candidate.experience_gaps && (
                      <>
                        <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                          <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-[#D10043] text-white text-xs font-semibold shrink-0 mt-0.5">
                            1
                          </span>
                          <p className="text-sm text-slate-700 leading-relaxed">
                            Validate hands-on depth in core role competencies and recent project outcomes during technical interviewing.
                          </p>
                        </div>
                        <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                          <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-[#D10043] text-white text-xs font-semibold shrink-0 mt-0.5">
                            2
                          </span>
                          <p className="text-sm text-slate-700 leading-relaxed">
                            Verify employment dates, academic credentials, and required licenses prior to final selection.
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>

              {renderRecommendedPositions(false)}
            </div>
          )}
        </div>

        {/* ═══════ 5. STICKY BOTTOM ACTION FOOTER (SINGLE SOURCE OF ACTIONS) ═══════ */}
        <footer className="px-5 sm:px-6 py-3.5 border-t border-slate-200/85 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            {resolvedResumeUrl ? (
              <button
                type="button"
                onClick={() => {
                  const fullUrl = getAssetUrl(resolvedResumeUrl);
                  const link = document.createElement('a');
                  link.href = fullUrl;
                  link.download = `${candidateName.replace(/\s+/g, '_')}_Resume`;
                  link.target = '_blank';
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                }}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download size={14} className="text-slate-500" />
                <span>Download Resume</span>
              </button>
            ) : (
              <span className="h-9 px-3.5 inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 text-slate-400 rounded-xl text-xs font-medium whitespace-nowrap">
                <Download size={14} />
                <span>Resume Unavailable</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Close
            </button>

            {candidate.id && !isWithdrawn && (
              <button
                type="button"
                onClick={() => setShowMessageModal(true)}
                className="h-9 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <MessageSquare size={14} />
                <span>Message Applicant</span>
              </button>
            )}

            {handleInterviewAction && canScheduleInterview && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  handleInterviewAction(candidate);
                }}
                className="h-9 px-4 bg-[#D10043] hover:bg-[#b5003a] text-white rounded-xl text-xs font-semibold transition-colors shadow-sm shadow-[#D10043]/20 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Calendar size={14} />
                <span>Schedule Interview</span>
              </button>
            )}
          </div>
        </footer>
      </div>

      <MessageApplicantModal
        isOpen={showMessageModal}
        onClose={() => setShowMessageModal(false)}
        applicationId={candidate.id ?? null}
        candidateName={candidateName}
        jobTitle={candidate.job_title || candidate.position || 'Application'}
      />
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(drawerMarkup, document.body);
  }
  return drawerMarkup;
};

export default ViewCandidateDetailsModal;
