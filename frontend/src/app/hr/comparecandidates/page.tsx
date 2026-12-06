'use client';

import React, { Suspense } from 'react';
import CompareCandidates from '../../../views/hr/CompareCandidates';
import AuthLoadingScreen from '../../../components/auth/AuthLoadingScreen';

export default function CompareCandidatesPageRoute() {
  return (
    <Suspense fallback={<AuthLoadingScreen stage="verifying_session" role="HR" />}>
      <CompareCandidates />
    </Suspense>
  );
}
