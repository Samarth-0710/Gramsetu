from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from twilio.base.exceptions import TwilioRestException
from twilio.rest import Client

load_dotenv(Path(__file__).with_name(".env"), override=True)

app = FastAPI(title="GramSetu Voice Welfare & Grama One Prep API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class MatchRequest(BaseModel):
    transcript: str = Field(..., min_length=1)
    language: str = "en-IN"


class NotifyRequest(BaseModel):
    phone: str
    channel: str = "whatsapp"
    scheme_name: str
    sla_days: int = Field(default=21, ge=1, le=365)
    demo_instant: bool = False
    custom_message: str | None = None
    form_submitted: bool = False
    form_summary: str | None = None


SCHEME_CATALOG: list[dict[str, Any]] = [
    {
        "id": "gruha-lakshmi",
        "scheme_name": "Gruha Lakshmi",
        "member_group": "Woman Head",
        "annual_benefit": 24000,
        "benefit_display": "₹24,000/yr (₹2,000/mo)",
        "sla_days": 21,
        "required_documents": [
            "Aadhaar Card (Woman Head)",
            "BPL / Antyodaya Ration Card",
            "Aadhaar-Seeded Bank Passbook",
        ],
        "supports_voice_form": False,
    },
    {
        "id": "pm-kisan",
        "scheme_name": "PM-KISAN",
        "member_group": "Farmer / Head of Family",
        "annual_benefit": 6000,
        "benefit_display": "₹6,000/yr (₹2,000 x 3 installments)",
        "sla_days": 30,
        "required_documents": [
            "Aadhaar Card",
            "RTC / Pahani / Land Record",
            "Aadhaar-Seeded Bank Account",
        ],
        "supports_voice_form": True,
    },
    {
        "id": "raitha-vidya-nidhi",
        "scheme_name": "Raitha Vidya Nidhi",
        "member_group": "Student / Youth",
        "annual_benefit": 11000,
        "benefit_display": "Up to ₹11,000/yr Scholarship",
        "sla_days": 30,
        "required_documents": [
            "Student Aadhaar Card",
            "Farmer Parent FRUITS / Land ID",
            "School / College Bonafide & Marks Card",
            "Bank Passbook",
        ],
        "supports_voice_form": False,
    },
    {
        "id": "yuvanidhi",
        "scheme_name": "Yuvanidhi",
        "member_group": "Student / Youth",
        "annual_benefit": 36000,
        "benefit_display": "₹36,000/yr (₹3,000/mo Graduate · ₹1,500/mo Diploma)",
        "sla_days": 30,
        "required_documents": [
            "Aadhaar Card",
            "Degree / Diploma Certificate",
            "Karnataka Domicile Proof",
            "Bank Passbook",
        ],
        "supports_voice_form": False,
    },
    {
        "id": "sandhya-suraksha",
        "scheme_name": "Sandhya Suraksha",
        "member_group": "Senior Citizen",
        "annual_benefit": 14400,
        "benefit_display": "₹14,400/yr (₹1,200/mo Pension)",
        "sla_days": 25,
        "required_documents": [
            "Senior Citizen Aadhaar Card",
            "Age Proof (65+ yrs)",
            "BPL / Income Certificate",
            "Bank Passbook",
        ],
        "supports_voice_form": False,
    },
    {
        "id": "gruha-jyothi",
        "scheme_name": "Gruha Jyothi",
        "member_group": "Household",
        "annual_benefit": 12000,
        "benefit_display": "Up to ₹12,000/yr value (Free up to 200 units)",
        "sla_days": 15,
        "required_documents": [
            "Electricity RR / Consumer Account ID",
            "Aadhaar Card",
        ],
        "supports_voice_form": False,
    },
    {
        "id": "anna-bhagya",
        "scheme_name": "Anna Bhagya",
        "member_group": "Household",
        "annual_benefit": 8400,
        "benefit_display": "₹8,400/yr est. (Free Ration & DBT Support)",
        "sla_days": 21,
        "required_documents": [
            "BPL / Antyodaya Ration Card",
            "Family Aadhaar e-KYC",
            "Head of Family Bank Passbook",
        ],
        "supports_voice_form": False,
    },
    {
        "id": "pm-ujjwala",
        "scheme_name": "PM Ujjwala",
        "member_group": "Woman Head",
        "annual_benefit": 3600,
        "benefit_display": "₹3,600/yr LPG Refill Subsidy + Connection",
        "sla_days": 21,
        "required_documents": [
            "Woman Aadhaar Card",
            "BPL Ration Card",
            "LPG Consumer Book / Bank Passbook",
        ],
        "supports_voice_form": False,
    },
]


def _has_any(text: str, terms: tuple[str, ...]) -> bool:
    return any(term in text for term in terms)


def extract_attributes(transcript: str) -> dict[str, bool]:
    lowered = transcript.lower()
    is_bpl = _has_any(
        lowered,
        (
            "bpl",
            "below poverty",
            "low income",
            "poor",
            "ration card",
            "antyodaya",
            "ಬಿಪಿಎಲ್",
            "ಪಡಿತರ",
            "ಬಡ",
            "बीपीएल",
            "राशन कार्ड",
            "गरीब",
        ),
    )
    is_farmer = _has_any(
        lowered,
        (
            "farmer",
            "farm",
            "agricultur",
            "acre",
            "hectare",
            "land",
            "crop",
            "paddy",
            "mysuru",
            "ರೈತ",
            "ಕೃಷಿ",
            "ಎಕರೆ",
            "ಜಮೀನು",
            "ಭೂಮಿ",
            "किसान",
            "खेती",
            "एकड़",
            "जमीन",
            "ज़मीन",
        ),
    )
    has_woman_head = _has_any(
        lowered,
        (
            "wife",
            "homemaker",
            "housewife",
            "mother",
            "woman",
            "female",
            "widow",
            "ಮಹಿಳೆ",
            "ಗೃಹಿಣಿ",
            "ಹೆಂಡತಿ",
            "ತಾಯಿ",
            "ಪತ್ನಿ",
            "महिला",
            "गृहिणी",
            "पत्नी",
            "माँ",
            "माता",
        ),
    )
    has_student = _has_any(
        lowered,
        (
            "student",
            "school",
            "college",
            "daughter",
            "son",
            "children",
            "child",
            "kid",
            "diploma",
            "degree",
            "graduate",
            "b.sc",
            "bsc",
            "ba ",
            "b.com",
            "b.e",
            "btech",
            "study",
            "ವಿದ್ಯಾರ್ಥಿ",
            "ಶಾಲೆ",
            "ಕಾಲೇಜು",
            "ಮಗಳು",
            "ಮಗ",
            "ಮಕ್ಕಳು",
            "ಪದವಿ",
            "ಡಿಪ್ಲೊಮಾ",
            "छात्र",
            "स्कूल",
            "कॉलेज",
            "बेटी",
            "बेटा",
            "बच्चे",
            "स्नातक",
            "डिप्लोमा",
        ),
    )
    is_unemployed_grad = _has_any(
        lowered,
        (
            "unemployed",
            "looking for a job",
            "jobless",
            "graduate",
            "degree",
            "b.sc",
            "bsc",
            "diploma",
            "ನಿರುದ್ಯೋಗಿ",
            "ಕೆಲಸ",
            "ಪದವಿ",
            "बेरोजगार",
            "नौकरी",
            "स्नातक",
        ),
    )
    has_senior = _has_any(
        lowered,
        (
            "elderly",
            "grandmother",
            "grandfather",
            "senior",
            "old age",
            "aged",
            "retired",
            "pension",
            "ಅಜ್ಜಿ",
            "ಅಜ್ಜ",
            "ವೃದ್ಧ",
            "ಹಿರಿಯ",
            "ಪಿಂಚಣಿ",
            "बुजुर्ग",
            "दादी",
            "दादा",
            "नानी",
            "नाना",
            "पेंशन",
        ),
    )
    has_electricity = _has_any(
        lowered,
        (
            "electricity",
            "power",
            "meter",
            "house",
            "home",
            "domestic",
            "ವಿದ್ಯುತ್",
            "ಮನೆ",
            "ಕರೆಂಟ್",
            "बिजली",
            "घर",
        ),
    )
    has_lpg = _has_any(
        lowered,
        (
            "lpg",
            "gas",
            "cylinder",
            "cooking",
            "stove",
            "ಗ್ಯಾಸ್",
            "ಸಿಲಿಂಡರ್",
            "ಅಡುಗೆ",
            "गैस",
            "सिलेंडर",
            "रसोई",
        ),
    )
    return {
        "bpl": is_bpl,
        "farmer": is_farmer,
        "woman_head": has_woman_head,
        "student": has_student,
        "unemployed_graduate": is_unemployed_grad,
        "senior": has_senior,
        "electricity": has_electricity,
        "lpg": has_lpg,
    }


def match_household_schemes(transcript: str) -> dict[str, Any]:
    attrs = extract_attributes(transcript)
    reasons: dict[str, str] = {}

    if attrs["woman_head"] or attrs["bpl"]:
        reasons["gruha-lakshmi"] = (
            "Woman head / homemaker identified in a BPL or eligible household."
            if attrs["woman_head"]
            else "BPL ration-card household eligible under woman head of family."
        )

    if attrs["farmer"]:
        reasons["pm-kisan"] = "Cultivable landholding / farmer status detected in household details."
        if attrs["student"]:
            reasons["raitha-vidya-nidhi"] = "Farmer family with school or college-going children."

    if attrs["unemployed_graduate"]:
        reasons["yuvanidhi"] = "Recent degree / diploma graduate seeking employment in Karnataka."

    if attrs["senior"]:
        reasons["sandhya-suraksha"] = "Elderly / senior family member eligible for Karnataka social security pension."

    if attrs["electricity"] or attrs["bpl"] or attrs["woman_head"] or attrs["farmer"]:
        reasons["gruha-jyothi"] = "Domestic household eligible for free power subsidy up to 200 units/month."

    if attrs["bpl"]:
        reasons["anna-bhagya"] = "BPL / ration-card household eligible for monthly foodgrain & DBT support."

    if attrs["lpg"] or (attrs["woman_head"] and attrs["bpl"]):
        reasons["pm-ujjwala"] = "BPL / rural woman household using or needing subsidized LPG cooking gas."

    # If user enters a short general description without specific triggers, still return baseline household schemes
    if not reasons:
        reasons["gruha-jyothi"] = "Baseline domestic electricity subsidy available for Karnataka households."
        reasons["gruha-lakshmi"] = "Check eligibility for woman head of household monthly assistance."

    matched = []
    for scheme in SCHEME_CATALOG:
        reason = reasons.get(scheme["id"])
        if reason:
            matched.append({**scheme, "eligibility_reason": reason})

    total_annual_benefit = sum(item["annual_benefit"] for item in matched)
    return {
        "matched_schemes": matched,
        "total_annual_benefit": total_annual_benefit,
        "detected_attributes": attrs,
    }


def format_indian_e164(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] not in "6789":
        raise HTTPException(status_code=400, detail="Enter a valid 10-digit Indian mobile number.")
    return f"+91{digits}"


def build_stage_messages(scheme_name: str, sla_days: int, approval_date: datetime) -> list[dict[str, str]]:
    approval_date_str = approval_date.strftime("%d %b %Y")
    week_left_date = max(datetime.now(), approval_date - timedelta(days=7)).strftime("%d %b %Y")
    day_left_date = max(datetime.now(), approval_date - timedelta(days=1)).strftime("%d %b %Y")

    return [
        {
            "stage": 1,
            "key": "registration_completed",
            "title": "Scheme Registration Completed Successfully",
            "scheduled_date": "Immediate",
            "body": (
                "✅ *GramSetu — Scheme Registration Completed*\n\n"
                f"Your registration for *{scheme_name}* is confirmed with zero document mismatches.\n"
                f"• Sakala SLA: *{sla_days} Days*\n"
                f"• Expected Approval: *{approval_date_str}*\n\n"
                "Save this message as your Grama One Fast-Track receipt."
            ),
        },
        {
            "stage": 2,
            "key": "one_week_left",
            "title": "1-Week Left for Approval",
            "scheduled_date": week_left_date,
            "body": (
                "⏳ *GramSetu — 1-Week Left for Approval*\n\n"
                f"7 days remaining in the {sla_days}-day Sakala timeline for *{scheme_name}* "
                f"(Expected: *{approval_date_str}*). No action needed unless notified."
            ),
        },
        {
            "stage": 3,
            "key": "one_day_left",
            "title": "1-Day Left for Approval",
            "scheduled_date": day_left_date,
            "body": (
                "🔔 *GramSetu — 1-Day Left for Approval*\n\n"
                f"Tomorrow (*{approval_date_str}*) is the final Sakala SLA date for *{scheme_name}*. "
                "Keep your bank account Aadhaar-seeded for Direct Benefit Transfer (DBT)."
            ),
        },
        {
            "stage": 4,
            "key": "scheme_approved",
            "title": "Scheme Approved (Final Confirmation)",
            "scheduled_date": approval_date_str,
            "body": (
                "🎉 *GramSetu — Scheme Approved!*\n\n"
                f"Congratulations! Your application for *{scheme_name}* has been *APPROVED* under Sakala Guarantee. "
                "Your benefit disbursement is now active."
            ),
        },
    ]


def _is_set(val: str) -> bool:
    return bool(val) and not val.startswith("your_")


def _get_twilio_client() -> Client:
    load_dotenv(Path(__file__).with_name(".env"), override=True)
    account_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
    auth_token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
    if not _is_set(account_sid) or not _is_set(auth_token):
        raise HTTPException(
            status_code=400,
            detail="TWILIO_ACCOUNT_SID or TWILIO_AUTH_TOKEN is missing in backend/.env.",
        )
    return Client(account_sid, auth_token)


def _has_meta_cloud_config() -> bool:
    token = (os.getenv("WHATSAPP_CLOUD_TOKEN") or "").strip()
    phone_number_id = (os.getenv("WHATSAPP_PHONE_NUMBER_ID") or "").strip()
    return _is_set(token) and _is_set(phone_number_id)


def _send_whatsapp_cloud(formatted_phone: str, msg_text: str) -> tuple[str, str, int | None]:
    token = (os.getenv("WHATSAPP_CLOUD_TOKEN") or "").strip()
    phone_number_id = (os.getenv("WHATSAPP_PHONE_NUMBER_ID") or "").strip()
    to_digits = re.sub(r"\D", "", formatted_phone)
    url = f"https://graph.facebook.com/v25.0/{phone_number_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": to_digits,
        "type": "text",
        "text": {
            "preview_url": False,
            "body": msg_text,
        },
    }
    try:
        response = requests.post(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=15,
        )
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Meta WhatsApp Cloud API network error: {exc}",
        ) from exc

    try:
        data = response.json()
    except ValueError:
        data = {}

    if response.ok:
        messages = data.get("messages") or []
        wamid = (messages[0].get("id") if messages else "") or ""
        return wamid, "meta_whatsapp_cloud", None

    err = data.get("error") or {}
    err_code = err.get("code", response.status_code)
    err_subcode = err.get("error_subcode")
    err_msg = err.get("error_user_msg") or err.get("message") or response.text or f"HTTP {response.status_code}"
    hints = {
        190: "Access token expired or invalid — refresh WHATSAPP_CLOUD_TOKEN in backend/.env.",
        131030: "Recipient phone number is not in your Meta WhatsApp Cloud API allowed test recipient list.",
        131047: "24-hour customer service window is closed — send 'Hi' from this phone to your Meta WhatsApp test number first.",
    }
    hint = hints.get(err_code)
    code_label = f"{err_code}/{err_subcode}" if err_subcode else f"{err_code}"
    detail = f"Meta WhatsApp Cloud API error ({code_label}): {err_msg}"
    if hint:
        detail = f"{detail} ({hint})"
    raise HTTPException(
        status_code=400 if err_code in (190, 131030, 131047) else 502,
        detail=detail,
    )


def _send_whatsapp(
    client: Client,
    formatted_phone: str,
    msg_text: str,
    *,
    template_vars: dict[str, str] | None = None,
) -> tuple[str, str]:
    whatsapp_from = (os.getenv("TWILIO_WHATSAPP_FROM", "whatsapp:+17372212163") or "whatsapp:+17372212163").strip()
    if not whatsapp_from.lower().startswith("whatsapp:"):
        whatsapp_from = f"whatsapp:{whatsapp_from}"
    else:
        whatsapp_from = f"whatsapp:{whatsapp_from.split(':', 1)[1].strip()}"

    content_sid = (os.getenv("TWILIO_WHATSAPP_CONTENT_SID") or "").strip()

    try:
        if _is_set(content_sid):
            kwargs: dict[str, Any] = {
                "from_": whatsapp_from,
                "to": f"whatsapp:{formatted_phone}",
                "content_sid": content_sid,
            }
            if template_vars:
                kwargs["content_variables"] = json.dumps(template_vars)
            try:
                message = client.messages.create(**kwargs)
            except TwilioRestException as var_err:
                if template_vars and var_err.code in (21656, 63027, 63028):
                    kwargs.pop("content_variables", None)
                    message = client.messages.create(**kwargs)
                else:
                    raise
            return message.sid, "whatsapp_template"

        message = client.messages.create(
            from_=whatsapp_from,
            to=f"whatsapp:{formatted_phone}",
            body=msg_text,
        )
        return message.sid, "whatsapp_body"
    except TwilioRestException as e:
        if e.code == 63015:
            raise HTTPException(
                status_code=400,
                detail=f"Twilio WhatsApp error (63015): {e.msg} — Send 'join twilio-trial' to +1 737 221 2163 on WhatsApp first.",
            ) from e
        if e.code in (63016, 21654):
            raise HTTPException(
                status_code=400,
                detail=f"Twilio WhatsApp error ({e.code}): {e.msg}",
            ) from e
        raise HTTPException(status_code=502, detail=f"Twilio WhatsApp error ({e.code}): {e.msg}") from e


def _strip_whatsapp_prefix(number: str) -> str:
    cleaned = (number or "").strip()
    if cleaned.lower().startswith("whatsapp:"):
        cleaned = cleaned.split(":", 1)[1].strip()
    return cleaned


def _resolve_sms_sender() -> str:
    explicit_sms = _strip_whatsapp_prefix(os.getenv("TWILIO_SMS_FROM") or "")
    fallback_phone = _strip_whatsapp_prefix(os.getenv("TWILIO_PHONE_NUMBER") or "")
    sms_from = explicit_sms or fallback_phone
    whatsapp_num = _strip_whatsapp_prefix(os.getenv("TWILIO_WHATSAPP_FROM") or "")

    is_sandbox_sender = (
        sms_from in {"+14155238886", "+17372212163"}
        or (bool(whatsapp_num) and sms_from == whatsapp_num and not explicit_sms)
    )
    if not _is_set(sms_from) or is_sandbox_sender:
        return ""
    return sms_from


def _send_sms(client: Client, sms_from: str, formatted_phone: str, msg_text: str) -> tuple[str, str]:
    try:
        message = client.messages.create(
            from_=sms_from,
            to=formatted_phone,
            body=msg_text,
        )
        return message.sid, "sms"
    except TwilioRestException as e:
        if e.code == 21608:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Twilio trial SMS cannot send to unverified number {formatted_phone}. "
                    "Verify the recipient in Twilio Console > Verified Caller IDs or upgrade your account."
                ),
            ) from e
        if e.code in (21408, 21612, 21212, 21659):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Twilio SMS rejected {sms_from} -> {formatted_phone} (code {e.code}): {e.msg}. "
                    "Ensure India (+91) SMS Geo-Permissions are enabled and TWILIO_SMS_FROM is an SMS-capable Twilio number."
                ),
            ) from e
        raise HTTPException(status_code=502, detail=f"Twilio SMS error ({e.code}): {e.msg}") from e


def _dispatch_message(
    client: Client,
    channel: str,
    formatted_phone: str,
    msg_text: str,
    *,
    sms_from: str = "",
    template_vars: dict[str, str] | None = None,
) -> tuple[str, str]:
    if channel == "whatsapp":
        return _send_whatsapp(client, formatted_phone, msg_text, template_vars=template_vars)
    return _send_sms(client, sms_from, formatted_phone, msg_text)


def format_custom_message(
    template: str,
    *,
    scheme_name: str,
    sla_days: int,
    approval_date_str: str,
    form_summary: str | None,
) -> str:
    clean_summary = (form_summary or "").strip() or "Verified applicant details & required documents"
    replacements = {
        "scheme_name": scheme_name,
        "sla_days": str(sla_days),
        "approval_date": approval_date_str,
        "form_summary": clean_summary,
    }
    return re.sub(
        r"\{(scheme_name|sla_days|approval_date|form_summary)\}",
        lambda match: replacements[match.group(1)],
        template.strip(),
    )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/match")
def api_match(req: MatchRequest) -> dict[str, Any]:
    return match_household_schemes(req.transcript)


@app.post("/api/notify")
def api_notify(req: NotifyRequest) -> dict[str, Any]:
    formatted_phone = format_indian_e164(req.phone)
    raw_channel = (req.channel or "whatsapp").strip().lower()
    channel = "sms" if raw_channel in {"sms", "normal_sms", "normal sms"} else "whatsapp"

    approval_date = datetime.now() + timedelta(days=req.sla_days)
    approval_date_str = approval_date.strftime("%d %b %Y")
    custom_template = (req.custom_message or "").strip()

    load_dotenv(Path(__file__).with_name(".env"), override=True)

    if channel == "sms":
        sms_from = _resolve_sms_sender()
        if not sms_from:
            if custom_template:
                formatted_body = format_custom_message(
                    custom_template,
                    scheme_name=req.scheme_name,
                    sla_days=req.sla_days,
                    approval_date_str=approval_date_str,
                    form_summary=req.form_summary,
                )
                return {
                    "status": "demo_sent",
                    "mode": "custom_submission" if req.form_submitted else "custom_message",
                    "channel": "sms",
                    "phone": formatted_phone,
                    "scheme_name": req.scheme_name,
                    "sla_days": req.sla_days,
                    "approval_date": approval_date_str,
                    "message": "Demo mode: SMS simulated because trial account has no SMS number",
                    "preview": formatted_body,
                    "message_body": formatted_body,
                    "sid": "DEMO_SMS_SIMULATED",
                    "delivery_mode": "sms_demo_simulated",
                }

            stages_meta = build_stage_messages(req.scheme_name, req.sla_days, approval_date)
            demo_stages = [
                {
                    "stage": item["stage"],
                    "key": item["key"],
                    "title": item["title"],
                    "scheduled_date": (
                        "Simulated now (Demo Mode)"
                        if (req.demo_instant or item["stage"] == 1)
                        else item["scheduled_date"]
                    ),
                    "status": "Sent ✓" if (req.demo_instant or item["stage"] == 1) else "Scheduled",
                    "sid": f"DEMO_SMS_STAGE_{item['stage']}" if (req.demo_instant or item["stage"] == 1) else None,
                    "delivery_mode": "sms_demo_simulated",
                    "preview": item["body"],
                }
                for item in stages_meta
            ]
            return {
                "status": "demo_sent",
                "channel": "sms",
                "phone": formatted_phone,
                "scheme_name": req.scheme_name,
                "sla_days": req.sla_days,
                "approval_date": approval_date_str,
                "demo_instant": req.demo_instant,
                "message": "Demo mode: SMS simulated because trial account has no SMS number",
                "preview": stages_meta[0]["body"],
                "stages": demo_stages,
            }
    else:
        sms_from = ""

    client = _get_twilio_client()

    if custom_template:
        formatted_body = format_custom_message(
            custom_template,
            scheme_name=req.scheme_name,
            sla_days=req.sla_days,
            approval_date_str=approval_date_str,
            form_summary=req.form_summary,
        )
        sid, delivery_mode = _dispatch_message(
            client,
            channel,
            formatted_phone,
            formatted_body,
            sms_from=sms_from,
            template_vars={"1": req.scheme_name, "2": approval_date_str},
        )
        return {
            "status": "sent",
            "mode": "custom_submission" if req.form_submitted else "custom_message",
            "channel": channel,
            "phone": formatted_phone,
            "scheme_name": req.scheme_name,
            "sla_days": req.sla_days,
            "approval_date": approval_date_str,
            "form_submitted": req.form_submitted,
            "form_summary": (req.form_summary or "").strip() or None,
            "message_body": formatted_body,
            "preview": formatted_body,
            "sid": sid,
            "delivery_mode": delivery_mode,
        }

    stages_meta = build_stage_messages(req.scheme_name, req.sla_days, approval_date)
    results: list[dict[str, Any]] = []

    for index, item in enumerate(stages_meta):
        should_send_now = req.demo_instant or item["stage"] == 1
        if should_send_now:
            if index > 0 and req.demo_instant:
                time.sleep(0.8)
            sid, delivery_mode = _dispatch_message(
                client,
                channel,
                formatted_phone,
                item["body"],
                sms_from=sms_from,
                template_vars={"1": req.scheme_name, "2": item["scheduled_date"]},
            )
            results.append(
                {
                    "stage": item["stage"],
                    "key": item["key"],
                    "title": item["title"],
                    "scheduled_date": "Sent now (Demo Mode)" if (req.demo_instant and item["stage"] > 1) else item["scheduled_date"],
                    "status": "Sent ✓",
                    "sid": sid,
                    "delivery_mode": delivery_mode,
                    "preview": item["body"],
                }
            )
        else:
            results.append(
                {
                    "stage": item["stage"],
                    "key": item["key"],
                    "title": item["title"],
                    "scheduled_date": item["scheduled_date"],
                    "status": "Scheduled",
                    "sid": None,
                    "delivery_mode": channel,
                    "preview": item["body"],
                }
            )

    return {
        "status": "sent",
        "channel": channel,
        "phone": formatted_phone,
        "scheme_name": req.scheme_name,
        "sla_days": req.sla_days,
        "approval_date": approval_date_str,
        "demo_instant": req.demo_instant,
        "preview": stages_meta[0]["body"],
        "stages": results,
    }
