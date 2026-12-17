"""Subset Pretendard Variable to the characters the app shows, renamed "QR Tree Sans".

Pretendard reserves its font name (OFL), so the subset, a Modified Version, gets its
own name; the copyright and license notices stay in the font and in OFL.txt.

Run from the repository root after changing any text on screen:

    uv run --no-project --with fonttools --with brotli python -I scripts/subset-font.py \
        <path to PretendardVariable.woff2>

It writes src/assets/fonts/qr-tree-sans.woff2 and qr-tree-sans.chars.txt (the
non-ASCII characters it covers); src/theme/font.test.ts fails when the screen text
uses a character the subset lacks.
"""

import pathlib
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "src" / "assets" / "fonts"
FAMILY = "QR Tree Sans"
POSTSCRIPT = "QRTreeSans"


def screen_text_files():
    yield ROOT / "index.html"
    for path in sorted((ROOT / "src").rglob("*.ts")):
        if path.name.endswith(".test.ts") or "testing" in path.parts:
            continue
        yield path


def screen_chars():
    chars = {chr(c) for c in range(0x20, 0x7F)}
    for path in screen_text_files():
        chars.update(ch for ch in path.read_text(encoding="utf-8") if ord(ch) > 0x7E)
    return chars


def rename(font):
    names = {
        1: FAMILY,
        3: f"1.309;{POSTSCRIPT}",
        4: FAMILY,
        6: f"{POSTSCRIPT}-Regular",
        16: FAMILY,
        17: "Regular",
        25: POSTSCRIPT,
    }
    table = font["name"]
    for record in list(table.names):
        if record.nameID in names:
            table.setName(names[record.nameID], record.nameID, record.platformID,
                          record.platEncID, record.langID)
    # Named instances keep their style names ("Bold"); their PostScript names
    # ("PretendardVariable-Bold") show in design tools, so they take the new family.
    for instance in font["fvar"].instances:
        if instance.postscriptNameID in (None, 0xFFFF):
            continue
        style = table.getDebugName(instance.subfamilyNameID).replace(" ", "")
        for record in list(table.names):
            if record.nameID == instance.postscriptNameID:
                table.setName(f"{POSTSCRIPT}-{style}", record.nameID, record.platformID,
                              record.platEncID, record.langID)


def font_names(font):
    """Every name the font is known by: the family and style IDs, and the names that
    the variation tables (fvar instances and axes, STAT) point at."""
    ids = {1, 2, 3, 4, 6, 16, 17, 18, 21, 22, 25}
    fvar = font["fvar"]
    for instance in fvar.instances:
        ids.update({instance.subfamilyNameID, instance.postscriptNameID})
    ids.update(axis.axisNameID for axis in fvar.axes)
    if "STAT" in font:
        stat = font["STAT"].table
        if stat.DesignAxisRecord:
            ids.update(axis.AxisNameID for axis in stat.DesignAxisRecord.Axis)
        if stat.AxisValueArray:
            ids.update(value.ValueNameID for value in stat.AxisValueArray.AxisValue)
    ids.discard(None)
    ids.discard(0xFFFF)
    return [(r.nameID, r.toUnicode()) for r in font["name"].names if r.nameID in ids]


# The OFL Reserved Font Names of the source (its OFL.txt).
RESERVED = ("Pretendard", "Source", "Inter", "M PLUS 1")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = pathlib.Path(sys.argv[1])
    chars = screen_chars()
    font = TTFont(source)
    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = ["kern", "liga", "calt", "ccmp", "locl", "mark", "mkmk", "tnum"]
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=[ord(c) for c in chars])
    subsetter.subset(font)
    rename(font)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / "qr-tree-sans.woff2"
    font.flavor = "woff2"
    font.save(out)

    saved = TTFont(out)
    reserved = [(i, n) for i, n in font_names(saved) if any(r in n for r in RESERVED)]
    if reserved:
        sys.exit(f"reserved font names left: {reserved}")
    covered = set(chr(c) for c in saved.getBestCmap())
    missing = sorted(chars - covered)
    if missing:
        sys.exit(f"the source font lacks: {''.join(missing)}")
    listed = "".join(sorted(c for c in covered if ord(c) > 0x7E))
    (OUT_DIR / "qr-tree-sans.chars.txt").write_text(listed + "\n", encoding="utf-8")
    print(f"{out.relative_to(ROOT)}: {out.stat().st_size} bytes, {len(covered)} characters")


if __name__ == "__main__":
    main()
