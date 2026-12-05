'use client';

import React, { Suspense } from 'react';
import GoogleCallback from '../../../views/publicPages/authenticationPages/GoogleCallback';
import AuthLoadingScreen from '../../../components/auth/AuthLoadingScreen';

export default function GoogleCallbackPage() {
  return (
    <Suspense fallback={<AuthLoadingScreen stage="google_callback" />}>
      <GoogleCallback />
    </Suspense>
  );
}
