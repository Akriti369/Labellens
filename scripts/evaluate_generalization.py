"""
LabelLens Generalization Benchmark Evaluator (28 unseen synthetic labels: 10 dev, 18 held_out).

Generates diverse synthetic shipping label images (varying fonts, text sizes, layouts,
rotations, skews, lighting/shadows, low contrast, noise/blur, and resolutions) into
tmp/gen_benchmark/ and evaluates the full OCR + TypeScript parser pipeline with
cache bypassed.

Computes per-split (dev / held_out / overall) and per-field:
- Precision, Recall, F1-score, Exact-Match Accuracy
- Sender-to-receiver phone leakage rate
- Manual review rate
- Processing latency (avg & median ms)
- Failure attribution: PREPROCESSING_REJECTED vs OCR_RECOGNITION_ERROR vs PARSER_ASSIGNMENT_ERROR
"""

from __future__ import annotations

import json
import os
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "server" / "ocr"))

os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

from parser_bridge import run_ts_parser  # noqa: E402
from pipeline import ocr_engine, rotate_image_upright  # noqa: E402
from quality import validate_and_preprocess_image  # noqa: E402

BENCHMARK_JSON = ROOT / "data" / "synthetic" / "generalization_benchmark.json"
OUT_IMG_DIR = ROOT / "tmp" / "gen_benchmark"
REPORT_OUT = ROOT / "data" / "evaluation" / "generalization_summary.json"

FIELDS = [
    "receiverName",
    "receiverPhone",
    "receiverAddress",
    "pinCode",
    "city",
    "state",
    "senderName",
    "senderPhone",
    "senderPinCode",
    "awbNumber",
    "referenceNumber",
]


def _draw_lines(
    img: np.ndarray,
    items: List[Tuple[str, Tuple[int, int], float, int]],
    font: int = cv2.FONT_HERSHEY_SIMPLEX,
    color: Tuple[int, int, int] = (18, 28, 42),
    thickness: int = 2,
) -> None:
    for text, (x, y), scale, th in items:
        cv2.putText(img, text, (x, y), font, scale, color, th or thickness, cv2.LINE_AA)


def _apply_skew(img: np.ndarray, angle_deg: float, bg: Tuple[int, int, int] = (255, 255, 255)) -> np.ndarray:
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle_deg, 1.0)
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC, borderValue=bg)


def _apply_shadow_gradient(img: np.ndarray, left_dark: float = 0.55, right_dark: float = 1.0) -> np.ndarray:
    h, w = img.shape[:2]
    grad = np.linspace(left_dark, right_dark, w, dtype=np.float32)[None, :, None]
    out = np.clip(img.astype(np.float32) * grad, 0, 255).astype(np.uint8)
    return out


def _apply_low_contrast(img: np.ndarray, alpha: float = 0.42, beta: float = 125.0) -> np.ndarray:
    return np.clip(img.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8)


def _apply_noise_and_blur(img: np.ndarray, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    blurred = cv2.GaussianBlur(img, (3, 3), 0.7)
    noise = rng.normal(0, 7.0, blurred.shape).astype(np.float32)
    return np.clip(blurred.astype(np.float32) + noise, 0, 255).astype(np.uint8)


def generate_benchmark_image(sample_id: str) -> np.ndarray:
    """Deterministically renders a synthetic shipping label image for each benchmark case."""
    if sample_id == "dev-01":
        img = np.full((640, 820, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("TO:", (40, 60), 0.85, 2),
            ("Ananya Deshmukh", (40, 102), 0.85, 2),
            ("Flat 402, Lotus Enclave, Baner Road, Pune", (40, 144), 0.72, 2),
            ("Pune, Maharashtra - 411045", (40, 184), 0.72, 2),
            ("FROM:", (40, 280), 0.85, 2),
            ("Kaveri Traders", (40, 320), 0.8, 2),
            ("Fort, Mumbai 400001", (40, 358), 0.72, 2),
            ("Ph: 9820011223", (40, 396), 0.75, 2),
            ("AWB: 774100009001", (40, 490), 0.85, 2),
        ])
        return img

    if sample_id == "dev-02":
        img = np.full((560, 1020, 3), 252, dtype=np.uint8)
        cv2.line(img, (500, 40), (500, 420), (160, 160, 160), 2)
        _draw_lines(img, [
            ("SHIPPER:", (40, 70), 0.8, 2),
            ("Apex Warehousing LLP", (40, 112), 0.78, 2),
            ("Okhla Phase 3, New Delhi 110020", (40, 152), 0.68, 2),
            ("Mobile: 9811099887", (40, 192), 0.72, 2),
            ("CONSIGNEE:", (530, 70), 0.8, 2),
            ("Rohan Kulkarni", (530, 112), 0.8, 2),
            ("18 Indiranagar 2nd Stage", (530, 152), 0.7, 2),
            ("Bengaluru, Karnataka 560038", (530, 192), 0.7, 2),
            ("Tel: 9845012345", (530, 232), 0.72, 2),
            ("AWB: 558200001102   REF: ORD-8821", (40, 475), 0.78, 2),
        ], font=cv2.FONT_HERSHEY_DUPLEX)
        return img

    if sample_id == "dev-03":
        img = np.full((600, 820, 3), 245, dtype=np.uint8)
        _draw_lines(img, [
            ("DELIVER TO:", (45, 65), 0.85, 2),
            ("Meera Krishnan", (45, 108), 0.85, 2),
            ("22 Anna Salai, Teynampet", (45, 148), 0.75, 2),
            ("Chennai, Tamil Nadu 600018", (45, 188), 0.75, 2),
            ("Mob: 9444011223", (45, 228), 0.75, 2),
            ("RETURN ADDRESS:", (45, 320), 0.8, 2),
            ("Southern Logistics", (45, 360), 0.78, 2),
            ("Coimbatore 641001", (45, 398), 0.72, 2),
            ("Tracking: 661900003303", (45, 495), 0.8, 2),
        ])
        return _apply_low_contrast(img, alpha=0.38, beta=138.0)

    if sample_id == "dev-04":
        img = np.full((640, 860, 3), 248, dtype=np.uint8)
        _draw_lines(img, [
            ("SHIP TO:", (60, 75), 0.85, 2),
            ("Vikramaditya Joshi", (60, 118), 0.85, 2),
            ("Plot 14, Vijay Nagar", (60, 158), 0.75, 2),
            ("Indore, Madhya Pradesh 452010", (60, 198), 0.75, 2),
            ("Phone: 9826054321", (60, 238), 0.75, 2),
            ("FROM:", (60, 325), 0.85, 2),
            ("Narmada Depot", (60, 365), 0.8, 2),
            ("Bhopal 462001", (60, 405), 0.75, 2),
            ("Mobile: 9827012345", (60, 445), 0.75, 2),
            ("AWB: 442100004404", (60, 535), 0.82, 2),
        ])
        return _apply_shadow_gradient(_apply_skew(img, 4.5, (248, 248, 248)), left_dark=0.52, right_dark=1.0)

    if sample_id == "dev-05":
        img = np.full((520, 760, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("RECEIVER:", (45, 70), 0.85, 2),
            ("Priya Chatterjee", (45, 115), 0.85, 2),
            ("19 Park Street", (45, 158), 0.75, 2),
            ("Kolkata, West Bengal 700016", (45, 198), 0.75, 2),
            ("Contact: 9830011224", (45, 240), 0.75, 2),
            ("AWB: 331000005505", (45, 340), 0.85, 2),
        ])
        return cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)

    if sample_id == "dev-06":
        img = np.full((620, 840, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("RECIEVER DROPOFF:", (40, 65), 0.85, 2),
            ("Siddharth Verma", (40, 108), 0.85, 2),
            ("Sector 18, Pocket B", (40, 148), 0.75, 2),
            ("Noida, Uttar Pradesh 201301", (40, 188), 0.75, 2),
            ("Ph: 9910022334", (40, 228), 0.75, 2),
            ("PICKUP:", (40, 315), 0.85, 2),
            ("Metro Hub", (40, 355), 0.8, 2),
            ("Connaught Place 110001", (40, 395), 0.75, 2),
            ("Mob: 9810033445", (40, 435), 0.75, 2),
            ("AWB: 229000006606", (40, 520), 0.82, 2),
        ])
        return img

    if sample_id == "dev-07":
        img = np.full((680, 960, 3), 255, dtype=np.uint8)
        cv2.rectangle(img, (30, 30), (930, 640), (120, 120, 120), 2)
        cv2.line(img, (30, 110), (930, 110), (120, 120, 120), 2)
        cv2.line(img, (480, 110), (480, 480), (120, 120, 120), 2)
        _draw_lines(img, [
            ("TAX INVOICE / DISPATCH SLIP   COD: INR 1299   WT: 0.8 KG", (45, 78), 0.72, 2),
            ("DELIVERY ADDRESS:", (45, 155), 0.75, 2),
            ("Nandini Rao", (45, 195), 0.8, 2),
            ("Road No 12, Banjara Hills", (45, 235), 0.68, 2),
            ("Hyderabad, Telangana 500034", (45, 275), 0.68, 2),
            ("Mob: 9849011225", (45, 315), 0.72, 2),
            ("SELLER:", (500, 155), 0.75, 2),
            ("Deccan Supply Co", (500, 195), 0.78, 2),
            ("Abids, Hyderabad 500001", (500, 235), 0.68, 2),
            ("Ph: 9848055667", (500, 275), 0.72, 2),
            ("AWB: 991800007707   Invoice No: INV-7707", (45, 555), 0.78, 2),
        ])
        return img

    if sample_id == "dev-08":
        img = np.full((1100, 1500, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("DELIVER TO:", (70, 90), 0.65, 1),
            ("Arjun Malhotra", (70, 125), 0.62, 1),
            ("SCO 45, Sector 17", (70, 158), 0.56, 1),
            ("Chandigarh 160017", (70, 190), 0.56, 1),
            ("Mobile: 9814011226", (70, 224), 0.56, 1),
            ("DISPATCH ADDRESS:", (70, 310), 0.65, 1),
            ("North Star Dispatch", (70, 345), 0.6, 1),
            ("Ludhiana 141001", (70, 378), 0.56, 1),
            ("Phone: 9815066778", (70, 412), 0.56, 1),
            ("AWB: 118800008808", (70, 500), 0.65, 2),
        ])
        return img

    if sample_id == "dev-09":
        img = np.full((560, 780, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("SWIFTWAY LOGISTICS COURIER", (45, 65), 0.9, 2),
            ("Kavita Nair", (45, 150), 0.85, 2),
            ("MG Road, Ernakulam", (45, 192), 0.75, 2),
            ("Kochi, Kerala 682011", (45, 232), 0.75, 2),
            ("Mob: 9847011227", (45, 272), 0.75, 2),
            ("AWB: 887700009909", (45, 380), 0.82, 2),
        ])
        return img

    if sample_id == "dev-10":
        img = np.full((640, 860, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("CONSIGNEE:", (40, 60), 0.8, 2),
            ("NAME: Subham Mohanty", (40, 102), 0.78, 2),
            ("Janpath Road, Saheed Nagar", (40, 142), 0.72, 2),
            ("CITY: Bhubaneswar  STATE: Orissa  PIN: 751007", (40, 182), 0.68, 2),
            ("Ph: 9437011228", (40, 222), 0.75, 2),
            ("FROM:", (40, 310), 0.8, 2),
            ("Coastal Fulfillment", (40, 350), 0.78, 2),
            ("Cuttack 753001", (40, 390), 0.72, 2),
            ("Mob: 9438099881", (40, 430), 0.75, 2),
            ("AWB: 776600001010   REF: REF-1010", (40, 520), 0.78, 2),
        ])
        return img

    if sample_id == "held-01":
        img = np.full((640, 820, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("FROM:", (40, 65), 0.85, 2),
            ("Pink City Exports", (40, 105), 0.82, 2),
            ("Tonk Road, Jaipur 302015", (40, 145), 0.72, 2),
            ("Mobile: 9829011229", (40, 185), 0.75, 2),
            ("SHIP TO:", (40, 280), 0.85, 2),
            ("Deepak Bansal", (40, 322), 0.85, 2),
            ("14 MI Road, Panch Batti", (40, 362), 0.75, 2),
            ("Jaipur, Rajasthan 302001", (40, 402), 0.75, 2),
            ("AWB: 665500001111", (40, 505), 0.82, 2),
        ])
        return img

    if sample_id == "held-02":
        img = np.full((560, 1020, 3), 255, dtype=np.uint8)
        cv2.line(img, (500, 40), (500, 420), (160, 160, 160), 2)
        _draw_lines(img, [
            ("RECEIVER:", (40, 70), 0.8, 2),
            ("Sneha Patel", (40, 112), 0.82, 2),
            ("CG Road, Navrangpura", (40, 152), 0.7, 2),
            ("Ahmedabad, Gujarat 380009", (40, 192), 0.7, 2),
            ("Mob: 9825011230", (40, 232), 0.72, 2),
            ("ORIGIN ADDRESS:", (530, 70), 0.8, 2),
            ("Sabarmati Logistics", (530, 112), 0.78, 2),
            ("Ring Road, Surat 395002", (530, 152), 0.68, 2),
            ("Ph: 9824055443", (530, 192), 0.72, 2),
            ("AWB: 554400001212", (40, 475), 0.8, 2),
        ], font=cv2.FONT_HERSHEY_COMPLEX)
        return img

    if sample_id == "held-03":
        img = np.full((580, 800, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("TO:", (40, 65), 0.85, 2),
            ("Harishankar Iyer", (40, 108), 0.85, 2),
            ("45 Cathedral Road", (40, 148), 0.75, 2),
            ("Chennai, Tamil Nadu 600086", (40, 188), 0.75, 2),
            ("Mob: 9840011231", (40, 228), 0.75, 2),
            ("FROM:", (40, 315), 0.85, 2),
            ("Delta Couriers", (40, 355), 0.8, 2),
            ("Parrys, Chennai 600001", (40, 395), 0.72, 2),
            ("Ph: 9841022334", (40, 435), 0.75, 2),
            ("AWB: 443300001313", (40, 520), 0.82, 2),
        ])
        return cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)

    if sample_id == "held-04":
        img = np.full((580, 800, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("DELIVER TO:", (40, 65), 0.85, 2),
            ("Pooja Sharma", (40, 108), 0.85, 2),
            ("DLF Phase 2, Cyber City", (40, 148), 0.75, 2),
            ("Gurugram, Haryana 122002", (40, 188), 0.75, 2),
            ("Mobile: 9818011232", (40, 228), 0.75, 2),
            ("SENDER:", (40, 315), 0.85, 2),
            ("Capital Hub", (40, 355), 0.8, 2),
            ("Mahipalpur, Delhi 110037", (40, 395), 0.72, 2),
            ("Ph: 9811044556", (40, 435), 0.75, 2),
            ("AWB: 332200001414", (40, 520), 0.82, 2),
        ])
        return cv2.rotate(img, cv2.ROTATE_180)

    if sample_id == "held-05":
        img = np.full((580, 800, 3), 240, dtype=np.uint8)
        _draw_lines(img, [
            ("SHIP TO:", (45, 65), 0.85, 2),
            ("Manish Tiwari", (45, 108), 0.85, 2),
            ("Hazratganj Main Road", (45, 148), 0.75, 2),
            ("Lucknow, Uttar Pradesh 226001", (45, 188), 0.75, 2),
            ("Ph: 9415011233", (45, 228), 0.75, 2),
            ("FROM:", (45, 315), 0.85, 2),
            ("Gomti Warehouse", (45, 355), 0.8, 2),
            ("Kanpur 208001", (45, 395), 0.72, 2),
            ("AWB: 221100001515", (45, 495), 0.82, 2),
        ])
        return _apply_shadow_gradient(_apply_low_contrast(img, 0.5, 110), left_dark=0.48, right_dark=1.0)

    if sample_id == "held-06":
        img = np.full((600, 820, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("TO:", (45, 65), 0.85, 2),
            ("Divya Menon", (45, 108), 0.85, 2),
            ("Statue Junction, Palayam", (45, 148), 0.75, 2),
            ("Thiruvananthapuram, Kerala 695001", (45, 188), 0.72, 2),
            ("Mob: 9895011234", (45, 228), 0.75, 2),
            ("FROM:", (45, 315), 0.85, 2),
            ("Malabar Dispatch", (45, 355), 0.8, 2),
            ("Kozhikode 673001", (45, 395), 0.72, 2),
            ("Ph: 9846011223", (45, 435), 0.75, 2),
            ("AWB: 110000001616", (45, 520), 0.82, 2),
        ])
        return _apply_noise_and_blur(img, seed=16)

    if sample_id == "held-07":
        img = np.full((660, 880, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("RECEIVER:", (65, 80), 0.72, 2),
            ("Rakesh Sinha", (65, 118), 0.72, 2),
            ("Boring Road Crossing", (65, 154), 0.65, 1),
            ("Patna, Bihar 800001", (65, 190), 0.65, 1),
            ("Mob: 9431011235", (65, 226), 0.68, 2),
            ("SENDER:", (65, 310), 0.72, 2),
            ("Magadh Traders", (65, 348), 0.7, 2),
            ("Patliputra, Patna 800013", (65, 384), 0.65, 1),
            ("Ph: 9431299887", (65, 420), 0.68, 2),
            ("AWB: 990000001717", (65, 515), 0.75, 2),
        ])
        return _apply_skew(img, -4.0, (255, 255, 255))

    if sample_id == "held-08":
        img = np.full((640, 860, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("SHIP TO:", (40, 65), 0.85, 2),
            ("Kiran Bedi", (40, 108), 0.85, 2),
            ("Connaught Place, Block B", (40, 148), 0.75, 2),
            ("New Delhi, Delhi 110001", (40, 188), 0.75, 2),
            ("Mob: 9810011236 / 9810011237", (40, 228), 0.72, 2),
            ("Tel: 011-23415678", (40, 266), 0.72, 2),
            ("FROM:", (40, 345), 0.85, 2),
            ("Yamuna Supply", (40, 385), 0.8, 2),
            ("Laxmi Nagar 110092", (40, 423), 0.72, 2),
            ("Ph: 9811122334", (40, 461), 0.75, 2),
            ("AWB: 880000001818   PO: PO-1818", (40, 550), 0.78, 2),
        ])
        return img

    if sample_id == "held-09":
        img = np.full((620, 840, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("Consignee (Ship to)", (40, 65), 0.82, 2),
            ("Neha Kapoor", (40, 108), 0.85, 2),
            ("Model Town, Phase 1", (40, 148), 0.75, 2),
            ("Ludhiana, Punjab 141002", (40, 188), 0.75, 2),
            ("Mob: 9871011237", (40, 228), 0.75, 2),
            ("Pickup Address:", (40, 315), 0.82, 2),
            ("Sutlej Mills", (40, 355), 0.8, 2),
            ("Focal Point, Ludhiana 141003", (40, 395), 0.72, 2),
            ("Ph: 9814099881", (40, 435), 0.75, 2),
            ("AWB: 770000001919", (40, 525), 0.82, 2),
        ])
        return img

    if sample_id == "held-10":
        img = np.full((660, 880, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("COD: INR 499   HUB: LDH-01", (40, 55), 0.78, 2),
            ("BUYER: Billing Dept 9876543210", (40, 105), 0.72, 2),
            ("DELIVER TO:", (40, 165), 0.82, 2),
            ("Tarun Gill", (40, 208), 0.85, 2),
            ("Sarabha Nagar, Main Market", (40, 248), 0.75, 2),
            ("Ludhiana, Punjab 141001", (40, 288), 0.75, 2),
            ("FROM:", (40, 370), 0.82, 2),
            ("Doaba Logistics", (40, 410), 0.8, 2),
            ("Jalandhar 144001", (40, 448), 0.72, 2),
            ("Mob: 9876011223", (40, 486), 0.75, 2),
            ("AWB: 660000002020   Invoice: INV-2020", (40, 575), 0.78, 2),
        ])
        return img

    if sample_id == "held-11":
        img = np.full((600, 840, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("TO:", (40, 65), 0.85, 2),
            ("Swati Sengupta   Mob: 9831011238", (40, 108), 0.8, 2),
            ("Salt Lake, Sector V", (40, 148), 0.75, 2),
            ("Kolkata, West Bengal 700091", (40, 188), 0.75, 2),
            ("FROM:", (40, 285), 0.85, 2),
            ("Hooghly Goods", (40, 325), 0.8, 2),
            ("Howrah 711101", (40, 365), 0.72, 2),
            ("Ph: 9830099882", (40, 405), 0.75, 2),
            ("AWB: 550000002121", (40, 500), 0.82, 2),
        ])
        return img

    if sample_id == "held-12":
        img = np.full((640, 840, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("CONSIGNEE:", (40, 65), 0.85, 2),
            ("Horizon Precision", (40, 108), 0.82, 2),
            ("Components LLP", (40, 146), 0.82, 2),
            ("Bhosari MIDC, Sector 7", (40, 188), 0.75, 2),
            ("Pune, Maharashtra 411026", (40, 228), 0.75, 2),
            ("Mob: 9822011239", (40, 268), 0.75, 2),
            ("FROM:", (40, 355), 0.85, 2),
            ("Sahyadri Industrial", (40, 395), 0.8, 2),
            ("Shivajinagar, Pune 411001", (40, 435), 0.72, 2),
            ("Ph: 9823011223", (40, 475), 0.75, 2),
            ("AWB: 440000002222", (40, 560), 0.82, 2),
        ])
        return img

    if sample_id == "held-13":
        img = np.full((420, 560, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("SHIP TO:", (25, 45), 0.65, 2),
            ("Gaurav Mehta", (25, 78), 0.65, 2),
            ("Link Road, Malad West", (25, 110), 0.55, 1),
            ("Mumbai, Maharashtra 400064", (25, 140), 0.55, 1),
            ("Mob: 9820011240", (25, 172), 0.58, 2),
            ("FROM:", (25, 230), 0.65, 2),
            ("Konkan Traders", (25, 262), 0.6, 2),
            ("Fort, Mumbai 400001", (25, 292), 0.55, 1),
            ("Ph: 9821099883", (25, 322), 0.58, 2),
            ("AWB: 330000002323", (25, 380), 0.62, 2),
        ])
        return img

    if sample_id == "held-14":
        img = np.full((620, 840, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("TO:", (40, 65), 0.85, 2),
            ("Elena Rostova", (40, 108), 0.85, 2),
            ("10 Residency Road", (40, 148), 0.75, 2),
            ("Bengaluru, Karnataka 560025", (40, 188), 0.75, 2),
            ("Intl Tel: +44 7911 123456", (40, 228), 0.75, 2),
            ("FROM:", (40, 315), 0.85, 2),
            ("Global Bridge", (40, 355), 0.8, 2),
            ("MG Road, Bengaluru 560001", (40, 395), 0.72, 2),
            ("Mob: 9845099884", (40, 435), 0.75, 2),
            ("AWB: 220000002424", (40, 520), 0.82, 2),
        ])
        return img

    if sample_id == "held-15":
        img = np.full((640, 840, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("PIN: 580031", (40, 60), 0.85, 2),
            ("SHIP TO:", (40, 105), 0.85, 2),
            ("Prashant Hegde", (40, 148), 0.85, 2),
            ("Vidyanagar, Hubballi", (40, 188), 0.75, 2),
            ("Hubballi, Karnataka", (40, 228), 0.75, 2),
            ("Mob: 9880011241", (40, 268), 0.75, 2),
            ("FROM:", (40, 355), 0.85, 2),
            ("Kaveri Hub", (40, 395), 0.8, 2),
            ("Bengaluru 560002", (40, 435), 0.72, 2),
            ("Ph: 9845122334", (40, 475), 0.75, 2),
            ("AWB: 110000002525", (40, 560), 0.82, 2),
        ])
        return img

    if sample_id == "held-16":
        img = np.full((560, 780, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("EXPRESS PARCEL SERVICE", (45, 65), 0.9, 2),
            ("Lakshmi Narayanan", (45, 150), 0.85, 2),
            ("RS Puram, DB Road", (45, 192), 0.75, 2),
            ("Coimbatore, Tamil Nadu 641002", (45, 232), 0.75, 2),
            ("Mob: 9443011242", (45, 272), 0.75, 2),
            ("AWB: 998800002626", (45, 380), 0.82, 2),
        ])
        return img

    if sample_id == "held-17":
        img = np.full((1200, 1600, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("DELIVER TO:", (70, 100), 1.15, 2),
            ("Farhan Akhtar", (70, 160), 1.15, 2),
            ("Jubilee Hills, Road 36", (70, 215), 0.95, 2),
            ("Hyderabad, Telangana 500033", (70, 270), 0.95, 2),
            ("Mobile: 9848011243", (70, 325), 0.95, 2),
            ("ORIGIN ADDRESS:", (70, 450), 1.1, 2),
            ("Charminar Express", (70, 505), 1.05, 2),
            ("Old City, Hyderabad 500002", (70, 560), 0.95, 2),
            ("Ph: 9849099885", (70, 615), 0.95, 2),
            ("AWB: 887700002727   REF: REF-2727", (70, 740), 1.0, 2),
        ], font=cv2.FONT_HERSHEY_TRIPLEX)
        return img

    if sample_id == "held-18":
        img = np.full((600, 820, 3), 255, dtype=np.uint8)
        _draw_lines(img, [
            ("TO:", (40, 65), 0.85, 2),
            ("Bhavna Chauhan", (40, 108), 0.85, 2),
            ("Race Course Road", (40, 148), 0.75, 2),
            ("Vadodara, Gujarat 390007", (40, 188), 0.75, 2),
            ("FROM:", (40, 285), 0.85, 2),
            ("Baroda Dispatch", (40, 325), 0.8, 2),
            ("Alkapuri, Vadodara 390001", (40, 365), 0.72, 2),
            ("AWB: 776600002828", (40, 465), 0.82, 2),
        ])
        return img

    raise ValueError(f"Unknown sample_id: {sample_id}")


def _norm(val: Any) -> Optional[str]:
    if val is None:
        return None
    s = " ".join(str(val).strip().lower().split())
    return s or None


def _exact_match(pred: Any, exp: Any, field: str) -> bool:
    p = _norm(pred)
    e = _norm(exp)
    if p is None and e is None:
        return True
    if p is None or e is None:
        return False
    if field == "receiverAddress":
        # Strip punctuation differences and trailing state/pin if already verified in city/state/pin
        p_clean = "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in p)
        e_clean = "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in e)
        p_tokens = set(p_clean.split())
        e_tokens = set(e_clean.split())
        return e_tokens.issubset(p_tokens) and len(p_tokens - e_tokens) <= 4
    return p == e


def _ocr_has_ground_truth(ocr_lines: List[Dict[str, Any]], exp_val: Any) -> bool:
    e = _norm(exp_val)
    if e is None:
        return True
    joined = " ".join(_norm(l.get("text")) or "" for l in ocr_lines)
    e_tokens = [t for t in "".join(c if c.isalnum() or c.isspace() else " " for c in e).split() if len(t) >= 2]
    if not e_tokens:
        return e in joined
    return all(tok in joined for tok in e_tokens)


def evaluate() -> Dict[str, Any]:
    OUT_IMG_DIR.mkdir(parents=True, exist_ok=True)
    bench = json.loads(BENCHMARK_JSON.read_text(encoding="utf-8"))
    samples = bench["samples"]

    ocr_engine.initialize()

    per_sample: List[Dict[str, Any]] = []
    for sample in samples:
        sid = sample["id"]
        split = sample["split"]
        exp = sample["expected"]
        img = generate_benchmark_image(sid)
        img_path = OUT_IMG_DIR / f"{sid}.png"
        cv2.imwrite(str(img_path), img)
        raw_bytes = img_path.read_bytes()

        t_start = time.perf_counter()
        quality = validate_and_preprocess_image(raw_bytes)
        if not quality.accepted or quality.image_bgr is None:
            latency_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            per_sample.append({
                "id": sid,
                "split": split,
                "category": sample["category"],
                "status": "PREPROCESSING_REJECTED",
                "reason": quality.reason,
                "latencyMs": latency_ms,
                "fieldResults": {f: {"match": exp.get(f) is None, "pred": None, "exp": exp.get(f), "cause": "PREPROCESSING_REJECTED"} for f in FIELDS},
                "leakage": False,
                "needsReview": True,
            })
            continue

        ocr_out = ocr_engine.run_ocr(quality.image_bgr)
        upright_bgr = rotate_image_upright(quality.image_bgr, int(ocr_out.get("rotationAngle", 0)))
        parsed_both = run_ts_parser(lines=ocr_out["lines"], barcodes=ocr_out.get("barcodes", []), mode="both")
        improved = parsed_both["improved"]
        active_lines = ocr_out["lines"]

        rec = ocr_engine.run_selective_recovery(upright_bgr, active_lines, improved)
        if rec["used"]:
            reparsed = run_ts_parser(lines=rec["lines"], barcodes=ocr_out.get("barcodes", []), mode="both")
            improved = reparsed["improved"]
            active_lines = rec["lines"]

        latency_ms = round((time.perf_counter() - t_start) * 1000.0, 2)

        field_results: Dict[str, Any] = {}
        for f in FIELDS:
            pred_val = improved.get(f)
            exp_val = exp.get(f)
            matched = _exact_match(pred_val, exp_val, f)
            cause = None
            if not matched:
                if exp_val is not None and not _ocr_has_ground_truth(active_lines, exp_val):
                    cause = "OCR_RECOGNITION_ERROR"
                else:
                    cause = "PARSER_ASSIGNMENT_ERROR"
            field_results[f] = {"match": matched, "pred": pred_val, "exp": exp_val, "cause": cause}

        leakage = (
            exp.get("receiverPhone") is None
            and exp.get("senderPhone") is not None
            and _norm(improved.get("receiverPhone")) == _norm(exp.get("senderPhone"))
        )

        per_sample.append({
            "id": sid,
            "split": split,
            "category": sample["category"],
            "status": "OK",
            "latencyMs": latency_ms,
            "recoveryAttempted": rec["attempted"],
            "recoveryUsed": rec["used"],
            "fieldResults": field_results,
            "leakage": leakage,
            "needsReview": bool(improved.get("needsReview")),
            "rawOcrLines": [l["text"] for l in active_lines],
        })

    def summarize_split(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
        n = len(rows)
        latencies = [r["latencyMs"] for r in rows]
        leakage_count = sum(1 for r in rows if r["leakage"])
        review_count = sum(1 for r in rows if r["needsReview"])
        preproc_rejected = sum(1 for r in rows if r["status"] == "PREPROCESSING_REJECTED")

        field_metrics: Dict[str, Any] = {}
        total_tp = total_fp = total_fn = total_exact = total_cells = 0
        ocr_errs = parser_errs = 0

        for f in FIELDS:
            tp = fp = fn = exact = 0
            for r in rows:
                fr = r["fieldResults"][f]
                pred_present = _norm(fr["pred"]) is not None
                exp_present = _norm(fr["exp"]) is not None
                if fr["match"]:
                    exact += 1
                    if exp_present:
                        tp += 1
                else:
                    if fr["cause"] == "OCR_RECOGNITION_ERROR":
                        ocr_errs += 1
                    elif fr["cause"] == "PARSER_ASSIGNMENT_ERROR":
                        parser_errs += 1
                    if pred_present and not exp_present:
                        fp += 1
                    elif not pred_present and exp_present:
                        fn += 1
                    elif pred_present and exp_present:
                        fp += 1
                        fn += 1
            prec = round(tp / (tp + fp), 4) if (tp + fp) else 1.0
            rec_score = round(tp / (tp + fn), 4) if (tp + fn) else 1.0
            f1 = round(2 * prec * rec_score / (prec + rec_score), 4) if (prec + rec_score) else 0.0
            acc = round(exact / n, 4) if n else 0.0
            field_metrics[f] = {
                "precision": prec,
                "recall": rec_score,
                "f1": f1,
                "exactMatchAccuracy": acc,
                "exactCount": exact,
                "total": n,
            }
            total_tp += tp
            total_fp += fp
            total_fn += fn
            total_exact += exact
            total_cells += n

        micro_p = round(total_tp / (total_tp + total_fp), 4) if (total_tp + total_fp) else 1.0
        micro_r = round(total_tp / (total_tp + total_fn), 4) if (total_tp + total_fn) else 1.0
        micro_f1 = round(2 * micro_p * micro_r / (micro_p + micro_r), 4) if (micro_p + micro_r) else 0.0

        return {
            "count": n,
            "preprocessingRejected": preproc_rejected,
            "microPrecision": micro_p,
            "microRecall": micro_r,
            "microF1": micro_f1,
            "overallExactMatchAccuracy": round(total_exact / total_cells, 4) if total_cells else 0.0,
            "senderLeakageCount": leakage_count,
            "senderLeakageRate": round(leakage_count / n, 4) if n else 0.0,
            "manualReviewCount": review_count,
            "manualReviewRate": round(review_count / n, 4) if n else 0.0,
            "avgLatencyMs": round(statistics.mean(latencies), 2) if latencies else 0.0,
            "medianLatencyMs": round(statistics.median(latencies), 2) if latencies else 0.0,
            "ocrRecognitionErrors": ocr_errs,
            "parserAssignmentErrors": parser_errs,
            "fields": field_metrics,
        }

    summary = {
        "dev": summarize_split([r for r in per_sample if r["split"] == "dev"]),
        "held_out": summarize_split([r for r in per_sample if r["split"] == "held_out"]),
        "overall": summarize_split(per_sample),
        "failures": [
            {
                "id": r["id"],
                "split": r["split"],
                "category": r["category"],
                "status": r["status"],
                "failedFields": {
                    k: v for k, v in r["fieldResults"].items() if not v["match"]
                },
            }
            for r in per_sample
            if r["status"] != "OK" or any(not v["match"] for v in r["fieldResults"].values())
        ],
    }

    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


if __name__ == "__main__":
    res = evaluate()
    for sp in ("dev", "held_out", "overall"):
        s = res[sp]
        print(
            f"[{sp}] n={s['count']} | microP={s['microPrecision']} R={s['microRecall']} "
            f"F1={s['microF1']} Exact={s['overallExactMatchAccuracy']} | "
            f"Leakage={s['senderLeakageCount']} | Review={s['manualReviewRate']} | "
            f"OCR_Err={s['ocrRecognitionErrors']} Parser_Err={s['parserAssignmentErrors']} | "
            f"Latency avg={s['avgLatencyMs']}ms med={s['medianLatencyMs']}ms"
        )
    print(f"Total samples with >=1 field mismatch: {len(res['failures'])}")
    for fail in res["failures"]:
        print(f"  - {fail['id']} ({fail['category']}): {list(fail['failedFields'].keys())}")
