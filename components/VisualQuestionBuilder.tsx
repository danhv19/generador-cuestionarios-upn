
import React, { useState } from 'react';
import { QuestionType } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { PlusCircleIcon, MinusCircleIcon } from './IconComponents';

interface VisualBuilderOption {
  id: string;
  text: string;
  isCorrect: boolean;
}

interface VisualBuilderMatchPair {
  id: string;
  stimulus: string;
  response: string;
}

interface VisualQuestionBuilderProps {
  onAddQuestion: (formattedQuestionText: string) => void;
}

const questionTypeToTag: { [key in QuestionType]?: string } = {
  [QuestionType.MC]: 'MC',
  [QuestionType.MA]: 'MA',
  [QuestionType.TF]: 'TF',
  [QuestionType.ESSAY]: 'ESSAY',
  [QuestionType.FIB]: 'FIB',
  [QuestionType.MATCH]: 'MATCH',
};

const VisualQuestionBuilder: React.FC<VisualQuestionBuilderProps> = ({ onAddQuestion }) => {
  const [selectedType, setSelectedType] = useState<QuestionType>(QuestionType.MC);
  const [questionText, setQuestionText] = useState<string>('');
  const [options, setOptions] = useState<VisualBuilderOption[]>([{ id: uuidv4(), text: '', isCorrect: false }]);
  const [tfCorrectAnswer, setTfCorrectAnswer] = useState<'True' | 'False'>('True');
  const [matches, setMatches] = useState<VisualBuilderMatchPair[]>([{ id: uuidv4(), stimulus: '', response: '' }]);
  const [distractors, setDistractors] = useState<string>(''); // comma-separated
  const [correctFeedback, setCorrectFeedback] = useState<string>('');
  const [incorrectFeedback, setIncorrectFeedback] = useState<string>('');

  const resetBuilderState = () => {
    // Don't reset selectedType, user might want to add multiple of same type
    setQuestionText('');
    setOptions([{ id: uuidv4(), text: '', isCorrect: false }]);
    setTfCorrectAnswer('True');
    setMatches([{ id: uuidv4(), stimulus: '', response: '' }]);
    setDistractors('');
    setCorrectFeedback('');
    setIncorrectFeedback('');
  };

  const handleAddOption = () => {
    setOptions([...options, { id: uuidv4(), text: '', isCorrect: false }]);
  };

  const handleRemoveOption = (id: string) => {
    setOptions(options.filter(opt => opt.id !== id));
  };

  const handleOptionChange = (id: string, field: keyof VisualBuilderOption, value: string | boolean) => {
    setOptions(options.map(opt => opt.id === id ? { ...opt, [field]: value } : opt));
  };
  
  const handleMcOptionCorrectChange = (id: string) => {
    if (selectedType === QuestionType.MC) {
      setOptions(options.map(opt => ({ ...opt, isCorrect: opt.id === id })));
    } else { // MA
       handleOptionChange(id, 'isCorrect', !options.find(o => o.id === id)?.isCorrect);
    }
  };


  const handleAddMatchPair = () => {
    setMatches([...matches, { id: uuidv4(), stimulus: '', response: '' }]);
  };

  const handleRemoveMatchPair = (id: string) => {
    setMatches(matches.filter(pair => pair.id !== id));
  };

  const handleMatchPairChange = (id: string, field: keyof VisualBuilderMatchPair, value: string) => {
    setMatches(matches.map(pair => pair.id === id ? { ...pair, [field]: value } : pair));
  };

  const formatQuestion = (): string => {
    if (!questionText.trim()) return ''; // Basic validation

    const tag = questionTypeToTag[selectedType] || selectedType; // Use mapped tag or fallback to selectedType itself (should ideally always be mapped)
    let formatted = `[${tag}]\n${questionText.trim()}\n`;

    switch (selectedType) {
      case QuestionType.MC:
      case QuestionType.MA:
        formatted += options.map(opt => `${opt.isCorrect ? '*' : ''}${opt.text.trim()}`).join('\n');
        break;
      case QuestionType.TF:
        // For TF, the parser expects the answer (True/False) on the next line, optionally starred.
        // The builder's tfCorrectAnswer holds "True" or "False".
        formatted += `${tfCorrectAnswer}*`; // Always mark as correct for parser.
        break;
      case QuestionType.FIB:
        // User types blanks in questionText directly. No specific answer fields here.
        // Example: "The capital of France is __Paris__."
        // The parser will extract answers from the questionText.
        break;
      case QuestionType.MATCH:
        formatted += matches.map(pair => `${pair.stimulus.trim()} / ${pair.response.trim()}`).join('\n');
        if (distractors.trim()) {
          const distractorList = distractors.split(',').map(d => d.trim()).filter(d => d);
          if (distractorList.length > 0) {
            formatted += '\n' + distractorList.map(d => `Distractor: ${d}`).join('\n');
          }
        }
        break;
      case QuestionType.ESSAY:
        // No additional parts needed after question text for ESSAY
        break;
    }
    
    formatted = formatted.trim(); // Trim trailing newline if any before adding feedback

    if (correctFeedback.trim()) {
      formatted += `\n[CORRECT_FEEDBACK]\n${correctFeedback.trim()}`;
    }
    if (incorrectFeedback.trim()) {
      formatted += `\n[INCORRECT_FEEDBACK]\n${incorrectFeedback.trim()}`;
    }
    return formatted;
  };

  const handleAddFormattedQuestion = () => {
    const formatted = formatQuestion();
    if (formatted) {
      onAddQuestion(formatted);
      resetBuilderState();
    } else {
      alert("El texto de la pregunta no puede estar vacío.");
    }
  };
  
  const questionTypeOptions = Object.values(QuestionType).filter(qt => qt !== QuestionType.UNKNOWN);


  return (
    <div className="mb-8 p-4 sm:p-6 bg-neutral-900 shadow-lg rounded-lg border border-neutral-700">
      <h2 className="text-xl font-semibold text-[#FDBA30] mb-4">Constructor Visual de Preguntas</h2>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <div>
          <label htmlFor="visualBuilderQuestionType" className="block text-sm font-medium text-slate-300 mb-1">
            Tipo de Pregunta
          </label>
          <select
            id="visualBuilderQuestionType"
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as QuestionType)}
            className="w-full p-2.5 bg-neutral-800 border border-neutral-600 rounded-md shadow-sm focus:ring-[#FDBA30] focus:border-[#FDBA30] text-gray-100"
          >
            {questionTypeOptions.map(qt => <option key={qt} value={qt}>{qt}</option>)}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="visualBuilderQuestionText" className="block text-sm font-medium text-slate-300 mb-1">
          Texto de la Pregunta
        </label>
        <textarea
          id="visualBuilderQuestionText"
          value={questionText}
          onChange={(e) => setQuestionText(e.target.value)}
          rows={3}
          className="w-full p-2.5 bg-neutral-800 border border-neutral-600 rounded-md shadow-sm focus:ring-[#FDBA30] focus:border-[#FDBA30] placeholder-neutral-500 text-gray-100 custom-scrollbar"
          placeholder={
            selectedType === QuestionType.FIB 
            ? "Ej: La capital de España es __Madrid__. Los colores primarios son [Rojo], [Amarillo] y [Azul]."
            : "Ingrese el texto de la pregunta aquí..."
          }
        />
         {selectedType === QuestionType.FIB && (
            <p className="text-xs text-neutral-400 mt-1">Para 'Completar Espacios', use __respuesta__ o [respuesta] para indicar los espacios en blanco directamente en el texto de la pregunta.</p>
        )}
      </div>

      {/* Dynamic fields based on selectedType */}
      <div className="mt-4 space-y-4">
        {(selectedType === QuestionType.MC || selectedType === QuestionType.MA) && (
          <div>
            <h3 className="text-md font-medium text-slate-300 mb-2">Opciones {selectedType === QuestionType.MC ? '(seleccione una correcta)' : '(seleccione una o más correctas)'}</h3>
            {options.map((opt, index) => (
              <div key={opt.id} className="flex items-center space-x-2 mb-2">
                <input
                  type="checkbox"
                  id={`option-correct-${opt.id}`}
                  checked={opt.isCorrect}
                  onChange={() => handleMcOptionCorrectChange(opt.id)}
                  className="form-checkbox h-5 w-5 text-[#FDBA30] bg-neutral-700 border-neutral-600 rounded focus:ring-[#FDBA30] focus:ring-offset-neutral-900"
                />
                <input
                  type="text"
                  value={opt.text}
                  onChange={(e) => handleOptionChange(opt.id, 'text', e.target.value)}
                  placeholder={`Texto de la opción ${index + 1}`}
                  className="flex-grow p-2 bg-neutral-800 border border-neutral-600 rounded-md text-gray-100 placeholder-neutral-500"
                />
                <button
                  onClick={() => handleRemoveOption(opt.id)}
                  disabled={options.length <= 1}
                  className="p-1.5 text-red-500 hover:text-red-400 disabled:text-neutral-600 disabled:cursor-not-allowed"
                  aria-label="Eliminar opción"
                >
                  <MinusCircleIcon className="w-6 h-6" />
                </button>
              </div>
            ))}
            <button
              onClick={handleAddOption}
              className="mt-1 flex items-center space-x-1.5 text-sm px-3 py-1.5 bg-neutral-700 hover:bg-neutral-600 text-[#FDBA30] rounded-md transition-colors"
            >
              <PlusCircleIcon className="w-5 h-5" />
              <span>Agregar Opción</span>
            </button>
          </div>
        )}

        {selectedType === QuestionType.TF && (
          <div>
            <h3 className="text-md font-medium text-slate-300 mb-2">Respuesta Correcta</h3>
            <div className="flex space-x-4">
              <label className="flex items-center space-x-2 text-slate-300">
                <input
                  type="radio"
                  name="tfCorrectAnswer"
                  value="True"
                  checked={tfCorrectAnswer === 'True'}
                  onChange={() => setTfCorrectAnswer('True')}
                  className="form-radio h-4 w-4 text-[#FDBA30] bg-neutral-700 border-neutral-600 focus:ring-[#FDBA30] focus:ring-offset-neutral-900"
                />
                <span>Verdadero</span>
              </label>
              <label className="flex items-center space-x-2 text-slate-300">
                <input
                  type="radio"
                  name="tfCorrectAnswer"
                  value="False"
                  checked={tfCorrectAnswer === 'False'}
                  onChange={() => setTfCorrectAnswer('False')}
                  className="form-radio h-4 w-4 text-[#FDBA30] bg-neutral-700 border-neutral-600 focus:ring-[#FDBA30] focus:ring-offset-neutral-900"
                />
                <span>Falso</span>
              </label>
            </div>
          </div>
        )}

        {selectedType === QuestionType.MATCH && (
          <div>
            <h3 className="text-md font-medium text-slate-300 mb-2">Pares de Coincidencia (Estímulo / Respuesta)</h3>
            {matches.map((pair, index) => (
              <div key={pair.id} className="flex items-start md:items-center space-x-2 mb-2 flex-col md:flex-row">
                <input
                  type="text"
                  value={pair.stimulus}
                  onChange={(e) => handleMatchPairChange(pair.id, 'stimulus', e.target.value)}
                  placeholder={`Estímulo ${index + 1}`}
                  className="w-full md:w-1/2 p-2 bg-neutral-800 border border-neutral-600 rounded-md text-gray-100 placeholder-neutral-500 mb-1 md:mb-0"
                />
                <span className="text-slate-400 hidden md:block">/</span>
                <input
                  type="text"
                  value={pair.response}
                  onChange={(e) => handleMatchPairChange(pair.id, 'response', e.target.value)}
                  placeholder={`Respuesta ${index + 1}`}
                  className="w-full md:w-1/2 p-2 bg-neutral-800 border border-neutral-600 rounded-md text-gray-100 placeholder-neutral-500"
                />
                <button
                  onClick={() => handleRemoveMatchPair(pair.id)}
                  disabled={matches.length <= 1}
                  className="p-1.5 text-red-500 hover:text-red-400 disabled:text-neutral-600 disabled:cursor-not-allowed self-end md:self-center"
                  aria-label="Eliminar par"
                >
                  <MinusCircleIcon className="w-6 h-6" />
                </button>
              </div>
            ))}
             <button
              onClick={handleAddMatchPair}
              className="mt-1 flex items-center space-x-1.5 text-sm px-3 py-1.5 bg-neutral-700 hover:bg-neutral-600 text-[#FDBA30] rounded-md transition-colors"
            >
              <PlusCircleIcon className="w-5 h-5" />
              <span>Agregar Par</span>
            </button>
            <div className="mt-3">
              <label htmlFor="visualBuilderDistractors" className="block text-sm font-medium text-slate-300 mb-1">
                Distractores (opcional, separados por coma)
              </label>
              <input
                type="text"
                id="visualBuilderDistractors"
                value={distractors}
                onChange={(e) => setDistractors(e.target.value)}
                className="w-full p-2 bg-neutral-800 border border-neutral-600 rounded-md text-gray-100 placeholder-neutral-500"
                placeholder="Ej: Distractor A, Distractor B"
              />
            </div>
          </div>
        )}
      </div>

       {/* Feedback Fields */}
       <div className="mt-6 border-t border-neutral-700 pt-4 space-y-3">
          <div>
            <label htmlFor="visualBuilderCorrectFeedback" className="block text-sm font-medium text-slate-300 mb-1">
              Retroalimentación Correcta (Opcional)
            </label>
            <textarea
              id="visualBuilderCorrectFeedback"
              value={correctFeedback}
              onChange={(e) => setCorrectFeedback(e.target.value)}
              rows={2}
              className="w-full p-2.5 bg-neutral-800 border border-neutral-600 rounded-md shadow-sm focus:ring-[#FDBA30] focus:border-[#FDBA30] placeholder-neutral-500 text-gray-100 custom-scrollbar"
              placeholder="Ingrese retroalimentación para respuestas correctas..."
            />
          </div>
          <div>
            <label htmlFor="visualBuilderIncorrectFeedback" className="block text-sm font-medium text-slate-300 mb-1">
              Retroalimentación Incorrecta (Opcional)
            </label>
            <textarea
              id="visualBuilderIncorrectFeedback"
              value={incorrectFeedback}
              onChange={(e) => setIncorrectFeedback(e.target.value)}
              rows={2}
              className="w-full p-2.5 bg-neutral-800 border border-neutral-600 rounded-md shadow-sm focus:ring-[#FDBA30] focus:border-[#FDBA30] placeholder-neutral-500 text-gray-100 custom-scrollbar"
              placeholder="Ingrese retroalimentación para respuestas incorrectas..."
            />
          </div>
        </div>

      <button
        onClick={handleAddFormattedQuestion}
        className="mt-6 w-full flex items-center justify-center space-x-2 px-4 py-2.5 bg-[#FDBA30] hover:bg-[#e0a82b] text-black font-semibold rounded-md shadow-md transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-black focus:ring-opacity-70"
      >
        <PlusCircleIcon className="w-5 h-5" />
        <span>Agregar Pregunta al Área de Texto</span>
      </button>
    </div>
  );
};

export default VisualQuestionBuilder;
