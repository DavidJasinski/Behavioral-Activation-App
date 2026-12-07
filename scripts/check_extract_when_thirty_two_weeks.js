/**
 * Regression: "thirty-two weeks from tonight/today/tomorrow" must schedule the
 * named offset, not the shorter token inside the phrase.
 *
 * extractWhen() tested /tonight/, then /tomorrow/, then /today/. Each token
 * sits inside the longer phrase, so on Mon Dec 7, 2026:
 *   "schedule a walk thirty-two weeks from tonight" persisted Dec 7 at 20:00
 *     instead of Jul 19 at 20:00
 *   "schedule a walk thirty-two weeks from today" persisted Dec 7 (now + 1 hour)
 *     instead of Jul 19 at 10:00
 *   "schedule a walk thirty-two weeks from tomorrow" persisted Dec 8 at 10:00
 *     instead of Jul 20 at 10:00
 * Calendar marks and that day's agenda then showed the step on the wrong
 * day. There is no edit UI. The same miss hit exposures.
 *
 * "the store thirty-two weeks from tonight" is 39 characters, so the exposure
 * title kept the whole date phrase. "the corner store thirty-two weeks from
 * tonight" is 46 characters and truncated to
 * "the corner store thirty-two weeks from t".
 *
 * On Sun Dec 6 the same phrases persisted Dec 6 / Dec 7 instead of
 * Jul 18 at 20:00, Jul 18 at 10:00, and Jul 19 at 10:00.
 *
 * Offsets:
 *   thirty-two/32 weeks from tonight  → +224 local days at 20:00
 *   thirty-two/32 weeks from today    → +224 local days at 10:00
 *   thirty-two/32 weeks from tomorrow → +225 local days at 10:00
 *
 * A refused phrase must not win: "schedule a walk tonight, not thirty-two weeks
 * from tonight" stays tonight. "I can't tonight — schedule a walk thirty-two
 * weeks from tonight" stays two hundred twenty-four nights out.
 *
 * "next week", "in thirty-two weeks", "in thirty-one weeks", and "this weekend"
 * stay unscheduled. "thirty-one weeks from …" stays on the shorter token
 * (its own draft).
 *
 * Run from repo root:
 *   node scripts/check_extract_when_thirty_two_weeks.js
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
      `\nthis.extractWhen = extractWhen;\nthis.extractActionTitle = extractActionTitle;\nthis.executeIntent = executeIntent;\nthis.STATE = STATE;\nthis.todayKey = todayKey;\nthis.firstThirtyTwoWeeksOffset = firstThirtyTwoWeeksOffset;\n`,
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
    typeof app.firstThirtyTwoWeeksOffset === "function",
    "firstThirtyTwoWeeksOffset helper must exist"
  );

  const now = atLocal(2026, 11, 7, 15, 30); // Mon Dec 7, 2026, 15:30 local
  const today = "2026-12-07";
  const tomorrow = "2026-12-08";
  const offsetFromTonight = "2027-07-19";
  const offsetFromToday = "2027-07-19";
  const offsetFromTomorrow = "2027-07-20";

  for (const text of [
    "schedule a walk thirty-two weeks from tonight",
    "plan a walk 32 weeks from tonight",
    "add a 10 minute walk for thirty-two weeks from tonight",
    "create an activation to walk thirty-two weeks from tonight",
    "Thirty-two weeks from tonight, schedule a walk",
    "schedule a walk in thirty-two weeks from tonight",
    "THIRTY-TWO WEEKS FROM TONIGHT schedule a walk"
  ]) {
    expectWhen(app, text, now, offsetFromTonight, 20);
    assert(
      app.firstThirtyTwoWeeksOffset(text)?.anchor === "tonight",
      `positive tonight phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk thirty-two weeks from today",
    "plan a walk 32 weeks from today",
    "add a 10 minute walk for thirty-two weeks from today"
  ]) {
    expectWhen(app, text, now, offsetFromToday, 10);
    assert(
      app.firstThirtyTwoWeeksOffset(text)?.anchor === "today",
      `positive today phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk thirty-two weeks from tomorrow",
    "plan a walk 32 weeks from tomorrow",
    "create an activation to walk thirty-two weeks from tomorrow"
  ]) {
    expectWhen(app, text, now, offsetFromTomorrow, 10);
    assert(
      app.firstThirtyTwoWeeksOffset(text)?.anchor === "tomorrow",
      `positive tomorrow phrase must be recognized: ${text}`
    );
  }

  const exposureTonight = app.extractWhen(
    "add an exposure to approach the store thirty-two weeks from tonight",
    now
  );
  assert(
    localKey(exposureTonight) === offsetFromTonight && localHour(exposureTonight) === 20,
    `exposure thirty-two-weeks-from-tonight must be ${offsetFromTonight} at 20:00, got ${exposureTonight}`
  );
  const exposureToday = app.extractWhen(
    "add an exposure to approach the store thirty-two weeks from today",
    now
  );
  assert(
    localKey(exposureToday) === offsetFromToday && localHour(exposureToday) === 10,
    `exposure thirty-two-weeks-from-today must be ${offsetFromToday} at 10:00, got ${exposureToday}`
  );
  const exposureTomorrow = app.extractWhen(
    "add an exposure to approach the store thirty-two weeks from tomorrow",
    now
  );
  assert(
    localKey(exposureTomorrow) === offsetFromTomorrow && localHour(exposureTomorrow) === 10,
    `exposure thirty-two-weeks-from-tomorrow must be ${offsetFromTomorrow} at 10:00, got ${exposureTomorrow}`
  );

  expectWhen(app, "schedule a walk tonight", now, today, 20);
  expectWhen(app, "schedule a walk tomorrow", now, tomorrow, 10);
  expectWhen(app, "schedule a walk today", now, today, 16);

  assert(app.extractWhen("schedule a walk next week", now) == null, "next week stays unscheduled");
  assert(
    app.extractWhen("schedule a walk in thirty-two weeks", now) == null,
    "in thirty-two weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk in thirty-one weeks", now) == null,
    "in thirty-one weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk this weekend", now) == null,
    "this weekend stays unscheduled"
  );
  assert(
    localKey(app.extractWhen("schedule a walk thirty-one weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk thirty-one weeks from tonight", now)) === 20,
    "thirty-one weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk thirty-three weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk thirty-three weeks from tonight", now)) === 20,
    "thirty-three weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 33 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 33 weeks from tonight", now)) === 20,
    "33 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk two weeks from tonight", now)) === 20,
    "two weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 132 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 132 weeks from tonight", now)) === 20,
    "132 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk thirty two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk thirty two weeks from tonight", now)) === 20,
    "spaced thirty two weeks from tonight stays on the shorter tonight token"
  );

  const refusedTonight = app.extractWhen(
    "schedule a walk tonight, not thirty-two weeks from tonight",
    now
  );
  assert(
    localKey(refusedTonight) === today && localHour(refusedTonight) === 20,
    `negated thirty-two-weeks-from-tonight must stay tonight, got ${refusedTonight}`
  );
  const refusedToday = app.extractWhen(
    "schedule a walk today, not thirty-two weeks from today",
    now
  );
  assert(
    localKey(refusedToday) === today && localHour(refusedToday) === 16,
    `negated thirty-two-weeks-from-today must stay today, got ${refusedToday}`
  );
  const refusedTomorrow = app.extractWhen(
    "schedule a walk tomorrow, not thirty-two weeks from tomorrow",
    now
  );
  assert(
    localKey(refusedTomorrow) === tomorrow && localHour(refusedTomorrow) === 10,
    `negated thirty-two-weeks-from-tomorrow must stay tomorrow, got ${refusedTomorrow}`
  );
  assert(
    app.firstThirtyTwoWeeksOffset("not thirty-two weeks from tonight") == null,
    "a leading not must not count as a request"
  );
  assert(
    app.firstThirtyTwoWeeksOffset("I can't thirty-two weeks from tonight") == null,
    "can't immediately before the phrase is a refusal"
  );
  const refusedCurly = app.extractWhen(
    "schedule a walk tonight, I can\u2019t thirty-two weeks from tonight",
    now
  );
  assert(
    localKey(refusedCurly) === today && localHour(refusedCurly) === 20,
    `curly-apostrophe can't-do must stay tonight, got ${refusedCurly}`
  );
  assert(
    app.firstThirtyTwoWeeksOffset("I can\u2019t thirty-two weeks from tonight") == null,
    "curly-apostrophe can't immediately before the phrase is a refusal"
  );
  assert(
    app.firstThirtyTwoWeeksOffset("not 32 weeks from today") == null,
    "digit refusal must not count as a request"
  );

  const cantTonight = app.extractWhen(
    "I can't tonight — schedule a walk thirty-two weeks from tonight",
    now
  );
  assert(
    localKey(cantTonight) === offsetFromTonight && localHour(cantTonight) === 20,
    `can't tonight + thirty-two weeks from tonight must be ${offsetFromTonight} at 20:00, got ${cantTonight}`
  );
  const cantToday = app.extractWhen(
    "I can't today — schedule a walk thirty-two weeks from today",
    now
  );
  assert(
    localKey(cantToday) === offsetFromToday && localHour(cantToday) === 10,
    `can't today + thirty-two weeks from today must be ${offsetFromToday} at 10:00, got ${cantToday}`
  );
  const cantTomorrow = app.extractWhen(
    "I can't tomorrow — schedule a walk thirty-two weeks from tomorrow",
    now
  );
  assert(
    localKey(cantTomorrow) === offsetFromTomorrow && localHour(cantTomorrow) === 10,
    `can't tomorrow + thirty-two weeks from tomorrow must be ${offsetFromTomorrow} at 10:00, got ${cantTomorrow}`
  );

  const onlyNegated = app.extractWhen("schedule a walk, not thirty-two weeks from tonight", now);
  assert(
    onlyNegated == null,
    `a refused thirty-two-weeks phrase with no other day must stay unscheduled, got ${onlyNegated}`
  );

  const laterPositive = app.extractWhen(
    "not thirty-two weeks from tonight. schedule a walk thirty-two weeks from tomorrow",
    now
  );
  assert(
    localKey(laterPositive) === offsetFromTomorrow && localHour(laterPositive) === 10,
    `a later positive phrase must win, got ${laterPositive}`
  );
  assert(
    app.firstThirtyTwoWeeksOffset(
      "schedule a walk thirty-two weeks from today, not thirty-two weeks from tomorrow"
    )?.anchor === "today",
    "the first positive anchor wins when a later one is refused"
  );

  const late = atLocal(2026, 11, 7, 23, 30);
  expectWhen(app, "schedule a walk thirty-two weeks from today", late, offsetFromToday, 10);
  expectWhen(app, "schedule a walk thirty-two weeks from tonight", late, offsetFromTonight, 20);

  const priorSunday = atLocal(2026, 11, 6, 15, 30);
  expectWhen(app, "schedule a walk thirty-two weeks from tonight", priorSunday, "2027-07-18", 20);
  expectWhen(app, "schedule a walk thirty-two weeks from today", priorSunday, "2027-07-18", 10);
  expectWhen(app, "schedule a walk thirty-two weeks from tomorrow", priorSunday, "2027-07-19", 10);

  const priorSaturday = atLocal(2026, 11, 5, 15, 30);
  expectWhen(app, "schedule a walk thirty-two weeks from tonight", priorSaturday, "2027-07-17", 20);
  expectWhen(app, "schedule a walk thirty-two weeks from today", priorSaturday, "2027-07-17", 10);
  expectWhen(app, "schedule a walk thirty-two weeks from tomorrow", priorSaturday, "2027-07-18", 10);

  const monthEnd = atLocal(2026, 11, 31, 21, 0); // Thu Dec 31, after 20:00
  expectWhen(app, "schedule a walk thirty-two weeks from tonight", monthEnd, "2027-08-12", 20);
  expectWhen(app, "schedule a walk thirty-two weeks from tomorrow", monthEnd, "2027-08-13", 10);
  assert(
    localKey(app.extractWhen("schedule a walk 32 weeks from today", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-09-12",
    "Jan 31 + 224 days must be Sep 12"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 32 weeks from tomorrow", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-09-13",
    "Jan 31 + 225 days must be Sep 13"
  );

  assert(
    app.extractActionTitle("schedule a walk thirty-two weeks from tonight") === "walk",
    `title must stay walk, got ${JSON.stringify(app.extractActionTitle("schedule a walk thirty-two weeks from tonight"))}`
  );
  assert(
    app.extractActionTitle("schedule a walk 32 weeks from today") === "walk",
    "digit thirty-two-weeks phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("schedule a walk thirty-two weeks from tomorrow") === "walk",
    "tomorrow phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("add an exposure to approach the store thirty-two weeks from tonight") ===
      "approach the store",
    `exposure title must keep the target and drop the thirty-two-weeks phrase, got ${JSON.stringify(
      app.extractActionTitle("add an exposure to approach the store thirty-two weeks from tonight")
    )}`
  );
  assert(
    app.extractActionTitle(
      "add an exposure to approach the corner store thirty-two weeks from tonight"
    ) === "approach the corner store",
    `longer exposure title must not keep a truncated date phrase, got ${JSON.stringify(
      app.extractActionTitle(
        "add an exposure to approach the corner store thirty-two weeks from tonight"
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
  assert(
    app.extractActionTitle("schedule a walk thirty-one weeks from tonight") ===
      "walk thirty-one weeks from tonight",
    "thirty-one weeks from tonight is a different phrase and stays in the title"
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
      "add a 10 minute walk thirty-two weeks from tonight"
    );
    assert(action && action.kind === "added_activation", "executeIntent must persist an activation");
    assert(
      localKey(action.a.scheduledFor) === offsetFromTonight,
      `persisted local day must be ${offsetFromTonight}, got ${localKey(action.a.scheduledFor)}`
    );
    assert(
      app.todayKey(new RealDate(action.a.scheduledFor)) === offsetFromTonight,
      "todayKey of scheduledFor must match the requested local day (calendar marks/agenda)"
    );
    assert(localHour(action.a.scheduledFor) === 20, "persisted hour must stay 20:00 local");
    assert(action.a.title === "walk", `persisted title must be walk, got ${JSON.stringify(action.a.title)}`);
    assert(action.a.duration === 10, `duration must stay 10, got ${action.a.duration}`);
    assert(
      app.STATE.activations.some(
        (a) => a.title === "walk" && localKey(a.scheduledFor) === offsetFromTonight
      ),
      "STATE.activations must contain the thirty-two-weeks-from-tonight walk"
    );

    const todayAction = await app.executeIntent(
      "add_activation",
      "schedule a walk thirty-two weeks from today"
    );
    assert(
      localKey(todayAction.a.scheduledFor) === offsetFromToday &&
        localHour(todayAction.a.scheduledFor) === 10 &&
        todayAction.a.title === "walk",
      `persisted today-offset walk must be ${offsetFromToday} at 10:00 titled walk, got ${todayAction.a.scheduledFor} ${todayAction.a.title}`
    );

    const tomorrowAction = await app.executeIntent(
      "add_activation",
      "schedule a walk thirty-two weeks from tomorrow"
    );
    assert(
      localKey(tomorrowAction.a.scheduledFor) === offsetFromTomorrow &&
        localHour(tomorrowAction.a.scheduledFor) === 10 &&
        tomorrowAction.a.title === "walk",
      `persisted tomorrow-offset walk must be ${offsetFromTomorrow} at 10:00 titled walk, got ${tomorrowAction.a.scheduledFor} ${tomorrowAction.a.title}`
    );

    const exposure = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the store thirty-two weeks from today"
    );
    assert(exposure && exposure.kind === "added_exposure", "exposure create must persist");
    assert(
      localKey(exposure.a.scheduledFor) === offsetFromToday &&
        localHour(exposure.a.scheduledFor) === 10,
      `persisted exposure must be ${offsetFromToday} at 10:00, got ${exposure.a.scheduledFor}`
    );
    assert(
      exposure.a.title === "approach the store",
      `exposure title must drop the phrase, got ${JSON.stringify(exposure.a.title)}`
    );
    assert(exposure.a.modality === "ivex", "exposure modality must stay ivex");

    const corner = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the corner store thirty-two weeks from tonight"
    );
    assert(
      corner.a.title === "approach the corner store" &&
        localKey(corner.a.scheduledFor) === offsetFromTonight &&
        localHour(corner.a.scheduledFor) === 20,
      `corner-store exposure must be titled without a truncated date and land on ${offsetFromTonight} at 20:00, got ${JSON.stringify(corner.a.title)} ${corner.a.scheduledFor}`
    );
  } finally {
    app.Date = RealDate;
  }

  const bundle = fs.readFileSync(path.join(ROOT, "dist", "BreakFree.html"), "utf8");
  assert(
    bundle.includes("function firstThirtyTwoWeeksOffset"),
    "dist/BreakFree.html must include the thirty-two-weeks-from-anchor guard"
  );

  console.log("OK extractWhen thirty-two-weeks-from-anchor checks passed");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
