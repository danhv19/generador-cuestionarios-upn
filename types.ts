
export enum QuestionType {
  MC = 'Multiple Choice',
  MA = 'Multiple Answer',
  TF = 'True/False',
  ESSAY = 'Essay',
  FIB = 'Fill in the Blank',
  MATCH = 'Matching',
  UNKNOWN = 'Unknown',
}

export interface AnswerOption {
  id: string;
  text: string;
  isCorrect: boolean;
  feedback?: string;
}

export interface MatchPair {
  id: string;
  stimulus: string;
  response: string;
}

export interface Question {
  id: string;
  rawText: string;
  type: QuestionType;
  title?: string;
  questionText: string;
  options?: AnswerOption[];
  // For FIB, correct answers can be an array if multiple blanks
  correctAnswers?: string[]; // Could store extracted blank answers for FIB
  matches?: MatchPair[];
  distractors?: string[]; // Distractors for matching (responses)
  points?: number;
  generalFeedback?: string;
  correctFeedback?: string;
  incorrectFeedback?: string;
}

export interface ParsedQuiz {
  name: string;
  questions: Question[];
  errors: string[];
}

export enum LmsFormat {
  BLACKBOARD = 'Blackboard (Text/Pool)',
  MOODLE_GIFT = 'Moodle (GIFT)',
  CANVAS_QTI = 'Canvas (QTI 1.2 XML)',
}

export interface FormatInstruction {
  name: string;
  general: string;
  types: Array<{
    name: QuestionType | string;
    format: string;
    example: string;
  }>;
  notes?: string;
}