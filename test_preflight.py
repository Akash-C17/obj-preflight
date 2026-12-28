import unittest
from pathlib import Path
from preflight import inspect

tile = Path(__file__).with_name('tile.obj').read_text().splitlines()


class MeshTests(unittest.TestCase):
    def test_quad(self):
        self.assertEqual(inspect(tile, 2), (4, 2, []))

    def test_relative(self):
        self.assertEqual(inspect(tile[:-1]+['f -3/1 -2/2 -1/3 # ok']), (4, 1, []))

    def test_budget(self):
        self.assertIn('exceeded', inspect(tile, 1)[2][0])

    def test_duplicate(self):
        self.assertIn('line 5', inspect(tile+['f 4 3 2 1'])[2][0])

    def test_bad_faces(self):
        for face in ['1 2 0', '1 1 2', '1 2 5', '-5 2 3', '1 2', 'a b c']:
            with self.subTest(face=face):
                self.assertTrue(inspect(tile+['f '+face])[2])

    def test_flat(self):
        self.assertIn('zero-area', inspect(tile+['v 2 0 0', 'f 1 2 5'])[2][0])

    def test_invalid_point(self):
        self.assertEqual(len(inspect(tile+['v nan 0 0', 'f 1 2 5'])[2]), 2)

    def test_empty(self):
        self.assertTrue(inspect([])[2])
