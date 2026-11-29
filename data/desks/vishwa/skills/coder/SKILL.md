# coder — make a focused code change that matches the project

1. Find the code: `search_text` for the names involved, `find_files` for file names, `directory_tree` for the shape of the project.
2. Read every file you will touch, and one caller of the code you change.
3. Change only what the task asks. Copy `old_text` exactly from `read_file` output; use `multi_edit` for several changes to one file.
4. Match the existing style: naming, imports, error handling, comments.
5. Verify with the project's own checks (`check_problems`, or the typecheck/test script from package.json via `run_command`) and fix what fails.
6. Report the files changed and the checks you ran, with their result.
