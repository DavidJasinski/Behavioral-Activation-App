/**
 * Regression: "twenty-four weeks from tonight/today/tomorrow" must schedule the
 * named offset, not the shorter token inside the phrase.
 *
 * extractWhen() tested /tonight/, then /tomorrow/, then /today/. Each token
 * sits inside the longer phrase, so on Sun Nov 29:
 *   "schedule a walk twenty-four weeks from tonight" persisted Nov 29 at 20:00
 *     instead of May 16 at 20:00
 *   "schedule a walk twenty-four weeks from today" persisted Nov 29 (now + 1 hour)
 *     instead of May 16 at 10:00
 *   "schedule a walk twenty-four weeks from tomorrow" persisted Nov 30 at 10:00
 *     instead of May 17 at 10:00
 * Calendar marks and that day's agenda then showed the step on the wrong
 * day. There is no edit UI. The same miss hit exposures.
 *
 * On Sat Nov 28 the same phrases persisted Nov 28 / Nov 29 instead of
 * May 15 at 20:00, May 15 at 10:00, and May 16 at 10:00.
 *
 * Offsets:
 *   twenty-four/24 weeks from tonight  → +168 local days at 20:00
 *   twenty-four/24 weeks from today    → +168 local days at 10:00
 *   twenty-four/24 weeks from tomorrow → +169 local days at 10:00
 *
 * A refused phrase must not win: "schedule a walk tonight, not twenty-four weeks
 * from tonight" stays tonight. "I can't tonight — schedule a walk twenty-four
 * weeks from tonight" stays one hundred sixty-eight nights out.
 *
 * "next week", "in twenty-four weeks", "in twenty-three weeks", and "this weekend"
 * stay unscheduled. "twenty-three weeks from …" stays on the shorter token
 * (its own draft).
 *
 * Run from repo root:
 *   node scripts/check_extract_when_twenty_four_weeks.js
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
      `\nthis.extractWhen = extractWhen;\nthis.extractActionTitle = extractActionTitle;\nthis.executeIntent = executeIntent;\nthis.STATE = STATE;\nthis.todayKey = todayKey;\nthis.firstTwentyFourWeeksOffset = firstTwentyFourWeeksOffset;\n`,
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
    typeof app.firstTwentyFourWeeksOffset === "function",
    "firstTwentyFourWeeksOffset helper must exist"
  );

  const now = atLocal(2026, 10, 29, 15, 30); // Sun Nov 29, 2026, 15:30 local
  const today = "2026-11-29";
  const tomorrow = "2026-11-30";
  const twentyFourFromTonight = "2027-05-16";
  const twentyFourFromToday = "2027-05-16";
  const twentyFourFromTomorrow = "2027-05-17";

  for (const text of [
    "schedule a walk twenty-four weeks from tonight",
    "plan a walk 24 weeks from tonight",
    "add a 10 minute walk for twenty-four weeks from tonight",
    "create an activation to walk twenty-four weeks from tonight",
    "Twenty-four weeks from tonight, schedule a walk",
    "schedule a walk in twenty-four weeks from tonight",
    "TWENTY-FOUR WEEKS FROM TONIGHT schedule a walk"
  ]) {
    expectWhen(app, text, now, twentyFourFromTonight, 20);
    assert(
      app.firstTwentyFourWeeksOffset(text)?.anchor === "tonight",
      `positive tonight phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk twenty-four weeks from today",
    "plan a walk 24 weeks from today",
    "add a 10 minute walk for twenty-four weeks from today"
  ]) {
    expectWhen(app, text, now, twentyFourFromToday, 10);
    assert(
      app.firstTwentyFourWeeksOffset(text)?.anchor === "today",
      `positive today phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk twenty-four weeks from tomorrow",
    "plan a walk 24 weeks from tomorrow",
    "create an activation to walk twenty-four weeks from tomorrow"
  ]) {
    expectWhen(app, text, now, twentyFourFromTomorrow, 10);
    assert(
      app.firstTwentyFourWeeksOffset(text)?.anchor === "tomorrow",
      `positive tomorrow phrase must be recognized: ${text}`
    );
  }

  const exposureTonight = app.extractWhen(
    "add an exposure to approach the store twenty-four weeks from tonight",
    now
  );
  assert(
    localKey(exposureTonight) === twentyFourFromTonight && localHour(exposureTonight) === 20,
    `exposure twenty-four-weeks-from-tonight must be ${twentyFourFromTonight} at 20:00, got ${exposureTonight}`
  );
  const exposureToday = app.extractWhen(
    "add an exposure to approach the store twenty-four weeks from today",
    now
  );
  assert(
    localKey(exposureToday) === twentyFourFromToday && localHour(exposureToday) === 10,
    `exposure twenty-four-weeks-from-today must be ${twentyFourFromToday} at 10:00, got ${exposureToday}`
  );
  const exposureTomorrow = app.extractWhen(
    "add an exposure to approach the store twenty-four weeks from tomorrow",
    now
  );
  assert(
    localKey(exposureTomorrow) === twentyFourFromTomorrow && localHour(exposureTomorrow) === 10,
    `exposure twenty-four-weeks-from-tomorrow must be ${twentyFourFromTomorrow} at 10:00, got ${exposureTomorrow}`
  );

  expectWhen(app, "schedule a walk tonight", now, today, 20);
  expectWhen(app, "schedule a walk tomorrow", now, tomorrow, 10);
  expectWhen(app, "schedule a walk today", now, today, 16);

  assert(app.extractWhen("schedule a walk next week", now) == null, "next week stays unscheduled");
  assert(
    app.extractWhen("schedule a walk in twenty-four weeks", now) == null,
    "in twenty-four weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk in twenty-three weeks", now) == null,
    "in twenty-three weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk this weekend", now) == null,
    "this weekend stays unscheduled"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty-three weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty-three weeks from tonight", now)) === 20,
    "twenty-three weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty-two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty-two weeks from tonight", now)) === 20,
    "twenty-two weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk two weeks from tonight", now)) === 20,
    "two weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 124 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 124 weeks from tonight", now)) === 20,
    "124 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk twenty four weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk twenty four weeks from tonight", now)) === 20,
    "spaced twenty four weeks from tonight stays on the shorter tonight token"
  );

  const refusedTonight = app.extractWhen(
    "schedule a walk tonight, not twenty-four weeks from tonight",
    now
  );
  assert(
    localKey(refusedTonight) === today && localHour(refusedTonight) === 20,
    `negated twenty-four-weeks-from-tonight must stay tonight, got ${refusedTonight}`
  );
  const refusedToday = app.extractWhen(
    "schedule a walk today, not twenty-four weeks from today",
    now
  );
  assert(
    localKey(refusedToday) === today && localHour(refusedToday) === 16,
    `negated twenty-four-weeks-from-today must stay today, got ${refusedToday}`
  );
  const refusedTomorrow = app.extractWhen(
    "schedule a walk tomorrow, not twenty-four weeks from tomorrow",
    now
  );
  assert(
    localKey(refusedTomorrow) === tomorrow && localHour(refusedTomorrow) === 10,
    `negated twenty-four-weeks-from-tomorrow must stay tomorrow, got ${refusedTomorrow}`
  );
  const refusedOtherNight = app.extractWhen(
    "schedule a walk tomorrow, not twenty-four weeks from tonight",
    now
  );
  assert(
    localKey(refusedOtherNight) === tomorrow && localHour(refusedOtherNight) === 10,
    `negated phrase must not steal tomorrow, got ${refusedOtherNight}`
  );
  const refusedCurly = app.extractWhen(
    "schedule a walk tonight. I can\u2019t do it twenty-four weeks from tonight",
    now
  );
  assert(
    localKey(refusedCurly) === today && localHour(refusedCurly) === 20,
    `curly-apostrophe can't-do must stay tonight, got ${refusedCurly}`
  );
  assert(
    app.firstTwentyFourWeeksOffset("I can\u2019t twenty-four weeks from tonight") == null,
    "curly-apostrophe can't immediately before the phrase is a refusal"
  );
  assert(
    app.firstTwentyFourWeeksOffset("not 24 weeks from today") == null,
    "digit refusal must not count as a request"
  );

  const cantTonight = app.extractWhen(
    "I can't tonight — schedule a walk twenty-four weeks from tonight",
    now
  );
  assert(
    localKey(cantTonight) === twentyFourFromTonight && localHour(cantTonight) === 20,
    `can't tonight + twenty-four weeks from tonight must be ${twentyFourFromTonight} at 20:00, got ${cantTonight}`
  );
  const cantToday = app.extractWhen(
    "I can't today — schedule a walk twenty-four weeks from today",
    now
  );
  assert(
    localKey(cantToday) === twentyFourFromToday && localHour(cantToday) === 10,
    `can't today + twenty-four weeks from today must be ${twentyFourFromToday} at 10:00, got ${cantToday}`
  );
  const cantTomorrow = app.extractWhen(
    "I can't tomorrow — schedule a walk twenty-four weeks from tomorrow",
    now
  );
  assert(
    localKey(cantTomorrow) === twentyFourFromTomorrow && localHour(cantTomorrow) === 10,
    `can't tomorrow + twenty-four weeks from tomorrow must be ${twentyFourFromTomorrow} at 10:00, got ${cantTomorrow}`
  );

  const onlyNegated = app.extractWhen("schedule a walk, not twenty-four weeks from tonight", now);
  assert(
    onlyNegated == null,
    `a refused twenty-four-weeks phrase with no other day must stay unscheduled, got ${onlyNegated}`
  );

  const laterPositive = app.extractWhen(
    "not twenty-four weeks from tonight. schedule a walk twenty-four weeks from tomorrow",
    now
  );
  assert(
    localKey(laterPositive) === twentyFourFromTomorrow && localHour(laterPositive) === 10,
    `a later positive phrase must win, got ${laterPositive}`
  );
  assert(
    app.firstTwentyFourWeeksOffset(
      "schedule a walk twenty-four weeks from today, not twenty-four weeks from tomorrow"
    )?.anchor === "today",
    "the first positive anchor wins when a later one is refused"
  );

  const late = atLocal(2026, 10, 29, 23, 30);
  expectWhen(app, "schedule a walk twenty-four weeks from today", late, twentyFourFromToday, 10);
  expectWhen(app, "schedule a walk twenty-four weeks from tonight", late, twentyFourFromTonight, 20);

  const priorSaturday = atLocal(2026, 10, 28, 15, 30);
  expectWhen(app, "schedule a walk twenty-four weeks from tonight", priorSaturday, "2027-05-15", 20);
  expectWhen(app, "schedule a walk twenty-four weeks from today", priorSaturday, "2027-05-15", 10);
  expectWhen(app, "schedule a walk twenty-four weeks from tomorrow", priorSaturday, "2027-05-16", 10);

  const priorFriday = atLocal(2026, 10, 27, 15, 30);
  expectWhen(app, "schedule a walk twenty-four weeks from tonight", priorFriday, "2027-05-14", 20);
  expectWhen(app, "schedule a walk twenty-four weeks from today", priorFriday, "2027-05-14", 10);
  expectWhen(app, "schedule a walk twenty-four weeks from tomorrow", priorFriday, "2027-05-15", 10);

  const monthEnd = atLocal(2026, 11, 31, 21, 0); // Thu Dec 31, after 20:00
  expectWhen(app, "schedule a walk twenty-four weeks from tonight", monthEnd, "2027-06-17", 20);
  expectWhen(app, "schedule a walk twenty-four weeks from tomorrow", monthEnd, "2027-06-18", 10);
  assert(
    localKey(app.extractWhen("schedule a walk 24 weeks from today", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-07-18",
    "Jan 31 + 168 days must be Jul 18"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 24 weeks from tomorrow", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-07-19",
    "Jan 31 + 169 days must be Jul 19"
  );

  assert(
    app.extractActionTitle("schedule a walk twenty-four weeks from tonight") === "walk",
    `title must stay walk, got ${JSON.stringify(app.extractActionTitle("schedule a walk twenty-four weeks from tonight"))}`
  );
  assert(
    app.extractActionTitle("schedule a walk 24 weeks from today") === "walk",
    "digit twenty-four-weeks phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("schedule a walk twenty-four weeks from tomorrow") === "walk",
    "tomorrow phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("add an exposure to approach the store twenty-four weeks from tonight") ===
      "approach the store",
    "exposure title must keep the target and drop the twenty-four-weeks phrase"
  );
  assert(
    app.extractActionTitle(
      "add an exposure to approach the corner store twenty-four weeks from tonight"
    ) === "approach the corner store",
    `longer exposure title must not keep a truncated date phrase, got ${JSON.stringify(
      app.extractActionTitle(
        "add an exposure to approach the corner store twenty-four weeks from tonight"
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
      "add a 10 minute walk twenty-four weeks from tonight"
    );
    assert(action && action.kind === "added_activation", "executeIntent must persist an activation");
    assert(
      localKey(action.a.scheduledFor) === twentyFourFromTonight,
      `persisted local day must be ${twentyFourFromTonight}, got ${localKey(action.a.scheduledFor)}`
    );
    assert(
      app.todayKey(new RealDate(action.a.scheduledFor)) === twentyFourFromTonight,
      "todayKey of scheduledFor must match the requested local day (calendar marks/agenda)"
    );
    assert(localHour(action.a.scheduledFor) === 20, "persisted hour must stay 20:00 local");
    assert(action.a.title === "walk", `persisted title must be walk, got ${JSON.stringify(action.a.title)}`);
    assert(action.a.duration === 10, `duration must stay 10, got ${action.a.duration}`);
    assert(
      app.STATE.activations.some(
        (a) => a.title === "walk" && localKey(a.scheduledFor) === twentyFourFromTonight
      ),
      "STATE.activations must contain the twenty-four-weeks-from-tonight walk"
    );

    const todayAction = await app.executeIntent(
      "add_activation",
      "schedule a walk twenty-four weeks from today"
    );
    assert(
      localKey(todayAction.a.scheduledFor) === twentyFourFromToday &&
        localHour(todayAction.a.scheduledFor) === 10 &&
        todayAction.a.title === "walk",
      `persisted today-offset walk must be ${twentyFourFromToday} at 10:00 titled walk, got ${todayAction.a.scheduledFor} ${todayAction.a.title}`
    );

    const tomorrowAction = await app.executeIntent(
      "add_activation",
      "schedule a walk twenty-four weeks from tomorrow"
    );
    assert(
      localKey(tomorrowAction.a.scheduledFor) === twentyFourFromTomorrow &&
        localHour(tomorrowAction.a.scheduledFor) === 10 &&
        tomorrowAction.a.title === "walk",
      `persisted tomorrow-offset walk must be ${twentyFourFromTomorrow} at 10:00 titled walk, got ${tomorrowAction.a.scheduledFor} ${tomorrowAction.a.title}`
    );

    const exposure = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the store twenty-four weeks from today"
    );
    assert(exposure && exposure.kind === "added_exposure", "exposure create must persist");
    assert(
      localKey(exposure.a.scheduledFor) === twentyFourFromToday &&
        localHour(exposure.a.scheduledFor) === 10,
      `persisted exposure must be ${twentyFourFromToday} at 10:00, got ${exposure.a.scheduledFor}`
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
    bundle.includes("function firstTwentyFourWeeksOffset"),
    "dist/BreakFree.html must include the twenty-four-weeks-from-anchor guard"
  );

  console.log("OK extractWhen twenty-four-weeks-from-anchor checks passed");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
