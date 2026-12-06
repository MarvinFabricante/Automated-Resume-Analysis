import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Helmet } from 'react-helmet-async';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  Plus,
  Scale,
  Search,
  Sparkles,
  Star,
  TrendingUp,
  User,
  Users,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { portalPageClassName } from '@/styles/portal';
import { useSearchParams } from '@/utils/navigation';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import RequirementEvidence from '../../components/common/RequirementEvidence';
import CompareAvatar from '../../components/hr/compare/CompareAvatar';
import CompareAnalysisLoader from '../../components/hr/compare/CompareAnalysisLoader';
import CompareResultsView from '../../components/hr/compare/CompareResultsView';
import {
  CandidateComparisonData,
  CategoryWinnersMap,
  MAX_COMPARE_CANDIDATES,
  ServerComparisonResponse,
  cleanDisplayText,
  resolveCandidateAvatarSrc,
} from '../../components/hr/compare/types';
import {
  useCompareCandidatesMutation,
  useGetApplicationsQuery,
  useGetJobsQuery,
} from '../../redux/api/apiSlice';
import api from '../../services/api';
import { Job } from '../../types';
import {
  compareGradedCertificationClient,
  evaluateEducationClient,
  getCriterionStatusBadgeStyle,
  isNoValueRequirement,
  resolveCriterionStatus,
} from '../../utils/criterionStatus';
import {
  EvaluationFilters,
  ParsedJobRequirements,
  RankedPersonItem,
  doesApplicationMatchJob,
  partitionAndSortPersonGroups,
  preparseJobRequirements,
  syncActiveApplicationIdForJob,
  syncSelectedApplicationIdsForJob,
} from '../../utils/compareSorting';
import { isWithdrawnStatus } from '../../utils/applicationTracker';
import styles from './CompareCandidates.module.css';

const MIN_COMPARE_LOADER_MS = 1200;

const calculateRuleBasedScore = (
  candidate: CandidateComparisonData,
  job: Job | undefined,
  filters: EvaluationFilters,
  parsedJob?: ParsedJobRequirements
): CandidateComparisonData => {
  let skillsScore = 0;
  let expScore = 0;
  let eduScore = candidate.education_score ?? candidate.educationScore ?? 0;
  let certScore = 0;
  let eduEval: ReturnType<typeof evaluateEducationClient> | null = null;
  let matchedSkills = candidate.matched_skills || [];
  let missingSkills = candidate.missing_skills || [];

  if (job) {
    const req = parsedJob || preparseJobRequirements(job);

    // 1. Skills Matching
    const jobSkills = req.jobSkills;
    const rawCandSkills = Array.isArray(candidate.skills)
      ? candidate.skills
      : typeof candidate.skills === 'string'
        ? (candidate.skills as string).split(/[,;\n•●◦‣|]+|\s+\/\s+/)
        : [];

    const normSkill = (val: string) =>
      String(val).replace(/\t/g, ' ').replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

    const candSkillTokens = new Set<string>();
    rawCandSkills.forEach((s) => {
      const clean = normSkill(s);
      if (clean) candSkillTokens.add(clean);
    });

    if (Array.isArray(candidate.matched_skills)) {
      candidate.matched_skills.forEach((s) => {
        const clean = normSkill(s);
        if (clean) candSkillTokens.add(clean);
      });
    }

    matchedSkills = [];
    missingSkills = [];

    if (jobSkills.length > 0) {
      let matchCount = 0;
      jobSkills.forEach((reqSkill) => {
        const normReq = normSkill(reqSkill);
        const hasSkill = Boolean(normReq && candSkillTokens.has(normReq));
        if (hasSkill) {
          matchCount += 1;
          matchedSkills.push(reqSkill);
        } else {
          missingSkills.push(reqSkill);
        }
      });
      skillsScore = Math.round((matchCount / jobSkills.length) * 100);
    } else {
      skillsScore = 100;
    }

    // 2. Experience Matching
    const jobExp = req.jobExp;
    const candExpParts = [
      candidate.relevance,
      candidate.relevant_experience,
      candidate.experience_reason,
      candidate.preferredJob,
      candidate.company,
      candidate.job_title,
      Array.isArray(candidate.work_experiences)
        ? candidate.work_experiences
            .map((w: any) => `${w?.job_title || ''} ${w?.company_name || ''} ${w?.description || ''}`)
            .join(' ')
        : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (jobExp) {
      const reqYears = req.reqYears;
      let candYears = 0;
      if (candidate.total_experience_months && candidate.total_experience_months > 0) {
        candYears = Math.round(candidate.total_experience_months / 12);
      } else {
        const candYearsMatch = candExpParts.match(/(\d+)\+?\s*(?:years?|yrs?)/i);
        if (candYearsMatch) candYears = parseInt(candYearsMatch[1], 10);
      }

      const expKeywords = req.expKeywords;
      let keywordScore = 0;
      if (expKeywords.length > 0) {
        const matchCount = expKeywords.filter((kw) => candExpParts.includes(kw)).length;
        keywordScore = Math.round((matchCount / expKeywords.length) * 100);
      } else {
        keywordScore = 80;
      }

      if (reqYears > 0 && candYears > 0) {
        const yearsScore =
          candYears >= reqYears ? 100 : Math.min(100, Math.round((candYears / reqYears) * 100));
        expScore =
          expKeywords.length > 0 ? Math.round(yearsScore * 0.5 + keywordScore * 0.5) : yearsScore;
      } else if (reqYears > 0 && candYears === 0) {
        expScore =
          keywordScore > 0
            ? keywordScore
            : candidate.experienceScore || candidate.experience_score || 0;
      } else {
        expScore =
          keywordScore > 0
            ? keywordScore
            : candidate.experienceScore ||
              candidate.experience_score ||
              (candExpParts.length > 10 ? 75 : 0);
      }
    } else {
      expScore = 100;
    }

    // 3. Education Matching
    const candEduText = [
      candidate.candidate_degree,
      candidate.degree,
      candidate.highest_educational_attainment,
    ]
      .filter((v) => !isNoValueRequirement(v))
      .join(' | ');
    eduEval = evaluateEducationClient(candEduText, req.jobEdu, candidate.education_entries);
    eduScore = eduEval.score;

    // 4. Certifications Matching
    const hasCertReq = req.hasCertReq;
    const jobCert = req.jobCert;
    const rawCandCert = [candidate.candidate_certifications, candidate.certifications]
      .filter((v) => !isNoValueRequirement(v))
      .join(', ');
    const candCert = rawCandCert.toLowerCase();

    if (hasCertReq) {
      const candItems = rawCandCert
        .split(/[|,\n;•]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      let gradedScore: number | null = null;
      for (const item of candItems) {
        const graded = compareGradedCertificationClient(item, jobCert);
        if (graded !== null) {
          gradedScore = gradedScore === null ? graded.score : Math.max(gradedScore, graded.score);
        }
      }
      if (gradedScore !== null) {
        certScore = gradedScore;
      } else {
        const certKeywords = req.certKeywords;
        if (certKeywords.length > 0) {
          const matchCount = certKeywords.filter((kw) => candCert.includes(kw)).length;
          certScore = Math.round((matchCount / certKeywords.length) * 100);
        } else {
          certScore = jobCert
            .split(/[\s,]+/)
            .some((w) => w.length > 3 && candCert.includes(w))
            ? 100
            : 0;
        }
      }
    } else {
      certScore = 100;
    }
  } else {
    skillsScore = candidate.skillsScore ?? candidate.skills_score ?? 0;
    expScore = candidate.experienceScore ?? candidate.experience_score ?? 0;
    eduScore = candidate.education_score ?? candidate.educationScore ?? 0;
    certScore = candidate.certifications_score ?? candidate.certificationsScore ?? 0;
  }

  const evidence = candidate.requirement_evaluations || [];
  const skillEvidence = evidence.filter((item) => item.field === 'skills');
  if (skillEvidence.length) {
    matchedSkills = skillEvidence
      .filter((item) => item.status === 'Meets requirement')
      .map((item) => item.requirement);
    missingSkills = skillEvidence
      .filter((item) => item.status === 'Does not meet')
      .map((item) => item.requirement);
    skillsScore = Math.round((matchedSkills.length / skillEvidence.length) * 100);
  }
  if (evidence.some((item) => item.field === 'experience')) {
    expScore = candidate.experience_score ?? candidate.experienceScore ?? 0;
  }
  if (evidence.some((item) => item.field === 'certifications')) {
    certScore = candidate.certifications_score ?? candidate.certificationsScore ?? 0;
  }

  let totalWeight = 0;
  let rawScore = 0;

  if (filters?.skills) {
    totalWeight += 40;
    rawScore += skillsScore * 40;
  }
  if (filters?.experience) {
    totalWeight += 30;
    rawScore += expScore * 30;
  }
  if (filters?.certifications) {
    totalWeight += 10;
    rawScore += certScore * 10;
  }
  const compScore = candidate.completeness_score ?? 100;
  if (job) {
    totalWeight += 20;
    rawScore += eduScore * 15 + compScore * 5;
  }

  let matchScore = 0;
  const originalScore = candidate.matchScore ?? candidate.match_score ?? 0;

  if (!job && originalScore > 0) {
    if (
      (filters?.skills && filters?.experience && filters?.certifications) ||
      (skillsScore === 0 && expScore === 0 && certScore === 0)
    ) {
      matchScore = Math.round(originalScore);
    } else if (totalWeight > 0 && (skillsScore > 0 || expScore > 0 || certScore > 0)) {
      matchScore = Math.round(rawScore / totalWeight);
    } else {
      matchScore = Math.round(originalScore);
    }
  } else {
    matchScore = totalWeight > 0 ? Math.round(rawScore / totalWeight) : 0;
  }

  return {
    ...candidate,
    matchScore,
    skillsScore,
    experienceScore: expScore,
    educationScore: eduScore,
    education_score: eduScore,
    ...(eduEval
      ? {
          education_status: eduEval.status,
          education_reason: eduEval.reason,
          required_degree: eduEval.requiredEducation,
          candidate_degree: eduEval.candidateEducation,
          education_needs_manual_review: eduEval.status === 'Needs manual review',
        }
      : {}),
    certificationsScore: certScore,
    matched_skills: matchedSkills,
    missing_skills: missingSkills,
    isRuleBased: !!job,
  };
};

const EMPTY_CANDIDATES: CandidateComparisonData[] = [];
const EMPTY_JOBS: Job[] = [];

const isSamePerson = (c1: CandidateComparisonData, c2: CandidateComparisonData): boolean => {
  if (c1.id === c2.id) return true;
  const uid1 = c1.applicant_id || (c1 as any).user_id;
  const uid2 = c2.applicant_id || (c2 as any).user_id;
  if (uid1 || uid2) return Boolean(uid1 && uid2 && String(uid1) === String(uid2));
  return false;
};

interface PersonGroup {
  personKey: string;
  primaryApplicantId?: number;
  name: string;
  email: string;
  phone: string;
  applications: CandidateComparisonData[];
}

const CompareCandidates: React.FC = () => {
  const {
    data: rawCandidates = EMPTY_CANDIDATES,
    isLoading,
    isError: candidatesError,
    refetch: refetchCandidates,
  } = useGetApplicationsQuery();

  const candidates = useMemo(
    () => (rawCandidates as CandidateComparisonData[]).filter((c) => !isWithdrawnStatus(c.status)),
    [rawCandidates]
  );

  const { data: jobs = EMPTY_JOBS } = useGetJobsQuery();
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchParams] = useSearchParams();
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<number[]>([]);
  const [selectionNotice, setSelectionNotice] = useState<string>('');
  const [activeCandidateId, setActiveCandidateId] = useState<number | null>(null);
  const [isComparing, setIsComparing] = useState<boolean>(false);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [selectedRefJobId, setSelectedRefJobId] = useState<string>('');
  const [personSelectedAppMap, setPersonSelectedAppMap] = useState<Record<string, number>>({});
  const [evaluationFilters, setEvaluationFilters] = useState<EvaluationFilters>({
    skills: true,
    experience: true,
    certifications: true,
  });

  const [
    compareCandidatesMutation,
    { data: serverComparisonRaw, isLoading: isComparingServer, error: serverCompareError },
  ] = useCompareCandidatesMutation();
  const serverComparison = serverComparisonRaw as ServerComparisonResponse | undefined;

  const [completedCompareKey, setCompletedCompareKey] = useState<string>('');
  const [compareTriggerNonce, setCompareTriggerNonce] = useState<number>(0);

  // Mobile and view-mode states (Side-by-Side Cards is the clean default)
  const [mobileTab, setMobileTab] = useState<'list' | 'profile'>('list');
  const [compareViewMode, setCompareViewMode] = useState<'cards' | 'table'>('cards');

  // Pre-load candidates & filtered job offer from query params (e.g., ?ids=1,2,3&jobId=5)
  useEffect(() => {
    const jobIdParam = searchParams.get('jobId');
    if (jobIdParam && !selectedJobId) {
      setSelectedJobId(jobIdParam);
      setSelectedRefJobId(jobIdParam);
    }

    const idsParam = searchParams.get('ids');
    if (idsParam) {
      const rawIds = idsParam
        .split(',')
        .map((id) => parseInt(id.trim(), 10))
        .filter((id) => !isNaN(id));
      const activeIds =
        rawCandidates.length > 0
          ? rawIds.filter((id) => {
              const match = (rawCandidates as CandidateComparisonData[]).find((c) => c.id === id);
              return !match || !isWithdrawnStatus(match.status);
            })
          : rawIds;
      const cappedIds = activeIds.slice(0, MAX_COMPARE_CANDIDATES);
      if (activeIds.length > MAX_COMPARE_CANDIDATES) {
        setSelectionNotice(
          `Comparison supports up to ${MAX_COMPARE_CANDIDATES} candidates at a time. Loaded the first ${MAX_COMPARE_CANDIDATES} selected candidates.`
        );
      }
      if (cappedIds.length > 0) {
        setSelectedCandidateIds(cappedIds);
        setIsComparing(cappedIds.length >= 2);
        setActiveCandidateId(cappedIds[0]);
      } else {
        setSelectedCandidateIds([]);
        setIsComparing(false);
      }
    }
  }, [searchParams, rawCandidates]);

  // Synchronize reference position from server comparison once received
  useEffect(() => {
    if (isComparing && serverComparison?.reference_job?.id && !selectedRefJobId) {
      setSelectedRefJobId(String(serverComparison.reference_job.id));
    }
  }, [isComparing, serverComparison, selectedRefJobId]);

  const activeIdsKey = useMemo(
    () => selectedCandidateIds.slice(0, MAX_COMPARE_CANDIDATES).join(','),
    [selectedCandidateIds]
  );
  const effectiveRefJobId = selectedRefJobId || selectedJobId || '';
  const currentRequestKey = `${activeIdsKey}::${effectiveRefJobId}::${compareTriggerNonce}`;

  // Trigger server-side candidate comparison with smooth animated loading stage
  useEffect(() => {
    if (
      !isComparing ||
      selectedCandidateIds.length < 2 ||
      selectedCandidateIds.length > MAX_COMPARE_CANDIDATES
    ) {
      return;
    }

    let cancelled = false;
    const startedAt = Date.now();

    const runComparison = async () => {
      try {
        await compareCandidatesMutation({
          application_ids: selectedCandidateIds.slice(0, MAX_COMPARE_CANDIDATES),
          reference_job_id: effectiveRefJobId ? parseInt(effectiveRefJobId, 10) : undefined,
        }).unwrap();
      } catch {
        // Handled cleanly via serverCompareError alert inside CompareResultsView
      } finally {
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(0, MIN_COMPARE_LOADER_MS - elapsed);
        if (remaining > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remaining));
        }
        if (!cancelled) {
          setCompletedCompareKey(currentRequestKey);
        }
      }
    };

    runComparison();
    return () => {
      cancelled = true;
    };
  }, [isComparing, currentRequestKey, compareCandidatesMutation, effectiveRefJobId, selectedCandidateIds]);

  const handleStartComparison = () => {
    if (selectedCandidateIds.length < 2 || selectedCandidateIds.length > MAX_COMPARE_CANDIDATES) {
      return;
    }
    setCompletedCompareKey('');
    setCompareTriggerNonce((prev) => prev + 1);
    setIsComparing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleChangeReferenceJobInResults = (nextJobId: string) => {
    setCompletedCompareKey('');
    setSelectedRefJobId(nextJobId);
    setSelectedJobId(nextJobId);
  };

  const handleRetryComparison = () => {
    setCompletedCompareKey('');
    setCompareTriggerNonce((prev) => prev + 1);
  };

  const handleSelectedJobChange = (nextJobId: string) => {
    const nextJob = nextJobId
      ? (jobs as Job[]).find((j) => String(j.id) === String(nextJobId))
      : undefined;

    setSelectedJobId(nextJobId);
    setSelectedRefJobId(nextJobId);
    setPersonSelectedAppMap({});
    setSelectedCandidateIds((prev) =>
      syncSelectedApplicationIdsForJob({
        selectedIds: prev,
        candidates: candidates as CandidateComparisonData[],
        nextJob,
        evaluationFilters,
        isSamePerson,
      })
    );
    setActiveCandidateId((prev) =>
      syncActiveApplicationIdForJob({
        activeId: prev,
        candidates: candidates as CandidateComparisonData[],
        nextJob,
        evaluationFilters,
        isSamePerson,
      })
    );
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  };

  const selectedJob = useMemo(
    () => (jobs as Job[]).find((j) => String(j.id) === String(selectedJobId)),
    [jobs, selectedJobId]
  );

  const parsedSelectedJob = useMemo(
    () => (selectedJob ? preparseJobRequirements(selectedJob) : undefined),
    [selectedJob]
  );

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return candidates as CandidateComparisonData[];
    return (candidates as CandidateComparisonData[]).filter((c) => {
      const skillsMatch =
        Array.isArray(c.skills) && c.skills.some((s) => String(s || '').toLowerCase().includes(q));
      const roleText = (c.preferredJob || c.applied_job_title || '').toLowerCase();
      return (c.name || '').toLowerCase().includes(q) || roleText.includes(q) || skillsMatch;
    });
  }, [candidates, searchQuery]);

  const personGroups = useMemo<PersonGroup[]>(() => {
    const groups: Record<string, PersonGroup> = {};
    filteredCandidates.forEach((cand) => {
      const rawEmail = (cand.email || (cand as any).candidate_email || '').trim().toLowerCase();
      const rawPhone = (cand.phone || '').replace(/[^0-9]/g, '');
      const key = cand.applicant_id
        ? `uid_${cand.applicant_id}`
        : rawEmail
          ? `email_${rawEmail}`
          : rawPhone.length >= 7
            ? `phone_${rawPhone}`
            : `id_${cand.id}`;

      if (!groups[key]) {
        groups[key] = {
          personKey: key,
          primaryApplicantId: cand.applicant_id,
          name: cand.name,
          email: cand.email || (cand as any).candidate_email || '',
          phone: cand.phone || '',
          applications: [cand],
        };
      } else {
        groups[key].applications.push(cand);
      }
    });
    return Object.values(groups);
  }, [filteredCandidates]);

  const { appliedToJob, otherApplicants } = useMemo(
    () =>
      partitionAndSortPersonGroups<CandidateComparisonData, PersonGroup>({
        personGroups,
        selectedJob,
        parsedJob: parsedSelectedJob,
        evaluationFilters,
        personSelectedAppMap,
        scoreAgainstJob: (app, job, filters, parsedJob) =>
          calculateRuleBasedScore(app, job, filters, parsedJob).matchScore || 0,
      }),
    [personGroups, selectedJob, parsedSelectedJob, evaluationFilters, personSelectedAppMap]
  );

  useEffect(() => {
    if (filteredCandidates.length > 0 && !activeCandidateId) {
      const firstItem = appliedToJob[0] || otherApplicants[0];
      setActiveCandidateId(firstItem ? firstItem.effectiveApp.id : filteredCandidates[0].id);
    }
  }, [filteredCandidates, activeCandidateId, appliedToJob, otherApplicants]);

  const activeCandidate = useMemo(() => {
    return (
      (candidates as CandidateComparisonData[]).find((c) => c.id === activeCandidateId) ||
      filteredCandidates[0] ||
      null
    );
  }, [candidates, activeCandidateId, filteredCandidates]);

  const activeCandidateAppliedToSelectedJob = useMemo(() => {
    return Boolean(
      activeCandidate && selectedJob && doesApplicationMatchJob(activeCandidate, selectedJob)
    );
  }, [activeCandidate, selectedJob]);

  const activeCandidateEvaluated = useMemo(() => {
    if (!activeCandidate) return null;
    if (selectedJob && !activeCandidateAppliedToSelectedJob) {
      return calculateRuleBasedScore(
        activeCandidate,
        selectedJob,
        evaluationFilters,
        parsedSelectedJob
      );
    }
    return calculateRuleBasedScore(activeCandidate, undefined, evaluationFilters);
  }, [
    activeCandidate,
    selectedJob,
    parsedSelectedJob,
    activeCandidateAppliedToSelectedJob,
    evaluationFilters,
  ]);

  const toggleSelection = (id: number) => {
    const candidateToToggle = (candidates as CandidateComparisonData[]).find((c) => c.id === id);
    if (!candidateToToggle) return;

    if (selectedCandidateIds.includes(id)) {
      setSelectedCandidateIds((prev) => prev.filter((cId) => cId !== id));
      setSelectionNotice('');
      return;
    }

    const existingConflict = (candidates as CandidateComparisonData[]).find(
      (c) =>
        selectedCandidateIds.includes(c.id) && c.id !== id && isSamePerson(candidateToToggle, c)
    );

    if (existingConflict) {
      setSelectionNotice(
        'This person is already in your comparison shortlist. Please select different people to compare.'
      );
      return;
    }

    if (selectedCandidateIds.length >= MAX_COMPARE_CANDIDATES) {
      setSelectionNotice(
        `You can compare up to ${MAX_COMPARE_CANDIDATES} candidates at once. Remove one candidate first to add another.`
      );
      return;
    }

    setSelectionNotice('');
    setSelectedCandidateIds((prev) => [...prev, id]);
  };

  const togglePersonSelection = (person: PersonGroup, preferredAppId?: number) => {
    const isSel = person.applications.some((a) => selectedCandidateIds.includes(a.id));
    if (isSel) {
      const personAppIds = new Set(person.applications.map((a) => a.id));
      setSelectedCandidateIds((prev) => prev.filter((id) => !personAppIds.has(id)));
      setSelectionNotice('');
    } else {
      const chosenId =
        preferredAppId || personSelectedAppMap[person.personKey] || person.applications[0].id;
      const personAppIds = new Set(person.applications.map((a) => a.id));
      const remaining = selectedCandidateIds.filter((id) => !personAppIds.has(id));
      if (remaining.length >= MAX_COMPARE_CANDIDATES) {
        setSelectionNotice(
          `You can compare up to ${MAX_COMPARE_CANDIDATES} candidates at once. Remove one candidate first to add another.`
        );
        return;
      }
      setSelectionNotice('');
      setSelectedCandidateIds([...remaining, chosenId]);
    }
  };

  const clearSelected = () => {
    setSelectedCandidateIds([]);
    setSelectionNotice('');
  };

  const selectedCandidatesData = useMemo<CandidateComparisonData[]>(() => {
    if (serverComparison?.candidates && serverComparison.candidates.length > 0) {
      const mapped: CandidateComparisonData[] = serverComparison.candidates.map((sc: any) => {
        const localApp = (candidates as CandidateComparisonData[]).find(
          (c) => c.id === sc.application_id
        );
        const resolvedImg =
          sc.profile_image_url || localApp?.profileImage || localApp?.profile_image_url || null;
        return {
          ...(localApp || {}),
          id: sc.application_id,
          name: sc.name,
          profileImage: resolvedImg,
          profile_image_url: resolvedImg,
          email: sc.email,
          phone: sc.phone,
          location: sc.location,
          job_title: sc.job_title || localApp?.job_title,
          company: sc.company || localApp?.company,
          preferredJob: sc.applied_job_title,
          applied_job_title: sc.applied_job_title,
          applied_job_id: sc.applied_job_id,
          matchScore: sc.match_score,
          ats_match_score: sc.ats_match_score ?? sc.match_score,
          gemini_match_score: sc.gemini_match_score ?? null,
          ai_rank: sc.ai_rank ?? null,
          fit_verdict: sc.fit_verdict || '',
          ai_reasoning: sc.ai_reasoning || '',
          key_differentiator: sc.key_differentiator || '',
          score_breakdown_explanation: sc.score_breakdown_explanation || '',
          onboarding_note: sc.onboarding_note || '',
          interview_questions: Array.isArray(sc.interview_questions) ? sc.interview_questions : [],
          ai_powered: Boolean(sc.ai_powered),
          skillsScore: sc.skills_score,
          experienceScore: sc.experience_score,
          educationScore: sc.education_score,
          education_score: sc.education_score,
          certificationsScore: sc.certifications_score,
          completeness_score: sc.completeness_score,
          skills_status: sc.skills_status || localApp?.skills_status,
          experience_status: sc.experience_status || localApp?.experience_status,
          education_status: sc.education_status || localApp?.education_status,
          education_needs_manual_review: Boolean(
            sc.education_needs_manual_review ?? localApp?.education_needs_manual_review
          ),
          certifications_status: sc.certifications_status || localApp?.certifications_status,
          skills_reason: sc.skills_reason || localApp?.skills_reason,
          experience_reason: sc.experience_reason || localApp?.experience_reason,
          education_reason: sc.education_reason || localApp?.education_reason,
          certifications_reason: sc.certifications_reason || localApp?.certifications_reason,
          required_degree: sc.required_degree || localApp?.required_degree,
          candidate_degree: sc.candidate_degree || localApp?.candidate_degree,
          required_certifications: sc.required_certifications || localApp?.required_certifications,
          matched_skills: sc.matched_skills || [],
          missing_skills: sc.missing_skills || [],
          requirement_evaluations:
            sc.requirement_evaluations || localApp?.requirement_evaluations || [],
          transferable_skills: sc.transferable_skills || [],
          ai_summary: sc.ai_summary,
          strengths: sc.strengths,
          weaknesses: sc.weaknesses,
          status: sc.status,
          highest_educational_attainment:
            sc.degree || sc.candidate_degree || localApp?.highest_educational_attainment,
          candidate_certifications: !isNoValueRequirement(sc.certifications)
            ? sc.certifications
            : !isNoValueRequirement(localApp?.candidate_certifications)
              ? localApp?.candidate_certifications
              : undefined,
          relevance: sc.relevance || localApp?.relevance,
        };
      });

      return [...mapped].sort((a, b) => {
        if (a.ai_rank != null && b.ai_rank != null && a.ai_rank !== b.ai_rank) {
          return a.ai_rank - b.ai_rank;
        }
        return (b.matchScore || 0) - (a.matchScore || 0);
      });
    }

    const selected = (candidates as CandidateComparisonData[])
      .filter((c) => selectedCandidateIds.includes(c.id))
      .slice(0, MAX_COMPARE_CANDIDATES);
    const fallbackRefJob = (jobs as Job[]).find(
      (j) =>
        j.id === parseInt(selectedRefJobId || selectedJobId, 10) ||
        String(j.id) === (selectedRefJobId || selectedJobId)
    );

    const scoredCandidates = selected.map((c) =>
      calculateRuleBasedScore(c, fallbackRefJob, evaluationFilters)
    );

    return [...scoredCandidates].sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
  }, [
    serverComparison,
    candidates,
    selectedCandidateIds,
    jobs,
    selectedRefJobId,
    selectedJobId,
    evaluationFilters,
  ]);

  const loaderCandidates = useMemo(() => {
    return selectedCandidateIds
      .slice(0, MAX_COMPARE_CANDIDATES)
      .map((id) => (candidates as CandidateComparisonData[]).find((c) => c.id === id))
      .filter((c): c is CandidateComparisonData => Boolean(c))
      .map((c) => ({
        id: c.id,
        name: c.name,
        role: c.applied_job_title || c.preferredJob || 'Candidate profile',
        profileImage: resolveCandidateAvatarSrc(c),
      }));
  }, [candidates, selectedCandidateIds]);

  const loaderTargetJobTitle = useMemo(() => {
    const matchedJob = (jobs as Job[]).find(
      (j) => String(j.id) === String(effectiveRefJobId)
    );
    return matchedJob?.title || matchedJob?.job_title || undefined;
  }, [jobs, effectiveRefJobId]);

  const isAllZero = useMemo(() => {
    return (
      selectedCandidatesData.length > 0 &&
      selectedCandidatesData.every((c) => (c.matchScore || 0) === 0)
    );
  }, [selectedCandidatesData]);

  const hasTiedWinner = useMemo(() => {
    if (selectedCandidatesData.length < 2 || isAllZero) return false;
    return (
      (selectedCandidatesData[0].matchScore || 0) > 0 &&
      selectedCandidatesData[0].matchScore === selectedCandidatesData[1].matchScore
    );
  }, [selectedCandidatesData, isAllZero]);

  const categoryWinners = useMemo<CategoryWinnersMap>(() => {
    if (selectedCandidatesData.length === 0 || isAllZero) return {};

    const getWinner = (key: keyof CandidateComparisonData) => {
      let maxScore = 0;
      let winnerCandidate: CandidateComparisonData | null = null;
      selectedCandidatesData.forEach((c) => {
        const val = Number(c[key]) || 0;
        if (val > maxScore) {
          maxScore = val;
          winnerCandidate = c;
        }
      });
      return maxScore > 0 ? winnerCandidate : null;
    };

    return {
      match: getWinner('matchScore'),
      skills: getWinner('skillsScore'),
      experience: getWinner('experienceScore'),
      education: getWinner('education_score'),
      certifications: getWinner('certificationsScore'),
      completeness: getWinner('completeness_score'),
    };
  }, [selectedCandidatesData, isAllZero]);

  const [candidateNotes, setCandidateNotes] = useState<Record<number, string>>({});
  const [savingNotes, setSavingNotes] = useState<Record<number, boolean>>({});
  const [savedSuccess, setSavedSuccess] = useState<Record<number, boolean>>({});

  useEffect(() => {
    selectedCandidatesData.forEach((c) => {
      if (c.hr_shortlist_notes && candidateNotes[c.id] === undefined) {
        setCandidateNotes((prev) => ({ ...prev, [c.id]: c.hr_shortlist_notes || '' }));
      }
    });
  }, [selectedCandidatesData, candidateNotes]);

  const handleSaveNote = async (candidateId: number) => {
    const note = candidateNotes[candidateId] || '';
    try {
      setSavingNotes((prev) => ({ ...prev, [candidateId]: true }));
      await api.patch(`/applications/${candidateId}/notes`, { hr_shortlist_notes: note });
      setSavedSuccess((prev) => ({ ...prev, [candidateId]: true }));
      window.setTimeout(() => {
        setSavedSuccess((prev) => ({ ...prev, [candidateId]: false }));
      }, 2500);
    } catch (err) {
      console.error('Failed to save shortlist note:', err);
    } finally {
      setSavingNotes((prev) => ({ ...prev, [candidateId]: false }));
    }
  };

  const exportToCSV = () => {
    if (selectedCandidatesData.length === 0) return;
    const esc = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const refTitle = serverComparison?.reference_job?.job_title || 'Target Position';
    const headers = [
      'Criteria',
      ...selectedCandidatesData.map((c, i) => esc(`${c.name} (Rank #${i + 1})`)),
    ];
    const rows = [
      ['Target Job Offer', esc(refTitle)],
      ...(serverComparison?.note ? [['Cross-Role Notice', esc(serverComparison.note)]] : []),
      ...(serverComparison?.ai_comparison?.recommended_candidate
        ? [['Recommended Candidate', esc(serverComparison.ai_comparison.recommended_candidate)]]
        : []),
      ...(serverComparison?.ai_comparison?.overall_summary
        ? [['Comparison Executive Summary', esc(serverComparison.ai_comparison.overall_summary)]]
        : []),
      ...(serverComparison?.ai_comparison?.decision_rationale
        ? [['Why Recommended Leads', esc(serverComparison.ai_comparison.decision_rationale)]]
        : []),
      ...(Array.isArray(serverComparison?.ai_comparison?.hiring_next_steps) &&
      serverComparison.ai_comparison.hiring_next_steps.length > 0
        ? [
            [
              'Recommended Next Steps for HR',
              esc(serverComparison.ai_comparison.hiring_next_steps.join(' | ')),
            ],
          ]
        : []),
      [
        'Applied Role',
        ...selectedCandidatesData.map((c) =>
          esc(c.applied_job_title || c.preferredJob || c.job_title || '')
        ),
      ],
      ['Fit Verdict', ...selectedCandidatesData.map((c) => esc(c.fit_verdict || ''))],
      ['Overall Match Score', ...selectedCandidatesData.map((c) => `${c.matchScore || 0}%`)],
      ['Skills Score', ...selectedCandidatesData.map((c) => `${c.skillsScore || 0}%`)],
      ['Work Experience Score', ...selectedCandidatesData.map((c) => `${c.experienceScore || 0}%`)],
      [
        'Education',
        ...selectedCandidatesData.map((c) =>
          esc(c.highest_educational_attainment || c.degree || 'Not specified')
        ),
      ],
      ['Education Score', ...selectedCandidatesData.map((c) => `${c.education_score || 0}%`)],
      [
        'Certifications Score',
        ...selectedCandidatesData.map((c) => `${c.certificationsScore || 0}%`),
      ],
      [
        'Resume Completeness',
        ...selectedCandidatesData.map(
          (c) => `${c.completeness_score || 100}% (${c.completeness_status || 'Complete'})`
        ),
      ],
      [
        'What Sets Candidate Apart',
        ...selectedCandidatesData.map((c) => esc(c.key_differentiator || '')),
      ],
      ['Ranking Reasoning', ...selectedCandidatesData.map((c) => esc(c.ai_reasoning || ''))],
      ['Onboarding Outlook', ...selectedCandidatesData.map((c) => esc(c.onboarding_note || ''))],
      [
        'Key Strengths',
        ...selectedCandidatesData.map((c) => esc((c.strengths || []).join(' | '))),
      ],
      [
        'Gaps to Check',
        ...selectedCandidatesData.map((c) => esc((c.weaknesses || []).join(' | '))),
      ],
      [
        'Matched Required Skills',
        ...selectedCandidatesData.map((c) => esc((c.matched_skills || []).join('; '))),
      ],
      [
        'Missing Required Skills',
        ...selectedCandidatesData.map((c) => esc((c.missing_skills || []).join('; '))),
      ],
      [
        'Suggested Interview Questions',
        ...selectedCandidatesData.map((c) => esc((c.interview_questions || []).join(' | '))),
      ],
      ['Email', ...selectedCandidatesData.map((c) => esc(c.email || ''))],
      ['Phone', ...selectedCandidatesData.map((c) => esc(c.phone || ''))],
      [
        'HR Shortlisting Notes',
        ...selectedCandidatesData.map((c) =>
          esc(candidateNotes[c.id] ?? c.hr_shortlist_notes ?? '')
        ),
      ],
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `Candidate_Comparison_Report_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportToPDF = () => {
    window.print();
  };

  const winner = useMemo(() => {
    if (selectedCandidatesData.length === 0) return null;
    return selectedCandidatesData[0];
  }, [selectedCandidatesData]);

  const showAnalysisLoader =
    isComparing &&
    selectedCandidateIds.length >= 2 &&
    (isComparingServer || completedCompareKey !== currentRequestKey);

  const renderPersonRow = (item: RankedPersonItem<CandidateComparisonData, PersonGroup>) => {
    const { person, effectiveApp, appliedToSelectedJob, displayScore } = item;
    const isSelected = person.applications.some((a) => selectedCandidateIds.includes(a.id));
    const isActive = person.applications.some((a) => activeCandidateId === a.id);
    const hasMultiple = person.applications.length > 1;
    const isLimitReached = !isSelected && selectedCandidateIds.length >= MAX_COMPARE_CANDIDATES;

    return (
      <div
        key={person.personKey}
        className={styles.personRow}
        data-active={isActive}
        data-selected={isSelected}
      >
        <div className={styles.personRowMain}>
          <input
            type="checkbox"
            checked={isSelected}
            disabled={isLimitReached}
            title={
              isLimitReached
                ? `Maximum of ${MAX_COMPARE_CANDIDATES} candidates reached`
                : `Select ${person.name} for comparison`
            }
            onChange={() => togglePersonSelection(person, effectiveApp.id)}
            aria-label={`Select ${person.name} for comparison`}
            className={`${styles.candidateCheckbox} ${
              isLimitReached ? 'opacity-40 cursor-not-allowed' : ''
            }`}
          />
          <button
            type="button"
            className={styles.personPreview}
            aria-pressed={isActive}
            onClick={() => {
              setActiveCandidateId(effectiveApp.id);
              if (window.innerWidth < 1024) setMobileTab('profile');
            }}
          >
            <CompareAvatar
              src={resolveCandidateAvatarSrc(effectiveApp)}
              name={person.name}
              size="sm"
            />
            <span className={styles.personIdentity}>
              <strong>{person.name}</strong>
              <span>
                {cleanDisplayText(
                  effectiveApp.applied_job_title || effectiveApp.preferredJob,
                  'Position not specified'
                )}
              </span>
              <span className={styles.personMeta}>
                {appliedToSelectedJob ? 'Applied to selected role' : 'Preview profile'}
                {hasMultiple ? ` · ${person.applications.length} applications` : ''}
              </span>
            </span>
            <span className={styles.personScore}>
              {displayScore}%<small>match</small>
            </span>
          </button>
        </div>

        {hasMultiple && (
          <div
            className="pl-8 pt-2 flex flex-col gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-semibold text-slate-500">Application to compare</span>
            <select
              aria-label={`Application to compare for ${person.name}`}
              value={effectiveApp.id}
              onChange={(e) => {
                const newId = parseInt(e.target.value, 10);
                setPersonSelectedAppMap((prev) => ({ ...prev, [person.personKey]: newId }));
                if (isSelected) {
                  const personAppIds = new Set(person.applications.map((a) => a.id));
                  setSelectedCandidateIds((prev) => [
                    ...prev.filter((id) => !personAppIds.has(id)),
                    newId,
                  ]);
                }
                setActiveCandidateId(newId);
              }}
              className="w-full text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            >
              {person.applications.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.preferredJob || app.applied_job_title || app.job_title || 'Position'}{' '}
                  (Application #{app.id})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    );
  };

  const renderSelectionView = () => (
    <div className={styles.selectionView}>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.eyebrow}>Mariwasa Talent Acquisition</p>
          <h1>Compare Candidates</h1>
          <p className={styles.intro}>
            Select two or three candidates to run a detailed side-by-side suitability comparison
            against your target job offer.
          </p>
        </div>
        <span className={styles.workspaceBadge}>
          <Sparkles size={16} />
          <span>Talent Comparison</span>
        </span>
      </header>

      {/* Comparison Shortlist Tray */}
      <section className={styles.selectionTray} aria-label="Candidates selected for comparison">
        <div className={styles.trayContent}>
          <div className={styles.trayHeading}>
            <span className={styles.trayIcon}>
              <Users size={20} />
            </span>
            <div>
              <h2>
                Comparison Shortlist
                <span>
                  ({selectedCandidateIds.length} of {MAX_COMPARE_CANDIDATES} selected)
                </span>
              </h2>
              <p aria-live="polite">
                {selectedCandidateIds.length < 2
                  ? `Select ${2 - selectedCandidateIds.length} more ${
                      selectedCandidateIds.length === 1 ? 'candidate' : 'candidates'
                    } to start comparing candidates.`
                  : selectedCandidateIds.length >= MAX_COMPARE_CANDIDATES
                    ? `Maximum of ${MAX_COMPARE_CANDIDATES} candidates selected${
                        selectedJob ? ` for ${selectedJob.title || selectedJob.job_title}` : ''
                      }. Ready to compare candidates.`
                    : `Ready to compare ${selectedCandidateIds.length} candidates${
                        selectedJob ? ` for ${selectedJob.title || selectedJob.job_title}` : ''
                      }. You can add 1 more candidate if needed.`}
              </p>
            </div>
          </div>

          {selectionNotice && (
            <div
              role="status"
              className="mt-3.5 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm font-medium flex items-center gap-2.5"
            >
              <AlertTriangle size={16} className="text-amber-600 shrink-0" />
              <span>{selectionNotice}</span>
            </div>
          )}

          {selectedCandidateIds.length > 0 && (
            <div className={styles.selectedChips}>
              {(candidates as CandidateComparisonData[])
                .filter((candidate) => selectedCandidateIds.includes(candidate.id))
                .map((candidate) => (
                  <button
                    type="button"
                    key={candidate.id}
                    className={styles.selectedChip}
                    onClick={() => toggleSelection(candidate.id)}
                    aria-label={`Remove ${candidate.name} from comparison`}
                  >
                    <CompareAvatar
                      src={resolveCandidateAvatarSrc(candidate)}
                      name={candidate.name}
                      size="xs"
                      shape="circle"
                    />
                    <span className={styles.selectedChipLabel}>{candidate.name}</span>
                    <X size={14} className="text-[#D10043] shrink-0" />
                  </button>
                ))}
            </div>
          )}
        </div>

        <div className={styles.trayActions}>
          {selectedCandidateIds.length > 0 && (
            <button type="button" className={styles.clearButton} onClick={clearSelected}>
              Clear selection
            </button>
          )}
          <button
            type="button"
            disabled={
              selectedCandidateIds.length < 2 ||
              selectedCandidateIds.length > MAX_COMPARE_CANDIDATES
            }
            onClick={handleStartComparison}
            className={styles.primaryButton}
          >
            <Scale size={17} />
            <span>
              Compare Candidates ({selectedCandidateIds.length}/{MAX_COMPARE_CANDIDATES})
            </span>
          </button>
        </div>
      </section>

      {/* Mobile / Small-Laptop Tab Switcher (< 1280px) */}
      <div className="xl:hidden flex bg-slate-100 p-1 rounded-xl mb-4 border border-slate-200 shadow-2xs shrink-0 gap-1">
        <button
          type="button"
          aria-pressed={mobileTab === 'list'}
          onClick={() => setMobileTab('list')}
          className={`flex-1 py-2.5 px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            mobileTab === 'list'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users size={14} className={`shrink-0 ${mobileTab === 'list' ? 'text-[#D10043]' : ''}`} />
          <span className="sm:hidden">Directory ({personGroups.length})</span>
          <span className="hidden sm:inline">Candidate Directory ({personGroups.length})</span>
        </button>
        <button
          type="button"
          aria-pressed={mobileTab === 'profile'}
          onClick={() => setMobileTab('profile')}
          className={`flex-1 py-2.5 px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            mobileTab === 'profile'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <User size={14} className={`shrink-0 ${mobileTab === 'profile' ? 'text-[#D10043]' : ''}`} />
          <span className="sm:hidden">Profile Preview</span>
          <span className="hidden sm:inline">Candidate Profile Preview</span>
        </button>
      </div>

      {/* Split-Screen Directory + Profile Preview */}
      <div className={styles.selectionGrid}>
        {/* LEFT COLUMN: Candidate Directory */}
        <div
          data-panel="candidate-list"
          className={`w-full bg-white border border-slate-200 rounded-2xl flex flex-col shrink-0 overflow-hidden ${
            mobileTab === 'list' ? 'flex' : 'hidden xl:flex'
          } max-h-[680px] xl:max-h-none`}
        >
          <div className={styles.listControls}>
            <div className={styles.panelHeading}>
              <h2>Candidate Directory</h2>
              <span>{personGroups.length} available</span>
            </div>

            {/* Target Job Offer Filter */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="compare-against-job-select">Target Job Offer</label>
                {selectedJobId && (
                  <button
                    type="button"
                    onClick={() => handleSelectedJobChange('')}
                    className="text-xs font-semibold text-[#D10043] hover:underline cursor-pointer"
                  >
                    Clear filter
                  </button>
                )}
              </div>
              <select
                id="compare-against-job-select"
                value={selectedJobId}
                onChange={(e) => handleSelectedJobChange(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 hover:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-[#D10043] transition-all font-semibold text-sm text-slate-800 cursor-pointer"
              >
                <option value="">Use original application scores</option>
                {(jobs as Job[]).map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.title || job.job_title}
                  </option>
                ))}
              </select>
            </div>

            {/* Evaluation Criteria Checkboxes (Full Plain-English Labels) */}
            <div>
              <label className="mb-1.5 block">Scoring Criteria</label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={evaluationFilters.skills}
                  onClick={() =>
                    setEvaluationFilters((prev) => ({ ...prev, skills: !prev.skills }))
                  }
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    evaluationFilters.skills
                      ? 'bg-rose-50 text-[#B90038] border-rose-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center ${
                      evaluationFilters.skills
                        ? 'bg-[#D10043] text-white'
                        : 'border border-slate-300'
                    }`}
                  >
                    {evaluationFilters.skills && <Check className="w-2.5 h-2.5 stroke-[3px]" />}
                  </span>
                  <span>Skills</span>
                </button>

                <button
                  type="button"
                  aria-pressed={evaluationFilters.experience}
                  onClick={() =>
                    setEvaluationFilters((prev) => ({ ...prev, experience: !prev.experience }))
                  }
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    evaluationFilters.experience
                      ? 'bg-rose-50 text-[#B90038] border-rose-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center ${
                      evaluationFilters.experience
                        ? 'bg-[#D10043] text-white'
                        : 'border border-slate-300'
                    }`}
                  >
                    {evaluationFilters.experience && <Check className="w-2.5 h-2.5 stroke-[3px]" />}
                  </span>
                  <span>Experience</span>
                </button>

                <button
                  type="button"
                  aria-pressed={evaluationFilters.certifications}
                  onClick={() =>
                    setEvaluationFilters((prev) => ({
                      ...prev,
                      certifications: !prev.certifications,
                    }))
                  }
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    evaluationFilters.certifications
                      ? 'bg-rose-50 text-[#B90038] border-rose-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center ${
                      evaluationFilters.certifications
                        ? 'bg-[#D10043] text-white'
                        : 'border border-slate-300'
                    }`}
                  >
                    {evaluationFilters.certifications && (
                      <Check className="w-2.5 h-2.5 stroke-[3px]" />
                    )}
                  </span>
                  <span>Certifications</span>
                </button>
              </div>
            </div>

            {/* Candidate Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                aria-label="Search candidates by name, role, or skill"
                placeholder="Search by name, role, or skill"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-10 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-[#D10043] transition-all font-medium text-sm text-slate-800 placeholder:text-slate-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  className={styles.clearSearch}
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear candidate search"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Directory List */}
          <div ref={listScrollRef} className={styles.candidateList}>
            {isLoading ? (
              <div role="status" className="flex flex-col items-center justify-center py-16 gap-2.5">
                <div className="w-8 h-8 border-2 border-rose-100 border-t-[#D10043] rounded-full animate-spin" />
                <p className="text-slate-600 text-xs font-semibold">Loading candidates</p>
              </div>
            ) : candidatesError ? (
              <div className={styles.emptyState} role="alert">
                <AlertTriangle size={24} />
                <h3>Could not load candidates</h3>
                <p>Please try again to load the candidate directory.</p>
                <button type="button" onClick={() => refetchCandidates()}>
                  Try Again
                </button>
              </div>
            ) : personGroups.length === 0 ? (
              <div className="text-center py-12 px-4">
                <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center mx-auto mb-3 border border-slate-200">
                  <Users className="w-5 h-5 text-slate-400" />
                </div>
                <h4 className="text-sm font-semibold text-slate-800">No candidates found</h4>
                <p className="text-xs text-slate-500 mt-1">
                  {searchQuery
                    ? 'Try searching with a different name, job role, or skill.'
                    : 'Candidates will appear here once applications are submitted.'}
                </p>
                {searchQuery && (
                  <button
                    type="button"
                    className="text-xs font-semibold text-[#D10043] mt-3 hover:underline cursor-pointer"
                    onClick={() => setSearchQuery('')}
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : selectedJob ? (
              <>
                <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-200/70 rounded-xl mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-800">
                    Applied to this job ({appliedToJob.length})
                  </span>
                </div>

                {appliedToJob.length > 0 ? (
                  <div className="divide-y divide-slate-100">
                    {appliedToJob.map(renderPersonRow)}
                  </div>
                ) : (
                  <p className="px-3 py-3 text-xs font-medium text-slate-500">
                    No applicants have applied directly to this job yet.
                  </p>
                )}

                {otherApplicants.length > 0 && (
                  <>
                    <div className="pt-3 pb-1.5">
                      <div className="px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Other candidates ({otherApplicants.length})
                        </span>
                      </div>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {otherApplicants.map(renderPersonRow)}
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="divide-y divide-slate-100">
                {otherApplicants.map(renderPersonRow)}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Candidate Profile Preview */}
        <div
          data-panel="profile"
          className={`flex-1 bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 ${
            mobileTab === 'profile' ? 'flex' : 'hidden xl:flex'
          } overflow-hidden`}
        >
          {/* Mobile / Small-Laptop Back Button */}
          <div className="xl:hidden p-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileTab('list')}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-[#D10043] transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>Back to Candidate Directory</span>
            </button>
            <span className="text-xs font-semibold text-slate-500">Profile Preview</span>
          </div>

          {activeCandidate ? (
            <div className="flex-grow flex flex-col min-h-0 overflow-y-auto xl:overflow-hidden xl:h-full">
              {/* Profile Header */}
              <div className={styles.profileHeader}>
                <div className="flex flex-col min-[420px]:flex-row items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
                  <CompareAvatar
                    src={resolveCandidateAvatarSrc(activeCandidate)}
                    name={activeCandidate.name}
                    size="xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight leading-tight break-words">
                        {activeCandidate.name}
                      </h2>
                      {activeCandidateAppliedToSelectedJob && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold shrink-0">
                          Applied to Selected Role
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 font-medium mt-1 break-words">
                      {cleanDisplayText(
                        activeCandidate.applied_job_title || activeCandidate.preferredJob,
                        'Position not specified'
                      )}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-2 text-xs text-slate-600 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="break-all">
                          {cleanDisplayText(activeCandidate.email, 'Email not provided')}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{cleanDisplayText(activeCandidate.phone, 'Phone not provided')}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          {cleanDisplayText(activeCandidate.location, 'Location not specified')}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Suitability Score & Shortlist Toggle */}
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-4 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
                  <div className="text-left sm:text-right">
                    <p className="text-xs font-semibold text-slate-500">Overall Match</p>
                    {(() => {
                      const activeScore = activeCandidateEvaluated?.matchScore || 0;
                      return (
                        <p
                          className={`text-2xl font-semibold leading-none mt-1 tabular-nums ${
                            activeScore > 0 ? 'text-[#D10043]' : 'text-slate-500'
                          }`}
                        >
                          {activeScore}%
                        </p>
                      );
                    })()}
                  </div>

                  {(() => {
                    const personAppIds = new Set(
                      (candidates as CandidateComparisonData[])
                        .filter((c) => isSamePerson(activeCandidate, c))
                        .map((c) => c.id)
                    );
                    const isSelected = selectedCandidateIds.some((id) => personAppIds.has(id));
                    const isMaxReached =
                      !isSelected && selectedCandidateIds.length >= MAX_COMPARE_CANDIDATES;

                    return (
                      <button
                        type="button"
                        disabled={isMaxReached}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedCandidateIds((prev) =>
                              prev.filter((id) => !personAppIds.has(id))
                            );
                            setSelectionNotice('');
                          } else {
                            toggleSelection(activeCandidate.id);
                          }
                        }}
                        className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all border ${
                          isSelected
                            ? 'bg-rose-50 text-[#B90038] border-rose-200 hover:bg-rose-100 cursor-pointer'
                            : isMaxReached
                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                              : 'bg-[#D10043] text-white border-[#D10043] hover:bg-[#B90038] shadow-2xs cursor-pointer'
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <XCircle className="w-4 h-4" />
                            <span>Remove from Shortlist</span>
                          </>
                        ) : isMaxReached ? (
                          <>
                            <AlertTriangle className="w-4 h-4" />
                            <span>Maximum {MAX_COMPARE_CANDIDATES} Selected</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-4 h-4" />
                            <span>Add to Shortlist</span>
                          </>
                        )}
                      </button>
                    );
                  })()}
                </div>
              </div>

              {/* Scrollable Profile Details */}
              <div className={styles.profileBody}>
                {/* 4 Pillar Score Breakdown Cards (Full Plain-English Labels) */}
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
                    Score Breakdown
                  </h4>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                    <div
                      className={`p-4 border rounded-xl text-center transition-all ${
                        evaluationFilters.skills
                          ? 'bg-blue-50/50 border-blue-200/70'
                          : 'bg-slate-50 border-slate-200 opacity-60'
                      }`}
                    >
                      <Zap
                        className={`w-4 h-4 mx-auto mb-1.5 ${
                          evaluationFilters.skills ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      />
                      <p className="text-xl font-semibold text-slate-900 tabular-nums">
                        {activeCandidateEvaluated?.skillsScore || 0}%
                      </p>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5">Skills</p>
                    </div>

                    <div
                      className={`p-4 border rounded-xl text-center transition-all ${
                        evaluationFilters.experience
                          ? 'bg-violet-50/50 border-violet-200/70'
                          : 'bg-slate-50 border-slate-200 opacity-60'
                      }`}
                    >
                      <Briefcase
                        className={`w-4 h-4 mx-auto mb-1.5 ${
                          evaluationFilters.experience ? 'text-violet-600' : 'text-slate-400'
                        }`}
                      />
                      <p className="text-xl font-semibold text-slate-900 tabular-nums">
                        {activeCandidateEvaluated?.experienceScore || 0}%
                      </p>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5">Work Experience</p>
                    </div>

                    <div className="p-4 border rounded-xl text-center bg-emerald-50/50 border-emerald-200/70">
                      <GraduationCap className="w-4 h-4 mx-auto mb-1.5 text-emerald-600" />
                      <p className="text-xl font-semibold text-slate-900 tabular-nums">
                        {activeCandidateEvaluated?.education_score ??
                          activeCandidateEvaluated?.educationScore ??
                          0}
                        %
                      </p>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5">Education</p>
                    </div>

                    <div
                      className={`p-4 border rounded-xl text-center transition-all ${
                        evaluationFilters.certifications
                          ? 'bg-amber-50/50 border-amber-200/70'
                          : 'bg-slate-50 border-slate-200 opacity-60'
                      }`}
                    >
                      <Award
                        className={`w-4 h-4 mx-auto mb-1.5 ${
                          evaluationFilters.certifications ? 'text-amber-600' : 'text-slate-400'
                        }`}
                      />
                      <p className="text-xl font-semibold text-slate-900 tabular-nums">
                        {activeCandidateEvaluated?.certificationsScore || 0}%
                      </p>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5">Certifications</p>
                    </div>
                  </div>
                </div>

                {/* AI Evaluation Summary */}
                {activeCandidate.ai_summary && (
                  <div className="bg-rose-50/40 border border-rose-200/70 rounded-xl p-4 sm:p-5">
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles className="w-4 h-4 text-[#D10043]" />
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[#B90038]">
                        AI Evaluation Summary
                      </h4>
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed">
                      {activeCandidate.ai_summary}
                    </p>
                  </div>
                )}

                {/* Education, Work Experience & Certifications */}
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                  {activeCandidateEvaluated && (
                    <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Education
                        </h4>
                        {(() => {
                          const eduSt = resolveCriterionStatus({
                            explicitStatus: activeCandidateEvaluated.education_status,
                            reason: activeCandidateEvaluated.education_reason,
                            score:
                              activeCandidateEvaluated.education_score ??
                              activeCandidateEvaluated.educationScore ??
                              0,
                          });
                          return (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                getCriterionStatusBadgeStyle(eduSt).badgeClass
                              }`}
                            >
                              {eduSt}
                            </span>
                          );
                        })()}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {!isNoValueRequirement(
                          activeCandidateEvaluated.candidate_degree ||
                            activeCandidate.degree ||
                            activeCandidate.highest_educational_attainment
                        )
                          ? activeCandidateEvaluated.candidate_degree ||
                            activeCandidate.degree ||
                            activeCandidate.highest_educational_attainment
                          : 'Not specified'}
                      </p>
                      {activeCandidateEvaluated.education_reason && (
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {activeCandidateEvaluated.education_reason}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-4 space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Work Experience
                    </h4>
                    <p className="text-sm font-semibold text-slate-900 break-words">
                      {cleanDisplayText(activeCandidate.company, 'Company not specified')}
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed break-words">
                      {cleanDisplayText(
                        activeCandidate.relevance,
                        'No work history summary recorded'
                      )}
                    </p>
                    {activeCandidate.experience_reason && (
                      <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-200/70">
                        {activeCandidate.experience_reason}
                      </p>
                    )}
                  </div>

                  <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-4 space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Certifications
                    </h4>
                    <p className="text-sm font-semibold text-slate-900 break-words">
                      {!isNoValueRequirement(
                        activeCandidate.candidate_certifications || activeCandidate.certifications
                      )
                        ? activeCandidate.candidate_certifications || activeCandidate.certifications
                        : 'No certifications listed'}
                    </p>
                    {activeCandidate.certifications_reason && (
                      <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-200/70">
                        {activeCandidate.certifications_reason}
                      </p>
                    )}
                  </div>
                </div>

                {/* Skills Evaluation */}
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Skills Evaluation
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-emerald-50/40 border border-emerald-200/70 rounded-xl p-4">
                      <h5 className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 mb-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Matched Required Skills</span>
                      </h5>
                      <div className="flex flex-wrap gap-1.5">
                        {activeCandidate.matched_skills &&
                        activeCandidate.matched_skills.length > 0 ? (
                          activeCandidate.matched_skills.map((skill, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 bg-white text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold"
                            >
                              {skill}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-slate-500">No exact matches stored</span>
                        )}
                      </div>
                    </div>

                    <div className="bg-rose-50/40 border border-rose-200/70 rounded-xl p-4">
                      <h5 className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 mb-2.5">
                        <XCircle className="w-4 h-4 text-rose-500" />
                        <span>Missing Required Skills</span>
                      </h5>
                      <div className="flex flex-wrap gap-1.5">
                        {activeCandidate.missing_skills &&
                        activeCandidate.missing_skills.length > 0 ? (
                          activeCandidate.missing_skills.map((skill, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 bg-white text-rose-800 border border-rose-200 rounded-lg text-xs font-semibold"
                            >
                              {skill}
                            </span>
                          ))
                        ) : (activeCandidate.requirement_evaluations || []).some(
                            (r) =>
                              r.field === 'skills' &&
                              (r.status === 'Not confirmed' || r.status === 'Possible match')
                          ) ? (
                          <span className="text-xs text-slate-700 font-medium">
                            Unconfirmed skills are awaiting candidate confirmation
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-700 font-semibold">
                            All required skills are covered
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <RequirementEvidence
                    items={activeCandidate.requirement_evaluations}
                    clarificationResponses={activeCandidate.clarification_responses}
                    confirmedAt={activeCandidate.created_at || activeCandidate.date}
                  />

                  {activeCandidate.skills_reason && (
                    <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-4">
                      <p className="text-xs font-semibold text-slate-500 mb-1">
                        Skills Assessment Note
                      </p>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {activeCandidate.skills_reason}
                      </p>
                    </div>
                  )}
                </div>

                {/* Strengths & Areas to Check */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-4 space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                      Key Strengths
                    </h4>
                    {activeCandidate.strengths && activeCandidate.strengths.length > 0 ? (
                      activeCandidate.strengths.map((str, idx) => (
                        <div
                          key={idx}
                          className="flex gap-2 items-start text-xs sm:text-sm text-slate-700 leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{str}</span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-500">No specific strengths listed yet</p>
                    )}
                  </div>

                  <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-4 space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                      Areas to Check
                    </h4>
                    {activeCandidate.weaknesses && activeCandidate.weaknesses.length > 0 ? (
                      activeCandidate.weaknesses.map((weak, idx) => (
                        <div
                          key={idx}
                          className="flex gap-2 items-start text-xs sm:text-sm text-slate-700 leading-relaxed"
                        >
                          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          <span>{weak}</span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-500">No specific gaps identified yet</p>
                    )}
                  </div>
                </div>

                {/* AI Recommendations */}
                {activeCandidate.recommendations && activeCandidate.recommendations.length > 0 && (
                  <div className="bg-emerald-50/40 border border-emerald-200/70 rounded-xl p-4 space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-800">
                      Hiring Recommendations
                    </h4>
                    {activeCandidate.recommendations.map((rec, idx) => (
                      <div
                        key={idx}
                        className="flex gap-2 items-start text-xs sm:text-sm text-slate-700 leading-relaxed"
                      >
                        <Star className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0 mt-0.5" />
                        <span>{rec}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center bg-slate-50/40">
              <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center mb-3 border border-slate-200 shadow-2xs">
                <Users className="w-6 h-6 text-slate-400" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">No Candidate Selected</h3>
              <p className="text-sm text-slate-500 mt-1 max-w-sm leading-relaxed">
                Select any candidate from the directory to preview their profile, match scores, and
                qualifications.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Mobile / Small-Laptop Floating Action Bar (< 1280px) */}
      {selectedCandidateIds.length >= 2 && (
        <div className="xl:hidden fixed bottom-4 inset-x-3 sm:inset-x-6 z-40 bg-slate-900/95 backdrop-blur-md text-white px-3.5 py-3 rounded-2xl shadow-lg border border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#D10043] text-white flex items-center justify-center font-semibold text-sm shrink-0">
              {selectedCandidateIds.length}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white leading-snug">Candidates Ready</p>
              <p className="text-[11px] sm:text-xs text-slate-300 leading-snug">
                Compare candidates side by side
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleStartComparison}
            className="px-3.5 sm:px-4 py-2.5 bg-[#D10043] hover:bg-[#B90038] text-white font-semibold text-xs rounded-xl flex items-center gap-1.5 shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
          >
            <TrendingUp size={14} />
            <span>Compare Now</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-[#F8FAFC] text-slate-800 antialiased min-h-screen font-sans flex flex-col overflow-x-clip selection:bg-rose-100 selection:text-[#D10043]">
      <Helmet>
        <title>Candidate Comparison | Mariwasa Recruitment HR Portal</title>
      </Helmet>

      <Header />

      <div className="flex flex-1 min-h-0 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} ${styles.workspace} overflow-x-clip`}>
          {!isComparing ? (
            renderSelectionView()
          ) : showAnalysisLoader ? (
            <CompareAnalysisLoader
              candidates={loaderCandidates}
              targetJobTitle={loaderTargetJobTitle}
              onCancel={() => setIsComparing(false)}
            />
          ) : (
            <CompareResultsView
              selectedCandidatesData={selectedCandidatesData}
              winner={winner}
              isAllZero={isAllZero}
              hasTiedWinner={hasTiedWinner}
              categoryWinners={categoryWinners}
              serverComparison={serverComparison}
              serverCompareError={serverCompareError}
              jobs={jobs as Job[]}
              selectedRefJobId={selectedRefJobId}
              evaluationFilters={evaluationFilters}
              compareViewMode={compareViewMode}
              onCompareViewModeChange={setCompareViewMode}
              onChangeReferenceJob={handleChangeReferenceJobInResults}
              onRetryComparison={handleRetryComparison}
              onBackToSelection={() => setIsComparing(false)}
              onExportCSV={exportToCSV}
              onExportPDF={exportToPDF}
              candidateNotes={candidateNotes}
              savingNotes={savingNotes}
              savedSuccess={savedSuccess}
              onNoteChange={(candidateId, value) =>
                setCandidateNotes((prev) => ({ ...prev, [candidateId]: value }))
              }
              onSaveNote={handleSaveNote}
              styles={styles}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default CompareCandidates;
