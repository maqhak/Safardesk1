/**
 * Download Voucher as PDF — direct file download (no print dialog).
 * Renders the voucher print document (.fsv-root) to a canvas and saves it
 * as exactly one A4 page via jsPDF, the way the working download behaved.
 */
export async function downloadVoucherPDF(voucherNo: string): Promise<void> {
  const node = (document.querySelector('.fsv-root:not(.fsv-preview)') ||
    document.querySelector('.fsv-root')) as HTMLElement | null;
  if (!node) {
    window.print();
    return;
  }
  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ]);
    const canvas = await html2canvas(node, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 794,
      onclone: (doc) => {
        const el = doc.querySelector('.fsv-root:not(.fsv-preview)') as HTMLElement | null;
        if (el) {
          el.style.position = 'static';
          el.style.left = 'auto';
          el.style.margin = '0';
          el.style.width = '210mm';
        }
      },
    });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = 210;
    const pageH = 297;
    const imgW = pageW;
    const imgH = Math.min(pageH, (canvas.height * pageW) / canvas.width);
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, imgW, imgH);
    pdf.save(`${voucherNo} voucher PDF.pdf`);
  } catch {
    // Canvas capture failed (e.g. tainted image) — fall back to print dialog.
    window.print();
  }
}
