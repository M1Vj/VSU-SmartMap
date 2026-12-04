type TourRouteEntry = {
  readonly path: string;
  readonly hasTour: boolean;
};

/**
 * Lightweight route table mirroring ROUTE_GUIDES in ./guides.tsx so root-layout
 * callers like TourNudge can check tour eligibility without bundling the full
 * help-guide copy on every page.
 *
 * Routes without a tour (hasTour: false) are included so more-specific routes
 * such as /owner/login and /admin/login win longest-prefix matching instead of
 * falling back to /owner or /admin.
 */
export const TOUR_ROUTE_ENTRIES: readonly TourRouteEntry[] = [
  { path: "/", hasTour: true },
  { path: "/schedule", hasTour: true },
  { path: "/boarding-houses", hasTour: true },
  { path: "/events", hasTour: true },
  { path: "/directory", hasTour: true },
  { path: "/chat", hasTour: true },
  { path: "/info", hasTour: false },

  { path: "/owner", hasTour: true },
  { path: "/owner/login", hasTour: false },
  { path: "/owner/apply", hasTour: true },
  { path: "/owner/listings", hasTour: true },

  { path: "/admin", hasTour: true },
  { path: "/admin/login", hasTour: false },
  { path: "/admin/facilities", hasTour: true },
  { path: "/admin/boarding-houses", hasTour: true },
  { path: "/admin/events", hasTour: true },
  { path: "/admin/navigation", hasTour: true },
  { path: "/admin/ai-knowledge", hasTour: true },
  { path: "/admin/chat-ops", hasTour: true },
  { path: "/admin/notifications", hasTour: true },
  { path: "/admin/suggestions", hasTour: true },
  { path: "/admin/bugs", hasTour: true },
  { path: "/admin/logs", hasTour: true },
];

/**
 * Route key for once-per-route first-visit tour nudges. Returns null when the
 * matched guide has no interactive tour, so no nudge is shown there.
 */
export function getTourRouteKey(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  const normalized = pathname.replace(/\/+$/, "") || "/";

  let best: TourRouteEntry | null = null;
  for (const entry of TOUR_ROUTE_ENTRIES) {
    const matches =
      entry.path === "/"
        ? normalized === "/"
        : normalized === entry.path || normalized.startsWith(`${entry.path}/`);
    if (matches && (best === null || entry.path.length > best.path.length)) {
      best = entry;
    }
  }

  if (!best || !best.hasTour) {
    return null;
  }
  return best.path;
}
