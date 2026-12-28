# Your first OBJ Preflight change

[Choose a starter task](https://github.com/maisamakife1-ai/obj-preflight/labels/good%20first%20issue) or bring a small mesh that exposes a mistake. A new regression test or a clearer example is welcome. You can contribute without Blender, a game engine or a paid account.

## Get a passing baseline

Fork the repository on GitHub, clone your fork and open the project folder. With Python 3.10 or newer, run the following commands. On Windows, try `py` in place of `python`.

```sh
python -m unittest -v
python test_demo.py
```

The demo intentionally shows one broken face and then a repaired one. The test itself should pass. If you get stuck, share your OS, Python version and the first failing line in the issue. Remove private paths first.

## Where to change things

| If you're working on | Start here | Check with |
| --- | --- | --- |
| Geometry or indexing | `inspect()` in preflight.py | `python -m unittest test_preflight` |
| Folders, CLI output or JSON | `inputs()`, `check()` and `main()` | `python -m unittest test_batch` |
| A worked example | README.md and test_demo.py | `python test_demo.py` |

## Submit a small pull request

1. Check the issue for work in progress. Ask a specific question if the expected behavior is unclear.
2. Create a branch in your fork. Include a tiny synthetic OBJ or a temporary directory test that shows the change.
3. Run the full suite again. Keep the default command, JSON fields and exit codes compatible unless the change has been discussed.
4. Open a pull request to main. Link the issue, show a before and after example, and say which checks you ran. Include any platform limitations.

Keep source files local. Never include private meshes, customer data, credentials or personal paths in a report. For a security concern, avoid posting sensitive reproduction details in public.

Maintainer reviews may use AI assistance. Reviews focus on reproducible behavior, readable code and a small diff. If a suggestion is unclear, ask for an example.
