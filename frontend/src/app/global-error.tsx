'use client';
import './globals.css';
import { ErrorView } from '@/components/error-view';

/** Shown when even the root layout fails. It replaces the whole page, so it brings its own html and body. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="bg-paper text-ink">
        <ErrorView {...props} />
      </body>
    </html>
  );
}
