import { describe, expect, it } from "vitest";
import { addRelation, arrowChoices, deleteRelation, editType, getLabel, listLinks, participants, setArrow, setLabel, setRelationText, swapEnds, type EditType } from "../src/editor/mermaidRelations";
import { DIAGRAM_TYPES } from "../src/editor/diagramTypes";

const starter = (id: string) => DIAGRAM_TYPES.find((d) => d.id === id)!.code;
const ends = (type: EditType, code: string) => listLinks(type, code).map((l) => `${l.from}>${l.to}`);

describe("reading connectors", () => {
  it("knows which diagrams can be edited", () => {
    expect(DIAGRAM_TYPES.filter((d) => editType(d.code)).map((d) => d.id).sort()).toEqual(["class", "er", "sequence", "state"]);
  });

  it("reads each starter", () => {
    expect(ends("state", starter("state"))).toEqual(["[*]>Draft", "Draft>Published", "Published>[*]"]);
    expect(ends("class", starter("class"))).toEqual(["Animal>Dog"]);
    expect(ends("er", starter("er"))).toEqual(["CUSTOMER>ORDER"]);
    expect(ends("sequence", starter("sequence"))).toEqual(["Alice>Bob", "Bob>Alice"]);
  });

  it("is not fooled by notes, comments or members", () => {
    expect(ends("state", "stateDiagram-v2\n note right of A\n  x --> y\n end note\n %% a --> b\n A-->B")).toEqual(["A>B"]);
    expect(ends("class", 'classDiagram\n class A {\n  +go() int\n }\n A : +int age\n note "a -- b"\n A "1" *-- "many" B : has')).toEqual(["A>B"]);
    expect(ends("sequence", "sequenceDiagram\n Note over A: x->y\n A->>+B: hi: there\n B-->>-A: ok")).toEqual(["A>B", "B>A"]);
  });
});

describe("changing connectors", () => {
  it("sets and clears text", () => {
    expect(setRelationText("state", "stateDiagram-v2\n    A --> B", 0, "go")).toBe("stateDiagram-v2\n    A --> B : go");
    expect(setRelationText("class", "classDiagram\n    A --> B : old", 0, "")).toBe("classDiagram\n    A --> B");
    expect(setRelationText("er", "erDiagram\n    A ||--o{ B : x", 0, "is sent to")).toBe('erDiagram\n    A ||--o{ B : "is sent to"');
    const message = setRelationText("sequence", "sequenceDiagram\n    A->>+B: x", 0, "a; b #1");
    expect(message).toBe("sequenceDiagram\n    A->>+B: a#59; b #35;1");
    expect(listLinks("sequence", message)[0].text).toBe("a; b #1");
  });

  it("changes the arrow, keeping its head at the same end", () => {
    const code = "classDiagram\n    Animal <|-- Dog";
    expect(arrowChoices("class", code, 0)[0].value).toBe("inherit");
    expect(setArrow("class", code, 0, 0, "compose")).toBe("classDiagram\n    Animal *-- Dog");
    expect(setArrow("class", code, 0, 0, "associate")).toBe("classDiagram\n    Animal <-- Dog");
    expect(setArrow("class", "classDiagram\n    A --> B", 0, 0, "realise")).toBe("classDiagram\n    A ..|> B");
    expect(setArrow("sequence", "sequenceDiagram\n    A->>B: x", 0, 0, "--)")).toBe("sequenceDiagram\n    A--)B: x");
  });

  it("sets how many sit at each end of an entity relationship", () => {
    const code = "erDiagram\n    A ||--o{ B : has";
    expect(arrowChoices("er", code, 0).map((c) => c.value)).toEqual(["one", "zeroMany", "--"]);
    expect(setArrow("er", code, 0, 0, "zeroOne")).toContain("A |o--o{ B");
    expect(setArrow("er", code, 0, 1, "oneMany")).toContain("A ||--|{ B");
    expect(setArrow("er", code, 0, 2, "..")).toContain("A ||..o{ B");
  });

  it("swaps ends and adds above the styling", () => {
    expect(swapEnds("class", 'classDiagram\n    A "1" --> "2" B', 0)).toBe('classDiagram\n    B "2" --> "1" A');
    expect(addRelation("state", "stateDiagram-v2\n    A --> B\n    style A fill:#fff", "B", "A")).toBe("stateDiagram-v2\n    A --> B\n    B --> A\n    style A fill:#fff");
    expect(addRelation("er", starter("er"), "ORDER", "CUSTOMER")).toContain("ORDER ||--o{ CUSTOMER : has");
  });

  it("deletes a connector without losing a box", () => {
    expect(deleteRelation("state", "stateDiagram-v2\n    A --> B", 0)).toBe("stateDiagram-v2\n    A\n    B");
    expect(deleteRelation("class", starter("class"), 0)).not.toContain("<|--");
    expect(deleteRelation("class", "classDiagram\n    A <|-- B", 0)).toBe("classDiagram\n    class A\n    class B");
    expect(deleteRelation("state", starter("state"), 1)).toBe("stateDiagram-v2\n    [*] --> Draft\n    Published --> [*]");
  });

  it("keeps sequence participants in order when a message goes", () => {
    const code = "sequenceDiagram\n    A->>B: 1\n    B->>C: 2\n    C->>A: 3";
    const next = deleteRelation("sequence", code, 0);
    expect(participants(next)).toEqual(["A", "B", "C"]);
    expect(next).toContain("participant A\n    participant B\n    participant C\n    B->>C: 2");
  });
});

describe("the text on a box", () => {
  const round = (type: EditType, code: string, name: string, text: string) => {
    const next = setLabel(type, code, name, text);
    expect(getLabel(type, next, name)).toBe(text);
    expect(getLabel(type, setLabel(type, next, name, ""), name)).toBe(name);
    return next;
  };

  it("keeps the name, so connectors still point at it", () => {
    expect(round("state", starter("state"), "Draft", "First draft")).toContain("Draft : First draft\n    Draft --> Published");
    expect(round("class", starter("class"), "Animal", "Creature")).toContain('class Animal["Creature"] {');
    expect(round("class", "classDiagram\n    A --> B", "B", "Bee")).toContain('class B["Bee"]');
    expect(round("er", starter("er"), "CUSTOMER", "Client")).toContain('CUSTOMER["Client"] {');
    expect(round("er", starter("er"), "ORDER", "Purchase order")).toContain('ORDER["Purchase order"]');
  });

  it("declares sequence participants in order before renaming one", () => {
    const next = round("sequence", starter("sequence"), "Bob", "Robert; #2");
    expect(next).toContain("participant Alice\n    participant Bob as Robert#59; #35;2");
    expect(participants(next)).toEqual(["Alice", "Bob"]);
  });
});
