# Running the script in Apricot

## Steps for the user

1. Open Apricot in Chrome or Edge, signed in to the organization the forms go in. Making them in a test
   organization first is wise: Apricot can't delete forms through the Form Designer.
2. Any Apricot page works. Open the console: F12 (or Ctrl+Shift+J), Cmd+Option+J on a Mac.
3. Chrome or Edge may ask you to type `allow pasting` before pasting. Type it, press Enter.
4. Paste the script (from the editor page: Get the script, then Copy the script) and press Enter. If the
   page can't copy, it shows the script selected, to copy with Ctrl+C; or use "Download the script as a
   file", or ask Claude for the `-apricot-script.js` file.
5. Read the confirmation: it names the organization's address and every form. Select OK.
6. Leave the tab open until a panel says it's finished. A big form takes a minute or two.
7. Select "Copy the report" and paste it back to Claude.

## What the script does

It uses the Form Designer, the same way the designer page does, with the user's own sign-in. Nothing goes
anywhere but this Apricot organization.
1. Checks the tab is an Apricot page, and asks before running again in the same browser.
2. Finds forms named in the spec (parents and Link targets) by name. If a name matches no form or more
   than one, it stops before making anything.
3. For each form, Tier 1 forms first: opens a new draft (a Tier 2 draft under its parent), adds the
   sections and fields, saves, publishes, and checks every field is on the published form.
4. Shows a panel with each form's ID and a link to it in the Form Designer.

With drafts (`build --draft`), forms are saved but not published. A Tier 2 form whose Tier 1 form is made
in the same run is skipped: the Tier 1 form must be published first.

## The panel's messages

| Message | What to do |
|---|---|
| "Open a tab that's signed in to Apricot…" | The script was pasted in another site's tab. Paste it in an Apricot tab |
| "Stopped. Nothing was created." | Cancel was selected. Nothing changed |
| "This script already ran in this browser…" | It may make copies (drafts, or forms renamed since). Cancel unless copies are wanted |
| "A form named "X" is already in Apricot (form N)…" | Nothing was made. Ask the user: if form N is an earlier run of this form, they may not need it again; otherwise rename the new form (in the editor page, or here: then make the page again). Never add a number to the name without asking |
| "No form is named "X"" / "More than one form is named "X"" | Nothing was made. Fix the name in the spec, or use `{ "id": <form ID> }`, then build again |
| "The Form Designer page has no CSRF token…" / "Apricot didn't open a new form. Are you signed in?" | The sign-in has ended, or this user can't design forms. Sign in again, check the user can open the Form Designer, run again |
| "Apricot didn't open a Tier 2 draft under form N" | The parent form ID is wrong, or this user can't add Tier 2 forms to it. Check the ID in Apricot |
| "The form builder stopped partway" | Some forms were made: the panel lists them. Don't run the whole script again. Build a spec with only the forms that weren't made (Tier 2 forms then use `"parent": { "id": <new form ID> }`) |
| "Not found on the form: …" after a form | Those fields didn't come through. Open the form in the Form Designer and add them by hand, or tell Claude |
| "Apricot has no "…" test for <field>" | This Apricot tests that field differently from what the tool expected. Nothing was saved for that form. Change the rule's operator (the report's `ruleFieldKinds` says the field's kind in Apricot), build again, and run only the forms that weren't made |
| "Its Tier 1 form is only a draft…" | Drafts mode: publish the Tier 1 form in Apricot, then make the Tier 2 form with `"parent": { "id": … }` |

## After it's made

Remind the user of the WARNINGS from `check` that need a step in Apricot: Link targets' list names,
queries for Dynamic fields, Email Trigger recipients, Record Lock and User Creation settings, form logic
the rules couldn't express (field notes), and who can see the form (permissions).
