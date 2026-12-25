'use client';
import { useEffect } from 'react';
import { chatSocket } from '@/lib/chat';

/**
 * Counts the person as online for the admins. The dashboard menu does this for dashboard pages; signed-in pages
 * outside the dashboard (the live class, an exam) need it too, or someone who opens them directly looks offline.
 */
export function KeepOnline() {
  useEffect(() => { chatSocket(); }, []);
  return null;
}
