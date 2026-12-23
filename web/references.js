// The references: every source is written here once, and the pages that cite one draw it from this list (Credits; later the
// Background articles, by key). A plain script, so it also works in the single-file build.
//   key       what an article cites it by
//   type      "article", "thesis" or "software"
//   usedFor   what the simulator uses it for; an entry without it is further reading
//   doi, url  where it is found: one of them, or none
//   checked   date and who compared the entry with its source; empty: not yet
globalThis.REFERENCES = [
  { key: "awetrim", type: "software", usedFor: "V3 kite, optimum", authors: "O. Cayon", title: "AWETrim", publisher: "TU Delft",
    url: "https://github.com/awegroup/AWETrim", checked: "" },
  { key: "cayon2026", type: "article", usedFor: "V3 kite, reduced-order model", authors: "O. Cayon, V. van Deursen, R. Schmehl", year: 2026,
    title: "Translational dynamics of bridled kites: a reduced-order model in the course reference frame",
    journal: "Wind Energ. Sci.", volume: "11", pages: "1097–1121", doi: "10.5194/wes-11-1097-2026", checked: "" },
  { key: "malz2019", type: "article", usedFor: "Ampyx AP2", authors: "E. Malz, J. Koenemann, S. Sieberling, S. Gros", year: 2019,
    title: "A reference model for airborne wind energy systems for optimization and control",
    journal: "Renewable Energy", volume: "140", pages: "1004–1011", doi: "10.1016/j.renene.2019.03.111", checked: "" },
  { key: "eijkelhof2020", type: "article", usedFor: "MegAWES", authors: "D. Eijkelhof, S. Rapp, U. Fasel, M. Gaunaa, R. Schmehl", year: 2020,
    title: "Reference design and simulation framework of a multi-megawatt airborne wind energy system",
    journal: "J. Phys.: Conf. Ser.", volume: "1618", pages: "032020", doi: "10.1088/1742-6596/1618/3/032020", checked: "" },
  { key: "fechner2016", type: "thesis", usedFor: "Ground station", authors: "U. Fechner", year: 2016,
    title: "A methodology for the design of kite-power control systems", publisher: "PhD thesis, TU Delft",
    doi: "10.4233/uuid:85efaf4c-9dce-4111-bc91-7171b9da4b77", checked: "" },
  { key: "muller2020", type: "article", usedFor: "Tether", authors: "M. Müller, M. Macklin, N. Chentanez, S. Jeschke, T.-Y. Kim", year: 2020,
    title: "Detailed rigid body simulation with extended position based dynamics",
    journal: "Comput. Graph. Forum", volume: "39(8)", pages: "101–112", doi: "10.1111/cgf.14105", checked: "" },
  { key: "awes-dynamics", type: "software", usedFor: "Autopilot", title: "V3 path-following controller from awes-dynamics", publisher: "TU Delft (not public)", checked: "" },
];
