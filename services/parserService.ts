
import { Question, AnswerOption, ParsedQuiz, QuestionType, MatchPair } from '../types';
import { v4 as uuidv4 } from 'uuid';

const cleanText = (text: string): string => text.trim().replace(/\r\n?/g, '\n');

const parseQuestionBlock = (block: string, questionNumber: number): Question | null => {
  const lines = block.split('\n').map(line => line.trimStart().replace(/\r$/,'')).filter(line => line && !line.startsWith('//'));
  if (lines.length === 0) return null;

  let type = QuestionType.UNKNOWN;
  let questionText = '';
  const options: AnswerOption[] = [];
  const matches: MatchPair[] = [];
  const correctAnswersFIB: string[] = [];

  const typeTagMatch = lines[0].trim().match(/^\[\[?(MC|MA|TF|ESSAY|FIB|MATCH)\]?\]/i);
  let currentLineIndex = 0;
  if (typeTagMatch) {
    const tag = typeTagMatch[1].toUpperCase();
    if (tag === 'MC') type = QuestionType.MC;
    else if (tag === 'MA') type = QuestionType.MA;
    else if (tag === 'TF') type = QuestionType.TF;
    else if (tag === 'ESSAY') type = QuestionType.ESSAY;
    else if (tag === 'FIB') type = QuestionType.FIB;
    else if (tag === 'MATCH') type = QuestionType.MATCH;
    currentLineIndex = 1;
  }

  // Extraer texto de la pregunta
  const questionTextParts: string[] = [];
  for (let i = currentLineIndex; i < lines.length; i++) {
    const line = lines[i].trim();
    // Detenerse si encontramos una opción, tag de feedback o el inicio de las respuestas
    if (/^\*/.test(line) || 
        /^~/.test(line) ||
        /^[\*~]?\s*(True|False)\*?$/i.test(line) || 
        /^\[(CORRECT_FEEDBACK|INCORRECT_FEEDBACK)\]$/i.test(line) ||
        (type === QuestionType.MATCH && (line.includes('/') || line.includes('->'))) ||
        (type === QuestionType.MATCH && /^Distractor:/i.test(line))
    ) {
      break;
    }
    questionTextParts.push(lines[i].trim());
    currentLineIndex = i + 1;
  }
  questionText = questionTextParts.join(' ').trim();

  // Procesar Opciones según el tipo
  if (type === QuestionType.MC || type === QuestionType.MA) {
    for (let i = currentLineIndex; i < lines.length; i++) {
      let line = lines[i].trim();
      if (/^\[(CORRECT_FEEDBACK|INCORRECT_FEEDBACK)\]$/i.test(line)) break;
      
      const isCorrect = line.startsWith('*') || line.endsWith('*');
      const text = line.replace(/^[\*~]\s*/, '').replace(/\*$/, '').trim();
      
      if (text) {
        options.push({ id: uuidv4(), text, isCorrect });
      }
      currentLineIndex = i + 1;
    }
  } else if (type === QuestionType.TF) {
    for (let i = currentLineIndex; i < lines.length; i++) {
      const line = lines[i].trim();
      if (/^\[(CORRECT_FEEDBACK|INCORRECT_FEEDBACK)\]$/i.test(line)) break;
      
      const isTrue = /^[\*~]?\s*True\*?$/i.test(line);
      const isFalse = /^[\*~]?\s*False\*?$/i.test(line);
      
      if (isTrue || isFalse) {
        const isCorrect = line.startsWith('*') || line.endsWith('*');
        options.push({ 
          id: uuidv4(), 
          text: isTrue ? "True" : "False", 
          isCorrect 
        });
      }
      currentLineIndex = i + 1;
    }
    // Asegurar que existan ambas opciones si solo se detectó una
    if (options.length === 1) {
      // Si solo se dio una línea (ej. "True" o "FALSE" sin asterisco), esa es la respuesta correcta
      options[0].isCorrect = true;
      const existing = options[0].text;
      options.push({ 
        id: uuidv4(), 
        text: existing === "True" ? "False" : "True", 
        isCorrect: false 
      });
    }
  } else if (type === QuestionType.MATCH) {
    for (let i = currentLineIndex; i < lines.length; i++) {
      const line = lines[i].trim();
      if (/^\[(CORRECT_FEEDBACK|INCORRECT_FEEDBACK)\]$/i.test(line)) break;
      
      // Se corrigió el error de sintaxis escapando el guión o usando un grupo alternativo
      const match = line.match(/^(.*?)\s*(?:\/|->)\s*(.*)/);
      if (match) {
        matches.push({ id: uuidv4(), stimulus: match[1].replace(/^~/, '').trim(), response: match[2].trim() });
      }
      currentLineIndex = i + 1;
    }
  }

  // Parsear Feedback
  let correctFeedback = '';
  let incorrectFeedback = '';
  let activeFeedback: 'correct' | 'incorrect' | null = null;

  for (let i = currentLineIndex; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.toUpperCase() === '[CORRECT_FEEDBACK]') {
      activeFeedback = 'correct';
      continue;
    }
    if (line.toUpperCase() === '[INCORRECT_FEEDBACK]') {
      activeFeedback = 'incorrect';
      continue;
    }
    
    if (activeFeedback === 'correct') correctFeedback += (correctFeedback ? ' ' : '') + line;
    if (activeFeedback === 'incorrect') incorrectFeedback += (incorrectFeedback ? ' ' : '') + line;
  }

  // Manejo de FIB (Espacios en blanco)
  if (type === QuestionType.FIB) {
    const blankRegex = /__([\s\S]*?)__|(?<!\\)\x5B([\s\S]*?)(?<!\\)\x5D/g;
    let matchResult;
    let processedText = questionText;
    while ((matchResult = blankRegex.exec(questionText)) !== null) {
      correctAnswersFIB.push(matchResult[1] || matchResult[2]);
      processedText = processedText.replace(matchResult[0], '__________');
    }
    questionText = processedText;
  }

  return {
    id: uuidv4(),
    rawText: block,
    type,
    title: `Pregunta ${questionNumber}`,
    questionText,
    options: options.length > 0 ? options : undefined,
    correctAnswers: correctAnswersFIB.length > 0 ? correctAnswersFIB : undefined,
    matches: matches.length > 0 ? matches : undefined,
    correctFeedback: correctFeedback.trim() || undefined,
    incorrectFeedback: incorrectFeedback.trim() || undefined,
  };
};

export const parseQuizText = (text: string, quizName: string): ParsedQuiz => {
  let cleanedText = cleanText(text);
  
  // Si el texto fue copiado de una columna de Excel, las celdas multilinea se entrecomillan
  // Separamos explícitamente las celdas contiguas con doble salto de línea para que se detecten como bloques distintos.
  cleanedText = cleanedText.replace(/"\n"/g, '"\n\n"');
  
  const blocks = cleanedText.split(/\n\s*\n/).map(b => b.trim()).filter(b => b);
  const questions: Question[] = [];
  const errors: string[] = [];
  
  blocks.forEach((block, index) => {
    try {
      // Limpiar formato de celda de Excel si el bloque está completamente entrecomillado
      if (block.startsWith('"') && block.endsWith('"')) {
        block = block.substring(1, block.length - 1).replace(/""/g, '"');
      }
      
      const question = parseQuestionBlock(block, questions.length + 1);
      if (question) questions.push(question);
    } catch (e) {
      errors.push(`Error en bloque ${index + 1}: ${(e as Error).message}`);
    }
  });

  return { name: quizName, questions, errors };
};
