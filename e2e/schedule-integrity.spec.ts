import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const calendar = (...events: string[][]) => ({
  name: "classes.ics",
  mimeType: "text/calendar",
  buffer: Buffer.from([
    "BEGIN:VCALENDAR", "VERSION:2.0",
    ...events.flatMap((event) => ["BEGIN:VEVENT", ...event, "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n")),
});

function meeting(code: string, start: string, end: string, zone = "") {
  return [
    `SUMMARY:${code} - Lab`, "LOCATION:Lab 1",
    `DTSTART${zone}:20260105T${start}00`, `DTEND${zone}:20260105T${end}00`,
    "RRULE:FREQ=WEEKLY;BYDAY=MO",
  ];
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`weekly imports and storage recovery at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.setViewportSize(viewport);
    await page.goto("/schedule");
    const backup = page.getByRole("button", { name: "Backup & export" });
    await expect(backup).toBeEnabled({ timeout: 20_000 });
    await backup.click();
    const upload = page.locator('input[accept*=".ics"]');
    const alert = page.locator("#schedule-ics-error");
    const foreign = meeting("NY", "0900", "0920", ";TZID=America/New_York");
    await upload.setInputFiles(calendar(foreign));
    await expect(alert).toContainText("time zone");
    await expect(upload).toHaveAttribute("aria-describedby", "schedule-ics-error");
    await expect(page.locator("#schedule-json-error")).toHaveCount(0);
    for (const exception of ["EXDATE", "RDATE", "RECURRENCE-ID"]) {
      await upload.setInputFiles(calendar([...meeting("Lab", "0900", "0910"), exception + ":20260112T090000"]));
      await expect(alert).toContainText("weekly schedule");
    }
    await upload.setInputFiles(calendar(
      [...meeting("A - B", "0900", "0905"), "X-VSU-SMARTMAP-CODE:A - B", "X-VSU-SMARTMAP-TITLE:Lab"],
      meeting("C", "0905", "0910"), meeting("D", "2350", "2355"), meeting("E", "2355", "2359"),
      foreign,
    ));
    await expect(page.getByText("Ready to import 4 courses from ICS")).toBeVisible();
    await expect(page.getByText(/time zone is unsupported/)).toBeVisible();
    await page.getByRole("button", { name: "Import 4 courses" }).click();
    await page.getByRole("button", { name: "Import calendar", exact: true }).click();
    if (viewport.width < 768) await page.getByRole("button", { name: "Week", exact: true }).click();
    const grid = page.getByRole("region", { name: "Weekly timetable" });
    for (const [first, second] of [["A - B", "C"], ["D", "E"]]) {
      const rects = await Promise.all([first, second].map(async (code) => {
        const button = grid.getByRole("button", { name: new RegExp(`^Edit ${code} — Lab,`) });
        await expect(button).toBeVisible();
        await expect(button).not.toHaveAccessibleName(/conflict/);
        return (await button.boundingBox())!;
      }));
      expect(rects[0].height).toBeGreaterThanOrEqual(43.9);
      expect(rects[0].x + rects[0].width).toBeLessThanOrEqual(rects[1].x + 0.1);
    }
    await backup.click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download ICS" }).click();
    const exported = readFileSync(await (await download).path(), "utf8");
    expect(exported).toContain("X-VSU-SMARTMAP-CODE:A - B");
    await upload.setInputFiles({ ...calendar(), buffer: Buffer.from(exported) });
    await expect(page.getByText("Ready to import 4 courses from ICS")).toBeVisible();

    // Another Dexie connection simulates a corrupt same-scope update while
    // the current snapshot is actively offered for download.
    await page.evaluate(readFileSync(require.resolve("dexie"), "utf8"));
    await page.evaluate(async () => {
      const { Dexie } = window as unknown as { Dexie: typeof import("dexie").Dexie };
      const db = new Dexie("VSUSmartMapDB");
      await db.open();
      await db.table("schedule_scoped_courses").put({ key: "corrupt", scope: "guest", course: {} });
      db.close();
    });
    await expect(page.getByText("Schedule storage unavailable")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(backup).toBeDisabled();
    await page.evaluate(async () => {
      const { Dexie } = window as unknown as { Dexie: typeof import("dexie").Dexie };
      const db = new Dexie("VSUSmartMapDB");
      await db.open();
      await db.table("schedule_scoped_courses").delete("corrupt");
      db.close();
    });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(backup).toBeEnabled();
    await expect(grid).toBeVisible();
    expect(errors).toEqual([]);
  });
}
