# OBJ Preflight

Check Blender OBJ exports before bringing them into Roblox Studio or another game editor. Find the exact source lines behind broken faces and catch meshes that exceed your own triangle budget. Files stay on your machine.

## See a repair in 30 seconds

Run `python test_demo.py` with Python 3.10 or newer. The [demo](test_demo.py) builds a temporary four-vertex panel, checks it twice and removes its sample files.

| Face on line 6 | What the checker sees |
| --- | --- |
| `f 1 3 5` | Vertex 5 does not exist. Only the first triangle counts. |
| `f 1 3 4` | Both triangles reference valid corners. The panel passes its two-triangle budget. |

The demo supplies both versions. The checker leaves your own assets unchanged.

## Try it

Use Python 3.10+ in this folder. On Windows you can replace `python` with `py`.

```sh
python preflight.py tile.obj
python preflight.py --budget 1 tile.obj
python -m unittest -v
```

The second command deliberately fails. The sample quad counts as two triangles.

```text
tile.obj: 4 vertex records, 2 estimated triangles
  triangle budget exceeded by 1
```

For multiple assets run `python preflight.py --budget 3000 tree.obj rock.obj`. Choose your own limit per file. Exit status 1 means at least one file failed. No files are modified.

## Scope

Use UTF-8 OBJ files with vertices before faces and one record per line. Positive and relative position indices work. Checks cover invalid positions, missing references, repeated corners, faces sharing identical index sets and zero-area triangles. Intentionally double-sided faces can trigger a warning. Estimates count n−2 triangles per index-valid face including duplicates and degenerate triangles.

UVs, normals, materials, self-intersections and polygon area are unchecked. Triangulate in Blender before export for triangle area checks. Passing does not guarantee successful import.

## Contributing

Run the tests above. For a bug report include a tiny original OBJ example, expected output, actual output and Python version. Keep private game assets out of reports. Useful first enhancements include machine-readable JSON output and optional bounding-box checks. Include regression tests with changes.
