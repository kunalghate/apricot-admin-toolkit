// Each field type's settings, as Apricot's Form Designer panel showed them (learned 2026-12-01 from a
// Sandbox, designer version 8.68.0), so the properties panel works without the "Learn field settings"
// step. Learning again replaces a type's settings. Choices that differ by organization (shared lookup
// lists, forms, users, queries, smart list presets, calculation functions) are left empty here: this
// file is public, and learning fills them in.
import type { AlphaCatalog, AlphaPropDef } from "../../../shared/types";

export const BUILTIN_CATALOG: AlphaCatalog = {
  learnedAt: "2026-12-01T15:00:51.911Z",
  types: {
 "1": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "field-width",
   "kind": "text",
   "label": "Field Width",
   "default": ""
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "char_limit",
   "kind": "number",
   "label": "Character Limit",
   "default": ""
  },
  {
   "property": "hint",
   "kind": "text",
   "label": "Hint",
   "default": ""
  }
 ],
 "2": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "hint",
   "kind": "text",
   "label": "Hint",
   "default": ""
  }
 ],
 "3": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "field-width",
   "kind": "text",
   "label": "Field Width",
   "default": ""
  },
  {
   "property": "char_limit",
   "kind": "text",
   "label": "Character Limit",
   "default": ""
  },
  {
   "property": "hint",
   "kind": "text",
   "label": "Hint",
   "default": "Enter New Text"
  }
 ],
 "4": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "field_width",
   "kind": "text",
   "label": "Field Width",
   "default": ""
  },
  {
   "property": "word_limit",
   "kind": "number",
   "label": "Word Limit",
   "default": ""
  },
  {
   "property": "char_limit",
   "kind": "number",
   "label": "Character Limit",
   "default": ""
  },
  {
   "property": "hint",
   "kind": "textarea",
   "label": "Hint",
   "default": "Notes"
  }
 ],
 "5": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "display_style",
   "kind": "radio",
   "label": "Display Style",
   "default": "auto",
   "choices": [
    {
     "value": "auto",
     "label": "Auto"
    },
    {
     "value": "first",
     "label": "First Last"
    },
    {
     "value": "last",
     "label": "Last, First"
    }
   ]
  }
 ],
 "6": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ],
 "7": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ],
 "8": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "display_style",
   "kind": "select",
   "label": "Display Style",
   "default": "masked",
   "choices": [
    {
     "value": "masked",
     "label": "Numeric"
    },
    {
     "value": "masked_char",
     "label": "Mixed"
    }
   ]
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  }
 ],
 "9": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ],
 "11": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ],
 "13": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "hint",
   "kind": "text",
   "label": "Hint",
   "default": ""
  }
 ],
 "14": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "hint",
   "kind": "text",
   "label": "Hint",
   "default": ""
  },
  {
   "property": "money_type",
   "kind": "select",
   "label": "Format",
   "default": "US",
   "choices": [
    {
     "value": "US",
     "label": "Dollars ($)"
    },
    {
     "value": "UK",
     "label": "Pounds (£)"
    }
   ]
  }
 ],
 "16": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ],
 "17": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_date",
   "kind": "checkbox",
   "label": "Default to current date",
   "default": 0
  },
  {
   "property": "earliest_allowed",
   "kind": "select",
   "label": "Earliest Allowed Date",
   "default": "any",
   "choices": [
    {
     "value": "any",
     "label": "Any"
    },
    {
     "value": "today",
     "label": "Today"
    },
    {
     "value": "custom",
     "label": "Custom"
    }
   ]
  },
  {
   "property": "earliest_custom_date",
   "kind": "text",
   "label": "Earliest Custom Date",
   "default": ""
  },
  {
   "property": "latest_allowed",
   "kind": "select",
   "label": "Latest Allowed Date",
   "default": "any",
   "choices": [
    {
     "value": "any",
     "label": "Any"
    },
    {
     "value": "today",
     "label": "Today"
    },
    {
     "value": "custom",
     "label": "Custom"
    }
   ]
  },
  {
   "property": "latest_custom_date",
   "kind": "text",
   "label": "Latest Custom Date",
   "default": ""
  },
  {
   "property": "allow_edit",
   "kind": "checkbox",
   "label": "Allow Any Date in Edit of Existing Records",
   "default": 1
  }
 ],
 "19": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "phone_type",
   "kind": "select",
   "label": "Format",
   "default": "Global",
   "choices": [
    {
     "value": "US",
     "label": "US"
    },
    {
     "value": "Global",
     "label": "Global"
    }
   ]
  }
 ],
 "22": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  }
 ],
 "23": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  }
 ],
 "24": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "clear_selection_enabled",
   "kind": "checkbox",
   "label": "Allow Clear Selection",
   "default": 0
  }
 ],
 "26": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  }
 ],
 "27": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  }
 ],
 "28": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  }
 ],
 "29": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ],
 "30": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "time_type",
   "kind": "select",
   "label": "Time Format",
   "default": "12",
   "choices": [
    {
     "value": "12",
     "label": "12 Time"
    },
    {
     "value": "24",
     "label": "24 Time"
    }
   ]
  },
  {
   "property": "show_now",
   "kind": "checkbox",
   "label": "Show Now Button",
   "default": 0
  },
  {
   "property": "default_to_now",
   "kind": "checkbox",
   "label": "Default to Current Time",
   "default": 0
  }
 ],
 "31": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  }
 ],
 "32": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other Attendees",
   "default": 0
  },
  {
   "property": "allow_location",
   "kind": "checkbox",
   "label": "Allow Location",
   "default": 0
  },
  {
   "property": "allow_description",
   "kind": "checkbox",
   "label": "Allow Details",
   "default": 0
  },
  {
   "property": "time_type",
   "kind": "select",
   "label": "Time Format",
   "default": "24",
   "choices": [
    {
     "value": "12",
     "label": "12 Time"
    },
    {
     "value": "24",
     "label": "24 Time"
    }
   ]
  },
  {
   "property": "exchange_calendar_group_ids",
   "kind": "text",
   "label": "Exchange Calendar Group IDs",
   "default": ""
  },
  {
   "property": "exchange_calendar_resource_ids",
   "kind": "text",
   "label": "Exchange Calendar Resource IDs",
   "default": ""
  }
 ],
 "38": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "target_form_guid",
   "kind": "hidden",
   "label": "target form guid",
   "default": ""
  },
  {
   "property": "target_field_guid",
   "kind": "hidden",
   "label": "target field guid",
   "default": ""
  },
  {
   "property": "link_to",
   "kind": "select",
   "label": "Link To",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  },
  {
   "property": "allowed_base_links",
   "kind": "select",
   "label": "Allowed Base Links",
   "default": "1",
   "choices": [
    {
     "value": "0",
     "label": "Many"
    },
    {
     "value": "1",
     "label": "1"
    },
    {
     "value": "2",
     "label": "2"
    },
    {
     "value": "3",
     "label": "3"
    },
    {
     "value": "4",
     "label": "4"
    },
    {
     "value": "5",
     "label": "5"
    },
    {
     "value": "6",
     "label": "6"
    },
    {
     "value": "7",
     "label": "7"
    },
    {
     "value": "8",
     "label": "8"
    },
    {
     "value": "9",
     "label": "9"
    },
    {
     "value": "10",
     "label": "10"
    },
    {
     "value": "15",
     "label": "15"
    },
    {
     "value": "20",
     "label": "20"
    },
    {
     "value": "25",
     "label": "25"
    },
    {
     "value": "30",
     "label": "30"
    }
   ]
  },
  {
   "property": "allowed_target_links",
   "kind": "select",
   "label": "Allowed Target Links",
   "default": "1",
   "choices": [
    {
     "value": "0",
     "label": "Many"
    },
    {
     "value": "1",
     "label": "1"
    },
    {
     "value": "2",
     "label": "2"
    },
    {
     "value": "3",
     "label": "3"
    },
    {
     "value": "4",
     "label": "4"
    },
    {
     "value": "5",
     "label": "5"
    },
    {
     "value": "6",
     "label": "6"
    },
    {
     "value": "7",
     "label": "7"
    },
    {
     "value": "8",
     "label": "8"
    },
    {
     "value": "9",
     "label": "9"
    },
    {
     "value": "10",
     "label": "10"
    },
    {
     "value": "15",
     "label": "15"
    },
    {
     "value": "20",
     "label": "20"
    },
    {
     "value": "25",
     "label": "25"
    },
    {
     "value": "30",
     "label": "30"
    }
   ]
  },
  {
   "property": "page_limit",
   "kind": "select",
   "label": "Number of Links per page",
   "default": "5",
   "choices": [
    {
     "value": "5",
     "label": "5"
    },
    {
     "value": "10",
     "label": "10"
    },
    {
     "value": "15",
     "label": "15"
    },
    {
     "value": "20",
     "label": "20"
    },
    {
     "value": "25",
     "label": "25"
    },
    {
     "value": "30",
     "label": "30"
    }
   ]
  },
  {
   "property": "same_folder_link",
   "kind": "checkbox",
   "label": "Same Folder Linking (only allow links to records in the same folder) Warning: Some existing links do not comply with same folder linking. These links will be shown as gray text on the record.",
   "default": 0
  },
  {
   "property": "wizard_style",
   "kind": "checkbox",
   "label": "Wizard Style (enables wizard style linking)",
   "default": 0
  },
  {
   "property": "show_assoc",
   "kind": "checkbox",
   "label": "Show Associated Records (show other records of THIS form that are linked to the same record)",
   "default": 0
  },
  {
   "property": "show_desc",
   "kind": "checkbox",
   "label": "Show Link Description (allow users to specify additional information to identify each link)",
   "default": 0
  },
  {
   "property": "desc_label",
   "kind": "text",
   "label": "Description Label",
   "default": "Description"
  }
 ],
 "40": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  }
 ],
 "45": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "money_type",
   "kind": "select",
   "label": "Currency Type",
   "default": "NONE",
   "choices": [
    {
     "value": "NONE",
     "label": "None"
    },
    {
     "value": "US",
     "label": "Dollars ($)"
    },
    {
     "value": "UK",
     "label": "Pounds (£)"
    }
   ]
  },
  {
   "property": "calc_field_0",
   "kind": "field",
   "label": "Field 1",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "calc_field_1",
   "kind": "field",
   "label": "Field 2",
   "default": "",
   "ref": "numeric"
  }
 ],
 "46": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "money_type",
   "kind": "select",
   "label": "Currency Type",
   "default": "NONE",
   "choices": [
    {
     "value": "NONE",
     "label": "None"
    },
    {
     "value": "US",
     "label": "Dollars ($)"
    },
    {
     "value": "UK",
     "label": "Pounds (£)"
    }
   ]
  },
  {
   "property": "calc_field_0",
   "kind": "field",
   "label": "Field 1",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "calc_field_1",
   "kind": "field",
   "label": "Field 2",
   "default": "",
   "ref": "numeric"
  }
 ],
 "47": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "money_type",
   "kind": "select",
   "label": "Currency Type",
   "default": "NONE",
   "choices": [
    {
     "value": "NONE",
     "label": "None"
    },
    {
     "value": "US",
     "label": "Dollars ($)"
    },
    {
     "value": "UK",
     "label": "Pounds (£)"
    }
   ]
  },
  {
   "property": "calc_field_0",
   "kind": "field",
   "label": "Field 1",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "calc_field_1",
   "kind": "field",
   "label": "Field 2",
   "default": "",
   "ref": "numeric"
  }
 ],
 "48": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "money_type",
   "kind": "select",
   "label": "Currency Type",
   "default": "NONE",
   "choices": [
    {
     "value": "NONE",
     "label": "None"
    },
    {
     "value": "US",
     "label": "Dollars ($)"
    },
    {
     "value": "UK",
     "label": "Pounds (£)"
    }
   ]
  },
  {
   "property": "calc_field_0",
   "kind": "field",
   "label": "Field 1",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "calc_field_1",
   "kind": "field",
   "label": "Field 2",
   "default": "",
   "ref": "numeric"
  }
 ],
 "49": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "target_form_guid",
   "kind": "hidden",
   "label": "Form",
   "default": ""
  },
  {
   "property": "target_field_guid",
   "kind": "hidden",
   "label": "target field guid",
   "default": ""
  },
  {
   "property": "link_to",
   "kind": "select",
   "label": "Link To",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    },
    {
     "value": "4",
     "label": "Users"
    },
    {
     "value": "5",
     "label": "Programs"
    }
   ]
  },
  {
   "property": "query_id",
   "kind": "select",
   "label": "Query",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  },
  {
   "property": "show_link",
   "kind": "checkbox",
   "label": "Show Link",
   "default": 0
  },
  {
   "property": "auto_update",
   "kind": "checkbox",
   "label": "Auto Update",
   "default": 0
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Previous Value",
   "default": 0
  }
 ],
 "50": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "target_form_guid",
   "kind": "hidden",
   "label": "Form",
   "default": ""
  },
  {
   "property": "target_field_guid",
   "kind": "hidden",
   "label": "target field guid",
   "default": ""
  },
  {
   "property": "link_to",
   "kind": "select",
   "label": "Link To",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    },
    {
     "value": "4",
     "label": "Users"
    },
    {
     "value": "5",
     "label": "Programs"
    }
   ]
  },
  {
   "property": "query_id",
   "kind": "select",
   "label": "Query",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  },
  {
   "property": "show_link",
   "kind": "checkbox",
   "label": "Show Link",
   "default": 0
  },
  {
   "property": "auto_update",
   "kind": "checkbox",
   "label": "Auto Update",
   "default": 0
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Previous Value",
   "default": 1
  }
 ],
 "56": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "calc_field_date",
   "kind": "field",
   "label": "Initial Date",
   "default": "",
   "ref": "date"
  },
  {
   "property": "calc_field_span",
   "kind": "field",
   "label": "Time Span",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "interval",
   "kind": "select",
   "label": "Interval",
   "default": "Days",
   "choices": [
    {
     "value": "Days",
     "label": "Days"
    },
    {
     "value": "Weeks",
     "label": "Weeks"
    },
    {
     "value": "Months",
     "label": "Months"
    },
    {
     "value": "Years",
     "label": "Years"
    }
   ]
  }
 ],
 "57": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "calc_field_date",
   "kind": "field",
   "label": "Initial Date",
   "default": "",
   "ref": "date"
  },
  {
   "property": "calc_field_span",
   "kind": "field",
   "label": "Time Span",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "interval",
   "kind": "select",
   "label": "Interval",
   "default": "Days",
   "choices": [
    {
     "value": "Days",
     "label": "Days"
    },
    {
     "value": "Weeks",
     "label": "Weeks"
    },
    {
     "value": "Months",
     "label": "Months"
    },
    {
     "value": "Years",
     "label": "Years"
    }
   ]
  }
 ],
 "58": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "calc_field_0",
   "kind": "field",
   "label": "Initial Date",
   "default": "",
   "ref": "date"
  },
  {
   "property": "calc_field_1",
   "kind": "field",
   "label": "Follow-up Date",
   "default": "",
   "ref": "date"
  },
  {
   "property": "interval",
   "kind": "select",
   "label": "Interval",
   "default": "Days",
   "choices": [
    {
     "value": "Days",
     "label": "Days"
    },
    {
     "value": "Weeks",
     "label": "Weeks"
    },
    {
     "value": "Months",
     "label": "Months"
    },
    {
     "value": "Years",
     "label": "Years"
    }
   ]
  }
 ],
 "61": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "time_type",
   "kind": "select",
   "label": "Time Format",
   "default": "24",
   "choices": [
    {
     "value": "12",
     "label": "12 Time"
    },
    {
     "value": "24",
     "label": "24 Time"
    }
   ]
  },
  {
   "property": "field_width",
   "kind": "text",
   "label": "Field Width",
   "default": ""
  },
  {
   "property": "signature_type",
   "kind": "radio",
   "label": "Signature Type",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "None"
    },
    {
     "value": "sign_in",
     "label": "Sign In Signature"
    },
    {
     "value": "sign_out",
     "label": "Sign Out Signature"
    }
   ]
  }
 ],
 "62": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "clear_selection_enabled",
   "kind": "checkbox",
   "label": "Allow Clear Selection",
   "default": 0
  }
 ],
 "64": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "linking_field_guid",
   "kind": "field",
   "label": "Link Field",
   "default": "",
   "ref": "link"
  },
  {
   "property": "linked_field_guid",
   "kind": "hidden",
   "label": "linked field guid",
   "default": ""
  },
  {
   "property": "linked_field_id",
   "kind": "select",
   "label": "Linked Field",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  },
  {
   "property": "auto_update",
   "kind": "checkbox",
   "label": "Auto Update",
   "default": 0
  }
 ],
 "67": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "generic_user",
   "kind": "select",
   "label": "User to copy",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "show_message",
   "kind": "checkbox",
   "label": "Show 'User Created' Message on Record",
   "default": 0
  },
  {
   "property": "link_to",
   "kind": "hidden",
   "label": "Special Properties",
   "default": "4"
  },
  {
   "property": "target_field_id",
   "kind": "hidden",
   "label": "target field id",
   "default": ""
  },
  {
   "property": "allowed_base_links",
   "kind": "hidden",
   "label": "Allowed Base Links",
   "default": "1"
  },
  {
   "property": "allowed_target_links",
   "kind": "hidden",
   "label": "Allowed Target Links",
   "default": "0"
  },
  {
   "property": "show_assoc",
   "kind": "hidden",
   "label": "show assoc",
   "default": ""
  },
  {
   "property": "show_desc",
   "kind": "hidden",
   "label": "show desc",
   "default": ""
  },
  {
   "property": "desc_label",
   "kind": "hidden",
   "label": "desc label",
   "default": ""
  },
  {
   "property": "page_limit",
   "kind": "hidden",
   "label": "page limit",
   "default": "1"
  }
 ],
 "68": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "calc_field",
   "kind": "field",
   "label": "Input",
   "default": "",
   "ref": "numeric"
  },
  {
   "property": "math_function",
   "kind": "select",
   "label": "Math Function",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  }
 ],
 "69": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "require_line1",
   "kind": "checkbox",
   "label": "Address Line 1",
   "default": 1
  },
  {
   "property": "require_line2",
   "kind": "checkbox",
   "label": "Address Line 2",
   "default": 0
  },
  {
   "property": "require_city",
   "kind": "checkbox",
   "label": "City",
   "default": 1
  },
  {
   "property": "require_state",
   "kind": "checkbox",
   "label": "State",
   "default": 0
  },
  {
   "property": "require_county",
   "kind": "checkbox",
   "label": "County",
   "default": 0
  },
  {
   "property": "require_zip",
   "kind": "checkbox",
   "label": "Zip",
   "default": 1
  },
  {
   "property": "require_country",
   "kind": "checkbox",
   "label": "Country",
   "default": 0
  },
  {
   "property": "require_neighborhood",
   "kind": "checkbox",
   "label": "Neighborhood",
   "default": 0
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "show_neighborhood",
   "kind": "checkbox",
   "label": "Show Neighborhood",
   "default": 0
  },
  {
   "property": "show_country",
   "kind": "checkbox",
   "label": "Show Country",
   "default": 0
  },
  {
   "property": "show_coordinates",
   "kind": "checkbox",
   "label": "Show Coordinates",
   "default": 0
  },
  {
   "property": "default_zoom_level",
   "kind": "number",
   "label": "Default Zoom Level",
   "default": "12"
  },
  {
   "property": "hide_map",
   "kind": "checkbox",
   "label": "Hide Map",
   "default": 0
  }
 ],
 "70": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "display_type",
   "kind": "select",
   "label": "Display Type",
   "default": "text",
   "choices": [
    {
     "value": "text",
     "label": "Text"
    },
    {
     "value": "icon",
     "label": "Icon"
    }
   ]
  }
 ],
 "72": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "user_height",
   "kind": "number",
   "label": "Height on Record",
   "default": "100"
  },
  {
   "property": "user_width",
   "kind": "number",
   "label": "Width on Record",
   "default": "100"
  },
  {
   "property": "hide_label",
   "kind": "checkbox",
   "label": "Hide Field Label",
   "default": 0
  }
 ],
 "75": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "require_address",
   "kind": "checkbox",
   "label": "Address",
   "default": 1
  },
  {
   "property": "require_postal_code",
   "kind": "checkbox",
   "label": "Postal Code",
   "default": 1
  },
  {
   "property": "require_country",
   "kind": "checkbox",
   "label": "Country",
   "default": 1
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "show_country",
   "kind": "checkbox",
   "label": "Show Country",
   "default": 0
  },
  {
   "property": "show_coordinates",
   "kind": "checkbox",
   "label": "Show Coordinates",
   "default": 0
  },
  {
   "property": "default_zoom_level",
   "kind": "number",
   "label": "Default Zoom Level",
   "default": "12"
  },
  {
   "property": "hide_map",
   "kind": "checkbox",
   "label": "Hide Map",
   "default": 0
  },
  {
   "property": "hint",
   "kind": "textarea",
   "label": "Hint",
   "default": ""
  }
 ],
 "76": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "display_style",
   "kind": "select",
   "label": "Display Style",
   "default": "masked_char",
   "choices": [
    {
     "value": "masked",
     "label": "Numeric"
    },
    {
     "value": "masked_char",
     "label": "Mixed"
    }
   ]
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  }
 ],
 "77": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "lookuplist_guid",
   "kind": "hidden",
   "label": "Use Lookup List",
   "default": ""
  },
  {
   "property": "lookuplist_id",
   "kind": "select",
   "label": "Use Lookup List",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  },
  {
   "property": "allow_other",
   "kind": "checkbox",
   "label": "Allow Other",
   "default": 0
  },
  {
   "property": "display_style",
   "kind": "select",
   "label": "Display Style",
   "default": "masked_char",
   "choices": [
    {
     "value": "masked",
     "label": "Numeric"
    },
    {
     "value": "masked_char",
     "label": "Mixed"
    }
   ]
  },
  {
   "property": "default_value",
   "kind": "text",
   "label": "Default Value",
   "default": ""
  },
  {
   "property": "clear_selection_enabled",
   "kind": "checkbox",
   "label": "Allow Clear Selection",
   "default": 0
  }
 ],
 "88": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "allowed_sites",
   "kind": "hidden",
   "label": "allowed sites",
   "default": ""
  },
  {
   "property": "allowed_programs",
   "kind": "hidden",
   "label": "allowed programs",
   "default": ""
  },
  {
   "property": "allowed_user_type",
   "kind": "radio",
   "label": "Allowed User Type",
   "default": "Standard",
   "choices": [
    {
     "value": "any",
     "label": "All User Types"
    },
    {
     "value": "Standard",
     "label": "Standard Users Only"
    },
    {
     "value": "Administrator",
     "label": "Admin Users Only"
    }
   ]
  },
  {
   "property": "clear_selection_enabled",
   "kind": "checkbox",
   "label": "Allow Clear Selection",
   "default": 0
  }
 ],
 "89": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "display_type",
   "kind": "select",
   "label": "Display Type",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    },
    {
     "value": "decimal",
     "label": "Decimal"
    },
    {
     "value": "numeric",
     "label": "Numeric"
    }
   ]
  },
  {
   "property": "query_id",
   "kind": "select",
   "label": "Query",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  },
  {
   "property": "manual_update",
   "kind": "checkbox",
   "label": "Manually",
   "default": 0
  },
  {
   "property": "load_update",
   "kind": "checkbox",
   "label": "When a record is opened",
   "default": 0
  },
  {
   "property": "new_update",
   "kind": "checkbox",
   "label": "When a record is created",
   "default": 0
  },
  {
   "property": "dynamic_update",
   "kind": "checkbox",
   "label": "When a dynamic value is changed",
   "default": 0
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  }
 ],
 "91": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "query_id",
   "kind": "select",
   "label": "Query",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "-- Please Select --"
    }
   ]
  },
  {
   "property": "manual_update",
   "kind": "checkbox",
   "label": "Manually",
   "default": 0
  },
  {
   "property": "load_update",
   "kind": "checkbox",
   "label": "When a record is opened",
   "default": 0
  },
  {
   "property": "new_update",
   "kind": "checkbox",
   "label": "When a record is created",
   "default": 0
  },
  {
   "property": "dynamic_update",
   "kind": "checkbox",
   "label": "When a dynamic value is changed",
   "default": 0
  },
  {
   "property": "field_width",
   "kind": "text",
   "label": "Field Width",
   "default": ""
  }
 ],
 "92": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "display_style",
   "kind": "radio",
   "label": "Display Style",
   "default": "d_m_y",
   "choices": [
    {
     "value": "d_m_y",
     "label": "Month, Day and Year"
    },
    {
     "value": "m_y",
     "label": "Month and Year"
    },
    {
     "value": "y",
     "label": "Year"
    }
   ]
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "min_year",
   "kind": "number",
   "label": "Minimum year (4 digits)",
   "default": "1970"
  },
  {
   "property": "max_year",
   "kind": "number",
   "label": "Maximum year (4 digits)",
   "default": "2030"
  },
  {
   "property": "default_date",
   "kind": "checkbox",
   "label": "Default to current date",
   "default": 0
  },
  {
   "property": "today_button",
   "kind": "checkbox",
   "label": "Show the 'Today' Button",
   "default": 0
  }
 ],
 "93": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "minimum_value",
   "kind": "text",
   "label": "Minimum Value",
   "default": ""
  },
  {
   "property": "maximum_value",
   "kind": "text",
   "label": "Maximum Value",
   "default": ""
  },
  {
   "property": "calc_field_0",
   "kind": "field",
   "label": "Initial Time",
   "default": "",
   "ref": "time"
  },
  {
   "property": "calc_field_1",
   "kind": "field",
   "label": "Follow-up Time",
   "default": "",
   "ref": "time"
  },
  {
   "property": "display_style",
   "kind": "select",
   "label": "Display Style",
   "default": "minute",
   "choices": [
    {
     "value": "minute",
     "label": "minutes"
    },
    {
     "value": "hour",
     "label": "hours"
    }
   ]
  }
 ],
 "100": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "location_region",
   "kind": "select",
   "label": "Format",
   "default": "US",
   "choices": [
    {
     "value": "US",
     "label": "United States"
    },
    {
     "value": "CA",
     "label": "Canada"
    },
    {
     "value": "UK",
     "label": "United Kingdom"
    },
    {
     "value": "AU",
     "label": "Australia"
    }
   ]
  },
  {
   "property": "show_address",
   "kind": "checkbox",
   "label": "Street Address",
   "default": 0
  },
  {
   "property": "require_address",
   "kind": "checkbox",
   "label": "Require address",
   "default": 0
  },
  {
   "property": "show_premise",
   "kind": "checkbox",
   "label": "Building/Unit",
   "default": 0
  },
  {
   "property": "require_premise",
   "kind": "checkbox",
   "label": "Require premise",
   "default": 0
  },
  {
   "property": "show_neighborhood",
   "kind": "checkbox",
   "label": "Neighborhood",
   "default": 0
  },
  {
   "property": "require_neighborhood",
   "kind": "checkbox",
   "label": "Require neighborhood",
   "default": 0
  },
  {
   "property": "show_locality",
   "kind": "checkbox",
   "label": "City",
   "default": 0
  },
  {
   "property": "require_locality",
   "kind": "checkbox",
   "label": "Require city",
   "default": 0
  },
  {
   "property": "show_administrative_area_1",
   "kind": "checkbox",
   "label": "State",
   "default": 0
  },
  {
   "property": "require_administrative_area_1",
   "kind": "checkbox",
   "label": "Require state",
   "default": 0
  },
  {
   "property": "show_administrative_area_2",
   "kind": "checkbox",
   "label": "County",
   "default": 0
  },
  {
   "property": "require_administrative_area_2",
   "kind": "checkbox",
   "label": "Require county",
   "default": 0
  },
  {
   "property": "show_postal_code",
   "kind": "checkbox",
   "label": "Zip Code",
   "default": 0
  },
  {
   "property": "require_postal_code",
   "kind": "checkbox",
   "label": "Require zip code",
   "default": 0
  },
  {
   "property": "show_country",
   "kind": "checkbox",
   "label": "Country",
   "default": 0
  },
  {
   "property": "require_country",
   "kind": "checkbox",
   "label": "Require country",
   "default": 0
  },
  {
   "property": "show_coordinates",
   "kind": "checkbox",
   "label": "GeoLocation",
   "default": 0
  },
  {
   "property": "require_geolocation",
   "kind": "checkbox",
   "label": "Require geolocation",
   "default": 0
  }
 ],
 "101": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  },
  {
   "property": "smart_preset_id",
   "kind": "select",
   "label": "Smart Field Presets",
   "default": "",
   "choices": [
    {
     "value": "",
     "label": "--Please Select--"
    }
   ]
  }
 ],
 "102": [
  {
   "property": "restricted_description",
   "kind": "text",
   "label": "Restricted Description",
   "default": ""
  },
  {
   "property": "secure_field",
   "kind": "checkbox",
   "label": "Secure Field (role permissions required to view information)",
   "default": 0
  }
 ]
},
};

/**
 * Settings that Apricot stores on these types (read from fields made in the designer) but that the
 * panel the toolkit learns from doesn't have. Shown in their own group, marked untested.
 */
export const EXTRA_SETTINGS: Record<string, AlphaPropDef[]> = {
  "40": [
    { property: "replyto_address", kind: "text", label: "Reply-To Address", default: "" },
    { property: "recipients", kind: "text", label: "Recipients", default: "" },
    { property: "subject", kind: "textarea", label: "Subject", default: "" },
    { property: "email_body", kind: "textarea", label: "Email Body", default: "" },
    { property: "remove_link_from_email", kind: "checkbox", label: "Remove Link from Email", default: 0 },
    { property: "on_create", kind: "checkbox", label: "Send on Create", default: 0 },
    { property: "on_update", kind: "checkbox", label: "Send on Update", default: 0 },
    { property: "on_import", kind: "checkbox", label: "Send on Import", default: 0 },
    { property: "on_field", kind: "text", label: "Send When This Field Changes", default: "" },
    { property: "filter_statement", kind: "text", label: "Filter Statement", default: "" },
    { property: "attach_files", kind: "text", label: "Attach Files", default: "" },
  ],
  "70": [
    { property: "locking_program_0", kind: "text", label: "Locking Program ID", default: "" },
    { property: "unlocking_program_0", kind: "text", label: "Unlocking Program ID", default: "" },
  ],
};
