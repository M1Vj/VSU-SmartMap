"use client";

import * as React from "react";
import {
  Brain,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Layers,
  List,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import {
  createAiKnowledgeAction,
  deleteAiKnowledgeAction,
  updateAiKnowledgeAction,
} from "@/app/admin/ai-knowledge/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import {
  Dialog,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DialogScaffoldBody,
  DialogScaffoldContent,
  DialogScaffoldFooter,
  DialogScaffoldHeader,
} from "@/components/ui/dialog-scaffold";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AI_KNOWLEDGE_CATEGORIES,
  DEFAULT_AI_KNOWLEDGE_CATEGORY,
  getAiKnowledgeCategoryMeta,
  normalizeAiKnowledgeCategory,
  type AiKnowledgeCategory,
  type AiKnowledgeEntry,
} from "@/lib/types/ai-knowledge";
import { cn } from "@/lib/utils";

type StatusFilter = "all" | "active" | "hidden";
type ViewMode = "grouped" | "table";
type CategoryFilter = "all" | AiKnowledgeCategory;

type FormState = {
  title: string;
  category: AiKnowledgeCategory;
  content: string;
  keywords: string;
  source: string;
  priority: number;
  isActive: boolean;
};

function createEmptyForm(
  category: AiKnowledgeCategory = DEFAULT_AI_KNOWLEDGE_CATEGORY
): FormState {
  return {
    title: "",
    category,
    content: "",
    keywords: "",
    source: "",
    priority: 0,
    isActive: true,
  };
}

function toForm(entry: AiKnowledgeEntry): FormState {
  return {
    title: entry.title,
    category: normalizeAiKnowledgeCategory(entry.category),
    content: entry.content,
    keywords: entry.keywords.join(", "),
    source: entry.source ?? "",
    priority: entry.priority,
    isActive: entry.isActive,
  };
}

function toPayload(form: FormState) {
  return {
    title: form.title,
    category: form.category,
    content: form.content,
    keywords: form.keywords
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean),
    source: form.source.trim() || null,
    priority: form.priority,
    isActive: form.isActive,
  };
}

function matchesSearchAndStatus(
  entry: AiKnowledgeEntry,
  normalizedQuery: string,
  statusFilter: StatusFilter
): boolean {
  if (statusFilter === "active" && !entry.isActive) return false;
  if (statusFilter === "hidden" && entry.isActive) return false;
  if (!normalizedQuery) return true;

  const categoryMeta = getAiKnowledgeCategoryMeta(entry.category);
  const haystack = [
    entry.title,
    entry.content,
    entry.source ?? "",
    categoryMeta.label,
    categoryMeta.value.replace(/_/g, " "),
    ...entry.keywords,
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(normalizedQuery);
}

export function AiKnowledgeManager({ entries }: { entries: AiKnowledgeEntry[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState<FormState>(() => createEmptyForm());
  const [editingEntry, setEditingEntry] = React.useState<AiKnowledgeEntry | null>(null);
  const [deleteEntry, setDeleteEntry] = React.useState<AiKnowledgeEntry | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = React.useState<CategoryFilter>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");
  const [viewMode, setViewMode] = React.useState<ViewMode>("grouped");
  const [collapsedCategories, setCollapsedCategories] = React.useState<
    Partial<Record<AiKnowledgeCategory, boolean>>
  >({});

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const statusAndSearchEntries = React.useMemo(
    () =>
      entries.filter((entry) =>
        matchesSearchAndStatus(entry, normalizedQuery, statusFilter)
      ),
    [entries, normalizedQuery, statusFilter]
  );

  const categoryCounts = React.useMemo(() => {
    const counts: Record<AiKnowledgeCategory, number> = {
      general: 0,
      academics: 0,
      admissions: 0,
      registrar: 0,
      student_services: 0,
      facilities: 0,
      housing: 0,
      policies: 0,
      events: 0,
    };
    for (const entry of statusAndSearchEntries) {
      const category = normalizeAiKnowledgeCategory(entry.category);
      counts[category] += 1;
    }
    return counts;
  }, [statusAndSearchEntries]);

  const filteredEntries = React.useMemo(() => {
    if (selectedCategory === "all") return statusAndSearchEntries;
    return statusAndSearchEntries.filter(
      (entry) => normalizeAiKnowledgeCategory(entry.category) === selectedCategory
    );
  }, [statusAndSearchEntries, selectedCategory]);

  const groupedSections = React.useMemo(() => {
    const buckets = new Map<AiKnowledgeCategory, AiKnowledgeEntry[]>();
    for (const category of AI_KNOWLEDGE_CATEGORIES) {
      buckets.set(category.value, []);
    }
    for (const entry of filteredEntries) {
      const category = normalizeAiKnowledgeCategory(entry.category);
      buckets.get(category)?.push(entry);
    }

    if (selectedCategory !== "all") {
      const meta = getAiKnowledgeCategoryMeta(selectedCategory);
      return [{ meta, entries: buckets.get(meta.value) ?? [] }];
    }

    return AI_KNOWLEDGE_CATEGORIES.map((meta) => ({
      meta,
      entries: buckets.get(meta.value) ?? [],
    })).filter((section) => section.entries.length > 0);
  }, [filteredEntries, selectedCategory]);

  const hasActiveFilters =
    selectedCategory !== "all" || statusFilter !== "all" || normalizedQuery.length > 0;

  const selectedFormCategoryMeta = getAiKnowledgeCategoryMeta(form.category);

  const startCreate = (presetCategory?: AiKnowledgeCategory) => {
    const initialCategory =
      presetCategory ??
      (selectedCategory === "all" ? DEFAULT_AI_KNOWLEDGE_CATEGORY : selectedCategory);
    setEditingEntry(null);
    setForm(createEmptyForm(initialCategory));
    setOpen(true);
  };

  const startEdit = (entry: AiKnowledgeEntry) => {
    setEditingEntry(entry);
    setForm(toForm(entry));
    setOpen(true);
  };

  const toggleSectionCollapsed = (category: AiKnowledgeCategory) => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  const resetFilters = () => {
    setSelectedCategory("all");
    setStatusFilter("all");
    setSearchQuery("");
  };

  const toggleEntryActive = async (entry: AiKnowledgeEntry) => {
    setTogglingId(entry.id);
    const nextActive = !entry.isActive;
    try {
      const result = await updateAiKnowledgeAction(entry.id, { isActive: nextActive });
      if (result.error) throw new Error(result.error);

      toast.success(
        nextActive ? "Knowledge entry activated" : "Knowledge entry hidden"
      );
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to update knowledge entry"
      );
    } finally {
      setTogglingId(null);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSubmitting(true);

    try {
      const payload = toPayload(form);
      const result = editingEntry
        ? await updateAiKnowledgeAction(editingEntry.id, payload)
        : await createAiKnowledgeAction(payload);

      if (result.error) throw new Error(result.error);

      toast.success(editingEntry ? "Knowledge entry updated" : "Knowledge entry added");
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save knowledge entry");
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteEntry) return;
    setIsDeleting(true);

    try {
      const result = await deleteAiKnowledgeAction(deleteEntry.id);
      if (result.error) throw new Error(result.error);

      toast.success("Knowledge entry deleted");
      setDeleteEntry(null);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete knowledge entry");
    } finally {
      setIsDeleting(false);
    }
  };

  const renderEntryRows = (rows: AiKnowledgeEntry[], showCategoryColumn: boolean) =>
    rows.map((entry) => {
      const categoryMeta = getAiKnowledgeCategoryMeta(entry.category);
      const isToggling = togglingId === entry.id;
      return (
        <TableRow key={entry.id}>
          <TableCell>
            <div className="max-w-xl space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{entry.title}</p>
                {!showCategoryColumn && (
                  <Badge
                    variant="outline"
                    className={cn("font-medium", categoryMeta.badgeClassName)}
                  >
                    {categoryMeta.label}
                  </Badge>
                )}
              </div>
              <p className="line-clamp-2 text-sm text-muted-foreground">
                {entry.content}
              </p>
              {entry.source && (
                <p className="text-xs text-muted-foreground">Source: {entry.source}</p>
              )}
            </div>
          </TableCell>
          {showCategoryColumn && (
            <TableCell>
              <Badge
                variant="outline"
                className={cn("whitespace-nowrap font-medium", categoryMeta.badgeClassName)}
              >
                {categoryMeta.label}
              </Badge>
            </TableCell>
          )}
          <TableCell className="hidden md:table-cell">
            <div className="flex max-w-xs flex-wrap gap-1">
              {entry.keywords.slice(0, 4).map((keyword) => (
                <Badge key={keyword} variant="outline">
                  {keyword}
                </Badge>
              ))}
              {entry.keywords.length > 4 && (
                <Badge variant="secondary">+{entry.keywords.length - 4}</Badge>
              )}
            </div>
          </TableCell>
          <TableCell>
            <Badge variant={entry.isActive ? "default" : "outline"}>
              {entry.isActive ? "Active" : "Hidden"}
            </Badge>
          </TableCell>
          <TableCell>{entry.priority}</TableCell>
          <TableCell>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  disabled={isToggling}
                >
                  {isToggling ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <MoreHorizontal className="h-4 w-4" />
                  )}
                  <span className="sr-only">Open menu for {entry.title}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => startEdit(entry)}>
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={isToggling}
                  onSelect={() => {
                    void toggleEntryActive(entry);
                  }}
                >
                  {entry.isActive ? (
                    <>
                      <EyeOff className="mr-2 h-4 w-4" />
                      Hide from chatbot
                    </>
                  ) : (
                    <>
                      <Eye className="mr-2 h-4 w-4" />
                      Activate in chatbot
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => setDeleteEntry(entry)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </TableCell>
        </TableRow>
      );
    });

  return (
    <div className="space-y-4">
      <div
        role="region"
        aria-label="Filter knowledge by category"
        className="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          aria-pressed={selectedCategory === "all"}
          onClick={() => setSelectedCategory("all")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
            selectedCategory === "all"
              ? "border-primary bg-primary text-primary-foreground shadow-sm"
              : "border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground"
          )}
        >
          <span>All</span>
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
              selectedCategory === "all"
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-muted text-muted-foreground"
            )}
          >
            {statusAndSearchEntries.length}
          </span>
        </button>

        {AI_KNOWLEDGE_CATEGORIES.map((category) => {
          const isSelected = selectedCategory === category.value;
          const count = categoryCounts[category.value];
          return (
            <button
              key={category.value}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedCategory(category.value)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
                isSelected
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <span>{category.label}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] leading-none",
                  isSelected
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1 max-w-md">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search title, content, keywords, source, or category..."
              aria-label="Search knowledge entries"
              className="pl-9 pr-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter by status"
            className="inline-flex items-center rounded-md border bg-background p-0.5"
          >
            {(
              [
                { value: "all", label: "All" },
                { value: "active", label: "Active" },
                { value: "hidden", label: "Hidden" },
              ] as const
            ).map((option) => (
              <Button
                key={option.value}
                type="button"
                variant={statusFilter === option.value ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={statusFilter === option.value}
                onClick={() => setStatusFilter(option.value)}
                className="h-8 px-2.5 text-xs"
              >
                {option.label}
              </Button>
            ))}
          </div>

          <div
            role="group"
            aria-label="View mode"
            className="inline-flex items-center rounded-md border bg-background p-0.5"
          >
            <Button
              type="button"
              variant={viewMode === "grouped" ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={viewMode === "grouped"}
              onClick={() => setViewMode("grouped")}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <Layers className="h-3.5 w-3.5" />
              Grouped
            </Button>
            <Button
              type="button"
              variant={viewMode === "table" ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={viewMode === "table"}
              onClick={() => setViewMode("table")}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <List className="h-3.5 w-3.5" />
              Flat Table
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          {hasActiveFilters && (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
              Reset filters
            </Button>
          )}
          <Button type="button" onClick={() => startCreate()} data-tour="ai-add">
            <Plus className="h-4 w-4" />
            Add Knowledge
          </Button>
        </div>
      </div>

      {viewMode === "grouped" ? (
        entries.length === 0 ? (
          <div className="rounded-md border bg-card p-10 text-center text-muted-foreground">
            <Brain className="mx-auto mb-3 h-8 w-8 opacity-40" />
            <p className="font-medium text-foreground">No knowledge entries yet.</p>
            <p className="mt-1 text-sm">
              Start by adding campus policies, office hours, or student services info.
            </p>
          </div>
        ) : groupedSections.length === 0 ? (
          <div className="rounded-md border bg-card p-10 text-center text-muted-foreground">
            <Brain className="mx-auto mb-3 h-8 w-8 opacity-40" />
            <p className="font-medium text-foreground">No matching knowledge entries.</p>
            <p className="mt-1 text-sm">
              Try adjusting your search query, status, or category filter.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={resetFilters}
            >
              Reset filters
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedSections.map(({ meta, entries: sectionEntries }) => {
              const isCollapsed = collapsedCategories[meta.value] === true;
              const activeCount = sectionEntries.filter((item) => item.isActive).length;
              return (
                <section
                  key={meta.value}
                  aria-label={meta.label}
                  className="overflow-hidden rounded-md border bg-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() => toggleSectionCollapsed(meta.value)}
                      className="flex flex-1 items-start gap-2.5 text-left focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 rounded-sm"
                    >
                      <span className="mt-0.5 text-muted-foreground">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </span>
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className={cn("font-semibold", meta.badgeClassName)}
                          >
                            {meta.label}
                          </Badge>
                          <span className="text-xs font-medium text-muted-foreground">
                            {sectionEntries.length}{" "}
                            {sectionEntries.length === 1 ? "entry" : "entries"}
                            {sectionEntries.length > 0 && activeCount !== sectionEntries.length
                              ? ` · ${activeCount} active`
                              : ""}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">{meta.description}</p>
                      </div>
                    </button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Add knowledge to ${meta.label}`}
                      onClick={() => startCreate(meta.value)}
                      className="h-8 gap-1 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  </div>

                  {!isCollapsed && (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Entry</TableHead>
                          <TableHead className="hidden md:table-cell">Keywords</TableHead>
                          <TableHead className="w-24">Status</TableHead>
                          <TableHead className="w-24">Priority</TableHead>
                          <TableHead className="w-16">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sectionEntries.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={5}
                              className="h-24 text-center text-sm text-muted-foreground"
                            >
                              No entries in {meta.label} match the current filter.
                            </TableCell>
                          </TableRow>
                        ) : (
                          renderEntryRows(sectionEntries, false)
                        )}
                      </TableBody>
                    </Table>
                  )}
                </section>
              );
            })}
          </div>
        )
      ) : (
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Entry</TableHead>
                <TableHead className="w-48">Category</TableHead>
                <TableHead className="hidden md:table-cell">Keywords</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="w-24">Priority</TableHead>
                <TableHead className="w-16">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredEntries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                    <Brain className="mx-auto mb-3 h-8 w-8 opacity-40" />
                    {entries.length === 0
                      ? "No knowledge entries yet."
                      : "No matching knowledge entries."}
                  </TableCell>
                </TableRow>
              ) : (
                renderEntryRows(filteredEntries, true)
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogScaffoldContent className="sm:max-w-2xl">
          <DialogScaffoldHeader>
            <DialogTitle>{editingEntry ? "Edit Knowledge" : "Add Knowledge"}</DialogTitle>
            <DialogDescription>
              Use concise, verified facts. The chatbot receives only relevant active entries.
            </DialogDescription>
          </DialogScaffoldHeader>
          <DialogScaffoldBody>
            <form id="ai-knowledge-form" className="space-y-4" onSubmit={submit}>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="knowledge-title">Title</Label>
                  <Input
                    id="knowledge-title"
                    value={form.title}
                    onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
                    placeholder="Registrar transcript requests"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="knowledge-category">Category</Label>
                  <Select
                    value={form.category}
                    onValueChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        category: normalizeAiKnowledgeCategory(value),
                      }))
                    }
                  >
                    <SelectTrigger id="knowledge-category" aria-label="Category">
                      <SelectValue placeholder="Select a category">
                        {selectedFormCategoryMeta.label}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {AI_KNOWLEDGE_CATEGORIES.map((category) => (
                        <SelectItem key={category.value} value={category.value}>
                          <div className="flex flex-col py-0.5">
                            <span className="font-medium">{category.label}</span>
                            <span className="text-xs text-muted-foreground">
                              {category.description}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {selectedFormCategoryMeta.description}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="knowledge-content">Content</Label>
                <Textarea
                  id="knowledge-content"
                  value={form.content}
                  onChange={(event) => setForm((prev) => ({ ...prev, content: event.target.value }))}
                  placeholder="Students can request transcripts at..."
                  className="min-h-36"
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="knowledge-keywords">Keywords</Label>
                  <Input
                    id="knowledge-keywords"
                    value={form.keywords}
                    onChange={(event) => setForm((prev) => ({ ...prev, keywords: event.target.value }))}
                    placeholder="registrar, transcript, records"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="knowledge-priority">Priority</Label>
                  <Input
                    id="knowledge-priority"
                    type="number"
                    min={0}
                    max={100}
                    value={form.priority}
                    onChange={(event) => setForm((prev) => ({ ...prev, priority: Number(event.target.value) }))}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="knowledge-source">Source</Label>
                <Input
                  id="knowledge-source"
                  value={form.source}
                  onChange={(event) => setForm((prev) => ({ ...prev, source: event.target.value }))}
                  placeholder="Office memo, website, or admin note"
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox
                  checked={form.isActive}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, isActive: checked === true }))}
                />
                Active in chatbot
              </label>
            </form>
          </DialogScaffoldBody>
          <DialogScaffoldFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" form="ai-knowledge-form" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogScaffoldFooter>
        </DialogScaffoldContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteEntry}
        title="Delete knowledge entry?"
        description={deleteEntry ? `This removes "${deleteEntry.title}" from chatbot context.` : undefined}
        confirmLabel="Delete"
        loading={isDeleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteEntry(null)}
      />
    </div>
  );
}
