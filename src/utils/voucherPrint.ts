/**
 * Download Voucher as PDF — direct file download (no print dialog).
 * Renders the voucher print document (.fsv-root) with html-to-image
 * (html2canvas fails on Tailwind v4 oklch colors) and saves it stretched
 * over exactly one full A4 page via jsPDF.
 */
export async function downloadVoucherPDF(voucherNo: string): Promise<void> {
  const node = (document.querySelector('.fsv-root:not(.fsv-preview)') ||
    document.querySelector('.fsv-root')) as HTMLElement | null;
  if (!node) {
    window.print();
    return;
  }
  // Clone into a visible-position offscreen stage so capture alignment is
  // exact (the live node sits at left:-12000px for print).
  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;background:#fff;z-index:-1;';
  const clone = node.cloneNode(true) as HTMLElement;
  clone.style.position = 'static';
  clone.style.left = 'auto';
  clone.style.margin = '0 auto';
  clone.style.width = '210mm';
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
    pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297);
    pdf.save(`${voucherNo} voucher PDF.pdf`);
  } catch (err) {
    console.error('Voucher PDF download failed:', err);
    window.print();
  } finally {
    stage.remove();
  }
}
