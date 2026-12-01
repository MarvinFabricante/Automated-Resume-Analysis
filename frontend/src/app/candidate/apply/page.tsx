'use client';

import ProtectedRoute from '../../../ProtectedRoutes';
import GeneralApplicationFlow from '../../../views/candidate/GeneralApplicationFlow';

export default function GeneralApplicationRoute() {
  return (
    <ProtectedRoute allowedRole="CANDIDATE">
      <GeneralApplicationFlow />
    </ProtectedRoute>
  );
}
