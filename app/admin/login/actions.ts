'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getCurrentUserRoles } from '@/lib/auth/server';
import { canAccessAdminArea } from '@/lib/auth/roles';
import { consumeRateLimit, getTrustedClientIp } from '@/lib/security/rate-limit';

const GENERIC_LOGIN_ERROR = 'Invalid email or password.';
const RATE_LIMIT_ERROR = 'Too many login attempts. Please try again later.';

const LOGIN_RATE_LIMIT_SCOPE = 'auth:admin-login';
const LOGIN_REQUEST_LIMIT = 10;
const LOGIN_WINDOW_SECONDS = 15 * 60;

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(1024),
});

export async function login(formData: FormData) {
  const requestHeaders = await headers();
  const ip = getTrustedClientIp(requestHeaders);
  if (!ip) {
    return { error: RATE_LIMIT_ERROR };
  }

  const quota = await consumeRateLimit({
    scope: LOGIN_RATE_LIMIT_SCOPE,
    subject: ip,
    requestLimit: LOGIN_REQUEST_LIMIT,
    windowSeconds: LOGIN_WINDOW_SECONDS,
  });
  if (!quota.allowed) {
    return { error: RATE_LIMIT_ERROR };
  }

  const rawEmail = formData.get('email');
  const rawPassword = formData.get('password');
  const parsed = loginSchema.safeParse({
    email: typeof rawEmail === 'string' ? rawEmail : '',
    password: typeof rawPassword === 'string' ? rawPassword : '',
  });
  if (!parsed.success) {
    return { error: GENERIC_LOGIN_ERROR };
  }

  const cookieStore = await cookies();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        },
      },
    }
  );

  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return { error: GENERIC_LOGIN_ERROR };
  }

  const roles = await getCurrentUserRoles(data.user.id, supabase);
  if (!canAccessAdminArea(roles)) {
    await supabase.auth.signOut();
    return { error: GENERIC_LOGIN_ERROR };
  }

  redirect('/admin');
}
