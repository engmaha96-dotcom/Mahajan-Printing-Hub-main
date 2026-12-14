// pdf.js v3 is loaded as UMD from index.html <script> tag, available as window.pdfjsLib
// Classic UMD pdf.js v3 — configure worker only if available
if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

// ---- Scroll restoration & top-home init ----
if ('scrollRestoration' in history) {
  history.scrollRestoration = 'manual';
}
window.addEventListener('load', () => {
  if (!window.location.hash || window.location.hash === '#home') {
    window.scrollTo(0, 0);
    setTimeout(() => window.scrollTo(0, 0), 60);
  }
});

// ---- Smart floating scroll-reveal animations ----
function initScrollAnimations() {
  // Select key content elements for reveal
  const revealTargets = [
    // Hero section
    { el: document.querySelector('header h1'), delay: 0 },
    { el: document.querySelector('header p.text-slate-300'), delay: 80 },
    { el: document.querySelector('#startUpload'), delay: 160 },
    { el: document.querySelector('header a[href="#pricing"]'), delay: 240 },
    // Hero feature badges (3 items)
    ...Array.from(document.querySelectorAll('header .grid-cols-3 > span')).map((el, i) => ({ el, delay: 80 * i })),
    // Section headings
    { el: document.querySelector('#order > div:first-child'), delay: 0 },
    { el: document.querySelector('#track h2'), delay: 80 },
    { el: document.querySelector('#track p'), delay: 160 },
    // Order cards
    { el: document.querySelector('.step-panel[data-panel="1"]'), delay: 0 },
    { el: document.querySelector('aside > section:first-child'), delay: 80 },
    { el: document.querySelector('aside > section:last-child'), delay: 160 },
    // Track form
    { el: document.querySelector('#trackForm'), delay: 0 },
    // Footer columns
    ...Array.from(document.querySelectorAll('footer > div > div')).map((el, i) => ({ el, delay: 80 * i })),
  ];

  revealTargets.forEach(({ el, delay }) => {
    if (!el) return;
    el.classList.add('reveal-float');
    if (delay > 0) el.style.transitionDelay = `${delay}ms`;
    // Add hover float to cards and primary CTAs
    if (el.closest('.step-panel') || el.closest('aside > section') || el.id === 'startUpload' || el.tagName === 'A') {
      el.classList.add('smart-hover-float');
    }
  });

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        // Clear transform once reveal finishes so sticky/fixed children are never affected
        setTimeout(() => {
          entry.target.style.transform = '';
        }, 700);
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -25px 0px' });

  revealTargets.forEach(({ el }) => {
    if (el) observer.observe(el);
  });

  // Safety fallback: ensure above-fold / already-passed elements become visible
  setTimeout(() => {
    revealTargets.forEach(({ el }) => {
      if (el && !el.classList.contains('is-visible')) {
        el.classList.add('is-visible');
        el.style.transform = '';
      }
    });
  }, 1200);
}

// Run on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initScrollAnimations);
} else {
  initScrollAnimations();
}

const MAX_FILES = 10;
const MAX_TOTAL_FILE_BYTES = 200 * 1024 * 1024;
const MAX_AUTOMATED_PAGES = 10000;

// Exact per-page printing rates (BDT) from the pricing table in static/index.html
// Format: [bw_single, bw_double, color_single, color_double]
const PRINT_RATES = {
  A4: {
    '65': [1.20, 1.40, 1.50, 1.70],
    '70': [1.30, 1.50, 1.60, 1.80],
    '80': [1.50, 1.70, 1.80, 2.00],
    '100': [1.50, 1.80, 2.00, 2.20],
  },
  Legal: {
    '70': [1.50, 1.80, 2.00, 2.20],
    '80': [1.80, 2.00, 2.20, 2.50],
    '100': [2.10, 2.20, 2.40, 2.70],
  },
  A3: {
    '80': [3.00, 5.00, 6.00, 10.00],
    '100': [4.00, 6.00, 8.00, 12.00],
  },
};

// Calculate print cost using exact per-page rates
// paperSize: 'A4' | 'Legal' | 'A3', gsm: string, colorType: 'bw' | 'color', printSide: 'single' | 'double', pages: number, copies: number
function calculatePrintCost(paperSize, gsm, colorType, printSide, pages, copies) {
  const sizeRates = PRINT_RATES[paperSize];
  if (!sizeRates) return 0;
  const gsmRates = sizeRates[gsm];
  if (!gsmRates) return 0;
  const isColor = colorType === 'color';
  const isDoubleSide = printSide === 'double';
  const index = isColor ? (isDoubleSide ? 3 : 2) : (isDoubleSide ? 1 : 0);
  const ratePerPage = gsmRates[index];
  const totalPages = pages * copies;
  return ratePerPage * totalPages;
}

const DUPLICATE_FILE_MESSAGE = 'একই নামে একাধিক ফাইল আপলোড করা যাবে না।';
const FILE_LIMIT_MESSAGE = 'একসাথে ১০টার বেশি ফাইল ও ২০০ এমবির বেশি ফাইল আপলোড করা যাবে না।';
let uploadedFiles = [];
let calculatedOrder = null;

const pdfInput = document.getElementById('pdfFile');
const dropZone = document.getElementById('dropZone');
const fileMetaList = document.getElementById('fileMetaList');
const totalPageNum = document.getElementById('totalPageNum');
const toStep2Btn = document.getElementById('toStep2');
const fileLimitModal = document.getElementById('fileLimitModal');
const fileLimitMessage = document.getElementById('fileLimitMessage');
const orderForm = document.getElementById('orderForm');
const orderError = document.getElementById('orderError');

if (pdfInput) {
  pdfInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
      // Reset input value so re-uploading the same file works
      pdfInput.value = '';
    }
  });
}

// Drag & Drop
if (dropZone) {
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  });
}

async function getPdfPageCount(file) {
  let arrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch (e) {
    console.error('Could not read file buffer:', e);
    return 1;
  }

  // Try PDF.js first (clone buffer with .slice(0) so it is not detached if pdf.js fails)
  try {
    const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0), disableAutoFetch: true, disableStream: true }).promise;
    if (pdfDoc.numPages > 0) return pdfDoc.numPages;
    console.warn('PDF.js returned 0 pages, trying binary regex fallback');
  } catch (err) {
    console.warn('PDF.js failed, trying binary regex fallback:', err);
  }

  // Universal binary regex fallback: scan up to 200 MB in 4 MB chunks
  try {
    const uint8 = new Uint8Array(arrayBuffer);
    const scanLimit = Math.min(uint8.length, 200 * 1024 * 1024);
    const CHUNK_SIZE = 4 * 1024 * 1024;
    let text = '';
    for (let offset = 0; offset < scanLimit; offset += CHUNK_SIZE) {
      const end = Math.min(offset + CHUNK_SIZE, scanLimit);
      text += new TextDecoder('latin1', { fatal: false }).decode(uint8.subarray(offset, end));
    }

    // First: look for /Count inside /Type /Pages objects
    let maxRootCount = 0;
    {
      const rootPagesPattern = /\/Type\s*\/Pages[^>]*\/Count\s+(\d+)/g;
      let match;
      while ((match = rootPagesPattern.exec(text)) !== null) {
        const count = Number(match[1]);
        if (count > maxRootCount) maxRootCount = count;
      }
      const reversePattern = /\/Count\s+(\d+)[^>]*\/Type\s*\/Pages\b/g;
      while ((match = reversePattern.exec(text)) !== null) {
        const count = Number(match[1]);
        if (count > maxRootCount) maxRootCount = count;
      }
    }

    // Second: count leaf /Page objects (excluding /Pages)
    const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
    const pagesMatches = text.match(/\/Type\s*\/Pages\b/g);
    const leafCount = pageMatches
      ? pageMatches.length - (pagesMatches ? pagesMatches.length : 0)
      : 0;

    const count = Math.max(maxRootCount, leafCount);
    if (count > 0) return count;
  } catch (e) {
    console.error('Binary regex fallback failed:', e);
  }

  // Final fallback
  return 1;
}

// Render a single file card
function renderFileCard(file, index) {
  const isLarge = file.size > 1024 * 1024;
  const sizeStr = isLarge
    ? ((file.size / (1024 * 1024)).toFixed(1) + ' MB')
    : ((file.size / 1024).toFixed(1) + ' KB');

  const badgeClass = 'inline-flex items-center gap-2 rounded-xl bg-emerald-50/60 p-2.5 text-sm font-medium text-emerald-700';
  const badgeContent = file.page_count !== undefined
    ? `${file.page_count} pages · ${sizeStr}`
    : 'Reading pages...';

  return `<div class="flex items-center justify-between rounded-xl bg-emerald-50/60 p-3.5 border border-emerald-200 text-sm mb-2">
    <div class="flex items-center gap-3">
      <span class="grid h-8 w-8 place-items-center rounded-lg bg-emerald-100 text-emerald-700 font-bold text-xs">${file.name.split('/').pop().split('.')[0].length > 0 ? file.name.split('/').pop().split('.')[0].slice(0,6) : 'FILE'}</span>
      <div>
        <strong class="block text-navy font-bold">${file.name}</strong>
        <span class="${badgeClass}">${badgeContent}</span>
      </div>
    </div>
    <button type="button" onclick="window.removeFile(${index})" class="text-slate-400 hover:text-red-500 p-1 font-bold text-lg">✕</button>
  </div>`;
}

async function handleFiles(files) {
  const selectedFiles = Array.from(files).filter(candidate => candidate.type === 'application/pdf' || candidate.name.toLowerCase().endsWith('.pdf'));

  // --- Cumulative & Duplicate checks BEFORE adding ---
  // Check duplicate filenames against existing uploadedFiles (case-insensitive)
  const existingNamesLower = new Set(uploadedFiles.map(f => f.name.toLowerCase()));
  for (const file of selectedFiles) {
    if (existingNamesLower.has(file.name.toLowerCase())) {
      showFileLimitModal(DUPLICATE_FILE_MESSAGE);
      return;
    }
  }

  // Check cumulative file count
  if (uploadedFiles.length + selectedFiles.length > MAX_FILES) {
    showFileLimitModal('একসাথে ১০টার বেশি ফাইল আপলোড করা যাবে না।');
    return;
  }

  // Check cumulative total bytes
  const existingBytes = uploadedFiles.reduce((sum, f) => sum + f.size, 0);
  const newBytes = selectedFiles.reduce((sum, f) => sum + f.size, 0);
  if (existingBytes + newBytes > MAX_TOTAL_FILE_BYTES) {
    showFileLimitModal('২০০ MB এর বেশি ফাইল আপলোড করা যাবে না।');
    return;
  }

  // Count pages of selected files BEFORE adding them permanently
  // Use /api/count-pages endpoint first for accurate counts
  const formDataForCount = new FormData();
  for (const file of selectedFiles) {
    if (file && file instanceof File) {
      formDataForCount.append('files', file);
    }
  }

  let countedResults = [];
  let pageCountCheckOk = true;

  if (formDataForCount.get('files')) {
    try {
      const countResponse = await fetch('/api/count-pages', {
        method: 'POST',
        body: formDataForCount,
      });
      if (countResponse.ok) {
        const countData = await countResponse.json();
        if (countData.files && Array.isArray(countData.files)) {
          countedResults = countData.files;
        }
      } else {
        console.warn('count-pages endpoint failed, falling back to client-side');
      }
    } catch (countErr) {
      console.warn('count-pages endpoint failed, falling back to client-side:', countErr);
    }
  }

  // If server count failed, fall back to client-side PDF.js reading
  if (countedResults.length === 0) {
    countedResults = [];
    for (const file of selectedFiles) {
      try {
        const clientCount = await getPdfPageCount(file);
        countedResults.push({ page_count: clientCount });
      } catch (e) {
        countedResults.push({ page_count: 1 });
      }
    }
  }

  // Calculate existing and new page totals
  const existingPages = uploadedFiles.reduce((sum, f) => sum + (Number(f.page_count) || 0), 0);
  const newPages = countedResults.reduce((sum, item) => sum + item.page_count, 0);

  // Reject upload if total would exceed 10,000 pages
  if (existingPages + newPages > MAX_AUTOMATED_PAGES) {
    showFileLimitModal(
      "১০,০০০ পেজের বেশি বড় বা বাল্ক প্রিন্টিং অর্ডারের জন্য অনুগ্রহ করে আমাদের বিশেষায়িত হেল্পলাইন (WhatsApp: 01839802001)-এ যোগাযোগ করুন।"
    );
    // Ensure WhatsApp link is shown for this specific alert
    if (fileLimitModal) {
      fileLimitModal.classList.remove('hidden');
      fileLimitModal.setAttribute('aria-hidden', 'false');
      // Add WhatsApp button inside the modal if not present
      const existingWhatsApp = fileLimitModal.querySelector('.whatsapp-action-btn');
      if (!existingWhatsApp) {
        const waBtn = document.createElement('button');
        waBtn.className = 'w-full rounded-xl bg-royalBlue px-4 py-3 text-xs font-bold text-white mb-3 hover:bg-navy transition';
        waBtn.innerHTML = `<i data-lucide="message-circle" class="mr-2 h-4 w-4"></i> WhatsApp: 01839802001`;
        waBtn.addEventListener('click', () => {
          window.open('https://wa.me/8801839802001', '_blank');
        });
        const modalContent = fileLimitModal.querySelector('.file-limit-modal');
        if (modalContent) {
          const footer = document.createElement('div');
          footer.className = 'mt-4 p-4 border-t border-slate-200 text-center';
          footer.innerHTML = `<a href="https://wa.me/8801839802001" target="_blank" rel="noreferrer" class="text-white font-medium">WhatsApp: 01839802001</a>`;
          modalContent.appendChild(footer);
        }
      }
    }
    return; // Block upload - do NOT add files to uploadedFiles
  }

  // Immediately add valid files to the array with verified page counts — show "Reading pages..." right away
  const nowAdded = [];
  for (let i = 0; i < selectedFiles.length; i++) {
    const file = selectedFiles[i];
    const pageInfo = countedResults[i] || { page_count: 1 };
    file.page_count = pageInfo.page_count;
    uploadedFiles.push(file);
    nowAdded.push(file);
  }

  // Render file cards immediately so user sees something right away
  renderFileList();

  calculatedOrder = null;

  // Sync local page counts & bill, then server-verified sync
  if (uploadedFiles.length > 0) {
    await calculatePrice();
  }
}

function showFileLimitModal(message = FILE_LIMIT_MESSAGE) {
  if (fileLimitMessage) fileLimitMessage.innerText = message;
  if (fileLimitModal) {
    fileLimitModal.classList.remove('hidden');
    fileLimitModal.setAttribute('aria-hidden', 'false');
  }
}

function renderFileList() {
  if (!fileMetaList) return;
  fileMetaList.innerHTML = '';

  if (uploadedFiles.length === 0) {
    if (toStep2Btn) toStep2Btn.disabled = true;
    // Ensure container is hidden when no files
    const uploadedFilesContainer = document.getElementById('uploaded-files-list');
    if (uploadedFilesContainer) {
      uploadedFilesContainer.classList.add('hidden');
    }
    return;
  }

  if (toStep2Btn) toStep2Btn.disabled = false;

  uploadedFiles.forEach((file, index) => {
    const card = renderFileCard(file, index);
    fileMetaList.appendChild(document.createElement('div')).outerHTML = card;
    // Re-attach lucide icons if needed
    if (window.lucide) lucide.createIcons();
  });

  // Ensure the uploaded files container is visible
  const uploadedFilesContainer = document.getElementById('uploaded-files-list');
  if (uploadedFilesContainer) {
    uploadedFilesContainer.classList.remove('hidden');
  }
}

window.removeFile = (index) => {
  uploadedFiles.splice(index, 1);
  calculatedOrder = null;
  renderFileList();
  calculateTotalPagesAndBillLocally();
  if (uploadedFiles.length > 0) calculatePrice().catch(showCalculationError);
};

const closeFileLimitModal = () => {
  if (fileLimitModal) {
    fileLimitModal.classList.add('hidden');
    fileLimitModal.setAttribute('aria-hidden', 'true');
  }
};
document.getElementById('closeFileLimitModal')?.addEventListener('click', closeFileLimitModal);
fileLimitModal?.addEventListener('click', (event) => {
  if (event.target === fileLimitModal) closeFileLimitModal();
});

function calculateTotalPagesAndBillLocally() {
  if (uploadedFiles.length === 0) {
    if (totalPageNum) totalPageNum.innerText = '0';
    updateBill(0);
    return;
  }

  const totalPages = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 0), 0);
  checkPageLimitNotice(totalPages);
  if (totalPageNum) totalPageNum.innerText = totalPages;
  updateBill(totalPages);
}

function spiralBindingCost(totalSheets) {
  if (totalSheets <= 50) return 70;
  if (totalSheets <= 150) return 100;
  return 180;
}

function currentBindingCost(pageCount, details) {
  const bindingVal = document.getElementById('binding').value;
  const printSide = selectedValue('print_side') || 'single';
  const copies = parseInt(document.getElementById('copies')?.value) || 1;
  const totalSheets = printSide === 'double' ? Math.ceil(pageCount / 2) * copies : pageCount * copies;

  if (bindingVal === 'spiral') return spiralBindingCost(totalSheets);
  if (bindingVal === 'spiral_100') return 70;
  if (bindingVal === 'spiral_200') return 100;
  if (bindingVal === 'spiral_500') return 180;
  if (bindingVal === 'hardcover') return 150;
  if (bindingVal === 'paper_sheet') return 25;
  if (bindingVal === 'pvc') return 30;
  return 0;
}

function getDeliveryCost() {
  const opt = document.getElementById('deliveryOption').value;
  if (opt === 'dhaka') return 69;
  if (opt === 'outside_dhaka') return 149;
  return 0;
}

function updateBill(pages, details = null) {
  const billPages = document.getElementById('billPages');
  const billPrint = document.getElementById('billPrint');
  const billBinding = document.getElementById('billBinding');
  const billDelivery = document.getElementById('billDelivery');
  const billAdvance = document.getElementById('billAdvance');
  const billTotal = document.getElementById('billTotal');

  // Use server-verified page_count if available in details
  const effectivePages = (details && details.page_count !== undefined) ? Number(details.page_count) : pages;

  if (effectivePages === 0) {
    if (billPages) billPages.innerText = '0 pages';
    if (billPrint) billPrint.innerText = '৳ 0.00';
    if (billBinding) billBinding.innerText = '৳ 0.00';
    if (billDelivery) billDelivery.innerText = '৳ 0.00';
    if (billAdvance) billAdvance.innerText = '৳ 0.00';
    if (billTotal) billTotal.innerText = '৳ 0.00';
    return;
  }

  const bindingCost = currentBindingCost(effectivePages);
  const deliveryCost = getDeliveryCost();
  let printCost = 0;
  let advancePayable = 0;

  // Always read current selections for live spec updates
  const paperSize = selectedValue('paper_size') || 'A4';
  const gsm = document.getElementById('gsm')?.value || '80';
  const colorType = selectedValue('color_type') || 'bw';
  const printSide = selectedValue('print_side') || 'single';

  if (details) {
    // Use server-calculated values
    printCost = Number(details.print_cost) || 0;
    const serverBindingCost = Number(details.binding_cost) || 0;
    const serverDeliveryCost = Number(details.delivery_cost) || 0;
    advancePayable = Number(details.advance_payable) || (printCost + serverBindingCost);
    billPrint.innerText = `৳ ${printCost.toFixed(2)}`;
    billBinding.innerText = `৳ ${serverBindingCost.toFixed(2)}`;
    billDelivery.innerText = `৳ ${serverDeliveryCost.toFixed(2)}`;
  } else {
    // Use client-side exact calculation
    const copies = parseInt(document.getElementById('copies')?.value) || 1;

    printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, effectivePages, copies);
    const bindingCostLocal = currentBindingCost(effectivePages);
    advancePayable = printCost + bindingCostLocal;
    billPrint.innerText = `৳ ${printCost.toFixed(2)}`;
    billBinding.innerText = `৳ ${bindingCostLocal.toFixed(2)}`;
  }

  const grandTotal = advancePayable + deliveryCost;

  if (billPages) billPages.innerText = `${effectivePages} pages`;
  if (billDelivery) billDelivery.innerText = `৳ ${deliveryCost.toFixed(2)}`;
  if (billAdvance) billAdvance.innerText = `৳ ${advancePayable.toFixed(2)}`;
  if (billTotal) billTotal.innerText = `৳ ${grandTotal.toFixed(2)}`;
}

function showCalculationError(err) {
  console.warn('Price calculation error:', err);
}

async function calculatePrice() {
  // Ensure GSM is valid for current paper size before sending to server
  syncGsmOptions();

  let paperSize = selectedValue('paper_size') || 'A4';
  const gsm = document.getElementById('gsm')?.value || '80';
  let colorType = selectedValue('color_type') || 'bw';
  let printSide = selectedValue('print_side') || 'single';
  const copies = Math.max(1, Math.min(100, parseInt(document.getElementById('copies')?.value) || 1));
  let binding = document.getElementById('binding')?.value || 'pinning';
  let deliveryOption = document.getElementById('deliveryOption')?.value || 'pickup';

  const pageCount = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 1), 0);
  const totalSheets = printSide === 'double' ? Math.ceil(pageCount / 2) * copies : pageCount * copies;

  const printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, pageCount, copies);
  const bindingCost = currentBindingCost(pageCount);
  const deliveryCost = getDeliveryCost();
  const advancePayable = printCost + bindingCost;
  const grandTotal = advancePayable + deliveryCost;

  // Validate required fields match server-side ALLOWED_* sets
  const allowedSizes = ['A4', 'Legal', 'A3'];
  const allowedColorTypes = ['bw', 'color'];
  const allowedSides = ['single', 'double'];
  const allowedBindings = ['pinning', 'paper_sheet', 'pvc', 'hardcover', 'spiral', 'spiral_100', 'spiral_200', 'spiral_500', 'none', 'staple'];
  const allowedDelivery = ['pickup', 'dhaka', 'outside_dhaka'];

  if (!allowedSizes.includes(paperSize)) paperSize = 'A4';
  if (!allowedColorTypes.includes(colorType)) colorType = 'bw';
  if (!allowedSides.includes(printSide)) printSide = 'single';
  if (!allowedBindings.includes(binding)) binding = 'pinning';
  if (!allowedDelivery.includes(deliveryOption)) deliveryOption = 'pickup';

  // Ensure GSM is valid for the paper size (int)
  const gsmInt = parseInt(gsm, 10);
  const validGsms = {
    A4: [65, 70, 80, 100],
    Legal: [70, 80, 100],
    A3: [80, 100],
  };
  const validGsmsForSize = validGsms[paperSize] || [80];
  const finalGsm = validGsmsForSize.includes(gsmInt) ? gsmInt : validGsmsForSize[0];

  const formData = new FormData();
  // Files must have proper filename
  if (uploadedFiles.length > 0) {
    uploadedFiles.forEach(file => {
      if (file && file instanceof File) {
        formData.append('files', file);
      }
    });
  }
  formData.append('paper_size', paperSize);
  formData.append('color_type', colorType);
  formData.append('print_side', printSide);
  formData.append('gsm', String(finalGsm));
  formData.append('binding', binding);
  formData.append('delivery_option', deliveryOption);
  formData.append('copies', String(copies));

  calculatedOrder = {
    session_id: calculatedOrder?.session_id || ('local-' + Date.now()),
    file_count: uploadedFiles.length,
    page_count: pageCount,
    total_sheets: totalSheets,
    copies,
    paper_size: paperSize,
    gsm: String(finalGsm),
    color_type: colorType,
    print_side: printSide,
    binding,
    delivery_option: deliveryOption,
    print_cost: printCost,
    binding_cost: bindingCost,
    delivery_cost: deliveryCost,
    advance_payable: advancePayable,
    grand_total: grandTotal,
    files: uploadedFiles.map(f => ({ file_name: f.name, page_count: f.page_count || 1 })),
  };

  try {
    const response = await fetch('/api/calculate', {
      method: 'POST',
      body: formData,
    });
    if (response.ok) {
      const data = await response.json();
      if (data.session_id) calculatedOrder.session_id = data.session_id;
      if (data.file_count) calculatedOrder.file_count = data.file_count;
      if (data.page_count !== undefined) calculatedOrder.page_count = data.page_count;
      if (data.total_sheets !== undefined) calculatedOrder.total_sheets = data.total_sheets;
      if (data.print_cost !== undefined) calculatedOrder.print_cost = data.print_cost;
      if (data.binding_cost !== undefined) calculatedOrder.binding_cost = data.binding_cost;
      if (data.delivery_cost !== undefined) calculatedOrder.delivery_cost = data.delivery_cost;
      if (data.advance_payable !== undefined) calculatedOrder.advance_payable = data.advance_payable;
      if (data.grand_total !== undefined) calculatedOrder.grand_total = data.grand_total;

      // Sync server-verified page counts back into uploadedFiles
      if (data.files && Array.isArray(data.files)) {
        data.files.forEach((serverFile, i) => {
          if (uploadedFiles[i] && serverFile.page_count !== undefined) {
            // Never overwrite a valid multi-page count (> 1) with 1 from server
            const serverCount = Number(serverFile.page_count);
            const clientCount = uploadedFiles[i].page_count || 1;
            const verifiedCount = (serverCount > 1 || clientCount <= 1) ? serverCount : clientCount;
            uploadedFiles[i].page_count = verifiedCount;
          }
        });
        renderFileList();
        // Recompute totalVerifiedPages from uploadedFiles (not data.page_count which might be 1)
        const totalVerifiedPages = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 1), 0);
        if (totalPageNum) totalPageNum.innerText = totalVerifiedPages;
        // If totalVerifiedPages differs from server total, recalc bill locally and sync costs
        if (totalVerifiedPages !== Number(data.page_count)) {
          updateBill(totalVerifiedPages); // without data - uses client-side calc
          // Sync calculatedOrder costs to match verified pages
          const paperSize = selectedValue('paper_size') || 'A4';
          const gsm = document.getElementById('gsm')?.value || '80';
          const colorType = selectedValue('color_type') || 'bw';
          const printSide = selectedValue('print_side') || 'single';
          const copies = parseInt(document.getElementById('copies')?.value) || 1;
          const printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, totalVerifiedPages, copies);
          const bindingCost = currentBindingCost(totalVerifiedPages);
          const deliveryCost = getDeliveryCost();
          const advancePayable = printCost + bindingCost;
          const grandTotal = advancePayable + deliveryCost;
          calculatedOrder.print_cost = printCost;
          calculatedOrder.binding_cost = bindingCost;
          calculatedOrder.delivery_cost = deliveryCost;
          calculatedOrder.advance_payable = advancePayable;
          calculatedOrder.grand_total = grandTotal;
          calculatedOrder.page_count = totalVerifiedPages;
          calculatedOrder.total_sheets = printSide === 'double' ? Math.ceil(totalVerifiedPages / 2) * copies : totalVerifiedPages * copies;
        }
      }

      // Update all bill elements with server-verified values
      // Never overwrite a valid multi-page count (> 1) with 1 from server
      const serverPageCount = data.page_count !== undefined ? Number(data.page_count) : pageCount;
      const effectivePages = (serverPageCount > 1 || pageCount <= 1) ? serverPageCount : pageCount;
      updateBill(effectivePages, data);
      return calculatedOrder;
    } else {
      // Show server validation error in UI
      let detail = 'Price calculation failed';
      try {
        const errJson = await response.json();
        detail = errJson.detail || detail;
      } catch {
        const errText = await response.text();
        detail = errText || detail;
      }
      if (orderError) {
        orderError.innerText = detail;
        orderError.classList.remove('hidden');
      }
      // If server fails, clear session_id so orderForm knows calculation failed
      calculatedOrder.session_id = null;
      console.warn('Server calculate error:', response.status, detail);
    }
  } catch (e) {
    // Silently ignore sync failures — client-side calculation stands
    console.debug('Backend calculate sync skipped:', e);
  }

  // Use server-verified page_count from calculatedOrder for final bill sync
  // Never overwrite a valid multi-page count (> 1) with 1 from server
  const serverPageCount = calculatedOrder.page_count !== undefined ? Number(calculatedOrder.page_count) : pageCount;
  const finalPageCount = (serverPageCount > 1 || pageCount <= 1) ? serverPageCount : pageCount;
  updateBill(finalPageCount, calculatedOrder);
  return calculatedOrder;
}

function selectedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value;
}

function syncGsmOptions() {
  const gsm = document.getElementById('gsm');
  const size = selectedValue('paper_size');
  if (!gsm) return;

  // Enable all options first
  Array.from(gsm.options).forEach(opt => opt.disabled = false);

  if (size === 'Legal') {
    const lightOption = gsm.querySelector('option[value="65"]');
    if (lightOption) { lightOption.disabled = true; }
    if (gsm.value === '65') gsm.value = '70';
  } else if (size === 'A3') {
    Array.from(gsm.options).forEach(opt => {
      if (opt.value !== '80' && opt.value !== '100') opt.disabled = true;
    });
    if (gsm.value !== '80' && gsm.value !== '100') gsm.value = '80';
  }
}

// Loaded from index.html: calculatePrice() and other functions

// Copies Stepper
document.getElementById('copyMinus')?.addEventListener('click', () => {
  const copiesInput = document.getElementById('copies');
  if (copiesInput) {
    let val = parseInt(copiesInput.value) || 1;
    if (val > 1) {
      copiesInput.value = val - 1;
      copiesInput.dispatchEvent(new Event('change'));
    }
  }
});

document.getElementById('copyPlus')?.addEventListener('click', () => {
  const copiesInput = document.getElementById('copies');
  if (copiesInput) {
    let val = parseInt(copiesInput.value) || 1;
    if (val < 100) {
      copiesInput.value = val + 1;
      copiesInput.dispatchEvent(new Event('change'));
    }
  }
});

document.querySelectorAll('input[name="paper_size"], input[name="color_type"], input[name="print_side"], #gsm, #binding, #deliveryOption, #copies').forEach((control) => {
  control.addEventListener('change', () => {
    syncGsmOptions();
    const currentPages = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 0), 0);
    // Always recompute printCost client-side immediately on option change
    const paperSize = selectedValue('paper_size') || 'A4';
    const gsm = document.getElementById('gsm')?.value || '80';
    const colorType = selectedValue('color_type') || 'bw';
    const printSide = selectedValue('print_side') || 'single';
    const copies = parseInt(document.getElementById('copies')?.value) || 1;
    const printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, currentPages, copies);
    const bindingCost = currentBindingCost(currentPages);
    const deliveryCost = getDeliveryCost();
    const advancePayable = printCost + bindingCost;
    const grandTotal = advancePayable + deliveryCost;
    updateBill(currentPages, {
      print_cost: printCost,
      binding_cost: bindingCost,
      delivery_cost: deliveryCost,
      advance_payable: advancePayable,
      grand_total: grandTotal,
    });
    if (uploadedFiles.length > 0) calculatePrice().catch(showCalculationError);
  });
});

// Also listen to input event on #copies for immediate Live Bill update when typing
document.getElementById('copies')?.addEventListener('input', () => {
  const currentPages = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 0), 0);
  const paperSize = selectedValue('paper_size') || 'A4';
  const gsm = document.getElementById('gsm')?.value || '80';
  const colorType = selectedValue('color_type') || 'bw';
  const printSide = selectedValue('print_side') || 'single';
  const copies = parseInt(document.getElementById('copies')?.value) || 1;
  const printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, currentPages, copies);
  const bindingCost = currentBindingCost(currentPages);
  const deliveryCost = getDeliveryCost();
  const advancePayable = printCost + bindingCost;
  const grandTotal = advancePayable + deliveryCost;
  updateBill(currentPages, {
    print_cost: printCost,
    binding_cost: bindingCost,
    delivery_cost: deliveryCost,
    advance_payable: advancePayable,
    grand_total: grandTotal,
  });
});

syncGsmOptions();

document.querySelectorAll('input[name="payment_method"]').forEach((control) => {
  control.addEventListener('change', () => {
    const isCod = selectedValue('payment_method') === 'cod';
    const trxInput = document.getElementById('trxId');
    const paymentHint = document.getElementById('paymentHint');
    if (trxInput) {
      trxInput.required = !isCod;
      trxInput.placeholder = isCod ? 'Not required for cash on delivery' : 'Required for digital payment';
    }
    if (paymentHint) paymentHint.innerText = isCod ? 'Cash on delivery is available for this order.' : 'Enter the TrxID so we can match your payment quickly.';
  });
});

function renderReview(data) {
  // 1. Populate Order Summary Card (top section)
  populateOrderSummary(data);
  // 2. Populate QR Section
  populateQrSection(data);
  // 3. Set up payment app selector and TrxID validation
  setupPaymentValidation();
}

function populateOrderSummary(data) {
  const container = document.getElementById('orderSummaryContent');
  if (!container) return;
  const advance = Number(data.advance_payable || (Number(data.print_cost) + Number(data.binding_cost)));

  // HTML escape helper
  const escapeHtml = (str) => String(str || '').replace(/[&<>"']/g, s => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[s]));

  // Build uploaded files list from data.files or uploadedFiles fallback
  const files = (data.files && Array.isArray(data.files) && data.files.length > 0)
    ? data.files
    : (window.uploadedFiles || []).map(f => ({ file_name: f.name, page_count: f.page_count }));

  const filesHtml = files.map(f => {
    const name = escapeHtml(f.file_name);
    const pages = f.page_count !== undefined ? f.page_count : '?';
    return `<div class="flex items-center gap-2 text-sm"><span class="text-slate-400">•</span><span class="text-slate-700 font-medium">${name}</span><span class="text-slate-400">(${pages} pages)</span></div>`;
  }).join('');

  const printMode = data.color_type === 'color' ? 'Color' : 'Black & White';
  const printSide = data.print_side === 'double' ? 'Double-sided' : 'Single-sided';
  const bindingLabel = document.getElementById('binding')?.selectedOptions[0]?.textContent || data.binding || '-';
  const deliveryLabel = data.delivery_option === 'dhaka' ? 'Inside Dhaka (৳69 COD)'
    : data.delivery_option === 'outside_dhaka' ? 'Outside Dhaka (৳149 COD)'
    : 'Pickup';

  container.innerHTML = `
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Uploaded Files</span><strong class="text-navy">${data.file_count}</strong></div>
    <div class="mt-2 ml-4 space-y-1">${filesHtml}</div>
    <div class="flex justify-between gap-4 text-sm mt-2"><span class="text-slate-600">Total Pages</span><strong class="text-navy">${data.page_count} pages</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Copies</span><strong class="text-navy">${data.copies}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Paper Size</span><strong class="text-navy">${data.paper_size || 'A4'}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Paper Weight</span><strong class="text-navy">${data.gsm || '80'} GSM</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Print Mode</span><strong class="text-navy">${printMode}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Print Side</span><strong class="text-navy">${printSide}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Binding</span><strong class="text-navy">${bindingLabel}</strong></div>
    <div class="flex justify-between gap-4 text-sm border-t border-slate-200 pt-2"><span class="text-slate-600">Delivery</span><strong class="text-navy">${deliveryLabel}</strong></div>
    <div class="flex justify-between gap-4 text-base text-navy font-bold border-t border-slate-200 pt-3"><span>Advance Payable (Print + Binding)</span><strong>৳ ${advance.toFixed(2)}</strong></div>
    <div class="flex justify-between gap-4 text-sm text-slate-600"><span>Delivery Charge (COD - Pay on Delivery)</span><strong>৳ ${Number(data.delivery_cost).toFixed(2)}</strong></div>
    <div class="flex justify-between gap-4 text-lg text-gold font-black border-t border-slate-200 pt-2"><span>Total Grand Bill</span><strong>৳ ${Number(data.grand_total).toFixed(2)}</strong></div>`;
}

function populateQrSection(data) {
  const advance = Number(data.advance_payable || (Number(data.print_cost) + Number(data.binding_cost)));
  const qrAdvance = document.getElementById('qrAdvanceAmount');
  if (qrAdvance) qrAdvance.innerText = `৳ ${advance.toFixed(2)}`;
}

function setupPaymentValidation() {
  const paymentApp = document.getElementById('paymentApp');
  const trxId = document.getElementById('trxId');
  const paymentMobile = document.getElementById('paymentMobile');
  const paymentMobileLabel = document.getElementById('paymentMobileLabel');
  const sameAsContactWrap = document.getElementById('sameAsContactWrap');
  const sameAsContactPhone = document.getElementById('sameAsContactPhone');
  const customerPhone = document.getElementById('customerPhone');
  const submitBtn = document.getElementById('submitOrder');

  const MFS_APPS = ['bkash', 'nagad', 'rocket', 'upay', 'tap', 'islamic_wallet', 'surecash'];

  function updatePaymentMobileField() {
    const app = paymentApp.value;
    const isBankApp = app === 'bank_app';
    const isMfsApp = MFS_APPS.includes(app);

    if (isBankApp) {
      paymentMobileLabel.textContent = 'Bank Name *';
      paymentMobile.placeholder = 'e.g. BRAC Bank, City Bank, Islami Bank...';
      paymentMobile.type = 'text';
      sameAsContactWrap.classList.add('hidden');
      sameAsContactPhone.checked = false;
      // Clear if it was auto-filled with contact phone
      if (paymentMobile.value === customerPhone?.value?.trim()) {
        paymentMobile.value = '';
      }
    } else {
      // MFS apps or empty selection
      paymentMobileLabel.textContent = 'Payment Mobile Number *';
      paymentMobile.placeholder = 'e.g. 01XXXXXXXXX';
      paymentMobile.type = 'tel';
      sameAsContactWrap.classList.remove('hidden');
      // Auto-fill if checkbox is checked
      if (sameAsContactPhone.checked && customerPhone?.value) {
        paymentMobile.value = customerPhone.value.trim();
      }
    }
    validateConfirmButton();
  }

  function validateConfirmButton() {
    const hasApp = paymentApp && paymentApp.value !== '';
    const hasTrxId = trxId && trxId.value.trim() !== '';
    const hasMobile = paymentMobile && paymentMobile.value.trim() !== '';

    if (submitBtn) {
      if (hasApp && hasTrxId && hasMobile) {
        submitBtn.disabled = false;
        submitBtn.classList.remove('bg-slate-300', 'text-slate-500', 'cursor-not-allowed', 'bg-gold', 'hover:-translate-y-0.5', 'shadow-md');
        submitBtn.classList.add('bg-gradient-to-r', 'from-[#65a30d]', 'to-[#84CC16]', 'text-white', 'hover:from-[#4d7c0f]', 'hover:to-[#65a30d]', 'hover:-translate-y-0.5', 'shadow-[0_8px_20px_rgba(101,163,13,0.28)]', 'transition-all');
      } else {
        submitBtn.disabled = true;
        submitBtn.classList.remove('bg-gradient-to-r', 'from-[#65a30d]', 'to-[#84CC16]', 'text-white', 'hover:from-[#4d7c0f]', 'hover:to-[#65a30d]', 'hover:-translate-y-0.5', 'shadow-[0_8px_20px_rgba(101,163,13,0.28)]', 'transition-all', 'bg-gold', 'hover:-translate-y-0.5', 'shadow-md');
        submitBtn.classList.add('bg-slate-300', 'text-slate-500', 'cursor-not-allowed');
      }
    }
  }

  // Event listeners
  if (paymentApp) paymentApp.addEventListener('change', updatePaymentMobileField);
  if (trxId) trxId.addEventListener('input', validateConfirmButton);
  if (paymentMobile) paymentMobile.addEventListener('input', validateConfirmButton);
  if (sameAsContactPhone) {
    sameAsContactPhone.addEventListener('change', () => {
      if (sameAsContactPhone.checked && customerPhone?.value && paymentApp.value !== 'bank_app') {
        paymentMobile.value = customerPhone.value.trim();
      } else if (!sameAsContactPhone.checked) {
        paymentMobile.value = '';
      }
      validateConfirmButton();
    });
  }

  // Initial setup
  updatePaymentMobileField();
}

function downloadQrCode() {
  const qrImg = document.getElementById('merchantQrImg');
  const btn = document.getElementById('downloadQrBtn');
  if (!qrImg || !qrImg.src || qrImg.src.includes('data:')) return;

  // Try Blob-based download for reliability
  fetch(qrImg.src)
    .then(res => res.blob())
    .then(blob => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Mahajan-IT-Bangla-QR.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      // Button feedback
      if (btn) {
        const originalHTML = btn.innerHTML;
        btn.innerHTML = `<i data-lucide="check" class="w-4 h-4"></i> Downloaded!`;
        if (window.lucide) lucide.createIcons();
        setTimeout(() => {
          btn.innerHTML = originalHTML;
          if (window.lucide) lucide.createIcons();
        }, 2000);
      }
    })
    .catch(() => {
      // Fallback: anchor download
      const link = document.createElement('a');
      link.href = qrImg.src;
      link.download = 'Mahajan-IT-Bangla-QR.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    });
}

function copyMerchantNumber() {
  const numText = document.getElementById('qrMerchantNumber')?.innerText?.trim() || '01839802001';
  navigator.clipboard.writeText(numText).then(() => {
    const btn = document.getElementById('copyMerchantNumBtn');
    if (btn) {
      const originalHTML = btn.innerHTML;
      btn.innerHTML = `<i data-lucide="check" class="w-4 h-4"></i> Copied!`;
      if (window.lucide) lucide.createIcons();
      setTimeout(() => {
        btn.innerHTML = originalHTML;
        if (window.lucide) lucide.createIcons();
      }, 2000);
    }
  }).catch(err => {
    console.error('Failed to copy text: ', err);
  });
}

const escapeReceiptHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[character]));
function populatePrintableReceipt(orderId, data, customer) {
  const files = data.files || uploadedFiles.map((file) => ({ file_name: file.name, page_count: file.page_count || 0 }));
  const fmt = (val) => `৳ ${Number(val || 0).toFixed(2)}`;

  // Order Meta
  document.getElementById('printReceiptOrderId').innerText = orderId;
  document.getElementById('printReceiptDate').innerText = new Date().toLocaleString('en-GB', { hour12: true, year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  document.getElementById('printReceiptCustomer').innerText = customer;
  document.getElementById('printReceiptPhone').innerText = document.getElementById('customerPhone')?.value || '';
  const deliveryOption = document.getElementById('deliveryOption')?.value || 'dhaka';
  const deliveryLabel = deliveryOption === 'dhaka' ? 'Inside Dhaka (৳69 COD)'
    : deliveryOption === 'outside_dhaka' ? 'Outside Dhaka (৳149 COD)'
    : 'Pickup';
  document.getElementById('printReceiptDelivery').innerText = deliveryLabel;

  // Print Specifications
  const paperSize = selectedValue('paper_size') || data.paper_size || 'A4';
  const gsm = document.getElementById('gsm')?.value || data.gsm || '80';
  const colorType = selectedValue('color_type') || data.color_type || 'bw';
  const printSide = selectedValue('print_side') || data.print_side || 'single';
  const copies = document.getElementById('copies')?.value || data.copies || 1;
  const bindingLabel = document.getElementById('binding')?.selectedOptions[0]?.textContent || data.binding || '-';
  document.getElementById('printReceiptPaper').innerText = `${paperSize} · ${gsm} GSM`;
  document.getElementById('printReceiptMode').innerText = colorType === 'color' ? 'Color' : 'Black & White';
  document.getElementById('printReceiptSide').innerText = printSide === 'double' ? 'Double-sided' : 'Single-sided';
  document.getElementById('printReceiptCopies').innerText = copies;
  document.getElementById('printReceiptBinding').innerText = bindingLabel;

  // Files List
  document.getElementById('printReceiptFiles').innerHTML = files.map((file) =>
    `<div>${escapeReceiptHtml(file.file_name)} — ${file.page_count} pages</div>`
  ).join('');

  // Payment
  const paymentApp = data.payment_app || document.getElementById('paymentApp')?.value || '-';
  const trxId = data.trx_id || document.getElementById('trxId')?.value || 'Cash on delivery';
  document.getElementById('printReceiptPaymentApp').innerText = paymentApp;
  document.getElementById('printReceiptTrxId').innerText = trxId;

  // Cost Breakdown
  const printCost = Number(data.print_cost || 0);
  const bindingCost = Number(data.binding_cost || 0);
  const deliveryCost = Number(data.delivery_cost || 0);
  const advancePaid = printCost + bindingCost;
  const grandTotal = Number(data.grand_total || 0);
  document.getElementById('printReceiptCosts').innerHTML = `
    <div><span class="text-slate-500">Print Cost: </span><span>${fmt(printCost)}</span></div>
    <div><span class="text-slate-500">Binding Cost: </span><span>${fmt(bindingCost)}</span></div>
    <div class="border-t border-dashed border-slate-400 pt-1"><span class="text-slate-500">Advance Paid: </span><span class="font-semibold text-royalBlue">${fmt(advancePaid)}</span></div>
    <div><span class="text-slate-500">Delivery (COD): </span><span>${fmt(deliveryCost)}</span></div>`;

  // Total
  document.getElementById('printReceiptTotal').innerText = fmt(grandTotal);
}

document.getElementById('printReceiptBtn')?.addEventListener('click', () => {
  if (calculatedOrder) {
    populatePrintableReceipt(calculatedOrder.order_id || document.getElementById('receiptOrderId').innerText, calculatedOrder, document.getElementById('customerName').value);
    window.print();
  }
});

// Copy Order ID button
document.getElementById('copyOrderIdBtn')?.addEventListener('click', () => {
  const orderId = document.getElementById('orderDisplayId')?.innerText?.trim() || '';
  if (orderId && orderId !== '—') {
    navigator.clipboard.writeText(orderId).then(() => {
      const btn = document.getElementById('copyOrderIdBtn');
      if (btn) {
        const originalHTML = btn.innerHTML;
        btn.innerHTML = `<i data-lucide="check" class="w-4 h-4"></i> Copied!`;
        if (window.lucide) lucide.createIcons();
        setTimeout(() => {
          btn.innerHTML = originalHTML;
          if (window.lucide) lucide.createIcons();
        }, 2000);
      }
    }).catch(err => {
      console.error('Failed to copy text: ', err);
    });
  }
});

// Step Navigation
const steps = document.querySelectorAll('.step-panel');
const progressSteps = document.querySelectorAll('.progress-step');
let maxReachedStep = 1; // Track furthest step user has reached

window.goToStep = (stepNumber) => {
  // Clamp stepNumber between 1 and 4
  stepNumber = Math.max(1, Math.min(4, stepNumber));

  // Update maxReachedStep if moving forward
  if (stepNumber > maxReachedStep) {
    maxReachedStep = stepNumber;
  }

  // Show/hide step panels
  steps.forEach(s => s.classList.add('hidden'));
  const target = document.querySelector(`.step-panel[data-panel="${stepNumber}"]`);
  if (target) target.classList.remove('hidden');

  // Update progress line width
  const progressLine = document.getElementById('wizardProgressLine');
  if (progressLine) {
    const widthPercent = ((stepNumber - 1) / 3) * 100;
    progressLine.style.width = widthPercent + '%';
  }

  // Update each ring's state
  progressSteps.forEach(p => {
    const pStep = parseInt(p.dataset.step);
    const ringText = p.querySelector('.ring-text');
    const ringLabel = p.querySelector('.ring-label');

    // Remove all state classes first
    p.classList.remove(
      'border-[#84CC16]', 'bg-[#ecfccb]', 'bg-white', 'bg-[#f0f4f8]', 'text-navy',
      'border-slate-300', 'text-slate-400',
      'backdrop-blur-sm', 'ring-4', 'ring-[#84CC16]/25', 'scale-105',
      'font-extrabold', 'font-bold'
    );

    if (pStep <= maxReachedStep) {
      // COMPLETED: opaque soft lime background (#ecfccb) with lime border, dark green check icon
      p.classList.add('border-[#84CC16]', 'bg-[#ecfccb]', 'text-navy');
      p.style.cursor = 'pointer';
      if (ringText) ringText.innerHTML = '✓';
      if (ringLabel) {
        ringLabel.classList.remove('text-slate-400');
        ringLabel.classList.add('text-navy', 'font-bold');
      }
      p.setAttribute('aria-selected', 'false');
    } else if (pStep === stepNumber) {
      // CURRENT ACTIVE: opaque white background with lime border, subtle outer ring glow
      p.classList.add('border-[#84CC16]', 'bg-white', 'text-navy', 'ring-4', 'ring-[#84CC16]/25', 'scale-105');
      p.style.cursor = 'default';
      if (ringText) ringText.innerHTML = pStep.toString().padStart(2, '0');
      if (ringLabel) {
        ringLabel.classList.remove('text-slate-400');
        ringLabel.classList.add('text-navy', 'font-extrabold');
      }
      p.setAttribute('aria-selected', 'true');
    } else {
      // UPCOMING: opaque page background (#f0f4f8) with slate border so grey line never cuts through numbers
      p.classList.add('border-slate-300', 'bg-[#f0f4f8]', 'text-slate-400');
      p.style.cursor = 'default';
      if (ringText) ringText.innerHTML = pStep.toString().padStart(2, '0');
      if (ringLabel) {
        ringLabel.classList.remove('text-navy', 'font-bold', 'font-extrabold');
        ringLabel.classList.add('text-slate-400');
      }
      p.setAttribute('aria-selected', 'false');
    }
  });

  // Update step counter
  const stepCounter = document.getElementById('stepCounter');
  if (stepCounter) stepCounter.innerText = `Step ${stepNumber} of 4`;

  // Scroll to top of wizard on step change (optional, smooth)
  const orderSection = document.getElementById('order');
  if (orderSection) {
    orderSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

// Add click handlers for completed rings to jump back
progressSteps.forEach(p => {
  p.addEventListener('click', () => {
    const pStep = parseInt(p.dataset.step);
    // Only allow clicking completed steps (pStep < maxReachedStep)
    if (pStep < maxReachedStep) {
      window.goToStep(pStep);
    }
  });
});

// ---- Step 3 Validation ----
function validateDeliveryStep() {
  const nameEl = document.getElementById('customerName');
  const phoneEl = document.getElementById('customerPhone');
  const addressEl = document.getElementById('address');
  const toStep4Btn = document.getElementById('toStep4');

  if (!nameEl || !phoneEl || !addressEl || !toStep4Btn) return false;

  const nameOk = nameEl.value.trim().length > 0;
  const phoneDigits = phoneEl.value.replace(/[\s-]/g, '');
  const phoneOk = /^01[3-9]\d{8}$/.test(phoneDigits);
  const addressOk = addressEl.value.trim().length > 0;

  const allValid = nameOk && phoneOk && addressOk;

  if (allValid) {
    toStep4Btn.disabled = false;
    toStep4Btn.classList.remove('bg-slate-300', 'text-slate-500', 'cursor-not-allowed');
    toStep4Btn.classList.add(
      'bg-gradient-to-r',
      'from-[#65a30d]',
      'to-[#84CC16]',
      'text-white',
      'shadow-[0_8px_20px_rgba(101,163,13,0.28)]',
      'hover:from-[#4d7c0f]',
      'hover:to-[#65a30d]',
      'hover:-translate-y-0.5',
      'transition-all'
    );
  } else {
    toStep4Btn.disabled = true;
    toStep4Btn.classList.remove(
      'bg-gradient-to-r',
      'from-[#65a30d]',
      'to-[#84CC16]',
      'text-white',
      'shadow-[0_8px_20px_rgba(101,163,13,0.28)]',
      'hover:from-[#4d7c0f]',
      'hover:to-[#65a30d]',
      'hover:-translate-y-0.5',
      'transition-all'
    );
    toStep4Btn.classList.add('bg-slate-300', 'text-slate-500', 'cursor-not-allowed');
  }
  return allValid;
}

// Attach real-time validation listeners
['customerName', 'customerPhone', 'address'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('input', validateDeliveryStep);
    el.addEventListener('change', validateDeliveryStep);
  }
});

// Run once on load
validateDeliveryStep();

// Also re-validate when entering Step 3
const originalGoToStep = window.goToStep;
window.goToStep = (stepNumber) => {
  if (stepNumber === 4 && !validateDeliveryStep()) {
    return; // Block navigation to Step 4
  }
  return originalGoToStep(stepNumber);
};

if (toStep2Btn) toStep2Btn.addEventListener('click', () => goToStep(2));

document.querySelectorAll('.next-btn').forEach(btn => {
  btn.addEventListener('click', async (e) => {
    const currentPanel = e.target.closest('.step-panel').dataset.panel;
    if (currentPanel === '2' || currentPanel === '3') {
      try {
        if (currentPanel === '2') await calculatePrice();
        if (currentPanel === '3') {
          if (!calculatedOrder) await calculatePrice();
          renderReview(calculatedOrder);
        }
      } catch (err) {
        if (orderError) {
          orderError.innerText = err.message;
          orderError.classList.remove('hidden');
        }
        return;
      }
    }
    // Guard: prevent going to Step 4 if Step 3 invalid
    if (currentPanel === '3' && !validateDeliveryStep()) {
      return;
    }
    goToStep(parseInt(currentPanel) + 1);
  });
});

document.querySelectorAll('.back-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    const currentPanel = e.target.closest('.step-panel').dataset.panel;
    goToStep(parseInt(currentPanel) - 1);
  });
});

// Form Submission Logic
if (orderForm) {
  orderForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (orderError) orderError.classList.add('hidden');

    if (uploadedFiles.length === 0) {
      if (orderError) {
        orderError.innerText = 'Please upload at least one PDF file.';
        orderError.classList.remove('hidden');
      }
      goToStep(1);
      return;
    }

    // Check page limit before submission
    const totalPages = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 0), 0);
    if (totalPages > MAX_AUTOMATED_PAGES) {
      if (orderError) {
        orderError.innerText = `১০,০০০ পেজের বেশি অর্ডার ব্লক করা হয়েছে। অনুগ্রহ করে বিশেষায়িত হেল্পলাইন (WhatsApp: 01839802001)-এ যোগাযোগ করুন।`;
        orderError.classList.remove('hidden');
      }
      if (orderForm) orderForm.classList.add('hidden');
      return;
    }

    const submitBtn = document.getElementById('submitOrder');
    if (submitBtn) submitBtn.disabled = true;

    if (!calculatedOrder) {
      try {
        await calculatePrice();
      } catch (err) {
        if (orderError) {
          orderError.innerText = err.message;
          orderError.classList.remove('hidden');
        }
        if (submitBtn) submitBtn.disabled = false;
        return;
      }
    }
    // Ensure we have a valid server session_id (not a local- fallback)
    if (!calculatedOrder.session_id || String(calculatedOrder.session_id).startsWith('local-')) {
      if (orderError) {
        orderError.innerText = 'Price calculation failed. Please fix any errors and try again.';
        orderError.classList.remove('hidden');
      }
      if (submitBtn) submitBtn.disabled = false;
      return;
    }
    const formData = new FormData();
    formData.append('session_id', calculatedOrder.session_id);
    formData.append('customer_name', document.getElementById('customerName').value);
    formData.append('customer_phone', document.getElementById('customerPhone').value);
    formData.append('address', document.getElementById('address').value);
    formData.append('area', document.getElementById('area').value);
    formData.append('delivery_option', document.getElementById('deliveryOption').value);
    formData.append('instructions', document.getElementById('instructions').value);
    formData.append('payment_app', document.getElementById('paymentApp').value);
    formData.append('trx_id', document.getElementById('trxId').value);
    formData.append('payment_mobile', document.getElementById('paymentMobile').value);
    formData.append('amount', calculatedOrder.grand_total);

    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Server error: ${response.status} ${response.statusText} - ${errorText}`);
      }

      const data = await response.json();

      if (response.ok && data.status === 'success') {
        orderForm.classList.add('hidden');

        // Show confirmation view with Order ID, Copy button, and Split Payment summary
        showOrderConfirmation(data.order_id, calculatedOrder, document.getElementById('customerName').value, data.message);
      } else {
        throw new Error(data.detail || 'Failed to submit order');
      }
    } catch (err) {
      if (orderError) {
        orderError.innerText = err.message || 'Error submitting order. Please try again.';
        orderError.classList.remove('hidden');
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

// Order statuses matching main.py (new 5-stage system)
const ORDER_STATUSES = [
  'RECEIVED',
  'CONFIRMED',
  'PRINTING_BINDING',
  'PICKED_UP',
  'DELIVERED',
  // Legacy statuses for backward compatibility
  'PENDING/VERIFICATION',
  'SUCCESS',
  'REJECTED',
  'Printing in Progress',
  'Binding & Finishing',
  'Ready for Pickup',
  'Delivered',
];

// Normalize status for progress bar (handle both server and admin statuses)
// Returns 1-based index: 1=Received, 2=Confirmed, 3=Printing & Binding, 4=Picked Up, 5=Delivered
function getProgressStatusIndex(status) {
  if (!status) return 1;
  const s = String(status).trim().toLowerCase();
  const mapping = {
    // New statuses
    'received': 1,
    'confirmed': 2,
    'printing_binding': 3,
    'picked_up': 4,
    'delivered': 5,
    // Legacy statuses (backward compatibility)
    'pending/verification': 1,
    'success': 2,
    'rejected': 2,
    'printing in progress': 3,
    'printing & binding': 3,
    'confirmed': 2,
    'binding & finishing': 3,
    'ready for pickup': 4,
    'out for delivery': 4,
    'delivered': 5,
  };
  return mapping[s] ?? 1;
}

const trackForm = document.getElementById('trackForm');
if (trackForm) {
  trackForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const resultDiv = document.getElementById('trackResult');
    const trackIdInput = document.getElementById('trackId');
    try {
      const response = await fetch(`/api/track/${encodeURIComponent(trackIdInput.value)}`);
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Server error: ${response.status} ${response.statusText} - ${errorText}`);
      }
      const data = await response.json();

      // Clear previous content before rendering new card
      resultDiv.innerHTML = '';
      resultDiv.classList.remove('hidden');

      // Display order card with 5-step progress bar
      renderOrderCard(resultDiv, data);
    } catch (err) {
      resultDiv.innerText = err.message;
      resultDiv.classList.remove('hidden');
    }
  });
}

// Wire up Track My Order button on confirmation card
const trackOrderBtn = document.getElementById('trackOrderBtn');
if (trackOrderBtn) {
  trackOrderBtn.addEventListener('click', () => {
    const orderId = document.getElementById('orderDisplayId')?.innerText?.trim();
    if (orderId && orderId !== '—') {
      const trackIdInput = document.getElementById('trackId');
      const trackFormEl = document.getElementById('trackForm');
      if (trackIdInput && trackFormEl) {
        trackIdInput.value = orderId;
        // Smooth scroll to track section
        const trackSection = document.getElementById('track');
        if (trackSection) {
          trackSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        // Trigger tracking
        trackFormEl.dispatchEvent(new Event('submit'));
      }
    }
  });
}

function renderProgressStep(stepNum, stepName, shortName, isActive = false, isCompleted = false) {
  if (isCompleted) {
    return `<div class="flex flex-col items-center gap-1.5 min-w-0">
      <div class="relative w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-sm shadow-sm">
        <i data-lucide="check" class="h-5 w-5"></i>
      </div>
      <span class="text-[10px] sm:text-xs font-semibold text-slate-700 text-center whitespace-nowrap leading-tight">${shortName}</span>
    </div>`;
  }
  if (isActive) {
    return `<div class="flex flex-col items-center gap-1.5 min-w-0">
      <div class="relative w-10 h-10 rounded-full bg-royalBlue text-white flex items-center justify-center font-bold text-sm ring-4 ring-blue-200 shadow-sm">
        <span class="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 animate-ping"></span>
        <span class="text-lg">${stepNum}</span>
      </div>
      <span class="text-[10px] sm:text-xs font-extrabold text-royalBlue text-center whitespace-nowrap leading-tight">${shortName}</span>
    </div>`;
  }
  return `<div class="flex flex-col items-center gap-1.5 min-w-0">
    <div class="w-10 h-10 rounded-full border-2 border-slate-300 bg-white flex items-center justify-center font-bold text-slate-400">
      <span class="text-sm">${stepNum}</span>
    </div>
    <span class="text-[10px] sm:text-xs font-medium text-slate-400 text-center whitespace-nowrap leading-tight">${shortName}</span>
  </div>`;
}

function renderOrderCard(container, order) {
  const statusIndex = getProgressStatusIndex(order.status_code || 'RECEIVED');
  const isLastStep = statusIndex === 5;

  // Status labels for display
  const STATUS_LABELS = {
    'RECEIVED': 'Received',
    'CONFIRMED': 'Verified',
    'PRINTING_BINDING': 'Print & Bind',
    'PICKED_UP': 'Pickup',
    'DELIVERED': 'Delivered',
    // Legacy
    'PENDING/VERIFICATION': 'Received',
    'SUCCESS': 'Verified',
    'REJECTED': 'Cancelled',
    'Printing in Progress': 'Printing',
    'Binding & Finishing': 'Printing',
    'Ready for Pickup': 'Pickup',
    'Delivered': 'Delivered',
  };
  const statusLabel = STATUS_LABELS[order.status_code || 'RECEIVED'] || 'Received';

  // 5-stage steps with ultra-short English labels for mobile stepper
  const steps = [
    { name: 'Received', short: 'Received' },
    { name: 'Confirmed', short: 'Verified' },
    { name: 'Printing & Binding', short: 'Print & Bind' },
    { name: 'Picked Up', short: 'Pickup' },
    { name: 'Delivered', short: 'Delivered' }
  ];

  const progressHtml = steps.map((step, idx) => {
    const isActive = idx + 1 === statusIndex;
    const isCompleted = idx + 1 < statusIndex;
    return renderProgressStep(idx + 1, step.name, step.short, isActive, isCompleted);
  }).join('');

  const details = order.details || {};
  const paymentMethod = order.payment_method || order.payment_app || 'N/A';

  // Fix Print Type display
  const colorType = details.color_type || details.print_type || 'bw';
  const printSide = details.print_side || 'single';
  const printMode = colorType === 'color' ? 'Color' : 'Black & White';
  const sideMode = printSide === 'double' ? 'Double-sided' : 'Single-sided';
  const printTypeDisplay = `${printMode} · ${sideMode}`;

  // Fix Delivery Label
  const deliveryMethod = order.delivery_method || order.delivery_option || 'dhaka';
  const deliveryLabel = deliveryMethod === 'pickup' ? 'Pickup from Nilkhet (Free)'
    : deliveryMethod === 'dhaka' ? 'Inside Dhaka (৳69 COD)'
    : deliveryMethod === 'outside_dhaka' ? 'Outside Dhaka (৳149 COD)'
    : deliveryMethod;

  // Helper text for each status
  const STATUS_HELPER_TEXT = {
    1: 'আপনার অর্ডার গ্রহণ করা হয়েছে। এখন পেমেন্ট ভেরিফিকেশনের জন্য অপেক্ষা করুন।',
    2: 'পেমেন্ট ভেরিফাই হয়েছে। শীঘ্রই প্রিন্টিং শুরু হবে।',
    3: 'আপনার ডকুমেন্ট প্রিন্ট ও বাইন্ডিং হচ্ছে।',
    4: 'ডেলিভারি ম্যান আপনার অর্ডার পিক আপ করেছে। শীঘ্রই ডেলিভার হবে।',
    5: 'অর্ডার গ্রাহকের হাতে ডেলিভার্ড হয়েছে। ধন্যবাদ!',
  };
  const helperText = STATUS_HELPER_TEXT[statusIndex] || '';

  const card = document.createElement('div');
  card.className = 'rounded-2xl border border-slate-200 bg-white p-6 shadow-sm';
  card.innerHTML = `
    <div class="mb-6">
      <div class="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <span class="inline-flex items-center gap-2 rounded-full bg-navy p-1.5 text-xs font-bold text-white">
          <i data-lucide="truck" class="h-3 w-3"></i> ${order.order_id}
        </span>
        <span class="inline-flex items-center gap-1.5 rounded-full bg-royalBlue/10 px-3 py-1 text-xs font-extrabold text-royalBlue whitespace-nowrap">${statusLabel}</span>
        <button type="button" class="copy-order-id inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-navy hover:bg-slate-50 transition" data-order-id="${order.order_id}">
          <i data-lucide="copy" class="h-3 w-3"></i> Copy
        </button>
      </div>
      <p class="text-sm text-slate-500">Order ID: <span class="font-mono text-navy font-bold">${order.order_id}</span></p>
      <p class="text-sm text-slate-500 mt-1">Submitted: ${order.timestamp || 'N/A'}</p>
    </div>

    <div class="mb-6">
      <h3 class="text-lg font-extrabold text-navy mb-3">Order Details</h3>
      <div class="grid grid-cols-2 gap-4 text-sm text-slate-600">
        <div><strong>Customer:</strong> ${order.customer_name || 'N/A'}</div>
        <div><strong>Phone:</strong> ${order.phone || 'N/A'}</div>
        <div><strong>Print Type:</strong> ${printTypeDisplay}</div>
        <div><strong>Pages:</strong> ${order.page_count || 'N/A'} × ${details.copies || 1}</div>
        <div><strong>Binding:</strong> ${details.binding || 'pinning'}</div>
        <div><strong>Delivery:</strong> ${deliveryLabel}</div>
        <div><strong>Payment:</strong> ${paymentMethod.toUpperCase()}</div>
        <div>${order.trx_id ? `<strong>TrxID:</strong> ${order.trx_id}` : ''}</div>
        <div><strong>Total:</strong> ৳ ${Number(order.total_amount || order.amount || 0).toFixed(2)}</div>
        <div><strong>Address:</strong> ${order.delivery_address || 'N/A'}</div>
      </div>
    </div>

    <div class="mb-6">
      <h3 class="text-lg font-extrabold text-navy mb-4">Order Progress</h3>
      <div class="relative">
        <!-- Connecting track bar -->
        <div class="absolute top-5 left-5 right-5 h-1 bg-slate-200 rounded-full overflow-hidden" aria-hidden="true">
          <div class="h-full bg-emerald-500 transition-all duration-500" style="width: ${((statusIndex - 1) / 4) * 100}%"></div>
        </div>
        <!-- Step nodes -->
        <div class="relative grid grid-cols-5 gap-0 md:gap-x-2" style="min-width: 0;">
          ${progressHtml}
        </div>
      </div>
      ${helperText ? `<p class="mt-4 text-center text-sm text-slate-600 font-medium bg-slate-50 rounded-xl px-4 py-3">${helperText}</p>` : ''}
      ${isLastStep ? `<p class="mt-3 text-center text-sm text-emerald-600 font-semibold">অর্ডার গ্রাহকের হাতে ডেলিভার্ড হয়েছে</p>` : ''}
    </div>

    ${order.trx_id ? `
    <div class="mt-6 p-4 bg-slate-50 rounded-xl border border-slate-200">
      <h4 class="text-sm font-bold text-navy mb-2">Payment Verification</h4>
      <p class="text-sm text-slate-600">Transaction ID: <span class="font-mono text-navy">${order.trx_id}</span></p>
      <p class="text-sm text-slate-600">Status: ${statusLabel}</p>
    </div>
    ` : ''}
  `;
  container.appendChild(card);
  if (window.lucide) lucide.createIcons();

  // Add copy functionality
  const copyBtn = card.querySelector('.copy-order-id');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(order.order_id).then(() => {
        const originalHTML = copyBtn.innerHTML;
        copyBtn.innerHTML = `<i data-lucide="check" class="h-3 w-3"></i> Copied!`;
        if (window.lucide) lucide.createIcons();
        setTimeout(() => {
          copyBtn.innerHTML = originalHTML;
          if (window.lucide) lucide.createIcons();
        }, 2000);
      });
    });
  }
}

function renderTrackResult(orderId, statusLabel) {
  const resultDiv = document.getElementById('trackResult');
  resultDiv.innerHTML = `<strong>${orderId}</strong><span class="ml-3">${statusLabel}</span>`;
  resultDiv.classList.remove('hidden');
}

const copyMerchantNumBtn = document.getElementById('copyMerchantNumBtn');
if (copyMerchantNumBtn) {
  copyMerchantNumBtn.addEventListener('click', copyMerchantNumber);
}

const downloadQrBtn = document.getElementById('downloadQrBtn');
if (downloadQrBtn) {
  downloadQrBtn.addEventListener('click', downloadQrCode);
}

// Copy Payment Number Logic (legacy - kept for compatibility)
const copyNumBtn = document.getElementById('copyNumBtn');
if (copyNumBtn) {
  copyNumBtn.addEventListener('click', () => {
    const numText = document.getElementById('paymentNum').innerText.trim();
    navigator.clipboard.writeText(numText).then(() => {
      const originalHTML = copyNumBtn.innerHTML;
      copyNumBtn.innerHTML = `<i data-lucide="check" class="w-3.5 h-3.5"></i> Copied!`;
      if (window.lucide) lucide.createIcons();
      setTimeout(() => {
        copyNumBtn.innerHTML = originalHTML;
        if (window.lucide) lucide.createIcons();
      }, 2000);
    }).catch(err => {
      console.error('Failed to copy text: ', err);
    });
  });
}

// Order confirmation view
function showOrderConfirmation(orderId, orderData, customerName, serverMessage) {
  // Unhide receipt sections and scroll to them
  const receipt = document.getElementById('receipt');
  if (receipt) receipt.classList.remove('hidden');
  const receiptSection = document.getElementById('receiptSection');
  if (receiptSection) receiptSection.classList.remove('hidden');
  if (receipt) receipt.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Hide Live Bill / invoice breakdown on confirmation screen
  const liveBill = document.getElementById('receiptLiveBill');
  if (liveBill) liveBill.classList.add('hidden');

  // Mark all steps 1-4 as completed in the progress stepper
  // when order confirmation is shown, so Step 4 (Pay & Confirm) shows checkmark ✓
  maxReachedStep = 5;

  // Update progress line and stepper to reflect completed state
  window.goToStep(4);

  // Set confirmation message
  const receiptMessage = document.getElementById('receiptMessage');
  if (receiptMessage) {
    receiptMessage.innerText = serverMessage || 'ধন্যবাদ! আপনার অর্ডারটি সফলভাবে সাবমিট হয়েছে।';
  }

  // Populate Order ID in both places
  const orderDisplayId = document.getElementById('orderDisplayId');
  if (orderDisplayId) orderDisplayId.innerText = orderId;
  const receiptOrderId = document.getElementById('receiptOrderId');
  if (receiptOrderId) receiptOrderId.innerText = orderId;

  // Helper to format money
  const fmt = (val) => `৳ ${Number(val || 0).toFixed(2)}`;

  // Build full Live Bill / Invoice Breakdown for #receiptLiveBill
  const files = (orderData.files && Array.isArray(orderData.files) && orderData.files.length > 0)
    ? orderData.files
    : (window.uploadedFiles || []).map(f => ({ file_name: f.name, page_count: f.page_count }));

  const filesHtml = files.map(f => {
    const name = String(f.file_name || '').replace(/[&<>"']/g, s => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[s]));
    const pages = f.page_count !== undefined ? f.page_count : '?';
    return `<div class="flex items-center gap-2 text-sm"><span class="text-slate-400">•</span><span class="text-slate-700 font-medium">${name}</span><span class="text-slate-400">(${pages} pages)</span></div>`;
  }).join('');

  const printMode = orderData.color_type === 'color' ? 'Color' : 'Black & White';
  const printSide = orderData.print_side === 'double' ? 'Double-sided' : 'Single-sided';
  const bindingLabel = document.getElementById('binding')?.selectedOptions[0]?.textContent || orderData.binding || '-';
  const deliveryLabel = orderData.delivery_option === 'dhaka' ? 'Inside Dhaka (৳69 COD)'
    : orderData.delivery_option === 'outside_dhaka' ? 'Outside Dhaka (৳149 COD)'
    : 'Pickup';
  const paymentAppLabel = (orderData.payment_app || '-').toUpperCase();
  const trxIdLabel = orderData.trx_id || '-';
  const advance = Number(orderData.advance_payable || (Number(orderData.print_cost) + Number(orderData.binding_cost)));
  const deliveryCost = Number(orderData.delivery_cost || 0);
  const grandTotal = Number(orderData.grand_total || 0);

  const liveBillContainer = document.getElementById('receiptLiveBill');
  if (liveBillContainer) {
    liveBillContainer.innerHTML = `
      <div class="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 class="mb-4 text-lg font-extrabold text-navy flex items-center gap-2"><i data-lucide="receipt" class="h-5 w-5 text-royalBlue"></i> Full Invoice Breakdown</h3>
        <div class="space-y-3 text-sm">
          <div class="flex justify-between gap-4"><span class="text-slate-600">Uploaded Files</span><strong class="text-navy">${files.length}</strong></div>
          <div class="ml-4 space-y-1">${filesHtml}</div>
          <div class="flex justify-between gap-4 border-t border-slate-100 pt-2"><span class="text-slate-600">Total Pages</span><strong class="text-navy">${orderData.page_count || 0} pages</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Copies</span><strong class="text-navy">${orderData.copies || 1}</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Paper Size</span><strong class="text-navy">${orderData.paper_size || 'A4'}</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Paper Weight</span><strong class="text-navy">${orderData.gsm || '80'} GSM</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Print Mode</span><strong class="text-navy">${printMode}</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Print Side</span><strong class="text-navy">${printSide}</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Binding</span><strong class="text-navy">${bindingLabel}</strong></div>
          <div class="flex justify-between gap-4"><span class="text-slate-600">Delivery</span><strong class="text-navy">${deliveryLabel}</strong></div>
          <div class="flex justify-between gap-4 text-base text-navy font-bold border-t border-slate-200 pt-3"><span>Advance Paid (Print + Binding)</span><strong>${fmt(advance)}</strong></div>
          <div class="flex justify-between gap-4 text-sm text-slate-600"><span>COD Delivery Charge (Pay on Delivery)</span><strong>${fmt(deliveryCost)}</strong></div>
          <div class="flex justify-between gap-4 text-lg text-gold font-black border-t border-slate-200 pt-2"><span>Grand Total</span><strong>${fmt(grandTotal)}</strong></div>
        </div>
      </div>`;
  }

  // Populate Split Payment summary cards
  const advancePaidEl = document.getElementById('orderAdvancePaid');
  if (advancePaidEl) advancePaidEl.innerText = fmt(advance);

  const codChargeEl = document.getElementById('orderCODCharge');
  if (codChargeEl) codChargeEl.innerText = fmt(deliveryCost);

  // Payment App & TrxID DOM elements removed from on-screen receipt; values still passed to populatePrintableReceipt() for thermal slip.

  // Populate printable receipt immediately
  populatePrintableReceipt(orderId, orderData, customerName);

  // Re-initialize Lucide icons
  if (window.lucide) lucide.createIcons();
}

