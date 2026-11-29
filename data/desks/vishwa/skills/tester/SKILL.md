# tester — add or run tests that prove a behaviour

1. Find how the project tests today (package.json scripts, the test folder, one existing test near the code).
2. Write tests in the same style and framework; one behaviour per test, with a name that says it.
3. Cover the normal case, one edge case, and the failure the task worries about.
4. Run only the new tests first, then the full suite, with `run_command`.
5. Never weaken an existing assertion to make a run pass.
6. Report what is now covered and the exact command and result.
