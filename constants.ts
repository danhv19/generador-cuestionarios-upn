
import { QuestionType, LmsFormat, FormatInstruction } from './types';

export const LMS_FORMATS = [
  { id: LmsFormat.BLACKBOARD, name: 'Blackboard (Paquete .zip)' },
  { id: LmsFormat.MOODLE_GIFT, name: 'Moodle (GIFT)' },
  { id: LmsFormat.CANVAS_QTI, name: 'Canvas (QTI .zip)' },
];

export const INPUT_FORMAT_INSTRUCTIONS: FormatInstruction = {
  name: "Guía de Formato de Entrada",
  general: "Ingrese cada pregunta como un bloque de texto. Separe las preguntas con al menos una línea vacía. Las líneas que comienzan con // se ignoran como comentarios.",
  types: [
    {
      name: QuestionType.MC,
      format: "Comience con [MC] (opcional si está claro). Texto de la pregunta en la siguiente línea. Cada opción en una nueva línea. Marque la(s) respuesta(s) correcta(s) comenzando la línea con un asterisco (*).",
      example: `[MC]\nWhat is the capital of France?\n*Paris\nBerlin\nRome`
    },
    {
      name: QuestionType.MA,
      format: "Comience con [MA]. Similar a MC, pero múltiples opciones pueden marcarse con un asterisco (*).",
      example: `[MA]\nWhich are primary colors?\n*Red\nYellow\n*Blue\n*Green` // Note: Original example had Green as correct, standard primary colors are R,Y,B. Keeping example as is.
    },
    {
      name: QuestionType.TF,
      format: "Comience con [TF] (opcional si está claro). Texto de la pregunta en la siguiente línea. En la siguiente línea, escriba 'True' o 'False' (sin distinción entre mayúsculas y minúsculas). Si esta es la respuesta correcta, puede marcarla opcionalmente con un asterisco (p. ej., 'True*' o 'FALSE'). Si se proporcionan ambas opciones Verdadero y Falso en líneas separadas, una debe marcarse con *.",
      example: `[TF]\nThe sky is blue.\nTrue*\n\n[TF]\nThe earth is flat.\nFALSE`
    },
    {
      name: QuestionType.ESSAY,
      format: "Comience con [ESSAY]. Texto de la pregunta en la siguiente línea.",
      example: `[ESSAY]\nDescribe the process of photosynthesis.`
    },
    {
      name: QuestionType.FIB,
      format: "Comience con [FIB]. Use guiones bajos dobles __respuesta__ o corchetes [respuesta] para denotar espacios en blanco en el texto de la pregunta. El texto dentro de los guiones bajos/corchetes es la respuesta.",
      example: `[FIB]\nThe capital of Spain is __Madrid__. Water is [H2O].`
    },
    {
      name: QuestionType.MATCH,
      format: "Comience con [MATCH]. Texto de la pregunta en la siguiente línea. Luego, liste los pares en nuevas líneas, opcionalmente precedidos por 'a)', 'b)', etc., usando el formato 'Estímulo / Respuesta'.",
      example: `[MATCH]\nMatch countries to capitals:\na) France / Paris\nb) Germany / Berlin\nItaly / Rome\nDistractor: London (Nota: Los distractores para este formato de entrada MATCH son para Moodle/Canvas; el formato Blackboard Pool podría no usarlos desde aquí)`
    },
    {
      name: "Retroalimentación Personalizada (Opcional)",
      format: "Después de los detalles de la pregunta (opciones, coincidencias, etc.), use [CORRECT_FEEDBACK] en una línea, seguido del texto de retroalimentación en las líneas subsiguientes. De manera similar, use [INCORRECT_FEEDBACK] para la retroalimentación de respuesta incorrecta. Esto es mejor compatible con los formatos Blackboard y Canvas.",
      example: `[MC]\nWhat is 2+2?\n*4\n5\n[CORRECT_FEEDBACK]\nExcellent! You got it right.\n[INCORRECT_FEEDBACK]\nSorry, that's not the correct answer. The sum of 2 and 2 is 4.`
    },
    {
      name: "Detección Automática de Tipo",
      format: "Si no se proporciona ninguna [ETIQUETA], la aplicación intentará adivinar. Por ejemplo, la presencia de 'True'/'False' sugiere [TF]. Opciones sin 'a. b. c.' pero con '*' podrían sugerir [MC]/[MA]. Guiones bajos __ sugieren [FIB]. '/' en opciones sugiere [MATCH].",
      example: `Water boils at 100°C.\nTrue*\n\n__Paris__ is the capital of France.\n\nColor / Object\nRed / Apple\nYellow / Banana`
    }
  ],
  notes: "Asegúrese de que las respuestas correctas estén claramente marcadas. Para [MA], asegúrese de que los porcentajes para Moodle GIFT sean manejados por el formateador si es necesario, o que el formato de exportación elegido admita múltiples respuestas correctas directamente."
};

export const LMS_UPLOAD_INSTRUCTIONS = {
  [LmsFormat.BLACKBOARD]: "Importar a Blackboard (Paquete .zip):\n1. Vaya a su curso > Herramientas del curso > Exámenes, Encuestas y Paquetes de preguntas.\n2. Haga clic en 'Paquetes de preguntas'.\n3. Haga clic en 'Importar paquete de preguntas'.\n4. Busque el archivo .zip generado y haga clic en 'Enviar'.\n5. El paquete de preguntas será importado. Luego puede crear un Examen usando preguntas de este paquete.",
  [LmsFormat.MOODLE_GIFT]: "Importar a Moodle (GIFT):\n1. Vaya a su curso > Banco de preguntas > Importar.\n2. Seleccione 'Formato GIFT'.\n3. Suba el archivo .gift.\n4. Haga clic en 'Importar'. Las preguntas se agregarán a la categoría seleccionada en su banco de preguntas.",
  [LmsFormat.CANVAS_QTI]: "Importar a Canvas (QTI .zip):\n1. Vaya a su curso > Configuraciones > Importar Contenido del Curso.\n2. Para 'Tipo de Contenido', seleccione 'Archivo QTI .zip'.\n3. Elija el archivo .zip generado e importe. Las preguntas aparecerán en Evaluaciones o Bancos de Preguntas.",
};