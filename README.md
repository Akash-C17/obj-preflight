# OBJ Preflight

Check one Wavefront OBJ or an entire export folder before import. Find broken faces by line number, set a triangle budget per mesh, or save a JSON report for a build pipeline. Works offline with Python 3.10+ and the standard library.

**[Try the interactive repair](https://maisamakife1-ai.github.io/obj-preflight/)** · [Download source](https://github.com/maisamakife1-ai/obj-preflight/archive/refs/heads/main.zip) · [Find a starter issue](https://github.com/maisamakife1-ai/obj-preflight/labels/good%20first%20issue)

## First run

Unzip the source and open a terminal in the folder containing `preflight.py`. On Windows you can use `py` in place of `python`.

```sh
python preflight.py tile.obj
python test_demo.py
```

The sample tile has four vertices and two triangles. The demo shows why a different four-vertex export fails on line 6.

| Face on line 6 | Result |
| --- | --- |
| `f 1 3 5` | Vertex 5 does not exist. Only the first triangle counts. |
| `f 1 3 4` | The two triangles share a diagonal and fill the square. |

The [demo](test_demo.py) supplies both versions. The checker leaves your assets unchanged.

## Check a folder or a single file

Replace assets/ with your export folder. Choose your own limit. The checker applies it to each mesh independently.

```sh
python preflight.py --budget 3000 assets/
python preflight.py --json --budget 3000 assets/ > report.json
python preflight.py --json --budget 1 tile.obj
```

The final command deliberately fails. Here's its report, formatted for readability.

```json
{
  "passed": false,
  "files": [
    {
      "name": "tile.obj",
      "vertices": 4,
      "estimated_triangles": 2,
      "issues": ["triangle budget exceeded by 1"]
    }
  ]
}
```

Use the process exit code in a build. **0** means clean, **1** means findings or unreadable inputs, and **2** means invalid command usage. An empty folder fails so a mistaken path cannot silently pass. Unreadable inputs have null counts.

Folder scans include nested .obj files regardless of extension case, skip nested links and use a stable name order. Explicit input paths are trusted. Use a stable local folder. The checker stores geometry for each current file in memory and buffers the full JSON report. Reports include filenames, so check them before sharing.

Run `python preflight.py --unused tile.obj` to report valid vertices that no
index-valid face references. The sample reports `0 unused vertices`. An unused
vertex count does not affect the exit status.
With `--json --unused`, each file report includes an `unused_vertices` field.
It is `null` when the file could not be read.

## What gets checked

Use UTF-8 files with vertices before faces and one record per line. Positive and relative position indices work. The checker flags invalid positions, missing references, repeated corners, faces sharing identical index sets and zero-area triangles. Intentionally double-sided faces can trigger a warning.

Estimates count n−2 triangles per index-valid face, including duplicates and degenerate triangles. UVs, normals, materials, self-intersections and polygon area are unchecked. Triangulate before export for triangle area checks. Passing does not guarantee successful import.

## Contribute

[Follow the contributor guide](CONTRIBUTING.md) to run the tests and find the right function. A tiny, original OBJ that reproduces an unexpected result is especially helpful. Keep private assets out of reports.

MIT licensed. Built with AI assistance.
