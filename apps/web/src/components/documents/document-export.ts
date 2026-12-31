export async function downloadPdf(dataUrl: string, name: string) {
  const { PDFDocument, PageSizes } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const page = pdf.addPage(PageSizes.A4);
  const image = await pdf.embedPng(dataUrl);
  const { width, height } = image.scaleToFit(
    page.getWidth() - 84,
    page.getHeight() - 72,
  );
  page.drawImage(image, {
    width,
    height,
    x: (page.getWidth() - width) / 2,
    y: page.getHeight() - 36 - height,
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' }),
  );
  link.download = name + '.pdf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
