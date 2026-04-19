/**
 * FreeAI Finder — Chrome Extension
 * Live AI model pricing comparison with minute-by-minute updates
 */

// ============ STATE ============
let allModels = [];
let filteredModels = [];
let currentProvider = 'all';
let currentTier = 'all';
let currentSort = 'cheapest_input';
let searchQuery = '';
let freeOnly = false;
let lastUpdateTime = null;

// Student deals (static — these don't change often)
const STUDENT_DEALS = [
  {
    id: 'github-student-pack',
    name: 'GitHub Student Developer Pack',
    provider: 'GitHub / Microsoft',
    icon: '🎓',
    description: 'Free GitHub Copilot Student plan with AI-powered coding (auto-mode). Includes GitHub Pro, cloud credits, and 100+ developer tools.',
    ai_models_included: ['GPT-4.1 (auto)', 'Claude Haiku (auto)', 'Gemini models (auto)'],
    how_to_get: 'Verify student status at education.github.com with .edu email or student ID',
    url: 'https://education.github.com/pack',
    note: 'Premium models (Opus, GPT-5.4) require Copilot Pro upgrade ($10/mo)'
  },
  {
    id: 'google-student-offer',
    name: 'Google Gemini Student Offer',
    provider: 'Google',
    icon: '🎓',
    description: '12 months free Gemini Advanced — includes Gemini Pro, Deep Research, NotebookLM Plus, and 2TB cloud storage.',
    ai_models_included: ['Gemini 3.1 Pro', 'Gemini 3 Flash', 'Deep Research'],
    how_to_get: 'Visit gemini.google/students with a verified student (.edu) email',
    url: 'https://gemini.google/students',
    note: 'Availability varies by region — check with your student email'
  },
  {
    id: 'chatgpt-edu',
    name: 'ChatGPT Edu',
    provider: 'OpenAI',
    icon: '🏫',
    description: 'University-provided access to ChatGPT with advanced models, canvas, and data analysis tools.',
    ai_models_included: ['GPT-5.2+', 'GPT-4.1', 'Canvas & Data Analysis'],
    how_to_get: 'Check with your university IT department — institutional license required',
    url: 'https://openai.com/chatgpt/education/',
    note: 'Not available to individuals — your university must enroll'
  },
  {
    id: 'google-ai-studio',
    name: 'Google AI Studio (Free API)',
    provider: 'Google',
    icon: '🆓',
    description: 'Free API access to Gemini models with generous rate limits. No credit card needed — perfect for students building projects.',
    ai_models_included: ['Gemini 3.1 Pro', 'Gemini 3 Flash', 'All Gemini models'],
    how_to_get: 'Sign in with any Google account at aistudio.google.com',
    url: 'https://aistudio.google.com',
    note: 'Free tier has rate limits but is very generous for learning/prototyping'
  },
  {
    id: 'deepseek-free',
    name: 'DeepSeek Free Chat & API',
    provider: 'DeepSeek',
    icon: '🆓',
    description: 'Unlimited free chat access plus cheap API. Open-source models you can self-host for zero cost.',
    ai_models_included: ['DeepSeek-V3', 'DeepSeek-R1 (Reasoning)'],
    how_to_get: 'Visit chat.deepseek.com — no verification needed',
    url: 'https://chat.deepseek.com',
    note: 'Best free option for reasoning tasks — fully open source!'
  },
  {
    id: 'openrouter-free',
    name: 'OpenRouter Free Models',
    provider: 'OpenRouter',
    icon: '🆓',
    description: 'Access dozens of free AI models via a single API. No credit card needed. Includes free versions of Llama, Gemma, and more.',
    ai_models_included: ['Llama 4 Scout', 'Gemma 3', 'Qwen models', 'Many more...'],
    how_to_get: 'Sign up at openrouter.ai — many models are completely free',
    url: 'https://openrouter.ai',
    note: 'This extension uses OpenRouter\'s free API for live pricing data!'
  }
];

// ============ INITIALIZATION ============
document.addEventListener('DOMContentLoaded', async () => {
  initTabs();
  initSearch();
  initFilters();
  initCalculator();
  initModal();
  initRefresh();
  await loadLiveData();
  renderStudentDeals();
  startAutoRefreshUI();
});

// ============ LOAD LIVE DATA ============
async function loadLiveData() {
  updateStatus('loading', 'Fetching live prices...');

  try {
    // Try reading from chrome.storage first (data from background worker)
    if (chrome?.storage?.local) {
      const data = await new Promise(resolve => {
        chrome.storage.local.get(['liveModels', 'lastUpdated', 'totalModelsAvailable', 'fetchStatus'], resolve);
      });

      if (data.liveModels && data.liveModels.length > 0) {
        allModels = data.liveModels;
        lastUpdateTime = data.lastUpdated;
        updateStatus('success', `Updated ${timeAgo(lastUpdateTime)}`, `${allModels.length} models`);
        buildProviderChips();
        renderModels();
        renderFreeModels();
        calculateCosts();
        return;
      }
    }

    // Fallback: Fetch directly (for testing or if background hasn't run yet)
    await fetchDirectly();
  } catch (error) {
    console.error('Failed to load data:', error);
    updateStatus('error', 'Failed to load prices');
    // Try direct fetch as fallback
    await fetchDirectly();
  }
}

async function fetchDirectly() {
  try {
    updateStatus('loading', 'Fetching from OpenRouter...');
    const response = await fetch('https://openrouter.ai/api/v1/models');
    const data = await response.json();

    if (data && data.data) {
      allModels = processModelsFromAPI(data.data);
      lastUpdateTime = Date.now();
      updateStatus('success', `Updated just now`, `${allModels.length} models`);
      buildProviderChips();
      renderModels();
      renderFreeModels();
      calculateCosts();
    }
  } catch (err) {
    console.error('Direct fetch failed:', err);
    updateStatus('error', 'Cannot reach API — check connection');

    // Last resort: try loading from local file
    try {
      const response = await fetch(chrome?.runtime?.getURL ? chrome.runtime.getURL('data/models.json') : '../data/models.json');
      const fallback = await response.json();
      allModels = fallback.models;
      lastUpdateTime = new Date(fallback.last_updated).getTime();
      updateStatus('error', 'Using offline data', `${allModels.length} models`);
      buildProviderChips();
      renderModels();
      renderFreeModels();
      calculateCosts();
    } catch (e) {
      console.error('All data sources failed:', e);
    }
  }
}

function processModelsFromAPI(rawModels) {
  const providerColors = {
    'openai': '#10a37f', 'anthropic': '#d4a574', 'google': '#4285f4',
    'meta-llama': '#0084ff', 'meta': '#0084ff', 'mistralai': '#ff7000',
    'deepseek': '#5b6ef7', 'x-ai': '#1da1f2', 'xai': '#1da1f2',
    'cohere': '#39594d', 'qwen': '#6e56cf', 'nvidia': '#76b900',
    'perplexity': '#20808d', 'groq': '#f55036', 'microsoft': '#00a4ef',
    'amazon': '#ff9900', 'ai21': '#8b5cf6', 'z-ai': '#e44d26',
    'openrouter': '#8b5cf6', 'together': '#0ea5e9',
  };

  const nameMap = {
    'openai': 'OpenAI', 'anthropic': 'Anthropic', 'google': 'Google',
    'meta-llama': 'Meta', 'meta': 'Meta', 'mistralai': 'Mistral',
    'deepseek': 'DeepSeek', 'x-ai': 'xAI', 'xai': 'xAI',
    'cohere': 'Cohere', 'qwen': 'Qwen', 'nvidia': 'NVIDIA',
    'perplexity': 'Perplexity', 'groq': 'Groq', 'microsoft': 'Microsoft',
    'amazon': 'Amazon', 'ai21': 'AI21', 'z-ai': 'Z.ai',
    'openrouter': 'OpenRouter', 'together': 'Together',
    'nousresearch': 'Nous', 'neversleep': 'NeverSleep',
    'inflection': 'Inflection'
  };

  return rawModels
    .filter(m => m.pricing)
    .map(model => {
      const promptPrice = parseFloat(model.pricing.prompt || 0);
      const completionPrice = parseFloat(model.pricing.completion || 0);
      const slug = (model.id || '').split('/')[0].toLowerCase();
      const name = model.name || model.id.split('/').pop();
      const nameLower = name.toLowerCase();
      const isFree = promptPrice === 0 && completionPrice === 0;

      let tier = 'mid';
      if (nameLower.match(/mini|lite|small|nano|haiku|flash-lite|tiny/)) tier = 'budget';
      else if (nameLower.match(/opus|ultra|large|pro(?!\w)|flagship/) || (promptPrice * 1000000) > 5) tier = 'flagship';

      const tags = [];
      if (isFree) tags.push('Free');
      if (nameLower.match(/mini|lite|small|nano|haiku/)) tags.push('Budget');
      if (nameLower.match(/flash|fast/)) tags.push('Fast');
      if (model.context_length >= 1000000) tags.push('1M+ Context');

      return {
        id: model.id,
        name,
        provider: nameMap[slug] || slug.charAt(0).toUpperCase() + slug.slice(1),
        provider_color: providerColors[slug] || '#8b5cf6',
        tier,
        pricing: {
          input: +(promptPrice * 1000000).toFixed(4),
          output: +(completionPrice * 1000000).toFixed(4)
        },
        context_window: model.context_length || 0,
        max_output: model.top_provider?.max_completion_tokens || 4096,
        vision: model.architecture?.input_modalities?.includes('image') || false,
        function_calling: model.supported_parameters?.includes('tools') || false,
        free_tier: isFree,
        free_access: isFree ? [{ method: 'OpenRouter', details: 'Free on OpenRouter', url: `https://openrouter.ai/models/${model.id}`, type: 'free_tier' }] : [],
        strengths: [],
        tags,
        api_url: `https://openrouter.ai/models/${model.id}`,
        description: (model.description || '').substring(0, 200),
        source: 'live'
      };
    });
}

// ============ STATUS UPDATES ============
function updateStatus(type, text, count) {
  const indicator = document.getElementById('liveIndicator');
  const statusText = document.getElementById('statusText');
  const statusCount = document.getElementById('statusCount');

  indicator.className = 'live-indicator';
  if (type === 'loading') indicator.classList.add('loading');
  if (type === 'error') indicator.classList.add('error');

  statusText.textContent = text;
  if (count) statusCount.textContent = count;

  const liveTxt = indicator.querySelector('.live-text');
  if (type === 'loading') liveTxt.textContent = '...';
  else if (type === 'error') liveTxt.textContent = 'ERR';
  else liveTxt.textContent = 'LIVE';
}

function startAutoRefreshUI() {
  // Update "time ago" text every 30 seconds
  setInterval(() => {
    if (lastUpdateTime) {
      updateStatus('success', `Updated ${timeAgo(lastUpdateTime)}`, `${allModels.length} models`);
    }
  }, 30000);

  // Listen for storage changes (background worker updates)
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.liveModels?.newValue) {
        allModels = changes.liveModels.newValue;
        lastUpdateTime = changes.lastUpdated?.newValue || Date.now();
        updateStatus('success', `Updated just now`, `${allModels.length} models`);
        buildProviderChips();
        renderModels();
        renderFreeModels();
        calculateCosts();
      }
    });
  }
}

// ============ REFRESH BUTTON ============
function initRefresh() {
  const refreshBtn = document.getElementById('refreshBtn');
  refreshBtn.addEventListener('click', async () => {
    refreshBtn.classList.add('spinning');
    updateStatus('loading', 'Refreshing...');

    if (chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'FORCE_REFRESH' }, async (response) => {
        refreshBtn.classList.remove('spinning');
        if (response?.success) {
          await loadLiveData();
        } else {
          await fetchDirectly();
        }
      });
    } else {
      await fetchDirectly();
      refreshBtn.classList.remove('spinning');
    }
  });
}

// ============ DYNAMIC PROVIDER CHIPS ============
function buildProviderChips() {
  const container = document.getElementById('providerChips');
  const providers = new Map();

  allModels.forEach(m => {
    if (!providers.has(m.provider)) {
      providers.set(m.provider, { color: m.provider_color, count: 0 });
    }
    providers.get(m.provider).count++;
  });

  // Sort by count
  const sorted = [...providers.entries()].sort((a, b) => b[1].count - a[1].count);

  // Top providers (with at least 2 models)
  const topProviders = sorted.filter(([, v]) => v.count >= 2).slice(0, 12);

  let html = '<button class="chip active" data-provider="all">All</button>';
  topProviders.forEach(([name, data]) => {
    html += `<button class="chip" data-provider="${name}">
      <span class="chip-dot" style="background:${data.color}"></span>${name}
    </button>`;
  });

  container.innerHTML = html;

  // Re-bind events
  container.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', () => {
      currentProvider = chip.dataset.provider;
      container.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      renderModels();
    });
  });
}

// ============ TABS ============
function initTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const tabName = tab.dataset.tab;
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      document.getElementById(`tab-${tabName}`).classList.add('active');
      if (tabName === 'calculator') calculateCosts();
    });
  });
}

// ============ SEARCH ============
function initSearch() {
  const searchInput = document.getElementById('searchInput');
  const clearBtn = document.getElementById('clearSearch');
  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.toLowerCase().trim();
    clearBtn.classList.toggle('visible', searchQuery.length > 0);
    renderModels();
  });
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchQuery = '';
    clearBtn.classList.remove('visible');
    renderModels();
    searchInput.focus();
  });
}

// ============ FILTERS ============
function initFilters() {
  document.getElementById('sortSelect').addEventListener('change', (e) => { currentSort = e.target.value; renderModels(); });
  document.getElementById('tierSelect').addEventListener('change', (e) => { currentTier = e.target.value; renderModels(); });
  document.getElementById('freeOnlyToggle').addEventListener('change', (e) => { freeOnly = e.target.checked; renderModels(); });
}

// ============ MODEL RENDERING ============
function getFilteredModels() {
  let models = [...allModels];
  if (searchQuery) {
    models = models.filter(m =>
      m.name.toLowerCase().includes(searchQuery) ||
      m.provider.toLowerCase().includes(searchQuery) ||
      m.id.toLowerCase().includes(searchQuery) ||
      m.tags.some(t => t.toLowerCase().includes(searchQuery))
    );
  }
  if (currentProvider !== 'all') models = models.filter(m => m.provider === currentProvider);
  if (currentTier !== 'all') models = models.filter(m => m.tier === currentTier);
  if (freeOnly) models = models.filter(m => m.free_tier);

  models.sort((a, b) => {
    switch (currentSort) {
      case 'cheapest_input': return a.pricing.input - b.pricing.input;
      case 'cheapest_output': return a.pricing.output - b.pricing.output;
      case 'cheapest_total': return (a.pricing.input + a.pricing.output) - (b.pricing.input + b.pricing.output);
      case 'largest_context': return b.context_window - a.context_window;
      case 'name_asc': return a.name.localeCompare(b.name);
      case 'newest': return (b.released || '').localeCompare(a.released || '');
      default: return 0;
    }
  });
  return models;
}

function renderModels() {
  const container = document.getElementById('cardsContainer');
  filteredModels = getFilteredModels();
  document.getElementById('resultsCount').textContent = `${filteredModels.length} model${filteredModels.length !== 1 ? 's' : ''}`;

  if (filteredModels.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-icon">🔍</div><div class="empty-title">No models found</div><div class="empty-subtitle">Try adjusting your search or filters</div></div>`;
    return;
  }

  const maxOutput = Math.max(...allModels.filter(m => m.pricing.output > 0).map(m => m.pricing.output), 1);
  container.innerHTML = filteredModels.map((model, idx) => createCardHTML(model, maxOutput, idx)).join('');

  container.querySelectorAll('.model-card').forEach(card => {
    card.addEventListener('click', () => {
      const model = allModels.find(m => m.id === card.dataset.modelId);
      if (model) openModal(model);
    });
  });
}

function createCardHTML(model, maxPrice, index) {
  const isFreePricing = model.pricing.input === 0 && model.pricing.output === 0;
  const pricePercent = maxPrice > 0 ? Math.min((model.pricing.output / maxPrice) * 100, 100) : 0;
  const barColor = isFreePricing ? 'var(--accent-green)'
    : pricePercent < 15 ? 'var(--accent-green)'
    : pricePercent < 40 ? 'var(--accent-cyan)'
    : pricePercent < 65 ? 'var(--accent-orange)'
    : 'var(--accent-red)';
  const label = isFreePricing ? 'Free!' : pricePercent < 15 ? 'Very Cheap' : pricePercent < 40 ? 'Affordable' : pricePercent < 65 ? 'Moderate' : pricePercent < 80 ? 'Expensive' : 'Premium';

  return `
    <div class="model-card" data-model-id="${model.id}" style="--card-accent: linear-gradient(90deg, ${model.provider_color}, ${model.provider_color}88); animation-delay: ${Math.min(index * 0.015, 0.3)}s">
      <div class="card-top">
        <div class="card-name-group">
          <div class="card-model-name">${escapeHtml(model.name)}</div>
          <div class="card-provider">
            <span class="provider-dot" style="background:${model.provider_color}"></span>
            <span class="provider-name">${model.provider}</span>
          </div>
        </div>
        <div class="card-badges">
          ${isFreePricing ? '<span class="free-badge">Free</span>' : ''}
          <span class="tier-badge ${model.tier}">${model.tier}</span>
        </div>
      </div>
      <div class="card-pricing">
        <div class="price-item">
          <span class="price-label">Input</span>
          <span class="price-value ${isFreePricing ? 'free-price' : ''}">
            ${isFreePricing ? 'FREE' : '$' + fmtPrice(model.pricing.input)}<span class="price-unit">${!isFreePricing ? '/1M' : ''}</span>
          </span>
        </div>
        <div class="price-divider"></div>
        <div class="price-item">
          <span class="price-label">Output</span>
          <span class="price-value ${isFreePricing ? 'free-price' : ''}">
            ${isFreePricing ? 'FREE' : '$' + fmtPrice(model.pricing.output)}<span class="price-unit">${!isFreePricing ? '/1M' : ''}</span>
          </span>
        </div>
      </div>
      <div class="card-meta">
        <div class="meta-item"><span class="meta-icon">📐</span>${fmtCtx(model.context_window)} ctx</div>
        ${model.vision ? '<div class="meta-item"><span class="meta-icon">👁️</span>Vision</div>' : ''}
        ${model.function_calling ? '<div class="meta-item"><span class="meta-icon">🔧</span>Tools</div>' : ''}
      </div>
      <div class="price-bar-container">
        <div class="price-bar"><div class="price-bar-fill" style="width:${isFreePricing ? 0 : pricePercent}%; background:${barColor}"></div></div>
        <span class="price-bar-label" style="color:${barColor}">${label}</span>
      </div>
      ${model.tags.length > 0 ? `<div class="card-tags">${model.tags.slice(0, 3).map(t => `<span class="tag">${t}</span>`).join('')}</div>` : ''}
    </div>`;
}

// ============ FREE & STUDENT TAB ============
function renderStudentDeals() {
  const container = document.getElementById('studentDeals');
  container.innerHTML = STUDENT_DEALS.filter(d => d.icon === '🎓' || d.icon === '🏫').map(d => createDealHTML(d)).join('');
  bindDealLinks(container);
}

function renderFreeModels() {
  const container = document.getElementById('freeModels');
  const dealCards = STUDENT_DEALS.filter(d => d.icon === '🆓').map(d => createDealHTML(d)).join('');
  const freeModels = allModels.filter(m => m.free_tier).slice(0, 20);
  const modelCards = freeModels.map(m => `
    <div class="free-model-card" data-model-id="${m.id}">
      <div class="free-model-info">
        <div class="free-model-name">${escapeHtml(m.name)}</div>
        <div class="free-model-provider">${m.provider} · ${fmtCtx(m.context_window)} context</div>
      </div>
      <span class="access-badge free_tier">Free</span>
    </div>`).join('');

  container.innerHTML = dealCards + modelCards;
  bindDealLinks(container);

  container.querySelectorAll('.free-model-card').forEach(card => {
    card.addEventListener('click', () => {
      const model = allModels.find(m => m.id === card.dataset.modelId);
      if (model) openModal(model);
    });
  });
}

function createDealHTML(deal) {
  return `
    <div class="deal-card">
      <div class="deal-header">
        <div class="deal-icon">${deal.icon}</div>
        <div class="deal-info"><div class="deal-name">${deal.name}</div><div class="deal-provider">${deal.provider}</div></div>
      </div>
      <div class="deal-description">${deal.description}</div>
      <div class="deal-models">${deal.ai_models_included.map(m => `<span class="deal-model-tag">${m}</span>`).join('')}</div>
      <div class="deal-how"><strong>How to get:</strong> ${deal.how_to_get}</div>
      ${deal.note ? `<div class="deal-note">💡 ${deal.note}</div>` : ''}
      <button class="deal-link" data-url="${deal.url}">Get Access →</button>
    </div>`;
}

function bindDealLinks(container) {
  container.querySelectorAll('.deal-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      openURL(link.dataset.url);
    });
  });
}

// ============ CALCULATOR ============
function initCalculator() {
  document.getElementById('calcInput').addEventListener('input', calculateCosts);
  document.getElementById('calcOutput').addEventListener('input', calculateCosts);
  document.querySelectorAll('.preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.target);
      target.value = btn.dataset.value;
      btn.closest('.preset-btns').querySelectorAll('.preset').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      calculateCosts();
    });
  });
}

function calculateCosts() {
  if (!allModels.length) return;
  const inputTokens = parseInt(document.getElementById('calcInput').value) || 0;
  const outputTokens = parseInt(document.getElementById('calcOutput').value) || 0;

  const results = allModels.map(model => {
    const inputCost = (inputTokens / 1000000) * model.pricing.input;
    const outputCost = (outputTokens / 1000000) * model.pricing.output;
    return { model, totalCost: inputCost + outputCost };
  }).sort((a, b) => a.totalCost - b.totalCost).slice(0, 30); // top 30

  document.getElementById('calcResults').innerHTML = results.map((r, i) => {
    const isFree = r.totalCost === 0;
    return `
      <div class="calc-result-card">
        <div class="calc-rank ${i < 3 ? `top-${i + 1}` : ''}">${i + 1}</div>
        <div class="calc-model-info">
          <div class="calc-model-name">${escapeHtml(r.model.name)}</div>
          <div class="calc-model-provider">${r.model.provider}</div>
        </div>
        <div class="calc-cost">
          <div class="calc-cost-value ${isFree ? 'free-cost' : ''}" style="color:${getPriceColor(r.totalCost)}">
            ${isFree ? 'FREE' : '$' + fmtCost(r.totalCost)}
          </div>
          <div class="calc-cost-label">/month</div>
        </div>
      </div>`;
  }).join('');
}

// ============ MODAL ============
function initModal() {
  document.getElementById('modalClose').addEventListener('click', closeModal);
  document.getElementById('modalOverlay').addEventListener('click', (e) => { if (e.target.id === 'modalOverlay') closeModal(); });
}

function openModal(model) {
  const isFreePricing = model.pricing.input === 0 && model.pricing.output === 0;
  document.getElementById('modalContent').innerHTML = `
    <div class="modal-header">
      <div>
        <div class="modal-model-name">${escapeHtml(model.name)}</div>
        <div class="modal-provider">
          <span class="provider-dot" style="background:${model.provider_color}"></span>${model.provider}
          <span class="tier-badge ${model.tier}" style="margin-left:6px">${model.tier}</span>
          ${isFreePricing ? '<span class="free-badge" style="margin-left:4px">Free</span>' : ''}
        </div>
      </div>
    </div>
    <div class="modal-pricing-grid">
      <div class="modal-price-box">
        <div class="modal-price-label">Input Price</div>
        <div class="modal-price-value" style="color:${isFreePricing ? 'var(--accent-green)' : 'var(--text-primary)'}">
          ${isFreePricing ? 'FREE' : '$' + fmtPrice(model.pricing.input)}
        </div>
        <div class="modal-price-unit">per 1M tokens</div>
      </div>
      <div class="modal-price-box">
        <div class="modal-price-label">Output Price</div>
        <div class="modal-price-value" style="color:${isFreePricing ? 'var(--accent-green)' : 'var(--text-primary)'}">
          ${isFreePricing ? 'FREE' : '$' + fmtPrice(model.pricing.output)}
        </div>
        <div class="modal-price-unit">per 1M tokens</div>
      </div>
    </div>
    <div class="modal-specs">
      <div class="spec-item"><span class="spec-icon">📐</span><div class="spec-info"><span class="spec-label">Context</span><span class="spec-value">${fmtCtx(model.context_window)}</span></div></div>
      <div class="spec-item"><span class="spec-icon">📤</span><div class="spec-info"><span class="spec-label">Max Output</span><span class="spec-value">${fmtCtx(model.max_output)}</span></div></div>
      <div class="spec-item"><span class="spec-icon">👁️</span><div class="spec-info"><span class="spec-label">Vision</span><span class="spec-value">${model.vision ? '✅ Yes' : '❌ No'}</span></div></div>
      <div class="spec-item"><span class="spec-icon">🔧</span><div class="spec-info"><span class="spec-label">Tool Use</span><span class="spec-value">${model.function_calling ? '✅ Yes' : '❌ No'}</span></div></div>
    </div>
    ${model.description ? `<div class="modal-description">${escapeHtml(model.description)}</div>` : ''}
    ${model.tags.length > 0 ? `<div class="modal-strengths">${model.tags.map(t => `<span class="strength-tag">${t}</span>`).join('')}</div>` : ''}
    <a href="#" class="modal-api-link" data-url="${model.api_url}">🔗 View on OpenRouter →</a>
  `;

  document.getElementById('modalContent').querySelectorAll('[data-url]').forEach(link => {
    link.addEventListener('click', (e) => { e.preventDefault(); openURL(link.dataset.url); });
  });

  document.getElementById('modalOverlay').classList.add('active');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('active');
}

// ============ UTILITIES ============
function fmtPrice(p) { return p >= 1 ? p.toFixed(2) : p < 0.01 ? p.toFixed(4) : p.toFixed(2); }
function fmtCost(c) { return c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c < 100 ? c.toFixed(2) : c.toFixed(0); }
function fmtCtx(t) {
  if (t >= 10000000) return (t / 1000000).toFixed(0) + 'M';
  if (t >= 1000000) return (t / 1000000).toFixed(0) + 'M';
  if (t >= 1000) return (t / 1000).toFixed(0) + 'K';
  return t.toString();
}
function getPriceColor(c) { return c === 0 ? 'var(--accent-green)' : c < 1 ? '#34d399' : c < 5 ? '#06b6d4' : c < 15 ? '#f59e0b' : '#ef4444'; }
function timeAgo(ts) {
  const secs = Math.floor((Date.now() - ts) / 1000);
  if (secs < 5) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  return `${Math.floor(secs / 3600)}h ago`;
}
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
function openURL(url) {
  if (chrome?.tabs?.create) chrome.tabs.create({ url });
  else window.open(url, '_blank');
}
