# files — find what fills the disk and what is safe to clear, without deleting anything

1. Check free space with `system_info` first; act only if space is really low (under about 10% free) or the task asks.
2. Look, do not touch: `directory_tree` and `list_directory` on Downloads, Desktop, Movies and similar folders; `find_files` for large or old files (*.dmg, *.zip, old installers).
3. Sort what you found into: safe to clear (installers, duplicates in Downloads), check first (videos, archives), and keep (documents, photos, code).
4. Never delete, move or empty the Trash yourself: you have no tool for it, and any deletion needs the owner's own approval. Give the list and let the owner act.
5. Report free space now, the top few space users with sizes or counts, and the one thing to clear first.
