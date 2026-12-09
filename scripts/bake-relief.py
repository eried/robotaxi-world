# Bakes the globe relief textures from Natural Earth's public-domain shaded relief.
#   curl -LO https://naciscdn.org/naturalearth/50m/raster/SR_50M.zip && unzip SR_50M.zip
#   python scripts/bake-relief.py path/to/SR_50M.tif
# Writes, into assets/data:
#   relief-4096.jpg / relief-2048.jpg  hillshade, flat ground = 206, used as a light/shadow multiplier
#   rugged-1024.jpg                    how mountainous an area is (0..255), used to tint rock and snow
import sys
from PIL import Image, ImageFilter, ImageChops

Image.MAX_IMAGE_PIXELS = None
src = Image.open(sys.argv[1]).convert('L')
out = 'assets/data/'

for w in (4096, 2048):
    src.resize((w, w // 2), Image.LANCZOS).save(f'{out}relief-{w}.jpg', quality=80, optimize=True, progressive=True)

# ruggedness: distance from flat, spread out and stretched, so whole ranges read as mountains
small = src.resize((2048, 1024), Image.BOX)
flat = Image.new('L', small.size, 206)
dev = ImageChops.difference(small, flat).resize((1024, 512), Image.BOX)
dev = dev.filter(ImageFilter.GaussianBlur(2.2))
lo, hi = 2, 34
dev = dev.point(lambda v: max(0, min(255, int((v - lo) * 255 / (hi - lo)))))
dev.save(f'{out}rugged-1024.jpg', quality=85, optimize=True)
print('ok')
