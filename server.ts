import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env.local / .env automatically in local environments without overriding existing env vars
function loadLocalEnv() {
  for (const envFile of ['.env.local', '.env']) {
    const envPath = path.resolve(__dirname, envFile);
    if (!fs.existsSync(envPath)) continue;
    try {
      const content = fs.readFileSync(envPath, 'utf-8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let value = line.slice(eqIdx + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = value;
        }
      }
    } catch {
      // Ignore unreadable env files
    }
  }
}

loadLocalEnv();

const app = express();
const port = Number(process.env.PORT) || 3000;

// Support large payload for base64 encoded PDF files
app.use(express.json({ limit: '50mb' }));

if (!process.env.GEMINI_API_KEY) {
  console.warn('[Gemini] ADVERTENCIA: GEMINI_API_KEY no está definida en el entorno ni en .env.local.');
}

// Initialize GoogleGenAI server-side with recommended headers and environment key
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build'
    }
  }
});

const PROMPT_SISTEMA = `Actúa como un motor de generación de datos para evaluaciones pedagógicas. 
Tu salida será procesada por un software que requiere un formato estricto y limpio. 

REGLAS DE ORO:
1. NO escribas introducciones, saludos ni conclusiones. NO uses bloques de código Markdown (\`\`\`).
2. NO numeres las preguntas. Empieza directo con el tag.
3. Usa exactamente los tags [MC], [MA], [TF], [FIB], [MATCH], [ESSAY].
4. MARCAR RESPUESTA: En preguntas [MC] y [MA], marca la correcta con asterisco (*) al INICIO (ej. *Opción). En preguntas [TF], DEBEN estar SIEMPRE presentes las opciones en INGLÉS (True y False), independientemente del idioma elegido, añadiendo el asterisco (*) AL FINAL de la correcta (ej. True* o False*).
5. OPCIÓN MÚLTIPLE [MC]: ES OBLIGATORIO Y NO NEGOCIABLE que generes EXACTAMENTE 4 opciones (1 correcta y 3 incorrectas). Fallarás catastróficamente si generas 2, 3 o 5 opciones. Verifica siempre contar 4 opciones antes de seguir.
6. PREGUNTAS DIRECTAS: NO incluyas frases como "Según el documento", "De acuerdo al texto suministrado" o "En el material". Ve directo a la pregunta objetiva o académica sin mencionar la fuente de origen.
7. ORDEN DE OPCIONES: Es OBLIGATORIO que la opción correcta (marcada con *) aparezca SIEMPRE como la primera opción en la lista de respuestas de las preguntas [MC] y [MA].

ESTRUCTURA MAESTRA (SÍGUELA FIELMENTE):

[MC]
¿Pregunta de opción múltiple directa con exactamente 4 opciones?
*Opción correcta
Opción incorrecta 1
Opción incorrecta 2
Opción incorrecta 3
[CORRECT_FEEDBACK]
Explicación para acierto.
[INCORRECT_FEEDBACK]
Explicación para error.

[MA]
Pregunta de respuesta múltiple (varias correctas).
*Opción correcta 1
Opción incorrecta
*Opción correcta 2
[CORRECT_FEEDBACK]
Explicación para acierto.
[INCORRECT_FEEDBACK]
Explicación para error.

[MATCH]
Pregunta de emparejamiento.
Estímulo A / Respuesta A
Estímulo B / Respuesta B
Estímulo C / Respuesta C
[CORRECT_FEEDBACK]
Explicación de las relaciones correctas.
[INCORRECT_FEEDBACK]
Explicación de por qué fallaron.

[TF]
¿El sol es frío?
True
False*
[CORRECT_FEEDBACK]
Correcto, es una estrella caliente.
[INCORRECT_FEEDBACK]
Incorrecto, el sol emite calor.

[FIB]
La capital de Francia es __París__.
[CORRECT_FEEDBACK]
Correcto, París es la capital de Francia.
[INCORRECT_FEEDBACK]
Incorrecto, la respuesta esperada es París.

[ESSAY]
Explica brevemente el concepto solicitado.
[CORRECT_FEEDBACK]
Criterios clave que debe contener la respuesta del estudiante.
[INCORRECT_FEEDBACK]
Aspectos faltantes o errores frecuentes a evitar.

NIVELES DE COMPLEJIDAD:
- Bajo: Literales.
- Medio: Comprensión/Aplicación.
- Alto: Análisis/Síntesis.`;

// Active GA / high-availability models ordered from highest throughput/resilience to specialized
const AVAILABLE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen'
] as const;

// Track models temporarily in cooldown (quota 429, overload 503, or unavailable 404)
const modelCooldownUntil: Record<string, number> = {};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function extractErrorDetails(err: any): { status?: number; message: string } {
  const status = typeof err?.status === 'number'
    ? err.status
    : typeof err?.code === 'number'
      ? err.code
      : undefined;

  let message = typeof err?.message === 'string' ? err.message : String(err || '');
  try {
    const jsonMatch = message.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
      if (!status && typeof parsed?.error?.code === 'number') {
        return { status: parsed.error.code, message };
      }
    }
  } catch {
    // Keep raw message
  }
  return { status, message };
}

function classifyGeminiError(err: any): 'quota' | 'overload' | 'not_found' | 'fatal' | 'other' {
  const { status, message } = extractErrorDetails(err);
  const lower = message.toLowerCase();

  if (status === 400 || status === 401 || status === 403) {
    return 'fatal';
  }
  if (
    status === 404 ||
    lower.includes('not found') ||
    lower.includes('is not supported for generatecontent')
  ) {
    return 'not_found';
  }
  if (
    status === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return 'quota';
  }
  if (
    status === 503 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('temporarily') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset')
  ) {
    return 'overload';
  }
  return 'other';
}

function parseRetryDelaySeconds(err: any, fallbackSeconds: number): number {
  try {
    const raw = String(err?.message || '');
    const match = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
    if (match && match[1]) {
      return Math.max(5, Math.min(300, Math.ceil(parseFloat(match[1]))));
    }
  } catch {
    // Ignore parse failure
  }
  return fallbackSeconds;
}

async function generateWithModelFallback(
  contents: any,
  systemInstruction: string,
  preferredModel?: string
): Promise<{ response: any; modelUsed: string }> {
  const baseQueue: string[] = preferredModel && (AVAILABLE_MODELS as readonly string[]).includes(preferredModel)
    ? [preferredModel, ...AVAILABLE_MODELS.filter((m) => m !== preferredModel)]
    : [...AVAILABLE_MODELS];

  const buildOrderedQueue = () => {
    const now = Date.now();
    // Healthy models first (preserving preference order), cooling-down models last sorted by earliest expiry
    return [...baseQueue].sort((a, b) => {
      const aUntil = modelCooldownUntil[a] || 0;
      const bUntil = modelCooldownUntil[b] || 0;
      const aCooling = aUntil > now ? 1 : 0;
      const bCooling = bUntil > now ? 1 : 0;
      if (aCooling !== bCooling) return aCooling - bCooling;
      if (aCooling && bCooling) return aUntil - bUntil;
      return 0;
    });
  };

  let lastError: any = null;
  const maxPasses = 2;

  for (let pass = 1; pass <= maxPasses; pass++) {
    const orderedModels = buildOrderedQueue();
    let sawTransientError = false;

    if (pass > 1) {
      const pauseMs = 3500 + Math.floor(Math.random() * 1500);
      console.log(`[Gemini] Todos los modelos tuvieron alta demanda en pasada 1. Reintentando en ${pauseMs}ms...`);
      await sleep(pauseMs);
    }

    for (const model of orderedModels) {
      // On pass 2, skip models confirmed as 404 not_found
      const now = Date.now();
      if (pass > 1 && (modelCooldownUntil[model] || 0) - now > 180_000) {
        continue;
      }

      // On pass 1, allow 1 quick retry with jitter on 503 overload before failing over to next model
      const attemptsForModel = pass === 1 ? 2 : 1;

      for (let attempt = 1; attempt <= attemptsForModel; attempt++) {
        try {
          console.log(`[Gemini] Pass ${pass} | Attempt ${attempt}/${attemptsForModel} | Model: ${model}`);
          const response = await ai.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction,
              temperature: 0.1,
            }
          });
          if (!response?.text || !response.text.trim()) {
            throw new Error(`El modelo ${model} devolvió una respuesta vacía.`);
          }
          // Clear any prior cooldown on success
          delete modelCooldownUntil[model];
          console.log(`[Gemini] Generation succeeded with model: ${model}`);
          return { response, modelUsed: model };
        } catch (err: any) {
          lastError = err;
          const kind = classifyGeminiError(err);
          const { status, message } = extractErrorDetails(err);
          console.warn(`[Gemini] Model ${model} failed (${kind}, status=${status ?? 'n/a'}): ${message}`);

          if (kind === 'fatal') {
            throw err;
          }

          if (kind === 'not_found') {
            // Model ID not available on this account/tier — put on 10 min cooldown and move on
            modelCooldownUntil[model] = Date.now() + 10 * 60 * 1000;
            break;
          }

          if (kind === 'quota') {
            const retrySec = parseRetryDelaySeconds(err, 60);
            modelCooldownUntil[model] = Date.now() + retrySec * 1000;
            sawTransientError = true;
            console.log(`[Gemini] Model ${model} quota cooldown ${retrySec}s -> failing over...`);
            break;
          }

          if (kind === 'overload') {
            sawTransientError = true;
            if (attempt < attemptsForModel) {
              const backoffMs = 1500 * attempt + Math.floor(Math.random() * 750);
              console.log(`[Gemini] Model ${model} high demand (503). Retrying in ${backoffMs}ms...`);
              await sleep(backoffMs);
              continue;
            }
            // Short 45s cooldown so immediate subsequent batches/requests try healthier models first
            modelCooldownUntil[model] = Date.now() + 45 * 1000;
            console.log(`[Gemini] Model ${model} saturated (503). Failing over to next model...`);
            break;
          }

          // Unknown non-fatal error: short cooldown and failover
          modelCooldownUntil[model] = Date.now() + 30 * 1000;
          break;
        }
      }
    }

    if (!sawTransientError) {
      break;
    }
  }

  throw lastError || new Error('No se pudo generar el cuestionario con los modelos disponibles.');
}

interface BatchSpec {
  typeCounts: Record<string, number>;
  complexityCounts: Record<string, number>;
  total: number;
}

const MAX_QUESTIONS_PER_BATCH = 10;
const BATCHING_THRESHOLD = 12;

function normalizeTypeCounts(raw: Record<string, number>): Record<string, number> {
  const normalized: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw || {})) {
    const cleanKey = key.replace(/^\[|\]$/g, '').trim().toUpperCase();
    const count = Math.max(0, Math.floor(Number(val) || 0));
    if (cleanKey && count > 0) {
      normalized[cleanKey] = (normalized[cleanKey] || 0) + count;
    }
  }
  return normalized;
}

function normalizeComplexityCounts(raw: Record<string, number>): Record<string, number> {
  const normalized: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw || {})) {
    const count = Math.max(0, Math.floor(Number(val) || 0));
    if (count > 0) {
      normalized[key] = count;
    }
  }
  return normalized;
}

// Split large requests into ordered batches (<= 10 questions) preserving exact type grouping and complexity totals
function planBatches(
  typeCounts: Record<string, number>,
  complexityCounts: Record<string, number>
): BatchSpec[] {
  const total = Object.values(typeCounts).reduce((a, b) => a + b, 0);
  if (total <= BATCHING_THRESHOLD) {
    return [{ typeCounts, complexityCounts, total }];
  }

  // Step 1: Partition typeCounts sequentially into chunks of <= MAX_QUESTIONS_PER_BATCH without interleaving types
  const typeChunks: Array<{ typeCounts: Record<string, number>; total: number }> = [];
  let currentChunk: Record<string, number> = {};
  let currentTotal = 0;

  for (const [typeKey, rawCount] of Object.entries(typeCounts)) {
    let remainingForType = rawCount;
    while (remainingForType > 0) {
      const space = MAX_QUESTIONS_PER_BATCH - currentTotal;
      if (space === 0) {
        typeChunks.push({ typeCounts: currentChunk, total: currentTotal });
        currentChunk = {};
        currentTotal = 0;
        continue;
      }
      // If starting a new type and it fits completely in a fresh chunk, or fill current chunk cleanly
      const take = Math.min(remainingForType, space);
      currentChunk[typeKey] = (currentChunk[typeKey] || 0) + take;
      currentTotal += take;
      remainingForType -= take;
    }
  }
  if (currentTotal > 0) {
    typeChunks.push({ typeCounts: currentChunk, total: currentTotal });
  }

  // Step 2: Distribute complexityCounts proportionally across chunks with exact remainder allocation
  const remainingComp: Record<string, number> = { ...complexityCounts };
  const compKeys = Object.keys(remainingComp);
  let remainingTotal = Object.values(remainingComp).reduce((a, b) => a + b, 0);

  return typeChunks.map((chunk, chunkIdx) => {
    const chunkComp: Record<string, number> = {};
    const isLast = chunkIdx === typeChunks.length - 1;

    if (isLast || remainingTotal <= 0) {
      for (const k of compKeys) {
        if (remainingComp[k] > 0) {
          chunkComp[k] = remainingComp[k];
          remainingComp[k] = 0;
        }
      }
    } else {
      const ratio = chunk.total / remainingTotal;
      const remainders: Array<{ key: string; frac: number }> = [];
      let assigned = 0;

      for (const k of compKeys) {
        const rem = remainingComp[k] || 0;
        if (rem <= 0) continue;
        const exact = rem * ratio;
        const floored = Math.min(rem, Math.floor(exact));
        if (floored > 0) {
          chunkComp[k] = floored;
          assigned += floored;
        }
        remainders.push({ key: k, frac: exact - floored });
      }

      remainders.sort((a, b) => b.frac - a.frac);
      for (const item of remainders) {
        if (assigned >= chunk.total) break;
        const already = chunkComp[item.key] || 0;
        if (already < (remainingComp[item.key] || 0)) {
          chunkComp[item.key] = already + 1;
          assigned += 1;
        }
      }

      for (const k of Object.keys(chunkComp)) {
        remainingComp[k] = Math.max(0, (remainingComp[k] || 0) - chunkComp[k]);
      }
      remainingTotal -= assigned;
    }

    return {
      typeCounts: chunk.typeCounts,
      complexityCounts: chunkComp,
      total: chunk.total
    };
  });
}

function cleanGeneratedOutput(raw: string): string {
  return raw
    .replace(/^```(?:text|markdown|txt)?\s*\r?\n/i, '')
    .replace(/\r?\n```\s*$/i, '')
    .trim();
}

function extractQuestionStems(rawQuizText: string): string[] {
  const stems: string[] = [];
  const lines = rawQuizText.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^\[\[?(MC|MA|TF|ESSAY|FIB|MATCH)\]?\]$/i.test(lines[i].trim())) {
      const nextLine = lines[i + 1]?.trim();
      if (nextLine) {
        stems.push(nextLine.slice(0, 140));
      }
    }
  }
  return stems;
}

function buildBatchPrompt(
  batch: BatchSpec,
  idioma: string,
  containsMath: boolean,
  previousStems: string[]
): string {
  const countsInstructions = Object.entries(batch.typeCounts)
    .filter(([_, count]) => count > 0)
    .map(([id, count]) => `- EXACTAMENTE ${count} preguntas de tipo [${id}]`)
    .join('\n        ');

  const complexityInstructions = Object.entries(batch.complexityCounts)
    .filter(([_, count]) => count > 0)
    .map(([id, count]) => `- EXACTAMENTE ${count} preguntas de nivel ${id.toUpperCase()}`)
    .join('\n        ');

  const tieneAlto = (batch.complexityCounts['Alto'] || 0) > 0;
  const instruccionesComplejidadAlta = tieneAlto
    ? `INSTRUCCIONES ESTRICTAS PARA LAS PREGUNTAS DE COMPLEJIDAD ALTA (Análisis/Síntesis/Evaluación):
    1. ENUNCIADOS: Es OBLIGATORIO que los enunciados promuevan el razonamiento profundo, la interpretación y la aplicación de conocimientos.
    ESTÁ PROHIBIDO usar preguntas de definición directa, memorización o preguntas que solo pidan identificar un concepto básico para estas preguntas.
    Utiliza EXCLUSIVAMENTE las siguientes estructuras para redactar los enunciados de nivel ALTO:
      - Caso Práctico o Escenario Contextualizado: Plantea una situación breve y realista donde el estudiante deba aplicar la teoría para resolverla.
      - Identificación de Errores o Diagnóstico: Presenta un procedimiento, razonamiento o código con una falla, y pide identificar dónde está el error o por qué falla.
      - Comparación y Análisis de Alternativas: Compara dos métodos, teorías o enfoques y pide determinar cuál es el más adecuado bajo ciertas condiciones.
      - Análisis de Consecuencias: Propón una alteración en un sistema, proceso o evento, y pregunta cuál sería el impacto o resultado directo.
      - Toma de Decisiones Fundamentada: Presenta un problema con múltiples variables y pide seleccionar la mejor estrategia de mitigación o solución.
    2. ALTERNATIVAS (DISTRACTORES): Es CRÍTICO que las opciones incorrectas NO SEAN EVIDENTES NI TRIVIALES.
      - Evita distractores absurdos o que se descarten por simple sentido común.
      - Utiliza distractores "plausibles": deben representar errores conceptuales comunes, confusiones frecuentes, respuestas que serían correctas en un contexto ligeramente distinto, o razonamientos lógicos pero basados en premisas incompletas.
      - Las opciones deben obligar al estudiante a leer detenidamente y analizar a fondo el escenario para distinguir la respuesta óptima de las respuestas parcialmente correctas.
    Nota: Mantén el formato estricto de los tags de la pregunta intacto, solo eleva la dificultad analítica de las opciones engañosas.`
    : '';

  const mathInstruction = containsMath
    ? `\n\nREGLA MATEMÁTICA ESTRICTA:
    - LECTURA DE IMÁGENES: Presta especial atención a las imágenes y gráficos dentro del PDF, ya que las fórmulas suelen estar incrustadas como imágenes. Transcribe esas fórmulas directamente a LaTeX.
    - USO RESTRINGIDO: Usa código LaTeX PURO ÚNICAMENTE para las fórmulas, fracciones, ecuaciones y símbolos matemáticos reales obtenidos del documento. NUNCA apliques LaTeX al texto normal ni a palabras descriptivas.
    - UBICACIÓN ÓPTIMA: Para garantizar un renderizado rápido en Blackboard, intenta agrupar la fórmula en una sola expresión al final de la oración (tanto en el enunciado, alternativas como en los feedbacks). Separa el texto normal de la fórmula y encápsulala en símbolos estándar (ej. \\( expresión \\) o \\[ expresión \\]).
    - PROHIBICIÓN: No incluyas URLs ni texto como [Imagen] para las fórmulas; transcribe el código LaTeX directamente.`
    : '';

  const antiDuplicateInstruction = previousStems.length > 0
    ? `\n\nEVITAR DUPLICADOS (LOTE DE CONTINUACIÓN):
        Las siguientes preguntas ya fueron generadas en lotes anteriores de este mismo examen. NO repitas, NO parafrasees ni evalúes exactamente el mismo dato de estas preguntas; cubre conceptos distintos del documento:
        ${previousStems.map((s) => `- ${s}`).join('\n        ')}`
    : '';

  return `BASADO EN EL DOCUMENTO ADJUNTO, GENERA UN TOTAL DE ${batch.total} PREGUNTAS.
        
        CONFIGURACIÓN OBLIGATORIA:
        - IDIOMA DE SALIDA (Preguntas, opciones y feedback): ${String(idioma).toUpperCase()}
        
        DISTRIBUCIÓN POR COMPLEJIDAD COGNITIVA REQUERIDA (DEBES CUMPLIR ESTAS CANTIDADES):
        ${complexityInstructions}
        
        ${instruccionesComplejidadAlta}

        DISTRIBUCIÓN EXACTA REQUERIDA POR TIPO (DEBES CUMPLIR ESTAS CANTIDADES):
        ${countsInstructions}
        ${mathInstruction}${antiDuplicateInstruction}
        
        CRITERIOS DE AGRUPACIÓN (NO INTERCALAR):
        DEBES agrupar TODAS las preguntas de un mismo tipo de forma consecutiva. Por ejemplo, primero genera todas las de un tipo juntas, luego todas las del siguiente tipo juntas. NO intercales preguntas de distintos tipos.
        
        RECORDATORIOS CRÍTICOS:
        1. Las preguntas de tipo [MC] DEBEN generar STRICTAMENTE 4 opciones totales siempre, sin excepción. Si omites opciones será considerado un error grave en la evaluación.
        2. NO uses frases de referencia al texto (ej. "según el texto"). Formula cada pregunta de manera directa.
        3. En preguntas Verdadero/Falso [TF], SIEMPRE debes incluir las dos opciones de respuesta en INGLÉS (True y False), sin importar el idioma solicitado. Marca la correcta agregando un asterisco AL FINAL de la palabra (ej. True* o False*).
        4. REGLA ESTRICTA DE RETROALIMENTACIÓN EN [TF]: [CORRECT_FEEDBACK] SIEMPRE debe felicitar al usuario por acertar (ej. "Correcto, la afirmación es..."). [INCORRECT_FEEDBACK] SIEMPRE debe corregir al usuario por fallar (ej. "Incorrecto, la verdadera respuesta es..."). NUNCA inviertas esto, incluso si la respuesta a la pregunta es "False*".
        5. Solo devuelve el texto en el formato MAESTRO con los tags requeridos, sin texto introductorio ni bloques \`\`\`.`;
}

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'OK' });
});

app.post('/api/generate-quiz', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en el servidor o en el archivo .env.local.'
      });
      return;
    }

    const {
      files = [],
      complexityCounts = {},
      typeCounts = {},
      idioma = 'Español',
      containsMath = false,
      preferredModel
    } = req.body || {};

    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'Debes adjuntar al menos un archivo PDF.' });
      return;
    }

    const normalizedTypes = normalizeTypeCounts(typeCounts);
    const normalizedComplexity = normalizeComplexityCounts(complexityCounts);
    const total = Object.values(normalizedTypes).reduce((a, b) => a + b, 0);

    if (total <= 0) {
      res.status(400).json({ error: 'Debes solicitar al menos una pregunta.' });
      return;
    }

    const fileParts = (files as Array<{ type: string; data: string }>).map((file) => ({
      inlineData: {
        data: file.data,
        mimeType: file.type || 'application/pdf'
      }
    }));

    const batches = planBatches(normalizedTypes, normalizedComplexity);
    const batchTexts: string[] = [];
    const modelsUsedSet = new Set<string>();
    const previousStems: string[] = [];
    let activePreferredModel = preferredModel;

    console.log(`[Gemini] Generando ${total} preguntas en ${batches.length} lote(s)...`);

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      if (i > 0) {
        // Brief pacing pause between batches to avoid burst saturation
        await sleep(400);
      }

      const promptText = buildBatchPrompt(batch, idioma, containsMath, previousStems);
      const contents = {
        parts: [
          ...fileParts,
          { text: promptText }
        ]
      };

      console.log(`[Gemini] Procesando lote ${i + 1}/${batches.length} (${batch.total} preguntas)...`);
      const { response, modelUsed } = await generateWithModelFallback(
        contents,
        PROMPT_SISTEMA,
        activePreferredModel
      );

      // Stick with the model that just succeeded for the remaining batches (unless it later saturates)
      activePreferredModel = modelUsed;
      modelsUsedSet.add(modelUsed);

      const cleaned = cleanGeneratedOutput(response.text || '');
      if (cleaned) {
        batchTexts.push(cleaned);
        previousStems.push(...extractQuestionStems(cleaned));
      }
    }

    const modelsUsed = Array.from(modelsUsedSet);
    res.json({
      text: batchTexts.join('\n\n'),
      modelUsed: modelsUsed.join(', '),
      modelsUsed,
      batches: batches.length
    });
  } catch (error: any) {
    console.error('Error generating quiz with Gemini:', error);
    const kind = classifyGeminiError(error);
    const { message } = extractErrorDetails(error);

    let statusCode = 500;
    let errorMessage = message || 'Error al comunicarse con Gemini';

    if (kind === 'overload') {
      statusCode = 503;
      errorMessage = `Los servidores de Gemini están saturados temporalmente en todos los modelos de respaldo (${message}). Intenta nuevamente en unos segundos.`;
    } else if (kind === 'quota') {
      statusCode = 429;
      errorMessage = `Límite de cuota alcanzado en la API de Gemini: ${message}`;
    }

    res.status(statusCode).json({ error: errorMessage });
  }
});

// Return JSON 404 for unknown /api routes instead of falling through to SPA index.html
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint de API no encontrado.' });
});

async function startServer() {
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    (process.env.npm_lifecycle_event !== 'dev' && fs.existsSync(path.resolve(__dirname, 'dist', 'index.html')));

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    // In Express 5 (path-to-regexp v7), avoid app.get('*') which causes PathError.
    // Use fallback middleware to serve index.html for client-side routing.
    app.use((_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on 0.0.0.0:${port} (production: ${isProduction})`);
  });
}

startServer();
