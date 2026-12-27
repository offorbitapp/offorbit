# Put the chosen Openclipart drawings (CC0) on bright flat backgrounds, 640 px square.
# A recipe is [background, [id, height, x, y, options], ...]: height and centre are fractions of the square.
import colorsys, json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
BIG, OUT = os.path.join(HERE, 'big'), os.path.join(HERE, 'out')
os.makedirs(BIG, exist_ok=True); os.makedirs(OUT, exist_ok=True)
R = json.load(open(os.path.join(HERE, 'recipes.json')))
only = sys.argv[1:] or list(R)
S = 1280

def fetch(i):
    p = os.path.join(BIG, f'{i}.png')
    for n in range(4):
        if os.path.exists(p) and open(p, 'rb').read()[-8:] == b'IEND\xaeB`\x82': return
        try:
            r = urllib.request.Request(f'https://openclipart.org/image/800px/{i}', headers={'User-Agent': 'Mozilla/5.0 (picture script)'})
            open(p, 'wb').write(urllib.request.urlopen(r, timeout=25).read())
        except Exception as e: print(i, e); time.sleep(1 + n)

def layer(i, o):
    a = Image.open(os.path.join(BIG, f'{i}.png')).convert('RGBA')
    if o.get('white'):  # a plain white page behind the drawing: clear it from the corners in
        a = a.crop(a.getchannel('A').point(lambda v: 255 if v > 200 else 0).getbbox()).crop((3, 3, a.width, a.height))
        a = a.crop(a.getchannel('A').point(lambda v: 255 if v > 200 else 0).getbbox())
        w = a.copy()
        edge = [(x, y) for x in range(0, a.width, 3) for y in (0, a.height - 1)] + [(x, y) for y in range(0, a.height, 3) for x in (0, a.width - 1)]
        for c in edge:
            if w.getpixel(c)[3] and min(w.getpixel(c)[:3]) > 235: ImageDraw.floodfill(w, c, (0, 0, 0, 0), thresh=40)
        a = w
    if 'crop' in o:
        x0, y0, x1, y1 = o['crop']; a = a.crop((int(x0 * a.width), int(y0 * a.height), int(x1 * a.width), int(y1 * a.height)))
    a = a.crop(a.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox())
    if o.get('fill'):  # line art with see-through insides: paint the inside white
        m = Image.new('L', (a.width + 2, a.height + 2), 0); m.paste(a.getchannel('A').point(lambda v: 255 if v > 90 else 0), (1, 1))
        ImageDraw.floodfill(m, (0, 0), 128)
        body = m.point(lambda v: 0 if v == 128 else 255).crop((1, 1, a.width + 1, a.height + 1))
        w = Image.new('RGBA', a.size, (0, 0, 0, 0)); w.paste((255, 255, 255, 255), (0, 0), body); a = Image.alpha_composite(w, a)
    if 'hue' in o:  # repaint pale parts in one hue, leaving black lines alone
        px = a.load()
        for y in range(a.height):
            for x in range(a.width):
                r, g, b, t = px[x, y]
                h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
                if t and v > .55 and s < .45: px[x, y] = tuple(round(c * 255) for c in colorsys.hsv_to_rgb(o['hue'], .75, v * .88)) + (t,)
    if o.get('flip'): a = a.transpose(Image.FLIP_LEFT_RIGHT)
    if 'turn' in o: a = a.rotate(o['turn'], expand=True, resample=Image.BICUBIC)
    return a

with ThreadPoolExecutor(6) as ex: list(ex.map(fetch, {l[0] for k in only for l in R[k][1:]}))
for k in only:
    im = Image.new('RGB', (S, S), R[k][0])
    for l in R[k][1:]:
        i, h, x, y, o = (l + [{}])[:5] if len(l) < 5 else l
        a = layer(i, o)
        z = min(h * S / a.height, (o.get('w', .9)) * S / a.width)
        a = a.resize((max(1, round(a.width * z)), max(1, round(a.height * z))), Image.LANCZOS)
        im.paste(a, (round(x * S - a.width / 2), round(y * S - a.height / 2)), a)
    im.resize((640, 640), Image.LANCZOS).save(os.path.join(OUT, k + '.png'), optimize=True)

C, W = 236, 8
font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 16)
sheet = Image.new('RGB', (C * W, -(-len(only) // W) * (C + 20)), 'white'); d = ImageDraw.Draw(sheet)
for n, k in enumerate(only):
    x, y = n % W * C, n // W * (C + 20)
    sheet.paste(Image.open(os.path.join(OUT, k + '.png')).resize((C - 6, C - 6)), (x, y)); d.text((x + 4, y + C - 4), k, fill='black', font=font)
sheet.save(os.path.join(HERE, 'sheet.png')); print(len(only), 'made')
