// DGTL Pass business-day helpers, pinned to the hours where the UTC date and
// the tenant's date disagree. The race tests in passes.pg.test.js once built
// their start date from the UTC date and failed every evening in Toronto,
// from 00:00 UTC until local midnight. The issue form had the same fault
// (known issue P-12): it prefilled the browser's calendar date, so a pass
// issued at 01:00 under a 4 am cutoff opened at 04:00 and scanned "Not valid yet".

import assert from "node:assert/strict";
import test from "node:test";
import { businessDate, businessDayStart, defaultStartDate, passSettingsForTenant } from "../lib/passes/settings.js";
import { computeValidityWindow } from "../lib/passes/validity.js";
import { decideScan } from "../lib/passes/verify.js";

const toronto = { timeZone: "America/Toronto", dayCutoffHour: 0 };
const dayPass = (startDate, settings) => ({
  id: "pass_1",
  teamId: "team_a",
  status: "active",
  maxUses: 1,
  useCount: 0,
  ...computeValidityWindow({ rule: { kind: "day", count: 1 }, startDate, ...settings })
});

test("between 00:00 UTC and Toronto midnight, the business date is still today in Toronto", () => {
  const now = new Date("2026-12-12T03:00:00Z"); // 22:00 on Fri 11 Dec in Toronto
  assert.equal(now.toISOString().slice(0, 10), "2026-12-12", "the UTC date has already rolled over");
  assert.equal(businessDate(now, toronto), "2026-12-11");
  assert.equal(businessDayStart(now, toronto).toISOString(), "2026-12-11T05:00:00.000Z");
});

test("a day pass issued for the business date admits in that window; one issued for the UTC date does not", () => {
  const now = new Date("2026-12-12T03:00:00Z");
  const issued = dayPass(businessDate(now, toronto), toronto);
  assert.equal(issued.validFrom.toISOString(), businessDayStart(now, toronto).toISOString());
  assert.equal(decideScan({ pass: issued, now, scannerTeamId: "team_a" }).result, "valid");

  const utcDated = dayPass(now.toISOString().slice(0, 10), toronto);
  assert.equal(decideScan({ pass: utcDated, now, scannerTeamId: "team_a" }).result, "not_yet_valid");
});

test("with a 4am cutoff, 01:00 local still belongs to the previous business date", () => {
  const late = { timeZone: "America/Toronto", dayCutoffHour: 4 };
  const now = new Date("2026-12-12T06:00:00Z"); // 01:00 on Sat 12 Dec in Toronto
  assert.equal(businessDate(now, late), "2026-12-11");
  assert.equal(businessDayStart(now, late).toISOString(), "2026-12-11T09:00:00.000Z");
  assert.equal(decideScan({ pass: dayPass(businessDate(now, late), late), now, scannerTeamId: "team_a" }).result, "valid");
});

test("a pass issued at 01:00 with no start date, under a 4 am cutoff, starts on the business date and admits", () => {
  const settings = passSettingsForTenant({ passes: { timeZone: "America/Toronto", dayCutoffHour: 4 } });
  const now = new Date("2026-12-12T06:00:00Z"); // 01:00 on Sat 12 Dec in Toronto
  const startDate = defaultStartDate(undefined, settings, now);
  assert.equal(startDate, "2026-12-11", "01:00 Saturday is still Friday's business day");
  assert.equal(defaultStartDate("", settings, now), "2026-12-11", "a blank form field defaults the same way");
  assert.equal(decideScan({ pass: dayPass(startDate, settings), now, scannerTeamId: "team_a" }).result, "valid");

  // What the form used to send: the browser's calendar date, which opens at 04:00.
  assert.equal(decideScan({ pass: dayPass("2026-12-12", settings), now, scannerTeamId: "team_a" }).result, "not_yet_valid");

  assert.equal(defaultStartDate("2026-12-20", settings, now), "2026-12-20", "a date staff picked is kept");
});

test("the default start date follows each tenant's own zone, not the server's or the browser's", () => {
  const now = new Date("2026-12-12T09:00:00Z"); // 04:00 Sat in Toronto, 01:00 Sat in Vancouver
  const east = passSettingsForTenant({ passes: { timeZone: "America/Toronto", dayCutoffHour: 4 } });
  const west = passSettingsForTenant({ passes: { timeZone: "America/Vancouver", dayCutoffHour: 4 } });
  assert.equal(defaultStartDate(undefined, east, now), "2026-12-12", "Toronto has reached its cutoff");
  assert.equal(defaultStartDate(undefined, west, now), "2026-12-11", "Vancouver is still on Friday night");
  for (const settings of [east, west]) {
    const pass = dayPass(defaultStartDate(undefined, settings, now), settings);
    assert.equal(decideScan({ pass, now, scannerTeamId: "team_a" }).result, "valid", settings.timeZone);
  }
});
