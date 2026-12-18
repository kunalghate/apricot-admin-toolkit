# Apricot field types

Generated from the toolkit's field catalog (Apricot Form Designer 8.68.0). Use the type's name in `"type"`.
Settings go in a field's `"settings"` by the name in the first column. Every field also has: searchable,
quickView, hidden, readOnly, clearOnCopy, restricted, tooltip. Settings marked *set in Apricot* depend on the
organization: leave them out and tell the user to set them after the form is made.

## Text and numbers

### Text (type 1)

One line of text.

Also called: text, short text, single line, single line text, text box, textbox, input, string, short answer, free text.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `field-width` | text |  | `""` | Field Width |
| `default_value` | text |  | `""` | Default Value |
| `char_limit` | number |  | `""` | Character Limit |
| `hint` | text |  | `""` | Hint |

### Multi-Line (type 4)

Several lines of text.

Also called: long text, paragraph, textarea, text area, multi line, multiline, notes, comments, long answer, rich text, memo.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `field_width` | text |  | `""` | Field Width |
| `word_limit` | number |  | `""` | Word Limit |
| `char_limit` | number |  | `""` | Character Limit |
| `hint` | textarea |  | `"Notes"` | Hint |

### Append Only (type 3)

A text log: people add to it, nobody changes what's there.

Also called: append, log, running notes, case notes log, journal.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `field-width` | text |  | `""` | Field Width |
| `char_limit` | text |  | `""` | Character Limit |
| `hint` | text |  | `"Enter New Text"` | Hint |

### Numeric (type 2)

A whole number.

Also called: number, integer, numeric, count, whole number, spinner, stepper.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `hint` | text |  | `""` | Hint |

### Decimal (type 13)

A number with decimals.

Also called: decimal, float, double, percentage, percent.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `hint` | text |  | `""` | Hint |

### Currency (type 14)

An amount of money.

Also called: currency, money, amount, dollar, price, cost.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `hint` | text |  | `""` | Hint |
| `money_type` | select | `US` (Dollars ($)), `UK` (Pounds (£)) | `"US"` | Format |

### Email (type 11)

An email address.

Also called: email, e-mail, email address.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

### Phone (type 19)

A phone number.

Also called: phone, telephone, phone number, mobile, cell, tel.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `phone_type` | select | `US`, `Global` | `"Global"` | Format |

### Website (type 7)

A web address.

Also called: website, url, web address, link url, web link.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

### Social Security Number (type 16)

A Social Security number, shown masked.

Also called: ssn, social security number, social security, tax id.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

## Dates and places

### Date (type 17)

A date with a calendar picker.

Also called: date, date picker, calendar, dob, date of birth, birthdate.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_date` | checkbox | true / false | `0` | Default to current date |
| `earliest_allowed` | select | `any` (Any), `today` (Today), `custom` (Custom) | `"any"` | Earliest Allowed Date |
| `earliest_custom_date` | text |  | `""` | Earliest Custom Date |
| `latest_allowed` | select | `any` (Any), `today` (Today), `custom` (Custom) | `"any"` | Latest Allowed Date |
| `latest_custom_date` | text |  | `""` | Latest Custom Date |
| `allow_edit` | checkbox | true / false | `1` | Allow Any Date in Edit of Existing Records |

### Dropdown Date (type 92)

A date picked as month, day and year dropdowns.

Also called: dropdown date, date dropdowns, month day year.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `display_style` | radio | `d_m_y` (Month, Day and Year), `m_y` (Month and Year), `y` (Year) | `"d_m_y"` | Display Style |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `min_year` | number |  | `"1970"` | Minimum year (4 digits) |
| `max_year` | number |  | `"2030"` | Maximum year (4 digits) |
| `default_date` | checkbox | true / false | `0` | Default to current date |
| `today_button` | checkbox | true / false | `0` | Show the 'Today' Button |

### Time (type 30)

A time of day.

Also called: time, time picker, clock.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `time_type` | select | `12` (12 Time), `24` (24 Time) | `"12"` | Time Format |
| `show_now` | checkbox | true / false | `0` | Show Now Button |
| `default_to_now` | checkbox | true / false | `0` | Default to Current Time |

### Scheduler (type 32)

An appointment with start and end times. **After creating:** Calendar groups and resources, if used, are set in Apricot.

Also called: scheduler, appointment, calendar event, booking.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `allow_other` | checkbox | true / false | `0` | Allow Other Attendees |
| `allow_location` | checkbox | true / false | `0` | Allow Location |
| `allow_description` | checkbox | true / false | `0` | Allow Details |
| `time_type` | select | `12` (12 Time), `24` (24 Time) | `"24"` | Time Format |
| `exchange_calendar_group_ids` | text | *set in Apricot* |  | Exchange Calendar Group IDs |
| `exchange_calendar_resource_ids` | text | *set in Apricot* |  | Exchange Calendar Resource IDs |

### Name (type 5)

A person's name in parts (first, middle, last).

Also called: name, full name, person name, client name.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `display_style` | radio | `auto` (Auto), `first` (First Last), `last` (Last, First) | `"auto"` | Display Style |

### Address (type 6)

Street address lines only.

Also called: address lines, street address, street.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

### Address Lookup (type 69)

A full US address (street, city, state, zip, county) with lookup and map.

Also called: address, address lookup, mailing address, home address, us address, location.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `require_line1` | checkbox | true / false | `1` | Address Line 1 |
| `require_line2` | checkbox | true / false | `0` | Address Line 2 |
| `require_city` | checkbox | true / false | `1` | City |
| `require_state` | checkbox | true / false | `0` | State |
| `require_county` | checkbox | true / false | `0` | County |
| `require_zip` | checkbox | true / false | `1` | Zip |
| `require_country` | checkbox | true / false | `0` | Country |
| `require_neighborhood` | checkbox | true / false | `0` | Neighborhood |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `show_neighborhood` | checkbox | true / false | `0` | Show Neighborhood |
| `show_country` | checkbox | true / false | `0` | Show Country |
| `show_coordinates` | checkbox | true / false | `0` | Show Coordinates |
| `default_zoom_level` | number |  | `"12"` | Default Zoom Level |
| `hide_map` | checkbox | true / false | `0` | Hide Map |

### Address Global Lookup (type 75)

An address anywhere in the world, with lookup.

Also called: global address, international address, address global lookup.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `require_address` | checkbox | true / false | `1` | Address |
| `require_postal_code` | checkbox | true / false | `1` | Postal Code |
| `require_country` | checkbox | true / false | `1` | Country |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `show_country` | checkbox | true / false | `0` | Show Country |
| `show_coordinates` | checkbox | true / false | `0` | Show Coordinates |
| `default_zoom_level` | number |  | `"12"` | Default Zoom Level |
| `hide_map` | checkbox | true / false | `0` | Hide Map |
| `hint` | textarea |  | `""` | Hint |

### Universal Address Lookup (type 100)

An address in a chosen region, with the parts you pick.

Also called: universal address, universal address lookup.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `location_region` | select | `US` (United States), `CA` (Canada), `UK` (United Kingdom), `AU` (Australia) | `"US"` | Format |
| `show_address` | checkbox | true / false | `0` | Street Address |
| `require_address` | checkbox | true / false | `0` | Require address |
| `show_premise` | checkbox | true / false | `0` | Building/Unit |
| `require_premise` | checkbox | true / false | `0` | Require premise |
| `show_neighborhood` | checkbox | true / false | `0` | Neighborhood |
| `require_neighborhood` | checkbox | true / false | `0` | Require neighborhood |
| `show_locality` | checkbox | true / false | `0` | City |
| `require_locality` | checkbox | true / false | `0` | Require city |
| `show_administrative_area_1` | checkbox | true / false | `0` | State |
| `require_administrative_area_1` | checkbox | true / false | `0` | Require state |
| `show_administrative_area_2` | checkbox | true / false | `0` | County |
| `require_administrative_area_2` | checkbox | true / false | `0` | Require county |
| `show_postal_code` | checkbox | true / false | `0` | Zip Code |
| `require_postal_code` | checkbox | true / false | `0` | Require zip code |
| `show_country` | checkbox | true / false | `0` | Country |
| `require_country` | checkbox | true / false | `0` | Require country |
| `show_coordinates` | checkbox | true / false | `0` | GeoLocation |
| `require_geolocation` | checkbox | true / false | `0` | Require geolocation |

### State (type 8)

A US state.

Also called: state, us state, province.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `display_style` | select | `masked` (Numeric), `masked_char` (Mixed) | `"masked"` | Display Style |
| `default_value` | text |  | `""` | Default Value |

### Zip (type 9)

A US zip code.

Also called: zip, zip code, postal code, postcode.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

## Choices

### Dropdown (type 22)

Pick one option from a list.

Also called: dropdown, drop down, select, picklist, pick list, combobox, combo box, single select, choice, list.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |

### Multi-Select Dropdown (type 23)

Pick several options from a dropdown list.

Also called: multi select, multiselect, multi-select, multiple select, tags, chips, multi select dropdown, multi picklist.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |

### Radio Button (type 24)

Pick one option, all shown as buttons.

Also called: radio, radio button, radio buttons, radio group, single choice, option buttons, yes no, yes/no, toggle, switch, segmented control, choose one, pick one, single choice radio.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |
| `clear_selection_enabled` | checkbox | true / false | `0` | Allow Clear Selection |

### Checkbox (type 26)

Tick any number of options, all shown. One option makes a single tick box.

Also called: checkbox, checkboxes, check box, check boxes, tick box, tick boxes, checklist, multiple choice, select all that apply, check all that apply, tick all that apply.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |

### Masked Dropdown (type 76)

A dropdown whose stored values are hidden from the people filling it in.

Also called: masked dropdown, scored dropdown, hidden value dropdown.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `display_style` | select | `masked` (Numeric), `masked_char` (Mixed) | `"masked_char"` | Display Style |
| `default_value` | text |  | `""` | Default Value |

### Masked Radio Button (type 77)

Radio buttons whose stored values are hidden from the people filling them in.

Also called: masked radio, masked radio button, scored radio, hidden value radio.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `allow_other` | checkbox | true / false | `0` | Allow Other |
| `display_style` | select | `masked` (Numeric), `masked_char` (Mixed) | `"masked_char"` | Display Style |
| `default_value` | text |  | `""` | Default Value |
| `clear_selection_enabled` | checkbox | true / false | `0` | Allow Clear Selection |

### Likert Scale (type 62)

A rating scale; each answer stores a number ("Agree|3").

Also called: likert, likert scale, rating, rating scale, scale, star rating, stars, slider, satisfaction, score, nps, agreement scale.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `lookuplist_guid` | hidden | *set in Apricot* |  | Use Lookup List |
| `lookuplist_id` | select | *set in Apricot* |  | Use Lookup List |
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `default_value` | text |  | `""` | Default Value |
| `clear_selection_enabled` | checkbox | true / false | `0` | Allow Clear Selection |

### Milestones/Goals (type 31)

Progress on a goal: up to 10 levels, stored as 10 down to 1.

Also called: milestones, goals, milestones/goals, goal progress, progress.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `default_value` | text |  | `""` | Default Value |

### User List (type 88)

Pick an Apricot user (staff member).

Also called: user list, user, staff, staff picker, assigned to, case manager, worker, owner.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `allowed_sites` | hidden | *set in Apricot* |  | allowed sites |
| `allowed_programs` | hidden | *set in Apricot* |  | allowed programs |
| `allowed_user_type` | radio | `any` (All User Types), `Standard` (Standard Users Only), `Administrator` (Admin Users Only) | `"Standard"` | Allowed User Type |
| `clear_selection_enabled` | checkbox | true / false | `0` | Allow Clear Selection |

### Smart List (type 101)

A list Apricot fills from a preset (programs, sites, users…). **After creating:** Pick the preset in Apricot after creating the form.

Also called: smart list.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `smart_preset_id` | select | *set in Apricot* |  | Smart Field Presets |

## Calculations

### Calculation (+) Add (type 45)

Adds two or more number fields.

Also called: add, sum, total, calculation add, plus.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `money_type` | select | `NONE` (None), `US` (Dollars ($)), `UK` (Pounds (£)) | `"NONE"` | Currency Type |
| `calc_field_0` | field | *use `inputs`* | `""` | Field 1 |
| `calc_field_1` | field | *use `inputs`* | `""` | Field 2 |

### Calculation (-) Subtract (type 46)

Subtracts one number field from another.

Also called: subtract, difference, minus, calculation subtract.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `money_type` | select | `NONE` (None), `US` (Dollars ($)), `UK` (Pounds (£)) | `"NONE"` | Currency Type |
| `calc_field_0` | field | *use `inputs`* | `""` | Field 1 |
| `calc_field_1` | field | *use `inputs`* | `""` | Field 2 |

### Calculation (×) Multiply (type 47)

Multiplies two or more number fields.

Also called: multiply, product, times, calculation multiply.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `money_type` | select | `NONE` (None), `US` (Dollars ($)), `UK` (Pounds (£)) | `"NONE"` | Currency Type |
| `calc_field_0` | field | *use `inputs`* | `""` | Field 1 |
| `calc_field_1` | field | *use `inputs`* | `""` | Field 2 |

### Calculation (÷) Divide (type 48)

Divides one number field by another.

Also called: divide, ratio, division, calculation divide.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `money_type` | select | `NONE` (None), `US` (Dollars ($)), `UK` (Pounds (£)) | `"NONE"` | Currency Type |
| `calc_field_0` | field | *use `inputs`* | `""` | Field 1 |
| `calc_field_1` | field | *use `inputs`* | `""` | Field 2 |

### Calculation Round (type 68)

Rounds a number field. **After creating:** Pick the rounding function in Apricot after creating the form.

Also called: round, rounding, calculation round.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `calc_field` | field | *use `inputs`* | `""` | Input |
| `math_function` | select | *set in Apricot* |  | Math Function |

### Calculation Date After (type 56)

A date some time after another date field.

Also called: date after, due date, follow up date, calculation date after.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `calc_field_date` | field | *use `inputs`* | `""` | Initial Date |
| `calc_field_span` | field | *use `inputs`* | `""` | Time Span |
| `interval` | select | `Days`, `Weeks`, `Months`, `Years` | `"Days"` | Interval |

### Calculation Date Before (type 57)

A date some time before another date field.

Also called: date before, calculation date before.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `calc_field_date` | field | *use `inputs`* | `""` | Initial Date |
| `calc_field_span` | field | *use `inputs`* | `""` | Time Span |
| `interval` | select | `Days`, `Weeks`, `Months`, `Years` | `"Days"` | Interval |

### Calculation Date Difference (type 58)

The time between two date fields (days, months, years).

Also called: date difference, age, duration, days between, length of stay, calculation date difference.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `calc_field_0` | field | *use `inputs`* | `""` | Initial Date |
| `calc_field_1` | field | *use `inputs`* | `""` | Follow-up Date |
| `interval` | select | `Days`, `Weeks`, `Months`, `Years` | `"Days"` | Interval |

### Calculation Time Difference (type 93)

The time between two time fields.

Also called: time difference, hours, duration time, calculation time difference.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |
| `calc_field_0` | field | *use `inputs`* | `""` | Initial Time |
| `calc_field_1` | field | *use `inputs`* | `""` | Follow-up Time |
| `display_style` | select | `minute` (minutes), `hour` (hours) | `"minute"` | Display Style |

## Links and automation

### Link (type 38)

Connects this record to records on another form. **After creating:** Needs the form it links to.

Also called: link, relationship, lookup, reference, related record, linked record.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `target_form_guid` | hidden | *set in Apricot* |  | target form guid |
| `target_field_guid` | hidden | *set in Apricot* |  | target field guid |
| `link_to` | select | *set in Apricot* |  | Link To |
| `allowed_base_links` | select | `0` (Many), `1`, `2`, `3`, `4`, `5`, `6`, `7`, `8`, `9`, `10`, `15`, `20`, `25`, `30` | `"1"` | Allowed Base Links |
| `allowed_target_links` | select | `0` (Many), `1`, `2`, `3`, `4`, `5`, `6`, `7`, `8`, `9`, `10`, `15`, `20`, `25`, `30` | `"1"` | Allowed Target Links |
| `page_limit` | select | `5`, `10`, `15`, `20`, `25`, `30` | `"5"` | Number of Links per page |
| `same_folder_link` | checkbox | true / false | `0` | Same Folder Linking (only allow links to records in the same folder) Warning: Some existing links do not comply with same folder linking. These links will be shown as gray text on the record. |
| `wizard_style` | checkbox | true / false | `0` | Wizard Style (enables wizard style linking) |
| `show_assoc` | checkbox | true / false | `0` | Show Associated Records (show other records of THIS form that are linked to the same record) |
| `show_desc` | checkbox | true / false | `0` | Show Link Description (allow users to specify additional information to identify each link) |
| `desc_label` | text |  | `"Description"` | Description Label |

### Auto Populate (type 64)

Copies a field from a linked record. **After creating:** Needs a Link on this form and the field to copy, picked in Apricot.

Also called: auto populate, autopopulate, auto fill, copied field.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `linking_field_guid` | field | *set in Apricot* |  | Link Field |
| `linked_field_guid` | hidden | *set in Apricot* |  | linked field guid |
| `linked_field_id` | select | *set in Apricot* |  | Linked Field |
| `auto_update` | checkbox | true / false | `0` | Auto Update |

### Dynamic Dropdown (type 49)

A dropdown filled from another form's records, through a query. **After creating:** Needs a form and a saved query in Apricot.

Also called: dynamic dropdown, dependent dropdown, cascading dropdown, record dropdown.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `target_form_guid` | hidden | *set in Apricot* |  | Form |
| `target_field_guid` | hidden | *set in Apricot* |  | target field guid |
| `link_to` | select | *set in Apricot* |  | Link To |
| `query_id` | select | *set in Apricot* |  | Query |
| `show_link` | checkbox | true / false | `0` | Show Link |
| `auto_update` | checkbox | true / false | `0` | Auto Update |
| `allow_other` | checkbox | true / false | `0` | Allow Previous Value |

### Dynamic Checkboxes (type 50)

Checkboxes filled from another form's records, through a query. **After creating:** Needs a form and a saved query in Apricot.

Also called: dynamic checkboxes, record checkboxes.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `target_form_guid` | hidden | *set in Apricot* |  | Form |
| `target_field_guid` | hidden | *set in Apricot* |  | target field guid |
| `link_to` | select | *set in Apricot* |  | Link To |
| `query_id` | select | *set in Apricot* |  | Query |
| `show_link` | checkbox | true / false | `0` | Show Link |
| `auto_update` | checkbox | true / false | `0` | Auto Update |
| `allow_other` | checkbox | true / false | `1` | Allow Previous Value |

### Dynamic Number (type 89)

A number Apricot fills from a query. **After creating:** Needs a saved query in Apricot.

Also called: dynamic number, query number.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `display_type` | select | `` (-- Please Select --), `decimal` (Decimal), `numeric` (Numeric) | `""` | Display Type |
| `query_id` | select | *set in Apricot* |  | Query |
| `manual_update` | checkbox | true / false | `0` | Manually |
| `load_update` | checkbox | true / false | `0` | When a record is opened |
| `new_update` | checkbox | true / false | `0` | When a record is created |
| `dynamic_update` | checkbox | true / false | `0` | When a dynamic value is changed |
| `minimum_value` | text |  | `""` | Minimum Value |
| `maximum_value` | text |  | `""` | Maximum Value |

### Dynamic Text (type 91)

Text Apricot fills from a query. **After creating:** Needs a saved query in Apricot.

Also called: dynamic text, query text.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `query_id` | select | *set in Apricot* |  | Query |
| `manual_update` | checkbox | true / false | `0` | Manually |
| `load_update` | checkbox | true / false | `0` | When a record is opened |
| `new_update` | checkbox | true / false | `0` | When a record is created |
| `dynamic_update` | checkbox | true / false | `0` | When a dynamic value is changed |
| `field_width` | text |  | `""` | Field Width |

### Email Trigger (type 40)

Sends an email when a record is saved. **After creating:** Set the recipients and message in Apricot after creating the form.

Also called: email trigger, notification, email alert, send email.

### User Creation (type 67)

Makes an Apricot user from the record. **After creating:** Pick the user template in Apricot after creating the form.

Also called: user creation, create user, portal user.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `generic_user` | select | *set in Apricot* |  | User to copy |
| `show_message` | checkbox | true / false | `0` | Show 'User Created' Message on Record |
| `link_to` | hidden | *set in Apricot* |  | Special Properties |
| `target_field_id` | hidden | *set in Apricot* |  | target field id |
| `allowed_base_links` | hidden | *set in Apricot* |  | Allowed Base Links |
| `allowed_target_links` | hidden | *set in Apricot* |  | Allowed Target Links |
| `show_assoc` | hidden | *set in Apricot* |  | show assoc |
| `show_desc` | hidden | *set in Apricot* |  | show desc |
| `desc_label` | hidden | *set in Apricot* |  | desc label |
| `page_limit` | hidden | *set in Apricot* |  | page limit |

### Record Lock (type 70)

Locks the record once it's saved. **After creating:** Set who can unlock it in Apricot after creating the form.

Also called: record lock, lock, lock record, finalize.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `display_type` | select | `text` (Text), `icon` (Icon) | `"text"` | Display Type |

## Other

### Label (type 27)

Text on the form that holds no value: a heading, instructions or a note.

Also called: label, heading, header, instructions, static text, description, note, help text, paragraph text, divider, section header, display text.

### Label (HTML) (type 28)

Formatted text (HTML) that holds no value.

Also called: html, label html, rich label, formatted text, html block.

### Attach Doc (type 29)

One uploaded file.

Also called: file, file upload, upload, attachment, attach doc, document, attach file.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

### Attach Docs - Multiple (type 102)

Several uploaded files.

Also called: multiple files, attach docs multiple, multi file, files, attachments.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |

### Image (type 72)

A picture, shown on the record.

Also called: image, photo, picture, headshot.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `user_height` | number |  | `"100"` | Height on Record |
| `user_width` | number |  | `"100"` | Width on Record |
| `hide_label` | checkbox | true / false | `0` | Hide Field Label |

### Signature (type 61)

A signature drawn or typed on the record.

Also called: signature, sign, e-signature, esignature, signature pad.

| Setting | Kind | Values | Default | Label in Apricot |
|---|---|---|---|---|
| `secure_field` | checkbox | true / false | `0` | Secure Field (role permissions required to view information) |
| `time_type` | select | `12` (12 Time), `24` (24 Time) | `"24"` | Time Format |
| `field_width` | text |  | `""` | Field Width |
| `signature_type` | radio | `` (None), `sign_in` (Sign In Signature), `sign_out` (Sign Out Signature) | `""` | Signature Type |

## Form settings

In a form's `"settings"`, by key or label. `description` and `recordName` are form keys of their own.

| Key | Label | Kind | Default | Note |
|---|---|---|---|---|
| `is_hidden` | Hide from Navigation Menu | flag | `0` |  |
| `use_linked_search` | Allow Search by Linked Forms | flag | `1` |  |
| `can_copy` | Allow Copies | flag | `0` |  |
| `is_reporting_data_source` | Enable In Apricot Results Reporting | flag | `0` |  |
| `form_logic_enabled` | Enable Form Logic | flag | `0` | Turns form logic on. A form with rules has it on. |
| `allow_draft_records` | Allow Drafts | flag | `0` |  |
| `is_visible_in_mobile` | Visible in Mobile (Beta) | flag | `0` | Also allows drafts and shows every section in mobile, as Apricot does. |
| `program_assignment_type` | Program Assignment Type | choice: `0` User selects program assignment, `1` Assign records to form's associated programs, `2` Assign records to user's active programs | `0` |  |
| `is_bulk` | Allow Batch Records | flag | `0` | Tier 2 only.  |
| `record_limit` | Record Limit | number | `0` | Tier 2 only. 0: no limit. |
| `hide_from_docfolder` | Hide from Document Folder | flag | `0` | Tier 2 only.  |
| `is_qv_expanded` | Expand Quick View | flag | `0` |  |
| `exclude_from_ai_snapshot` | Exclude from AI Snapshot | flag | `0` |  |
