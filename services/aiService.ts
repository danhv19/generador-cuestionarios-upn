export async function generarCuestionarioIA(
  files: File[],
  complexityCounts: Record<string, number> = {},
  typeCounts: Record<string, number> = {},
  idioma: string = 'Español',
  containsMath: boolean = false,
  preferredModel?: string
): Promise<{ text: string; modelUsed?: string; batches?: number }> {
  const preparedFiles = await Promise.all(
    files.map(async (file) => {
      const base64WithHeader = await fileToBase64(file);
      const data = base64WithHeader.split(',')[1] || '';
      return {
        name: file.name,
        type: file.type || 'application/pdf',
        data
      };
    })
  );

  const controller = new AbortController();
  // Allow up to 5 minutes for large multi-batch PDF generations with retries/failover
  const timeoutId = setTimeout(() => controller.abort(), 300_000);

  let response: Response;
  try {
    response = await fetch('/api/generate-quiz', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        files: preparedFiles,
        complexityCounts,
        typeCounts,
        idioma,
        containsMath,
        preferredModel
      }),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('La solicitud excedió el tiempo de espera. Intenta generar menos preguntas o reintenta en unos segundos.');
    }
    throw new Error('No se pudo conectar con el servidor de generación. Verifica tu conexión e intenta nuevamente.');
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    if (response.status === 413) {
      throw new Error('Los archivos PDF exceden el tamaño máximo permitido (50 MB en total). Intenta subir archivos más livianos.');
    }

    let errorMsg = response.status === 503
      ? 'El servicio de IA está saturado temporalmente (503). Intenta nuevamente en unos segundos.'
      : `Error en el servidor al generar el cuestionario (HTTP ${response.status})`;

    try {
      const errData = await response.json();
      if (errData && errData.error) {
        errorMsg = errData.error;
      }
    } catch {
      // Use fallback errorMsg when server/proxy returned HTML or empty body
    }

    // Clean up raw JSON or ApiError wrappers if present
    if (typeof errorMsg === 'string' && errorMsg.includes('"message"')) {
      try {
        const m = errorMsg.match(/"message"\s*:\s*"([^"]+)"/);
        if (m && m[1]) errorMsg = m[1].replace(/\\n/g, ' ');
      } catch {}
    }
    throw new Error(errorMsg);
  }

  const result = await response.json();
  return {
    text: result.text || '',
    modelUsed: result.modelUsed,
    batches: result.batches
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });
}
