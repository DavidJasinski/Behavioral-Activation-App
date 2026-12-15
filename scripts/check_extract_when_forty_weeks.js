/**
 * Regression: "forty weeks from tonight/today/tomorrow" must schedule the
 * named offset, not the shorter token inside the phrase.
 *
 * extractWhen() tested /tonight/, then /tomorrow/, then /today/. Each token
 * sits inside the longer phrase, so on Tue Dec 15, 2026:
 *   "schedule a walk forty weeks from tonight" persisted Dec 15 at 20:00
 *     instead of Sep 21 at 20:00
 *   "schedule a walk forty weeks from today" persisted Dec 15 (now + 1 hour)
 *     instead of Sep 21 at 10:00
 *   "schedule a walk forty weeks from tomorrow" persisted Dec 16 at 10:00
 *     instead of Sep 22 at 10:00
 * Calendar marks and that day's agenda then showed the step on the wrong
 * day. There is no edit UI. The same miss hit exposures.
 *
 * "the store forty weeks from tonight" is 34 characters, so the tail is
 * kept whole ("approach the store forty weeks from tonight").
 * "the corner store forty weeks from tonight" is 41 characters and the
 * 40-character tail truncated to "the corner store forty weeks from tonigh".
 *
 * On Mon Dec 14 the same phrases persisted Dec 14 / Dec 15 instead of
 * Sep 20 at 20:00, Sep 20 at 10:00, and Sep 21 at 10:00.
 *
 * Offsets:
 *   forty/40 weeks from tonight  → +280 local days at 20:00
 *   forty/40 weeks from today    → +280 local days at 10:00
 *   forty/40 weeks from tomorrow → +281 local days at 10:00
 *
 * A refused phrase must not win: "schedule a walk tonight, not forty weeks
 * from tonight" stays tonight. "I can't tonight — schedule a walk forty
 * weeks from tonight" stays two hundred eighty nights out.
 *
 * "next week", "in forty weeks", "in thirty-nine weeks", and "this weekend"
 * stay unscheduled. "thirty-nine weeks from …" stays on the shorter token
 * (its own draft).
 *
 * Run from repo root:
 *   node scripts/check_extract_when_forty_weeks.js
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
      `\nthis.extractWhen = extractWhen;\nthis.extractActionTitle = extractActionTitle;\nthis.executeIntent = executeIntent;\nthis.STATE = STATE;\nthis.todayKey = todayKey;\nthis.firstFortyWeeksOffset = firstFortyWeeksOffset;\n`,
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
    typeof app.firstFortyWeeksOffset === "function",
    "firstFortyWeeksOffset helper must exist"
  );

  const now = atLocal(2026, 11, 15, 15, 30); // Tue Dec 15, 2026, 15:30 local
  const today = "2026-12-15";
  const tomorrow = "2026-12-16";
  const offsetFromTonight = "2027-09-21";
  const offsetFromToday = "2027-09-21";
  const offsetFromTomorrow = "2027-09-22";

  for (const text of [
    "schedule a walk forty weeks from tonight",
    "plan a walk 40 weeks from tonight",
    "add a 10 minute walk for forty weeks from tonight",
    "create an activation to walk forty weeks from tonight",
    "Forty weeks from tonight, schedule a walk",
    "schedule a walk in forty weeks from tonight",
    "FORTY WEEKS FROM TONIGHT schedule a walk"
  ]) {
    expectWhen(app, text, now, offsetFromTonight, 20);
    assert(
      app.firstFortyWeeksOffset(text)?.anchor === "tonight",
      `positive tonight phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk forty weeks from today",
    "plan a walk 40 weeks from today",
    "add a 10 minute walk for forty weeks from today"
  ]) {
    expectWhen(app, text, now, offsetFromToday, 10);
    assert(
      app.firstFortyWeeksOffset(text)?.anchor === "today",
      `positive today phrase must be recognized: ${text}`
    );
  }

  for (const text of [
    "schedule a walk forty weeks from tomorrow",
    "plan a walk 40 weeks from tomorrow",
    "create an activation to walk forty weeks from tomorrow"
  ]) {
    expectWhen(app, text, now, offsetFromTomorrow, 10);
    assert(
      app.firstFortyWeeksOffset(text)?.anchor === "tomorrow",
      `positive tomorrow phrase must be recognized: ${text}`
    );
  }

  const exposureTonight = app.extractWhen(
    "add an exposure to approach the store forty weeks from tonight",
    now
  );
  assert(
    localKey(exposureTonight) === offsetFromTonight && localHour(exposureTonight) === 20,
    `exposure forty-weeks-from-tonight must be ${offsetFromTonight} at 20:00, got ${exposureTonight}`
  );
  const exposureToday = app.extractWhen(
    "add an exposure to approach the store forty weeks from today",
    now
  );
  assert(
    localKey(exposureToday) === offsetFromToday && localHour(exposureToday) === 10,
    `exposure forty-weeks-from-today must be ${offsetFromToday} at 10:00, got ${exposureToday}`
  );
  const exposureTomorrow = app.extractWhen(
    "add an exposure to approach the store forty weeks from tomorrow",
    now
  );
  assert(
    localKey(exposureTomorrow) === offsetFromTomorrow && localHour(exposureTomorrow) === 10,
    `exposure forty-weeks-from-tomorrow must be ${offsetFromTomorrow} at 10:00, got ${exposureTomorrow}`
  );

  expectWhen(app, "schedule a walk tonight", now, today, 20);
  expectWhen(app, "schedule a walk tomorrow", now, tomorrow, 10);
  expectWhen(app, "schedule a walk today", now, today, 16);

  assert(app.extractWhen("schedule a walk next week", now) == null, "next week stays unscheduled");
  assert(
    app.extractWhen("schedule a walk in forty weeks", now) == null,
    "in forty weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk in thirty-nine weeks", now) == null,
    "in thirty-nine weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk in forty-one weeks", now) == null,
    "in forty-one weeks stays unscheduled"
  );
  assert(
    app.extractWhen("schedule a walk this weekend", now) == null,
    "this weekend stays unscheduled"
  );
  assert(
    localKey(app.extractWhen("schedule a walk thirty-nine weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk thirty-nine weeks from tonight", now)) === 20,
    "thirty-nine weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 39 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 39 weeks from tonight", now)) === 20,
    "39 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk forty-one weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk forty-one weeks from tonight", now)) === 20,
    "forty-one weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 41 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 41 weeks from tonight", now)) === 20,
    "41 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk two weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk two weeks from tonight", now)) === 20,
    "two weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 140 weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk 140 weeks from tonight", now)) === 20,
    "140 weeks from tonight stays on the shorter tonight token"
  );
  assert(
    localKey(app.extractWhen("schedule a walk forty one weeks from tonight", now)) === today &&
      localHour(app.extractWhen("schedule a walk forty one weeks from tonight", now)) === 20,
    "spaced forty one weeks from tonight stays on the shorter tonight token"
  );

  const refusedTonight = app.extractWhen(
    "schedule a walk tonight, not forty weeks from tonight",
    now
  );
  assert(
    localKey(refusedTonight) === today && localHour(refusedTonight) === 20,
    `negated forty-weeks phrase must not steal tonight, got ${refusedTonight}`
  );
  const refusedToday = app.extractWhen(
    "schedule a walk today, not forty weeks from today",
    now
  );
  assert(
    localKey(refusedToday) === today && localHour(refusedToday) === 16,
    `negated forty-weeks phrase must not steal today, got ${refusedToday}`
  );
  const refusedTomorrow = app.extractWhen(
    "schedule a walk tomorrow, not forty weeks from tomorrow",
    now
  );
  assert(
    localKey(refusedTomorrow) === tomorrow && localHour(refusedTomorrow) === 10,
    `negated forty-weeks phrase must not steal tomorrow, got ${refusedTomorrow}`
  );

  const refusedCurly = app.extractWhen(
    "schedule a walk tonight, I can\u2019t forty weeks from tonight",
    now
  );
  assert(
    localKey(refusedCurly) === today && localHour(refusedCurly) === 20,
    `curly-apostrophe can't-do must stay tonight, got ${refusedCurly}`
  );
  assert(
    app.firstFortyWeeksOffset("I can\u2019t forty weeks from tonight") == null,
    "curly-apostrophe can't immediately before the phrase is a refusal"
  );
  assert(
    app.firstFortyWeeksOffset("not 40 weeks from today") == null,
    "digit refusal must not count as a request"
  );

  const cantTonight = app.extractWhen(
    "I can't tonight — schedule a walk forty weeks from tonight",
    now
  );
  assert(
    localKey(cantTonight) === offsetFromTonight && localHour(cantTonight) === 20,
    `can't tonight + forty weeks from tonight must be ${offsetFromTonight} at 20:00, got ${cantTonight}`
  );
  const cantToday = app.extractWhen(
    "I can't today — schedule a walk forty weeks from today",
    now
  );
  assert(
    localKey(cantToday) === offsetFromToday && localHour(cantToday) === 10,
    `can't today + forty weeks from today must be ${offsetFromToday} at 10:00, got ${cantToday}`
  );
  const cantTomorrow = app.extractWhen(
    "I can't tomorrow — schedule a walk forty weeks from tomorrow",
    now
  );
  assert(
    localKey(cantTomorrow) === offsetFromTomorrow && localHour(cantTomorrow) === 10,
    `can't tomorrow + forty weeks from tomorrow must be ${offsetFromTomorrow} at 10:00, got ${cantTomorrow}`
  );

  const onlyNegated = app.extractWhen("schedule a walk, not forty weeks from tonight", now);
  assert(
    onlyNegated == null,
    `a refused forty-weeks phrase with no other day must stay unscheduled, got ${onlyNegated}`
  );

  const laterPositive = app.extractWhen(
    "not forty weeks from tonight. schedule a walk forty weeks from tomorrow",
    now
  );
  assert(
    localKey(laterPositive) === offsetFromTomorrow && localHour(laterPositive) === 10,
    `a later positive phrase must win, got ${laterPositive}`
  );
  assert(
    app.firstFortyWeeksOffset(
      "schedule a walk forty weeks from today, not forty weeks from tomorrow"
    )?.anchor === "today",
    "the first positive anchor wins when a later one is refused"
  );

  const late = atLocal(2026, 11, 15, 23, 30);
  expectWhen(app, "schedule a walk forty weeks from today", late, offsetFromToday, 10);
  expectWhen(app, "schedule a walk forty weeks from tonight", late, offsetFromTonight, 20);

  const priorMonday = atLocal(2026, 11, 14, 15, 30);
  expectWhen(app, "schedule a walk forty weeks from tonight", priorMonday, "2027-09-20", 20);
  expectWhen(app, "schedule a walk forty weeks from today", priorMonday, "2027-09-20", 10);
  expectWhen(app, "schedule a walk forty weeks from tomorrow", priorMonday, "2027-09-21", 10);

  const priorSunday = atLocal(2026, 11, 13, 15, 30);
  expectWhen(app, "schedule a walk forty weeks from tonight", priorSunday, "2027-09-19", 20);
  expectWhen(app, "schedule a walk forty weeks from today", priorSunday, "2027-09-19", 10);
  expectWhen(app, "schedule a walk forty weeks from tomorrow", priorSunday, "2027-09-20", 10);

  const monthEnd = atLocal(2026, 11, 31, 21, 0); // Thu Dec 31, after 20:00
  expectWhen(app, "schedule a walk forty weeks from tonight", monthEnd, "2027-10-07", 20);
  expectWhen(app, "schedule a walk forty weeks from tomorrow", monthEnd, "2027-10-08", 10);
  assert(
    localKey(app.extractWhen("schedule a walk 40 weeks from today", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-11-07",
    "Jan 31 + 280 days must be Nov 7"
  );
  assert(
    localKey(app.extractWhen("schedule a walk 40 weeks from tomorrow", atLocal(2027, 0, 31, 8, 0))) ===
      "2027-11-08",
    "Jan 31 + 281 days must be Nov 8"
  );

  assert(
    app.extractActionTitle("schedule a walk forty weeks from tonight") === "walk",
    `title must stay walk, got ${JSON.stringify(app.extractActionTitle("schedule a walk forty weeks from tonight"))}`
  );
  assert(
    app.extractActionTitle("schedule a walk 40 weeks from today") === "walk",
    "digit forty-weeks phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("schedule a walk forty weeks from tomorrow") === "walk",
    "tomorrow phrase must drop out of the title"
  );
  assert(
    app.extractActionTitle("add an exposure to approach the store forty weeks from tonight") ===
      "approach the store",
    `exposure title must keep the target and drop the forty-weeks phrase, got ${JSON.stringify(
      app.extractActionTitle("add an exposure to approach the store forty weeks from tonight")
    )}`
  );
  assert(
    app.extractActionTitle(
      "add an exposure to approach the corner store forty weeks from tonight"
    ) === "approach the corner store",
    `longer exposure title must not keep a truncated date phrase, got ${JSON.stringify(
      app.extractActionTitle(
        "add an exposure to approach the corner store forty weeks from tonight"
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
    app.extractActionTitle("schedule a walk thirty-nine weeks from tonight") ===
      "walk thirty-nine weeks from tonight",
    "thirty-nine weeks from tonight is a different phrase and stays in the title"
  );
  assert(
    app.extractActionTitle("schedule a walk forty-one weeks from tonight") ===
      "walk forty-one weeks from tonight",
    "forty-one weeks from tonight is a different phrase and stays in the title"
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
      "add a 10 minute walk forty weeks from tonight"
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
      "STATE.activations must contain the forty-weeks-from-tonight walk"
    );

    const todayAction = await app.executeIntent(
      "add_activation",
      "schedule a walk forty weeks from today"
    );
    assert(
      localKey(todayAction.a.scheduledFor) === offsetFromToday &&
        localHour(todayAction.a.scheduledFor) === 10 &&
        todayAction.a.title === "walk",
      `persisted today-offset walk must be ${offsetFromToday} at 10:00 titled walk, got ${todayAction.a.scheduledFor} ${todayAction.a.title}`
    );

    const tomorrowAction = await app.executeIntent(
      "add_activation",
      "schedule a walk forty weeks from tomorrow"
    );
    assert(
      localKey(tomorrowAction.a.scheduledFor) === offsetFromTomorrow &&
        localHour(tomorrowAction.a.scheduledFor) === 10 &&
        tomorrowAction.a.title === "walk",
      `persisted tomorrow-offset walk must be ${offsetFromTomorrow} at 10:00 titled walk, got ${tomorrowAction.a.scheduledFor} ${tomorrowAction.a.title}`
    );

    const exposure = await app.executeIntent(
      "add_exposure",
      "add an exposure to approach the store forty weeks from today"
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
      "add an exposure to approach the corner store forty weeks from tonight"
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
    bundle.includes("function firstFortyWeeksOffset"),
    "dist/BreakFree.html must include the forty-weeks-from-anchor guard"
  );

  console.log("OK extractWhen forty-weeks-from-anchor checks passed");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
