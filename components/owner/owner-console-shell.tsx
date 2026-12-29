"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2, LayoutDashboard, LogOut, Plus } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { resetChatSession } from "@/lib/chat/session";

type OwnerConsoleShellProps = {
  children: React.ReactNode;
  userEmail: string | null;
  isOwner: boolean;
};

export function OwnerConsoleShell({
  children,
  userEmail,
  isOwner,
}: OwnerConsoleShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const resolvedAccountRef = useRef<string | null | undefined>(undefined);

  const isLoginRoute = pathname === "/owner/login";

  useEffect(() => {
    if (isLoginRoute || !userEmail) {
      if (resolvedAccountRef.current !== undefined && resolvedAccountRef.current !== null) {
        resetChatSession();
      }
      resolvedAccountRef.current = null;
      return;
    }
    if (resolvedAccountRef.current !== undefined && resolvedAccountRef.current !== userEmail) {
      resetChatSession();
    }
    resolvedAccountRef.current = userEmail;
  }, [isLoginRoute, userEmail]);

  async function handleSignOut() {
    setSigningOut(true);
    resetChatSession();
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/owner/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  if (isLoginRoute || !userEmail) {
    return (
      <div className="min-h-[100dvh] bg-muted/30 text-foreground">
        <main id="main-content" tabIndex={-1} className="min-h-[100dvh] outline-none">
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-muted/30 text-foreground">
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <Link
              href={isOwner ? "/owner" : "/owner/apply"}
              aria-label="Owner Console"
              className="flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight text-foreground"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="hidden sm:inline">Owner Console</span>
            </Link>

            <nav aria-label="Owner console navigation" className="flex items-center gap-1">
              {isOwner && (
                <>
                  <NavLink href="/owner" active={pathname === "/owner"}>
                    <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Dashboard</span>
                  </NavLink>
                  <NavLink
                    href="/owner/listings/new"
                    active={pathname === "/owner/listings/new"}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only xs:hidden">New Listing</span>
                    <span className="hidden xs:inline sm:inline">New Listing</span>
                  </NavLink>
                </>
              )}
              <NavLink href="/boarding-houses" active={false}>
                <span>Boarding Houses</span>
              </NavLink>
            </nav>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <span
              className="hidden max-w-[200px] truncate rounded-full border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground md:inline-block"
              title={userEmail}
            >
              {userEmail}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1.5 rounded-full text-muted-foreground hover:text-destructive"
              aria-label={signingOut ? "Signing out" : "Sign out"}
              disabled={signingOut}
              onClick={handleSignOut}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">
                {signingOut ? "Signing out..." : "Sign out"}
              </span>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
    </div>
  );
}

function NavLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition sm:text-sm",
        active
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
