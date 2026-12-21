import os
from PIL import Image, ImageDraw

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(BASE, "assets", "app-icon-source.png")
# 源图 1024x1024；取居中的方形区域，让脸部在任务栏/托盘小图标里也清晰
CROP = (90, 70, 934, 914)
MASTER = 1024


def make_icon():
    img = Image.open(SOURCE).convert("RGBA")
    if img.width != img.height:
        side = min(img.width, img.height)
        left = (img.width - side) // 2
        top = (img.height - side) // 2
        img = img.crop((left, top, left + side, top + side))

    scale = img.width / 1024
    box = tuple(int(v * scale) for v in CROP)
    img = img.crop(box).resize((MASTER, MASTER), Image.LANCZOS)

    # 圆形透明底，和原来图标、设置页的圆形头像保持一致
    mask_hi = Image.new("L", (MASTER * 4, MASTER * 4), 0)
    ImageDraw.Draw(mask_hi).ellipse((0, 0, MASTER * 4 - 1, MASTER * 4 - 1), fill=255)
    mask = mask_hi.resize((MASTER, MASTER), Image.LANCZOS)

    out = Image.new("RGBA", (MASTER, MASTER), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def save_all():
    icon = make_icon()
    os.makedirs(os.path.join(BASE, "build"), exist_ok=True)
    os.makedirs(os.path.join(BASE, "assets"), exist_ok=True)

    icon.resize((512, 512), Image.LANCZOS).save(os.path.join(BASE, "build", "icon.png"))
    icon.resize((256, 256), Image.LANCZOS).save(os.path.join(BASE, "assets", "tray.png"))
    icon.resize((64, 64), Image.LANCZOS).save(os.path.join(BASE, "assets", "tray-64.png"))
    icon.resize((256, 256), Image.LANCZOS).save(
        os.path.join(BASE, "build", "icon.ico"),
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print("icons generated")


if __name__ == "__main__":
    save_all()
