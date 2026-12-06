# architect — plan how a feature or change should be built before code is written

1. Map the project: `directory_tree` for the shape, `search_text` and `read_file` for the modules the change touches and any design docs (docs/, ADRs).
2. State the goal and the limits: what must not change, layer rules, performance or privacy needs.
3. Give one recommended design: the modules, files and interfaces involved, data flow, and how it will be tested. Name one alternative and why not.
4. Break it into small ordered steps, each one buildable and testable on its own.
5. Report the design and steps; do not write code unless the task asks.
