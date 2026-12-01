'use client';

import ProtectedRoute from '../../../ProtectedRoutes';
import AdminJobOversight from '../../../views/admin/JobManagement';

export default function AdminJobOversightRoute() {
  return (
    <ProtectedRoute allowedRole="ADMIN">
      <AdminJobOversight />
    </ProtectedRoute>
  );
}
