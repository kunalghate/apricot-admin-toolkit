# Example specs

Print any of them with `example tier1`, `example tier2` or `example both`.

## A Tier 1 form (with options that need answers)

```json
{
 "forms": [
  {
   "name": "Client Intake",
   "description": "First contact with a new client.",
   "recordName": "Client Name",
   "settings": {
    "Allow Drafts": true
   },
   "sections": [
    {
     "name": "About the client",
     "rows": [
      [
       {
        "label": "Client Name",
        "type": "Name",
        "required": true,
        "duplicate": true
       },
       {
        "label": "Date of Birth",
        "type": "Date",
        "required": true,
        "duplicate": true
       }
      ],
      [
       {
        "label": "Phone",
        "type": "Phone",
        "settings": {
         "phone_type": "US"
        }
       },
       {
        "label": "Email",
        "type": "Email"
       }
      ],
      [
       {
        "label": "Home Address",
        "type": "Address Lookup"
       }
      ],
      [
       {
        "label": "Preferred Language",
        "type": "Dropdown",
        "options": "unknown",
        "source": "closed dropdown in the screenshot",
        "note": "The screenshot shows only \"English\"."
       },
       {
        "label": "State of Residence",
        "type": "Dropdown",
        "options": {
         "proposed": [
          "Alabama",
          "Alaska",
          "Arizona",
          "Arkansas",
          "California",
          "Colorado",
          "Connecticut",
          "Delaware",
          "District of Columbia",
          "Florida",
          "Georgia",
          "Hawaii",
          "Idaho",
          "Illinois",
          "Indiana",
          "Iowa",
          "Kansas",
          "Kentucky",
          "Louisiana",
          "Maine",
          "Maryland",
          "Massachusetts",
          "Michigan",
          "Minnesota",
          "Mississippi",
          "Missouri",
          "Montana",
          "Nebraska",
          "Nevada",
          "New Hampshire",
          "New Jersey",
          "New Mexico",
          "New York",
          "North Carolina",
          "North Dakota",
          "Ohio",
          "Oklahoma",
          "Oregon",
          "Pennsylvania",
          "Rhode Island",
          "South Carolina",
          "South Dakota",
          "Tennessee",
          "Texas",
          "Utah",
          "Vermont",
          "Virginia",
          "Washington",
          "West Virginia",
          "Wisconsin",
          "Wyoming"
         ],
         "from": "US states and DC"
        }
       }
      ]
     ]
    },
    {
     "name": "Household",
     "rows": [
      [
       {
        "label": "Adults in Household",
        "type": "Numeric",
        "min": 0
       },
       {
        "label": "Children in Household",
        "type": "Numeric",
        "min": 0
       },
       {
        "label": "Household Size",
        "type": "Calculation (+) Add",
        "inputs": [
         "Adults in Household",
         "Children in Household"
        ],
        "note": "Calculated in the source too."
       }
      ],
      [
       {
        "label": "Housing Status",
        "type": "Radio Button",
        "required": true,
        "options": [
         "Stably housed",
         "At risk",
         "Homeless",
         "Client doesn't know",
         "Client prefers not to answer"
        ]
       }
      ],
      [
       {
        "label": "How satisfied are you with our services?",
        "type": "Likert Scale",
        "options": [
         "Very unsatisfied|1",
         "Unsatisfied|2",
         "Neutral|3",
         "Satisfied|4",
         "Very satisfied|5"
        ],
        "source": "5-star rating"
       }
      ],
      [
       {
        "label": "Consent signed",
        "type": "Checkbox",
        "options": [
         "Yes"
        ],
        "required": true
       }
      ]
     ]
    }
   ]
  }
 ]
}
```

## A Tier 2 form under a form that's already in Apricot

```json
{
 "forms": [
  {
   "name": "Case Note",
   "tier": 2,
   "parent": {
    "name": "Client Profile"
   },
   "settings": {
    "Allow Copies": false
   },
   "sections": [
    {
     "name": "Contact",
     "fields": [
      {
       "label": "Contact Date",
       "type": "Date",
       "required": true,
       "duplicate": true
      },
      {
       "label": "Contact Type",
       "type": "Dropdown",
       "required": true,
       "options": [
        "Phone",
        "In person",
        "Video",
        "Email"
       ],
       "besidePrevious": true
      },
      {
       "label": "Staff",
       "type": "User List",
       "besidePrevious": true
      },
      {
       "label": "Minutes",
       "type": "Numeric",
       "min": 0,
       "max": 600
      },
      {
       "label": "Note",
       "type": "Multi-Line",
       "required": true
      }
     ]
    }
   ]
  }
 ]
}
```

## A Tier 1 form and a Tier 2 form under it, made together

```json
{
 "forms": [
  {
   "name": "Family Enrollment",
   "recordName": "Head of Household",
   "sections": [
    {
     "name": "Family",
     "rows": [
      [
       {
        "label": "Head of Household",
        "type": "Name",
        "required": true,
        "duplicate": true
       },
       {
        "label": "Enrollment Date",
        "type": "Date",
        "required": true
       }
      ],
      [
       {
        "label": "Program",
        "type": "Dropdown",
        "options": [
         "Housing",
         "Food",
         "Jobs"
        ]
       }
      ]
     ]
    }
   ]
  },
  {
   "name": "Household Member",
   "parent": "Family Enrollment",
   "settings": {
    "Record Limit": 0
   },
   "sections": [
    {
     "name": "Member",
     "rows": [
      [
       {
        "label": "Member Name",
        "type": "Name",
        "required": true,
        "duplicate": true
       },
       {
        "label": "Date of Birth",
        "type": "Date",
        "duplicate": true
       },
       {
        "label": "Relationship",
        "type": "Dropdown",
        "required": true,
        "options": [
         "Spouse/Partner",
         "Child",
         "Parent",
         "Other relative",
         "Non-relative"
        ]
       }
      ]
     ]
    }
   ]
  }
 ]
}
```
