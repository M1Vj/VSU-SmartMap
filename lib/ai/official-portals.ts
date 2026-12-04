export const OFFICIAL_VSU_PORTALS = [
  { href: "https://my.vsu.edu.ph/", label: "my.VSU Portal" },
  { href: "https://elearning.vsu.edu.ph/", label: "VSU E-Learning (VSUEE)" },
  { href: "https://www.vsu.edu.ph/about", label: "About VSU" },
  { href: "https://www.vsu.edu.ph/students", label: "VSU Student Resources" },
] as const;

export type OfficialVsuPortal = (typeof OFFICIAL_VSU_PORTALS)[number];

function normalizePortalHref(href: string): string {
  return href.endsWith("/") ? href.slice(0, -1) : href;
}

export function findOfficialVsuPortal(href: string): OfficialVsuPortal | undefined {
  const normalized = normalizePortalHref(href);
  return OFFICIAL_VSU_PORTALS.find(
    (portal) => normalizePortalHref(portal.href) === normalized,
  );
}

export function isOfficialVsuPortalUrl(href: string): boolean {
  return findOfficialVsuPortal(href) !== undefined;
}
