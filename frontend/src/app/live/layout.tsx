import type { Metadata } from 'next';
import { KeepOnline } from '@/components/keep-online';
export const metadata: Metadata = { robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return <><KeepOnline />{children}</>; }
