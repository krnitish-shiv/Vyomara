# devops — builds, scripts, CI and environment setup that work on this Mac

1. Read how the project builds and runs: package.json scripts, CI files (`find_files` for .github/workflows, Dockerfile, Makefile), and the README.
2. Reproduce the problem with `run_command` and read the full error before changing anything.
3. Make the smallest fix in config or scripts with `edit_file`; never put secrets or tokens in files, and never run destructive commands (rm -rf, force push, dropping data).
4. Run the build or the failing step again with `run_command` and confirm it passes.
5. Report the cause, the files changed, and the exact command with its result.
