
import React, { useState } from 'react';
import { INPUT_FORMAT_INSTRUCTIONS, LMS_UPLOAD_INSTRUCTIONS } from '../constants';
import { FormatInstruction } from '../types';
import { XMarkIcon, ClipboardIcon, CheckIcon } from './IconComponents';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  const [copySuccess, setCopySuccess] = useState(false);

  if (!isOpen) return null;

  const handleCopyInstructions = async () => {
    const textToCopy = `${INPUT_FORMAT_INSTRUCTIONS.general}\n\n` +
      INPUT_FORMAT_INSTRUCTIONS.types.map(type =>
        `Tipo: ${type.name}\nFormato: ${type.format}\nEjemplo:\n${type.example}`
      ).join('\n\n') +
      `\n\nNotas: ${INPUT_FORMAT_INSTRUCTIONS.notes || ''}`;

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch (err) {
      console.error('Error al copiar instrucciones: ', err);
      alert('Error al copiar instrucciones. Por favor, intente manualmente.');
    }
  };


  const renderInstructionSection = (instruction: FormatInstruction) => (
    <div key={instruction.name} className="mb-6">
      <div className="flex justify-between items-center mb-2">
        <h3 className="text-xl font-semibold text-[#9500FF]">{instruction.name}</h3>
        <button
            onClick={handleCopyInstructions}
            title="Copiar guía de formato de entrada al portapapeles"
            className="flex items-center text-sm px-3 py-1.5 bg-[#FDBA30] hover:bg-[#e0a82b] text-black rounded-md transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-[#FDBA30] focus:ring-opacity-70"
        >
            {copySuccess ? <CheckIcon className="w-4 h-4 mr-1.5" /> : <ClipboardIcon className="w-4 h-4 mr-1.5" />}
            {copySuccess ? '¡Copiado!' : 'Copiar Guía'}
        </button>
      </div>
      <p className="text-neutral-700 mb-3 whitespace-pre-line">{instruction.general}</p>
      {instruction.types.map((type, index) => (
        <div key={index} className="mb-3 p-3 bg-neutral-100 rounded-md shadow">
          <h4 className="font-semibold text-black">{type.name}</h4>
          <p className="text-sm text-neutral-700 mb-1 whitespace-pre-line">{type.format}</p>
          <p className="text-sm text-neutral-500 italic whitespace-pre-line">Ejemplo:</p>
          <pre className="text-xs bg-neutral-200 p-2 rounded-md overflow-x-auto custom-scrollbar">{type.example}</pre>
        </div>
      ))}
      {instruction.notes && <p className="text-sm text-neutral-700 mt-2 whitespace-pre-line">{instruction.notes}</p>}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center p-2 sm:p-4 z-50 transition-opacity duration-300 ease-in-out">
      <div className="bg-white p-5 sm:p-6 rounded-lg shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto custom-scrollbar">
        <div className="flex justify-between items-center mb-4 sticky top-0 bg-white py-2 border-b border-gray-200 z-10">
          <h2 className="text-2xl font-bold text-[#9500FF]">Ayuda e Instrucciones</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-[#9500FF] transition-colors" aria-label="Cerrar modal de ayuda">
            <XMarkIcon className="w-7 h-7" />
          </button>
        </div>

        <div className="mb-6">
          {renderInstructionSection(INPUT_FORMAT_INSTRUCTIONS)}
        </div>

        <div>
          <h3 className="text-xl font-semibold text-[#9500FF] mb-3">Instrucciones de Carga LMS</h3>
          {(Object.keys(LMS_UPLOAD_INSTRUCTIONS) as Array<keyof typeof LMS_UPLOAD_INSTRUCTIONS>).map((key) => (
             <div key={key} className="mb-4 p-3 bg-neutral-100 rounded-md shadow">
                <h4 className="font-semibold text-black">{key}</h4>
                <p className="text-sm text-neutral-700 whitespace-pre-line">{LMS_UPLOAD_INSTRUCTIONS[key]}</p>
             </div>
          ))}
        </div>
         <button
            onClick={onClose}
            className="mt-6 w-full bg-[#FDBA30] hover:bg-[#e0a82b] text-black font-semibold py-2.5 px-4 rounded-md transition duration-150 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#FDBA30] focus:ring-opacity-70"
          >
            Cerrar
          </button>
      </div>
    </div>
  );
};

export default HelpModal;
