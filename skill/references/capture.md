# Reading a form from another web system (the capture script)

Use it when the old system runs in a browser and the screenshot hides options or rules. The script reads
the form on the open page: each field's label, kind, options (even in closed dropdowns), required marks,
limits, placeholder, which fields are hidden right now, its section and its position. **It never reads
what's typed or chosen in the fields, and it sends nothing anywhere**: it copies JSON to the clipboard and
shows a small panel.

## Give it to the user

1. Run `TOOL capture-script` and give the user its output in a code block (or as a file, `capture.js`).
2. Tell them:
   1. Open the form in the old system, in Chrome or Edge. A blank form (a new record) is best.
   2. Open the console: F12, or Cmd+Option+J on a Mac. If the browser asks, type `allow pasting` first.
   3. Paste the script and press Enter.
   4. A panel says "Form read: N fields". Select Copy, and paste it here.
   5. If the form has several pages or tabs, open each one and run the script again on each.

## Use the result

1. Save what they paste to `capture.json` (one file per page; or `capture-2.json`…).
2. Run `TOOL from-capture capture.json --name "<form name>" --out spec.json`. It maps kinds to Apricot types,
   joins first/last name boxes into a Name field and street/city/state/zip into an Address Lookup, keeps
   the rows, drops placeholder options ("Select one…"), and adds notes.
3. Compare it with the screenshot: labels, sections, side-by-side rows, field types. Captured labels are
   sometimes a nearby text rather than the real label: fix those. Remove fields that aren't part of the
   form (search boxes, menus, the system's own buttons).
4. Fields with `hiddenNow` were hidden when the script ran: usually conditional questions. Keep them and
   note the condition if the user knows it.
5. Fields with no options listed and a note load their options as you type: mark them `"unknown"`.
6. Continue with `check`.

## When it doesn't work

- "Form read: 0 fields": the form may be inside a frame from another site. Ask the user to open the frame's page
  by itself (right-click in the form, "Open frame in new tab", if the browser offers it), or to send
  screenshots with dropdowns open.
- Some systems draw their own dropdowns without a list in the page. Their options are missing; ask for the
  option lists or screenshots with the dropdowns open (`option-sources.md`). Never a data export of records.
