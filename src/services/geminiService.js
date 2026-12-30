import { GoogleGenerativeAI } from "@google/generative-ai";

// Initialize the API with your key.
// IMPORTANT: In a real production app, NEVER expose your API key directly in client-side code.
// You should proxy these requests through your own backend.
// For this demo, we will check if the key exists in env variables or use a placeholder string.
const apiKey = import.meta.env.VITE_GEMINI_API_KEY || "YOUR_API_KEY_HERE";
const genAI = new GoogleGenerativeAI(apiKey);

const MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
];

const MODEL_TIMEOUT_MS = 18000;

const withTimeout = (promise, ms, label) => {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms / 1000}s`)),
      ms
    );
  });
  return Promise.race([promise, timeoutPromise]).finally(() =>
    clearTimeout(timeoutId)
  );
};

const generateWithFallback = async (prompt, generationConfig = undefined) => {
  let lastError;
  for (const modelName of MODELS) {
    try {
      const modelOptions = generationConfig
        ? { model: modelName, generationConfig }
        : { model: modelName };
      const model = genAI.getGenerativeModel(modelOptions);
      const result = await withTimeout(
        model.generateContent(prompt),
        MODEL_TIMEOUT_MS,
        modelName
      );
      const response = await result.response;
      return response.text();
    } catch (error) {
      console.warn(`Model ${modelName} failed, trying next model:`, error.message);
      lastError = error;
    }
  }
  throw lastError || new Error("All Gemini models failed to respond.");
};

const stripCodeFences = (rawText) =>
  rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

const parseQuizJSON = (rawText) => {
  let text = stripCodeFences(rawText);

  // Extract JSON array bounds in case extra text surrounds it
  const startIdx = text.indexOf("[");
  const endIdx = text.lastIndexOf("]");
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    text = text.slice(startIdx, endIdx + 1);
  }

  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("Quiz response did not contain a valid list of questions.");
  }

  const validQuestions = parsed
    .map((q) => {
      const options = Array.isArray(q.options)
        ? q.options.map((opt) => String(opt).trim())
        : [];
      const correctAnswer = String(q.correctAnswer || "").trim();
      if (!q.question || options.length !== 4) return null;
      const matchedAnswer = options.includes(correctAnswer)
        ? correctAnswer
        : options[0];
      return {
        question: String(q.question).trim(),
        options,
        correctAnswer: matchedAnswer,
      };
    })
    .filter(Boolean);

  if (validQuestions.length === 0) {
    throw new Error("No valid multiple choice questions were returned.");
  }

  return validQuestions;
};

const normalizeSubTopicMinutes = (subtopics, targetDailyMinutes) => {
  const safeTarget = Math.max(5, Math.round(targetDailyMinutes));
  const rawTotal = subtopics.reduce(
    (sum, st) => sum + Math.max(1, Number(st.minutesPerDay) || 1),
    0
  );

  let running = 0;
  return subtopics.map((st, idx) => {
    let mins;
    if (idx === subtopics.length - 1) {
      mins = Math.max(1, safeTarget - running);
    } else {
      mins = Math.max(
        1,
        Math.round(((Number(st.minutesPerDay) || 1) / rawTotal) * safeTarget)
      );
      running += mins;
    }
    return {
      name: String(st.name || `Sub-topic ${idx + 1}`).trim(),
      minutesPerDay: mins,
      focus: String(st.focus || "Core concepts & practice").trim(),
    };
  });
};

const parseSubTopicsJSON = (rawText, targetDailyMinutes) => {
  let text = stripCodeFences(rawText);

  const objStart = text.indexOf("{");
  const objEnd = text.lastIndexOf("}");
  const arrStart = text.indexOf("[");
  const arrEnd = text.lastIndexOf("]");

  if (objStart !== -1 && objEnd > objStart && (arrStart === -1 || objStart < arrStart)) {
    text = text.slice(objStart, objEnd + 1);
  } else if (arrStart !== -1 && arrEnd > arrStart) {
    text = text.slice(arrStart, arrEnd + 1);
  }

  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : parsed.subtopics;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("Study planner response did not include sub-topics.");
  }

  return normalizeSubTopicMinutes(list, targetDailyMinutes);
};

export const generateAIResponse = async (prompt, complexity = "normal") => {
  try {
    let systemInstruction = "";
    switch (complexity) {
      case "explain-like-im-10":
        systemInstruction = "You are a friendly AI study assistant. Explain the following concept simply and clearly, as if you are talking to a 10-year-old. Use analogies a kid would understand.";
        break;
      case "detailed":
        systemInstruction = "You are an expert AI study assistant. Provide a highly detailed, comprehensive, and advanced explanation of the following concept, suitable for a college-level student.";
        break;
      case "normal":
      default:
        systemInstruction = "You are a helpful AI study assistant. Provide a clear, concise, and informative answer to the following question, suitable for a high school student.";
        break;
    }

    const fullPrompt = `${systemInstruction}\n\nQuestion: ${prompt}`;
    return await generateWithFallback(fullPrompt);
  } catch (error) {
    console.error("Error generating AI response:", error);
    return `Sorry, an error occurred: ${error.message}`;
  }
};

export const generateQuizQuestions = async (topic) => {
  const variationId = Date.now();
  const prompt = `Generate exactly 10 fresh, unique multiple choice questions specifically about "${topic}". (Set #${variationId})
Return strictly a JSON array of 10 objects.
Each object must have:
- "question": The question text (directly related to "${topic}")
- "options": An array of exactly 4 distinct answer choice strings
- "correctAnswer": The exact string of the correct choice from the options array.`;

  try {
    const rawText = await generateWithFallback(prompt, {
      responseMimeType: "application/json",
      temperature: 0.9,
    });
    return parseQuizJSON(rawText);
  } catch (error) {
    console.error("Error generating quiz:", error);
    throw new Error(
      `Could not generate quiz questions right now (${error.message}). Please try again.`
    );
  }
};

export const generateStudySubTopics = async ({
  topicName,
  dailyMinutes,
  daysUntil,
  priority,
  customSubTopics = [],
}) => {
  const roundedDaily = Math.max(5, Math.round(dailyMinutes));
  const subTopicInstruction =
    customSubTopics.length > 0
      ? `Use EXACTLY these sub-topics provided by the student: ${customSubTopics
          .map((t) => `"${t}"`)
          .join(", ")}. Estimate the best daily study time for each based on difficulty.`
      : `Break this main topic into 3 to 5 clear, essential sub-topics suitable for mastering it before the exam.`;

  const prompt = `You are an expert study planner.
Main Topic: "${topicName}"
Priority: ${priority}
Daily Time Available for this Topic: ${roundedDaily} minutes/day
Days Until Exam: ${daysUntil} days

${subTopicInstruction}
Allocate daily study minutes so all "minutesPerDay" values sum to EXACTLY ${roundedDaily} minutes.

Return strictly a JSON object with this structure:
{
  "subtopics": [
    {
      "name": "Short sub-topic name",
      "minutesPerDay": 20,
      "focus": "Brief 4-8 word study tip for this sub-topic"
    }
  ]
}`;

  try {
    const rawText = await generateWithFallback(prompt, {
      responseMimeType: "application/json",
      temperature: 0.6,
    });
    return parseSubTopicsJSON(rawText, roundedDaily);
  } catch (error) {
    console.error(`Error generating sub-topics for ${topicName}:`, error);
    throw new Error(
      `Could not generate sub-topics for "${topicName}" (${error.message}).`
    );
  }
};
