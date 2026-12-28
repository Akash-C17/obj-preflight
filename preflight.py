"""Check OBJ geometry before importing game assets."""
import argparse
import math
import sys
from pathlib import Path


def inspect(lines, budget=None):
    points, errors, seen = [], [], {}
    triangles = 0
    for number, line in enumerate(lines, 1):
        parts = line.partition('#')[0].split()
        if not parts:
            continue
        kind, *values = parts
        try:
            if kind == 'v':
                points.append(None)
                xyz = tuple(map(float, values[:3]))
                if len(xyz) != 3 or not all(map(math.isfinite, xyz)):
                    raise ValueError('expected three finite coordinates')
                points[-1] = xyz
            elif kind == 'f':
                if len(values) < 3:
                    raise ValueError('face needs at least three corners')
                ids = []
                for field in values:
                    i = int(field.split('/')[0])
                    if not i or abs(i) > len(points) or points[i-1 if i > 0 else i] is None:
                        raise ValueError(f'invalid vertex reference {i}')
                    ids.append(i-1 if i > 0 else len(points)+i)
                if len(set(ids)) != len(ids):
                    raise ValueError('repeated vertex index')
                triangles += len(ids)-2
                key = tuple(sorted(ids))
                if key in seen:
                    raise ValueError(f'same vertex set as line {seen[key]}')
                seen[key] = number
                if len(ids) == 3:
                    a, b, c = (points[i] for i in ids)
                    u, v = ([x-y for x, y in zip(p, a)] for p in (b, c))
                    cross = [u[i]*v[i-2]-u[i-2]*v[i] for i in range(3)]
                    if not all(map(math.isfinite, cross)):
                        raise ValueError('coordinates too large for area check')
                    if not any(cross):
                        raise ValueError('zero-area triangle')
        except ValueError as exc:
            errors.append(f'line {number}: {exc}')
    if not triangles:
        errors.append('no index-valid faces')
    if budget is not None and triangles > budget:
        errors.append(f'triangle budget exceeded by {triangles-budget}')
    return len(points), triangles, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path)
    parser.add_argument('--budget', type=int, help='maximum triangles per file')
    args = parser.parse_args()
    if args.budget is not None and args.budget < 0:
        parser.error('budget must be nonnegative')
    failed = False
    for path in args.files:
        try:
            with path.open(encoding='utf-8-sig') as stream:
                count, triangles, errors = inspect(stream, args.budget)
            print(f'{path}: {count} vertex records, {triangles} estimated triangles')
            for issue in errors:
                print('  ' + issue)
            failed |= bool(errors)
        except (OSError, UnicodeError) as exc:
            print(f'{path}: {exc}', file=sys.stderr)
            failed = True
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())
