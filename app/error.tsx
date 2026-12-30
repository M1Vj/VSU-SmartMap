'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AlertCircle, WifiOff, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { captureClientLogEvent } from '@/components/observability/app-logging-provider'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const [isOffline, setIsOffline] = useState(false);
  const isChunkError = /chunk|module/i.test(error.message ?? "");

  useEffect(() => {
    console.error(error);
    captureClientLogEvent({
      level: "fatal",
      eventName: "next.route_error",
      message: error.message || "Route error boundary rendered",
      metadata: {
        name: error.name,
        digest: error.digest,
        stack: error.stack,
      },
    });
    setIsOffline(!navigator.onLine);

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [error]);

  const handleReload = () => {
    window.location.reload();
  };

  if (isOffline || isChunkError) {
    return (
      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center outline-none"
      >
        <div className="rounded-full bg-amber-500/10 p-4">
          <WifiOff className="h-8 w-8 text-amber-500" />
        </div>
        <div className="space-y-2" role="alert">
          <h1 className="text-2xl font-bold">{isOffline ? "You’re Offline" : "This page needs to reload"}</h1>
          <p className="text-muted-foreground max-w-md mx-auto">
            {isOffline
              ? "Some content couldn’t be loaded. Check your connection and try again."
              : "This part of SmartMap couldn’t load. Try again or reload the page."}
          </p>
        </div>
        <div className="flex gap-3">
          <Button type="button" onClick={handleReload} variant="default">
            <RefreshCw className="h-4 w-4 mr-2" />
            Reload Page
          </Button>
          <Button asChild variant="outline">
            <Link href="/offline">View Offline</Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center outline-none"
    >
      <div className="rounded-full bg-destructive/10 p-4">
        <AlertCircle className="h-8 w-8 text-destructive" />
      </div>
      <div className="space-y-2" role="alert">
        <h1 className="text-2xl font-bold">Something went wrong!</h1>
        <p className="text-muted-foreground max-w-md mx-auto">
          We couldn&apos;t load this page. Try again or reload the page.
        </p>
      </div>
      <div className="flex gap-3">
        <Button type="button" onClick={() => reset()}>Try again</Button>
        <Button type="button" onClick={handleReload} variant="outline">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Reload Page
        </Button>
      </div>
    </main>
  )
}
