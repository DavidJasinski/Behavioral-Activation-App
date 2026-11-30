/**
 * Regression: "twenty-five weeks from tonight/today/tomorrow" must schedule the
 * named offset, not the shorter token inside the phrase.
 *
 * extractWhen() tested /tonight/, then /tomorrow/, then /today/. Each token
 * sits inside the longer phrase, so on Mon Nov 30:
 *   "schedule a walk twenty-five weeks from tonight" persisted Nov 30 at 20:00
 *     instead of May 24 at 20:00
 *   "schedule a walk twenty-five weeks from today" persisted Nov 30 (now + 1 hour)
 *     instead of May 24 at 10:00
 *   "schedule a walk twenty-five weeks from tomorrow" persisted Dec 1 at 10:00
 *     instead of May 25 at 10:00
 * Calendar marks and that day's agenda then showed the step on the wrong
 * day. There is no edit UI. The same miss hit exposures.
 *
 * "approach the store twenty-five weeks from tonight" is exactly 40 characters
 * after "approach", so the exposure title became the whole date phrase.
 * "approach the corner store twenty-five weeks from tonight" truncated to
 * "approach the corner store twenty-five weeks from".
 *
 * On Sun Nov 29 the same phrases persisted Nov 29 / Nov 30 instead of
 * May 23 at 20:00, May 23 at 10:00, and May 24 at 10:00.
 *
 * Offsets:
 *   twenty-five/25 weeks from tonight  → +175 local days at 20:00
 *   twenty-five/25 weeks from today    → +175 local days at 10:00
 *   twenty-five/25 weeks from tomorrow → +176 local days at 10:00
 *
 * A refused phrase must not win: "schedule a walk tonight, not twenty-five weeks
 * from tonight" stays tonight. "I can't tonight — schedule a walk twenty-five
 * weeks from tonight" stays one hundred seventy-five nights out.
 *
 * "next week", "in twenty-five weeks", "in twenty-four weeks", and "this weekend"
 * stay unscheduled. "twenty-four weeks from …" stays on the shorter token
 * (its own draft).
 *
 * Run from repo root:
 *   node scripts/check_extract_when_twenty_five_weeks.js
 */

"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const APP_SOURCE = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");

function loadApp() {
  const localStorage = {
    _s: Object.create(null),
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(this._s, k) ? this._s[k] : null;
    },
    setItem(k, v) {
      this._s[k] = String(v);
    },
    removeItem(k) {
      delete this._s[k];
    }
  };

  const document = {
    body: { addEventListener() {} },
    addEventListener() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    }
  };

  const sandbox = {
    window: {
      localStorage,
      __KNOWLEDGE_INLINE: { modalities: {}, docs: [], chunks: [] }
    },
    document,
    localStorage,
    console,
    Math,
    Date,
    Set,
    Array,
    Object,
    String,
    Number,
    JSON,
    Promise,
    structuredClone: (o) => JSON.parse(JSON.stringify(o)),
    fetch: async () => ({
      ok: true,
      json: async () => ({ modalities: {}, docs: [], chunks: [] })
    })
  };
  sandbox.window.document = document;
  sandbox.globalThis = sandbox;

  const modified = APP_SOURCE.replace(
    /document\.addEventListener\("DOMContentLoaded", init\);/,
    ""
  );

  vm.runInNewContext(
    modified +
      `\nthis.extractWhen = extractWhen;\nthis.extractActionTitle = extractActionTitle;\nthis.executeIntent = executeIntent;\nthis.STATE = STATE;\nthis.todayKey = todayKey;\nthis.firstTwentyFiveWeeksOffset = firstTwentyFiveWeeksOffset;\n`,
    sandbox
  );
  return sandbox;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function localKey(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function localHour(iso) {
  return new Date(iso).getHours();
}

function atLocal(y, mo, day, h, min) {
  return new Date(y, mo, day, h, min, 0, 0);
}

function expectWhen(app, text, now, key, hour) {
  const when = app.extractWhen(text, now);
  assert(when, `extractWhen(${JSON.stringify(text)}) must return a datetime`);
  assert(
    localKey(when) === key,
    `extractWhen(${JSON.stringify(text)}) must be ${key}, got ${localKey(when)} from ${when}`
  );
  assert(
    localHour(when) === hour,
    `extractWhen(${JSON.stringify(text)}) must be ${hour}:00 local, got hour ${localHour(when)}`
  );
}

async function main() {
  const app = loadApp();
  assert(typeof app.extractWhen === "function", "extractWhen must exist");
  assert(
    typeof app.firstTwentyFiveWeeksOffset === "function",
    "firstTwentyFiveWeeksOffset helper must exist"
  );

  const now = atLocal(2026, 10, 30, 15, 30); // Mon Nov 30, 2026, 15:30 local
  const today = "2026-11-30";
  const tomorrow = "2026-12-01";
  const twentyFiveFromTonight = "2027-05-24";
  const twentyFiveFromToday = "2027-05-24";
  const twentyFiveFromTomorrow = "2027-05-25";

  for (const text of [
    "schedule a walk twenty-five weeks from tonight",
    "plan a walk 25 weeks from tonight",
    "add a 10 minute walk for twenty-five weeks from tonight",
    "create an activation to walk twenty-five weeks from tonight",
    "Twenty-five weeks from tonight, schedule a walk",
    "schedule a walk in twenty-five weeks from tonight",
    "TWENTY-FIVE WEEKS FROM TONIGHT schedule a walk"
  ]) {
    expectWhen(app, text, now, twentyFiveFromTonight, 20);
    assert(
      app.firstTwentyFiveWeeksOffset(text)?.anchor === "tonight",
      `positive tonight phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk twenty-five weeks from today",
    "plan a walk 25 weeks from today",
    "add a 10 minute walk for twenty-five weeks from today"
  ]) {
    expectWhen(app, text, now, twentyFiveFromToday, 10);
    assert(
      app.firstTwentyFiveWeeksOffset(text)?.anchor === "today",
      `positive today phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk twenty-five weeks from tomorrow",
    "plan a walk 25 weeks from tomorrow",
    "create an activation to walk twenty-five weeks from tomorrow"
  ]) {
    expectWhen(app, text, now, twentyFiveFromTomorrow, 10);
    assert(
      app.firstTwentyFiveWeeksOffset(text)?.anchor === "tomorrow",
      `positive tomorrow phrase must be recognized: ${text}`
    );
  }

  const exposureTonight = app.extractWhen(
    "add an exposure to approach the store twenty-five weeks from tonight",
    now
  );
  assert(
    localKey(exposureTonight) === twentyFiveFromTonight && localHour(exposureTonight) === 20,
    `exposure twenty-five-weeks-from-tonight must be ${twentyFiveFromTonight} at 20:00, got ${exposureTonight}`
  );
  const exposureToday = app.extractWhen(
    "add an exposure to approach the store twenty-five weeks from today",
    now
  );
  assert(
    localKey(exposureToday) === twentyFiveFromToday && localHour(exposureToday) === 10,
    `exposure twenty-five-weeks-from-today must be ${twentyFiveFromToday} at 10:00, got ${exposureToday}`
  );
  const exposureTomorrow = app.extractWhen(
    "add an exposure to approach the store twenty-five weeks from tomorrow",
    now
  );
  assert(
    localKey(exposureTomorrow) === twentyFiveFromTomorrow && localHour(exposureTomorrow) === 10,
    `exposure twenty-five-weeks-from-tomorrow must be ${twentyFiveFromTomorrow} at 10:00, got ${exposureTomorrow}`
  );

  expectWhen(app, "schedule a walk tonight", now, today, 20);
  expectWhen(app, "schedule a walk tomorrow", now, tomorrow, 10);
  expectWhen(app, "schedule a walk today", now, today, 16);

  assert(app.extractWhen("schedule a walk next week", now) == null, "next week stays unscheduled");
  assert(
    app.extractWhen("schedule a walk in twenty-five weeks", now) == null,
    "in twenty-five weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk in twenty-four weeks", now) == null,
    "in twenty-four weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk this weekend", now) == null,
    "this weekend stays unscheduled"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty-four weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty-four weeks from tonight", now)) === 20,
    "twenty-four weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty-six weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty-six weeks from tonight", now)) === 20,
    "twenty-six weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk two weeks from tonight", now)) === 20,
    "two weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 125 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 125 weeks from tonight", now)) === 20,
    "125 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty five weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty five weeks from tonight", now)) === 20,
    "spaced twenty five weeks from tonight stays on the shorter tonight token"
  );

  const refusedTonight = app.extractWhen(
    "schedule a walk tonight, not twenty-five weeks from tonight",
    now
  );
  assert(
    localKey(refusedTonight) === today && localHour(refusedTonight) === 20,
    `negated twenty-five-weeks-from-tonight must stay tonight, got ${refusedTonight}`
  );
  const refusedToday = app.extractWhen(
    "schedule a walk today, not twenty-five weeks from today",
    now
  );
  assert(
    localKey(refusedToday) === today && localHour(refusedToday) === 16,
    `negated twenty-five-weeks-from-today must stay today, got ${refusedToday}`
  );
  const refusedTomorrow = app.extractWhen(
    "schedule a walk tomorrow, not twenty-five weeks from tomorrow",
    now
  );
  assert(
    localKey(refusedTomorrow) === tomorrow && localHour(refusedTomorrow) === 10,
    `negated twenty-five-weeks-from-tomorrow must stay tomorrow, got ${refusedTomorrow}`
  );
  const refusedOtherNight = app.extractWhen(
    "schedule a walk tomorrow, not twenty-five weeks from tonight",
    now
  );
  assert(
    localKey(refusedOtherNight) === tomorrow && localHour(refusedOtherNight) === 10,
    `negated phrase must not steal tomorrow, got ${refusedOtherNight}`
  );
  const refusedCurly = app.extractWhen(
    "schedule a walk tonight. I can\u2019t do it twenty-five weeks from tonight",
    now
  );
  assert(
    localKey(refusedCurly) === today && localHour(refusedCurly) === 20,
    `curly-apostrophe can't-do must stay tonight, got ${refusedCurly}`
  );
  assert(
    app.firstTwentyFiveWeeksOffset("I can\u2019t twenty-five weeks from tonight") == null,
    "curly-apostrophe can't immediately before the phrase is a refusal"
  );
  assert(
    app.firstTwentyFiveWeeksOffset("not 25 weeks from today") == null,
    "digit refusal must not count as a request"
  );

  const cantTonight = app.extractWhen(
    "I can't tonight — schedule a walk twenty-five weeks from tonight",
    now
  );
  assert(
    localKey(cantTonight) === twentyFiveFromTonight && localHour(cantTonight) === 20,
    `can't tonight + twenty-five weeks from tonight must be ${twentyFiveFromTonight} at 20:00, got ${cantTonight}`
  );
  const cantToday = app.extractWhen(
    "I can't today — schedule a walk twenty-five weeks from today",
    now
  );
  assert(
    localKey(cantToday) === twentyFiveFromToday && localHour(cantToday) === 10,
    `can't today + twenty-five weeks from today must be ${twentyFiveFromToday} at 10:00, got ${cantToday}`
  );
  const cantTomorrow = app.extractWhen(
    "I can't tomorrow — schedule a walk twenty-five weeks from tomorrow",
    now
  );
  assert(
    localKey(cantTomorrow) === twentyFiveFromTomorrow && localHour(cantTomorrow) === 10,
    `can't tomorrow + twenty-five weeks from tomorrow must be ${twentyFiveFromTomorrow} at 10:00, got ${cantTomorrow}`
  );

  const onlyNegated = app.extractWhen("schedule a walk, not twenty-five weeks from tonight", now);
  assert(
    onlyNegated == null,
    `a refused twenty-five-weeks phrase with no other day must stay unscheduled, got ${onlyNegated}`
  );

  const laterPositive = app.extractWhen(
    "not twenty-five weeks from tonight. schedule a walk twenty-five weeks from tomorrow",
    now
  );
  assert(
    localKey(laterPositive) === twentyFiveFromTomorrow && localHour(laterPositive) === 10,
    `a later positive phrase must win, got ${laterPositive}`
  );
  assert(
    app.firstTwentyFiveWeeksOffset(
      "schedule a walk twenty-five weeks from today, not twenty-five weeks from tomorrow"
    )?.anchor === "today",
    "the first positive anchor wins when a later one is refused"
  );

  const late = atLocal(2026, 10, 30, 23, 30);
  expectWhen(app, "schedule a walk twenty-five weeks from today", late, twentyFiveFromToday, 10);
  expectWhen(app, "schedule a walk twenty-five weeks from tonight", late, twentyFiveFromTonight, 20);

  const priorSunday = atLocal(2026, 10, 29, 15, 30);
  expectWhen(app, "schedule a walk twenty-five weeks from tonight", priorSunday, "2027-05-23", 20);
  expectWhen(app, "schedule a walk twenty-five weeks from today", priorSunday, "2027-05-23", 10);
  expectWhen(app, "schedule a walk twenty-five weeks from tomorrow", priorSunday, "2027-05-24", 10);

  const priorSaturday = atLocal(2026, 10, 28, 15, 30);
  expectWhen(app, "schedule a walk twenty-five weeks from tonight", priorSaturday, "2027-05-22", 20);
  expectWhen(app, "schedule a walk twenty-five weeks from today", priorSaturday, "2027-05-22", 10);
  expectWhen(app, "schedule a walk twenty-five weeks from tomorrow", priorSaturday, "2027-05-23", 10);

  const monthEnd = atLocal(2026, 11, 31, 21, 0); // Thu Dec 31, after 20:00
  expectWhen(app, "schedule a walk twenty-five weeks from tonight", monthEnd, "2027-06-24", 20);
  expectWhen(app, "schedule a walk twenty-five weeks from tomorrow", monthEnd, "2027-06-25", 10);
  assert(
    localKey(app.extractWhen("schedule a walk 25 weeks from today", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-07-25",
    "Jan 31 + 175 days must be Jul 25"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 25 weeks from tomorrow", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-07-26",
    "Jan 31 + 176 days must be Jul 26"
  );

  assert(
    app.extractActionTitle("schedule a walk twenty-five weeks from tonight") === "walk",
    `title must stay walk, got ${JSON.stringify(app.extractActionTitle("schedule a walk twenty-five weeks from tonight"))}`
  );
  assert(
    app.extractActionTitle("schedule a walk 25 weeks from today") === "walk",
    "digit twenty-five-weeks phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("schedule a walk twenty-five weeks from tomorrow") === "walk",
    "tomorrow phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("add an exposure to approach the store twenty-five weeks from tonight") ===
      "approach the store",
    "exposure title must keep the target and drop the twenty-five-weeks phrase"
  );
  assert(
    app.extractActionTitle(
      "add an exposure to approach the corner store twenty-five weeks from tonight"
    ) === "approach the corner store",
    `longer exposure title must not keep a truncated date phrase, got ${JSON.stringify(
      app.extractActionTitle(
        "add an exposure to approach the corner store twenty-five weeks from tonight"
      )
    )}`
  );
  assert(
    app.extractActionTitle("schedule a walk tonight") === "walk tonight",
    "bare tonight titles stay unchanged"
  );
  assert(
    app.extractActionTitle("schedule a walk today") === "walk today",
    "bare today titles stay unchanged"
  );
  assert(
    app.extractActionTitle("schedule a walk tomorrow") === "walk tomorrow",
    "bare tomorrow titles stay unchanged"
  );

  const RealDate = app.Date;
  const t = now.getTime();
  function MockDate(...args) {
    if (args.length === 0) return new RealDate(t);
    return new RealDate(...args);
  }
  MockDate.now = () => t;
  MockDate.parse = RealDate.parse;
  MockDate.UTC = RealDate.UTC;
  app.Date = MockDate;
  try {
    app.STATE.activations = [];
    const action = await app.executeIntent(
      "add_activation",
      "add a 10 minute walk twenty-five weeks from tonight"
    );
    assert(action && action.kind === "added_activation", "executeIntent must persist an activation");
    assert(
      localKey(action.a.scheduledFor) === twentyFiveFromTonight,
      `persisted local day must be ${twentyFiveFromTonight}, got ${localKey(action.a.scheduledFor)}`
    );
    assert(
      app.todayKey(new RealDate(action.a.scheduledFor)) === twentyFiveFromTonight,
      "todayKey of scheduledFor must match the requested local day (calendar marks/agenda)"
    );
    assert(localHour(action.a.scheduledFor) === 20, "persisted hour must stay 20:00 local");
    assert(action.a.title === "walk", `persisted title must be walk, got ${JSON.stringify(action.a.title)}`);
    assert(action.a.duration === 10, `duration must stay 10, got ${action.a.duration}`);
    assert(
      app.STATE.activations.some(
        (a) => a.title === "walk" && localKey(a.scheduledFor) === twentyFiveFromTonight
      ),
      "STATE.activations must contain the twenty-five-weeks-from-tonight walk"
    );

    const todayAction = await app.executeIntent(
      "add_activation",
      "schedule a walk twenty-five weeks from today"
    );
    assert(
      localKey(todayAction.a.scheduledFor) === twentyFiveFromToday &&
        localHour(todayAction.a.scheduledFor) === 10 &&
        todayAction.a.title === "walk",
      `persisted today-offset walk must be ${twentyFiveFromToday} at 10:00 titled walk, got ${todayAction.a.scheduledFor} ${todayAction.a.title}`
    );

    const tomorrowAction = await app.executeIntent(
      "add_activation",
      "schedule a walk twenty-five weeks from tomorrow"
    );
    assert(
      localKey(tomorrowAction.a.scheduledFor) === twentyFiveFromTomorrow &&
        localHour(tomorrowAction.a.scheduledFor) === 10 &&
        tomorrowAction.a.title === "walk",
      `persisted tomorrow-offset walk must be ${twentyFiveFromTomorrow} at 10:00 titled walk, got ${tomorrowAction.a.scheduledFor} ${tomorrowAction.a.title}`
    );

    const exposure = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the store twenty-five weeks from today"
    );
    assert(exposure && exposure.kind === "added_exposure", "exposure create must persist");
    assert(
      localKey(exposure.a.scheduledFor) === twentyFiveFromToday &&
        localHour(exposure.a.scheduledFor) === 10,
      `persisted exposure must be ${twentyFiveFromToday} at 10:00, got ${exposure.a.scheduledFor}`
    );
    assert(
      exposure.a.title === "approach the store",
      `exposure title must drop the phrase, got ${JSON.stringify(exposure.a.title)}`
    );
    assert(exposure.a.modality === "ivex", "exposure modality must stay ivex");
  } finally {
    app.Date = RealDate;
  }

  const bundle = fs.readFileSync(path.join(ROOT, "dist", "BreakFree.html"), "utf8");
  assert(
    bundle.includes("function firstTwentyFiveWeeksOffset"),
    "dist/BreakFree.html must include the twenty-five-weeks-from-anchor guard"
  );

  console.log("OK extractWhen twenty-five-weeks-from-anchor checks passed");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
