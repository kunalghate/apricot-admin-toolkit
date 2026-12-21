# Apricot form builder for Claude

A Claude skill that builds Apricot forms. Give Claude a screenshot or PDF of a form from another system,
a description, or a form read from another web system, and it:

- maps every element to the closest Apricot field type and its settings, and says what changes;
- keeps the sections and the fields side by side;
- turns questions shown only for some answers into form logic rules;
- asks once for what the source doesn't show, such as dropdown options it can't see;
- makes an editor page where you can drag fields, change them, add and change form logic rules,
  answer open questions, and preview each form as people will fill it in, with its rules working;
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
   [latest release](https://github.com/kunalghate/apricot-admin-toolkit/releases/latest). Don't unzip it.
2. Check that code execution is on: Settings > Capabilities, "Code execution and file creation" (on a
   Team or Enterprise plan, an owner turns on code execution and skills for the organization).
3. Open your skills: in claude.ai, [claude.ai/customize/skills](https://claude.ai/customize/skills); in
   the desktop app, Customize in the sidebar, then Skills.
4. Select Add, then Upload skill, and pick the zip. Then turn the skill on in the list.

On a Team or Enterprise plan, you can share the skill with colleagues from its page (Share), or an owner
can add it for the whole organization.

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
