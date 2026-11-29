# data

Data the code loads, kept out of code so it can grow without code changes (docs/code-organisation.md §3.1).

- `twins/<id>.json`: each twin's default identity card (spec §3.1). The owner's edited copy in the app data folder (`twins/<id>.json`) wins. Loaded by `src/empire/twins/identity.ts`.
- Coming: `desks/<id>/` (desk brief and skills).
