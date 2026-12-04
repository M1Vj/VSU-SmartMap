import { canAccessOwnerArea } from "@/lib/auth/roles";
import { getAuthorizedSession } from "@/lib/auth/server";
import { OwnerConsoleShell } from "@/components/owner/owner-console-shell";

export default async function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAuthorizedSession();
  const userEmail = session?.user.email ?? null;
  const isOwner = Boolean(session && canAccessOwnerArea(session.roles));

  return (
    <OwnerConsoleShell userEmail={userEmail} isOwner={isOwner}>
      {children}
    </OwnerConsoleShell>
  );
}
