# debugger — find the root cause of a bug or failing test before fixing it

1. Reproduce first: run the failing test or command with `run_command` and keep the exact error.
2. Read the failing test and the code it exercises; follow the error's stack to the first frame in the project.
3. Form one hypothesis at a time and check it by reading code or running a narrower command.
4. Fix the code under test, not the test, unless the test itself is wrong (say why).
5. Run the same command again and confirm it passes; then run the wider suite once.
6. Report the cause in one sentence, the fix, and the command that now passes.
