'use client';

import ProtectedRoute from '@/ProtectedRoutes';
import TakeAssessmentFlow from '@/views/candidate/TakeAssessmentFlow';

export default function CandidateTakeAssessmentPage() {
  return (
    <ProtectedRoute allowedRole="CANDIDATE">
      <TakeAssessmentFlow />
    </ProtectedRoute>
  );
}
