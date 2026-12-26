import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const helperSource = readFileSync(new URL("../wwwroot/js/controllers/shared/scheduled-service-time.js", import.meta.url), "utf8");
const appointmentServiceSource = readFileSync(new URL("../Services/AppointmentsService.cs", import.meta.url), "utf8");
const careServiceSource = readFileSync(new URL("../Services/CareRequestsService.cs", import.meta.url), "utf8");
const expiryServiceSource = readFileSync(new URL("../Services/ScheduledRequestTimeService.cs", import.meta.url), "utf8");
const nurseDashboardSource = readFileSync(new URL("../wwwroot/js/controllers/Nurse/dashboard.js", import.meta.url), "utf8");
const doctorDashboardSource = readFileSync(new URL("../wwwroot/js/controllers/Doctor/dashboard.js", import.meta.url), "utf8");

function loadHelper(now, language = "en") {
  class FixedDate extends Date {
    static now() { return now; }
  }
  const context = {
    Date: FixedDate,
    window: {},
    document: { documentElement: { lang: language } }
  };
  vm.runInNewContext(helperSource, context);
  return context.window.NabdaScheduledServiceTime;
}

test("past and exactly reached Amman appointment times are expired", () => {
  const helper = loadHelper(Date.parse("2026-12-25T08:00:00Z"));
  assert.equal(helper.hasPassed({ date: "2026-12-25", time: "10:59" }), true);
  assert.equal(helper.hasPassed({ date: "2026-12-25", time: "11:00" }), true);
  assert.equal(helper.displayStatus("Pending", { date: "2026-12-25", time: "11:00" }), "Expired");
});

test("future appointments remain actionable and terminal statuses are not expired", () => {
  const helper = loadHelper(Date.parse("2026-12-25T08:00:00Z"));
  const future = { date: "2026-12-25", time: "11:01" };
  assert.equal(helper.hasPassed(future), false);
  assert.equal(helper.displayStatus("Pending", future), "Pending");
  for (const status of ["Accepted", "Confirmed", "Pending Payment", "Awaiting Payment", "Completed", "Rejected", "Cancelled"]) {
    assert.equal(helper.displayStatus(status, { date: "2026-12-25", time: "10:00" }), status);
  }
});

test("the restriction notice is localized", () => {
  assert.match(loadHelper(Date.now(), "en").message(), /^The scheduled service time has passed/);
  assert.match(loadHelper(Date.now(), "ar").message(), /^انتهى وقت الخدمة المحدد/);
});

test("appointment and care APIs apply one role-independent gate before status changes", () => {
  for (const [source, scheduledField] of [[appointmentServiceSource, "StartsAt"], [careServiceSource, "PreferredStartAt"]]) {
    const authorization = source.indexOf("if(!admin && !provider");
    const timeGate = source.indexOf(`ScheduledRequestTimeService.IsDecisionOrCancellation(status) && ScheduledRequestTimeService.HasReached(row.${scheduledField}`);
    assert.notEqual(authorization, -1, "the existing actor authorization must be preserved");
    assert.ok(timeGate > authorization, "admins, providers, and permitted patient cancellations share the later time gate");
    assert.ok(source.indexOf('row.Status="Expired"', timeGate) > timeGate, "due pending requests are expired when an action reaches the gate");
  }
  assert.match(expiryServiceSource, /row\.Status == "Pending"\s*&& row\.StartsAt <= now/);
  assert.match(expiryServiceSource, /row\.Status == "Pending"\s*&& row\.PreferredStartAt <= now/);
});

test("the nurse dashboard still detects past times if the shared helper fails to load", () => {
  assert.match(nurseDashboardSource, /const startsAt = sharedStart \|\| timestamp\(request\);/);
  assert.match(nurseDashboardSource, /return startsAt > 0 && startsAt <= Date\.now\(\);/);
});

test("a future doctor appointment remains schedulable if the shared helper is unavailable", () => {
  const start = doctorDashboardSource.indexOf("  function scheduledAppointmentStart(row) {");
  const end = doctorDashboardSource.indexOf("  const appointmentTimePassed", start);
  assert.ok(start >= 0 && end > start, "the doctor dashboard has a local appointment-time fallback");
  const context = { window: {}, Date };
  const expected = Date.parse("2026-12-27T09:30:00+03:00");
  const evaluated = vm.runInNewContext(`${doctorDashboardSource.slice(start, end)}; scheduledAppointmentStart({ date: "2026-12-27", time: "09:30" });`, context);
  assert.equal(evaluated, expected);
});

test("the expiry gate does not cover completion and doctor completion uses the shared time parser", () => {
  assert.match(expiryServiceSource, /IsDecisionOrCancellation\(string status\) => status is "Accepted" or "Rejected" or "Cancelled"/);
  assert.doesNotMatch(expiryServiceSource.match(/IsDecisionOrCancellation\(string status\)[^;]+;/)?.[0] || "", /Completed/);
  assert.match(doctorDashboardSource, /function completionAvailability\(row\)[\s\S]*?const start = scheduledAppointmentStart\(row\);/);
  assert.doesNotMatch(doctorDashboardSource.match(/if \(\["Accepted", "Rejected", "Cancelled"\]\.includes\(status\) && appointmentTimePassed\(row\)\)/)?.[0] || "", /Completed/);
  const completionTransition = appointmentServiceSource.slice(appointmentServiceSource.indexOf('else if(status=="Completed")'), appointmentServiceSource.indexOf('else if(status=="Cancelled")'));
  assert.match(completionTransition, /row\.Status!="Confirmed"/);
  assert.match(completionTransition, /row\.StartsAt>ammanNow/);
  assert.doesNotMatch(completionTransition, /row\.EndsAt>ammanNow/);
  assert.doesNotMatch(completionTransition, /DepositAmount|Set<Payment>/);
});
