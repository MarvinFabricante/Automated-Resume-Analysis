'use client';

import React, { Suspense } from 'react';
import PublicRoute from '../../PublicRoute';
import ResetPassword from '../../views/publicPages/authenticationPages/ResetPassword';
import AuthLoadingScreen from '../../components/auth/AuthLoadingScreen';

export default function ResetPasswordPage() {
  return (
    <PublicRoute>
      <Suspense fallback={<AuthLoadingScreen stage="loading_reset" />}>
        <ResetPassword />
      </Suspense>
    </PublicRoute>
  );
}
