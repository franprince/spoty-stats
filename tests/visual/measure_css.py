#!/usr/bin/env python3
"""Counts what the unified-theme spec measures in the stylesheets under src/.

Usage: python3 tests/visual/measure_css.py [repository root]

Prints stylesheets and lines, custom properties, distinct radius, font-size
and spacing values, breakpoints, colour literals, html-prefixed selectors and
!important. It only reads files. See
specs/2026-11-20-unified-theme-navigation/verification.md.
"""
import re
import subprocess
import sys
from collections import Counter, defaultdict

root = sys.argv[1] if len(sys.argv) > 1 else "."
files = subprocess.run(
    ["git", "-C", root, "ls-files", "src/*.css", "src/**/*.css"],
    capture_output=True, text=True, check=True,
).stdout.split()
files = sorted(set(files))

COMMENT = re.compile(r"/\*.*?\*/", re.S)
DECL = re.compile(r"(?:^|[;{}])\s*([\w-]+)\s*:\s*([^;{}]+)", re.M)
HEX = re.compile(r"#[0-9a-fA-F]{3,8}\b")
FUNC = re.compile(r"\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)")
MEDIA = re.compile(r"@media[^{]+")
CONTAINER = re.compile(r"@container[^{]+")
WIDTHQ = re.compile(r"(min|max)-width\s*:\s*([\d.]+)(px|rem|em)")
RANGEQ = re.compile(r"width\s*([<>]=?)\s*([\d.]+)(px|rem|em)")

per_file = {}
tot = Counter()
radius, font_size, spacing, breakpoints, cq = Counter(), Counter(), Counter(), Counter(), Counter()
raw_colors = Counter()
raw_colors_by_file = Counter()
token_defs = defaultdict(set)  # name -> files
token_def_count = Counter()
html_prefixed = Counter()
important = Counter()
layer = Counter()
motion_durations = Counter()
shadows = Counter()
font_weights = Counter()
line_heights = Counter()
z_index = Counter()
letter_spacing = Counter()

SPACING_PROPS = {
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "padding-inline", "padding-block", "padding-inline-start", "padding-inline-end",
    "padding-block-start", "padding-block-end",
    "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
    "margin-inline", "margin-block", "margin-inline-start", "margin-inline-end",
    "margin-block-start", "margin-block-end",
    "gap", "row-gap", "column-gap",
}
RADIUS_PROPS = {
    "border-radius", "border-top-left-radius", "border-top-right-radius",
    "border-bottom-left-radius", "border-bottom-right-radius",
    "border-start-start-radius", "border-start-end-radius",
    "border-end-start-radius", "border-end-end-radius",
}

for f in files:
    text = open(f"{root}/{f}", encoding="utf-8").read()
    lines = text.count("\n") + (0 if text.endswith("\n") else 1)
    body = COMMENT.sub("", text)
    per_file[f] = lines
    tot["lines"] += lines
    # selectors with html prefix: look at rule preludes
    for prelude in re.findall(r"(?:^|[{}])\s*([^{}@;]+)\{", body):
        for sel in prelude.split(","):
            s = sel.strip()
            if re.match(r"html\b(?!\s*$)", s) and not re.fullmatch(r"html(\[[^\]]*\]|:[\w-]+(\([^)]*\))?)*", s):
                html_prefixed[f] += 1
    important[f] += len(re.findall(r"!\s*important", body))
    layer[f] += len(re.findall(r"@layer\b", body))
    for m in MEDIA.findall(body):
        for mm, v, u in WIDTHQ.findall(m):
            breakpoints[f"{mm}-width {v}{u}"] += 1
        for op, v, u in RANGEQ.findall(m):
            breakpoints[f"width{op}{v}{u}"] += 1
    for m in CONTAINER.findall(body):
        for mm, v, u in WIDTHQ.findall(m):
            cq[f"{mm}-width {v}{u}"] += 1
        for op, v, u in RANGEQ.findall(m):
            cq[f"width{op}{v}{u}"] += 1
    for prop, val in DECL.findall(body):
        val = val.strip()
        val_ni = re.sub(r"\s*!\s*important", "", val).strip()
        if prop.startswith("--"):
            token_defs[prop].add(f)
            token_def_count[f] += 1
            continue
        if prop in RADIUS_PROPS:
            radius[val_ni] += 1
        elif prop == "font-size":
            font_size[val_ni] += 1
        elif prop in SPACING_PROPS:
            spacing[val_ni] += 1
        elif prop == "box-shadow":
            shadows[val_ni] += 1
        elif prop == "font-weight":
            font_weights[val_ni] += 1
        elif prop == "line-height":
            line_heights[val_ni] += 1
        elif prop == "z-index":
            z_index[val_ni] += 1
        elif prop == "letter-spacing":
            letter_spacing[val_ni] += 1
        if prop in ("transition", "animation", "transition-duration", "animation-duration"):
            for d in re.findall(r"(?<![\w.-])(\d*\.?\d+m?s)\b", val_ni):
                motion_durations[d] += 1
        cols = HEX.findall(val_ni) + FUNC.findall(val_ni)
        for c in cols:
            raw_colors[c.lower()] += 1
            raw_colors_by_file[f] += 1

print(f"stylesheets: {len(files)}  lines: {tot['lines']}")
print(f"@layer uses: {sum(layer.values())}")
print(f"!important: {sum(important.values())}  by file: {dict((k, v) for k, v in important.items() if v)}")
print(f"html-prefixed selectors: {sum(html_prefixed.values())}")
for k, v in sorted(html_prefixed.items(), key=lambda kv: -kv[1]):
    if v:
        print(f"   {v:4d}  {k}")
print(f"custom property names defined: {len(token_defs)}  definitions (incl. redefinitions): {sum(token_def_count.values())}")
print("  defs by file:")
for k, v in sorted(token_def_count.items(), key=lambda kv: -kv[1]):
    print(f"   {v:4d}  {k}")
multi = {k: v for k, v in token_defs.items() if len(v) > 1}
print(f"  names defined in >1 file: {len(multi)}")
for k, v in sorted(multi.items()):
    print(f"   {k}: {sorted(v)}")


def show(name, c, limit=200):
    print(f"\n{name}: {len(c)} distinct values, {sum(c.values())} declarations")
    items = sorted(c.items(), key=lambda kv: -kv[1])
    print("  " + " | ".join(f"{k} ×{v}" for k, v in items[:limit]))


show("border-radius", radius)
show("font-size", font_size)
show("spacing (padding/margin/gap)", spacing, 60)
show("width breakpoints (@media)", breakpoints)
show("container width queries", cq)
show("box-shadow", shadows, 40)
show("font-weight", font_weights)
show("line-height", line_heights, 40)
show("letter-spacing", letter_spacing, 40)
show("z-index", z_index)
show("motion durations", motion_durations)
print(f"\nraw colours outside custom-property definitions: {len(raw_colors)} distinct, {sum(raw_colors.values())} uses")
for k, v in sorted(raw_colors_by_file.items(), key=lambda kv: -kv[1]):
    print(f"   {v:4d}  {k}")
print("  top values: " + " | ".join(f"{k} ×{v}" for k, v in sorted(raw_colors.items(), key=lambda kv: -kv[1])[:40]))

# distinct breakpoint pixel values
px = Counter()
for k, v in breakpoints.items():
    m = re.search(r"([\d.]+)(px|rem|em)", k)
    px[m.group(1) + m.group(2)] += v
print(f"\ndistinct breakpoint lengths: {len(px)}")
print("  " + " | ".join(f"{k} ×{v}" for k, v in sorted(px.items(), key=lambda kv: float(re.match(r'[\d.]+', kv[0]).group()))))

# spacing atoms
atoms = Counter()
for val, n in spacing.items():
    for a in re.split(r"\s+", re.sub(r"\([^()]*\)", "FN", val)):
        atoms[a] += n
print(f"\nspacing atoms (single lengths inside shorthands): {len(atoms)} distinct")
print("  " + " | ".join(f"{k} ×{v}" for k, v in sorted(atoms.items(), key=lambda kv: -kv[1])[:80]))
