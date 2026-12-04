import type { AuditFields } from "./common";

export const AI_KNOWLEDGE_CATEGORY_VALUES = [
  "general",
  "academics",
  "admissions",
  "registrar",
  "student_services",
  "facilities",
  "housing",
  "policies",
  "events",
] as const;

export type AiKnowledgeCategory = (typeof AI_KNOWLEDGE_CATEGORY_VALUES)[number];

export const DEFAULT_AI_KNOWLEDGE_CATEGORY: AiKnowledgeCategory = "general";

export interface AiKnowledgeCategoryMeta {
  readonly value: AiKnowledgeCategory;
  readonly label: string;
  readonly description: string;
  readonly badgeClassName: string;
}

export const AI_KNOWLEDGE_CATEGORIES: readonly AiKnowledgeCategoryMeta[] = [
  {
    value: "general",
    label: "General & Campus Info",
    description: "University overview, hours, Wi-Fi, contacts, and general FAQs",
    badgeClassName:
      "border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200",
  },
  {
    value: "academics",
    label: "Academics & Colleges",
    description: "Colleges, degree programs, departments, and grading",
    badgeClassName:
      "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
  },
  {
    value: "admissions",
    label: "Admissions & Enrollment",
    description: "VSUCAT, admission requirements, enrollment, and shifting",
    badgeClassName:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
  },
  {
    value: "registrar",
    label: "Registrar & Records",
    description: "Transcripts, clearances, certificates, and student records",
    badgeClassName:
      "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200",
  },
  {
    value: "student_services",
    label: "Student Services",
    description: "USSO, scholarships, IDs, guidance, medical, and orgs",
    badgeClassName:
      "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200",
  },
  {
    value: "facilities",
    label: "Facilities & Dining",
    description: "Library, canteens, dormitories, sports, and campus offices",
    badgeClassName:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  },
  {
    value: "housing",
    label: "Housing & Transport",
    description: "Off-campus boarding houses, commuting, and Baybay travel",
    badgeClassName:
      "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200",
  },
  {
    value: "policies",
    label: "Policies & Safety",
    description: "Campus rules, curfew, dress code, and emergency guidance",
    badgeClassName:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200",
  },
  {
    value: "events",
    label: "Events & Calendar",
    description: "Academic calendar, holidays, exams, and university traditions",
    badgeClassName:
      "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200",
  },
] as const;

const AI_KNOWLEDGE_CATEGORY_MAP = new Map<AiKnowledgeCategory, AiKnowledgeCategoryMeta>(
  AI_KNOWLEDGE_CATEGORIES.map((meta) => [meta.value, meta])
);

export function normalizeAiKnowledgeCategory(value: unknown): AiKnowledgeCategory {
  if (typeof value !== "string") return DEFAULT_AI_KNOWLEDGE_CATEGORY;
  const candidate = value.trim().toLowerCase().replace(/[\s-]+/g, "_") as AiKnowledgeCategory;
  return AI_KNOWLEDGE_CATEGORY_MAP.has(candidate)
    ? candidate
    : DEFAULT_AI_KNOWLEDGE_CATEGORY;
}

export function getAiKnowledgeCategoryMeta(
  category: string | null | undefined
): AiKnowledgeCategoryMeta {
  const normalized = normalizeAiKnowledgeCategory(category);
  return AI_KNOWLEDGE_CATEGORY_MAP.get(normalized) ?? AI_KNOWLEDGE_CATEGORIES[0];
}

export interface AiKnowledgeEntry extends AuditFields {
  readonly id: string;
  readonly title: string;
  readonly category: AiKnowledgeCategory;
  readonly content: string;
  readonly keywords: readonly string[];
  readonly source: string | null;
  readonly isActive: boolean;
  readonly priority: number;
}

export interface AiKnowledgeEntryRow {
  id: string;
  title: string;
  category?: string | null;
  content: string;
  keywords: string[] | null;
  source: string | null;
  is_active: boolean;
  priority: number;
  created_at: string;
  updated_at: string;
}

export interface AiKnowledgeEntryInsert {
  readonly id?: string;
  readonly title: string;
  readonly category?: AiKnowledgeCategory;
  readonly content: string;
  readonly keywords?: readonly string[];
  readonly source?: string | null;
  readonly isActive?: boolean;
  readonly priority?: number;
}

export type AiKnowledgeEntryUpdate = Partial<AiKnowledgeEntryInsert>;

export type AiKnowledgeChatContext = Pick<
  AiKnowledgeEntry,
  "id" | "title" | "category" | "content" | "keywords" | "source" | "priority"
>;
