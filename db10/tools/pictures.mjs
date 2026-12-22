// Small ready-made pictures for the home and launcher pages (site/img/s): covers, their mirror image with the fade
// already in it, a tiny blurred copy for the light on the walls, and list icons. Run after changing covers or icons:
//   node tools/pictures.mjs   (needs python3 with Pillow)
import { execFileSync } from 'node:child_process'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
console.log(execFileSync('python3', ['-c', `
import json,os,sys
from PIL import Image,ImageFilter,ImageOps,ImageEnhance
os.makedirs('img/s',exist_ok=True)
for g in json.load(open('games.json'))['games']:
    i=g['id'];c=Image.open(g['cover']).convert('RGB').resize((520,780),Image.LANCZOS);c.save(f'img/s/{i}.webp',quality=82,method=6)
    r=ImageOps.flip(c).resize((260,390),Image.LANCZOS).crop((0,0,260,72)).convert('RGBA');a=Image.new('L',(1,72))
    for y in range(72):a.putpixel((0,y),int(48*(1-y/71)))
    r.putalpha(a.resize((260,72)));r.save(f'img/s/{i}-re.webp',quality=60,method=6)
    w=Image.new('RGB',(160,120));k=c.resize((160,240),Image.LANCZOS).crop((0,60,160,180)).filter(ImageFilter.GaussianBlur(13));k=ImageEnhance.Color(k).enhance(1.5);m=Image.new('L',(160,120))
    for y in range(120):
        for x in range(160):
            d=((x-79.5)/80)**2+((y-59.5)/60)**2;d=d**.5;m.putpixel((x,y),int(184*max(0,min(1,(.72-d)/.62))))
    w=k.convert('RGBA');w.putalpha(m.filter(ImageFilter.GaussianBlur(2)));w.save(f'img/s/{i}-lit.webp',quality=80,method=6)
    Image.open(g['icon']).convert('RGB').resize((132,132),Image.LANCZOS).save(f'img/s/{i}-icon.webp',quality=84,method=6)
print(sum(os.path.getsize('img/s/'+f) for f in os.listdir('img/s'))//1024,'KB in',len(os.listdir('img/s')),'pictures')
`], { cwd: site }).toString().trim());
