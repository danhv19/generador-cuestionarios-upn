
export const downloadFile = (filename: string, content: string | Blob, mimeType: string) => {
  const element = document.createElement('a');
  let href = '';

  if (typeof content === 'string') {
    // For XML and other text types, ensure charset is specified for broad compatibility
    const fullMimeType = mimeType.startsWith('text/') || mimeType === 'application/xml' ? `${mimeType};charset=utf-8` : mimeType;
    href = `data:${fullMimeType},${encodeURIComponent(content)}`;
  } else { // content is a Blob
    href = URL.createObjectURL(content);
  }
  
  element.setAttribute('href', href);
  element.setAttribute('download', filename);
  element.style.display = 'none';
  document.body.appendChild(element);
  element.click();
  document.body.removeChild(element);

  if (typeof content !== 'string') { // If it was a Blob, revoke the object URL
    URL.revokeObjectURL(href);
  }
};