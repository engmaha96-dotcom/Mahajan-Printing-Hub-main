// pdf.js v3 is loaded as UMD from index.html <script> tag, available as window.pdfjsLib
// Classic UMD pdf.js v3 — configure worker only if available
if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

const MAX_FILES = 10;
const MAX_TOTAL_FILE_BYTES = 200 * 1024 * 1024;

// Exact per-page printing rates (BDT) from the DESIGN.md pricing table
// Format: [bw_single, bw_double, color_single, color_double]
const PRINT_RATES = {
  A4: {
    '65': [1.20, 1.40, 1.50, 1.70],
    '70': [1.30, 1.50, 1.60, 1.80],
    '80': [1.40, 1.60, 1.80, 2.00],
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

const DUPLICATE_FILE_MESSAGE = 'একই nome একাধিক ফাইল আপলোড করা যাবে না।';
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
  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    return pdfDoc.numPages;
  } catch (err) {
    console.error('Error reading PDF pages:', err);
    return 1; // Fallback: default to 1 page so file still displays
  }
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

  // Enforce max files limit
  if (selectedFiles.length > MAX_FILES) {
    showFileLimitModal('একসাথে ১০টার বেশি ফাইল আপলোড করা যাবে না।');
    return;
  }

  // Enforce max total size (200 MB)
  const totalBytes = selectedFiles.reduce((sum, f) => sum + f.size, 0);
  if (totalBytes > MAX_TOTAL_FILE_BYTES) {
    showFileLimitModal('২০০ MB এর বেশি ফাইল আপলোড করা যাবে না।');
    return;
  }

  // Immediately add valid files to the array and render — show "Reading pages..." right away
  const nowAdded = [];
  for (const file of selectedFiles) {
    file.page_count = undefined; // will be filled in after pdf.js reads it
    uploadedFiles.push(file);
    nowAdded.push(file);
  }

  // Render file cards immediately so user sees something right away
  renderFileList();

  // Now read page counts from pdf.js in parallel (don't block the UI)
  for (const file of nowAdded) {
    try {
      file.page_count = await getPdfPageCount(file);
    } catch (err) {
      // If pdf.js fails (encrypted, corrupted, etc.), default to 1 page
      file.page_count = 1;
      console.error('PDF page count failed, defaulting to 1:', err);
    }
  }

  calculatedOrder = null;

  renderFileList();
  calculateTotalPagesAndBillLocally();
  if (uploadedFiles.length > 0) {
    // Trigger Live Bill recalculation with current options
    const currentPages = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 0), 0);
    updateBill(currentPages);
    if (uploadedFiles.length > 0) calculatePrice().catch(showCalculationError);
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
  if (totalPageNum) totalPageNum.innerText = totalPages;
  updateBill(totalPages);
}

function spiralBindingCost(pageCount) {
  if (pageCount <= 100) return 70;
  if (pageCount <= 200) return 100;
  return 180;
}

function currentBindingCost(pageCount, details) {
  const bindingVal = document.getElementById('binding').value;
  if (bindingVal === 'spiral') return spiralBindingCost(pageCount);
  if (bindingVal === 'hardcover') return 150;
  if (bindingVal === 'pvc') return 25;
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

  if (pages === 0) {
    if (billPages) billPages.innerText = '0 pages';
    if (billPrint) billPrint.innerText = '৳ 0.00';
    if (billBinding) billBinding.innerText = '৳ 0.00';
    if (billDelivery) billDelivery.innerText = '৳ 0.00';
    if (billAdvance) billAdvance.innerText = '৳ 0.00';
    if (billTotal) billTotal.innerText = '৳ 0.00';
    return;
  }

  const bindingCost = currentBindingCost(pages);
  const deliveryCost = getDeliveryCost();
  let printCost = 0;
  let advancePayable = 0;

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
    const paperSize = selectedValue('paper_size') || 'A4';
    const gsm = document.getElementById('gsm')?.value || '80';
    const colorType = selectedValue('color_type') || 'bw';
    const printSide = selectedValue('print_side') || 'single';
    const copies = parseInt(document.getElementById('copies')?.value) || 1;

    printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, pages, copies);
    const bindingCost = currentBindingCost(pages);
    advancePayable = printCost + bindingCost;
    billPrint.innerText = `৳ ${printCost.toFixed(2)}`;
    billBinding.innerText = `৳ ${bindingCost.toFixed(2)}`;
  }

  const grandTotal = advancePayable + deliveryCost;

  if (billPages) billPages.innerText = `${pages} pages`;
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

  const paperSize = selectedValue('paper_size') || 'A4';
  const gsm = document.getElementById('gsm')?.value || '80';
  const colorType = selectedValue('color_type') || 'bw';
  const printSide = selectedValue('print_side') || 'single';
  const copies = Math.max(1, Math.min(100, parseInt(document.getElementById('copies')?.value) || 1));
  const binding = document.getElementById('binding')?.value || 'pinning';
  const deliveryOption = document.getElementById('deliveryOption')?.value || 'pickup';

  const pageCount = uploadedFiles.reduce((sum, f) => sum + (f.page_count || 1), 0);
  const totalSheets = printSide === 'double' ? Math.ceil(pageCount / 2) : pageCount;

  const printCost = calculatePrintCost(paperSize, gsm, colorType, printSide, pageCount, copies);
  const bindingCost = currentBindingCost(pageCount) * copies;
  const deliveryCost = getDeliveryCost();
  const advancePayable = printCost + bindingCost;
  const grandTotal = advancePayable + deliveryCost;

  // Validate required fields match server-side ALLOWED_* sets
  const allowedSizes = ['A4', 'Legal', 'A3'];
  const allowedColorTypes = ['bw', 'color'];
  const allowedSides = ['single', 'double'];
  const allowedBindings = ['pinning', 'spiral', 'hardcover', 'pvc', 'none', 'staple'];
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

  updateBill(pageCount, calculatedOrder);
  return calculatedOrder;
}

function selectedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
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
    if (calculatedOrder) {
      const bindingCost = currentBindingCost(currentPages, calculatedOrder);
      const deliveryCost = getDeliveryCost();
      const advancePayable = Number(calculatedOrder.print_cost) + bindingCost;
      updateBill(currentPages, {
        ...calculatedOrder,
        binding_cost: bindingCost,
        delivery_cost: deliveryCost,
        advance_payable: advancePayable,
        grand_total: advancePayable + deliveryCost,
      });
    } else {
      updateBill(currentPages);
    }
    if (uploadedFiles.length > 0) calculatePrice().catch(showCalculationError);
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
  container.innerHTML = `
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Files</span><strong class="text-navy">${data.file_count}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Pages / Sheets</span><strong class="text-navy">${data.page_count} / ${data.total_sheets}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Copies</span><strong class="text-navy">${data.copies}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Paper Size</span><strong class="text-navy">${data.paper_size || '-'}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">GSM</span><strong class="text-navy">${data.gsm || '-'}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Color Type</span><strong class="text-navy">${data.color_type || '-'}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Print Side</span><strong class="text-navy">${data.print_side || '-'}</strong></div>
    <div class="flex justify-between gap-4 text-sm"><span class="text-slate-600">Binding</span><strong class="text-navy">${document.getElementById('binding').selectedOptions[0]?.textContent || '-'}</strong></div>
    <div class="flex justify-between gap-4 text-sm border-t border-slate-200 pt-2"><span class="text-slate-600">Delivery</span><strong class="text-navy">${data.delivery_option === 'dhaka' ? 'Inside Dhaka (৳69 COD)' : data.delivery_option === 'outside_dhaka' ? 'Outside Dhaka (৳149 COD)' : 'Pickup'}</strong></div>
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
  const submitBtn = document.getElementById('submitOrder');

  function validateConfirmButton() {
    const hasApp = paymentApp && paymentApp.value !== '';
    const hasTrxId = trxId && trxId.value.trim() !== '';
    const hasMobile = paymentMobile && paymentMobile.value.trim() !== '';

    if (submitBtn) {
      if (hasApp && hasTrxId && hasMobile) {
        submitBtn.disabled = false;
        submitBtn.classList.remove('bg-slate-300', 'text-slate-500', 'cursor-not-allowed');
        submitBtn.classList.add('bg-gold', 'text-white', 'hover:-translate-y-0.5', 'shadow-md');
      } else {
        submitBtn.disabled = true;
        submitBtn.classList.remove('bg-gold', 'text-white', 'hover:-translate-y-0.5', 'shadow-md');
        submitBtn.classList.add('bg-slate-300', 'text-slate-500', 'cursor-not-allowed');
      }
    }
  }

  if (paymentApp) paymentApp.addEventListener('change', validateConfirmButton);
  if (trxId) trxId.addEventListener('input', validateConfirmButton);
  if (paymentMobile) paymentMobile.addEventListener('input', validateConfirmButton);

  // Initial validation
  validateConfirmButton();
}

function downloadQrCode() {
  const qrImg = document.getElementById('merchantQrImg');
  if (qrImg && qrImg.src && !qrImg.src.includes('data:')) {
    const link = document.createElement('a');
    link.href = qrImg.src;
    link.download = 'bKash-Merchant-QR.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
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

const escapeReceiptHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#039;' }[character]));
function populatePrintableReceipt(orderId, data, customer) {
  const files = data.files || uploadedFiles.map((file) => ({ file_name: file.name, page_count: file.page_count || 0 }));
  document.getElementById('printReceiptOrderId').innerText = orderId;
  document.getElementById('printReceiptDate').innerText = new Date().toLocaleString();
  document.getElementById('printReceiptCustomer').innerText = customer;
  document.getElementById('printReceiptFiles').innerHTML = files.map((file) => `<span>${escapeReceiptHtml(file.file_name)} · ${file.page_count} pages</span>`).join('');
  document.getElementById('printReceiptBinding').innerText = document.getElementById('binding').selectedOptions[0].textContent;
  document.getElementById('printReceiptTrxId').innerText = document.getElementById('trxId').value || 'Cash on delivery';
  document.getElementById('printReceiptCosts').innerHTML = `
    <div class="flex justify-between gap-4"><span>Printing</span><strong>৳ ${Number(data.print_cost).toFixed(2)}</strong></div>
    <div class="flex justify-between gap-4"><span>Binding</span><strong>৳ ${Number(data.binding_cost).toFixed(2)}</strong></div>
    <div class="flex justify-between gap-4"><span>Delivery (COD)</span><strong>৳ ${Number(data.delivery_cost).toFixed(2)}</strong></div>
    <div class="flex justify-between gap-4 border-t pt-2 text-royalBlue"><span>Advance Paid</span><strong>৳ ${(Number(data.print_cost) + Number(data.binding_cost)).toFixed(2)}</strong></div>`;
  document.getElementById('printReceiptTotal').innerText = `৳ ${Number(data.grand_total).toFixed(2)}`;
  // Add Micl Logo and MiPh Logo for POS thermal receipt
  const logoContainer = document.querySelector('.flex.items-center.gap-4');
  if (logoContainer) {
    // Remove any existing logos first to ensure clean state
    const existingLogos = logoContainer.querySelectorAll('img');
    existingLogos.forEach(logo => logo.remove());

    // Add Micl Logo
    const miClLogo = document.createElement('img');
    miClLogo.src = 'images/Micl Logo.PNG';
    miClLogo.alt = 'MICL logo';
    miClLogo.className = 'h-16 w-16 object-contain';
    miClLogo.onerror = () => miClLogo.style.display = 'none';
    logoContainer.appendChild(miClLogo);

    // Add MiPh Logo
    const miPhLogo = document.createElement('img');
    miPhLogo.src = 'images/MiPh Logo.PNG';
    miPhLogo.alt = 'MiPh logo';
    miPhLogo.className = 'h-16 w-16 object-contain';
    miPhLogo.onerror = () => miPhLogo.style.display = 'none';
    logoContainer.appendChild(miPhLogo);
  }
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

window.goToStep = (stepNumber) => {
  steps.forEach(s => s.classList.add('hidden'));
  const target = document.querySelector(`.step-panel[data-panel="${stepNumber}"]`);
  if (target) target.classList.remove('hidden');

  progressSteps.forEach(p => {
    const pStep = parseInt(p.dataset.step);
    if (pStep <= stepNumber) {
      p.classList.add('bg-navy', 'text-white');
      p.classList.remove('bg-white', 'text-slate-400');
    } else {
      p.classList.remove('bg-navy', 'text-white');
      p.classList.add('bg-white', 'text-slate-400');
    }
  });

  const stepCounter = document.getElementById('stepCounter');
  if (stepCounter) stepCounter.innerText = `Step ${stepNumber} of 4`;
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
        showOrderConfirmation(data.order_id, calculatedOrder, document.getElementById('customerName').value);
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

// Order statuses matching main.py
const ORDER_STATUSES = [
  'PENDING/VERIFICATION',
  'SUCCESS',
  'REJECTED',
  'Printing in Progress',
  'Binding & Finishing',
  'Ready for Pickup',
  'Delivered',
];

// Normalize status for progress bar (handle both server and admin statuses)
function getProgressStatusIndex(status) {
  if (!status) return 0;
  const s = String(status).trim().toLowerCase();
  const mapping = {
    'pending/verification': 0,
    'success': 1,
    'rejected': 1,
    'printing in progress': 2,
    'printing & binding': 2,
    'confirmed': 1,
    'binding & finishing': 3,
    'ready for pickup': 4,
    'out for delivery': 3,
    'delivered': 5,
  };
  return mapping[s] ?? 0;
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

function renderProgressStep(stepNum, stepName, isActive = false, isCompleted = false) {
  const bgClass = isCompleted
    ? 'bg-gold text-navy'
    : isActive
    ? 'bg-royalBlue text-white'
    : 'bg-white text-slate-400';
  const textClass = isCompleted
    ? 'text-navy'
    : isActive
    ? 'text-white'
    : 'text-slate-400';
  return `<div class="flex flex-col items-center gap-1 rounded-full py-1.5 ${bgClass} text-[10px] font-bold ${textClass}">
            <span class="w-2 h-2 rounded-full bg-navy ${isCompleted ? 'bg-gold' : ''}"></span>
            <span class="text-xs">${stepNum}</span>
            <p class="text-[8px]">${stepName}</p>
          </div>`;
}

function renderOrderCard(container, order) {
  const statusIndex = getProgressStatusIndex(order.status_code || 'PENDING/VERIFICATION');
  const completedSteps = statusIndex >= 0 ? statusIndex + 1 : 0;
  const isLastStep = statusIndex === 5;

  const statusBadge = String(order.status_code || 'PENDING/VERIFICATION').replace(/\//g, ' ').replace(/\b\w/g, c => c.toUpperCase());

  const steps = [
    '1. Received',
    '2. Confirmed',
    '3. Printing & Binding',
    '4. Out for Delivery',
    '5. Delivered'
  ];

  const progressHtml = steps.map((step, idx) => {
    const isActive = idx === statusIndex;
    const isCompleted = idx < completedSteps;
    return renderProgressStep(idx + 1, step, isActive, isCompleted);
  }).join('');

  const details = order.details || {};
  const paymentMethod = order.payment_method || order.payment_app || 'N/A';

  const card = document.createElement('div');
  card.className = 'rounded-2xl border border-slate-200 bg-white p-6 shadow-sm';
  card.innerHTML = `
    <div class="mb-6">
      <div class="flex items-center gap-3 mb-3">
        <span class="inline-flex items-center gap-2 rounded-full bg-navy p-1.5 text-xs font-bold text-white">
          <i data-lucide="truck" class="h-3 w-3"></i> ${order.order_id}
        </span>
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
        <div><strong>Print Type:</strong> ${details.print_type || 'N/A'}</div>
        <div><strong>Pages:</strong> ${order.page_count || 'N/A'} × ${details.copies || 1}</div>
        <div><strong>Sides:</strong> ${details.print_side === 'double' ? 'Both sides' : 'Single-sided'}</div>
        <div><strong>Binding:</strong> ${details.binding || 'pinning'}</div>
        <div><strong>Delivery:</strong> ${order.delivery_method || 'dhaka'} (${order.delivery_method === 'outside_dhaka' ? 'Outside Dhaka (৳149 COD)' : 'Inside Dhaka (৳69 COD)'})</div>
        <div><strong>Payment:</strong> ${paymentMethod.toUpperCase()}</div>
        <div>${order.trx_id ? `<strong>TrxID:</strong> ${order.trx_id}` : ''}</div>
        <div><strong>Total:</strong> ৳ ${Number(order.total_amount || order.amount || 0).toFixed(2)}</div>
        <div><strong>Address:</strong> ${order.delivery_address || 'N/A'}</div>
      </div>
    </div>

    <div class="mb-6">
      <h3 class="text-lg font-extrabold text-navy mb-3">Order Progress</h3>
      <div class="space-y-1">${progressHtml}</div>
      ${isLastStep ? `<p class="mt-2 text-xs text-green-600 font-semibold">Order has been delivered</p>` : ''}
    </div>

    ${order.trx_id ? `
    <div class="mt-6 p-4 bg-slate-50 rounded-xl border border-slate-200">
      <h4 class="text-sm font-bold text-navy mb-2">Payment Verification</h4>
      <p class="text-sm text-slate-600">Transaction ID: <span class="font-mono text-navy">${order.trx_id}</span></p>
      <p class="text-sm text-slate-600">Status: ${order.status_label}</p>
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
function showOrderConfirmation(orderId, orderData, customerName) {
  // Populate order display ID
  const orderDisplayId = document.getElementById('orderDisplayId');
  if (orderDisplayId) orderDisplayId.innerText = orderId;

  // Populate advance paid
  const advancePaid = document.getElementById('orderAdvancePaid');
  if (advancePaid) {
    const advance = Number(orderData.advance_payable || (Number(orderData.print_cost) + Number(orderData.binding_cost)));
    advancePaid.innerText = `৳ ${advance.toFixed(2)}`;
  }

  // Populate COD delivery charge
  const codCharge = document.getElementById('orderCODCharge');
  if (codCharge) {
    const deliveryOption = document.getElementById('deliveryOption')?.value || 'dhaka';
    const deliveryCost = deliveryOption === 'outside_dhaka' ? 149 : deliveryOption === 'dhaka' ? 69 : 0;
    codCharge.innerText = `৳ ${deliveryCost.toFixed(2)}`;
  }

  // Hide the old receipt section (keep '#receipt' hidden by default, '#receiptSection' shows confirmation)
  const oldReceipt = document.getElementById('receipt');
  if (oldReceipt) {
    oldReceipt.classList.add('hidden');
  }

  // Remove "Scan placeholder for order status" text if present
  const scanPlaceholder = document.querySelector('.scan-placeholder');
  if (scanPlaceholder) {
    scanPlaceholder.remove();
  }

  // COMPLETELY REMOVE "Place Another Order" button from this screen
  const placeAnotherOrder = document.getElementById('placeAnotherOrder');
  if (placeAnotherOrder) {
    placeAnotherOrder.remove();
  }

  // Ensure only the primary Track My Order button is visible; hide any other navigation
  const trackBtn = document.getElementById('trackOrderBtn');
  if (trackBtn) {
    trackBtn.classList.remove('hidden');
    // Remove any "Place Another Order" text or buttons that might appear
    const placeAnotherBtn = document.querySelector('#placeAnotherOrder');
    if (placeAnotherBtn) placeAnotherBtn.remove();
  }

  // Populate Split Payment summary
  const advancePaidEl = document.getElementById('orderAdvancePaid');
  if (advancePaidEl) {
    const advance = Number(orderData.advance_payable || (Number(orderData.print_cost) + Number(orderData.binding_cost)));
    advancePaidEl.innerText = `৳ ${advance.toFixed(2)}`;
  }

  const codChargeEl = document.getElementById('orderCODCharge');
  if (codChargeEl) {
    const deliveryOption = document.getElementById('deliveryOption')?.value || 'dhaka';
    const deliveryCost = deliveryOption === 'outside_dhaka' ? 149 : deliveryOption === 'dhaka' ? 69 : 0;
    codChargeEl.innerText = `৳ ${deliveryCost.toFixed(2)}`;
  }

  // Populate payment app and TrxID in the confirmation area
  const paymentAppEl = document.getElementById('orderPaymentApp');
  if (paymentAppEl && orderData.payment_app) {
    paymentAppEl.innerText = orderData.payment_app;
  }

  const trxIdEl = document.getElementById('orderTrxId');
  if (trxIdEl) {
    trxIdEl.innerText = orderData.trx_id || 'Cash on delivery';
  }
}

