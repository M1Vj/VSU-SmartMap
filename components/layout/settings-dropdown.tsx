"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { usePinLaunch } from "@/components/map/play-from-pin";
import { setPlayerPin, usePlayerPin } from "@/components/map/player-pin";
import { Gamepad2, Settings, Moon, Sun, Laptop, Bug, Info, Globe, Map, Footprints, Car, Navigation, Route, HelpCircle, PanelTop, ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuPortal,
  DropdownMenuSubContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { useApp } from "@/lib/context/app-context";
import type { TransportMode } from "@/lib/types/graph";
import {
  STUDENT_DESTINATIONS,
  type StudentDestinationId,
} from "@/lib/navigation/student-navigation";

const MOBILE_SETTINGS_QUERY = "(max-width: 767px)";

const ReportBugDialog = dynamic(
  () => import("@/components/bugs/report-bug-dialog").then((module) => module.ReportBugDialog),
  { ssr: false }
);

const ReportRouteDialog = dynamic(
  () => import("@/components/navigation/report-route-dialog").then((module) => module.ReportRouteDialog),
  { ssr: false }
);

const HelpGuideDialog = dynamic(
  () => import("@/components/help/help-guide-dialog").then((module) => module.HelpGuideDialog),
  { ssr: false }
);

function NavigationTabItems({
  visibleStudentDestinations,
  toggleStudentDestination,
  resetStudentDestinations,
}: {
  visibleStudentDestinations: StudentDestinationId[];
  toggleStudentDestination: (id: StudentDestinationId) => void;
  resetStudentDestinations: () => void;
}) {
  return (
    <>
      {STUDENT_DESTINATIONS.map((destination) => (
        <DropdownMenuCheckboxItem
          key={destination.id}
          aria-label={destination.label}
          checked={visibleStudentDestinations.includes(destination.id)}
          disabled={destination.required}
          onCheckedChange={() => toggleStudentDestination(destination.id)}
          onSelect={(event) => event.preventDefault()}
        >
          {destination.label}
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={resetStudentDestinations}>
        Reset navigation tabs
      </DropdownMenuItem>
    </>
  );
}

export function SettingsDropdown() {
  const launchPlay = usePinLaunch();
  const showPin = usePlayerPin();
  const [mounted, setMounted] = useState(false);
  const [isCompactSettings, setIsCompactSettings] = useState(false);
  const [mobileNavigationTabsOpen, setMobileNavigationTabsOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const {
    mapStyle,
    setMapStyle,
    defaultTransportMode,
    setDefaultTransportMode,
    visibleStudentDestinations,
    toggleStudentDestination,
    resetStudentDestinations,
  } = useApp();
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const [bugDialogOpen, setBugDialogOpen] = useState(false);
  const [routeDialogOpen, setRouteDialogOpen] = useState(false);
  const [helpDialogOpen, setHelpDialogOpen] = useState(false);
  const searchParams = useSearchParams();

  useEffect(() => {
    setMounted(true);
    const mediaQuery = window.matchMedia(MOBILE_SETTINGS_QUERY);
    const updateCompactSettings = () => setIsCompactSettings(mediaQuery.matches);
    updateCompactSettings();
    mediaQuery.addEventListener("change", updateCompactSettings);
    return () => mediaQuery.removeEventListener("change", updateCompactSettings);
  }, []);

  useEffect(() => {
    if (searchParams.get("guide") === "1") setHelpDialogOpen(true);
  }, [searchParams]);

  const handleTransportModeChange = (val: string) => {
    setDefaultTransportMode(val as TransportMode);
  };

  if (!mounted) {
    return (
      <Button variant="ghost" size="icon" className="w-9 h-9" disabled>
        <Settings className="h-[1.2rem] w-[1.2rem]" />
        <span className="sr-only">Settings</span>
      </Button>
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={settingsTriggerRef}
            variant="ghost"
            size="icon"
            className="w-9 h-9"
            aria-label="Settings"
            data-settings-layout={isCompactSettings ? "compact" : "desktop"}
          >
            <Settings className="h-[1.2rem] w-[1.2rem] transition-transform duration-500" />
            <span className="sr-only">Settings</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Settings</DropdownMenuLabel>
          {launchPlay && (
            <>
              {isCompactSettings && (
                <DropdownMenuItem data-map-control="visca-play" data-visca-launch="settings" onSelect={() => launchPlay()}>
                  <Gamepad2 aria-hidden="true" />
                  Play
                </DropdownMenuItem>
              )}
              <DropdownMenuCheckboxItem
                checked={showPin}
                onCheckedChange={setPlayerPin}
                onSelect={(event) => event.preventDefault()}
              >
                Show player pin
              </DropdownMenuCheckboxItem>
            </>
          )}
          <DropdownMenuSeparator />

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <span
                className="relative mr-2 inline-flex h-4 w-4 items-center justify-center"
                aria-hidden="true"
              >
                <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
                <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
              </span>
              <span>Theme</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                  <DropdownMenuRadioItem value="light">
                    <Sun className="mr-2 h-4 w-4" />
                    Light
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <Moon className="mr-2 h-4 w-4" />
                    Dark
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <Laptop className="mr-2 h-4 w-4" />
                    System
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Globe className="mr-2 h-4 w-4" />
              <span>Map Style</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={mapStyle} onValueChange={(val) => setMapStyle(val as "vector" | "satellite")}>
                  <DropdownMenuRadioItem value="vector">
                    <Map className="mr-2 h-4 w-4" />
                    Vector
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="satellite">
                    <Globe className="mr-2 h-4 w-4" />
                    Satellite
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Navigation className="mr-2 h-4 w-4" />
              <span>Default Travel Mode</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={defaultTransportMode} onValueChange={handleTransportModeChange}>
                  <DropdownMenuRadioItem value="walking">
                    <Footprints className="mr-2 h-4 w-4" />
                    Walking
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="driving">
                    <Car className="mr-2 h-4 w-4" />
                    Driving
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>

          {isCompactSettings ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                aria-expanded={mobileNavigationTabsOpen}
                onSelect={(event) => {
                  event.preventDefault();
                  setMobileNavigationTabsOpen((open) => !open);
                }}
              >
                <PanelTop className="mr-2 h-4 w-4" />
                <span>Navigation tabs</span>
                <ChevronDown
                  className={`ml-auto h-4 w-4 transition-transform ${mobileNavigationTabsOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </DropdownMenuItem>
              {mobileNavigationTabsOpen && (
                <NavigationTabItems
                  visibleStudentDestinations={visibleStudentDestinations}
                  toggleStudentDestination={toggleStudentDestination}
                  resetStudentDestinations={resetStudentDestinations}
                />
              )}
            </>
          ) : (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <PanelTop className="mr-2 h-4 w-4" />
                <span>Navigation tabs</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent>
                  <NavigationTabItems
                    visibleStudentDestinations={visibleStudentDestinations}
                    toggleStudentDestination={toggleStudentDestination}
                    resetStudentDestinations={resetStudentDestinations}
                  />
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={() => setHelpDialogOpen(true)}>
            <HelpCircle className="mr-2 h-4 w-4" />
            Help & guide
          </DropdownMenuItem>

          <DropdownMenuItem asChild>
            <Link href="/info" className="flex items-center w-full cursor-pointer">
              <Info className="mr-2 h-4 w-4" />
              <span>About & Info</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem onClick={() => setRouteDialogOpen(true)}>
            <Route className="mr-2 h-4 w-4" />
            Report Route Issue
          </DropdownMenuItem>

          <DropdownMenuItem onClick={() => setBugDialogOpen(true)}>
            <Bug className="mr-2 h-4 w-4" />
            Report a Bug
          </DropdownMenuItem>

          {isCompactSettings && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild className="justify-center p-0 text-[10px] text-foreground md:hidden">
                <a
                  href="https://github.com/M1Vj"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full justify-center py-1 text-center"
                >
                  Developed by Vj F Mabansag
                </a>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {routeDialogOpen && (
        <ReportRouteDialog open onOpenChange={setRouteDialogOpen} />
      )}
      {bugDialogOpen && (
        <ReportBugDialog
          open
          onOpenChange={setBugDialogOpen}
          onCloseAutoFocus={(event) => {
            const trigger = settingsTriggerRef.current;
            const active = document.activeElement;
            const anotherControlHasFocus = active?.isConnected
              && active !== document.body
              && active !== document.documentElement
              && active !== trigger;
            if (!trigger?.isConnected || trigger.disabled || anotherControlHasFocus) return;
            // The menu item that opened this dialog is no longer mounted.
            event.preventDefault();
            trigger.focus({ preventScroll: true });
          }}
        />
      )}
      {helpDialogOpen && (
        <HelpGuideDialog open onOpenChange={setHelpDialogOpen} />
      )}
    </>
  );
}
