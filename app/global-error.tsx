'use client'

import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { captureClientLogEvent } from "@/components/observability/app-logging-provider"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
    captureClientLogEvent({
      level: "fatal",
      eventName: "next.global_error",
      message: error.message || "Global error boundary rendered",
      metadata: {
        name: error.name,
        digest: error.digest,
        stack: error.stack,
      },
    })
  }, [error])

  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <main
          id="main-content"
          tabIndex={-1}
          className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center outline-none"
        >
          <h2 className="text-2xl font-bold">Something went wrong!</h2>
          <Button onClick={() => reset()}>Try again</Button>
        </main>
      </body>
    </html>
  )
}
