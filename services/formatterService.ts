
import { ParsedQuiz, QuestionType, LmsFormat } from '../types';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import katex from 'katex';

const MATH_RE = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
const htmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const latexToMathML = (tex: string, display: boolean): string => {
  const html = katex.renderToString(tex, { output: 'mathml', displayMode: display, throwOnError: true, strict: 'ignore' });
  const m = html.match(/<math[\s\S]*<\/math>/);
  if (!m) throw new Error('sin MathML');
  return m[0].replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/<\/?semantics>/g, '');
};

// Convierte un texto con LaTeX en HTML con MathML. Si una fórmula falla, la deja como texto.
const textWithMath = (text: string | undefined): string => {
  if (typeof text !== 'string') return '';
  let out = '', last = 0, m: RegExpExecArray | null;
  MATH_RE.lastIndex = 0;
  while ((m = MATH_RE.exec(text)) !== null) {
    out += htmlEsc(text.slice(last, m.index));
    const display = m[2] !== undefined;
    const tex = (m[1] ?? m[2]).trim();
    try { out += latexToMathML(tex, display); } catch { out += htmlEsc(m[0]); }
    last = m.index + m[0].length;
  }
  return out + htmlEsc(text.slice(last));
};

const sanitizeForXml = (text: string | undefined): string => {
  if (typeof text !== 'string') return '';
  let cleaned = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, '');
  return cleaned.replace(/[<>&"']/g, (match) => {
    switch (match) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '"': return '&quot;';
      case "'": return '&apos;';
      default: return match;
    }
  });
};

const getCurrentUtcTimestamp = (): string => {
  const now = new Date();
  return now.getUTCFullYear() +
    '-' + ('0' + (now.getUTCMonth() + 1)).slice(-2) +
    '-' + ('0' + now.getUTCDate()).slice(-2) +
    ' ' + ('0' + now.getUTCHours()).slice(-2) +
    ':' + ('0' + now.getUTCMinutes()).slice(-2) +
    ':' + ('0' + now.getUTCSeconds()).slice(-2) + 'Z';
};

const formatForMoodleGIFT = (quiz: ParsedQuiz): string => {
  return quiz.questions.map(q => {
    const title = (q.title || q.id).replace(/\n/g, ' ').replace(/[:{}=~#]/g, '\\$&');
    let questionText = q.questionText.replace(/[:{}=~#]/g, '\\$&');

    let giftString = `::${title}::[html]${questionText}{\n`;
    switch (q.type) {
      case QuestionType.MC:
        q.options?.forEach(opt => {
          const optionText = opt.text.replace(/[:{}=~#]/g, '\\$&');
          giftString += `  ${opt.isCorrect ? '=' : '~'}${optionText}\n`;
        });
        break;
      case QuestionType.MA:
        const correctOptions = q.options?.filter(opt => opt.isCorrect) || [];
        const incorrectOptions = q.options?.filter(opt => !opt.isCorrect) || [];
        const correctPercentage = correctOptions.length > 0 ? (100 / correctOptions.length).toFixed(2) : 0;
        
        correctOptions.forEach(opt => {
          const optionText = opt.text.replace(/[:{}=~#]/g, '\\$&');
          giftString += `  ~%${correctPercentage}%${optionText}\n`;
        });
        incorrectOptions.forEach(opt => {
          const optionText = opt.text.replace(/[:{}=~#]/g, '\\$&');
          giftString += `  ~%-100%${optionText}\n`; 
        });
        break;
      case QuestionType.TF:
        const correctTFOption = q.options?.find(opt => opt.isCorrect);
        if (correctTFOption) {
          giftString += `  ${correctTFOption.text.toUpperCase().startsWith('T') ? 'T' : 'F'}\n`;
        } else {
          giftString += `  T\n`;
        }
        break;
      case QuestionType.ESSAY:
        giftString += '  \n'; 
        break;
      case QuestionType.FIB:
        q.correctAnswers?.forEach(ans => {
          const answerText = ans.replace(/[:{}=~#]/g, '\\$&');
          giftString += `  =${answerText}\n`;
        });
        break;
      case QuestionType.MATCH:
        q.matches?.forEach(pair => {
          const stimulusText = pair.stimulus.replace(/[:{}=~#]/g, '\\$&');
          const responseText = pair.response.replace(/[:{}=~#]/g, '\\$&');
          giftString += `  =${stimulusText} -> ${responseText}\n`;
        });
        break;
      default:
        return `// Unsupported type: ${q.type}\n`;
    }

    let generalFeedbackForGIFT = '';
    if (q.correctFeedback) generalFeedbackForGIFT += `Correct: ${q.correctFeedback.replace(/[:{}=~#]/g, '\\$&')} `;
    if (q.incorrectFeedback) generalFeedbackForGIFT += `Incorrect: ${q.incorrectFeedback.replace(/[:{}=~#]/g, '\\$&')}`;
    if (generalFeedbackForGIFT.trim()) giftString += `  #### ${generalFeedbackForGIFT.trim()}\n`;

    giftString += '}\n';
    return giftString;
  }).join('\n');
};

const _generateBlackboardImsManifestXmlContent = (): string => {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="man00001">
  <organization default="toc00001">
    <tableofcontents identifier="toc00001"/>
  </organization>
  <resources>
    <resource baseurl="res00001" file="res00001.dat" identifier="res00001" type="assessment/x-bb-pool"/>
  </resources>
</manifest>`;
};

const _generateBlackboardPoolXmlContent = (quiz: ParsedQuiz): string => {
  const timestamp = getCurrentUtcTimestamp();
  const poolDatesXml = `<DATES><CREATED value="${timestamp}" /><UPDATED value="${timestamp}" /></DATES>`;
  let questionListXml = '';
  let questionDetailsXml = '';

  quiz.questions.forEach((q, index) => {
    const questionId = `q${index + 1}`;
    let bbQuestionClass = '';
    let currentQuestionXml = '';
    const questionDatesXml = `<DATES><CREATED value="${timestamp}" /><UPDATED value="${timestamp}" /></DATES>`;
    const bodyXml = `<BODY><TEXT>${sanitizeForXml(textWithMath(q.questionText))}</TEXT><FLAGS value="true"><ISHTML value="true" /><ISNEWLINELITERAL /></FLAGS></BODY>`;
    
    const correctFb = q.correctFeedback ? sanitizeForXml(textWithMath(q.correctFeedback)) : 'Correcto';
    const incorrectFb = q.incorrectFeedback ? sanitizeForXml(textWithMath(q.incorrectFeedback)) : 'Incorrecto';
    const feedbackXml = `<FEEDBACK_WHEN_CORRECT>${correctFb}</FEEDBACK_WHEN_CORRECT><FEEDBACK_WHEN_INCORRECT>${incorrectFb}</FEEDBACK_WHEN_INCORRECT>`;

    switch (q.type) {
      case QuestionType.MC:
        bbQuestionClass = 'QUESTION_MULTIPLECHOICE';
        currentQuestionXml = `<QUESTION_MULTIPLECHOICE id="${questionId}">${questionDatesXml}${bodyXml}`;
        let mcAnswersXml = '';
        let mcCorrectAnswerId = '';
        q.options?.forEach((opt, optIndex) => {
          const answerId = `${questionId}_a${optIndex + 1}`;
          mcAnswersXml += `<ANSWER id="${answerId}" position="${optIndex + 1}">${questionDatesXml}<TEXT>${sanitizeForXml(textWithMath(opt.text))}</TEXT></ANSWER>`;
          if (opt.isCorrect && !mcCorrectAnswerId) mcCorrectAnswerId = answerId;
        });
        currentQuestionXml += mcAnswersXml;
        currentQuestionXml += `<GRADABLE>${feedbackXml}<CORRECTANSWER answer_id="${mcCorrectAnswerId || (questionId + '_a1')}" /></GRADABLE></QUESTION_MULTIPLECHOICE>`;
        break;

      case QuestionType.MA:
        bbQuestionClass = 'QUESTION_MULTIPLEANSWER';
        currentQuestionXml = `<QUESTION_MULTIPLEANSWER id="${questionId}">${questionDatesXml}${bodyXml}`;
        let maAnswersXml = '';
        let maCorrectAnswersTags = '';
        q.options?.forEach((opt, optIndex) => {
          const answerId = `${questionId}_a${optIndex + 1}`;
          maAnswersXml += `<ANSWER id="${answerId}" position="${optIndex + 1}">${questionDatesXml}<TEXT>${sanitizeForXml(textWithMath(opt.text))}</TEXT></ANSWER>`;
          if (opt.isCorrect) {
            maCorrectAnswersTags += `<CORRECTANSWER answer_id="${answerId}" />`;
          }
        });
        currentQuestionXml += maAnswersXml;
        currentQuestionXml += `<GRADABLE>${feedbackXml}${maCorrectAnswersTags}</GRADABLE></QUESTION_MULTIPLEANSWER>`;
        break;
      
      case QuestionType.TF:
        bbQuestionClass = 'QUESTION_TRUEFALSE'; 
        currentQuestionXml = `<QUESTION_TRUEFALSE id="${questionId}">${questionDatesXml}${bodyXml}`;
        const trueId = `${questionId}_t`;
        const falseId = `${questionId}_f`;
        currentQuestionXml += `<ANSWER id="${trueId}" position="1">${questionDatesXml}<TEXT>True</TEXT></ANSWER>`;
        currentQuestionXml += `<ANSWER id="${falseId}" position="2">${questionDatesXml}<TEXT>False</TEXT></ANSWER>`;
        
        const isTrueCorrect = q.options?.find(o => o.text === "True")?.isCorrect;
        currentQuestionXml += `<GRADABLE>${feedbackXml}<CORRECTANSWER answer_id="${isTrueCorrect ? trueId : falseId}" /></GRADABLE></QUESTION_TRUEFALSE>`;
        break;

      case QuestionType.MATCH:
        bbQuestionClass = 'QUESTION_MATCH';
        currentQuestionXml = `<QUESTION_MATCH id="${questionId}">${questionDatesXml}${bodyXml}`;
        let mAnswers = '';
        let mChoices = '';
        let mCorrects = '';
        q.matches?.forEach((pair, pIdx) => {
            const aId = `${questionId}_a${pIdx + 1}`;
            const cId = `${questionId}_c${pIdx + 1}`;
            mAnswers += `<ANSWER id="${aId}" position="${pIdx + 1}">${questionDatesXml}<TEXT>${sanitizeForXml(textWithMath(pair.stimulus))}</TEXT></ANSWER>`;
            mChoices += `<CHOICE id="${cId}" position="${pIdx + 1}">${questionDatesXml}<TEXT>${sanitizeForXml(textWithMath(pair.response))}</TEXT></CHOICE>`;
            mCorrects += `<CORRECTANSWER answer_id="${aId}" choice_id="${cId}" />`;
        });
        currentQuestionXml += mAnswers + mChoices;
        currentQuestionXml += `<GRADABLE>${feedbackXml}${mCorrects}</GRADABLE></QUESTION_MATCH>`;
        break;

      default:
        return; 
    }
    questionListXml += `<QUESTION id="${questionId}" class="${bbQuestionClass}" />\n`;
    questionDetailsXml += currentQuestionXml + '\n';
  });

  return `<?xml version="1.0" encoding="utf-8"?>
<POOL>
  <COURSEID value="IMPORT" />
  <TITLE value="${sanitizeForXml(quiz.name)}" />
  <DESCRIPTION><TEXT>Generado por Quiz Forge UPN</TEXT></DESCRIPTION>
  ${poolDatesXml}
  <QUESTIONLIST>${questionListXml}</QUESTIONLIST>
  ${questionDetailsXml}
</POOL>`;
};

export const formatQuiz = async (quiz: ParsedQuiz, format: LmsFormat): Promise<{ content: string | Blob, filename: string, mimeType: string }> => {
  const safeName = quiz.name.replace(/[^a-z0-9_.-]/gi, '_').slice(0, 50) || 'quiz';
  if (format === LmsFormat.BLACKBOARD) {
    const zip = new JSZip();
    zip.file('res00001.dat', _generateBlackboardPoolXmlContent(quiz));
    zip.file('imsmanifest.xml', _generateBlackboardImsManifestXmlContent());
    return { content: await zip.generateAsync({ type: 'blob' }), filename: `${safeName}.zip`, mimeType: 'application/zip' };
  }
  return { content: formatForMoodleGIFT(quiz), filename: `${safeName}.gift`, mimeType: 'text/plain' };
};

export const exportToExcelXlsx = (quiz: ParsedQuiz): Blob => {
  const headers = [
    "Nro", "Tipo", "Pregunta", 
    "Item 1", "Item 2", "Item 3", "Item 4", "Item 5", "Item 6", 
    "Feedback Correcto", "Feedback Incorrecto", "Bloque Raw (Autogenerado)"
  ];
  
  const rows = quiz.questions.map((q, index) => {
    const nro = index + 1;
    const getShortType = (type: QuestionType) => {
      switch (type) {
        case QuestionType.MC: return 'MC';
        case QuestionType.MA: return 'MA';
        case QuestionType.TF: return 'TF';
        case QuestionType.FIB: return 'FIB';
        case QuestionType.MATCH: return 'MATCH';
        case QuestionType.ESSAY: return 'ESSAY';
        default: return 'UNKNOWN';
      }
    };
    
    const tipo = `[${getShortType(q.type)}]`;
    const pregunta = q.questionText || "";
    
    let items = ["", "", "", "", "", ""];
    
    if (q.type === QuestionType.MATCH) {
      if (q.matches) {
        q.matches.slice(0, 6).forEach((m, i) => {
          items[i] = `${m.stimulus} -> ${m.response}`;
        });
      }
    } else if (q.type === QuestionType.FIB) {
      if (q.correctAnswers) {
        q.correctAnswers.slice(0, 6).forEach((ans, i) => {
          items[i] = `*${ans}`;
        });
      }
    } else if (q.type === QuestionType.ESSAY) {
      // Nothing for essay items
    } else {
      if (q.options) {
        q.options.slice(0, 6).forEach((opt, i) => {
          items[i] = `${opt.isCorrect ? '*' : ''}${opt.text}`;
        });
      }
    }
    
    const fbCorrect = q.correctFeedback || "";
    const fbIncorrect = q.incorrectFeedback || "";
    
    return [nro, tipo, pregunta, ...items, fbCorrect, fbIncorrect];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  
  // Set formula for "Bloque Raw (Autogenerado)" and styles
  rows.forEach((_row, idx) => {
    const rowNum = idx + 2;
    ws[`L${rowNum}`] = { 
      t: 's',
      f: `B${rowNum}&CHAR(10)&C${rowNum}` +
         `&IF(D${rowNum}="","",CHAR(10)&IF(LEFT(D${rowNum},1)="*",D${rowNum},"~"&D${rowNum}))` +
         `&IF(E${rowNum}="","",CHAR(10)&IF(LEFT(E${rowNum},1)="*",E${rowNum},"~"&E${rowNum}))` +
         `&IF(F${rowNum}="","",CHAR(10)&IF(LEFT(F${rowNum},1)="*",F${rowNum},"~"&F${rowNum}))` +
         `&IF(G${rowNum}="","",CHAR(10)&IF(LEFT(G${rowNum},1)="*",G${rowNum},"~"&G${rowNum}))` +
         `&IF(H${rowNum}="","",CHAR(10)&IF(LEFT(H${rowNum},1)="*",H${rowNum},"~"&H${rowNum}))` +
         `&IF(I${rowNum}="","",CHAR(10)&IF(LEFT(I${rowNum},1)="*",I${rowNum},"~"&I${rowNum}))` +
         `&IF(J${rowNum}="","",CHAR(10)&"[CORRECT_FEEDBACK]"&CHAR(10)&J${rowNum})` +
         `&IF(K${rowNum}="","",CHAR(10)&"[INCORRECT_FEEDBACK]"&CHAR(10)&K${rowNum})&CHAR(10)`
    };
  });
  
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:L1');
  range.e.c = 11; // L column
  ws['!ref'] = XLSX.utils.encode_range(range);

  // Styling
  ws['!cols'] = [
    { wch: 5 }, // Nro
    { wch: 10 }, // Tipo
    { wch: 40 }, // Pregunta
    { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, // Items 1-6
    { wch: 30 }, // FB Correcto
    { wch: 30 }, // FB Incorrecto
    { wch: 50 }  // Bloque Raw
  ];
  
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      if (!ws[cellRef]) ws[cellRef] = { t: 's', v: '' };
      if (!ws[cellRef].s) ws[cellRef].s = {};
      ws[cellRef].s = { alignment: { wrapText: true, vertical: "top" } };
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Revisión");
  
  const wbout = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

