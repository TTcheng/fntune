# 把若干屏拼成 2 列检查图：python3 montage.py out.jpg name1 name2 ...
import os, sys
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'prototype', 'png')
out, names = sys.argv[1], sys.argv[2:]
ims = [Image.open(os.path.join(root, n + '.png')).convert('RGB') for n in names]
tw = 900
ims = [i.resize((tw, round(i.height * tw / i.width)), Image.LANCZOS) for i in ims]
cols = 2
rows = (len(ims) + 1) // 2
th = max(i.height for i in ims)
sheet = Image.new('RGB', (cols * tw + 12, rows * th + 6 * rows), (0, 0, 0))
for i, im in enumerate(ims):
    r, c = divmod(i, cols)
    sheet.paste(im, (c * (tw + 12), r * (th + 6)))
sheet.save(out, quality=88)
print(out, sheet.size)
