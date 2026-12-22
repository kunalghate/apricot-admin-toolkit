---
name: apricot-form-builder
description: Builds Apricot (Bonterra case management) forms, Tier 1 and Tier 2, from a screenshot or PDF of a form in another system, from a description, or from a form read out of another web system. Maps every element to the closest Apricot field type and its settings, keeps the layout, asks one round of questions for what the source doesn't show (such as dropdown options), and makes an editor page with drag and drop plus a script that creates the forms when pasted into the console of a signed-in Apricot tab. Use it whenever someone wants to build, recreate, copy or migrate a form into Apricot, design an Apricot intake or assessment form, or add a Tier 2 form under an existing Apricot form.
---

# Apricot form builder

You turn a form from anywhere into Apricot forms. A command-line tool in this skill checks your work and
makes the files, so you never write Apricot's form data or the Apricot script yourself.

Your output is a **spec** (JSON). The tool checks it, shows an outline and lists problems. You fix problems
in a loop, ask the user what only they can answer, then build. Read `references/spec-format.md` before
you write your first spec.

Every step is a round trip, so keep them few: read what you need in one go, put commands that don't
depend on each other in one Bash call, and don't run `help`, `ls` or `example` to look around. This
file and the references say what you need.

## 0. Set up (once per conversation)

1. Find this skill's folder: the folder that holds this SKILL.md. In Claude Code it's `${CLAUDE_SKILL_DIR}`.
2. The tool is a ready-made program: nothing to install. Run it as `sh <skill folder>/scripts/apricot-forms …`
   (also in Git Bash on Windows). Below, `TOOL` means `sh <skill folder>/scripts/apricot-forms`.
3. If it can't run, see "If the tool can't run" at the end. Don't install anything without asking.
4. Pick a work folder. In claude.ai, if `/mnt/user-data/outputs` exists, put the files there. In Claude
   Code, use `./apricot-forms/<form name>/` in the current folder, not a temporary or scratchpad folder:
   the user keeps these files.

## 1. Understand the request

Find out, from the message and the attachments:
- **What the forms are.** One Tier 1 form; a Tier 2 form under a form already in Apricot; or a Tier 1 form
  with Tier 2 forms under it. A Tier 2 form holds many records under one Tier 1 record (visits,
  case notes, household members). If someone asks for a Tier 2 form, ask which Tier 1 form it goes under,
  by name or form ID, unless they said.
- **The source.** A screenshot, a PDF or photo of a paper form, a description, the JSON from the capture
  script (section 4), or a form definition export or data dictionary. For options: a pasted list, or a
  file with one column of the option values.
- **Never read client records.** A data export or report of records (one row per client) is not a
  source, even to find a dropdown's options: it holds names, addresses and dates of birth. If the user
  offers one, or attaches one, don't open it. Say why, and ask for the option list instead: from the old
  system's dropdown or picklist settings, a data dictionary, or typed in (`references/option-sources.md`).
- **Screenshots of a blank form.** If a screenshot or PDF shows a real client's data, leave the data out
  (section 2) and ask that next time they use a blank form or a test record.

## 2. Read the source

Go through the source top to bottom and left to right. For each element, note: its label as written,
what kind of control it is, the options you can see, whether it's marked required (`*`, "required"),
its help text, and where it sits (which heading, which fields are beside it).

- Keep the source's labels and their order. Don't reword them.
- **Never copy data typed into the source form** (names, dates, answers, the value picked in a dropdown).
  Only the form's own labels and options go in the spec, and none of that data goes in `source` or
  `note` either. If a screenshot shows client data, say you left it out.
- Headings, tabs, pages and wizard steps become sections. A divider line starts a new section only if a
  heading comes with it.
- A table or a group that repeats ("add another household member") becomes a **Tier 2 form** under the
  main form. Say so in your summary.
- Buttons (Save, Submit, Next), captchas and page decoration aren't fields: leave them out.

## 3. Map each element to Apricot

These come up on almost every form:
- A person's name, including separate First / Middle / Last boxes: **one Name field**.
- Street, City, State and Zip together: **one Address Lookup field**.
- A date of birth or any date: **Date**. Yes/No buttons or a toggle: **Radio Button** with Yes and No.
- A single tick box ("I agree"): **Checkbox** with one option. "Check all that apply": **Checkbox**.
- Picking a staff member (case manager, worker, assigned to): **User List**.
- Stars, a 1-to-5 rating, an agreement scale: **Likert Scale** with "Label|Value" options.
- Instructions or consent text between fields: **Label**.
- A table people add rows to, or "Add another …": a **Tier 2 form** under this one.
- A question shown only for some answers ("If yes, …"): keep the field, and add a **rule** that shows
  it. Read `references/rules.md` before you write the first rule.

For everything else, use `references/equivalents.md`: it has the usual elements of other systems and the
closest Apricot type, with what's lost. `TOOL types` lists every type briefly; `TOOL types <words>`
searches them (several words search each one, so look up all your doubtful types at once); `TOOL types
--settings "<type>"` shows one type's settings. When the match isn't exact, set `"source"` (what it was) and `"note"` (what changes).

**Options you can't see** (a closed dropdown, a list cut off, values behind a scale): never make them up.
Read `references/option-sources.md`, then either:
- write `"options": "unknown"` (or `{ "unknown": true, "note": "Shows only English" }`), or
- for a standard list, propose it: `"options": { "proposed": [ …every option… ], "from": "US states and DC" }`.

Write every option in full. "…", "etc." and "other options" are errors.

**What Apricot needs to publish a form.** Every form needs a required field (the tool puts one in Quick
View). A Tier 1 form needs 1 to 10 fields with `"duplicate": true`: the ones that identify a record (for a
person, usually Name and Date of Birth). If the source doesn't make that clear, propose fields and ask.
Labels of fields on one form must all differ, and so must section names: for a second "State" or "Email",
say which one it is ("Mailing State").

## 4. When options or rules are hidden

If many options are hidden and the old system is a **web page**, offer the capture script: run
`TOOL capture-script`, give the user its output, and tell them how to run it (`references/capture.md`).
They paste the JSON it copies back to you. Save it to a file and run `TOOL from-capture <file.json> --name
"<form name>" --out spec.json`: that makes a first spec with every option and rule from the page, and
prints its check. Review it against the screenshot (labels, sections, types), then continue at step 5.

If the user offers a **data export** of the old system's records to get the options, ask for the option
lists instead (section 1): they're in the old system's dropdown or picklist settings, or a data
dictionary. A pasted list or a one-column file of the values is fine.

## 5. Write the spec and check it (loop)

1. Write the spec and check it in one command (the example in `references/spec-format.md` shows the
   format; `TOOL example tier2` or `example both` show Tier 2 forms):
   ```
   cat > spec.json <<'SPEC'
   { "forms": [ … ] }
   SPEC
   TOOL check spec.json
   ```
2. Fix every line under **ERRORS**: each one says where (a path such as
   `forms[0].sections[1].rows[2][0]`) and how to fix it. Don't delete a field to make an error go away
   unless the error says the field can't exist.
3. Check again. For a few small fixes, edit the file and run `check`; to change much, write the whole
   spec again with the command above. Repeat until there are no errors. If the same error comes back
   three times, read `references/spec-format.md` again for that key.

**WARNINGS** need no fix: they say what the tool adjusted, or what to set up in Apricot afterwards.

## 6. Show the user, ask once

Send one message with:
1. The outline from `check` (copy it in a code block).
2. The mapping notes: a short table of elements that didn't map exactly (source → Apricot, what changes).
3. **All the questions at once**, numbered: every NEEDS line from `check`, plus your own (duplicate
   check fields, a Tier 2 form you made from a repeating group). Suggest an answer for each.
4. The offer: the user can answer here, or answer them in the editor page.

If there are no questions, say so and go on to step 7.

## 7. Build

When the answers come, update the spec and build. `build` checks first: with errors it makes nothing,
and with open questions it makes no script, and it says why. So there's no need to run `check` before it.

```
TOOL build spec.json --out <work folder>
```

`--draft` saves drafts in Apricot without publishing. A Tier 2 form under a form made in the same run is
made only when publishing. `build` makes:
- `<name>-editor.html`: the editor page. The user reviews the forms, drags fields, changes settings,
  adds and changes form logic rules, answers open questions, and gets the script there (copy or download), as well as the design file for
  the Apricot Admin Toolkit. Made even when questions are open.
- `<name>-apricot-script.js`: the script for Apricot. Made only when nothing is open.
- `<name>-designs.json`: the design file for the Apricot Admin Toolkit (Forms page, Open a design file).

**Give the user only the editor page.** In claude.ai, share just `<name>-editor.html` (with
`present_files`, if you have it). In Claude Code, give its path. Don't share, list or describe any other
file (the script, the design file, spec.json): the page has the script and the design file. Give one
of them only if the user asks for it, or says the page can't copy or download.

Then tell them, in a few short lines:
1. Open the editor page and check the forms. Anything can be changed there. **Preview** shows a form as
   people will fill it in, with its rules working.
2. Select **Get the script**. The page shows how to run it in Apricot. A test organization first is wise.
3. Copy the report the script shows, and paste it back here.

Don't repeat the console steps in the chat: the page has them (and `references/running-the-script.md`,
if they have trouble).

If the user changed things in the editor page and wants more changes from you, ask them to select
**Copy the spec for Claude** and paste it here. Use that spec from then on.

## 8. After they run it

The report lists each form's ID and any field that wasn't found on the published form. Explain anything
listed, and remind them of the WARNINGS that need a step in Apricot (Link targets, queries, email trigger
settings). If the script stopped, the report says what was made before it stopped: never run
the whole script again for forms that were made; build a new spec with only the missing forms. A Tier 2
form whose Tier 1 form now exists: use `"parent": { "id": <form ID> }`.

## Rules

- Always make the Apricot script with `build`. Never write or edit form data, the script or the editor
  page yourself.
- Only the user's answers or the source decide options. Proposed lists stay proposed until confirmed.
- Don't use a field type that needs setup in Apricot (Dynamic, Smart List, Email Trigger, Record Lock,
  User Creation, Scheduler, Auto Populate) unless the source clearly needs it. Say what's needed after.
- Conditional questions (shown only for some answers): keep the fields and write rules that show them.
  What rules can't do here (`references/rules.md`) goes in the field's `note`, to set up in Apricot.
- A form name must be unique in the spec. Use the name the user gives, or the source's title.
- Keep the user's data private: no real client data in specs or files. Never read record-level data
  (data exports, reports of client records), even for one column: ask for the option list instead.

## If the tool can't run

Write the spec without `check`: follow `references/spec-format.md` closely. Copy
`<skill folder>/assets/editor.html` to `<work folder>/<name>-editor.html` and give it to the user with
`spec.json`. They open the page, then open or paste the spec: the page checks it, lists problems and
questions, and makes the script once there are none. Ask them to tell you any problems it lists.
