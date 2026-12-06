from __future__ import annotations

import json
from pathlib import Path

import pymupdf as fitz

DATA_DIR = Path(__file__).with_name("data")
SCHEMES_PATH = DATA_DIR / "schemes.json"
FORMS_DIR = DATA_DIR / "forms"
FORMS_DIR.mkdir(parents=True, exist_ok=True)


def build_scheme_pdf(scheme: dict, out_path: Path) -> None:
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)  # A4 portrait

    # Outer border & government header banner
    page.draw_rect(fitz.Rect(24, 24, 571, 818), color=(0.08, 0.28, 0.22), width=1.4)
    page.draw_rect(fitz.Rect(24, 24, 571, 88), color=None, fill=(0.08, 0.30, 0.23))
    page.insert_text((38, 48), "GOVERNMENT WELFARE APPLICATION FORM", fontsize=11, fontname="helv", color=(0.82, 0.96, 0.88))
    page.insert_text((38, 68), scheme["name"][:64], fontsize=13.5, fontname="hebo", color=(1, 1, 1))
    page.insert_text((38, 82), f"{scheme['authority']} | GramSetu Official Form Template", fontsize=8, fontname="helv", color=(0.85, 0.94, 0.89))

    # Photo box
    photo_box = scheme.get("photoBox") or {"x": 455, "y": 64, "width": 92, "height": 108}
    px, py, pw, ph = photo_box["x"], photo_box["y"], photo_box["width"], photo_box["height"]
    page.draw_rect(fitz.Rect(px, py, px + pw, py + ph), color=(0.12, 0.32, 0.25), fill=(0.98, 0.99, 0.98), width=1.1)
    page.insert_textbox(
        fitz.Rect(px + 4, py + ph / 2 - 14, px + pw - 4, py + ph / 2 + 16),
        "Passport\nPhoto",
        fontsize=8.5,
        fontname="helv",
        align=1,
        color=(0.35, 0.45, 0.41),
    )

    page.insert_text((38, 114), "SECTION A — APPLICANT & SCHEME DETAILS", fontsize=10, fontname="hebo", color=(0.08, 0.30, 0.23))
    if scheme.get("requires_portal_otp_captcha"):
        page.insert_text(
            (38, 128),
            "Note: Official portal requires live OTP/CAPTCHA. Use this sheet as your Grama One verified submission packet.",
            fontsize=7.8,
            fontname="helv",
            color=(0.65, 0.32, 0.04),
        )

    for field in scheme.get("fields", []):
        pdf_meta = field.get("pdf") or {}
        if int(pdf_meta.get("page") or 1) != 1:
            continue
        fx = float(pdf_meta.get("x") or 190)
        fy = float(pdf_meta.get("y") or 160)
        label_x = 38 if fx < 300 else 308
        label_w = fx - label_x - 6
        box_w = 112 if fx < 300 and any(
            (f2.get("pdf") or {}).get("y") == fy and (f2.get("pdf") or {}).get("x", 0) > 300
            for f2 in scheme["fields"]
        ) else (556 - fx if fx >= 300 else 255)
        if fx >= 300:
            box_w = 556 - fx

        page.insert_textbox(
            fitz.Rect(label_x, fy - 11, label_x + max(80, label_w), fy + 8),
            f"{field['label']}:",
            fontsize=8.3,
            fontname="helv",
            color=(0.15, 0.25, 0.22),
        )

        field_rect = fitz.Rect(fx, fy - 13, fx + max(90, box_w), fy + 6)
        page.draw_rect(field_rect, color=(0.55, 0.66, 0.61), fill=(0.985, 0.992, 0.988), width=0.7)

        if scheme.get("is_fillable_pdf") and field.get("widgetName"):
            widget = fitz.Widget()
            widget.field_name = field["widgetName"]
            widget.field_label = field["label"]
            widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
            widget.rect = field_rect
            widget.text_fontsize = float(pdf_meta.get("size") or 9.5)
            widget.text_color = (0.08, 0.19, 0.36)
            widget.fill_color = (0.985, 0.992, 0.988)
            widget.border_color = (0.55, 0.66, 0.61)
            page.add_widget(widget)

    # Declaration & Signature footer
    page.draw_line((38, 665), (556, 665), color=(0.75, 0.82, 0.78), width=0.8)
    page.insert_text((38, 684), "DECLARATION", fontsize=9.5, fontname="hebo", color=(0.08, 0.30, 0.23))
    page.insert_textbox(
        fitz.Rect(38, 692, 556, 738),
        "I hereby declare that all information provided above is true and matches my supporting government KYC documents.",
        fontsize=8.5,
        fontname="helv",
        color=(0.2, 0.28, 0.25),
    )
    page.insert_text((38, 782), "Date: _______________", fontsize=9, fontname="helv", color=(0.2, 0.28, 0.25))
    page.insert_text((365, 782), "Signature / Thumb Impression: ___________________", fontsize=9, fontname="helv", color=(0.2, 0.28, 0.25))

    doc.save(out_path)
    doc.close()


def main() -> None:
    schemes_data = json.loads(SCHEMES_PATH.read_text(encoding="utf-8"))
    for scheme in schemes_data.get("schemes", []):
        rel_pdf = scheme.get("official_pdf_path")
        if rel_pdf:
            out_path = DATA_DIR / rel_pdf
            out_path.parent.mkdir(parents=True, exist_ok=True)
            build_scheme_pdf(scheme, out_path)
            print("Generated:", out_path)


if __name__ == "__main__":
    main()
