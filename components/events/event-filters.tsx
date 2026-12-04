"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EVENT_TIMEFRAME_TABS,
  isValidEventCategory,
  isValidEventTimeframeTab,
  type EventTimeframeTab,
} from "@/lib/events/filters";
import { EVENT_CATEGORIES } from "@/lib/types/events";

const TIMEFRAME_LABELS: Record<EventTimeframeTab, string> = {
  upcoming: "Upcoming",
  today: "Today",
  week: "This Week",
  past: "Past",
};

export function EventFilters() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawCategory = searchParams.get("category")?.trim().toLowerCase() ?? "";
  const categoryParam = isValidEventCategory(rawCategory) ? rawCategory : "all";
  const rawTimeframe = searchParams.get("timeframe")?.trim().toLowerCase() ?? "";
  const timeframeParam: EventTimeframeTab = isValidEventTimeframeTab(rawTimeframe)
    ? rawTimeframe
    : "upcoming";

  const [category, setCategory] = React.useState(categoryParam);
  const [timeframe, setTimeframe] = React.useState<EventTimeframeTab>(timeframeParam);

  React.useEffect(() => {
    setCategory(categoryParam);
  }, [categoryParam]);

  React.useEffect(() => {
    setTimeframe(timeframeParam);
  }, [timeframeParam]);

  const updateParams = (updates: { category?: string; timeframe?: EventTimeframeTab }) => {
    const params = new URLSearchParams(searchParams.toString());

    if (updates.category !== undefined) {
      if (updates.category && updates.category !== "all" && isValidEventCategory(updates.category)) {
        params.set("category", updates.category);
      } else {
        params.delete("category");
      }
    }

    if (updates.timeframe !== undefined) {
      if (updates.timeframe !== "upcoming") {
        params.set("timeframe", updates.timeframe);
      } else {
        params.delete("timeframe");
      }
    }

    const qs = params.toString();
    router.push(qs ? `/events?${qs}` : "/events");
  };

  return (
    <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Tabs
        value={timeframe}
        onValueChange={(val) => {
          if (!isValidEventTimeframeTab(val)) return;
          setTimeframe(val);
          updateParams({ timeframe: val });
        }}
        className="w-full sm:w-auto"
      >
        <TabsList className="grid h-10 w-full grid-cols-4 sm:w-auto">
          {EVENT_TIMEFRAME_TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab} className="px-3 text-xs sm:text-sm">
              {TIMEFRAME_LABELS[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Select
        value={category}
        onValueChange={(val) => {
          setCategory(val);
          updateParams({ category: val });
        }}
      >
        <SelectTrigger className="w-full sm:w-[180px] h-10" aria-label="Filter events by category">
          <SelectValue placeholder="Category" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Categories</SelectItem>
          {EVENT_CATEGORIES.map((cat) => (
            <SelectItem key={cat} value={cat}>
              {cat.charAt(0).toUpperCase() + cat.slice(1)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
