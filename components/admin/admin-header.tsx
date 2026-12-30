'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Menu, LogOut } from 'lucide-react';
import { HelpGuideButton } from '@/components/help/help-guide-dialog';
import { resetChatSession } from '@/lib/chat/session';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

interface AdminHeaderProps {
  onMenuClick: () => void;
}

export function AdminHeader({ onMenuClick }: AdminHeaderProps) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const resolvedUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    let requestGeneration = 0;
    const resolve = async (generation: number) => {
      const result = await supabase.auth.getUser();
      if (result.error) return;
      const id = result.data.user?.id ?? null;
      if (!active || generation !== requestGeneration) return;
      if (resolvedUserId.current !== undefined && resolvedUserId.current !== id) {
        resetChatSession();
      }
      resolvedUserId.current = id;
    };
    const deferResolve = () => {
      const generation = ++requestGeneration;
      setTimeout(() => { void resolve(generation); }, 0);
    };
    deferResolve();
    const { data } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      if (event === 'INITIAL_SESSION' && !session) return;
      if (event === 'SIGNED_OUT' && !session) {
        requestGeneration += 1;
        if (resolvedUserId.current !== undefined && resolvedUserId.current !== null) {
          resetChatSession();
        }
        resolvedUserId.current = null;
        return;
      }
      deferResolve();
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  const handleLogout = async () => {
    resetChatSession();
    await supabase.auth.signOut();
    router.push('/admin/login');
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-[95] border-b bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-16 items-center gap-4 px-4 sm:px-6 lg:px-8">
        <button
          onClick={onMenuClick}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition hover:bg-accent hover:text-accent-foreground"
          aria-label="Toggle navigation menu"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>

        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="hidden sm:inline text-foreground font-semibold">Admin</span>
          <span className="hidden sm:inline text-muted-foreground/40">/</span>
          <span>SmartMap Control Center</span>
        </div>

        <div className="flex-1" />

        <HelpGuideButton
          size="sm"
          className="text-muted-foreground hover:text-foreground"
          showLabel={false}
        />

        <Button variant="ghost" size="sm" onClick={handleLogout} className="gap-2 text-muted-foreground hover:text-destructive">
          <LogOut className="h-4 w-4" aria-hidden />
          Logout
        </Button>
      </div>
    </header>
  );
}
