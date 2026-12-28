# Add a feature or change a function

1. Take or open the issue, then make a branch from `main` named `<issue number>-<short name>`.
2. Write the test first, in `test/contract`, and see it fail. A behavior that another database also has
   is tested in `databaseTests` of the core (`zipcodekit/test-kit`), or in the shared client tests, never here.
3. Change the code in `src`. The rules in CONTRIBUTING.md "Build and test" hold.
4. A change of the documents or the mappings raises `LAYOUT` in `src/layout.ts`. Add a test that loads data over the
   old layout.
5. Update README.md when what the package does changes.
6. Run the commands in AGENTS.md. Coverage may not drop; commit the updated `.github/metrics.json`.
7. Open a draft pull request. Scope: `minor` for a new function or option, `major` when existing code can break.
