"""Extract road sign images, numbers and names from the MNS 4597:2014 standard PDF.

Usage: python extract_signs.py <mns4597.pdf> <out_dir>
Writes <out_dir>/signs/*.jpg, <out_dir>/signs.json and a contact sheet <out_dir>/signs_sheet.pdf
for visual verification. Requires PyMuPDF.
"""
import json
import os
import re
import sys

import pymupdf

GROUPS = {
    "1": "Анхааруулах тэмдэг",
    "2": "Хориглох тэмдэг",
    "3": "Дарааллын тэмдэг",
    "4": "Заах тэмдэг",
    "5": "Мэдээлэх тэмдэг",
    "6": "Үйлчилгээний тэмдэг",
    "7": "Нэмэлт тэмдэг",
}
LABEL_RE = re.compile(r"^(\d)\.(\d{1,2})(?:\.([а-я]))?\*?$")
FIRST_PAGE, LAST_PAGE = 23, 44  # 1-based pages holding tables A.1–A.7
MID_X = 306  # splits the two (image, name) column pairs
MAX_PX = 200
TRANSLIT = str.maketrans({"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ж": "zh", "з": "z", "и": "i"})
NAME_FIX = {
    "1.29.а": "Эргэх чиг", "4.1.б": "Баруун гар тийш явна",
    "4.2.а": "Саадыг баруун гар талаар тойрч гарна",
    "4.2.в": "Саадыг баруун буюу зүүн гар талаар тойрч гарна",
    "5.20.а": "Явган хүний гарам", "5.30.а": "Мухар зам", "5.38.а": "Чиглэлийн дугаар",
    "5.39": "Тойрч гарах бүдүүвч", "5.40.а": "Тойрч гарах чиг", "5.40.б": "Тойрч гарах чиг",
    "5.40.в": "Тойрч гарах чиг", "5.41.а": "Эсрэг талын зорчих хэсгээр тойрч гарах заалт",
    "5.41.б": "Эсрэг талын зорчих хэсгээр тойрч гарах заалт", "7.4.а": "Тээврийн хэрэгслийн төрөл",
}


def clear_background(pix):
    """Make the white page background around a sign transparent (flood fill from the edges)."""
    from collections import deque
    from PIL import Image
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples).convert("RGBA")
    w, h = img.size
    px = img.load()
    light = lambda p: min(p[0], p[1], p[2])
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))
    edge = []
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        if light(px[x, y]) < 215:
            edge.append((x, y))
            continue
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                q.append((nx, ny))
    for x, y in edge:  # soften the anti-aliased rim
        r, g, b, a = px[x, y]
        lv = light((r, g, b))
        if lv > 150:
            px[x, y] = (r, g, b, int(255 * (255 - lv) / 105))
    return img


def clean(s):
    return re.sub(r"\s+", " ", s).strip()


def main(pdf_path, out_dir):
    os.makedirs(os.path.join(out_dir, "signs"), exist_ok=True)
    doc = pymupdf.open(pdf_path)
    signs = []
    for pno in range(FIRST_PAGE - 1, LAST_PAGE):
        page = doc[pno]
        words = page.get_text("words")
        header_bottom = 0
        for b in page.get_text("blocks"):
            if "Тэмдгийн дүрс" in b[4]:
                header_bottom = max(header_bottom, b[3])
        footer_top = 740
        img_rects = []
        for img in page.get_images(full=True):
            img_rects.extend(page.get_image_rects(img[0]))
        # name text: words in the name columns, below header, not labels
        for side in ("L", "R"):
            in_col = (lambda x: x < MID_X) if side == "L" else (lambda x: x >= MID_X)
            labels = []
            for w in words:
                x0, y0, x1, y1, t = w[:5]
                m = LABEL_RE.match(t)
                if m and in_col((x0 + x1) / 2) and y0 > header_bottom:
                    labels.append((y0, y1, x0, x1, t.rstrip("*"), t.endswith("*")))
            labels.sort()
            # group labels on the same line
            lgroups = []
            for lb in labels:
                if lgroups and abs(lgroups[-1][0][0] - lb[0]) < 5:
                    lgroups[-1].append(lb)
                else:
                    lgroups.append([lb])
            # name words: every non-label word in this half of the table
            img_x = (90, 240) if side == "L" else (330, 460)
            nwords = [w for w in words
                      if in_col((w[0] + w[2]) / 2) and w[1] > header_bottom
                      and w[3] < footer_top and not LABEL_RE.match(w[4])]
            # cluster name words into lines then blocks
            nwords.sort(key=lambda w: (round(w[1]), w[0]))
            blocks = []
            for w in nwords:
                if blocks and w[1] - blocks[-1]["y1"] < 8:
                    blocks[-1]["words"].append(w)
                    blocks[-1]["y1"] = max(blocks[-1]["y1"], w[3])
                else:
                    blocks.append({"y0": w[1], "y1": w[3], "words": [w]})
            for b in blocks:
                ws = sorted(b["words"], key=lambda w: (round(w[1] / 3), w[0]))
                b["text"] = clean(" ".join(w[4] for w in ws))
                b["cy"] = (b["y0"] + b["y1"]) / 2
            prev_bottom = header_bottom
            for g in lgroups:
                top = min(l[0] for l in g)
                bottom = max(l[1] for l in g)
                region = pymupdf.Rect(img_x[0] - 40, prev_bottom - 2, img_x[1] + 40, top + 1)
                inside = [r for r in img_rects
                          if region.contains(pymupdf.Point((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2))]
                cy = (prev_bottom + bottom) / 2
                name = None
                if blocks:
                    best = min(blocks, key=lambda b: abs(b["cy"] - cy))
                    name = best["text"]
                prev_bottom = bottom
                if not inside:
                    continue
                clip = inside[0]
                for r in inside[1:]:
                    clip |= r
                ids = [l[4] for l in g]
                sid = ids[0] if len(ids) == 1 else ids[0] + "–" + ids[-1].split(".")[-1]
                scale = MAX_PX / max(clip.width, clip.height)
                pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=clip, alpha=False)
                fname = "s_" + re.sub(r"[^0-9a-zа-я]+", "_", sid).translate(TRANSLIT) + ".webp"
                clear_background(pix).save(os.path.join(out_dir, "signs", fname), "WEBP", quality=82, method=6)
                signs.append({
                    "id": sid,
                    "labels": ids,
                    "group": GROUPS[ids[0][0]],
                    "name": name,
                    "individual": any(l[5] for l in g),
                    "file": fname,
                    "page": pno + 1,
                })
    for s in signs:  # names the two-column table layout splits wrongly (checked against the PDF)
        s["name"] = NAME_FIX.get(s["id"], s["name"])
    with open(os.path.join(out_dir, "signs.json"), "w", encoding="utf-8") as f:
        json.dump(signs, f, ensure_ascii=False, indent=1)
    # contact sheet for checking
    sheet = pymupdf.open()
    per_row, cell_w, cell_h = 5, 115, 150
    font = pymupdf.Font(fontfile="C:/Windows/Fonts/arial.ttf")
    for i, s in enumerate(signs):
        k = i % 25
        if k == 0:
            pg = sheet.new_page(width=per_row * cell_w, height=5 * cell_h)
            pg.insert_font(fontname="ar", fontfile="C:/Windows/Fonts/arial.ttf")
        x, y = (k % per_row) * cell_w, (k // per_row) * cell_h
        import io
        from PIL import Image
        buf = io.BytesIO()
        Image.open(os.path.join(out_dir, "signs", s["file"])).save(buf, "PNG")
        pg.insert_image(pymupdf.Rect(x + 15, y + 5, x + 100, y + 90), stream=buf.getvalue(), keep_proportion=True)
        tw = pymupdf.TextWriter(pg.rect)
        tw.fill_textbox(pymupdf.Rect(x + 3, y + 92, x + cell_w - 3, y + cell_h - 2),
                        s["id"] + " " + (s["name"] or "???"), font=font, fontsize=8)
        tw.write_text(pg)
    sheet.save(os.path.join(out_dir, "signs_sheet.pdf"))
    print(len(signs), "signs")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
