# tools (layer 2)

Tool contracts, the registry, the executor, the effect policy and every tool group (filesystem, actions, web, utility, git, MCP, system, agent-internal).

- May import: layers 0–1. `delegate-tool.ts → agent` is allow-listed until padaav 1.
- Step R4 splits the big files into group folders and moves the clients to `connectors/`.
