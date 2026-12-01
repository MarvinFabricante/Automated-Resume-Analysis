'use client';

import ProtectedRoute from '../../../ProtectedRoutes';
import HRJobManagementPage from '../../../views/hr/JobManagement';

export default function HRJobsPageRoute() {
  return (
    <ProtectedRoute allowedRole="HR">
      <HRJobManagementPage />
    </ProtectedRoute>
  );
}
