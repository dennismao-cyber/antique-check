#!/usr/bin/env python3
"""Write a phone-width PDF of one porcelain digest day.

Reads porcelain/data/YYYY-MM-DD.json and the JPEGs it points at. Does not
invent lots or prices. The public GitHub Pages site does not serve this file.

    python3 tools/build_porcelain_pdf.py --date YYYY-MM-DD

Omit --date to use porcelain/data/index.json latest. Output is
porcelain/pdf/YYYY-MM-DD.pdf, meant to be emailed, not published.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from fpdf import FPDF

ROOT = Path(__file__).resolve().parents[1]
PORCELAIN = ROOT / "porcelain"
FONT_CANDIDATES = [
    Path("/usr/share/fonts/truetype/wqy/wqy-microhei.ttc"),
    Path("/usr/share/fonts/truetype/wqy/wqy-microhei.ttf"),
    Path("/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf"),
]
STATUS = {"live": "进行中", "upcoming": "即将开始", "ended": "刚结束"}


def price_line(price: dict | None) -> str:
    if not isinstance(price, dict):
        return "标价未写"
    amount = price_amount(price)
    if price.get("kind") == "starting":
        return f"起拍价 {amount}" if amount else "起拍价未写"
    if price.get("kind") == "estimate":
        return f"标价 {amount}" if amount else "标价未写"
    text = str(price.get("text") or "")
    text = text.replace("或起拍价", "").replace("起拍价", "").strip()
    return text or "标价未公布"


def price_amount(price: dict) -> str:
    low, high, currency = price.get("low"), price.get("high"), price.get("currency")
    if low is not None and high is not None and currency:
        return f"{currency} {int(low):,}–{int(high):,}"
    return re.sub(r"^(估价|起拍价)\s*", "", str(price.get("text") or "")).strip()


def http_url(value) -> str:
    text = str(value or "").strip()
    return text if text.startswith("http://") or text.startswith("https://") else ""


def official_url(sale: dict, lot: dict | None) -> str:
    lot = lot or {}
    return http_url(lot.get("url")) or http_url(sale.get("url")) or http_url(sale.get("houseUrl"))


def short_when(value) -> str:
    text = re.split(r"[（(]", str(value or ""), maxsplit=1)[0].strip()
    match = re.match(r"\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?", text)
    return match.group(0) if match else text


def find_font(explicit: Path | None) -> Path:
    if explicit:
        if not explicit.is_file():
            raise SystemExit(f"找不到字体：{explicit}")
        return explicit
    for candidate in FONT_CANDIDATES:
        if candidate.is_file():
            return candidate
    raise SystemExit("找不到中文字体。安装文泉驿微米黑，或传 --font /path/to/font.ttf")


class DigestPDF(FPDF):
    def header(self):
        self.set_fill_color(247, 244, 239)
        self.rect(0, 0, self.w, self.h, "F")


def write_line(pdf, text, size, color, height):
    pdf.set_x(pdf.l_margin)
    pdf.set_font("hei", size=size)
    pdf.set_text_color(*color)
    pdf.multi_cell(pdf.epw, height, text or " ", new_x="LMARGIN", new_y="NEXT")


def build_pdf(digest: dict, image_root: Path, font: Path) -> bytes:
    pdf = DigestPDF(format=(108, 192), unit="mm")
    pdf.set_auto_page_break(auto=True, margin=8)
    pdf.set_margins(6, 8, 6)
    pdf.add_font("hei", fname=str(font))
    pdf.add_page()
    write_line(pdf, "古董捡漏", 18, (31, 26, 20), 9)
    write_line(pdf, "中国瓷器海外拍卖日报", 10, (111, 103, 94), 6)
    write_line(pdf, str(digest.get("date") or ""), 10, (31, 26, 20), 6)
    write_line(pdf, "标价是拍卖行公开的估价。只有数据写明起拍价时，才标起拍价。", 8, (111, 103, 94), 4.5)
    pdf.ln(2)
    houses = {house.get("id"): house for house in digest.get("houses") or []}
    for sale in digest.get("sales") or []:
        house = houses.get(sale.get("houseId")) or {}
        house_name = house.get("name") or sale.get("houseId") or ""
        status = STATUS.get(sale.get("status"), sale.get("status") or "")
        write_line(pdf, "  ·  ".join(part for part in (house_name, status) if part), 9, (42, 98, 143), 5)
        write_line(pdf, sale.get("title") or "未命名专场", 13, (31, 26, 20), 6)
        when = short_when(sale.get("whenShanghai"))
        if when:
            write_line(pdf, f"上海时间 {when}", 8, (111, 103, 94), 4.5)
        city = re.split(r"[（(]", str(sale.get("city") or ""), maxsplit=1)[0].strip()
        if city:
            write_line(pdf, city, 8, (111, 103, 94), 4.5)
        lots = sale.get("lots") or []
        if not lots:
            write_line(pdf, "这次没有逐件拍品。", 8, (111, 103, 94), 5)
        for lot in lots:
            image = str(lot.get("image") or "")
            if image and ".." not in image:
                path = image_root / image
                if path.is_file():
                    pdf.set_x(pdf.l_margin)
                    try:
                        pdf.image(str(path), w=pdf.epw)
                        pdf.ln(1)
                    except Exception:
                        pass
            number = str(lot.get("lot") or "").strip()
            write_line(pdf, f"拍品号 {number}" if number else "未编号", 8, (111, 103, 94), 4.5)
            write_line(pdf, lot.get("title") or "未命名拍品", 11, (31, 26, 20), 5.5)
            line = price_line(lot.get("price"))
            color = (196, 71, 58) if line.startswith("标价") or line.startswith("起拍价") else (111, 103, 94)
            write_line(pdf, line, 10, color, 5)
            url = official_url(sale, lot)
            if url:
                pdf.set_x(pdf.l_margin)
                pdf.set_font("hei", size=7)
                pdf.set_text_color(42, 98, 143)
                pdf.multi_cell(pdf.epw, 3.8, url, link=url, new_x="LMARGIN", new_y="NEXT")
            pdf.ln(1.5)
        pdf.ln(2)
    return bytes(pdf.output())


def load_digest(data_dir: Path, date: str | None) -> tuple[str, dict]:
    if not date:
        index = json.loads((data_dir / "index.json").read_text(encoding="utf-8"))
        date = index.get("latest") or ""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date or ""):
        raise SystemExit("日期要用 YYYY-MM-DD")
    path = data_dir / f"{date}.json"
    if not path.is_file():
        raise SystemExit(f"没有这一天的 JSON：{path}")
    digest = json.loads(path.read_text(encoding="utf-8"))
    if digest.get("date") != date:
        raise SystemExit("JSON 里的日期和文件名不一致")
    return date, digest


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a porcelain digest PDF for email.")
    parser.add_argument("--date", help="YYYY-MM-DD. Default is data/index.json latest.")
    parser.add_argument("--data", type=Path, default=PORCELAIN / "data")
    parser.add_argument("--images", type=Path, default=PORCELAIN, help="Directory that contains images/...")
    parser.add_argument("--font", type=Path, default=None)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()
    date, digest = load_digest(args.data, args.date)
    target = args.out or (PORCELAIN / "pdf" / f"{date}.pdf")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(build_pdf(digest, args.images, find_font(args.font)))
    print(f"wrote {target}")


if __name__ == "__main__":
    main()
