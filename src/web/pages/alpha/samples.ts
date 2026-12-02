// ALPHA: the sample forms that come with the toolkit, on the Forms page. They're part of the program, not
// the user's data, so they can't be deleted; "Make a copy" makes a saved form from one.
//
// Made from forms in a Sandbox and cleaned for any organization: new GUIDs, no IDs of other forms, fields,
// lookup lists, sites or queries. Links and Auto Populate ask for their form and field in the copy, and the
// Tier 2 samples ask for their parent form.
import type { Design } from "./layout";

export interface SampleForm {
  id: string;
  name: string;
  summary: string;
  design: Design;
}

export const SAMPLE_FORMS: SampleForm[] = [
 {
  "id": "student-profile",
  "name": "Student Profile",
  "summary": "A Tier 1 profile with demographics, contacts, addresses, choices, attachments and a Link.",
  "design": {
   "name": "Student Profile",
   "parentId": 0,
   "tier2": false,
   "sections": [
    {
     "id": "s1",
     "name": "Student Demographic Information",
     "rows": [
      [
       {
        "id": "f1",
        "guid": "483df95b-bd5b-45c7-acec-76e934da98aa",
        "label": "Student Name",
        "type": 5,
        "required": true,
        "duplicate": true,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": true,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "display_style": "first"
        }
       },
       {
        "id": "f2",
        "guid": "24661ee3-c66c-4f2f-be89-156c918c0ebf",
        "label": "Date of Birth",
        "type": 17,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": true,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "0",
         "earliest_allowed": "any",
         "earliest_custom_date": "2016-10-31",
         "latest_allowed": "today",
         "latest_custom_date": "2016-10-31",
         "allow_edit": "1"
        }
       }
      ],
      [
       {
        "id": "f3",
        "guid": "e2226c09-5465-43dd-91ba-a410644475fb",
        "label": "<p>Complete this profile when a student enrolls.</p>",
        "type": 28,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": ""
        }
       },
       {
        "id": "f4",
        "guid": "7b264d88-59ec-4c0b-a43c-fa2b76a0c92f",
        "label": "Preferred Name",
        "type": 1,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field-width": "",
         "default_value": "",
         "char_limit": "500",
         "hint": ""
        }
       }
      ],
      [
       {
        "id": "f5",
        "guid": "f8a3300c-7d2e-4b55-b103-89da75eed60b",
        "label": "Student ID",
        "type": 2,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": true,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_value": "0",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       },
       {
        "id": "f6",
        "guid": "d386ea29-ce67-403f-afed-4eecd24a5f3c",
        "label": "Gender",
        "type": 22,
        "required": true,
        "duplicate": false,
        "options": [
         "Male",
         "Female",
         "Don't Know/Refused to answer",
         "N/A",
         "Other"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f7",
        "guid": "92bb79a3-1ff3-4d11-b491-9c3deacf9974",
        "label": "Enrollment Date",
        "type": 17,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "1",
         "earliest_allowed": "any",
         "earliest_custom_date": "2021-05-18",
         "latest_allowed": "any",
         "latest_custom_date": "2021-05-18",
         "allow_edit": "1"
        }
       },
       {
        "id": "f8",
        "guid": "f265d800-f83e-45dc-8b13-97d60ecdc7d5",
        "label": "Grade Level",
        "type": 2,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_value": "",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       }
      ],
      [
       {
        "id": "f9",
        "guid": "4440612c-6598-4855-a300-1f23aa040e9a",
        "label": "Race",
        "type": 22,
        "required": true,
        "duplicate": false,
        "options": [
         "African American",
         "Asian",
         "Bi-racial",
         "Caucasian",
         "Hawaiian or Pacific Islander",
         "Multi-Racial",
         "Native American",
         "Other",
         "Don't Know/Refused to answer",
         "N/A"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       },
       {
        "id": "f10",
        "guid": "a90a9b06-22ab-4251-99f2-e36efa1f2df7",
        "label": "Ethnicity",
        "type": 22,
        "required": true,
        "duplicate": false,
        "options": [
         "Hispanic",
         "Non-Hispanic",
         "Don't Know/Refused to answer",
         "N/A"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f11",
        "guid": "564c89b0-b54e-4c9b-8300-b8661381dd40",
        "label": "Allergies",
        "type": 22,
        "required": false,
        "duplicate": false,
        "options": [
         "Peanut Butter",
         "Pollen",
         "Cedar",
         "Strawberries",
         "Bananas"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       },
       {
        "id": "f12",
        "guid": "278aa5f8-e86d-4962-8812-298ffb379e95",
        "label": "Medical Notes",
        "type": 4,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field_width": "",
         "word_limit": "",
         "char_limit": "",
         "hint": "Notes"
        }
       }
      ],
      [
       {
        "id": "f13",
        "guid": "bfb15b83-a6ef-4ab2-9a1a-2dee3a4f9bd8",
        "label": "Primary Language",
        "type": 22,
        "required": true,
        "duplicate": false,
        "options": [
         "Spanish",
         "English",
         "Don't Know/Refused to answer",
         "N/A"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "1",
         "secure_field": "0",
         "default_value": ""
        }
       },
       {
        "id": "f14",
        "guid": "3f9e1639-f7b6-4120-be11-7f6a5bad1e69",
        "label": "Secondary Language",
        "type": 22,
        "required": false,
        "duplicate": false,
        "options": [
         "Spanish",
         "English",
         "Don't Know/Refused to answer",
         "N/A"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "1",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f15",
        "guid": "fb05547c-16bf-4abf-a54f-ef61e4c51e54",
        "label": "Cell Phone",
        "type": 19,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "phone_type": "US"
        }
       },
       {
        "id": "f16",
        "guid": "748f3e0b-3418-4edc-8e9a-0da9e37e29ac",
        "label": "Home Phone",
        "type": 19,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "phone_type": "US"
        }
       }
      ],
      [
       {
        "id": "f17",
        "guid": "781139bb-4d57-4c52-adb4-1d1b9cf6f412",
        "label": "Home Address",
        "type": 69,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "require_line1": "1",
         "require_line2": "0",
         "require_city": "1",
         "require_state": "0",
         "require_county": "0",
         "require_zip": "1",
         "require_country": "0",
         "require_neighborhood": "0",
         "secure_field": "0",
         "show_neighborhood": "0",
         "show_country": "0",
         "show_coordinates": "0",
         "default_zoom_level": "12",
         "hide_map": "0"
        }
       },
       {
        "id": "f18",
        "guid": "288982fa-7c70-4bd2-81c0-e877115d4570",
        "label": "Email",
        "type": 11,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0"
        }
       }
      ],
      [
       {
        "id": "f19",
        "guid": "d4c70ae0-d12d-469c-828e-7a0156bda3b3",
        "label": "Authorized Pick-Up Person",
        "type": 5,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "display_style": "auto"
        }
       },
       {
        "id": "f20",
        "guid": "7938ef57-dfe7-4573-a853-abe79e938a9b",
        "label": "Relationship to Student",
        "type": 22,
        "required": false,
        "duplicate": false,
        "options": [
         "Parent",
         "Legal Guardian",
         "Sibling",
         "Friend",
         "Other Family Member"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "1",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f21",
        "guid": "066105a4-5ec8-4587-b4c3-4d5d6f86c7cc",
        "label": "Guardian Signature",
        "type": 61,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "time_type": "24",
         "field_width": "",
         "signature_type": ""
        }
       },
       {
        "id": "f22",
        "guid": "1e7f5c4f-ef5b-43a4-9d5d-fe09d595fb2d",
        "label": "Case Manager",
        "type": 88,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allowed_user_type": "Standard",
         "clear_selection_enabled": "0"
        }
       }
      ],
      [
       {
        "id": "f23",
        "guid": "8f7f6b1a-9172-4804-a9fb-605084bc6c72",
        "label": "Outcome Areas",
        "type": 22,
        "required": false,
        "duplicate": false,
        "options": [
         "Kindergarten Readiness",
         "Early Grade Reading",
         "Middle Grade Math",
         "High School Graduation",
         "Post-Secondary Enrollment",
         "Post-Secondary Completion"
        ],
        "settings": {
         "searchable": true,
         "quickView": false,
         "hidden": true,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       },
       {
        "id": "f24",
        "guid": "e7c258b2-f766-48e7-ad5c-2ef86e914ddf",
        "label": "Household Income",
        "type": 24,
        "required": false,
        "duplicate": false,
        "options": [
         "Less than $20,000",
         "$20,000 - $49,999",
         "$50,000 - $74,999",
         "$75,000 - $99,999",
         "Over $100,000",
         "Unknown",
         "Declined to Answer"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": "",
         "clear_selection_enabled": "0"
        }
       }
      ],
      [
       {
        "id": "f25",
        "guid": "8ac11355-fec5-4a28-b559-0951645e41a2",
        "label": "Readiness Score",
        "type": 2,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_value": "",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       },
       {
        "id": "f26",
        "guid": "b57f84b9-2efc-43e8-ac7b-395f27930083",
        "label": "Assessment Score",
        "type": 2,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_value": "",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       }
      ],
      [
       {
        "id": "f27",
        "guid": "d8fe746f-bf04-4deb-9c71-f4237873fa40",
        "label": "Enrollment Form",
        "type": 29,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0"
        }
       },
       {
        "id": "f28",
        "guid": "09475c37-e7ab-4795-a084-98e7896c3052",
        "label": "Student Photo",
        "type": 72,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "user_height": "100",
         "user_width": "100",
         "hide_label": "0"
        }
       }
      ],
      [
       {
        "id": "f29",
        "guid": "ade61bbb-b4d1-4782-9cbd-b9ee588b5932",
        "label": "Consent Form",
        "type": 29,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0"
        }
       },
       {
        "id": "f30",
        "guid": "601240a8-9e1b-4d2c-b805-6b47118ef966",
        "label": "Consent Date",
        "type": 17,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "1",
         "earliest_allowed": "any",
         "earliest_custom_date": "2026-06-25",
         "latest_allowed": "any",
         "latest_custom_date": "2026-06-25",
         "allow_edit": "1"
        }
       }
      ],
      [
       {
        "id": "f31",
        "guid": "56e26716-2903-498f-91a7-f3d9fe24dc8f",
        "label": "School Engagement",
        "type": 62,
        "required": false,
        "duplicate": false,
        "options": [
         "a|1",
         "b|2",
         "c|23"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_value": "",
         "clear_selection_enabled": "0"
        }
       },
       {
        "id": "f32",
        "guid": "ec34f269-8b9a-4a4d-af24-e7e0fbec41e7",
        "label": "Photo Release",
        "type": 77,
        "required": false,
        "duplicate": false,
        "options": [
         "a|1",
         "b|33"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": "",
         "clear_selection_enabled": "0"
        }
       }
      ],
      [
       {
        "id": "f33",
        "guid": "93cc8293-42d6-43d6-ba17-613acf1ff25a",
        "label": "School Address",
        "type": 69,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "require_line1": "1",
         "require_line2": "0",
         "require_city": "1",
         "require_state": "1",
         "require_county": "0",
         "require_zip": "1",
         "require_country": "0",
         "require_neighborhood": "1",
         "secure_field": "0",
         "show_neighborhood": "1",
         "show_country": "0",
         "show_coordinates": "1",
         "default_zoom_level": "12",
         "hide_map": "0"
        }
       }
      ]
     ]
    },
    {
     "id": "s2",
     "name": "Semester Profiles",
     "rows": [
      [
       {
        "id": "f34",
        "guid": "253f9c5f-409e-47c4-8833-6b3bcb8c64d6",
        "label": "Semester Profiles",
        "type": 38,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allowed_base_links": "1",
         "allowed_target_links": "1",
         "page_limit": "5",
         "same_folder_link": "0",
         "wizard_style": "0",
         "show_assoc": "1",
         "show_desc": "0",
         "desc_label": "Description"
        }
       }
      ]
     ]
    }
   ],
   "formProps": {
    "description": "Profile for all students",
    "can_copy": 1,
    "is_reporting_data_source": 1,
    "form_logic_enabled": 1,
    "allow_draft_records": 1,
    "is_visible_in_mobile": 1,
    "program_assignment_type": "2",
    "record_name_field_guid": "483df95b-bd5b-45c7-acec-76e934da98aa"
   }
  }
 },
 {
  "id": "attendance",
  "name": "Attendance",
  "summary": "A Tier 2 attendance record with radio buttons and a visit count.",
  "design": {
   "name": "Attendance",
   "parentId": 0,
   "tier2": true,
   "sections": [
    {
     "id": "s1",
     "name": "Main",
     "rows": [
      [
       {
        "id": "f1",
        "guid": "d4f9da1d-3911-4e92-a5ab-8162f5031aef",
        "label": "Attendance Date",
        "type": 17,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": true,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "0",
         "earliest_allowed": "any",
         "earliest_custom_date": "2019-02-01",
         "latest_allowed": "any",
         "latest_custom_date": "2019-02-01",
         "allow_edit": "1"
        }
       }
      ],
      [
       {
        "id": "f2",
        "guid": "71969b31-dc9b-4a6d-bdff-27602555ca33",
        "label": "Attendance Status",
        "type": 22,
        "required": true,
        "duplicate": false,
        "options": [
         "Present",
         "Absent"
        ],
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": true,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f3",
        "guid": "6a2ba530-b4a4-4602-bc24-4405f5da6e38",
        "label": "Comments",
        "type": 4,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field_width": "",
         "word_limit": "",
         "char_limit": "",
         "hint": "Notes"
        }
       }
      ]
     ]
    },
    {
     "id": "s2",
     "name": "Providers Seen",
     "rows": [
      [
       {
        "id": "f4",
        "guid": "8dceeb6f-8e17-4cf9-aa54-b7f4a5af1acc",
        "label": "Provider Type",
        "type": 24,
        "required": true,
        "duplicate": false,
        "options": [
         "OBGYN",
         "Midwife",
         "Doula",
         "Social Worker",
         "Psychiatrist",
         "Therapist",
         "Maternal Fetal Health Specialist"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f5",
        "guid": "79d84fcf-6880-46fb-affa-e6ac002c6462",
        "label": "Type of Visit",
        "type": 24,
        "required": true,
        "duplicate": false,
        "options": [
         "In Office",
         "In Home",
         "Telehealth",
         "Group"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f6",
        "guid": "d251d1aa-a12b-40fd-9e03-a53fdcaae38e",
        "label": "Referral Made?",
        "type": 24,
        "required": false,
        "duplicate": false,
        "options": [
         "Yes",
         "No"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f7",
        "guid": "cb128f8a-0389-4e87-92d3-396208d69ceb",
        "label": "Number of Visits",
        "type": 2,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_value": "",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       }
      ]
     ]
    }
   ],
   "formProps": {
    "record_name_field_guid": "d4f9da1d-3911-4e92-a5ab-8162f5031aef"
   }
  }
 },
 {
  "id": "semester-grades-report",
  "name": "Semester Grades Report",
  "summary": "A Tier 2 report with masked dropdowns and chains of calculations, plus Link and Auto Populate.",
  "design": {
   "name": "Semester Grades Report",
   "parentId": 0,
   "tier2": true,
   "sections": [
    {
     "id": "s1",
     "name": "Semester",
     "rows": [
      [
       {
        "id": "f1",
        "guid": "6e031f1f-aa2f-4fbc-83be-71a0e36a4d0a",
        "label": "Date Entered",
        "type": 17,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "default_date": "1",
         "earliest_allowed": "any",
         "earliest_custom_date": "2018-02-15",
         "latest_allowed": "any",
         "latest_custom_date": "2018-02-15",
         "allow_edit": "1"
        }
       }
      ],
      [
       {
        "id": "f2",
        "guid": "dfad1876-d279-4749-863a-27b18444779d",
        "label": "Semester Profile",
        "type": 38,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allowed_base_links": "1",
         "allowed_target_links": "1",
         "page_limit": "5",
         "same_folder_link": "1",
         "wizard_style": "0",
         "show_assoc": "0",
         "show_desc": "0",
         "desc_label": "Description"
        }
       }
      ],
      [
       {
        "id": "f3",
        "guid": "b4a40cc4-7ed0-4229-8abc-89e16038fbba",
        "label": "Semester Start Date",
        "type": 64,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "linking_field_guid": "dfad1876-d279-4749-863a-27b18444779d",
         "auto_update": "1"
        }
       }
      ],
      [
       {
        "id": "f4",
        "guid": "17fe5309-e14f-419c-90ac-8d93d30e400d",
        "label": "Semester End Date",
        "type": 64,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "linking_field_guid": "dfad1876-d279-4749-863a-27b18444779d",
         "auto_update": "1"
        }
       }
      ]
     ]
    },
    {
     "id": "s2",
     "name": "Math",
     "rows": [
      [
       {
        "id": "f5",
        "guid": "dc0c2840-4273-45f4-9625-2d75302dc197",
        "label": "Math Quizzes",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f6",
        "guid": "88342752-996c-450d-8ba7-2fb1c9132a2f",
        "label": "Math Homework",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f7",
        "guid": "6e84181e-a6dc-47f8-a02b-3c9626d3284e",
        "label": "Math Tests",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f8",
        "guid": "bf89788c-0c23-4f30-a8ba-c15cc198436f",
        "label": "Math Sum",
        "type": 45,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": true,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "dc0c2840-4273-45f4-9625-2d75302dc197",
         "calc_field_1": "88342752-996c-450d-8ba7-2fb1c9132a2f",
         "calc_field_2": "6e84181e-a6dc-47f8-a02b-3c9626d3284e"
        }
       }
      ],
      [
       {
        "id": "f9",
        "guid": "e779c23d-5690-43fd-903b-26ed92cc4b9e",
        "label": "Math Average",
        "type": 48,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "bf89788c-0c23-4f30-a8ba-c15cc198436f",
         "calc_field_1": "fb0144f4-f822-45dc-83dc-628f32332188"
        }
       }
      ]
     ]
    },
    {
     "id": "s3",
     "name": "History",
     "rows": [
      [
       {
        "id": "f10",
        "guid": "8e17e157-1e3f-4fbb-b47a-b8be1a013406",
        "label": "History Quizzes",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f11",
        "guid": "b127ad4a-1261-44f6-9424-b5e922cbd33f",
        "label": "History Homework",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f12",
        "guid": "1b7ef47a-00ad-4de2-8ee8-cb1a28c1816c",
        "label": "History Tests",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f13",
        "guid": "1662bcc8-88ee-4099-b41e-c01086c90cd2",
        "label": "History Sum",
        "type": 45,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": true,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "8e17e157-1e3f-4fbb-b47a-b8be1a013406",
         "calc_field_1": "b127ad4a-1261-44f6-9424-b5e922cbd33f",
         "calc_field_2": "1b7ef47a-00ad-4de2-8ee8-cb1a28c1816c"
        }
       }
      ],
      [
       {
        "id": "f14",
        "guid": "ccd92e6d-4f7d-4026-91ab-cc751320a13f",
        "label": "History Average",
        "type": 48,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "1662bcc8-88ee-4099-b41e-c01086c90cd2",
         "calc_field_1": "fb0144f4-f822-45dc-83dc-628f32332188"
        }
       }
      ]
     ]
    },
    {
     "id": "s4",
     "name": "English",
     "rows": [
      [
       {
        "id": "f15",
        "guid": "4f7233f9-a974-4f1d-a026-91b1b328ac0f",
        "label": "English Quizzes",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f16",
        "guid": "e7b40d1d-a7c7-43c4-90a8-fe156a2d6291",
        "label": "English Homework",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f17",
        "guid": "7edef787-0544-4486-a095-87bc3aec2847",
        "label": "English Tests",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f18",
        "guid": "53e0d092-a555-4cab-9a8a-5aa4342dd387",
        "label": "English Sum",
        "type": 45,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": true,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "e7b40d1d-a7c7-43c4-90a8-fe156a2d6291",
         "calc_field_1": "4f7233f9-a974-4f1d-a026-91b1b328ac0f",
         "calc_field_2": "7edef787-0544-4486-a095-87bc3aec2847"
        }
       }
      ],
      [
       {
        "id": "f19",
        "guid": "286b6cc2-baba-49f7-8eef-405fbcd32753",
        "label": "English Average",
        "type": 48,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "53e0d092-a555-4cab-9a8a-5aa4342dd387",
         "calc_field_1": "fb0144f4-f822-45dc-83dc-628f32332188"
        }
       }
      ]
     ]
    },
    {
     "id": "s5",
     "name": "Science",
     "rows": [
      [
       {
        "id": "f20",
        "guid": "ae236015-c841-4cbd-a3ba-cc3192911e93",
        "label": "Science Quizzes",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f21",
        "guid": "b640e70e-0309-4295-92e6-0a017ed1a1d6",
        "label": "Science Homework",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f22",
        "guid": "37316901-4533-4704-b670-57b0da851de8",
        "label": "Science Tests",
        "type": 76,
        "required": false,
        "duplicate": false,
        "options": [
         "A|4",
         "B|3",
         "C|2",
         "D|1"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "display_style": "masked_char",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f23",
        "guid": "41247dc7-e73e-49dd-bd4a-31fe8bbc2d09",
        "label": "Science Sum",
        "type": 45,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": true,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "ae236015-c841-4cbd-a3ba-cc3192911e93",
         "calc_field_1": "b640e70e-0309-4295-92e6-0a017ed1a1d6",
         "calc_field_2": "37316901-4533-4704-b670-57b0da851de8"
        }
       }
      ],
      [
       {
        "id": "f24",
        "guid": "fa5d8593-441c-4574-96dd-06228b0dd89a",
        "label": "Science Average",
        "type": 48,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "41247dc7-e73e-49dd-bd4a-31fe8bbc2d09",
         "calc_field_1": "fb0144f4-f822-45dc-83dc-628f32332188"
        }
       }
      ]
     ]
    },
    {
     "id": "s6",
     "name": "Final Grade Average",
     "rows": [
      [
       {
        "id": "f25",
        "guid": "349f7aeb-aea5-4cb1-a402-b4d414dd6c07",
        "label": "Sum of Subject Averages",
        "type": 45,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": true,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "286b6cc2-baba-49f7-8eef-405fbcd32753",
         "calc_field_1": "ccd92e6d-4f7d-4026-91ab-cc751320a13f",
         "calc_field_2": "e779c23d-5690-43fd-903b-26ed92cc4b9e",
         "calc_field_3": "fa5d8593-441c-4574-96dd-06228b0dd89a"
        }
       }
      ],
      [
       {
        "id": "f26",
        "guid": "dbd5a4ae-1434-4689-b5aa-441cfa3eb3d1",
        "label": "Number of Subjects",
        "type": 2,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "default_value": "04",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       }
      ],
      [
       {
        "id": "f27",
        "guid": "9c8b8653-7ab4-47d2-8454-97eabfb277c6",
        "label": "Average Grade",
        "type": 48,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "349f7aeb-aea5-4cb1-a402-b4d414dd6c07",
         "calc_field_1": "dbd5a4ae-1434-4689-b5aa-441cfa3eb3d1"
        }
       }
      ],
      [
       {
        "id": "f28",
        "guid": "fb0144f4-f822-45dc-83dc-628f32332188",
        "label": "Grades per Subject",
        "type": 2,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "default_value": "03",
         "minimum_value": "",
         "maximum_value": "",
         "hint": ""
        }
       }
      ]
     ]
    }
   ],
   "formProps": {}
  }
 },
 {
  "id": "semester-profile",
  "name": "Semester Profile",
  "summary": "A Tier 2 semester record with dates, an image and checkbox lists.",
  "design": {
   "name": "Semester Profile",
   "parentId": 0,
   "tier2": true,
   "sections": [
    {
     "id": "s1",
     "name": "Main",
     "rows": [
      [
       {
        "id": "f1",
        "guid": "d0fc2fc5-a664-4de0-b6bc-4a93a65d7484",
        "label": "Student Photo",
        "type": 72,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "user_height": "100",
         "user_width": "100",
         "hide_label": "0"
        }
       },
       {
        "id": "f2",
        "guid": "062db2b9-f89f-47e6-8463-9b515568764d",
        "label": "Semester Start Date",
        "type": 17,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "0",
         "earliest_allowed": "any",
         "earliest_custom_date": "2018-02-14",
         "latest_allowed": "any",
         "latest_custom_date": "2018-02-14",
         "allow_edit": "1"
        }
       },
       {
        "id": "f3",
        "guid": "c499b7ef-1cda-4156-b53d-35bb43899c02",
        "label": "Semester End Date",
        "type": 17,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "0",
         "earliest_allowed": "any",
         "earliest_custom_date": "2018-02-14",
         "latest_allowed": "any",
         "latest_custom_date": "2018-02-14",
         "allow_edit": "1"
        }
       },
       {
        "id": "f4",
        "guid": "79f708b5-d668-4520-b2c8-416c5b919a55",
        "label": "Homeroom Teacher",
        "type": 1,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field-width": "",
         "default_value": "",
         "char_limit": "",
         "hint": ""
        }
       },
       {
        "id": "f5",
        "guid": "f6b0a244-52f6-4ccf-b211-5f314dc6a627",
        "label": "Semester Goals",
        "type": 4,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field_width": "",
         "word_limit": "",
         "char_limit": "",
         "hint": "Notes"
        }
       }
      ]
     ]
    },
    {
     "id": "s2",
     "name": "School Activities",
     "rows": [
      [
       {
        "id": "f6",
        "guid": "3d966062-0c1e-431e-88d6-5f2d485764b4",
        "label": "Academic Activities",
        "type": 26,
        "required": false,
        "duplicate": false,
        "options": [
         "Model UN",
         "Debate Club",
         "Future Problem Solvers",
         "Scholars Bowl",
         "Math Team",
         "Science Club",
         "Spanish Club"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "1",
         "secure_field": "0",
         "default_value": ""
        }
       },
       {
        "id": "f7",
        "guid": "1c9f66e2-9cf5-4d29-a174-6c12b50e2fd2",
        "label": "Sports Activities",
        "type": 26,
        "required": false,
        "duplicate": false,
        "options": [
         "Baseball",
         "Cross Country",
         "Football",
         "Golf",
         "Soccer",
         "Softball",
         "Tennis",
         "Track",
         "Volleyball"
        ],
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ]
     ]
    }
   ],
   "formProps": {
    "can_copy": 1,
    "is_reporting_data_source": 1,
    "allow_draft_records": 1,
    "is_visible_in_mobile": 1,
    "program_assignment_type": "2"
   }
  }
 },
 {
  "id": "service-activities",
  "name": "Service Activities",
  "summary": "A Tier 2 service log with times, a duration calculation, a multi-select and a User List.",
  "design": {
   "name": "Service Activities",
   "parentId": 0,
   "tier2": true,
   "sections": [
    {
     "id": "s1",
     "name": "Main",
     "rows": [
      [
       {
        "id": "f1",
        "guid": "44c8cb38-a774-4f97-bbc5-445b8bd01872",
        "label": "Start Time",
        "type": 30,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "time_type": "12",
         "show_now": "0",
         "default_to_now": "0"
        }
       },
       {
        "id": "f2",
        "guid": "5eb40517-cd04-4d15-bf46-104cafeb0ad8",
        "label": "End Time",
        "type": 30,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "time_type": "12",
         "show_now": "0",
         "default_to_now": "0"
        }
       }
      ],
      [
       {
        "id": "f3",
        "guid": "63a1ee2c-c91e-45d8-a66c-2e3168b9fd77",
        "label": "Service Provided",
        "type": 23,
        "required": true,
        "duplicate": false,
        "options": [
         "Transitional Housing",
         "Consultation",
         "Email",
         "Mental Health",
         "Indirect",
         "Advocacy",
         "Employment Assistance",
         "Financial Assistance",
         "Crisis Intervention",
         "Training",
         "Outreach",
         "Medical",
         "Family Therapy",
         "Education",
         "Housing",
         "Employment",
         "Intake",
         "Clothing",
         "Home Visit",
         "Assessment",
         "Referral",
         "Clothing Allowance",
         "Family Coaching",
         "Resource Session",
         "School Supplies",
         "Transportation",
         "Job Search Supports",
         "Legal Assistance",
         "Utility Assistance",
         "Case Management",
         "Food Pantry",
         "Phone Call",
         "Group Counseling",
         "Individual Counseling"
        ],
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       },
       {
        "id": "f4",
        "guid": "dbff8422-f004-4f17-93d5-48e5fe0ef1df",
        "label": "Duration",
        "type": 93,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "minimum_value": "",
         "maximum_value": "",
         "calc_field_0": "44c8cb38-a774-4f97-bbc5-445b8bd01872",
         "calc_field_1": "5eb40517-cd04-4d15-bf46-104cafeb0ad8",
         "display_style": "hour"
        }
       }
      ],
      [
       {
        "id": "f5",
        "guid": "f8eb77dd-d5db-48f4-be2b-2619b757a66e",
        "label": "Service Provider",
        "type": 88,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allowed_user_type": "any"
        }
       },
       {
        "id": "f6",
        "guid": "ae6feb4c-629a-4400-9662-a9fe23d22400",
        "label": "Service Note",
        "type": 4,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field_width": "",
         "word_limit": "",
         "char_limit": "",
         "hint": "Notes"
        }
       }
      ]
     ]
    }
   ],
   "formProps": {
    "allow_draft_records": 1,
    "is_visible_in_mobile": 1,
    "program_assignment_type": "1"
   }
  }
 },
 {
  "id": "goal-check-in",
  "name": "Goal Check-In",
  "summary": "A Tier 2 check-in with Milestones/Goals.",
  "design": {
   "name": "Goal Check-In",
   "parentId": 0,
   "tier2": true,
   "sections": [
    {
     "id": "s1",
     "name": "Basic Information",
     "rows": [
      [
       {
        "id": "f1",
        "guid": "696dd652-26fb-4362-b460-f96ea21ca908",
        "label": "Today's Date",
        "type": 17,
        "required": true,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "default_date": "1",
         "earliest_allowed": "any",
         "earliest_custom_date": "2019-07-18",
         "latest_allowed": "any",
         "latest_custom_date": "2019-07-18",
         "allow_edit": "1"
        }
       }
      ],
      [
       {
        "id": "f2",
        "guid": "a9d20506-2091-4477-b28c-ba8fb1e338f4",
        "label": "Goal Status",
        "type": 22,
        "required": true,
        "duplicate": false,
        "options": [
         "In Progress",
         "Abandoned"
        ],
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "allow_other": "0",
         "secure_field": "0",
         "default_value": ""
        }
       }
      ]
     ]
    },
    {
     "id": "s2",
     "name": "Goal Progress",
     "rows": [
      [
       {
        "id": "f3",
        "guid": "7aac85f0-98d2-40fe-b665-12935e416f88",
        "label": "Check-In Status",
        "type": 31,
        "required": false,
        "duplicate": false,
        "options": [
         "|10",
         "|9",
         "|8",
         "|7",
         "|6",
         "|5",
         "No Progress Made|4",
         "On Hold|3",
         "Fallen Behind|2",
         "On Track|1"
        ],
        "settings": {
         "searchable": true,
         "quickView": true,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "default_value": ""
        }
       }
      ],
      [
       {
        "id": "f4",
        "guid": "262eed06-7b51-4c77-b5ea-40a98c014911",
        "label": "Check-In Notes",
        "type": 4,
        "required": false,
        "duplicate": false,
        "settings": {
         "searchable": false,
         "quickView": false,
         "hidden": false,
         "readOnly": false,
         "clearOnCopy": false,
         "restricted": false,
         "tooltip": "",
         "referenceTag": "",
         "externalId": ""
        },
        "props": {
         "restricted_description": "",
         "secure_field": "0",
         "field_width": "",
         "word_limit": "",
         "char_limit": "",
         "hint": "Notes"
        }
       }
      ]
     ]
    }
   ],
   "formProps": {
    "description": "Progress on a student's goals",
    "hide_from_docfolder": 1,
    "record_name_field_guid": "696dd652-26fb-4362-b460-f96ea21ca908"
   }
  }
 }
];
