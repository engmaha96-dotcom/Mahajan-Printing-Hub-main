import html
import io
import json
import os
import re
import secrets
import threading
import time
import uuid
import zipfile
from datetime import datetime
from typing import Any, List, Annotated
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.staticfiles import StaticFiles

# Load .env safely with fallback parser
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    # Fallback: manually load .env if python-dotenv is not installed
    _env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
    if os.path.exists(_env_path):
        with open(_env_path, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith('#'):
                    continue
                if '=' in line:
                    key, _, value = line.partition('=')
                    key = key.strip()
                    value = value.strip().strip('"').strip("'")
                    if key and key not in os.environ:
                        os.environ[key] = value

try:
    import pymupdf as fitz
except ImportError:
    try:
        import fitz
    except ImportError:
        fitz = None

try:
    from pypdf import PdfReader
except ImportError:
    PdfReader = None


app = FastAPI(title="Mahajan IT Printing Hub Portal")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    favicon_path = os.path.join(BASE_DIR, "static", "images", "bangla_qr.png")
    if os.path.exists(favicon_path):
        return FileResponse(favicon_path)
    return Response(status_code=204)
UPLOAD_DIR = os.path.join(BASE_DIR, "uploaded_files")
ORDERS_FILE = os.path.join(BASE_DIR, "orders.json")
MAX_FILE_BYTES = 200 * 1024 * 1024
MAX_FILES = 10
MAX_AUTOMATED_PAGES = 10000
DUPLICATE_FILE_MESSAGE = "একই নামে একাধিক ফাইল আপলোড করা যাবে না।"
FILE_LIMIT_MESSAGE = "একসাথে ১০টার বেশি ফাইল ও ২০০ এমবির বেশি ফাইল আপলোড করা যাবে না।"
# Hardened: strip env vars and never allow empty passwords
_ADMIN_USERNAME_RAW = os.getenv("ADMIN_USERNAME", "")
_ADMIN_PASSWORD_RAW = os.getenv("ADMIN_PASSWORD", "")
_EDITOR_USERNAME_RAW = os.getenv("EDITOR_USERNAME", "")
_EDITOR_PASSWORD_RAW = os.getenv("EDITOR_PASSWORD", "")

# Fallback only if unset or blank; never empty
ADMIN_USERNAME = _ADMIN_USERNAME_RAW.strip() or "admin"
ADMIN_PASSWORD = _ADMIN_PASSWORD_RAW.strip() or "password123"
EDITOR_USERNAME = _EDITOR_USERNAME_RAW.strip() or "editor"
EDITOR_PASSWORD = _EDITOR_PASSWORD_RAW.strip() or "miph@editor2026"

os.makedirs(UPLOAD_DIR, exist_ok=True)
if not os.path.exists(ORDERS_FILE):
    with open(ORDERS_FILE, "w", encoding="utf-8") as orders_file:
        json.dump([], orders_file)

PRINT_RATES = {
    "A4": {
        65: {"bw_single": 1.20, "bw_double": 1.40, "color_single": 1.50, "color_double": 1.70},
        70: {"bw_single": 1.30, "bw_double": 1.50, "color_single": 1.60, "color_double": 1.80},
        80: {"bw_single": 1.50, "bw_double": 1.70, "color_single": 1.80, "color_double": 2.00},
        100: {"bw_single": 1.50, "bw_double": 1.80, "color_single": 2.00, "color_double": 2.20},
    },
    "Legal": {
        70: {"bw_single": 1.50, "bw_double": 1.80, "color_single": 2.00, "color_double": 2.20},
        80: {"bw_single": 1.80, "bw_double": 2.00, "color_single": 2.20, "color_double": 2.50},
        100: {"bw_single": 2.10, "bw_double": 2.20, "color_single": 2.40, "color_double": 2.70},
    },
    "A3": {
        80: {"bw_single": 3.00, "bw_double": 5.00, "color_single": 6.00, "color_double": 10.00},
        100: {"bw_single": 4.00, "bw_double": 6.00, "color_single": 8.00, "color_double": 12.00},
    }
}
BINDING_RATES = {"pinning": 0, "paper_sheet": 25, "pvc": 30, "hardcover": 150}
DELIVERY_RATES = {"pickup": 0, "dhaka": 69, "outside_dhaka": 149}
ALLOWED_SIZES = set(PRINT_RATES)
ALLOWED_COLOR_TYPES = {"bw", "color"}
ALLOWED_SIDES = {"single", "double"}
ALLOWED_BINDINGS = set(BINDING_RATES) | {"spiral", "spiral_100", "spiral_200", "spiral_500", "none", "staple"}
ALLOWED_DELIVERY = set(DELIVERY_RATES)
ALLOWED_PAYMENT_APPS = {"bkash", "nagad", "rocket", "upay", "tap", "islamic_wallet", "surecash", "bank_app"}
ORDER_STATUSES = [
    "RECEIVED",
    "CONFIRMED",
    "PRINTING_BINDING",
    "PICKED_UP",
    "DELIVERED",
    # Legacy statuses for backward compatibility
    "PENDING/VERIFICATION",
    "SUCCESS",
    "REJECTED",
    "Printing in Progress",
    "Binding & Finishing",
    "Ready for Pickup",
    "Delivered",
]
admin_security = HTTPBasic(auto_error=False)


def _check_auth(credentials: HTTPBasicCredentials | None) -> str | None:
    """Check credentials and return role if valid, None if invalid/missing.
    Raises HTTP_401 if credentials is None (no WWW-Authenticate header).
    Explicitly rejects empty passwords and validates both username & password.
    """
    if credentials is None:
        return None  # No auth header sent - let modal handle it

    # Reject empty passwords strictly
    if not credentials.username or not credentials.password:
        return None

    # Strip credentials for comparison
    username = credentials.username.strip()
    password = credentials.password.strip()

    admin_ok = secrets.compare_digest(username, ADMIN_USERNAME) and secrets.compare_digest(password, ADMIN_PASSWORD)
    editor_ok = secrets.compare_digest(username, EDITOR_USERNAME) and secrets.compare_digest(password, EDITOR_PASSWORD)

    if admin_ok:
        return "admin"
    if editor_ok:
        return "editor"
    return None


temp_file_store: dict[str, dict[str, Any]] = {}
def require_reader(credentials: HTTPBasicCredentials = Depends(admin_security)) -> str:
    role = _check_auth(credentials)
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    # Return username for backward compatibility - readers get editor-level access
    return EDITOR_USERNAME
checkout_attempts: dict[str, list[float]] = {}
checkout_lock = threading.Lock()
calc_attempts: dict[str, list[float]] = {}
calc_lock = threading.Lock()
orders_lock = threading.Lock()

PHONE_PATTERN = re.compile(r"^01[3-9]\d{8}$")
TRX_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{3,63}$")


def read_orders() -> list[dict[str, Any]]:
    try:
        with open(ORDERS_FILE, "r", encoding="utf-8") as orders_file:
            data = json.load(orders_file)
        if not isinstance(data, list):
            return []
        return data
    except (OSError, json.JSONDecodeError):
        return []


def write_orders(orders: list[dict[str, Any]]) -> None:
    with open(ORDERS_FILE, "w", encoding="utf-8") as orders_file:
        json.dump(orders, orders_file, ensure_ascii=False, indent=2)


def require_admin(credentials: HTTPBasicCredentials = Depends(admin_security)) -> tuple[str, str]:
    role = _check_auth(credentials)
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    if role == "admin":
        return ("admin", ADMIN_USERNAME)
    return ("editor", EDITOR_USERNAME)


def sorted_orders() -> list[dict[str, Any]]:
    return sorted(
        read_orders(),
        key=lambda order: str(order.get("timestamp", "")),
        reverse=True,
    )


def count_pdf_pages(contents: bytes) -> int:
    # Check for PDF magic bytes in first 1024 bytes (PDF header can have offset)
    header_slice = contents[:1024]
    if b'%PDF-' not in header_slice:
        raise HTTPException(status_code=400, detail="অবৈধ বা ক্ষতিগ্রস্ত PDF ফাইল।")

    if fitz is not None:
        try:
            document = fitz.open(stream=contents, filetype="pdf")
            page_count = document.page_count
            document.close()
            return page_count
        except Exception:
            pass
    if PdfReader is not None:
        try:
            # Use strict=False to tolerate minor PDF xref quirks
            return len(PdfReader(io.BytesIO(contents), strict=False).pages)
        except Exception:
            pass
    # Binary regex fallback: search for /Count N pattern in PDF structure
    count_matches = re.findall(rb'/Count\s+(\d+)', contents)
    if count_matches:
        try:
            return max(int(m) for m in count_matches)
        except Exception:
            pass
    # If we have %PDF header but both readers fail, assume 1 page instead of rejecting
    return 1


def validate_options(
    paper_size: str, color_type: str, print_side: str, gsm: int, binding: str, delivery_option: str
) -> None:
    if paper_size not in ALLOWED_SIZES:
        raise HTTPException(status_code=400, detail="A4 অথবা Legal সাইজ নির্বাচন করুন।")
    if color_type not in ALLOWED_COLOR_TYPES or print_side not in ALLOWED_SIDES:
        raise HTTPException(status_code=400, detail="প্রিন্ট মোডের তথ্য সঠিক নয়।")
    if gsm not in PRINT_RATES[paper_size]:
        raise HTTPException(status_code=400, detail="এই paper size-এর জন্য GSM অপশন সঠিক নয়।")
    if binding not in ALLOWED_BINDINGS:
        raise HTTPException(status_code=400, detail="বাইন্ডিং অপশন সঠিক নয়।")
    if delivery_option not in ALLOWED_DELIVERY:
        raise HTTPException(status_code=400, detail="ডেলিভারি অপশন সঠিক নয়।")


def validate_upload_batch(files: List[UploadFile]) -> None:
    if len(files) > MAX_FILES:
        raise HTTPException(status_code=413, detail=FILE_LIMIT_MESSAGE)

    file_names = [os.path.basename(item.filename or "").casefold() for item in files]
    if len(file_names) != len(set(file_names)):
        raise HTTPException(status_code=400, detail=DUPLICATE_FILE_MESSAGE)


def spiral_binding_cost(page_count: int) -> int:
    if page_count <= 100:
        return 70
    if page_count <= 200:
        return 100
    return 180


def calculate_binding_cost(binding: str, page_count: int) -> int:
    if binding in {"none", "staple", "pinning"}:
        return 0
    if binding in {"spiral", "spiral_100", "spiral_200", "spiral_500"}:
        return spiral_binding_cost(page_count)
    return BINDING_RATES[binding]


def validate_customer_fields(phone: str, trx_id: str, payment_app: str) -> tuple[str, str]:
    normalized_phone = re.sub(r"[\s-]", "", phone)
    normalized_trx_id = trx_id.strip()
    if not PHONE_PATTERN.fullmatch(normalized_phone):
        raise HTTPException(status_code=400, detail="সঠিক বাংলাদেশি মোবাইল নম্বর দিন।")
    if payment_app != "cod" and payment_app != "bank_app" and not TRX_ID_PATTERN.fullmatch(normalized_trx_id):
        raise HTTPException(status_code=400, detail="TrxID-তে 4-64টি অক্ষর, সংখ্যা, dot, dash বা underscore ব্যবহার করুন।")
    return normalized_phone, normalized_trx_id


def enforce_rate_limit(client_ip: str, store: dict, lock: threading.Lock, limit: int, window: int) -> None:
    now = time.monotonic()
    with lock:
        recent = [attempt for attempt in store.get(client_ip, []) if now - attempt < window]
        if len(recent) >= limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={"status": "error", "message": "Too many submission attempts. Please wait 1 minute before trying again."}
            )
        recent.append(now)
        store[client_ip] = recent


@app.post("/api/count-pages")
async def count_pages_endpoint(
    request: Request,
    files: Annotated[List[UploadFile], File(...)],
):
    """Fast endpoint to count PDF pages using PyMuPDF. Returns page counts per file."""
    if not files:
        raise HTTPException(status_code=400, detail="কমপক্ষে একটি PDF ফাইল আপলোড করুন।")
    validate_upload_batch(files)

    file_results = []
    total_pages = 0

    for uploaded_file in files:
        try:
            contents = await uploaded_file.read()
            page_count = count_pdf_pages(contents)
            total_pages += page_count
            file_results.append({
                "file_name": os.path.basename(uploaded_file.filename or "unknown.pdf"),
                "page_count": page_count,
            })
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"ফাইল {uploaded_file.filename} পড়তে ব্যর্থ: {str(e)}")

    return {
        "status": "success",
        "files": file_results,
        "total_pages": total_pages,
    }


@app.post("/api/calculate")
async def calculate_price(
    request: Request,
    files: Annotated[List[UploadFile], File(...)],
    paper_size: str = Form("A4"),
    color_type: str = Form("bw"),
    print_side: str = Form("single"),
    gsm: int = Form(80),
    binding: str = Form("pinning"),
    delivery_option: str = Form("pickup"),
    copies: int = Form(1),
):
    try:
        enforce_rate_limit(request.client.host if request.client else "unknown", calc_attempts, calc_lock, 20, 60)
        if not files:
            raise HTTPException(status_code=400, detail="কমপক্ষে একটি PDF ফাইল আপলোড করুন।")
        validate_upload_batch(files)
        if copies < 1 or copies > 100:
            raise HTTPException(status_code=400, detail="Copies 1 থেকে 100-এর মধ্যে হতে হবে।")
        if any(not item.filename or not item.filename.lower().endswith(".pdf") for item in files):
            raise HTTPException(status_code=400, detail="শুধুমাত্র PDF ফাইল আপলোড করুন।")

        validate_options(paper_size, color_type, print_side, gsm, binding, delivery_option)
        uploaded_file_data = []
        combined_size = 0
        total_pages = 0
        for uploaded_file in files:
            contents = await uploaded_file.read()
            combined_size += len(contents)
            if combined_size > MAX_FILE_BYTES:
                break
            page_count = count_pdf_pages(contents)
            total_pages += page_count
            uploaded_file_data.append({
                "file_name": os.path.basename(uploaded_file.filename or "unknown.pdf"),
                "contents": contents,
                "page_count": page_count,
                "size_bytes": len(contents),
            })

        if combined_size > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail=FILE_LIMIT_MESSAGE)
        if total_pages < 1:
            raise HTTPException(status_code=400, detail="PDF ফাইলগুলোতে কোনো পেজ পাওয়া যায়নি।")

        # 10,000-page guard for automated online orders
        if total_pages > MAX_AUTOMATED_PAGES:
            raise HTTPException(
                status_code=400,
                detail="১০,০০০ পেজের বেশি বড় বা বাল্ক প্রিন্টিং অর্ডারের জন্য অনুগ্রহ করে আমাদের বিশেষায়িত হেল্পলাইন (WhatsApp: 01839802001)-এ যোগাযোগ করুন।"
            )

        rate_key = f"{color_type}_{print_side}"
        unit_price = PRINT_RATES[paper_size][gsm][rate_key]
        total_sheets = (total_pages + 1) // 2 if print_side == "double" else total_pages
        print_cost = total_pages * unit_price * copies
        binding_key = {"none": "pinning", "staple": "pinning"}.get(binding, binding)
        binding_cost_for_order = calculate_binding_cost(binding_key, total_pages)
        delivery_cost = DELIVERY_RATES[delivery_option]
        grand_total = print_cost + binding_cost_for_order + delivery_cost
        advance_payable = print_cost + binding_cost_for_order

        session_id = str(uuid.uuid4())
        temp_file_store[session_id] = {
            "files": uploaded_file_data,
            "details": {
                "paper_size": paper_size,
                "color_type": color_type,
                "print_side": print_side,
                "gsm": gsm,
                "binding": binding_key,
                "delivery_option": delivery_option,
                "page_count": total_pages,
                "total_sheets": total_sheets,
                "copies": copies,
                "file_count": len(uploaded_file_data),
                "print_cost": round(print_cost, 2),
                "binding_cost": round(binding_cost_for_order, 2),
                "delivery_cost": round(delivery_cost, 2),
                "grand_total": round(grand_total, 2),
                "advance_payable": round(advance_payable, 2),
            },
        }

        return {
            "status": "success",
            "session_id": session_id,
            "files": [
                {
                    "file_name": item["file_name"],
                    "page_count": item["page_count"],
                    "size_bytes": item["size_bytes"],
                }
                for item in uploaded_file_data
            ],
            **temp_file_store[session_id]["details"],
        }
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        error_msg = traceback.format_exc()
        print("========== CALCULATE ERROR TRACEBACK ==========")
        print(error_msg)
        print("===============================================")
        raise HTTPException(status_code=500, detail=f"Internal Server Error: {str(e)}")


@app.post("/api/checkout")
async def process_checkout(
    request: Request,
    session_id: str = Form(""),
    customer_name: str = Form(""),
    customer_phone: str = Form(""),
    address: str = Form(""),
    area: str = Form(""),
    instructions: str = Form(""),
    payment_app: str = Form(""),
    trx_id: str = Form(""),
    amount: float = Form(0.0),
    payment_mobile: str = Form(""),
):
    enforce_rate_limit(request.client.host if request.client else "unknown", checkout_attempts, checkout_lock, 3, 60)
    customer_name = html.escape(customer_name.strip())
    customer_phone = customer_phone.strip()
    address = html.escape(address.strip())
    payment_mobile = payment_mobile.strip()
    trx_id = trx_id.strip()
    payment_app = payment_app.strip()
    if not customer_name or not customer_phone or not address:
        raise HTTPException(status_code=400, detail="নাম, ফোন নম্বর এবং বিস্তারিত ঠিকানা দিন।")
    if payment_app not in ALLOWED_PAYMENT_APPS:
        raise HTTPException(status_code=400, detail="Payment app selection is required.")
    if session_id not in temp_file_store:
        raise HTTPException(status_code=400, detail="অর্ডার সেশনটি পাওয়া যায়নি। PDF আবার আপলোড করুন।")

    # For digital payments, TrxID is mandatory
    if payment_app != "cod" and not trx_id:
        raise HTTPException(status_code=400, detail="Transaction ID (TrxID) is required for digital payments.")

    customer_phone, trx_id = validate_customer_fields(customer_phone, trx_id, payment_app)

    # Validate payment_mobile based on payment_app
    if payment_app == "bank_app":
        # For bank app, payment_mobile is actually bank name
        if not payment_mobile or len(payment_mobile) < 2 or len(payment_mobile) > 64:
            raise HTTPException(status_code=400, detail="ব্যাংক নামটি সঠিক নয়। ন্যূনতম ২ ও সর্বোচ্চ ৬৪ অক্ষর দিন।")
    else:
        # For MFS apps, validate as phone number
        normalized_payment_mobile = re.sub(r"[\s-]", "", payment_mobile)
        if not PHONE_PATTERN.fullmatch(normalized_payment_mobile):
            raise HTTPException(status_code=400, detail="পেমেন্ট মোবাইল নম্বরটি সঠিক নয়।")

    session_data = temp_file_store[session_id]
    expected_amount = float(session_data["details"]["grand_total"])

    # 10,000-page guard for checkout
    if session_data["details"]["page_count"] > MAX_AUTOMATED_PAGES:
        raise HTTPException(
            status_code=400,
            detail="১০,০০০ পেজের বেশি বড় বা বাল্ক প্রিন্টিং অর্ডারের জন্য অনুগ্রহ করে আমাদের বিশেষায়িত হেল্পলাইন (WhatsApp: 01839802001)-এ যোগাযোগ করুন।"
        )
    if abs(float(amount) - expected_amount) > 0.01:
        raise HTTPException(status_code=400, detail="অর্ডারের মোট বিল পরিবর্তিত হয়েছে। আবার হিসাব করুন।")

    with orders_lock:
        if trx_id:
            existing_trx_ids = {str(item.get("trx_id", "")).casefold() for item in read_orders() if item.get("trx_id")}
            if trx_id.casefold() in existing_trx_ids:
                raise HTTPException(status_code=400, detail="This Transaction ID has already been submitted.")

        order_id = f"MJ-{uuid.uuid4().hex[:6].upper()}"
        saved_filenames = []
        for file_index, uploaded_file in enumerate(session_data["files"], start=1):
            saved_filename = f"{order_id}_{file_index}_{uploaded_file['file_name']}"
            with open(os.path.join(UPLOAD_DIR, saved_filename), "wb") as saved_file:
                saved_file.write(uploaded_file["contents"])
            saved_filenames.append(saved_filename)

        order_entry = {
            "order_id": order_id,
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "customer_name": customer_name,
            "customer_phone": customer_phone,
            "address": address,
            "area": html.escape(area.strip()),
            "instructions": html.escape(instructions.strip()),
            "payment_app": payment_app,
            "trx_id": html.escape(trx_id),
            "payment_mobile": payment_mobile,
            "amount": expected_amount,
            "status": "RECEIVED",
            "file_name": saved_filenames[0],
            "file_names": saved_filenames,
            "details": {
                **session_data["details"],
                "files": [
                    {
                        "file_name": uploaded_file["file_name"],
                        "page_count": uploaded_file["page_count"],
                    }
                    for uploaded_file in session_data["files"]
                ],
            },
        }
        orders = read_orders()
        orders.insert(0, order_entry)
        write_orders(orders)
        temp_file_store.pop(session_id, None)

    return {
        "status": "success",
        "order_id": order_id,
        "amount": expected_amount,
        "status_code": "RECEIVED",
        "payment_app": payment_app,
        "trx_id": trx_id,
        "message": f"ধন্যবাদ {customer_name}! আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে। এটি বর্তমানে অর্ডার গ্রহণ (RECEIVED) অবস্থায় আছে।",
    }


@app.get("/api/track/{order_id}")
async def track_order(order_id: str):
    order = next((item for item in read_orders() if item.get("order_id") == order_id.strip().upper()), None)
    if not order:
        raise HTTPException(status_code=404, detail="এই Order ID-এর কোনো অর্ডার পাওয়া যায়নি।")
    return {
        "status": "success",
        "order_id": order["order_id"],
        "status_code": order.get("status", "PENDING/VERIFICATION"),
        "status_label": order.get("status", "PENDING/VERIFICATION"),
        "timestamp": order.get("timestamp"),
        "amount": order.get("amount", 0),
        "customer_name": order.get("customer_name", ""),
        "phone": order.get("customer_phone", ""),
        "paper_size": order.get("details", {}).get("paper_size"),
        "page_count": order.get("details", {}).get("page_count"),
        "print_type": order.get("details", {}).get("color_type", "") + " " + order.get("details", {}).get("print_side", ""),
        "copies": order.get("details", {}).get("copies", 1),
        "binding": order.get("details", {}).get("binding", "pinning"),
        "delivery_method": order.get("details", {}).get("delivery_option", "pickup"),
        "payment_method": order.get("payment_app", order.get("payment_method", "N/A")),
        "trx_id": order.get("trx_id", ""),
        "total_amount": order.get("details", {}).get("grand_total", 0),
        "delivery_address": order.get("address", ""),
    }


class StatusPayload(BaseModel):
    status: str


@app.post("/api/admin/orders/{order_id}/status")
@app.put("/api/admin/orders/{order_id}/status")
@app.patch("/api/admin/orders/{order_id}/status")
async def update_order_status(
    order_id: str,
    payload: StatusPayload,
    admin_user: tuple[str, str] = Depends(require_admin),
):
    role, username = admin_user
    requested_status = payload.status.strip()
    if requested_status not in ORDER_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid order status.")

    orders = read_orders()
    order = next((item for item in orders if item.get("order_id") == order_id.strip().upper()), None)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found.")

    order["status"] = requested_status
    order["status_updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    write_orders(orders)
    return {
        "status": "success",
        "order_id": order_id.strip().upper(),
        "order_status": requested_status,
        "updated_at": order["status_updated_at"],
    }


@app.get("/api/admin/orders")
async def admin_orders(admin_user: tuple[str, str] = Depends(require_admin)):
    role, username = admin_user
    orders = sorted_orders()
    return {"status": "success", "orders": orders, "role": role}


@app.delete("/api/admin/orders/{order_id}")
async def delete_order_endpoint(order_id: str, admin_user: tuple[str, str] = Depends(require_admin)):
    role, username = admin_user
    if role != "admin":
        raise HTTPException(status_code=403, detail="Only admin can delete orders.")
    normalized_order_id = order_id.strip().upper()
    orders = read_orders()
    order = next((item for item in orders if item.get("order_id") == normalized_order_id), None)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Remove the order from the list
    orders = [item for item in orders if item.get("order_id") != normalized_order_id]
    write_orders(orders)

    # Clean up uploaded files for this order
    upload_dir = os.path.join(BASE_DIR, "uploaded_files")
    import glob as glob_module
    for file_path in glob_module.glob(os.path.join(upload_dir, f"{normalized_order_id}_*")):
        try:
            os.remove(file_path)
        except OSError:
            pass

    return {"status": "success", "message": "Order deleted."}


def get_order_file_records(order: dict[str, Any]) -> list[dict[str, str]]:
    stored_names = order.get("file_names") or ([order.get("file_name")] if order.get("file_name") else [])
    stored_names = [os.path.basename(name) for name in stored_names if name and name != "N/A"]
    original_files = (order.get("details") or {}).get("files") or []
    records = []
    for file_index, stored_name in enumerate(stored_names):
        original_name = ""
        if file_index < len(original_files) and isinstance(original_files[file_index], dict):
            original_name = os.path.basename(original_files[file_index].get("file_name") or "")
        records.append({"stored_name": stored_name, "original_name": original_name or stored_name})
    return records


@app.get("/admin/orders/{order_id}/file/{file_index}")
async def download_order_file(order_id: str, file_index: int, _: str = Depends(require_reader)):
    normalized_order_id = order_id.strip().upper()
    order = next((item for item in read_orders() if item.get("order_id") == normalized_order_id), None)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    file_records = get_order_file_records(order)
    if file_index < 0 or file_index >= len(file_records):
        raise HTTPException(status_code=404, detail="File not found for this order")

    file_record = file_records[file_index]
    file_path = os.path.join(UPLOAD_DIR, file_record["stored_name"])
    if not os.path.isfile(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=file_path, filename=file_record["original_name"], media_type="application/pdf")


@app.get("/admin/orders/{order_id}/download-zip")
async def download_order_zip(order_id: str, _: str = Depends(require_reader)):
    normalized_order_id = order_id.strip().upper()
    order = next((item for item in read_orders() if item.get("order_id") == normalized_order_id), None)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    file_records = get_order_file_records(order)
    if not file_records:
        raise HTTPException(status_code=404, detail="No files found for this order")
    if len(file_records) <= 1:
        raise HTTPException(status_code=400, detail="ZIP download requires more than one file")

    file_paths = [os.path.join(UPLOAD_DIR, record["stored_name"]) for record in file_records]
    if any(not os.path.isfile(file_path) for file_path in file_paths):
        raise HTTPException(status_code=404, detail="One or more order files are missing")

    archive = io.BytesIO()
    with zipfile.ZipFile(archive, mode="w", compression=zipfile.ZIP_DEFLATED) as zip_file:
        for file_path, record in zip(file_paths, file_records):
            zip_file.write(file_path, arcname=record["original_name"])
    archive.seek(0)
    safe_customer_name = re.sub(r"\s+", "_", str(order.get("customer_name", "Customer")).strip())
    safe_customer_name = re.sub(r"[^A-Za-z0-9_-]", "", safe_customer_name) or "Customer"
    safe_order_id = re.sub(r"[^A-Za-z0-9_-]", "", normalized_order_id) or "Order"
    download_name = f"{safe_customer_name}_{safe_order_id}.zip"
    return StreamingResponse(
        iter([archive.getvalue()]),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{download_name}"'},
    )


@app.get("/admin.miph", response_class=HTMLResponse)
async def admin_miph_panel():
    with open(os.path.join(BASE_DIR, "static", "admin.html"), "r", encoding="utf-8") as admin_file:
        return HTMLResponse(content=admin_file.read())


@app.get("/admin", response_class=HTMLResponse)
async def admin_blocked():
    raise HTTPException(status_code=404, detail="Not Found")


@app.get("/static/admin.html", response_class=HTMLResponse)
async def admin_html_blocked(_: str = Depends(require_reader)):
    raise HTTPException(status_code=404, detail="Not Found")


app.mount("/", StaticFiles(directory=os.path.join(BASE_DIR, "static"), html=True), name="static")