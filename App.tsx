
import React, { useState, useCallback, useMemo, useRef } from 'react';
import { LmsFormat, ParsedQuiz, QuestionType } from './types';
import { LMS_FORMATS } from './constants';
import { parseQuizText } from './services/parserService';
import { formatQuiz, exportToExcelXlsx } from './services/formatterService';
import { generarCuestionarioIA } from './services/aiService';
import HelpModal from './components/HelpModal';
import { HelpIcon, DownloadIcon, CheckIcon, PlusCircleIcon, MinusCircleIcon } from './components/IconComponents';
import { downloadFile } from './utils/downloadFile';

const QUESTION_TYPES_CONFIG = [
  { id: '[MC]', label: 'Opción Múltiple' },
  { id: '[MA]', label: 'Respuesta Múltiple' },
  { id: '[TF]', label: 'Verdadero/Falso' },
  { id: '[FIB]', label: 'Completar Espacios' },
  { id: '[MATCH]', label: 'Emparejamiento' },
  { id: '[ESSAY]', label: 'Pregunta Abierta' },
];

const App: React.FC = () => {
  const [quizName, setQuizName] = useState<string>('Cuestionario Generado');
  const [inputText, setInputText] = useState<string>('');
  const [selectedLms, setSelectedLms] = useState<LmsFormat>(LMS_FORMATS[0].id);
  
  const [language, setLanguage] = useState<string>('Español');
  const [complexityCounts, setComplexityCounts] = useState<Record<string, number>>({
    'Bajo': 0,
    'Medio': 0,
    'Alto': 0
  });
  const [typeCounts, setTypeCounts] = useState<Record<string, number>>(
    QUESTION_TYPES_CONFIG.reduce((acc, curr) => ({ ...acc, [curr.id]: 0 }), {})
  );

  const [errors, setErrors] = useState<string[]>([]);
  const [isGeneratingIA, setIsGeneratingIA] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [isDownloadReady, setIsDownloadReady] = useState<boolean>(false);
  
  const [isHelpModalOpen, setIsHelpModalOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'ai' | 'input' | 'preview'>('ai');
  const [copySuccess, setCopySuccess] = useState<string>('');
  const [generationSuccessMessage, setGenerationSuccessMessage] = useState<string>('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [containsMath, setContainsMath] = useState<boolean>(false);
  const [selectedModel, setSelectedModel] = useState<string>('auto');
  
  const [generatedQuizForDownload, setGeneratedQuizForDownload] = useState<ParsedQuiz | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fix: Explicitly type reduce parameters to resolve unknown inference error on line 47
  const totalQuestions = useMemo(() => Object.values(typeCounts).reduce((a: number, b: number) => a + b, 0), [typeCounts]);
  const totalComplexity = useMemo(() => Object.values(complexityCounts).reduce((a: number, b: number) => a + b, 0), [complexityCounts]);

  // Estado para el simulador interactivo
  const [userAnswers, setUserAnswers] = useState<Record<string, any>>({});

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const incoming = Array.from(e.target.files);
      const pdfs = incoming.filter(
        (f: File) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
      );
      if (pdfs.length < incoming.length) {
        setErrors(['Solo se permiten archivos en formato PDF. Los demás archivos fueron omitidos.']);
      } else {
        setErrors([]);
      }
      if (pdfs.length > 0) {
        setSelectedFiles(pdfs);
      }
      e.target.value = '';
    }
  };

  const handleRemoveFile = (indexToRemove: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedFiles(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const updateTypeCount = (typeId: string, delta: number) => {
    setTypeCounts(prev => ({
      ...prev,
      [typeId]: Math.max(0, Math.min(20, (prev[typeId] || 0) + delta))
    }));
  };

  const updateComplexityCount = (lvl: string, delta: number) => {
    setComplexityCounts(prev => ({
      ...prev,
      [lvl]: Math.max(0, Math.min(60, (prev[lvl] || 0) + delta))
    }));
  };

  const handleGenerateWithAI = async () => {
    if (selectedFiles.length === 0) {
      setErrors(['Por favor, selecciona al menos un archivo PDF.']);
      return;
    }

    const totalBytes = selectedFiles.reduce((acc, f) => acc + f.size, 0);
    if (totalBytes > 36 * 1024 * 1024) {
      setErrors(['El tamaño total de los PDFs supera el límite recomendado (~36 MB). Reduce el tamaño o sube menos archivos.']);
      return;
    }

    if (totalQuestions === 0) {
      setErrors(['Por favor, selecciona al menos una pregunta por tipo para generar.']);
      return;
    }

    if (totalQuestions !== totalComplexity) {
      setErrors([`El total de preguntas por tipo (${totalQuestions}) debe ser igual al total por complejidad (${totalComplexity}).`]);
      return;
    }

    setIsGeneratingIA(true);
    setErrors([]);
    setGenerationSuccessMessage('');
    setIsDownloadReady(false);

    try {
      const modelToUse = selectedModel === 'auto' ? undefined : selectedModel;
      const aiResponse = await generarCuestionarioIA(selectedFiles, complexityCounts, typeCounts, language, containsMath, modelToUse);
      setInputText(aiResponse.text);
      setActiveTab('input');

      const parsed = parseQuizText(aiResponse.text, quizName);
      if (parsed.questions.length > 0) {
        setGeneratedQuizForDownload(parsed);
        setIsDownloadReady(true);
      }
      if (parsed.errors.length > 0) {
        setErrors(parsed.errors);
      }

      const modelTag = aiResponse.modelUsed ? ` (${aiResponse.modelUsed})` : '';
      const batchTag = aiResponse.batches && aiResponse.batches > 1 ? ` en ${aiResponse.batches} lotes` : '';
      setGenerationSuccessMessage(`¡IA generó ${parsed.questions.length || totalQuestions} preguntas${batchTag}!${modelTag}`);
    } catch (error: any) {
      const errMsg = error.message || 'No se pudo generar el cuestionario';
      const lowerErr = errMsg.toLowerCase();
      if (lowerErr.includes('high demand') || lowerErr.includes('503') || lowerErr.includes('saturado') || lowerErr.includes('overloaded')) {
        setErrors([
          `Alta demanda en los servidores de IA: ${errMsg}`,
          'Sugerencia: Selecciona "Automático (Respaldo inteligente)" o espera 15-30 segundos y vuelve a intentar.'
        ]);
      } else if (lowerErr.includes('quota') || lowerErr.includes('429') || lowerErr.includes('limit') || lowerErr.includes('cuota')) {
        setErrors([
          `Límite de cuota alcanzado en la API: ${errMsg}`,
          'Sugerencia: Usa "Automático (Respaldo inteligente)" o redacta/pega tus preguntas manualmente en la pestaña 2. Editor.'
        ]);
      } else {
        setErrors([`Error de IA: ${errMsg}`]);
      }
    } finally {
      setIsGeneratingIA(false);
    }
  };

  const handleGenerateQuiz = useCallback(async () => {
    if (!inputText.trim()) {
      setErrors(['Ingresa texto o genera con IA.']);
      return;
    }
    setIsProcessing(true);
    setErrors([]);
    setIsDownloadReady(false);

    try {
      const parsed = parseQuizText(inputText, quizName);
      if (parsed.errors.length > 0) setErrors(parsed.errors);
      if (parsed.questions.length === 0) {
        setErrors(prev => [...prev, 'Sin preguntas válidas detectadas.']);
        return;
      }
      
      setGeneratedQuizForDownload(parsed); 
      setIsDownloadReady(true);
      setGenerationSuccessMessage(`${parsed.questions.length} preguntas listas.`);
    } catch (error: any) {
      setErrors([`Error: ${error.message}`]);
    } finally {
      setIsProcessing(false);
    }
  }, [inputText, quizName]);

  const handleDownloadQuiz = useCallback(async () => {
    if (!generatedQuizForDownload) return;
    setIsDownloading(true);
    try {
      const { content, filename, mimeType } = await formatQuiz(generatedQuizForDownload, selectedLms);
      downloadFile(filename, content, mimeType);
      setCopySuccess('¡Descarga iniciada!'); 
      setTimeout(() => setCopySuccess(''), 2000);
    } catch (error: any) {
      setErrors([`Error: ${error.message}`]);
    } finally {
      setIsDownloading(false);
    }
  }, [generatedQuizForDownload, selectedLms]);

  const handleDownloadExcel = useCallback(() => {
    if (!generatedQuizForDownload) return;
    setIsDownloading(true);
    try {
      const blob = exportToExcelXlsx(generatedQuizForDownload);
      const safeName = generatedQuizForDownload.name.replace(/[^a-z0-9_.-]/gi, '_').slice(0, 50) || 'quiz';
      downloadFile(`${safeName}_revision.xlsx`, blob, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      setCopySuccess('¡Descarga Excel iniciada!'); 
      setTimeout(() => setCopySuccess(''), 2000);
    } catch (error: any) {
      setErrors([`Error: ${error.message}`]);
    } finally {
      setIsDownloading(false);
    }
  }, [generatedQuizForDownload]);

  const previewableQuestions = useMemo(() => {
    if (!inputText.trim()) return [];
    try {
      return parseQuizText(inputText, quizName).questions;
    } catch { return []; }
  }, [inputText, quizName]);

  const handleUserSelect = (qId: string, val: any, multi: boolean = false) => {
    setUserAnswers(prev => {
      if (!multi) return { ...prev, [qId]: val };
      const current = (prev[qId] || []) as any[];
      const next = current.includes(val) ? current.filter(x => x !== val) : [...current, val];
      return { ...prev, [qId]: next };
    });
  };

  return (
    <div className="min-h-screen p-4 sm:p-6 lg:p-10 flex flex-col items-center bg-[#FDBA30] transition-all duration-500">
      {copySuccess && (
        <div className="fixed top-6 right-6 bg-[#9500FF] text-white py-3 px-6 rounded-xl shadow-2xl z-[100] flex items-center animate-bounce text-sm font-bold">
          <CheckIcon className="w-5 h-5 mr-2"/> {copySuccess}
        </div>
      )}

      <header className="w-full max-w-6xl mb-10 text-center space-y-2">
        <h1 className="text-5xl sm:text-6xl font-black text-black tracking-tighter">
          QUIZ <span className="text-white drop-shadow-md">FACTORY</span>
        </h1>
        <p className="text-neutral-800 font-medium text-lg max-w-2xl mx-auto opacity-80">
          Transformación instantánea de PDF a exámenes interactivos.
        </p>
      </header>

      <main className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-neutral-950 rounded-3xl shadow-2xl overflow-hidden border border-neutral-800">
            <div className="flex bg-neutral-900/50 p-2 gap-2">
              {['ai', 'input', 'preview'].map((tab) => (
                <button 
                  key={tab}
                  onClick={() => setActiveTab(tab as any)}
                  className={`flex-1 py-3 px-4 rounded-2xl font-bold transition-all text-sm uppercase tracking-wider ${activeTab === tab ? 'bg-[#9500FF] text-white shadow-lg' : 'text-neutral-500 hover:text-white'}`}
                >
                  {tab === 'ai' ? '1. Generar' : tab === 'input' ? '2. Editor' : '3. Simulador'}
                </button>
              ))}
            </div>

            <div className="p-6">
              {activeTab === 'ai' && (
                <div className="space-y-6 animate-fadeIn">
                  
                  {/* Fila superior: Idioma y Total */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-neutral-900 p-4 rounded-2xl border border-neutral-800 flex flex-col justify-center">
                      <label className="text-xs font-bold text-neutral-500 uppercase block mb-2">Idioma</label>
                      <div className="flex bg-neutral-800 p-1 rounded-xl gap-1">
                        {[{ id: 'Español', label: 'ES' }, { id: 'Inglés', label: 'EN' }, { id: 'Portugués', label: 'PT' }].map((lang) => (
                          <button 
                            key={lang.id} 
                            onClick={() => setLanguage(lang.id)} 
                            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${language === lang.id ? 'bg-[#9500FF] text-white' : 'text-neutral-500 hover:text-neutral-300'}`}
                            title={lang.id}
                          >
                            {lang.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="bg-neutral-900 p-4 rounded-2xl border border-neutral-800 text-center flex flex-col justify-center items-center">
                       <label className="text-xs font-bold text-neutral-500 uppercase block mb-1">Total de preguntas</label>
                       <span className={`text-4xl font-black ${totalQuestions > 0 ? (totalQuestions === totalComplexity ? 'text-[#9500FF]' : 'text-red-500') : 'text-neutral-700'}`}>{totalQuestions}</span>
                       <span className="text-[10px] text-neutral-500 mt-1">
                         {totalQuestions === totalComplexity ? 'Cantidades coinciden' : `Faltan coincidir (Tipos: ${totalQuestions} | Complejidad: ${totalComplexity})`}
                       </span>
                    </div>
                  </div>

                  {/* Sección de Selección Detallada por Tipo y Complejidad */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Cantidad por Tipo */}
                    <div className="bg-neutral-900 p-6 rounded-2xl border border-neutral-800">
                      <label className="text-xs font-bold text-neutral-500 uppercase block mb-4 tracking-widest">
                        Cantidad por tipo
                      </label>
                      <div className="space-y-3">
                        {QUESTION_TYPES_CONFIG.map((type) => (
                          <div 
                            key={type.id} 
                            className={`flex items-center justify-between p-3 rounded-xl border transition-all ${typeCounts[type.id] > 0 ? 'bg-white/5 border-[#9500FF]/30' : 'bg-neutral-800/50 border-transparent'}`}
                          >
                            <span className={`text-sm font-bold ${typeCounts[type.id] > 0 ? 'text-white' : 'text-neutral-500'}`}>{type.label}</span>
                            <div className="flex items-center gap-3">
                              <button 
                                onClick={() => updateTypeCount(type.id, -1)}
                                className="w-8 h-8 rounded-lg bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-neutral-400 transition-colors"
                              >
                                <MinusCircleIcon className="w-5 h-5" />
                              </button>
                              <span className={`w-6 text-center font-black ${typeCounts[type.id] > 0 ? 'text-[#FDBA30]' : 'text-neutral-600'}`}>
                                {typeCounts[type.id]}
                              </span>
                              <button 
                                onClick={() => updateTypeCount(type.id, 1)}
                                className="w-8 h-8 rounded-lg bg-neutral-800 hover:bg-[#9500FF]/20 flex items-center justify-center text-[#9500FF] transition-colors"
                              >
                                <PlusCircleIcon className="w-5 h-5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Cantidad por Complejidad */}
                    <div className="bg-neutral-900 p-6 rounded-2xl border border-neutral-800">
                      <label className="text-xs font-bold text-neutral-500 uppercase block mb-4 tracking-widest">
                        Cantidad por complejidad
                      </label>
                      <div className="space-y-3">
                        {['Bajo', 'Medio', 'Alto'].map((lvl) => (
                          <div 
                            key={lvl} 
                            className={`flex items-center justify-between p-3 rounded-xl border transition-all ${complexityCounts[lvl] > 0 ? 'bg-white/5 border-[#9500FF]/30' : 'bg-neutral-800/50 border-transparent'}`}
                          >
                            <span className={`text-sm font-bold ${complexityCounts[lvl] > 0 ? 'text-white' : 'text-neutral-500'}`}>{lvl}</span>
                            <div className="flex items-center gap-3">
                              <button 
                                onClick={() => updateComplexityCount(lvl, -1)}
                                className="w-8 h-8 rounded-lg bg-neutral-800 hover:bg-neutral-700 flex items-center justify-center text-neutral-400 transition-colors"
                              >
                                <MinusCircleIcon className="w-5 h-5" />
                              </button>
                              <span className={`w-6 text-center font-black ${complexityCounts[lvl] > 0 ? 'text-[#FDBA30]' : 'text-neutral-600'}`}>
                                {complexityCounts[lvl]}
                              </span>
                              <button 
                                onClick={() => updateComplexityCount(lvl, 1)}
                                className="w-8 h-8 rounded-lg bg-neutral-800 hover:bg-[#9500FF]/20 flex items-center justify-center text-[#9500FF] transition-colors"
                              >
                                <PlusCircleIcon className="w-5 h-5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Opciones Adicionales */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-neutral-900 p-4 rounded-2xl border border-neutral-800 flex items-center gap-3">
                      <input 
                        type="checkbox" 
                        id="containsMath" 
                        checked={containsMath}
                        onChange={(e) => setContainsMath(e.target.checked)}
                        className="w-5 h-5 accent-[#9500FF] cursor-pointer rounded bg-neutral-800 border-neutral-700"
                      />
                      <label htmlFor="containsMath" className="text-sm font-bold text-neutral-300 cursor-pointer select-none">
                        El curso contiene fórmulas matemáticas (Usar LaTeX)
                      </label>
                    </div>

                    <div className="bg-neutral-900 p-4 rounded-2xl border border-neutral-800 flex flex-col justify-center">
                      <div className="flex items-center justify-between mb-2">
                        <label htmlFor="aiModelSelect" className="text-xs font-bold text-neutral-500 uppercase">Modelo de IA</label>
                        <span className="text-[10px] text-green-400 font-bold bg-green-500/10 px-2 py-0.5 rounded">Respaldo activo</span>
                      </div>
                      <select
                        id="aiModelSelect"
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-white font-medium outline-none focus:border-[#9500FF]"
                      >
                        <option value="auto">Automático (Respaldo inteligente multi-modelo - Recomendado)</option>
                        <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Alta disponibilidad / Rápido)</option>
                        <option value="gemini-3.8-flash">Gemini 3.8 Flash (Mayor razonamiento)</option>
                        <option value="gemini-3.6-flash">Gemini 3.6 Flash (Estable producción)</option>
                        <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Ligero)</option>
                        <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Rápido nueva generación)</option>
                      </select>
                    </div>
                  </div>

                  {/* Subida de Archivos */}
                  <div onClick={() => fileInputRef.current?.click()} className="group border-2 border-dashed border-neutral-700 hover:border-[#9500FF] rounded-3xl p-8 text-center transition-all cursor-pointer bg-neutral-900/30 hover:bg-[#9500FF]/5">
                    <input type="file" ref={fileInputRef} className="hidden" accept=".pdf" multiple onChange={handleFileChange} />
                    <div className="bg-neutral-800 w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-3 group-hover:scale-110 transition-transform">
                      <PlusCircleIcon className="w-6 h-6 text-[#FDBA30]" />
                    </div>
                    <p className="text-base font-bold text-white mb-1">{selectedFiles.length > 0 ? `${selectedFiles.length} archivo(s) subido(s)` : 'Sube tus PDFs'}</p>
                    <p className="text-[10px] text-neutral-500">Documentos base para el análisis de contenido</p>
                    {selectedFiles.length > 0 && (
                      <div className="mt-3 flex flex-wrap justify-center gap-2">
                        {selectedFiles.map((file, idx) => (
                          <span key={`${file.name}-${idx}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800 border border-neutral-700 text-[11px] text-neutral-200">
                            <span className="max-w-[200px] truncate">{file.name}</span>
                            <button
                              type="button"
                              onClick={(e) => handleRemoveFile(idx, e)}
                              className="text-red-400 hover:text-red-300 font-bold ml-1"
                              title="Quitar archivo"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <button 
                    onClick={handleGenerateWithAI} 
                    disabled={isGeneratingIA || selectedFiles.length === 0 || totalQuestions === 0} 
                    className="w-full py-5 bg-[#9500FF] hover:bg-[#7A00CC] disabled:bg-neutral-800 text-white text-lg font-black rounded-2xl shadow-xl transition-all flex items-center justify-center gap-3"
                  >
                    {isGeneratingIA
                      ? (totalQuestions > 12 ? `IA GENERANDO ${totalQuestions} PREGUNTAS EN LOTES...` : 'IA PENSANDO...')
                      : `GENERAR ${totalQuestions} PREGUNTAS`}
                  </button>
                </div>
              )}

              {activeTab === 'input' && (
                <div className="space-y-4 animate-fadeIn">
                   <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-neutral-500 uppercase tracking-widest">Editor de bloques (Texto puro)</label>
                    <button onClick={() => { setInputText(''); setIsDownloadReady(false); setGeneratedQuizForDownload(null); }} className="text-xs text-red-400 hover:underline">Resetear</button>
                  </div>
                  <textarea value={inputText} onChange={(e) => { setInputText(e.target.value); setIsDownloadReady(false); }} className="w-full h-[500px] bg-neutral-900 border border-neutral-800 rounded-2xl p-4 text-neutral-300 font-mono text-xs focus:ring-1 focus:ring-[#9500FF] outline-none custom-scrollbar" placeholder="Formato: [MC], [TF], [MATCH]..."/>
                </div>
              )}

              {activeTab === 'preview' && (
                <div className="h-[600px] overflow-y-auto space-y-6 pr-2 custom-scrollbar animate-fadeIn bg-white/5 p-6 rounded-2xl">
                  {previewableQuestions.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-neutral-600 italic"><p>Primero genera o ingresa preguntas.</p></div>
                  ) : (
                    <>
                      <div className="bg-[#9500FF] text-white p-4 rounded-xl mb-8 flex justify-between items-center shadow-lg">
                        <span className="font-bold uppercase text-xs tracking-tighter">Simulador de Estudiante - Blackboard Ultra</span>
                        <span className="bg-black/20 px-3 py-1 rounded-full text-[10px]">{previewableQuestions.length} Preguntas en este examen</span>
                      </div>
                      
                      {previewableQuestions.map((q, i) => (
                        <div key={q.id} className="bg-neutral-900/80 p-6 rounded-2xl border-l-4 border-l-[#9500FF] border border-neutral-800 shadow-sm">
                          <div className="flex justify-between mb-4">
                            <span className="text-[10px] font-black text-neutral-500 uppercase">Pregunta {i+1}</span>
                            <span className="text-[10px] text-neutral-500 italic">Tipo: {q.type}</span>
                          </div>
                          
                          <h4 className="text-white text-lg font-bold mb-6 leading-snug">{q.questionText}</h4>

                          {/* Renderizado dinámico según tipo */}
                          {q.type === QuestionType.MC && q.options && (
                            <div className="space-y-3">
                              {q.options.map(o => (
                                <label key={o.id} className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 cursor-pointer transition-colors border border-transparent hover:border-neutral-700">
                                  <input type="radio" name={q.id} checked={userAnswers[q.id] === o.id} onChange={() => handleUserSelect(q.id, o.id)} className="w-4 h-4 accent-[#9500FF]"/>
                                  <span className="text-sm text-neutral-300">{o.text}</span>
                                </label>
                              ))}
                            </div>
                          )}

                          {q.type === QuestionType.TF && q.options && (
                            <div className="flex gap-4">
                              {q.options.map(o => (
                                <button key={o.id} onClick={() => handleUserSelect(q.id, o.id)} className={`flex-1 py-3 rounded-xl border-2 transition-all font-bold text-xs ${userAnswers[q.id] === o.id ? 'bg-[#9500FF] border-[#9500FF] text-white' : 'border-neutral-700 text-neutral-500 hover:border-neutral-500'}`}>
                                  {o.text.toUpperCase()}
                                </button>
                              ))}
                            </div>
                          )}

                          {q.type === QuestionType.MA && q.options && (
                            <div className="space-y-3">
                              {q.options.map(o => (
                                <label key={o.id} className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 cursor-pointer transition-colors border border-transparent hover:border-neutral-700">
                                  <input type="checkbox" checked={((userAnswers[q.id] || []) as any[]).includes(o.id)} onChange={() => handleUserSelect(q.id, o.id, true)} className="w-4 h-4 accent-[#FDBA30] rounded"/>
                                  <span className="text-sm text-neutral-300">{o.text}</span>
                                </label>
                              ))}
                            </div>
                          )}

                          {q.type === QuestionType.MATCH && q.matches && (
                            <div className="space-y-4">
                              {q.matches.map((m) => (
                                <div key={m.id} className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                                  <div className="bg-neutral-800 p-3 rounded-lg text-xs text-neutral-200">{m.stimulus}</div>
                                  <select className="bg-neutral-950 border border-neutral-700 rounded-lg p-2 text-xs text-[#FDBA30] outline-none">
                                    <option>Seleccionar pareja...</option>
                                    {q.matches?.map(resp => <option key={resp.id}>{resp.response}</option>)}
                                  </select>
                                </div>
                              ))}
                            </div>
                          )}

                          {q.type === QuestionType.ESSAY && (
                            <textarea className="w-full bg-neutral-950 border border-neutral-700 rounded-xl p-4 text-sm text-white h-32 outline-none focus:border-[#9500FF]" placeholder="Escribe tu respuesta aquí..."/>
                          )}

                          {q.type === QuestionType.FIB && (
                            <p className="text-neutral-400 text-xs mt-2 italic">Completa los espacios en la pregunta de arriba.</p>
                          )}
                        </div>
                      ))}
                      
                      <div className="p-8 text-center bg-neutral-900 rounded-3xl border border-neutral-800 mt-10">
                        <p className="text-neutral-500 text-sm mb-4">Esta es una vista previa de cómo interactuará el estudiante.</p>
                        <button disabled className="px-8 py-3 bg-neutral-800 text-neutral-600 rounded-xl font-bold cursor-not-allowed">FINALIZAR INTENTO</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-6 sticky top-10">
          <div className="bg-neutral-950 rounded-3xl p-6 shadow-2xl border border-neutral-800 space-y-6">
            <h2 className="text-xl font-black text-white uppercase tracking-tighter">Publicar</h2>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-neutral-500 uppercase">Nombre del archivo</label>
              <input type="text" value={quizName} onChange={(e) => { setQuizName(e.target.value); setIsDownloadReady(false); }} className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-3 text-white text-sm focus:ring-1 focus:ring-[#9500FF] outline-none"/>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-neutral-500 uppercase">LMS Destino</label>
              <select value={selectedLms} onChange={(e) => setSelectedLms(e.target.value as LmsFormat)} className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-3 text-white text-sm focus:ring-1 focus:ring-[#9500FF] outline-none appearance-none">
                {LMS_FORMATS.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
            <div className="pt-2 space-y-3">
              <button onClick={handleGenerateQuiz} disabled={isProcessing || !inputText.trim()} className="w-full py-4 bg-white hover:bg-neutral-200 text-black font-black rounded-xl transition-all shadow-lg text-sm">
                {isProcessing ? 'PROCESANDO...' : 'REVALIDAR CONTENIDO'}
              </button>
              <button onClick={handleDownloadQuiz} disabled={!isDownloadReady || isDownloading} className="w-full py-4 bg-[#FDBA30] hover:bg-[#e0a82b] disabled:bg-neutral-800 disabled:text-neutral-600 text-black font-black rounded-xl transition-all shadow-xl flex items-center justify-center gap-2 text-sm">
                <DownloadIcon className="w-5 h-5" /> EXPORTAR PAQUETE (.ZIP)
              </button>
              <button onClick={handleDownloadExcel} disabled={!isDownloadReady || isDownloading} className="w-full py-4 bg-green-500 hover:bg-green-600 disabled:bg-neutral-800 disabled:text-neutral-600 text-white font-black rounded-xl transition-all shadow-xl flex items-center justify-center gap-2 text-sm">
                <DownloadIcon className="w-5 h-5" /> REVISIÓN EN EXCEL (.XLSX)
              </button>
            </div>
            {errors.length > 0 && (
              <div className="p-4 bg-red-500/10 border border-red-500/50 rounded-2xl">
                <p className="text-red-500 text-[10px] font-bold mb-1 uppercase">Errores de formato:</p>
                <ul className="text-[10px] text-red-400 list-disc list-inside space-y-1 opacity-80">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </div>
            )}
            {generationSuccessMessage && (
              <div className="p-4 bg-green-500/10 border border-green-500/50 rounded-2xl">
                <p className="text-green-500 text-[9px] font-black uppercase tracking-widest">{generationSuccessMessage}</p>
              </div>
            )}
          </div>
          <button onClick={() => setIsHelpModalOpen(true)} className="w-full py-4 bg-neutral-900 hover:bg-neutral-800 text-neutral-400 font-bold rounded-2xl border border-neutral-800 flex items-center justify-center gap-2 transition-all text-sm">
            <HelpIcon className="w-5 h-5" /> GUÍA DE ETIQUETAS
          </button>
        </div>
      </main>

      <footer className="w-full max-w-6xl mt-12 pb-10 text-center">
        <p className="text-neutral-900 text-[10px] font-black uppercase tracking-[0.2em] opacity-40">GENERADOR DE CUESTIONARIOS UPN • SIMULADOR INTEGRADO</p>
      </footer>
      <HelpModal isOpen={isHelpModalOpen} onClose={() => setIsHelpModalOpen(false)} />
    </div>
  );
};

export default App;
