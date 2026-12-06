from __future__ import annotations

import base64
import io
import json
import os
import re
from typing import Any

import cv2
import pymupdf as fitz
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel
from rapidocr_onnxruntime import RapidOCR

app = FastAPI(title="GramSetu Multi-Pass OCR & PyMuPDF Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_OCR_ENGINE: RapidOCR | None = None


def get_ocr() -> RapidOCR:
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE


def _run_rapid(img_bgr: np.ndarray) -> tuple[list[dict[str, Any]], float]:
    engine = get_ocr()
    result, _ = engine(img_bgr)
    if not result:
        return [], 0.0
    lines: list[dict[str, Any]] = []
    scores: list[float] = []
    for entry in result:
        box, text, conf = entry[0], str(entry[1] or "").strip(), float(entry[2] or 0.0)
        # Filter isolated single-character OCR noise unless digit
        cleaned = re.sub(r"\s+", " ", text).strip()
        if len(cleaned) < 2 and not cleaned.isdigit():
            continue
        lines.append({"text": cleaned, "confidence": round(conf, 4), "box": box})
        scores.append(conf)
    avg_conf = sum(scores) / len(scores) if scores else 0.0
    return lines, avg_conf


def _rotate_image(img: np.ndarray, angle: int) -> np.ndarray:
    if angle == 90:
        return cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
    if angle == 180:
        return cv2.rotate(img, cv2.ROTATE_180)
    if angle == 270:
        return cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)
    return img


def _order_quad(pts: np.ndarray) -> np.ndarray:
    rect = np.zeros((4, 2), dtype="float32")
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    diff = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect


def _perspective_card_warp(img: np.ndarray) -> np.ndarray | None:
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edged = cv2.Canny(blurred, 50, 150)
    contours, _ = cv2.findContours(edged, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    contours = sorted(contours, key=cv2.contourArea, reverse=True)[:5]
    img_area = float(h * w)
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area < img_area * 0.28 or area > img_area * 0.96:
            continue
        peri = cv2.arcLength(cnt, True)
        approx = cv2.approxPolyDP(cnt, 0.02 * peri, True)
        if len(approx) == 4:
            rect = _order_quad(approx.reshape(4, 2).astype("float32"))
            width_a = np.linalg.norm(rect[2] - rect[3])
            width_b = np.linalg.norm(rect[1] - rect[0])
            height_a = np.linalg.norm(rect[1] - rect[2])
            height_b = np.linalg.norm(rect[0] - rect[3])
            max_w = int(max(width_a, width_b))
            max_h = int(max(height_a, height_b))
            if max_w < 120 or max_h < 80:
                return None
            dst = np.array(
                [[0, 0], [max_w - 1, 0], [max_w - 1, max_h - 1], [0, max_h - 1]],
                dtype="float32",
            )
            matrix = cv2.getPerspectiveTransform(rect, dst)
            return cv2.warpPerspective(img, matrix, (max_w, max_h))
    return None


def _enhance_contrast(img: np.ndarray) -> np.ndarray:
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB) if img.ndim == 3 else cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_GRAY2BGR), cv2.COLOR_BGR2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    cl = clahe.apply(l_chan)
    merged = cv2.merge((cl, a_chan, b_chan))
    enhanced = cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)
    kernel = np.array([[0, -1, 0], [-1, 5, -1], [0, -1, 0]], dtype=np.float32)
    return cv2.filter2D(enhanced, -1, kernel)


def _adaptive_threshold_bgr(img: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    denoised = cv2.bilateralFilter(gray, 7, 45, 45)
    thresh = cv2.adaptiveThreshold(
        denoised,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        21,
        10,
    )
    return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)


def _word_projection_crop_bands(img: np.ndarray) -> list[np.ndarray]:
    """Split sparse/wide layouts cleanly along horizontal ink-projection bands."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    _, inv = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    # Remove tiny salt noise
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 2))
    cleaned = cv2.morphologyEx(inv, cv2.MORPH_OPEN, kernel)
    row_sum = np.sum(cleaned > 0, axis=1)
    h, w = img.shape[:2]
    threshold = max(4, int(w * 0.008))
    bands: list[np.ndarray] = []
    in_band = False
    start = 0
    for y in range(h):
        if row_sum[y] >= threshold and not in_band:
            in_band = True
            start = max(0, y - 6)
        elif row_sum[y] < threshold and in_band:
            in_band = False
            end = min(h, y + 6)
            if end - start >= 18:
                bands.append(img[start:end, :])
    if in_band:
        end = h
        if end - start >= 18:
            bands.append(img[start:end, :])
    return bands if len(bands) > 1 else []


def _score_lines(lines: list[dict[str, Any]], avg_conf: float) -> float:
    text = " ".join(item["text"] for item in lines)
    alnum = sum(ch.isalnum() for ch in text)
    return (alnum * 1.0) + (avg_conf * 40.0)


def _best_oriented_image(img: np.ndarray) -> tuple[np.ndarray, int, list[dict[str, Any]], float]:
    best_angle = 0
    best_img = img
    best_lines, best_conf = _run_rapid(img)
    best_score = _score_lines(best_lines, best_conf)

    # Probe 90/180/270 when 0° score is low or sparse
    if len(" ".join(l["text"] for l in best_lines)) < 45 or best_conf < 0.72:
        for angle in (90, 180, 270):
            candidate = _rotate_image(img, angle)
            c_lines, c_conf = _run_rapid(candidate)
            c_score = _score_lines(c_lines, c_conf)
            if c_score > best_score:
                best_score = c_score
                best_angle = angle
                best_img = candidate
                best_lines = c_lines
                best_conf = c_conf
    return best_img, best_angle, best_lines, best_conf


def _multipass_ocr_image(img: np.ndarray) -> dict[str, Any]:
    # Resize tiny images up slightly for reliable OCR
    h, w = img.shape[:2]
    if max(h, w) < 900:
        scale = 900.0 / max(1, max(h, w))
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)

    oriented, angle, raw_lines, raw_conf = _best_oriented_image(img)
    passes_run = [f"orientation_{angle}deg"]
    merged_lines: list[dict[str, Any]] = list(raw_lines)
    seen_texts = {item["text"].lower() for item in merged_lines}

    def add_pass(name: str, candidate_img: np.ndarray) -> None:
        passes_run.append(name)
        lines, _ = _run_rapid(candidate_img)
        for item in lines:
            key = item["text"].lower()
            if key not in seen_texts:
                seen_texts.add(key)
                merged_lines.append(item)

    warped = _perspective_card_warp(oriented)
    working = warped if warped is not None else oriented
    if warped is not None:
        add_pass("perspective_card_warp", warped)

    enhanced = _enhance_contrast(working)
    add_pass("clahe_contrast", enhanced)

    thresh = _adaptive_threshold_bgr(enhanced)
    add_pass("adaptive_threshold", thresh)

    # Word-projection band fallback when sparse text remains
    if len(merged_lines) < 5:
        bands = _word_projection_crop_bands(enhanced)
        if bands:
            passes_run.append("word_projection_bands")
            for band in bands[:8]:
                b_lines, _ = _run_rapid(band)
                for item in b_lines:
                    key = item["text"].lower()
                    if key not in seen_texts:
                        seen_texts.add(key)
                        merged_lines.append(item)

    full_text = "\n".join(item["text"] for item in merged_lines)
    confs = [item["confidence"] for item in merged_lines]
    return {
        "text": full_text,
        "lines": merged_lines,
        "orientation_used": angle,
        "passes_run": passes_run,
        "confidence": round(sum(confs) / len(confs), 4) if confs else round(raw_conf, 4),
    }


def _decode_images_from_upload(raw_bytes: bytes, filename: str, content_type: str) -> list[np.ndarray]:
    is_pdf = (filename or "").lower().endswith(".pdf") or (content_type or "").lower() == "application/pdf"
    if is_pdf:
        doc = fitz.open(stream=raw_bytes, filetype="pdf")
        images: list[np.ndarray] = []
        try:
            for page_index in range(min(3, doc.page_count)):
                page = doc.load_page(page_index)
                pix = page.get_pixmap(matrix=fitz.Matrix(2.5, 2.5), alpha=False)
                arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
                images.append(cv2.cvtColor(arr, cv2.COLOR_RGB2BGR))
        finally:
            doc.close()
        return images

    buf = np.frombuffer(raw_bytes, dtype=np.uint8)
    decoded = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if decoded is None:
        raise HTTPException(status_code=400, detail="Unsupported or unreadable image/PDF file.")
    return [decoded]


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "engine": "rapidocr+opencv+pymupdf"}


@app.post("/ocr")
async def ocr_endpoint(
    file: UploadFile = File(...),
    doc_type: str = Form("auto"),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")

    pages = _decode_images_from_upload(raw_bytes, file.filename or "", file.content_type or "")
    all_lines: list[dict[str, Any]] = []
    all_texts: list[str] = []
    passes_summary: list[str] = []
    orientations: list[int] = []
    confs: list[float] = []

    for page_img in pages:
        res = _multipass_ocr_image(page_img)
        if res["text"]:
            all_texts.append(res["text"])
        all_lines.extend(res["lines"])
        passes_summary.extend(res["passes_run"])
        orientations.append(res["orientation_used"])
        confs.append(res["confidence"])

    return {
        "engine": "rapidocr+opencv+pymupdf",
        "doc_type": doc_type,
        "page_count": len(pages),
        "orientation_used": orientations[0] if orientations else 0,
        "passes_run": sorted(set(passes_summary)),
        "confidence": round(sum(confs) / len(confs), 4) if confs else 0.0,
        "text": "\n".join(all_texts),
        "lines": all_lines,
        "stored_on_disk": False,
    }


@app.post("/inspect-pdf")
async def inspect_pdf(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty PDF file uploaded.")

    try:
        doc = fitz.open(stream=raw_bytes, filetype="pdf")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid PDF file: {exc}") from exc

    pages: list[dict[str, Any]] = []
    widgets: list[dict[str, Any]] = []
    try:
        for page_index in range(doc.page_count):
            page = doc.load_page(page_index)
            rect = page.rect
            pages.append({"page": page_index + 1, "width": round(rect.width, 2), "height": round(rect.height, 2)})
            for w in page.widgets() or []:
                widgets.append(
                    {
                        "page": page_index + 1,
                        "field_name": w.field_name,
                        "field_label": w.field_label or w.field_name,
                        "field_type": w.field_type_string,
                        "rect": [round(w.rect.x0, 2), round(w.rect.y0, 2), round(w.rect.x1, 2), round(w.rect.y1, 2)],
                    }
                )
        page_count = doc.page_count
    finally:
        doc.close()

    return {
        "page_count": page_count,
        "is_fillable": len(widgets) > 0,
        "widget_count": len(widgets),
        "pages": pages,
        "widgets": widgets,
    }


class FillPdfJsonPayload(BaseModel):
    pdf_base64: str
    fields: dict[str, Any] = {}
    placements: list[dict[str, Any]] = []
    photo_base64: str | None = None
    photo_box: dict[str, Any] | None = None
    render_previews: bool = True


def _apply_pdf_stamp(
    pdf_bytes: bytes,
    *,
    fields: dict[str, Any],
    placements: list[dict[str, Any]],
    photo_base64: str | None,
    photo_box: dict[str, Any] | None,
    render_previews: bool,
) -> dict[str, Any]:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    filled_widgets = 0
    stamped_overlays = 0
    matched_widget_names: set[str] = set()

    try:
        normalized_fields = {str(k): "" if v is None else str(v) for k, v in (fields or {}).items()}
        for page_index in range(doc.page_count):
            page = doc.load_page(page_index)
            for widget in page.widgets() or []:
                wname = widget.field_name or ""
                if wname in normalized_fields and normalized_fields[wname].strip():
                    widget.field_value = normalized_fields[wname].strip()
                    widget.update()
                    matched_widget_names.add(wname)
                    filled_widgets += 1

        for item in placements or []:
            val = str(item.get("value") or "").strip()
            if not val:
                continue
            widget_name = str(item.get("widgetName") or "")
            if widget_name and widget_name in matched_widget_names:
                continue
            page_num = int(item.get("page") or 1)
            if page_num < 1 or page_num > doc.page_count:
                continue
            page = doc.load_page(page_num - 1)
            x = float(item.get("x") or 180)
            y = float(item.get("y") or 150)
            size = float(item.get("size") or 10)
            max_width = float(item.get("maxWidth") or 220)
            rect = fitz.Rect(x, y - size - 2, x + max_width, y + size * 2.2)
            page.draw_rect(fitz.Rect(x - 1, y - size, x + max_width, y + 4), color=None, fill=(1, 1, 1), fill_opacity=0.85)
            page.insert_textbox(
                rect,
                val,
                fontsize=size,
                fontname="helv",
                color=(0.08, 0.19, 0.36),
            )
            stamped_overlays += 1

        if photo_base64 and photo_box:
            raw_b64 = photo_base64.split(",", 1)[1] if "," in photo_base64 else photo_base64
            try:
                photo_bytes = base64.b64decode(raw_b64)
                p_page = int(photo_box.get("page") or 1)
                if 1 <= p_page <= doc.page_count:
                    page = doc.load_page(p_page - 1)
                    px = float(photo_box.get("x") or 455)
                    py = float(photo_box.get("y") or 64)
                    pw = float(photo_box.get("width") or 92)
                    ph = float(photo_box.get("height") or 108)
                    photo_rect = fitz.Rect(px, py, px + pw, py + ph)
                    page.draw_rect(photo_rect, color=(0.15, 0.35, 0.28), fill=(1, 1, 1), width=1)
                    page.insert_image(photo_rect, stream=photo_bytes, keep_proportion=True)
            except Exception:
                pass

        out_bytes = doc.tobytes(deflate=True)
        previews: list[str] = []
        if render_previews:
            # Render from filled PDF bytes so widget updates appear cleanly in previews too
            preview_doc = fitz.open(stream=out_bytes, filetype="pdf")
            try:
                for i in range(min(3, preview_doc.page_count)):
                    pix = preview_doc.load_page(i).get_pixmap(matrix=fitz.Matrix(1.6, 1.6), alpha=False)
                    previews.append(f"data:image/png;base64,{base64.b64encode(pix.tobytes('png')).decode('ascii')}")
            finally:
                preview_doc.close()
    finally:
        doc.close()

    return {
        "pdf_bytes": out_bytes,
        "filled_count": filled_widgets + stamped_overlays,
        "filled_widgets": filled_widgets,
        "stamped_overlays": stamped_overlays,
        "preview_pages": previews,
    }


@app.post("/fill-pdf")
async def fill_pdf_json(
    payload: FillPdfJsonPayload,
    download: int = Query(0),
) -> Any:
    try:
        pdf_bytes = base64.b64decode(payload.pdf_base64)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid pdf_base64: {exc}") from exc

    res = _apply_pdf_stamp(
        pdf_bytes,
        fields=payload.fields,
        placements=payload.placements,
        photo_base64=payload.photo_base64,
        photo_box=payload.photo_box,
        render_previews=payload.render_previews and not bool(download),
    )

    if download:
        return Response(
            content=res["pdf_bytes"],
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="GramSetu_Filled_Form.pdf"'},
        )

    return {
        "pdf_base64": base64.b64encode(res["pdf_bytes"]).decode("ascii"),
        "filled_count": res["filled_count"],
        "filled_widgets": res["filled_widgets"],
        "stamped_overlays": res["stamped_overlays"],
        "preview_pages": res["preview_pages"],
    }


@app.post("/fill-pdf-multipart")
async def fill_pdf_multipart(
    file: UploadFile = File(...),
    fields_json: str = Form("{}"),
    placements_json: str = Form("[]"),
    photo_base64: str = Form(""),
    photo_box_json: str = Form(""),
    download: int = Query(0),
) -> Any:
    pdf_bytes = await file.read()
    fields = json.loads(fields_json or "{}")
    placements = json.loads(placements_json or "[]")
    photo_box = json.loads(photo_box_json) if photo_box_json else None
    res = _apply_pdf_stamp(
        pdf_bytes,
        fields=fields,
        placements=placements,
        photo_base64=photo_base64 or None,
        photo_box=photo_box,
        render_previews=not bool(download),
    )
    if download:
        return Response(
            content=res["pdf_bytes"],
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="GramSetu_Filled_Form.pdf"'},
        )
    return {
        "pdf_base64": base64.b64encode(res["pdf_bytes"]).decode("ascii"),
        "filled_count": res["filled_count"],
        "preview_pages": res["preview_pages"],
    }
