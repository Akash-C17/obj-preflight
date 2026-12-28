# Your first OBJ Preflight change

[Choose a starter task](https://github.com/maisamakife1-ai/obj-preflight/labels/good%20first%20issue) or bring a small mesh that exposes a mistake. A new regression test or a clearer example is welcome. You can contribute without Blender, a game engine or a paid account.

## Choose a starting point

Fork the repository on GitHub, clone your fork and open the project folder. Run commands from the repository root.

### MeshPilot browser workbench

Open `docs/index.html` locally or [try the live sample](https://maisamakife1-ai.github.io/obj-preflight/). No Python setup is needed for this walkthrough.

1. Start with Pip at 50%. Write down the source triangle count and the estimate.
2. Click **Preview**, then **Compare side by side**. Read the actual count on the right. In v0.3.0, Pip starts at 15,120 triangles. The estimate is 7,560 and the preview produces 7,526. The estimate may differ because the reducer groups nearby vertices.
3. Try another preset, then **Reset**. Check that the original count returns. Use Pip for screenshots and include your browser version.

The estimate comes from `showTarget()` in `docs/app.js`. The preview handler reads the actual count from `a.preview.f.length`. For automated checks, use a current Node.js release.

```sh
node test_geometry.cjs
node docs/test_formats.cjs
```

### Python command line

With Python 3.10 or newer, run the following commands. On Windows, try `py` in place of `python`.

```sh
python -m unittest -v
python test_demo.py
```

The demo intentionally shows one broken face and then a repaired one. The test itself should pass. If you get stuck, share your OS, Python version and the first failing line in the issue. Remove private paths first.

## Where to change things

| If you're working on | Start here | Check with |
| --- | --- | --- |
| Browser preview and comparison | `docs/app.js` and `docs/viewer.js` | Pip walkthrough above |
| Simplification or repair | `docs/geometry.js` | `node test_geometry.cjs` and `node docs/test_formats.cjs` |
| GLB and glTF import | `docs/gltf.js` | `node docs/test_formats.cjs` |
| Geometry or indexing | `inspect()` in preflight.py | `python -m unittest test_preflight` |
| Folders, CLI output or JSON | `inputs()`, `check()` and `main()` | `python -m unittest test_batch` |
| A worked example | README.md and test_demo.py | `python test_demo.py` |

## Submit a small pull request

1. Check the issue for work in progress. Ask a specific question if the expected behavior is unclear.
2. Create a branch in your fork. Use a built-in example for UI changes or a tiny synthetic fixture for parser changes.
3. Rerun the relevant checks above. Keep the default command, JSON fields and exit codes compatible unless the change has been discussed.
4. Open a pull request to main. Link the issue, show a before and after example, and say which checks you ran. Include any platform limitations.

Keep source files local. Never include private meshes, customer data, credentials or personal paths in a report. For a security concern, avoid posting sensitive reproduction details in public.

This guide was updated with AI assistance. Maintainer reviews may also use AI assistance. Reviews focus on reproducible behavior, readable code and a small diff. If a suggestion is unclear, ask for an example.
