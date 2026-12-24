# Fix a bug

1. Reproduce the report with the shortest program, on the versions it names.
2. Write a test in `test/contract` that fails the same way, before any fix.
3. Find the first wrong decision in the code, and fix it there. Do not add a special case where the fault only
   shows.
4. Run the commands in AGENTS.md.
5. Open a draft pull request with scope `revision`, and a change log item that starts with `Fixed:`.
