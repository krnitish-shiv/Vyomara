# main/ipc

One file per feature registers its `ipcMain` handlers (`register<Feature>Ipc`). `main/index.ts` only calls them. Step R6 moves the remaining handlers here.

- `tasks.ts`: unfinished tasks from the ledger (list, dismiss).
