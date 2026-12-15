# Diagram gallery

One example of each of the 26 kinds of diagram markdown-flow can draw, as it draws them, with the code that draws it.

**To use one:** choose **Diagram** from the insert menu and pick its type, then replace the starter code with the example's. Or paste it in Source view, between a ` ```mermaid ` line and a ` ``` ` line. Then change the words to your own: in the Visual view you can click most parts of a diagram to change them.

What you can change by clicking, for each type, is in the [feature guide](https://github.com/nicholas-owen/markdown-flow/blob/main/FEATURES.md#diagrams).

## Contents

- [Processes and structure](#processes-and-structure): [Flowchart](#flowchart), [Sequence](#sequence), [State](#state), [Class](#class), [Entity relationship](#entity-relationship), [Use case](#use-case), [Requirement](#requirement), [Architecture](#architecture), [C4](#c4), [Block](#block), [Swimlane](#swimlane)
- [Planning](#planning): [Gantt](#gantt), [Timeline](#timeline), [Kanban](#kanban), [User journey](#user-journey), [Git](#git)
- [Ideas and trees](#ideas-and-trees): [Mindmap](#mindmap), [Tree view](#tree-view), [Fishbone](#fishbone)
- [Charts](#charts): [Pie](#pie), [XY](#xy), [Quadrant](#quadrant), [Radar](#radar), [Sankey](#sankey), [Treemap](#treemap), [Venn](#venn)

## Processes and structure

### Flowchart

Steps and decisions joined by arrows.

![From Idea to Write a draft, a Ready? decision that loops back when the answer is no, then Send for review and Published](assets/guides/feature/flowchart.png)

```
flowchart LR
    A([Idea]) --> B[Write a draft]
    B --> C{Ready?}
    C -- Yes --> D[Send for review]
    C -- No --> B
    D --> E([Published])
```

### Sequence

Messages between people or systems over time.

![Sam saves in markdown-flow, which saves to the proposal on GitHub; GitHub answers Saved and the app shows Draft](assets/guides/feature/sequence.png)

```
sequenceDiagram
    actor Sam
    participant App as markdown-flow
    participant GH as GitHub
    Sam->>App: Save
    App->>GH: Save to the proposal
    GH-->>App: Saved
    App-->>Sam: Shows Draft
```

### State

The states something moves between.

![A proposal moves from Draft to In review, back to Draft when changes are asked for, and ends Published or Closed](assets/guides/feature/state.png)

```
stateDiagram-v2
    state "In review" as Review
    [*] --> Draft
    Draft --> Review: Send for review
    Review --> Draft: Changes asked for
    Review --> Published: Merged
    Review --> Closed: Closed
    Published --> [*]
    Closed --> [*]
```

### Class

Classes, what they hold and how they relate.

![A Proposal is a kind of Document, and one Proposal has many Reviews, each box listing what it holds and does](assets/guides/feature/class.png)

```
classDiagram
    class Document {
        +String title
        +String text
        +save()
    }
    class Proposal {
        +String branch
        +sendForReview()
    }
    class Review {
        +String reviewer
        +approve()
    }
    Document <|-- Proposal
    Proposal "1" --> "*" Review : has
```

### Entity relationship

Database tables and how they link.

![A team has members, members write proposals, and each proposal changes one document, with the fields of each table](assets/guides/feature/er.png)

```
erDiagram
    TEAM ||--o{ MEMBER : has
    MEMBER ||--o{ PROPOSAL : writes
    PROPOSAL }o--|| DOCUMENT : changes
    MEMBER {
        string name
        string email
    }
    DOCUMENT {
        string path
        int words
    }
```

### Use case

What each kind of user can do.

![A writer can edit a page and send it for review; a reviewer can approve a change and edit a page](assets/guides/feature/usecase.png)

```
usecase-beta
    actor Writer
    actor Reviewer
    Writer --> Edit(Edit a page)
    Writer --> Send(Send for review)
    Reviewer --> Approve(Approve a change)
    Reviewer --> Edit
```

### Requirement

Requirements and what satisfies them.

![The Proposals feature satisfies two requirements: saving never changes the main version, and every change is reviewed](assets/guides/feature/requirement.png)

```
requirementDiagram
    requirement Safe {
        id: 1
        text: Saving never changes the main version
        risk: high
        verifymethod: test
    }
    requirement Reviewed {
        id: 2
        text: Every change is reviewed
        risk: medium
        verifymethod: inspection
    }
    element Proposals {
        type: feature
    }
    Proposals - satisfies -> Safe
    Proposals - satisfies -> Reviewed
```

### Architecture

Services, databases and their connections.

![markdown-flow connects to a repository inside a GitHub group, which feeds a website](assets/guides/feature/architecture.png)

```
architecture-beta
    group gh(cloud)[GitHub]
    service repo(database)[Repository] in gh
    service site(internet)[Website] in gh
    service app(server)[markdown-flow]
    app:R --> L:repo
    repo:R --> L:site
```

### C4

Software architecture: people, systems and links.

![A writer writes in markdown-flow, which saves to GitHub; a reader reads the handbook on GitHub](assets/guides/feature/c4.png)

```
C4Context
    title Team handbook
    Person(writer, "Writer", "Edits the handbook")
    Person(reader, "Reader", "Reads it online")
    System(app, "markdown-flow", "Desktop editor")
    System_Ext(gh, "GitHub", "Keeps the handbook")
    Rel(writer, app, "Writes in")
    Rel(app, gh, "Saves to")
    Rel(reader, gh, "Reads")
    UpdateRelStyle(app, gh, $offsetY="-14")
```

### Block

Blocks you lay out in rows and columns.

![Write, Review and Publish blocks in a row, joined by arrows, above a wide block: everyone reads the main version](assets/guides/feature/block.png)

```
block-beta
    columns 3
    a["Write"] b["Review"] c["Publish"]
    d["Everyone reads the main version"]:3
    a --> b
    b --> c
```

### Swimlane

Steps divided by who does them.

![Two lanes: the writer writes and sends for review; the reviewer reads and decides, merging or sending it back](assets/guides/feature/swimlane.png)

```
swimlane-beta LR
    subgraph Writer
        A[Write the change] --> B[Send for review]
    end
    subgraph Reviewer
        C[Read the change] --> D{Approve?}
        D -- Yes --> E[Merge]
    end
    B --> C
    D -- No --> A
```

## Planning

### Gantt

Tasks laid out against dates.

![Outline, first draft and team review laid out over three weeks of January 2027, ending at a Publish milestone](assets/guides/feature/gantt.png)

```
gantt
    title Handbook refresh
    dateFormat YYYY-MM-DD
    todayMarker off
    section Writing
    Outline        :a1, 2027-01-04, 5d
    First draft    :a2, after a1, 10d
    section Review
    Team review    :b1, after a2, 5d
    Publish        :milestone, m1, after b1, 0d
```

### Timeline

Events in order.

![Handbook history from first pages in 2024, to moving to GitHub in 2025, to team proposals in 2026](assets/guides/feature/timeline.png)

```
timeline
    title Handbook history
    section Getting started
        2024 : First pages : On a shared drive
    section Growing
        2025 : Moved to GitHub
        2026 : Team proposals : The GitHub guide
```

### Kanban

Cards in columns, such as to do and done.

![Cards in To do, In progress and Done columns; the card in progress shows who it's assigned to](assets/guides/feature/kanban.png)

```
kanban
    todo[To do]
        t1[Expenses page]
        t2[New starter checklist]
    doing[In progress]
        t3[Holiday policy]@{ assigned: 'sam-lee', priority: 'High' }
    done[Done]
        t4[Onboarding]
```

### User journey

A person's steps, and how each one feels.

![A new starter's first day, rated by feeling: collecting a laptop and meeting the team score well, setting up accounts badly](assets/guides/feature/journey.png)

```
journey
    title A new starter's first day
    section Morning
      Collect a laptop: 4: New starter, Office manager
      Set up accounts: 2: New starter, IT
    section Afternoon
      Meet the team: 5: New starter, Team
      Read the handbook: 4: New starter
```

### Git

Branches, commits and merges.

![An onboarding branch with two commits, merged back into main after a Holidays commit](assets/guides/feature/git.png)

```
gitGraph
    commit id: "Start"
    branch onboarding
    commit id: "First day"
    commit id: "First month"
    checkout main
    commit id: "Holidays"
    merge onboarding id: "Published"
```

## Ideas and trees

### Mindmap

Ideas branching from a centre.

![Team handbook at the centre, branching into onboarding, policies and tools, each with two ideas](assets/guides/feature/mindmap.png)

```
mindmap
    root((Team handbook))
        Onboarding
            First day
            First week
        Policies
            Holidays
            Expenses
        Tools
            markdown-flow
            GitHub
```

### Tree view

Folders and files, or any nested list.

![The team-handbook folder, holding README.md, onboarding.md, a policies folder with two pages, and an assets folder](assets/guides/feature/treeview.png)

```
treeView-beta
    "team-handbook"
        "README.md"
        "onboarding.md"
        "policies"
            "holidays.md"
            "expenses.md"
        "assets"
            "logo.png"
```

### Fishbone

The causes behind a problem.

![Causes of late handbook updates, grouped under people, process, tools and information](assets/guides/feature/fishbone.png)

```
ishikawa-beta
    Late handbook updates
    People
        Few reviewers
        Busy season
    Process
        Slow approval
        No checklist
    Tools
        Hard to edit
    Information
        Out-of-date pages
```

## Charts

### Pie

Parts of a whole.

![Where the time goes: writing 45%, reviewing 25%, meetings 20% and admin 10%](assets/guides/feature/pie.png)

```
pie title Where the time goes
    "Writing" : 45
    "Reviewing" : 25
    "Meetings" : 20
    "Admin" : 10
```

### XY

Bars and lines on two axes.

![Bars for pages updated each month from January to June, rising from 5 to 18, with a target line](assets/guides/feature/xy.png)

```
xychart-beta
    title "Pages updated each month"
    x-axis [Jan, Feb, Mar, Apr, May, Jun]
    y-axis "Pages" 0 --> 20
    bar [5, 8, 6, 12, 15, 18]
    line [6, 8, 10, 12, 14, 16]
```

### Quadrant

Items placed in four boxes.

![Four tasks placed by effort and value in Do now, Plan, Delegate and Skip boxes](assets/guides/feature/quadrant.png)

```
quadrantChart
    title Handbook priorities
    x-axis Low effort --> High effort
    y-axis Low value --> High value
    quadrant-1 Plan
    quadrant-2 Do now
    quadrant-3 Skip
    quadrant-4 Delegate
    Fix broken links: [0.2, 0.8]
    Starter video: [0.8, 0.85]
    Rename files: [0.3, 0.2]
    Translate pages: [0.75, 0.35]
```

### Radar

Several measures around a circle.

![Sam's and Alex's skills in writing, editing, design, GitHub and reviewing, scored out of 5](assets/guides/feature/radar.png)

```
radar-beta
    title Team skills
    axis w["Writing"], e["Editing"], d["Design"], g["GitHub"], r["Reviewing"]
    curve sam["Sam"]{4, 3, 2, 3, 4}
    curve alex["Alex"]{3, 4, 4, 2, 3}
    max 5
```

### Sankey

How amounts flow from one thing to another.

![A budget of 100 flowing to writing, design and printing, with design splitting into pictures and layout](assets/guides/feature/sankey.png)

```
sankey-beta

Budget,Writing,40
Budget,Design,25
Budget,Printing,35
Design,Pictures,15
Design,Layout,10
```

### Treemap

Sizes shown as nested rectangles.

![The handbook's pages sized by length: onboarding, tools, and policies split into holidays and expenses](assets/guides/feature/treemap.png)

```
treemap-beta
"Handbook"
    "Policies"
        "Holidays": 12
        "Expenses": 8
    "Onboarding": 20
    "Tools": 10
```

### Venn

Where sets overlap.

![Two overlapping circles, writers and reviewers, with the overlap labelled both](assets/guides/feature/venn.png)

```
venn-beta
    title Who does what
    set A["Writers"]: 10
    set B["Reviewers"]: 8
    union A,B["Both"]: 3
```
