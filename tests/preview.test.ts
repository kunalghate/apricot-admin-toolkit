import { describe, expect, test } from "bun:test";
import { compile } from "../src/formkit/compile";
import { calculate, conditionHolds, effects, logicHolds, saveProblems, startAnswers, type Answers } from "../src/formkit/preview";
import type { Design } from "../src/web/pages/alpha/layout";

const TODAY = new Date(2026, 11, 21); // a Monday

function design(form: object): Design {
  let n = 0;
  const c = compile({ forms: [{ name: "Intake", sections: [], ...form }] }, { newGuid: () => `g${n++}` });
  const d = c.forms[0]?.design;
  if (!d) throw new Error(JSON.stringify(c.problems));
  return d;
}
const guid = (d: Design, label: string) => d.sections.flatMap((s) => s.rows.flat()).find((f) => f.label === label)!.guid;
const run = (d: Design, answers: Answers) => effects(d, answers, calculate(d.sections, answers), TODAY);

const intake = design({
  sections: [
    {
      name: "Main",
      rows: [
        [{ label: "Name", type: "Name", required: true }, { label: "Veteran", type: "Radio Button", options: ["Yes", "No"] }],
        [{ label: "Branch", type: "Dropdown", options: ["Army", "Navy"] }, { label: "Household Size", type: "Numeric" }],
        [{ label: "Needs", type: "Checkbox", options: ["Food", "Housing", "Jobs"] }, { label: "Discharge", type: "Text" }],
      ],
    },
    { name: "Follow-up", rows: [[{ label: "Next visit", type: "Date" }]] },
  ],
  rules: [
    { name: "Veterans", when: [{ field: "Veteran", op: "equals", value: "Yes" }], then: [{ action: "show", field: "Branch" }] },
    {
      name: "Navy or big",
      when: [{ field: "Branch", op: "equals", value: "Navy" }, { field: "Household Size", op: "at least", value: 6 }],
      match: "any",
      then: [{ action: "require", field: "Discharge" }, { action: "show", section: "Follow-up" }],
    },
    { name: "Housing", when: [{ field: "Needs", op: "any of", value: ["Housing"] }], then: [{ action: "highlight", field: "Discharge" }, { action: "lock", field: "Household Size" }] },
  ],
});

describe("form logic in the preview", () => {
  test("what a rule shows starts hidden", () => {
    const fx = run(intake, {});
    expect(fx.hidden.has(guid(intake, "Branch"))).toBe(true);
    expect(fx.hidden.has(intake.sections[1]!.id)).toBe(true);
    expect(fx.required.has(guid(intake, "Discharge"))).toBe(false);
  });

  test("picking the answer shows the field", () => {
    const fx = run(intake, { [guid(intake, "Veteran")]: "Yes" });
    expect(fx.hidden.has(guid(intake, "Branch"))).toBe(false);
    expect(run(intake, { [guid(intake, "Veteran")]: "No" }).hidden.has(guid(intake, "Branch"))).toBe(true);
  });

  test("any of two conditions requires a field and shows a section", () => {
    for (const answers of [{ [guid(intake, "Branch")]: "Navy" }, { [guid(intake, "Household Size")]: "6" }]) {
      const fx = run(intake, answers);
      expect(fx.required.has(guid(intake, "Discharge"))).toBe(true);
      expect(fx.hidden.has(intake.sections[1]!.id)).toBe(false);
    }
    expect(run(intake, { [guid(intake, "Household Size")]: "5" }).required.has(guid(intake, "Discharge"))).toBe(false);
  });

  test("a ticked checkbox highlights and locks", () => {
    const fx = run(intake, { [guid(intake, "Needs")]: ["Food", "Housing"] });
    expect(fx.highlighted.has(guid(intake, "Discharge"))).toBe(true);
    expect(fx.locked.has(guid(intake, "Household Size"))).toBe(true);
    expect(run(intake, { [guid(intake, "Needs")]: ["Food"] }).highlighted.size).toBe(0);
  });

  test("saving needs the required fields that are on the screen", () => {
    const name = guid(intake, "Name"), discharge = guid(intake, "Discharge");
    let answers: Answers = { [name]: { first: "Ada" }, [guid(intake, "Branch")]: "Navy" };
    let fx = run(intake, answers);
    expect(Object.keys(saveProblems(intake, answers, fx)).sort()).toEqual([discharge, name].sort());
    answers = { ...answers, [name]: { first: "Ada", last: "Lovelace" }, [discharge]: "Honorable" };
    fx = run(intake, answers);
    expect(saveProblems(intake, answers, fx)).toEqual({});
  });
});

describe("conditions", () => {
  const d = design({
    sections: [{ name: "Main", rows: [[{ label: "When", type: "Date" }, { label: "Score", type: "Masked Dropdown", options: ["Low|1", "High|3"] }, { label: "Note", type: "Text" }]] }],
  });
  const f = (label: string) => d.sections[0]!.rows[0]!.find((x) => x.label === label)!;

  test("dates", () => {
    const when = f("When");
    expect(conditionHolds({ field: when.guid, op: "today" }, when, "2026-12-21", undefined, TODAY)).toBe(true);
    expect(conditionHolds({ field: when.guid, op: "thisweek" }, when, "2026-12-26", undefined, TODAY)).toBe(true);
    expect(conditionHolds({ field: when.guid, op: "thisweek" }, when, "2026-12-27", undefined, TODAY)).toBe(false);
    expect(conditionHolds({ field: when.guid, op: "last", value: "30" }, when, "2026-11-25", undefined, TODAY)).toBe(true);
    expect(conditionHolds({ field: when.guid, op: "last", value: "30" }, when, "2026-11-20", undefined, TODAY)).toBe(false);
    expect(conditionHolds({ field: when.guid, op: "next", value: "7" }, when, "2026-12-28", undefined, TODAY)).toBe(true);
  });

  test("masked choices by stored value, text without case, not and empty", () => {
    const score = f("Score"), note = f("Note");
    expect(conditionHolds({ field: score.guid, op: ">", value: "2" }, score, "3", undefined, TODAY)).toBe(true);
    expect(conditionHolds({ field: score.guid, op: "in", value: "1|3" }, score, "1", undefined, TODAY)).toBe(true);
    expect(conditionHolds({ field: note.guid, op: "contains", value: "ARMY" }, note, "US Army", undefined, TODAY)).toBe(true);
    expect(conditionHolds({ field: note.guid, op: "empty", not: true }, note, "", undefined, TODAY)).toBe(false);
    expect(conditionHolds({ field: note.guid, op: "=", value: "x", not: true }, note, "", undefined, TODAY)).toBe(true);
  });

  test("condition logic", () => {
    expect(logicHolds("1 and (2 or 3)", [true, false, true])).toBe(true);
    expect(logicHolds("1 and (2 or 3)", [true, false, false])).toBe(false);
    expect(logicHolds("1 or 2 and 3", [true, false, false])).toBe(true);
    expect(logicHolds("", [true, true])).toBe(true);
    expect(logicHolds("1 and (", [true, false])).toBe(false);
  });
});

describe("answers and calculations", () => {
  test("defaults, today and calculations", () => {
    const d = design({
      sections: [
        {
          name: "Main",
          rows: [
            [{ label: "Start", type: "Date", settings: { default_date: 1 } }, { label: "Adults", type: "Numeric", default: 2 }, { label: "Children", type: "Numeric" }],
            [{ label: "Household", type: "Calculation (+) Add", inputs: ["Adults", "Children"] }, { label: "Days in", type: "Calculation Date Difference", inputs: ["Start", "End"] }, { label: "End", type: "Date" }],
          ],
        },
      ],
      rules: [{ name: "Big", when: [{ field: "Household", op: "greater than", value: 4 }], then: [{ action: "show", field: "End" }] }],
    });
    const a = startAnswers(d, TODAY);
    expect(a[guid(d, "Start")]).toBe("2026-12-21");
    expect(a[guid(d, "Adults")]).toBe("2");
    let answers: Answers = { ...a, [guid(d, "Children")]: "3", [guid(d, "End")]: "2027-01-04" };
    const calcs = calculate(d.sections, answers);
    expect(calcs[guid(d, "Household")]).toBe("5");
    expect(calcs[guid(d, "Days in")]).toBe("14");
    expect(effects(d, answers, calcs, TODAY).hidden.has(guid(d, "End"))).toBe(false);
    answers = { ...answers, [guid(d, "Children")]: "1" };
    expect(run(d, answers).hidden.has(guid(d, "End"))).toBe(true);
  });
});

test("an empty number passes no size test, its opposite included", () => {
  const f = intake.sections[0]!.rows[1]![1]!;
  expect(conditionHolds({ field: f.guid, op: "<", not: true, value: "6" }, f, "", undefined, TODAY)).toBe(false);
  expect(conditionHolds({ field: f.guid, op: "between", not: true, value: "1|3" }, f, undefined, undefined, TODAY)).toBe(false);
});
