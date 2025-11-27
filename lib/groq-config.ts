/**
 * Groq AI Model Configuration with Automatic Fallback
 * Date: 2025-10-31
 *
 * Primary: openai/gpt-oss-120b (120B params, $0.15/M input tokens)
 * Secondary: openai/gpt-oss-20b (20B params, $0.10/M input tokens)
 * Vision: llama-3.2-90b-vision-preview (90B params)
 */

import Groq from 'groq-sdk';

// Lazy initialize Groq client (only when needed)
let groq: Groq | null = null;

function getGroqClient(): Groq {
  if (!groq) {
    if (!process.env.GROQ_API_KEY) {
      throw new Error('GROQ_API_KEY environment variable is not set');
    }
    groq = new Groq({
      apiKey: process.env.GROQ_API_KEY
    });
  }
  return groq;
}

// Model configurations
export const GROQ_MODELS = {
  PRIMARY_TEXT: 'openai/gpt-oss-120b',
  SECONDARY_TEXT: 'openai/gpt-oss-20b',
  VISION: 'llama-3.2-90b-vision-preview'
} as const;

export const MODEL_SPECS = {
  [GROQ_MODELS.PRIMARY_TEXT]: {
    name: 'OpenAI GPT-OSS 120B',
    params: '120B',
    speed: '500+ tokens/sec',
    contextWindow: 128000,
    costPer1MInput: 0.15, // USD
    costPer1MOutput: 0.75 // USD
  },
  [GROQ_MODELS.SECONDARY_TEXT]: {
    name: 'OpenAI GPT-OSS 20B',
    params: '20B',
    speed: '1000+ tokens/sec',
    contextWindow: 128000,
    costPer1MInput: 0.10, // USD
    costPer1MOutput: 0.50 // USD
  },
  [GROQ_MODELS.VISION]: {
    name: 'Llama 3.2 90B Vision',
    params: '90B',
    speed: 'Fast',
    contextWindow: 128000,
    costPer1MInput: 0.20, // USD (estimated)
    costPer1MOutput: 1.00 // USD (estimated)
  }
} as const;

export interface GroqRequestOptions {
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  useSecondaryModel?: boolean; // Force use of secondary model
}

export interface GroqResponse {
  content: string;
  modelUsed: string;
  fallbackUsed: boolean;
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

/**
 * Call Groq text model with automatic fallback to secondary model
 */
export async function callGroqWithFallback(
  prompt: string,
  options: GroqRequestOptions = {}
): Promise<GroqResponse> {
  const {
    temperature = 0.5,
    maxTokens = 2000,
    topP = 1,
    frequencyPenalty = 0,
    presencePenalty = 0,
    useSecondaryModel = false
  } = options;

  // Determine which model to try first
  const primaryModel = useSecondaryModel
    ? GROQ_MODELS.SECONDARY_TEXT
    : GROQ_MODELS.PRIMARY_TEXT;

  const fallbackModel = GROQ_MODELS.SECONDARY_TEXT;

  try {
    // Try primary model first
    console.log(`🤖 Calling Groq model: ${primaryModel}`);

    const response = await getGroqClient().chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: primaryModel,
      temperature,
      max_tokens: maxTokens,
      top_p: topP,
      frequency_penalty: frequencyPenalty,
      presence_penalty: presencePenalty
    });

    const content = response.choices[0]?.message?.content || '';

    return {
      content,
      modelUsed: primaryModel,
      fallbackUsed: false,
      tokenUsage: response.usage ? {
        promptTokens: response.usage.prompt_tokens,
        completionTokens: response.usage.completion_tokens,
        totalTokens: response.usage.total_tokens
      } : undefined
    };

  } catch (primaryError: any) {
    console.warn(`⚠️ Primary model (${primaryModel}) failed:`, primaryError.message);

    // If we were already using the fallback model, don't retry
    if (useSecondaryModel || primaryModel === fallbackModel) {
      throw new Error(`Both models failed. Last error: ${primaryError.message}`);
    }

    // Try fallback model
    try {
      console.log(`🔄 Retrying with fallback model: ${fallbackModel}`);

      const response = await getGroqClient().chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model: fallbackModel,
        temperature,
        max_tokens: maxTokens,
        top_p: topP,
        frequency_penalty: frequencyPenalty,
        presence_penalty: presencePenalty
      });

      const content = response.choices[0]?.message?.content || '';

      console.log(`✅ Fallback successful with ${fallbackModel}`);

      return {
        content,
        modelUsed: fallbackModel,
        fallbackUsed: true,
        tokenUsage: response.usage ? {
          promptTokens: response.usage.prompt_tokens,
          completionTokens: response.usage.completion_tokens,
          totalTokens: response.usage.total_tokens
        } : undefined
      };

    } catch (fallbackError: any) {
      console.error(`❌ Fallback model (${fallbackModel}) also failed:`, fallbackError.message);
      throw new Error(`All models failed. Primary: ${primaryError.message}, Fallback: ${fallbackError.message}`);
    }
  }
}

/**
 * Call Groq Vision model for PDF/image analysis
 */
export async function callGroqVision(
  textPrompt: string,
  base64Image: string,
  options: GroqRequestOptions = {}
): Promise<GroqResponse> {
  const {
    temperature = 0.1,
    maxTokens = 500
  } = options;

  try {
    console.log(`👁️ Calling Groq Vision: ${GROQ_MODELS.VISION}`);

    const response = await getGroqClient().chat.completions.create({
      model: GROQ_MODELS.VISION,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: textPrompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:image/png;base64,${base64Image}`
              }
            }
          ]
        }
      ],
      temperature,
      max_tokens: maxTokens
    });

    const content = response.choices[0]?.message?.content || '';

    return {
      content,
      modelUsed: GROQ_MODELS.VISION,
      fallbackUsed: false,
      tokenUsage: response.usage ? {
        promptTokens: response.usage.prompt_tokens,
        completionTokens: response.usage.completion_tokens,
        totalTokens: response.usage.total_tokens
      } : undefined
    };

  } catch (error: any) {
    console.error(`❌ Vision model failed:`, error.message);
    throw new Error(`Vision model failed: ${error.message}`);
  }
}

/**
 * Check confidence in AI response
 * Returns: 'high' | 'low'
 */
export async function checkResponseConfidence(
  question: string,
  subject: string
): Promise<{ confidence: 'high' | 'low'; reason: string }> {
  const prompt = `You are a medical education expert for ${subject} examinations.

Question: "${question}"

EVALUATE: Do you have enough context to answer this question confidently?

Respond with EXACTLY one of:
CONFIDENCE: HIGH - if you have complete context
CONFIDENCE: LOW - if the question is incomplete or ambiguous (e.g., "state treatment" without specifying condition)

Then provide a brief reason (1 sentence).`;

  try {
    const response = await callGroqWithFallback(prompt, {
      temperature: 0.2,
      maxTokens: 200
    });

    const content = response.content.toUpperCase();
    const isLowConfidence = content.includes('CONFIDENCE: LOW');

    return {
      confidence: isLowConfidence ? 'low' : 'high',
      reason: response.content.split('\n').slice(1).join(' ').trim()
    };

  } catch (error) {
    // On error, assume low confidence and try PDF fallback
    return {
      confidence: 'low',
      reason: 'Error checking confidence, defaulting to low'
    };
  }
}

/**
 * Calculate cost for given token usage
 */
export function calculateCost(
  modelName: string,
  promptTokens: number,
  completionTokens: number
): { costUSD: number; costINR: number } {
  const spec = MODEL_SPECS[modelName as keyof typeof MODEL_SPECS];

  if (!spec) {
    return { costUSD: 0, costINR: 0 };
  }

  const costUSD =
    (promptTokens / 1_000_000) * spec.costPer1MInput +
    (completionTokens / 1_000_000) * spec.costPer1MOutput;

  const costINR = costUSD * 85; // Approx USD to INR conversion

  return { costUSD, costINR };
}

/**
 * Get model information
 */
export function getModelInfo(modelName: string) {
  return MODEL_SPECS[modelName as keyof typeof MODEL_SPECS] || null;
}

export default groq;
