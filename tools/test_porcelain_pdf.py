import json
import tempfile
import unittest
from pathlib import Path

from build_porcelain_pdf import build_pdf, price_line


FONT = Path("/usr/share/fonts/truetype/wqy/wqy-microhei.ttc")


class PriceLineTest(unittest.TestCase):
    def test_estimate_is_biao_jia(self):
        line = price_line({"kind": "estimate", "currency": "EUR", "low": 1000, "high": 2000, "text": "估价 EUR 1,000–2,000"})
        self.assertTrue(line.startswith("标价 "))
        self.assertNotIn("起拍价", line)

    def test_starting_keeps_the_word(self):
        line = price_line({"kind": "starting", "currency": "EUR", "low": 100, "high": 100, "text": "起拍价 EUR 100"})
        self.assertTrue(line.startswith("起拍价 "))

    def test_unknown_does_not_invent_a_starting_bid(self):
        self.assertNotIn("起拍价", price_line({"kind": "unknown", "text": "未见估价或起拍价"}))


class PdfTest(unittest.TestCase):
    def test_pdf_uses_only_the_given_lots(self):
        if not FONT.is_file():
            self.skipTest("Chinese font is not installed")
        digest = {
            "date": "2026-11-29",
            "houses": [{"id": "christies", "name": "佳士得"}],
            "sales": [{
                "id": "christies-16",
                "houseId": "christies",
                "status": "upcoming",
                "title": "Art d'Asie",
                "whenShanghai": "2026-12-09 17:00（巴黎）",
                "city": "巴黎",
                "lots": [{
                    "lot": "56",
                    "title": "雍正粉彩盖罐",
                    "price": {"kind": "estimate", "currency": "EUR", "low": 40000, "high": 60000, "text": "估价 EUR 40,000–60,000"},
                    "url": "https://www.christies.com/en/lot/lot-6623026",
                    "image": None,
                }],
            }],
        }
        blob = build_pdf(digest, Path(tempfile.mkdtemp()), FONT)
        self.assertTrue(blob.startswith(b"%PDF-"))
        from pypdf import PdfReader
        from io import BytesIO
        text = "\n".join(page.extract_text() or "" for page in PdfReader(BytesIO(blob)).pages)
        self.assertIn("佳士得", text)
        self.assertIn("雍正粉彩盖罐", text)
        self.assertIn("标价 EUR 40,000–60,000", text)
        self.assertIn("上海时间 2026-12-09 17:00", text)
        self.assertIn("https://www.christies.com/en/lot/lot-6623026", text)
        self.assertNotIn("起拍价 EUR", text)
        self.assertNotIn("并不存在的拍品", text)


if __name__ == "__main__":
    unittest.main()
