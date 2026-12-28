"""Regression tests for recursive inputs and script-friendly reporting."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from preflight import display, inputs

TOOL = Path(__file__).resolve().with_name('preflight.py')
QUAD = TOOL.with_name('tile.obj').read_text(encoding='utf-8')


class BatchTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.assets = self.root / 'assets'
        self.assets.mkdir()

    def cli(self, *args):
        return subprocess.run([sys.executable, str(TOOL), *args], cwd=self.root,
                              capture_output=True, text=True, timeout=10)

    def report(self, *args, passed):
        result = self.cli('--json', *args)
        self.assertEqual(result.returncode, 0 if passed else 1, result.stderr)
        self.assertEqual(result.stderr, '')
        data = json.loads(result.stdout)
        self.assertIs(data['passed'], passed)
        return data['files']

    def test_recursive_order_and_counts(self):
        (self.assets / 'A').mkdir()
        for name in ['Z.obj', 'b.OBJ', 'A/tile.ObJ']:
            (self.assets / name).write_text(QUAD, encoding='utf-8')
        (self.assets / 'ignore.obj.txt').write_text('invalid')
        files = self.report('assets', '--budget', '2', passed=True)
        expected = [{'name': str(Path('assets') / name), 'vertices': 4,
                     'estimated_triangles': 2, 'issues': []}
                    for name in ['A/tile.ObJ', 'b.OBJ', 'Z.obj']]
        self.assertEqual(files, expected)

    def test_mixed_inputs_and_per_file_budget(self):
        (self.root / 'extra.obj').write_text(QUAD, encoding='utf-8')
        (self.assets / 'triangle.obj').write_text(QUAD.replace('f 1 2 3 4', 'f 1 2 3'))
        first, second = self.report('--budget', '1', 'extra.obj', 'assets', passed=False)
        self.assertEqual(first['issues'], ['triangle budget exceeded by 1'])
        self.assertEqual(second['issues'], [])

    def test_invalid_face_does_not_hide_valid_files(self):
        (self.assets / 'a.obj').write_text(
            QUAD.replace('f 1 2 3 4', 'f 1 2 9'), encoding='utf-8')
        (self.assets / 'b.obj').write_text(QUAD, encoding='utf-8')
        files = self.report('assets', passed=False)
        self.assertEqual(len(files), 2)
        first, second = files
        self.assertEqual([Path(item['name']).name for item in files],
                         ['a.obj', 'b.obj'])
        self.assertTrue(any('invalid vertex reference 9' in issue
                            for issue in first['issues']))
        self.assertEqual(second['estimated_triangles'], 2)
        self.assertEqual(second['issues'], [])

    def test_unused_json_counts_only_readable_files(self):
        (self.assets / 'tile.obj').write_text(QUAD, encoding='utf-8')
        (self.assets / 'extra.obj').write_text(QUAD + '\nv 2 2 2\n', encoding='utf-8')
        files = self.report('--unused', 'assets', 'missing.obj', passed=False)
        self.assertEqual([item['unused_vertices'] for item in files], [1, 0, None])

    def test_empty_missing_and_unreadable_inputs(self):
        (self.root / 'bad.obj').write_bytes(b'\xff')
        files = self.report('assets', 'missing.obj', 'bad.obj', passed=False)
        self.assertEqual(len(files), 3)
        self.assertIn('no regular .obj files', files[0]['issues'][0])
        for item in files:
            self.assertIsNone(item['vertices'])
            self.assertIsNone(item['estimated_triangles'])
            self.assertTrue(item['issues'])

    def test_error_does_not_hide_valid_files(self):
        (self.assets / 'tile.obj').write_text(QUAD, encoding='utf-8')
        out = self.cli('missing.obj', 'assets')
        self.assertEqual(out.returncode, 1)
        self.assertIn('missing.obj', out.stderr)
        self.assertIn('4 vertex records, 2 estimated triangles', out.stdout)

    def test_directory_permission_diagnostic(self):
        with patch.object(Path, 'iterdir', side_effect=PermissionError('access denied')):
            self.assertEqual(list(inputs(self.assets)), [(self.assets, 'access denied')])

    def test_skip_nested_links_and_cycles(self):
        (self.assets / 'tile.obj').write_text(QUAD, encoding='utf-8')
        external = self.root / 'outside.obj'
        external.write_text('invalid geometry')
        try:
            (self.assets / 'cycle').symlink_to(self.root, target_is_directory=True)
            (self.assets / 'link.obj').symlink_to(external)
            (self.assets / 'dangling.obj').symlink_to(self.root / 'missing')
        except OSError as exc:
            self.skipTest(str(exc))
        files = self.report('assets', passed=True)
        self.assertEqual([Path(f['name']).name for f in files], ['tile.obj'])

    def test_control_characters(self):
        self.assertEqual(display('a\rb\t\x1b[0m'), r'a\rb\t\x1b[0m')
        if sys.platform != 'win32':
            name = 'mesh\n\x1b[32m.obj'
            (self.root / name).write_text(QUAD, encoding='utf-8')
            result = self.cli(name)
            self.assertEqual(result.returncode, 0)
            self.assertTrue(result.stdout.rstrip().isprintable())
            self.assertEqual(self.report(name, passed=True)[0]['name'], name)

    def test_bad_budget_is_usage_error(self):
        result = self.cli('--json', '--budget', '-1', 'assets')
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, '')
        self.assertIn('nonnegative', result.stderr)

    def test_utf8_bom_preserves_first_vertex(self):
        bom_obj = self.assets / 'bom.obj'
        bom_obj.write_text(QUAD, encoding='utf-8-sig')
        self.assertTrue(bom_obj.read_bytes().startswith(b'\xef\xbb\xbfv '))
        files = self.report('--unused', str(bom_obj), passed=True)
        self.assertEqual(files, [{
            'name': str(bom_obj),
            'vertices': 4,
            'estimated_triangles': 2,
            'unused_vertices': 0,
            'issues': [],
        }])


if __name__ == '__main__':
    unittest.main()
