/**
 * Regression: "twenty-nine weeks from tonight/today/tomorrow" must schedule the
 * named offset, not the shorter token inside the phrase.
 *
 * extractWhen() tested /tonight/, then /tomorrow/, then /today/. Each token
 * sits inside the longer phrase, so on Fri Dec 4, 2026:
 *   "schedule a walk twenty-nine weeks from tonight" persisted Dec 4 at 20:00
 *     instead of Jun 25 at 20:00
 *   "schedule a walk twenty-nine weeks from today" persisted Dec 4 (now + 1 hour)
 *     instead of Jun 25 at 10:00
 *   "schedule a walk twenty-nine weeks from tomorrow" persisted Dec 5 at 10:00
 *     instead of Jun 26 at 10:00
 * Calendar marks and that day's agenda then showed the step on the wrong
 * day. There is no edit UI. The same miss hit exposures.
 *
 * "the store twenty-nine weeks from tonight" is exactly 40 characters, so the
 * exposure title kept the whole date phrase. "the corner store twenty-nine
 * weeks from tonight" is 47 characters and truncated to
 * "the corner store twenty-nine weeks from".
 *
 * On Thu Dec 3 the same phrases persisted Dec 3 / Dec 4 instead of
 * Jun 24 at 20:00, Jun 24 at 10:00, and Jun 25 at 10:00.
 *
 * Offsets:
 *   twenty-nine/29 weeks from tonight  → +203 local days at 20:00
 *   twenty-nine/29 weeks from today    → +203 local days at 10:00
 *   twenty-nine/29 weeks from tomorrow → +204 local days at 10:00
 *
 * A refused phrase must not win: "schedule a walk tonight, not twenty-nine weeks
 * from tonight" stays tonight. "I can't tonight — schedule a walk twenty-nine
 * weeks from tonight" stays two hundred three nights out.
 *
 * "next week", "in twenty-nine weeks", "in twenty-eight weeks", and "this weekend"
 * stay unscheduled. "twenty-eight weeks from …" stays on the shorter token
 * (its own draft).
 *
 * Run from repo root:
 *   node scripts/check_extract_when_twenty_nine_weeks.js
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
      `\nthis.extractWhen = extractWhen;\nthis.extractActionTitle = extractActionTitle;\nthis.executeIntent = executeIntent;\nthis.STATE = STATE;\nthis.todayKey = todayKey;\nthis.firstTwentyNineWeeksOffset = firstTwentyNineWeeksOffset;\n`,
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
    typeof app.firstTwentyNineWeeksOffset === "function",
    "firstTwentyNineWeeksOffset helper must exist"
  );

  const now = atLocal(2026, 11, 4, 15, 30); // Fri Dec 4, 2026, 15:30 local
  const today = "2026-12-04";
  const tomorrow = "2026-12-05";
  const twentyNineFromTonight = "2027-06-25";
  const twentyNineFromToday = "2027-06-25";
  const twentyNineFromTomorrow = "2027-06-26";

  for (const text of [
    "schedule a walk twenty-nine weeks from tonight",
    "plan a walk 29 weeks from tonight",
    "add a 10 minute walk for twenty-nine weeks from tonight",
    "create an activation to walk twenty-nine weeks from tonight",
    "Twenty-nine weeks from tonight, schedule a walk",
    "schedule a walk in twenty-nine weeks from tonight",
    "TWENTY-NINE WEEKS FROM TONIGHT schedule a walk"
  ]) {
    expectWhen(app, text, now, twentyNineFromTonight, 20);
    assert(
      app.firstTwentyNineWeeksOffset(text)?.anchor === "tonight",
      `positive tonight phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk twenty-nine weeks from today",
    "plan a walk 29 weeks from today",
    "add a 10 minute walk for twenty-nine weeks from today"
  ]) {
    expectWhen(app, text, now, twentyNineFromToday, 10);
    assert(
      app.firstTwentyNineWeeksOffset(text)?.anchor === "today",
      `positive today phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk twenty-nine weeks from tomorrow",
    "plan a walk 29 weeks from tomorrow",
    "create an activation to walk twenty-nine weeks from tomorrow"
  ]) {
    expectWhen(app, text, now, twentyNineFromTomorrow, 10);
    assert(
      app.firstTwentyNineWeeksOffset(text)?.anchor === "tomorrow",
      `positive tomorrow phrase must be recognized: ${text}`
    );
  }

  const exposureTonight = app.extractWhen(
    "add an exposure to approach the store twenty-nine weeks from tonight",
    now
  );
  assert(
    localKey(exposureTonight) === twentyNineFromTonight && localHour(exposureTonight) === 20,
    `exposure twenty-nine-weeks-from-tonight must be ${twentyNineFromTonight} at 20:00, got ${exposureTonight}`
  );
  const exposureToday = app.extractWhen(
    "add an exposure to approach the store twenty-nine weeks from today",
    now
  );
  assert(
    localKey(exposureToday) === twentyNineFromToday && localHour(exposureToday) === 10,
    `exposure twenty-nine-weeks-from-today must be ${twentyNineFromToday} at 10:00, got ${exposureToday}`
  );
  const exposureTomorrow = app.extractWhen(
    "add an exposure to approach the store twenty-nine weeks from tomorrow",
    now
  );
  assert(
    localKey(exposureTomorrow) === twentyNineFromTomorrow && localHour(exposureTomorrow) === 10,
    `exposure twenty-nine-weeks-from-tomorrow must be ${twentyNineFromTomorrow} at 10:00, got ${exposureTomorrow}`
  );

  expectWhen(app, "schedule a walk tonight", now, today, 20);
  expectWhen(app, "schedule a walk tomorrow", now, tomorrow, 10);
  expectWhen(app, "schedule a walk today", now, today, 16);

  assert(app.extractWhen("schedule a walk next week", now) == null, "next week stays unscheduled");
  assert(
    app.extractWhen("schedule a walk in twenty-nine weeks", now) == null,
    "in twenty-nine weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk in twenty-eight weeks", now) == null,
    "in twenty-eight weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk this weekend", now) == null,
    "this weekend stays unscheduled"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty-eight weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty-eight weeks from tonight", now)) === 20,
    "twenty-eight weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk thirty weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk thirty weeks from tonight", now)) === 20,
    "thirty weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk two weeks from tonight", now)) === 20,
    "two weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 129 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 129 weeks from tonight", now)) === 20,
    "129 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty nine weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty nine weeks from tonight", now)) === 20,
    "spaced twenty nine weeks from tonight stays on the shorter tonight token"
  );

  const refusedTonight = app.extractWhen(
    "schedule a walk tonight, not twenty-nine weeks from tonight",
    now
  );
  assert(
    localKey(refusedTonight) === today && localHour(refusedTonight) === 20,
    `negated twenty-nine-weeks-from-tonight must stay tonight, got ${refusedTonight}`
  );
  const refusedToday = app.extractWhen(
    "schedule a walk today, not twenty-nine weeks from today",
    now
  );
  assert(
    localKey(refusedToday) === today && localHour(refusedToday) === 16,
    `negated twenty-nine-weeks-from-today must stay today, got ${refusedToday}`
  );
  const refusedTomorrow = app.extractWhen(
    "schedule a walk tomorrow, not twenty-nine weeks from tomorrow",
    now
  );
  assert(
    localKey(refusedTomorrow) === tomorrow && localHour(refusedTomorrow) === 10,
    `negated twenty-nine-weeks-from-tomorrow must stay tomorrow, got ${refusedTomorrow}`
  );
  assert(
    app.firstTwentyNineWeeksOffset("not twenty-nine weeks from tonight") == null,
    "a leading not must not count as a request"
  );
  assert(
    app.firstTwentyNineWeeksOffset("I can't twenty-nine weeks from tonight") == null,
    "can't immediately before the phrase is a refusal"
  );
  const refusedCurly = app.extractWhen(
    "schedule a walk tonight, I can\u2019t twenty-nine weeks from tonight",
    now
  );
  assert(
    localKey(refusedCurly) === today && localHour(refusedCurly) === 20,
    `curly-apostrophe can't-do must stay tonight, got ${refusedCurly}`
  );
  assert(
    app.firstTwentyNineWeeksOffset("I can\u2019t twenty-nine weeks from tonight") == null,
    "curly-apostrophe can't immediately before the phrase is a refusal"
  );
  assert(
    app.firstTwentyNineWeeksOffset("not 29 weeks from today") == null,
    "digit refusal must not count as a request"
  );

  const cantTonight = app.extractWhen(
    "I can't tonight — schedule a walk twenty-nine weeks from tonight",
    now
  );
  assert(
    localKey(cantTonight) === twentyNineFromTonight && localHour(cantTonight) === 20,
    `can't tonight + twenty-nine weeks from tonight must be ${twentyNineFromTonight} at 20:00, got ${cantTonight}`
  );
  const cantToday = app.extractWhen(
    "I can't today — schedule a walk twenty-nine weeks from today",
    now
  );
  assert(
    localKey(cantToday) === twentyNineFromToday && localHour(cantToday) === 10,
    `can't today + twenty-nine weeks from today must be ${twentyNineFromToday} at 10:00, got ${cantToday}`
  );
  const cantTomorrow = app.extractWhen(
    "I can't tomorrow — schedule a walk twenty-nine weeks from tomorrow",
    now
  );
  assert(
    localKey(cantTomorrow) === twentyNineFromTomorrow && localHour(cantTomorrow) === 10,
    `can't tomorrow + twenty-nine weeks from tomorrow must be ${twentyNineFromTomorrow} at 10:00, got ${cantTomorrow}`
  );

  const onlyNegated = app.extractWhen("schedule a walk, not twenty-nine weeks from tonight", now);
  assert(
    onlyNegated == null,
    `a refused twenty-nine-weeks phrase with no other day must stay unscheduled, got ${onlyNegated}`
  );

  const laterPositive = app.extractWhen(
    "not twenty-nine weeks from tonight. schedule a walk twenty-nine weeks from tomorrow",
    now
  );
  assert(
    localKey(laterPositive) === twentyNineFromTomorrow && localHour(laterPositive) === 10,
    `a later positive phrase must win, got ${laterPositive}`
  );
  assert(
    app.firstTwentyNineWeeksOffset(
      "schedule a walk twenty-nine weeks from today, not twenty-nine weeks from tomorrow"
    )?.anchor === "today",
    "the first positive anchor wins when a later one is refused"
  );

  const late = atLocal(2026, 11, 4, 23, 30);
  expectWhen(app, "schedule a walk twenty-nine weeks from today", late, twentyNineFromToday, 10);
  expectWhen(app, "schedule a walk twenty-nine weeks from tonight", late, twentyNineFromTonight, 20);

  const priorThursday = atLocal(2026, 11, 3, 15, 30);
  expectWhen(app, "schedule a walk twenty-nine weeks from tonight", priorThursday, "2027-06-24", 20);
  expectWhen(app, "schedule a walk twenty-nine weeks from today", priorThursday, "2027-06-24", 10);
  expectWhen(app, "schedule a walk twenty-nine weeks from tomorrow", priorThursday, "2027-06-25", 10);

  const priorWednesday = atLocal(2026, 11, 2, 15, 30);
  expectWhen(app, "schedule a walk twenty-nine weeks from tonight", priorWednesday, "2027-06-23", 20);
  expectWhen(app, "schedule a walk twenty-nine weeks from today", priorWednesday, "2027-06-23", 10);
  expectWhen(app, "schedule a walk twenty-nine weeks from tomorrow", priorWednesday, "2027-06-24", 10);

  const priorTuesday = atLocal(2026, 11, 1, 15, 30);
  expectWhen(app, "schedule a walk twenty-nine weeks from tonight", priorTuesday, "2027-06-22", 20);
  expectWhen(app, "schedule a walk twenty-nine weeks from today", priorTuesday, "2027-06-22", 10);
  expectWhen(app, "schedule a walk twenty-nine weeks from tomorrow", priorTuesday, "2027-06-23", 10);

  const monthEnd = atLocal(2026, 11, 31, 21, 0); // Thu Dec 31, after 20:00
  expectWhen(app, "schedule a walk twenty-nine weeks from tonight", monthEnd, "2027-07-22", 20);
  expectWhen(app, "schedule a walk twenty-nine weeks from tomorrow", monthEnd, "2027-07-23", 10);
  assert(
    localKey(app.extractWhen("schedule a walk 29 weeks from today", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-08-22",
    "Jan 31 + 203 days must be Aug 22"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 29 weeks from tomorrow", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-08-23",
    "Jan 31 + 204 days must be Aug 23"
  );

  assert(
    app.extractActionTitle("schedule a walk twenty-nine weeks from tonight") === "walk",
    `title must stay walk, got ${JSON.stringify(app.extractActionTitle("schedule a walk twenty-nine weeks from tonight"))}`
  );
  assert(
    app.extractActionTitle("schedule a walk 29 weeks from today") === "walk",
    "digit twenty-nine-weeks phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("schedule a walk twenty-nine weeks from tomorrow") === "walk",
    "tomorrow phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("add an exposure to approach the store twenty-nine weeks from tonight") ===
      "approach the store",
    `exposure title must keep the target and drop the twenty-nine-weeks phrase, got ${JSON.stringify(
      app.extractActionTitle("add an exposure to approach the store twenty-nine weeks from tonight")
    )}`
  );
  assert(
    app.extractActionTitle(
      "add an exposure to approach the corner store twenty-nine weeks from tonight"
    ) === "approach the corner store",
    `longer exposure title must not keep a truncated date phrase, got ${JSON.stringify(
      app.extractActionTitle(
        "add an exposure to approach the corner store twenty-nine weeks from tonight"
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
      "add a 10 minute walk twenty-nine weeks from tonight"
    );
    assert(action && action.kind === "added_activation", "executeIntent must persist an activation");
    assert(
      localKey(action.a.scheduledFor) === twentyNineFromTonight,
      `persisted local day must be ${twentyNineFromTonight}, got ${localKey(action.a.scheduledFor)}`
    );
    assert(
      app.todayKey(new RealDate(action.a.scheduledFor)) === twentyNineFromTonight,
      "todayKey of scheduledFor must match the requested local day (calendar marks/agenda)"
    );
    assert(localHour(action.a.scheduledFor) === 20, "persisted hour must stay 20:00 local");
    assert(action.a.title === "walk", `persisted title must be walk, got ${JSON.stringify(action.a.title)}`);
    assert(action.a.duration === 10, `duration must stay 10, got ${action.a.duration}`);
    assert(
      app.STATE.activations.some(
        (a) => a.title === "walk" && localKey(a.scheduledFor) === twentyNineFromTonight
      ),
      "STATE.activations must contain the twenty-nine-weeks-from-tonight walk"
    );

    const todayAction = await app.executeIntent(
      "add_activation",
      "schedule a walk twenty-nine weeks from today"
    );
    assert(
      localKey(todayAction.a.scheduledFor) === twentyNineFromToday &&
        localHour(todayAction.a.scheduledFor) === 10 &&
        todayAction.a.title === "walk",
      `persisted today-offset walk must be ${twentyNineFromToday} at 10:00 titled walk, got ${todayAction.a.scheduledFor} ${todayAction.a.title}`
    );

    const tomorrowAction = await app.executeIntent(
      "add_activation",
      "schedule a walk twenty-nine weeks from tomorrow"
    );
    assert(
      localKey(tomorrowAction.a.scheduledFor) === twentyNineFromTomorrow &&
        localHour(tomorrowAction.a.scheduledFor) === 10 &&
        tomorrowAction.a.title === "walk",
      `persisted tomorrow-offset walk must be ${twentyNineFromTomorrow} at 10:00 titled walk, got ${tomorrowAction.a.scheduledFor} ${tomorrowAction.a.title}`
    );

    const exposure = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the store twenty-nine weeks from today"
    );
    assert(exposure && exposure.kind === "added_exposure", "exposure create must persist");
    assert(
      localKey(exposure.a.scheduledFor) === twentyNineFromToday &&
        localHour(exposure.a.scheduledFor) === 10,
      `persisted exposure must be ${twentyNineFromToday} at 10:00, got ${exposure.a.scheduledFor}`
    );
    assert(
      exposure.a.title === "approach the store",
      `exposure title must drop the phrase, got ${JSON.stringify(exposure.a.title)}`
    );
    assert(exposure.a.modality === "ivex", "exposure modality must stay ivex");

    const corner = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the corner store twenty-nine weeks from tonight"
    );
    assert(
      corner.a.title === "approach the corner store" &&
        localKey(corner.a.scheduledFor) === twentyNineFromTonight &&
        localHour(corner.a.scheduledFor) === 20,
      `corner-store exposure must be titled without a truncated date and land on ${twentyNineFromTonight} at 20:00, got ${JSON.stringify(corner.a.title)} ${corner.a.scheduledFor}`
    );
  } finally {
    app.Date = RealDate;
  }

  const bundle = fs.readFileSync(path.join(ROOT, "dist", "BreakFree.html"), "utf8");
  assert(
    bundle.includes("function firstTwentyNineWeeksOffset"),
    "dist/BreakFree.html must include the twenty-nine-weeks-from-anchor guard"
  );

  console.log("OK extractWhen twenty-nine-weeks-from-anchor checks passed");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
