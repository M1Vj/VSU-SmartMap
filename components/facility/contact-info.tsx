import { ExternalLink, Facebook, Globe, Mail, MapPin, Phone } from "lucide-react";
import type { ContactInfo as ContactInfoType } from "@/lib/types/common";
import { cn } from "@/lib/utils";
import { sanitizeExternalHttpUrl } from "./facility-helpers";

interface ContactInfoProps {
    contact?: ContactInfoType;
    address?: string; // Address might be separate or part of contact
    className?: string;
}

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

function sanitizeInlineContactValue(rawValue: string | undefined): string | null {
    if (!rawValue) return null;
    const trimmed = rawValue.trim();
    if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed)) return null;
    return trimmed;
}

function sanitizeEmailValue(rawEmail: string | undefined): string | null {
    const trimmed = sanitizeInlineContactValue(rawEmail);
    if (!trimmed || /\s/.test(trimmed)) return null;
    return trimmed;
}

export function formatContactUrlLabel(
    safeUrl: string,
    kind: "website" | "facebook",
): string {
    try {
        const parsed = new URL(safeUrl);
        const host = parsed.hostname.replace(/^(?:www\.|m\.)/i, "");
        const pathname = parsed.pathname.replace(/\/+$/, "");

        if (kind === "facebook") {
            if (!pathname || pathname === "/profile.php") {
                return "Facebook";
            }
            return `${host}${pathname}`;
        }

        return pathname ? `${host}${pathname}` : host;
    } catch {
        return kind === "facebook" ? "Facebook" : "Website";
    }
}

export function ContactInfo({ contact, address, className }: ContactInfoProps) {
    const safeAddress = sanitizeInlineContactValue(address);
    const safePhone = sanitizeInlineContactValue(contact?.phone);
    const safeEmail = sanitizeEmailValue(contact?.email);
    const safeWebsite = sanitizeExternalHttpUrl(contact?.website);
    const safeFacebook = sanitizeExternalHttpUrl(contact?.facebook);
    const hasContactEntries = Boolean(
        safeAddress || safePhone || safeEmail || safeWebsite || safeFacebook
    );

    if (!hasContactEntries) return null;

    const websiteLabel = safeWebsite ? formatContactUrlLabel(safeWebsite, "website") : null;
    const facebookLabel = safeFacebook ? formatContactUrlLabel(safeFacebook, "facebook") : null;

    return (
        <section
            aria-label="Contact information"
            className={cn("min-w-0", className)}
        >
            <ul className="min-w-0 space-y-1 text-sm">
                {safeAddress && (
                    <li className="flex min-w-0 items-start gap-2.5 py-1 text-muted-foreground">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] leading-snug">
                            {safeAddress}
                        </span>
                    </li>
                )}

                {safePhone && (
                    <li className="flex min-w-0 items-start gap-2.5 py-1">
                        <Phone className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <a
                            href={`tel:${safePhone}`}
                            className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] leading-snug text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {safePhone}
                        </a>
                    </li>
                )}

                {safeEmail && (
                    <li className="flex min-w-0 items-start gap-2.5 py-1">
                        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <a
                            href={`mailto:${safeEmail}`}
                            className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] leading-snug text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {safeEmail}
                        </a>
                    </li>
                )}

                {safeWebsite && websiteLabel && (
                    <li className="flex min-w-0 items-start gap-2.5 py-1">
                        <Globe className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <a
                            href={safeWebsite}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-w-0 flex-1 items-start gap-1.5 leading-snug text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                                {websiteLabel}
                            </span>
                            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                            <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                    </li>
                )}

                {safeFacebook && facebookLabel && (
                    <li className="flex min-w-0 items-start gap-2.5 py-1">
                        <Facebook className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <a
                            href={safeFacebook}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-w-0 flex-1 items-start gap-1.5 leading-snug text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                                {facebookLabel}
                            </span>
                            <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                            <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                    </li>
                )}
            </ul>
        </section>
    );
}
