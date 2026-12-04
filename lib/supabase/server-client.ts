import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

let serviceClient: SupabaseClient | null = null;
let serviceClientUrl: string | null = null;
let serviceClientKey: string | null = null;

let publicClient: SupabaseClient | null = null;
let publicClientUrl: string | null = null;
let publicClientKey: string | null = null;

export const getSupabaseServerClient = async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const cookieStoreMaybePromise = cookies();
  const cookieStore =
    cookieStoreMaybePromise instanceof Promise
      ? await cookieStoreMaybePromise
      : cookieStoreMaybePromise;

  if (!url || !anonKey) {
    return createServerClient("http://localhost:3000", "placeholder", {
      cookies: { getAll() { return []; }, setAll() {} },
    });
  }

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            (cookieStore as any).set?.(name, value, options);
          });
        } catch {
        }
      },
    },
  });
};

export const getSupabaseServiceRoleClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    return createSupabaseClient("http://localhost:3000", "placeholder");
  }

  if (
    serviceClient &&
    serviceClientUrl === url &&
    serviceClientKey === serviceRoleKey
  ) {
    return serviceClient;
  }

  serviceClient = createSupabaseClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  serviceClientUrl = url;
  serviceClientKey = serviceRoleKey;
  return serviceClient;
};

export const getSupabasePublicClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error("Supabase public client configuration is unavailable");
  }

  if (
    publicClient &&
    publicClientUrl === url &&
    publicClientKey === anonKey
  ) {
    return publicClient;
  }

  publicClient = createSupabaseClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  publicClientUrl = url;
  publicClientKey = anonKey;
  return publicClient;
};

export const getSupabaseAdminClient = async (options?: { requireServiceRole?: boolean }) => {
  try {
    return { client: getSupabaseServiceRoleClient(), isServiceRole: true };
  } catch (error) {
    console.error("[getSupabaseAdminClient] Service role client unavailable:", error instanceof Error ? error.message : error);
    if (options?.requireServiceRole) {
      throw error;
    }
    const client = await getSupabaseServerClient();
    return { client, isServiceRole: false };
  }
};
