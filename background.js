/**
 * FreeAI Finder — Background Service Worker
 * Fetches live pricing from OpenRouter API every minute
 */

const OPENROUTER_API = 'https://openrouter.ai/api/v1/models';
const ALARM_NAME = 'price-refresh';
const REFRESH_INTERVAL_MINUTES = 1;

// ============ INSTALL / STARTUP ============
chrome.runtime.onInstalled.addListener(() => {
  console.log('[FreeAI Finder] Extension installed');
  fetchAndStorePrices();
  setupAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  console.log('[FreeAI Finder] Browser started');
  fetchAndStorePrices();
  setupAlarm();
});

// ============ ALARM (Minute-by-minute refresh) ============
function setupAlarm() {
  chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: REFRESH_INTERVAL_MINUTES
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    fetchAndStorePrices();
  }
});

// ============ FETCH LIVE PRICES ============
async function fetchAndStorePrices() {
  try {
    console.log('[FreeAI Finder] Fetching live prices...');
    const response = await fetch(OPENROUTER_API);
    
    if (!response.ok) {
      throw new Error(`API responded with status: ${response.status}`);
    }

    const data = await response.json();
    
    if (!data || !data.data) {
      throw new Error('Invalid API response format');
    }

    // Process and structure the model data
    const processedModels = processModels(data.data);

    // Store in chrome.storage.local
    await chrome.storage.local.set({
      liveModels: processedModels,
      lastUpdated: Date.now(),
      totalModelsAvailable: data.data.length,
      fetchStatus: 'success'
    });

    console.log(`[FreeAI Finder] ✅ Updated ${processedModels.length} models at ${new Date().toLocaleTimeString()}`);
  } catch (error) {
    console.error('[FreeAI Finder] ❌ Fetch failed:', error.message);
    await chrome.storage.local.set({
      fetchStatus: 'error',
      fetchError: error.message,
      lastAttempt: Date.now()
    });
  }
}

// ============ PROCESS MODELS ============
function processModels(rawModels) {
  // Provider color mapping
  const providerColors = {
    'openai': '#10a37f',
    'anthropic': '#d4a574',
    'google': '#4285f4',
    'meta-llama': '#0084ff',
    'meta': '#0084ff',
    'mistralai': '#ff7000',
    'mistral': '#ff7000',
    'deepseek': '#5b6ef7',
    'x-ai': '#1da1f2',
    'xai': '#1da1f2',
    'cohere': '#39594d',
    'qwen': '#6e56cf',
    'alibaba': '#ff6a00',
    'nvidia': '#76b900',
    'perplexity': '#20808d',
    'groq': '#f55036',
    'together': '#0ea5e9',
    'microsoft': '#00a4ef',
    'amazon': '#ff9900',
    'inflection': '#8b5cf6',
  };

  // Strength/tag mapping based on model names
  function getStrengthsAndTags(model) {
    const name = (model.name || '').toLowerCase();
    const id = (model.id || '').toLowerCase();
    const strengths = [];
    const tags = [];

    if (name.includes('opus') || name.includes('pro') || name.includes('large') || name.includes('ultra')) {
      tags.push('Flagship');
    }
    if (name.includes('mini') || name.includes('lite') || name.includes('small') || name.includes('haiku') || name.includes('nano')) {
      tags.push('Budget Pick');
    }
    if (name.includes('flash') || name.includes('fast')) {
      tags.push('Fast');
      strengths.push('Speed');
    }
    if (model.architecture?.input_modalities?.includes('image')) {
      strengths.push('Vision');
    }
    if (name.includes('code') || name.includes('coder') || name.includes('codestral')) {
      strengths.push('Code');
      tags.push('Best for Code');
    }
    if (name.includes('reasoning') || id.includes('r1') || name.includes('think')) {
      strengths.push('Reasoning');
    }

    const promptPrice = parseFloat(model.pricing?.prompt || 0);
    const completionPrice = parseFloat(model.pricing?.completion || 0);
    if (promptPrice === 0 && completionPrice === 0) {
      tags.push('100% Free');
    } else if (promptPrice * 1000000 < 0.5) {
      tags.push('Very Cheap');
    }

    if (model.context_length >= 1000000) {
      tags.push('1M+ Context');
      strengths.push('Long Context');
    }

    return { strengths, tags };
  }

  function getProviderName(id) {
    const parts = id.split('/');
    if (parts.length < 2) return 'Unknown';
    const providerSlug = parts[0].toLowerCase();
    
    const nameMap = {
      'openai': 'OpenAI',
      'anthropic': 'Anthropic',
      'google': 'Google',
      'meta-llama': 'Meta',
      'meta': 'Meta',
      'mistralai': 'Mistral',
      'deepseek': 'DeepSeek',
      'x-ai': 'xAI',
      'xai': 'xAI',
      'cohere': 'Cohere',
      'qwen': 'Qwen',
      'alibaba': 'Alibaba',
      'nvidia': 'NVIDIA',
      'perplexity': 'Perplexity',
      'groq': 'Groq',
      'together': 'Together',
      'microsoft': 'Microsoft',
      'amazon': 'Amazon',
      'inflection': 'Inflection',
      'nousresearch': 'Nous Research',
      'openrouter': 'OpenRouter',
      'neversleep': 'NeverSleep',
      'sophosympatheia': 'Sophosympatheia',
      'sao10k': 'Sao10k',
      'recursal': 'Recursal',
      'mancer': 'Mancer',
      'lynn': 'Lynn',
      'thedrummer': 'TheDrummer',
      'eva-unit-01': 'Eva',
      'ai21': 'AI21',
      'z-ai': 'Z.ai',
    };

    return nameMap[providerSlug] || providerSlug.charAt(0).toUpperCase() + providerSlug.slice(1);
  }

  function getProviderColor(id) {
    const parts = id.split('/');
    if (parts.length < 2) return '#8b5cf6';
    const providerSlug = parts[0].toLowerCase();
    return providerColors[providerSlug] || '#8b5cf6';
  }

  function getTier(model) {
    const name = (model.name || '').toLowerCase();
    const promptPrice = parseFloat(model.pricing?.prompt || 0) * 1000000;

    if (name.includes('mini') || name.includes('lite') || name.includes('small') || 
        name.includes('nano') || name.includes('haiku') || name.includes('flash-lite')) {
      return 'budget';
    }
    if (name.includes('opus') || name.includes('ultra') || name.includes('large') ||
        promptPrice > 5) {
      return 'flagship';
    }
    return 'mid';
  }

  return rawModels
    .filter(m => m.pricing) // Only models with pricing
    .map(model => {
      const promptPrice = parseFloat(model.pricing.prompt || 0);
      const completionPrice = parseFloat(model.pricing.completion || 0);
      const { strengths, tags } = getStrengthsAndTags(model);
      const isFree = promptPrice === 0 && completionPrice === 0;

      return {
        id: model.id,
        name: model.name || model.id.split('/').pop(),
        provider: getProviderName(model.id),
        provider_color: getProviderColor(model.id),
        tier: getTier(model),
        pricing: {
          input: +(promptPrice * 1000000).toFixed(4),   // Convert per-token → per 1M tokens
          output: +(completionPrice * 1000000).toFixed(4)
        },
        context_window: model.context_length || 0,
        max_output: model.top_provider?.max_completion_tokens || 4096,
        vision: model.architecture?.input_modalities?.includes('image') || false,
        function_calling: model.supported_parameters?.includes('tools') || false,
        streaming: true,
        free_tier: isFree,
        free_access: isFree ? [{ method: 'OpenRouter Free', details: 'Free on OpenRouter — no API key needed', url: `https://openrouter.ai/models/${model.id}`, type: 'free_tier' }] : [],
        strengths: strengths.length > 0 ? strengths : ['General'],
        tags,
        api_url: `https://openrouter.ai/models/${model.id}`,
        description: model.description || '',
        released: model.created ? new Date(model.created * 1000).toISOString().slice(0, 7) : 'Unknown',
        source: 'openrouter_live'
      };
    });
}

// ============ MESSAGE HANDLER ============
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'FORCE_REFRESH') {
    fetchAndStorePrices().then(() => {
      sendResponse({ success: true });
    }).catch(err => {
      sendResponse({ success: false, error: err.message });
    });
    return true; // Keep message channel open for async response
  }

  if (message.type === 'GET_STATUS') {
    chrome.storage.local.get(['lastUpdated', 'fetchStatus', 'totalModelsAvailable'], (data) => {
      sendResponse(data);
    });
    return true;
  }
});
