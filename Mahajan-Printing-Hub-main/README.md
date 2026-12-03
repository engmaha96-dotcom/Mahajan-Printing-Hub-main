# Mahajan IT Printing Hub

A FastAPI-based web application for online printing orders with live pricing, PDF upload, binding options, delivery, and payment integration.

## Features

- **PDF Upload**: Drag-and-drop or browse for PDF files (max 10 files, 200MB total)
- **Live Pricing**: Real-time cost calculation based on paper size, GSM, color, sides, binding, and delivery
- **4-Step Wizard**: Upload → Customize → Delivery → Payment
- **Payment Methods**: bKash, Nagad, Rocket, CellFin, Bangla QR, Cash on Delivery
- **Order Tracking**: Track order status by Order ID
- **Admin Panel**: View and manage orders, update status, download files

## Tech Stack

- **Backend**: FastAPI (Python 3.12+)
- **Frontend**: Vanilla JS + Tailwind CSS (via CDN)
- **PDF Processing**: PyMuPDF (fitz) / pypdf
- **Deployment**: Azure Web App (via GitHub Actions)

## Project Structure

```
Mahajan-Printing-Hub-main/
├── main.py              # FastAPI application
├── requirements.txt     # Python dependencies
├── startup.sh           # Production startup script (gunicorn + uvicorn workers)
├── .env.example         # Environment variables template
├── .gitignore
├── orders.json          # Order data store (JSON)
├── static/
│   ├── index.html       # Customer-facing order wizard
│   ├── app.js           # Frontend logic
│   ├── admin.html       # Admin dashboard
│   └── images/          # Logos, QR codes
├── .github/
│   └── workflows/
│       └── main_mahajan-printing-hub.yml  # Azure deployment workflow
└── DESIGN.md / PRODUCT.md  # Design & product documentation
```

## Local Development

### Prerequisites
- Python 3.12+
- Virtual environment

### Setup

```bash
cd Mahajan-Printing-Hub-main

# Create virtual environment
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Copy environment template and configure
cp .env.example .env
# Edit .env with your values

# Run development server
uvicorn main:app --reload --host 0.0.0.0 --port 5000
```

Open http://localhost:5000 in your browser.

### Admin Panel
- URL: http://localhost:5000/admin
- Default credentials: `admin` / `password123` (change in `.env`)

## Production Deployment (Azure)

### Prerequisites
- Azure subscription
- Azure Web App created (name: `mahajan-printing-hub`)
- GitHub repository connected to Azure

### GitHub Secrets Required
Set these in GitHub repository settings → Secrets → Actions:

| Secret Name | Description |
|-------------|-------------|
| `AZUREAPPSERVICE_CLIENTID_*` | Azure service principal client ID |
| `AZUREAPPSERVICE_TENANTID_*` | Azure tenant ID |
| `AZUREAPPSERVICE_SUBSCRIPTIONID_*` | Azure subscription ID |

### Deploy
Push to `main` branch triggers the workflow automatically, or run manually via "Run workflow" in GitHub Actions.

### Azure App Settings
Add these in Azure Portal → Web App → Configuration → Application settings:
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD`
- `SECRET_KEY`
- `ALGORITHM=HS256`
- `SCM_DO_BUILD_DURING_DEPLOYMENT=true`

Startup command (set in Azure or via workflow):
```bash
python -m gunicorn --bind=0.0.0.0:$PORT --workers=2 --worker-class=uvicorn.workers.UvicornWorker main:app
```

## Pricing (A4 80 GSM Reference)

| Type | Single Side | Both Sides |
|------|-------------|------------|
| B&W | ৳ 1.50 | ৳ 1.70 |
| Color | ৳ 1.80 | ৳ 2.00 |

**Binding**: Pinning (৳0), Spiral 1-100p (৳70), Spiral 101-200p (৳100), Spiral 201+ (৳180), Hardcover (৳150), PVC (৳25)

**Delivery**: Pickup (৳0), Dhaka (৳60), Outside Dhaka (৳120)

## License

Proprietary - Mahajan IT Printing Hub (A Concern of MICL)
