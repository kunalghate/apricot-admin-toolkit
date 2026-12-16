# Apricot form builder for Claude

A Claude skill that builds Apricot forms. Give Claude a screenshot or PDF of a form from another system,
a description, or a form read from another web system, and it:

- maps every element to the closest Apricot field type and its settings, and says what changes;
- keeps the sections and the fields side by side;
- asks once for what the source doesn't show, such as dropdown options it can't see;
- makes an editor page where you can drag fields, change them and answer open questions;
- makes a script you paste into the console of a signed-in Apricot tab. The script creates the forms,
  Tier 1 and Tier 2, and reports each form's ID.

It's part of the [Apricot Admin Toolkit](../../README.md), a community tool. Bonterra doesn't make or
support it.

## Install

**Claude Code**

```
/plugin marketplace add kunalghate/apricot-admin-toolkit
/plugin install apricot-form-builder@apricot-admin-toolkit
```

There's nothing else to install: the skill brings its own small program for Mac, Windows and Linux. To
update later: `/plugin marketplace update apricot-admin-toolkit`.

**claude.ai (and the Claude desktop app)**

1. Download `apricot-form-builder.zip` from the
   [latest release](https://github.com/kunalghate/apricot-admin-toolkit/releases/latest).
2. In Claude, open Settings > Capabilities, and check that code execution is on.
3. Under Skills, select Upload skill, and pick the zip. Don't unzip it.

For a team or enterprise plan, an owner can add it for everyone in the organization settings.

## Use

Ask in plain words, for example:
- "Recreate this form in Apricot" with a screenshot.
- "Build an Apricot intake form for our food pantry with …"
- "Add a Tier 2 form called Case Notes under our Client Profile form, with …"

Claude shows an outline of the forms and asks its questions in one message. When everything is answered,
it gives you the editor page and the script. Try the script in a test organization first: forms can't
be deleted through the Form Designer.

There's no Apricot API for forms, so the script uses the Form Designer's own calls with your sign-in. It
can stop working when Apricot changes.
