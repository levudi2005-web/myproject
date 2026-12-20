// Built-in sample datasets for Chart Studio. Each dataset is a ready-to-edit
// table with deterministic values so charts can be explored without uploads.

import { createTable, createColumn } from "./model.js";

function table(id, name, defs, rows) {
  return createTable(
    name,
    defs.map(([cid, cname, type]) => createColumn(cname, type, cid)),
    rows,
    id
  );
}

const DATASETS = [
  {
    id: "energy",
    nameKey: "dataset.energy",
    build: () =>
      table(
        "ds_energy",
        "Energy generation",
        [
          ["c_quarter", "Quarter", "category"],
          ["c_source", "Source", "category"],
          ["c_generation", "Generation (GWh)", "decimal"],
          ["c_capacity", "Capacity (GW)", "decimal"]
        ],
        [
          ["Q1", "Solar", 420, 12.5], ["Q1", "Wind", 610, 18.2], ["Q1", "Hydro", 880, 22.4], ["Q1", "Gas", 1250, 26.0],
          ["Q2", "Solar", 680, 13.1], ["Q2", "Wind", 540, 18.6], ["Q2", "Hydro", 940, 22.4], ["Q2", "Gas", 1180, 26.0],
          ["Q3", "Solar", 810, 13.8], ["Q3", "Wind", 590, 19.0], ["Q3", "Hydro", 1020, 22.4], ["Q3", "Gas", 1120, 25.8],
          ["Q4", "Solar", 510, 14.2], ["Q4", "Wind", 720, 19.8], ["Q4", "Hydro", 860, 22.4], ["Q4", "Gas", 1310, 25.8]
        ]
      )
  },
  {
    id: "healthcare",
    nameKey: "dataset.healthcare",
    build: () =>
      table(
        "ds_healthcare",
        "Clinic operations",
        [
          ["c_department", "Department", "category"],
          ["c_month", "Month", "category"],
          ["c_patients", "Patients", "integer"],
          ["c_revenue", "Revenue", "currency"],
          ["c_satisfaction", "Satisfaction", "decimal"]
        ],
        [
          ["Cardiology", "Jan", 420, 82000, 4.6], ["Cardiology", "Feb", 445, 86500, 4.7], ["Cardiology", "Mar", 468, 91200, 4.7],
          ["Pediatrics", "Jan", 510, 54000, 4.8], ["Pediatrics", "Feb", 532, 56800, 4.8], ["Pediatrics", "Mar", 548, 58900, 4.9],
          ["Orthopedics", "Jan", 310, 74000, 4.4], ["Orthopedics", "Feb", 328, 78200, 4.5], ["Orthopedics", "Mar", 342, 81400, 4.5],
          ["Dermatology", "Jan", 260, 41000, 4.6], ["Dermatology", "Feb", 274, 43200, 4.6], ["Dermatology", "Mar", 289, 45600, 4.7]
        ]
      )
  },
  {
    id: "logistics",
    nameKey: "dataset.logistics",
    build: () =>
      table(
        "ds_logistics",
        "Logistics performance",
        [
          ["c_carrier", "Carrier", "category"],
          ["c_region", "Region", "category"],
          ["c_month", "Month", "category"],
          ["c_shipments", "Shipments", "integer"],
          ["c_onTime", "On-time %", "percentage"],
          ["c_cost", "Cost", "currency"]
        ],
        [
          ["SwiftLine", "North", "Jan", 1240, 96, 18200], ["SwiftLine", "North", "Feb", 1310, 97, 18900],
          ["SwiftLine", "South", "Jan", 980, 94, 15400], ["SwiftLine", "South", "Feb", 1040, 95, 16100],
          ["BlueRoute", "North", "Jan", 880, 92, 14800], ["BlueRoute", "North", "Feb", 940, 93, 15200],
          ["BlueRoute", "South", "Jan", 1120, 91, 17600], ["BlueRoute", "South", "Feb", 1180, 93, 18100],
          ["MetroExpress", "West", "Jan", 760, 98, 13500], ["MetroExpress", "West", "Feb", 820, 98, 14100],
          ["MetroExpress", "East", "Jan", 690, 97, 12900], ["MetroExpress", "East", "Feb", 740, 98, 13300]
        ]
      )
  },
  {
    id: "hr",
    nameKey: "dataset.hr",
    build: () =>
      table(
        "ds_hr",
        "People metrics",
        [
          ["c_team", "Team", "category"],
          ["c_quarter", "Quarter", "category"],
          ["c_headcount", "Headcount", "integer"],
          ["c_hires", "New hires", "integer"],
          ["c_attrition", "Attrition %", "percentage"]
        ],
        [
          ["Engineering", "Q1", 84, 12, 4.8], ["Engineering", "Q2", 92, 14, 5.2], ["Engineering", "Q3", 99, 11, 4.6],
          ["Design", "Q1", 24, 4, 4.2], ["Design", "Q2", 26, 3, 3.8], ["Design", "Q3", 28, 5, 3.5],
          ["Sales", "Q1", 58, 9, 9.1], ["Sales", "Q2", 61, 7, 8.4], ["Sales", "Q3", 66, 10, 7.9],
          ["Support", "Q1", 42, 6, 7.6], ["Support", "Q2", 45, 5, 7.1], ["Support", "Q3", 47, 6, 6.8]
        ]
      )
  },
  {
    id: "cafe",
    nameKey: "dataset.cafe",
    build: () =>
      table(
        "ds_cafe",
        "Cafe sales",
        [
          ["c_day", "Day", "category"],
          ["c_product", "Product", "category"],
          ["c_orders", "Orders", "integer"],
          ["c_revenue", "Revenue", "currency"]
        ],
        [
          ["Mon", "Coffee", 128, 64000], ["Mon", "Tea", 74, 29600], ["Mon", "Pastry", 56, 25200],
          ["Tue", "Coffee", 142, 71000], ["Tue", "Tea", 82, 32800], ["Tue", "Pastry", 64, 28800],
          ["Wed", "Coffee", 156, 78000], ["Wed", "Tea", 90, 36000], ["Wed", "Pastry", 71, 31950],
          ["Thu", "Coffee", 168, 84000], ["Thu", "Tea", 96, 38400], ["Thu", "Pastry", 78, 35100],
          ["Fri", "Coffee", 190, 95000], ["Fri", "Tea", 108, 43200], ["Fri", "Pastry", 92, 41400]
        ]
      )
  }
];

export function getDatasetList() {
  return DATASETS.map((dataset) => ({ id: dataset.id, nameKey: dataset.nameKey }));
}

export function buildSampleDataset(id) {
  const dataset = DATASETS.find((item) => item.id === id);
  return dataset ? dataset.build() : null;
}
