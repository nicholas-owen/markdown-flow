/**
 * The diagrams that can be inserted: what each is for, a small starter that works as it stands,
 * and an icon. Adding a type is one more entry here.
 */
export interface DiagramType {
  id: string;
  name: string;
  about: string;
  /** The Mermaid code written. Its first line is the keyword that picks the diagram. */
  code: string;
  /** The first thing likely to be changed, left selected in the Source editor. */
  pick: string;
  /** SVG path in a 20 x 20 box. */
  icon: string;
}

export interface DiagramGroup { name: string; types: DiagramType[] }

const type = (id: string, name: string, about: string, pick: string, icon: string, code: string[]): DiagramType =>
  ({ id, name, about, pick, icon, code: code.join("\n") });

export const FLOWCHART = type("flowchart", "Flowchart", "Steps and decisions joined by arrows", "Start",
  "M7 2.500h6v4H7zM2.500 13.500h6v4h-6zM11.500 13.500h6v4h-6zM10 6.500V10M5.500 13.500V10h9v3.500",
  ["flowchart TD", "    A[Start] --> B[Next step]"]);

export const DIAGRAM_GROUPS: DiagramGroup[] = [
  {
    name: "Processes and structure",
    types: [
      FLOWCHART,
      type("sequence", "Sequence", "Messages between people or systems over time", "Alice",
        "M5 3v14M15 3v14M5 7h10M12.500 4.500L15 7l-2.500 2.500M15 13H5M7.500 10.500L5 13l2.500 2.500",
        ["sequenceDiagram", "    Alice->>Bob: Hello", "    Bob-->>Alice: Hi there"]),
      type("state", "State", "The states something moves between", "Draft",
        "M6 3a3 3 0 100 6 3 3 0 000-6zM14 11a3 3 0 100 6 3 3 0 000-6zM9 6h3.500a1.500 1.500 0 011.500 1.500V11M12 9l2 2 2-2",
        ["stateDiagram-v2", "    [*] --> Draft", "    Draft --> Published", "    Published --> [*]"]),
      type("class", "Class", "Classes, what they hold and how they relate", "Animal",
        "M4 3h12v14H4zM4 7.500h12M4 12h12",
        ["classDiagram", "    class Animal {", "        +String name", "        +speak()", "    }", "    class Dog", "    Animal <|-- Dog"]),
      type("er", "Entity relationship", "Database tables and how they link", "CUSTOMER",
        "M10 3c3.900 0 7 .9 7 2s-3.100 2-7 2-7-.9-7-2 3.100-2 7-2zM3 5v10c0 1.100 3.100 2 7 2s7-.9 7-2V5M3 10c0 1.100 3.100 2 7 2s7-.9 7-2",
        ["erDiagram", "    CUSTOMER ||--o{ ORDER : places", "    CUSTOMER {", "        string name", "    }"]),
      type("usecase", "Use case", "What each kind of user can do", "User",
        "M5 3a2 2 0 100 4 2 2 0 000-4zM5 7v6M2.500 9.500h5M5 13l-2 4M5 13l2 4M14 7.500c2 0 3.500 1.100 3.500 2.500s-1.500 2.500-3.500 2.500-3.500-1.100-3.500-2.500 1.500-2.500 3.500-2.500z",
        ["usecase-beta", "    actor User", "    User --> SignIn"]),
      type("requirement", "Requirement", "Requirements and what satisfies them", "Example",
        "M3 5l1.500 1.500L7 4M3 11l1.500 1.500L7 10M10 5h7M10 11h7M10 16h7M3.500 16h3",
        [
          "requirementDiagram", "    requirement Example {", "        id: 1", "        text: It saves the file",
          "        risk: low", "        verifymethod: test", "    }", "    element App {", "        type: program", "    }",
          "    App - satisfies -> Example",
        ]),
      type("architecture", "Architecture", "Services, databases and their connections", "App",
        "M3 3h14v5H3zM3 12h14v5H3zM6 5.500h.01M6 14.500h.01M10 8v4",
        [
          "architecture-beta", "    group app(cloud)[App]", "    service web(internet)[Web] in app",
          "    service db(database)[Database] in app", "    web:R --> L:db",
        ]),
      type("c4", "C4", "Software architecture: people, systems and links", "System context",
        "M10 2.500a2 2 0 100 4 2 2 0 000-4zM6.500 11c0-2.500 1.500-3.500 3.500-3.500s3.500 1 3.500 3.500zM3 13.500h6v4H3zM11 13.500h6v4h-6z",
        ["C4Context", "    title System context", '    Person(user, "User")', '    System(app, "App")', '    Rel(user, app, "Uses")']),
      type("block", "Block", "Blocks you lay out in rows and columns", "Input",
        "M3 3h6v6H3zM11 3h6v6h-6zM3 11h14v6H3z",
        ["block-beta", "    columns 3", '    a["Input"] b["Process"] c["Output"]', "    a --> b", "    b --> c"]),
      type("swimlane", "Swimlane", "Steps divided by who does them", "Customer",
        "M3 3h14v14H3zM3 10h14M7 3v14M9.500 6.500h4M9.500 13.500h5",
        [
          "swimlane-beta LR", "    subgraph Customer", "        A[Order]", "    end", "    subgraph Shop",
          "        B[Pack]", "    end", "    A --> B",
        ]),
    ],
  },
  {
    name: "Planning",
    types: [
      type("gantt", "Gantt", "Tasks laid out against dates", "Project plan",
        "M3 3v14h14M6 6h6M9 10h6M7 14h5",
        [
          "gantt", "    title Project plan", "    dateFormat YYYY-MM-DD", "    section Build",
          "    Design : 2026-01-05, 5d", "    Develop : 10d",
        ]),
      type("timeline", "Timeline", "Events in order", "Project history",
        "M2 10h16M5 10V5M10 10v5M15 10V5M5 4h.01M10 16h.01M15 4h.01",
        ["timeline", "    title Project history", "    2025 : Idea", "    2026 : First release"]),
      type("kanban", "Kanban", "Cards in columns, such as to do and done", "Write the draft",
        "M3 3h4v14H3zM8 3h4v9H8zM13 3h4v6h-4z",
        ["kanban", "    todo[To do]", "        t1[Write the draft]", "    done[Done]", "        t2[Plan]"]),
      type("journey", "User journey", "A person's steps, and how each one feels", "My day",
        "M3 15c3 0 3-9 7-9s3 6 7 6M3 15h.01M10 6h.01M17 12h.01",
        ["journey", "    title My day", "    section Morning", "      Make tea: 5: Me", "      Write: 3: Me"]),
      type("git", "Git", "Branches, commits and merges", "feature",
        "M6 3v14M6 17a1.800 1.800 0 100-.01M6 3a1.800 1.800 0 100 .01M14 8a1.800 1.800 0 100 .01M14 8c0 4-8 3-8 6",
        ["gitGraph", "    commit", "    branch feature", "    commit", "    checkout main", "    merge feature"]),
    ],
  },
  {
    name: "Ideas and trees",
    types: [
      type("mindmap", "Mindmap", "Ideas branching from a centre", "Topic",
        "M10 7.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM8 8.500L4 5M12 8.500L16 5M8 11.500L4 15M12 11.500l4 3.500M3 4h.01M17 4h.01M3 16h.01M17 16h.01",
        ["mindmap", "    root((Topic))", "        First idea", "        Second idea"]),
      type("treeview", "Tree view", "Folders and files, or any nested list", "src",
        "M3 4h6M5 4v11h5M5 9.500h5M12 9.500h5M12 15h5",
        ["treeView-beta", '    "src"', '        "app.ts"', '    "README.md"']),
      type("fishbone", "Fishbone", "The causes behind a problem", "Late delivery",
        "M2 10h12M14 7l4 3-4 3zM5 4l3 6M10 4l3 6M5 16l3-6M10 16l3-6",
        ["ishikawa-beta", "    Late delivery", "    People", "        Short staffed", "    Process", "        Slow approval"]),
    ],
  },
  {
    name: "Charts",
    types: [
      type("pie", "Pie", "Parts of a whole", "Time spent",
        "M10 3a7 7 0 107 7h-7zM12.500 2.500a5.500 5.500 0 015 5h-5z",
        ["pie title Time spent", '    "Writing" : 60', '    "Editing" : 40']),
      type("xy", "XY", "Bars and lines on two axes", "Monthly total",
        "M3 3v14h14M6 13l3-4 3 2 4-6",
        [
          "xychart-beta", '    title "Monthly total"', "    x-axis [Jan, Feb, Mar]", '    y-axis "Count" 0 --> 10',
          "    bar [3, 5, 8]",
        ]),
      type("quadrant", "Quadrant", "Items placed in four boxes", "Priorities",
        "M3 3h14v14H3zM10 3v14M3 10h14M6.500 6.500h.01M13.500 13h.01",
        [
          "quadrantChart", "    title Priorities", "    x-axis Low effort --> High effort", "    y-axis Low value --> High value",
          "    quadrant-1 Plan", "    quadrant-2 Do now", "    quadrant-3 Skip", "    quadrant-4 Delegate",
          "    Task A: [0.3, 0.7]",
        ]),
      type("radar", "Radar", "Several measures around a circle", "Skills",
        "M10 2.500l7.100 5.200-2.700 8.300H5.600L2.900 7.700zM10 7l3 2.500-1.500 3.500H8L7 9z",
        ["radar-beta", "    title Skills", '    axis w["Writing"], e["Editing"], d["Design"]', '    curve me["Me"]{4, 3, 2}', "    max 5"]),
      type("sankey", "Sankey", "How amounts flow from one thing to another", "Budget",
        "M3 4v5M3 12v4M17 3v4M17 11v6M3 6c7 0 7-1 14-1M3 8c7 0 7 6 14 6M3 14c7 0 7 2 14 2",
        ["sankey-beta", "", "Budget,Rent,40", "Budget,Food,30"]),
      type("treemap", "Treemap", "Sizes shown as nested rectangles", "Project",
        "M3 3h14v14H3zM11 3v14M11 10h6M3 12h8",
        ["treemap-beta", '"Project"', '    "Code": 60', '    "Docs": 25']),
      type("venn", "Venn", "Where sets overlap", "Writers",
        "M7.500 5a5 5 0 100 10 5 5 0 000-10zM12.500 5a5 5 0 100 10 5 5 0 000-10z",
        ["venn-beta", '    set A["Writers"]', '    set B["Coders"]', '    union A,B["Both"]']),
    ],
  },
];

export const DIAGRAM_TYPES: DiagramType[] = DIAGRAM_GROUPS.flatMap((g) => g.types);

/** The types matching what has been typed, by name or Mermaid keyword. */
export function matchTypes(query: string): DiagramType[] {
  const q = query.trim().toLowerCase();
  if (!q) return DIAGRAM_TYPES;
  const keyword = (t: DiagramType) => t.code.split(/[\s\n]/)[0].toLowerCase();
  const starts = DIAGRAM_TYPES.filter((t) => t.name.toLowerCase().startsWith(q));
  return [...starts, ...DIAGRAM_TYPES.filter((t) => !starts.includes(t) && (t.name.toLowerCase().includes(q) || keyword(t).includes(q)))];
}
