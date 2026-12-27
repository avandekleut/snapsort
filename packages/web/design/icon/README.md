# App icon

An "S" made of a segmented ribbon (a ranked list snaking upward) ending in an
arrowhead, in the app's violet (OKLCH hue 275, even lightness steps, dark tail to
light head; the arrowhead has the colour of the top segment). Run `python3
make_icon.py` here (Python 3, ImageMagick's `magick`) to rewrite everything:
`icon.svg` (tight, transparent; copied to `public/favicon.svg` and used in the
header), `icon-16.svg` (no gaps, bolder, narrower colour range, for the 16px
favicon), the dark-tile SVG/PNGs, and `favicon.ico` (16 + 32). Then copy
`favicon.ico`, `apple-touch-icon.png`, `icon-192.png` and `icon-512.png` into
`public/` and `icon.svg` to `public/favicon.svg`. `gen.py` builds the ribbon
from a centreline, offset to a constant width and cut at equal arc lengths.
