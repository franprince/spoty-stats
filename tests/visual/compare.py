#!/usr/bin/env python3
"""Compares two folders of screenshots taken by capture.py.

Usage:
  python3 tests/visual/compare.py <before folder> <after folder>
      [--sheets FOLDER] [--expect-zero] [--tolerance LEVELS]

Purpose: say, picture by picture, how many pixels a change moved. For every
pair that differs it can write a sheet with before, after and the changed
pixels side by side, so a person can read the difference.

  --sheets       write the side-by-side sheets into FOLDER
  --expect-zero  exit with status 1 if any pair differs (for steps that must
                 not change the look at all)
  --tolerance    ignore a pixel whose channels each differ by at most LEVELS
                 (of 255). Text under a fading mask can come out one level
                 apart between two runs of the same build; 2 hides that.

Needs the Pillow package. It is not part of `bun run test`. See
specs/2026-11-20-unified-theme-navigation/verification.md.
"""
import argparse
import sys
from pathlib import Path

from PIL import Image, ImageChops


def differing(before, after, tolerance=0):
    """Pixels that differ, and the two images padded to a common size."""
    size = (max(before.width, after.width), max(before.height, after.height))
    padded = []
    for image in (before, after):
        canvas = Image.new("RGB", size, (255, 0, 255))
        canvas.paste(image.convert("RGB"), (0, 0))
        padded.append(canvas)
    bands = ImageChops.difference(*padded).split()
    worst = ImageChops.lighter(ImageChops.lighter(bands[0], bands[1]), bands[2])
    mask = worst.point(lambda v: 255 if v > tolerance else 0)
    return mask.histogram()[255], mask, padded


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("before")
    parser.add_argument("after")
    parser.add_argument("--sheets")
    parser.add_argument("--expect-zero", action="store_true")
    parser.add_argument("--tolerance", type=int, default=0)
    args = parser.parse_args()
    before_dir, after_dir = Path(args.before), Path(args.after)
    names = sorted(
        {p.name for p in before_dir.glob("*.png")}
        | {p.name for p in after_dir.glob("*.png")}
    )
    if args.sheets:
        Path(args.sheets).mkdir(parents=True, exist_ok=True)
    changed = 0
    same = 0
    for name in names:
        left, right = before_dir / name, after_dir / name
        if not left.exists() or not right.exists():
            print(f"{name}: only in {'after' if right.exists() else 'before'}")
            changed += 1
            continue
        before, after = Image.open(left), Image.open(right)
        pixels, mask, padded = differing(before, after, args.tolerance)
        if pixels == 0:
            same += 1
            continue
        changed += 1
        total = mask.width * mask.height
        resized = "" if before.size == after.size else f", size {before.size} -> {after.size}"
        print(f"{name}: {pixels} px differ ({pixels / total:.2%}){resized}")
        if args.sheets:
            sheet = Image.new("RGB", (mask.width * 3 + 40, mask.height), (128, 128, 128))
            sheet.paste(padded[0], (0, 0))
            sheet.paste(padded[1], (mask.width + 20, 0))
            marks = Image.new("RGB", mask.size, (255, 255, 255))
            marks.paste((220, 0, 60), mask=mask)
            sheet.paste(marks, (mask.width * 2 + 40, 0))
            sheet.save(Path(args.sheets) / name)
    print(f"{same} identical, {changed} different, of {len(names)}")
    if args.expect_zero and changed:
        sys.exit(1)


if __name__ == "__main__":
    main()
