import { describe, expect, test } from "bun:test";
import { numberLabel, translateDocument, translateRecord } from "../src/web/pages/penelope/translate";
import type { PenelopeDoc, PenelopeElement, PenelopeQuestion } from "../src/shared/types";

// Made-up documents shaped like the Penelope reader's output (server/penelope_parse.go).
const q = (id: number, name: string, question: Partial<PenelopeQuestion>): PenelopeElement => ({
  id, kind: "question", name, question: { type: "Text", format: "Short Text", answer: "Optional", ...question },
});
const doc = (body: PenelopeElement[], more: Partial<PenelopeDoc> = {}): PenelopeDoc => ({
  id: 1, revisionId: 2, title: "Intake", shortTitle: "", description: "", class: "Form", revisionState: "", completedFor: "Individual",
  clientFacing: false, usesPages: false, body, subDocs: [], signatures: [], signatureHeader: "", signatureFooter: "", conditions: [], stages: [],
  scores: [], lists: {}, problems: [], readAt: "", ...more,
});
const labels = (rows: { label: string }[][]) => rows.map((r) => r.map((f) => f.label));

describe("translateDocument", () => {
  test("sections, titles, side by side panels and question types", () => {
    const t = translateDocument(
      doc(
        [
          { id: 10, kind: "group", name: "Header", title: "Welcome", children: [q(11, "Program", { type: "List", format: "Radio List (single)", answer: "Required", listId: 5 })] },
          {
            id: 20, kind: "section", name: "A", children: [
              { id: 21, kind: "group", name: "1", title: "Home", float: true, width: 50, children: [q(22, "Phone", { answer: "Required", help: "With area code" }), q(23, "Years here", { type: "Number", format: "##0" })] },
              { id: 24, kind: "group", name: "2", title: "Work", float: true, width: 50, children: [q(25, "Phone", {}), q(26, "Salary", { type: "Number", format: "Currency ($#,###)" })] },
              q(27, "Citizen?", { type: "Yes/No", format: "Yes/No Radio", answer: "Required with N/A", default: "t" }),
              q(28, "Notes", { type: "Text", format: "Rich Text", commentType: "Short Text" }),
              q(29, "Born", { type: "Date", format: "Date input", noFutureDates: true }),
              q(30, "Surname", { type: "Data Field", format: "Data Element", dataSource: "Individual", dataField: "Last Name" }),
            ],
          },
        ],
        { lists: { "5": { id: 5, name: "Programs", shared: false, scored: false, columns: 1, values: [{ name: "Adoption" }, { name: "Foster", default: true }] } } },
      ),
    );
    expect(t.designs).toHaveLength(1);
    const d = t.designs[0]!.design;
    expect(d.tier2).toBe(true);
    expect(d.parentId).toBe(0);
    expect(d.sections.map((s) => s.name)).toEqual(["Welcome", "A"]);
    const program = d.sections[0]!.rows[0]![0]!;
    expect([program.type, program.required, program.options, program.props.default_value]).toEqual([24, true, ["Adoption", "Foster"], "Foster"]);

    const a = d.sections[1]!;
    // The two floated groups are columns: their titles, then their questions, side by side.
    expect(labels(a.rows.slice(0, 3))).toEqual([["<h4>Home</h4>", "<h4>Work</h4>"], ["Phone", "Phone (2)"], ["Years here", "Salary"]]);
    expect(a.rows[1]![0]!.settings.tooltip).toBe("With area code");
    expect(a.rows[2]!.map((f) => f.type)).toEqual([2, 14]);
    const citizen = a.rows[3]![0]!;
    expect([citizen.type, citizen.options, citizen.props.default_value, citizen.required]).toEqual([24, ["Yes", "No", "N/A"], "Yes", true]);
    expect(a.rows[4]![0]!.type).toBe(4);
    expect([a.rows[5]![0]!.type, a.rows[5]![0]!.label]).toEqual([1, "Notes: comment"]);
    expect(a.rows[6]![0]!.props.latest_allowed).toBe("today");
    expect(a.rows).toHaveLength(7); // The data field isn't a field.
    expect(t.fieldMap["22"]).toBe(a.rows[1]![0]!.guid);
    expect(t.notes.some((n) => n.includes("Surname (Individual: Last Name)"))).toBe(true);
    expect(t.notes[0]).toContain("Tier 2 form under the person's form");
    expect(t.readiness).toBe("check");
  });

  test("display radio groups, scored lists and scores", () => {
    const yesNo = { id: 7, name: "Yes/No", shared: true, scored: true, columns: 1, values: [{ name: "Yes", score: "1.00" }, { name: "No", score: "0.00" }] };
    const t = translateDocument(
      doc(
        [
          {
            id: 1, kind: "group", name: "ACE", displayRadio: true, children: [
              q(2, "Hit?", { type: "List", format: "Radio List (single)", answer: "Required", listId: 7, scores: [{ domainId: 9, score: "ACE Score", operator: "Multiply", weight: "1.000000" }] }),
              q(3, "Yelled?", { type: "List", format: "Radio List (single)", answer: "Required", listId: 7, scores: [{ domainId: 9, score: "ACE Score", operator: "Multiply", weight: "1.000000" }] }),
            ],
          },
          q(4, "Mood", { type: "List", format: "Drop down (single)", listId: 7, scores: [{ domainId: 10, score: "Mood", operator: "Multiply", weight: "2.000000" }] }),
        ],
        { lists: { "7": yesNo }, scores: [{ domainId: 9, name: "ACE Score", facts: { Calculation: "Sum", Threshold: "" } }, { domainId: 10, name: "Mood", facts: { Calculation: "Average" } }] },
      ),
    );
    const d = t.designs[0]!.design;
    const fields = d.sections.flatMap((s) => s.rows.flat());
    const hit = fields.find((f) => f.label === "Hit?")!;
    expect([hit.type, hit.options]).toEqual([62, ["Yes|1", "No|0"]]);
    const mood = fields.find((f) => f.label === "Mood")!;
    expect([mood.type, mood.options]).toEqual([76, ["Yes|1", "No|0"]]);
    const scores = d.sections.find((s) => s.name === "Scores")!;
    const ace = scores.rows.flat().find((f) => f.label === "ACE Score")!;
    expect(ace.type).toBe(45);
    expect(ace.props).toMatchObject({ calc_field_0: hit.guid, calc_field_1: fields.find((f) => f.label === "Yelled?")!.guid });
    expect(t.notes.some((n) => n.includes("Mood has weights"))).toBe(true);
    expect(t.notes.some((n) => n.includes("Mood is average"))).toBe(true);
  });

  test("composites, sub-documents, signatures, stages and conditions", () => {
    const t = translateDocument(
      doc(
        [
          q(1, "Show visits?", { type: "Yes/No", format: "Yes/No Radio", answer: "Required" }),
          { id: 2, kind: "composite", name: "Visits", title: "Visits", useAbbrev: true, children: [q(3, "Where did it happen?", { key: true, abbrev: "Where" }), q(4, "When", { type: "Date", format: "Date input" })] },
        ],
        {
          subDocs: [
            { partId: 5, revisionId: 6, title: "Follow Up", looped: true, required: false, body: [q(7, "Outcome", {})] },
            { partId: 8, revisionId: 9, title: "Extra", looped: false, required: true, body: [q(10, "More", {})] },
          ],
          signatures: [
            { type: "Individual", text: "Client", nameFormat: "", location: "Row 1 on the left side", row: 1, right: false },
            { type: "User", text: "Worker", nameFormat: "", location: "Row 1 on the right side", row: 1, right: true },
          ],
          stages: [{ name: 'Initial Stage of "Intake"', rules: [] }, { name: 'Close Stage of "Intake"', rules: ["Show visits? [Question] will only be shown for this stage"] }],
          conditions: [{ id: 1, name: "c", question: "Show visits?", rule: "Any criteria is met", criteria: ["Response is Equals No"], actions: ["Hide Visits [Composite Question]"] }],
        },
      ),
    );
    expect(t.designs.map((d) => [d.role, d.name])).toEqual([
      ["main", "Intake"],
      ["composite", "Intake – Visits"],
      ["subdoc", "Intake – Follow Up"],
    ]);
    const comp = t.designs[1]!.design;
    expect(comp.tier2).toBe(true);
    expect(labels(comp.sections[0]!.rows)).toEqual([["Where", "When"]]);
    expect(comp.sections[0]!.rows[0]![0]!.required).toBe(true);

    const main = t.designs[0]!.design;
    expect(main.sections.map((s) => s.name)).toEqual(["Stage", "Intake", "Extra", "Signatures"]);
    expect(main.sections[0]!.rows[0]![0]!.options).toEqual(["Initial Stage", "Close Stage"]);
    expect(labels(main.sections[3]!.rows)).toEqual([["Client", "Date", "Worker", "Date (2)"]]);
    expect(main.sections[3]!.rows[0]!.map((f) => f.type)).toEqual([61, 17, 61, 17]);
    expect(main.formProps?.form_logic_enabled).toBe(1);
    expect(t.notes).toContain('Form logic to add: when "Show visits?" is "No", hide "Visits".');
  });

  test("letters, unreadable lists and services", () => {
    expect(translateDocument(doc([], { class: "Letter" })).readiness).toBe("skip");
    const t = translateDocument(doc([q(1, "Program", { type: "List", format: "Drop down (single)", listId: 3, listName: "Programs" }), q(2, "Site", { type: "Site", format: "Drop down (single)" })]));
    expect(t.readiness).toBe("work");
    expect(t.notes[0]).toContain("couldn't be read");
  });

  test("numbering", () => {
    expect([numberLabel("1. 2. 3.", 3), numberLabel("(a) (b) (c)", 2), numberLabel("A) B) C)", 28), numberLabel("1 2 3", 4)]).toEqual(["3.", "(b)", "AB)", "4"]);
  });
});

describe("translateRecord", () => {
  const fields = [
    ["Age As Of Document Date", "Profile"], ["Client ID", "Profile"], ["Date of Birth", "Profile"], ["First Name", "Profile"], ["Gender", "Profile"],
    ["Last Name", "Profile"], ["Speaks English", "Profile"], ["Address Line 1", "Main Address"], ["City", "Main Address"], ["Zip Code", "Main Address"],
    ["Employer Name", "Employment"], ["URL", "Employment"], ["City", "Employment"], ["Name", "Site"], ["Age", "Special"],
    ["Individual Date 2", "User Defined"], ["CHECKBOX B", "User Defined"], ["Individual Drop-Down 7", "User Defined"], ["Individual Memo 1", "User Defined"],
  ].map(([name, group], i) => ({ key: `k${i}`, name: name!, group: group! }));
  const t = translateRecord({ name: "Individual", fields });

  test("a Tier 1 Person form, named by its Name field", () => {
    expect(t.design.name).toBe("Person");
    expect(t.design.tier2).toBe(false);
    expect(t.design.parentId).toBe(0);
    expect(t.design.sections.map((s) => s.name)).toEqual(["Profile", "Address", "Employment", "More Information"]);
    const profile = t.design.sections[0]!.rows.flat();
    expect(profile.map((f) => [f.label, f.type])).toEqual([["Name", 5], ["Date of Birth", 17], ["Gender", 1], ["Speaks English?", 24], ["Client ID", 1]]);
    expect(profile[0]!.required && profile[0]!.duplicate && profile[1]!.duplicate).toBe(true);
    expect(t.design.formProps?.record_name_field_guid).toBe(profile[0]!.guid);
  });

  test("addresses, the agency's fields, and what's left out", () => {
    const [, address, work, more] = t.design.sections;
    expect(address!.rows.flat().map((f) => [f.label, f.type])).toEqual([["Address", 6]]);
    expect(work!.rows.flat().map((f) => [f.label, f.type])).toEqual([["Employer Name", 1], ["Employer Website", 7], ["Work Address", 6]]);
    expect(more!.rows.flat().map((f) => f.type)).toEqual([17, 26, 1, 4]);
    // Each Penelope field points at the Apricot field it became: the name parts and address lines at one field.
    expect(t.fieldMap.k3).toBe(t.fieldMap.k5);
    expect(t.fieldMap.k7).toBe(address!.rows[0]![0]!.guid);
    expect(t.fieldMap.k0).toBeUndefined();
    expect(t.notes.some((n) => n.includes("Gender, Individual Drop-Down 7"))).toBe(true);
    expect(t.notes.some((n) => n.includes("Site isn't a field"))).toBe(true);
    expect(t.notes.some((n) => /Age As Of Document Date, Age/.test(n))).toBe(true);
  });
});
