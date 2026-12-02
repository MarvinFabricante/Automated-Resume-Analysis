'use client';

import React from 'react';
import '../../styles/hr-portal.css';
import ProtectedRoute from '../../ProtectedRoutes';

export default function HRLayout({ children }: { children: React.ReactNode }) {
  return <ProtectedRoute allowedRole="HR"><div className="hr-portal">{children}</div></ProtectedRoute>;
}
