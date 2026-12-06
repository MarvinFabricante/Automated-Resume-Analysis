'use client';

import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from '@/utils/navigation';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { RootState } from '../../redux/store';
import Header from '../../components/layout/Header';
import Sidebar from '../../components/layout/Sidebar';
import { portalPageClassName } from '@/styles/portal';
import ApplicationFormWizard from '../../components/application/ApplicationFormWizard';
import recruitmentFlowService, { ApplicantProfileData } from '../../services/recruitmentFlowService';

const CandidateProfileForm: React.FC = () => {
  const navigate = useNavigate();
  const { jobId } = useParams<{ jobId?: string }>();
  const { user: accountEmail } = useSelector((state: RootState) => state.auth);

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ApplicantProfileData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingFinal, setSavingFinal] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    recruitmentFlowService
      .getMyProfile()
      .then((res) => {
        if (active) setProfile(res.data);
      })
      .catch((err: any) => {
        if (active) {
          setLoadError(
            err?.response?.data?.detail ||
              'Could not load your application profile. Please refresh and try again.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleComplete = async (completedProfile: ApplicantProfileData) => {
    setSavingFinal(true);
    try {
      await recruitmentFlowService.saveMyProfile({
        personal_info: completedProfile.personal_info,
        education_entries: completedProfile.education_entries,
        work_experience_entries: completedProfile.work_experience_entries,
        skills: completedProfile.skills,
        certifications_trainings: completedProfile.certifications_trainings,
        languages: completedProfile.languages,
        availability: completedProfile.availability,
        expected_salary: completedProfile.expected_salary,
        documents: completedProfile.documents,
        field_sources: completedProfile.field_sources,
        uncertain_fields: completedProfile.uncertain_fields,
        draft_step: 8,
        confirmed_details_correct: true,
      });
      toast.success('Application profile saved.');
      if (jobId) {
        navigate(`/candidate/apply/${jobId}`);
      } else {
        navigate('/candidate/profile');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Could not save your profile.');
    } finally {
      setSavingFinal(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <Header />
      <div className="flex flex-1 min-w-0">
        <Sidebar />
        <main className={`${portalPageClassName} space-y-5`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">
                Application Profile
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Complete your structured profile once — upload your resume to help fill in this form,
                or enter details manually.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
              Loading your application form...
            </div>
          ) : loadError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
              {loadError}
            </div>
          ) : (
            <ApplicationFormWizard
              initialProfile={profile}
              accountEmail={accountEmail || profile?.account_email || ''}
              finalButtonLabel={jobId ? 'Save & continue' : 'Save profile'}
              submittingFinal={savingFinal}
              applicationSessionKey={jobId ? `job_${jobId}` : 'candidate_profile'}
              onComplete={handleComplete}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default CandidateProfileForm;
