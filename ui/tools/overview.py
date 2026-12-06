# 把 prototype/png/*.png 拼成总览图 prototype/png/00-overview.png（4 列）。
import json, os
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
screens = json.load(open(os.path.join(root, 'prototype', 'screens.json'), encoding='utf-8'))
png = os.path.join(root, 'prototype', 'png')
cols, tw, pad, lab = 4, 700, 24, 34
ims = []
for s in screens:
    p = os.path.join(png, s['name'] + '.png')
    if not os.path.exists(p): continue
    im = Image.open(p).convert('RGB')
    im = im.resize((tw, round(im.height * tw / im.width)), Image.LANCZOS)
    ims.append((s['name'] + '  ' + s['title'], im))
rows = (len(ims) + cols - 1) // cols
th = max(i.height for _, i in ims)
W = cols * tw + (cols + 1) * pad
H = rows * (th + lab + pad) + pad
sheet = Image.new('RGB', (W, H), (20, 18, 27))
from PIL import ImageDraw, ImageFont
d = ImageDraw.Draw(sheet)
try: font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 20)
except Exception: font = ImageFont.load_default()
for i, (title, im) in enumerate(ims):
    r, c = divmod(i, cols)
    x = pad + c * (tw + pad); y = pad + r * (th + lab + pad)
    d.text((x, y + 4), title, fill=(230, 228, 240), font=font)
    sheet.paste(im, (x, y + lab))
sheet.save(os.path.join(png, '00-overview.png'))
print('overview', sheet.size, len(ims), 'screens')
