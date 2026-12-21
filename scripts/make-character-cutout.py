import numpy as np
from collections import deque
from PIL import Image, ImageDraw, ImageFilter

SRC = r'E:\deepseekharness-work\drink\assets\whale-maid-source.png'
OUT = r'E:\deepseekharness-work\drink\assets\whale-maid.png'
PREVIEW = r'E:\deepseekharness-work\drink\.screenshots\character-cutout.png'

im = Image.open(SRC).convert('RGB')
arr = np.asarray(im).astype(np.float32)
h, w = arr.shape[:2]

# 1) Border flood fill through smooth background (stops at dark outlines)
diff = np.zeros((h, w), np.float32)
dx = np.abs(np.diff(arr, axis=1)).max(axis=2)
dy = np.abs(np.diff(arr, axis=0)).max(axis=2)
diff[:, :-1] = np.maximum(diff[:, :-1], dx)
diff[:, 1:] = np.maximum(diff[:, 1:], dx)
diff[:-1, :] = np.maximum(diff[:-1, :], dy)
diff[1:, :] = np.maximum(diff[1:, :], dy)
blocked = diff > 16.0
bg = np.zeros((h, w), bool)
q = deque()
def push(y, x):
    if 0 <= y < h and 0 <= x < w and not bg[y, x] and not blocked[y, x]:
        bg[y, x] = True; q.append((y, x))
for x in range(w):
    push(0, x); push(h-1, x)
for y in range(h):
    push(y, 0); push(y, w-1)
while q:
    y, x = q.popleft()
    push(y-1, x); push(y+1, x); push(y, x-1); push(y, x+1)

# 2) Remove pure-white background gap between legs (enclosed by legs/shadow)
mx = arr.max(axis=2); mn = arr.min(axis=2)
white = (mn > 232) & ((mx - mn) < 14)
gap = np.zeros((h, w), bool)
q = deque()
def push_gap(y, x):
    if 700 < y < 1090 and 0 <= x < w and not gap[y, x] and white[y, x]:
        gap[y, x] = True; q.append((y, x))
push_gap(1000, 432)
while q:
    y, x = q.popleft()
    push_gap(y-1, x); push_gap(y+1, x); push_gap(y, x-1); push_gap(y, x+1)

# 3) Remove ground shadow in the bottom band. Flood through light, low-saturation
# shadow/background pixels, starting from the bottom edge and known shadow seeds.
# The dark outlines around the shoes/stockings stop the flood, so shoes stay intact.
light = (mn > 175) & ((mx - mn) < 60)
shadow = np.zeros((h, w), bool)
q = deque()
def push_shadow(y, x):
    if 1055 < y < h and 0 <= x < w and not shadow[y, x] and light[y, x]:
        shadow[y, x] = True; q.append((y, x))
for x in range(w):
    push_shadow(h - 1, x)
for y, x in [(1110, 270), (1100, 450), (1125, 430), (1110, 600), (1130, 390)]:
    push_shadow(y, x)
while q:
    y, x = q.popleft()
    push_shadow(y - 1, x); push_shadow(y + 1, x); push_shadow(y, x - 1); push_shadow(y, x + 1)

bg_all = bg | gap | shadow
alpha = np.where(bg_all, 0, 255).astype(np.uint8)
am = Image.fromarray(alpha, 'L').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
rgba = np.dstack([arr.astype(np.uint8), np.asarray(am)])
cut = Image.fromarray(rgba, 'RGBA')
cut.save(OUT)

# preview
base = Image.new('RGBA', (w, h), (8, 40, 70, 255))
base.alpha_composite(cut)
base = base.resize((432, 576))
ImageDraw.Draw(base).text((6, 6), 'refined cutout', fill=(255, 255, 0))
base.save(PREVIEW)
print('saved', OUT, 'size', cut.size)
