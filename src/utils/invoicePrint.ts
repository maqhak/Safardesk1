/**
 * Download Invoice as PDF — direct file download (no print dialog).
 * Same mechanism as voucher download: html-to-image capture of the
 * branded A4 document (.inv-root) saved via jsPDF over one A4 page.
 */
export async function downloadInvoicePDF(invoiceNo: string): Promise<void> {
  const node = (document.querySelector('.inv-root:not(.inv-preview)') ||
    document.querySelector('.inv-root')) as HTMLElement | null;
  if (!node) {
    window.print();
    return;
  }
  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;background:#fff;z-index:-1;';
  const clone = node.cloneNode(true) as HTMLElement;
  clone.style.position = 'static';
  clone.style.left = 'auto';
  clone.style.margin = '0 auto';
  clone.style.width = '210mm';
  clone.style.boxSizing = 'border-box';
  stage.appendChild(clone);
  document.body.appendChild(stage);
  try {
    const [{ toJpeg }, { jsPDF }] = await Promise.all([
      import('html-to-image'),
      import('jspdf'),
    ]);
    const dataUrl = await toJpeg(clone, {
      quality: 0.92,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      cacheBust: true,
    });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    // Preserve aspect ratio (no stretched look): fit width, centre vertically
    // when the invoice is shorter than a full page.
    const img = new Image();
    await new Promise<void>((resolve) => { img.onload = () => resolve(); img.src = dataUrl; });
    const h = Math.min(297, (210 * img.naturalHeight) / img.naturalWidth);
    pdf.addImage(dataUrl, 'JPEG', 0, (297 - h) / 2, 210, h);
    pdf.save(`Invoice-${invoiceNo}.pdf`);
  } catch (err) {
    console.error('Invoice PDF download failed:', err);
    window.print();
  } finally {
    stage.remove();
  }
}
