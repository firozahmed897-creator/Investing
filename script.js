// === Configuration ===
const API_KEY = "YOUR_API_KEY"; // Replace with your Financial Modeling Prep API key.
const BASE_URL = "https://financialmodelingprep.com/api/v3";

// === DOM references ===
const elements = {
  form: document.getElementById("stockForm"),
  symbolInput: document.getElementById("symbolInput"),
  loader: document.getElementById("loader"),
  errorBox: document.getElementById("errorBox"),
  dashboard: document.getElementById("dashboard"),
  themeToggle: document.getElementById("themeToggle"),
  businessCard: document.getElementById("businessCard"),
  growthCard: document.getElementById("growthCard"),
  profitabilityCard: document.getElementById("profitabilityCard"),
  financialCard: document.getElementById("financialCard"),
  valuationCard: document.getElementById("valuationCard"),
  technicalCard: document.getElementById("technicalCard"),
  verdictCard: document.getElementById("verdictCard"),
  progressTemplate: document.getElementById("progressTemplate")
};

// === Utility helpers ===
const fmt = {
  n: (num, digits = 2) => (Number.isFinite(num) ? Number(num).toFixed(digits) : "N/A"),
  pct: (num, digits = 1) => (Number.isFinite(num) ? `${Number(num).toFixed(digits)}%` : "N/A"),
  curB: (num) => (Number.isFinite(num) ? `$${(num / 1e9).toFixed(2)}B` : "N/A")
};

const getBadge = (text, level = "info") => `<span class="badge ${level}">${text}</span>`;

function showError(message) {
  elements.errorBox.textContent = message;
  elements.errorBox.classList.remove("hidden");
}

function clearError() {
  elements.errorBox.textContent = "";
  elements.errorBox.classList.add("hidden");
}

function toggleLoading(isLoading) {
  elements.loader.classList.toggle("hidden", !isLoading);
}

function sanitizeSymbol(value) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, "");
}

async function apiGet(endpoint) {
  const join = endpoint.includes("?") ? "&" : "?";
  const response = await fetch(`${BASE_URL}${endpoint}${join}apikey=${API_KEY}`);
  if (!response.ok) {
    throw new Error(`API request failed (${response.status})`);
  }
  return response.json();
}

// === Data layer ===
async function fetchData(symbol) {
  // Multi-endpoint fetch for modular and scalable SaaS architecture.
  const [profile, ratios, income, balance, cashFlow, quote, technicalDaily] = await Promise.all([
    apiGet(`/profile/${symbol}`),
    apiGet(`/ratios-ttm/${symbol}`),
    apiGet(`/income-statement/${symbol}?limit=5`),
    apiGet(`/balance-sheet-statement/${symbol}?limit=5`),
    apiGet(`/cash-flow-statement/${symbol}?limit=5`),
    apiGet(`/quote/${symbol}`),
    apiGet(`/historical-price-full/${symbol}?serietype=line`)
  ]);

  const p = profile?.[0];
  if (!p) {
    throw new Error("Stock not found or API key invalid.");
  }

  return {
    symbol,
    profile: p,
    ratios: ratios?.[0] || {},
    income: income || [],
    balance: balance || [],
    cashFlow: cashFlow || [],
    quote: quote?.[0] || {},
    prices: technicalDaily?.historical || []
  };
}

// === Analytics layer ===
function cagr(start, end, years) {
  if (!start || !end || start <= 0 || years <= 0) return NaN;
  return (Math.pow(end / start, 1 / years) - 1) * 100;
}

function calculateGrowth(income) {
  const latest = income[0];
  const oldest = income[income.length - 1];
  const years = income.length - 1;

  const revenueCAGR = cagr(oldest?.revenue, latest?.revenue, years);
  const profitCAGR = cagr(oldest?.netIncome, latest?.netIncome, years);
  const epsCAGR = cagr(oldest?.eps, latest?.eps, years);

  const series = income.map((item) => item.revenue).reverse();
  const volatility = series.length > 2
    ? Math.abs((series[2] - series[1]) / (series[1] || 1)) * 100
    : 0;
  const inconsistent = volatility > 25;

  const avg = [revenueCAGR, profitCAGR, epsCAGR].filter(Number.isFinite)
    .reduce((a, b) => a + b, 0) / 3;
  const stabilityPenalty = inconsistent ? 2 : 0;
  const score = Math.max(0, Math.min(10, avg / 5 - stabilityPenalty));

  return { revenueCAGR, profitCAGR, epsCAGR, inconsistent, score };
}

function calculateProfitability(ratios, profile) {
  const roe = (ratios.returnOnEquityTTM || 0) * 100;
  const roce = (ratios.returnOnCapitalEmployedTTM || 0) * 100;
  const netMargin = (ratios.netProfitMarginTTM || 0) * 100;
  const opMargin = (ratios.operatingProfitMarginTTM || 0) * 100;
  const assetTurnover = ratios.assetTurnoverTTM || NaN;

  let score = 0;
  score += roe > 15 ? 2.5 : roe > 10 ? 1.5 : 0.5;
  score += roce > 15 ? 2.5 : roce > 10 ? 1.5 : 0.5;
  score += netMargin > 12 ? 2 : netMargin > 6 ? 1.2 : 0.5;
  score += opMargin > 15 ? 2 : opMargin > 8 ? 1.2 : 0.5;
  score += assetTurnover > 1 ? 1 : 0.5;

  return {
    roe,
    roce,
    netMargin,
    opMargin,
    assetTurnover,
    industry: profile.industry || "N/A",
    score: Math.min(10, score)
  };
}

function calculateFinancialStrength(ratios, balance, cashFlow) {
  const debtEquity = ratios.debtEquityRatioTTM ?? NaN;
  const currentRatio = ratios.currentRatioTTM ?? NaN;
  const interestCoverage = ratios.interestCoverageTTM ?? NaN;

  const ocfTrend = cashFlow.slice(0, 3).map((x) => x.operatingCashFlow || 0);
  const fcfTrend = cashFlow.slice(0, 3).map((x) => x.freeCashFlow || 0);
  const cashFlowNegative = ocfTrend.some((x) => x < 0) || fcfTrend.some((x) => x < 0);

  let score = 0;
  score += debtEquity < 1 ? 3 : debtEquity < 2 ? 2 : 1;
  score += currentRatio > 1.5 ? 2.5 : currentRatio > 1 ? 1.5 : 0.5;
  score += interestCoverage > 5 ? 2.5 : interestCoverage > 2 ? 1.5 : 0.5;
  score += cashFlowNegative ? 1 : 2;

  return {
    debtEquity,
    currentRatio,
    interestCoverage,
    ocfTrend,
    fcfTrend,
    cashFlowNegative,
    totalDebt: balance?.[0]?.totalDebt ?? NaN,
    score: Math.min(10, score)
  };
}

function calculateValuation(ratios, quote, profile) {
  const pe = ratios.peRatioTTM ?? quote.pe ?? NaN;
  const pb = ratios.priceToBookRatioTTM ?? NaN;
  const peg = ratios.pegRatioTTM ?? NaN;
  const evEbitda = ratios.enterpriseValueMultipleTTM ?? NaN;

  // Simplified proxy baseline for initial SaaS MVP; can be replaced by true industry peer set later.
  const industryPE = 22;
  let valuationClass = "Fairly Valued";
  if (pe < industryPE * 0.85) valuationClass = "Undervalued";
  if (pe > industryPE * 1.15) valuationClass = "Overvalued";

  let score = 0;
  score += pe < 20 ? 3 : pe < 30 ? 2 : 1;
  score += pb < 4 ? 2 : pb < 8 ? 1.2 : 0.6;
  score += peg < 1.5 ? 2.5 : peg < 2.5 ? 1.5 : 0.6;
  score += evEbitda < 15 ? 2.5 : evEbitda < 25 ? 1.5 : 0.6;

  return {
    pe,
    pb,
    peg,
    evEbitda,
    industryPE,
    industry: profile.industry || "N/A",
    valuationClass,
    score: Math.min(10, score)
  };
}

function calculateTechnicalOverview(prices, quote) {
  const closeList = prices.slice(0, 220).map((p) => p.close).filter(Number.isFinite);
  const sma = (arr, n) => arr.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const dma50 = closeList.length >= 50 ? sma(closeList, 50) : NaN;
  const dma200 = closeList.length >= 200 ? sma(closeList, 200) : NaN;

  const price = quote.price ?? closeList[0] ?? NaN;
  let trend = "Neutral";
  if (Number.isFinite(price) && Number.isFinite(dma50) && Number.isFinite(dma200)) {
    if (price > dma50 && dma50 > dma200) trend = "Bullish";
    else if (price < dma50 && dma50 < dma200) trend = "Bearish";
  }

  return { dma50, dma200, rsi: NaN, trend };
}

function calculateBusinessQuality(profile) {
  const marketCap = profile.mktCap ?? NaN;
  const promoterHolding = profile.heldPercentInsiders ? profile.heldPercentInsiders * 100 : NaN;
  const institutionalHolding = profile.heldPercentInstitutions ? profile.heldPercentInstitutions * 100 : NaN;

  let marketCapClass = "Micro Cap";
  if (marketCap >= 10e9) marketCapClass = "Large Cap";
  else if (marketCap >= 2e9) marketCapClass = "Mid Cap";
  else if (marketCap >= 300e6) marketCapClass = "Small Cap";

  const riskFlag = !Number.isFinite(promoterHolding) || promoterHolding <= 0
    ? "Risk: promoter/insider holding unavailable or zero"
    : promoterHolding < 5
      ? "Risk: low promoter/insider alignment"
      : "No major promoter risk";

  let score = 0;
  score += marketCapClass === "Large Cap" ? 3 : marketCapClass === "Mid Cap" ? 2.2 : 1.5;
  score += Number.isFinite(promoterHolding) && promoterHolding > 5 ? 2.5 : 1;
  score += Number.isFinite(institutionalHolding) && institutionalHolding > 30 ? 2.5 : 1.5;
  score += profile.description ? 2 : 1;

  return {
    sector: profile.sector || "N/A",
    industry: profile.industry || "N/A",
    description: profile.description || "No description available.",
    marketCap,
    marketCapClass,
    promoterHolding,
    institutionalHolding,
    riskFlag,
    score: Math.min(10, score)
  };
}

function generateFinalScore(parts) {
  const total = (
    parts.growth.score * 2 +
    parts.profitability.score * 2 +
    parts.financial.score * 2 +
    parts.valuation.score * 2 +
    parts.business.score * 2
  );

  let verdict = "AVOID";
  if (total >= 80) verdict = "STRONG INVEST";
  else if (total >= 60) verdict = "INVEST WITH CAUTION";
  else if (total >= 40) verdict = "HOLD / SPECULATIVE";

  return { total, verdict };
}

// === UI layer ===
function appendProgress(parent, label, value) {
  const node = elements.progressTemplate.content.cloneNode(true);
  node.querySelector(".label").textContent = label;
  node.querySelector(".value").textContent = `${fmt.n(value, 1)} / 10`;
  const bar = node.querySelector(".progress-bar");
  setTimeout(() => {
    bar.style.width = `${Math.max(0, Math.min(100, value * 10))}%`;
  }, 80);
  parent.appendChild(node);
}

function renderUI(data, analysis) {
  const { profile, symbol } = data;
  const { business, growth, profitability, financial, valuation, technical, final } = analysis;

  elements.businessCard.innerHTML = `
    <h2>1) Business & Industry Analysis</h2>
    <div class="grid-list">
      <div><strong>Symbol:</strong> ${symbol}</div>
      <div><strong>Sector:</strong> ${business.sector}</div>
      <div><strong>Industry:</strong> ${business.industry}</div>
      <div><strong>Market Cap:</strong> ${fmt.curB(business.marketCap)} (${business.marketCapClass})</div>
      <div><strong>Promoter/Insider:</strong> ${fmt.pct(business.promoterHolding)}</div>
      <div><strong>Institutional:</strong> ${fmt.pct(business.institutionalHolding)}</div>
    </div>
    <p class="muted">${business.description.slice(0, 260)}...</p>
    <p>${business.riskFlag.includes("No major") ? getBadge(business.riskFlag, "success") : getBadge(business.riskFlag, "warn")}</p>
  `;

  elements.growthCard.innerHTML = `
    <h2>2) Growth Analysis (5Y)</h2>
    <p>Revenue CAGR: <strong>${fmt.pct(growth.revenueCAGR)}</strong></p>
    <p>Net Profit CAGR: <strong>${fmt.pct(growth.profitCAGR)}</strong></p>
    <p>EPS CAGR: <strong>${fmt.pct(growth.epsCAGR)}</strong></p>
    <p>${growth.inconsistent ? getBadge("Growth volatility detected", "warn") : getBadge("Growth appears stable", "success")}</p>
  `;
  appendProgress(elements.growthCard, "Growth Stability Score", growth.score);

  elements.profitabilityCard.innerHTML = `
    <h2>3) Profitability & Efficiency</h2>
    <p>ROE: <strong>${fmt.pct(profitability.roe)}</strong> (ideal > 15%)</p>
    <p>ROCE: <strong>${fmt.pct(profitability.roce)}</strong> (ideal > 15%)</p>
    <p>Operating Margin: <strong>${fmt.pct(profitability.opMargin)}</strong></p>
    <p>Net Margin: <strong>${fmt.pct(profitability.netMargin)}</strong> vs ${profitability.industry}</p>
    <p>Asset Turnover: <strong>${fmt.n(profitability.assetTurnover)}</strong></p>
  `;
  appendProgress(elements.profitabilityCard, "Profitability Score", profitability.score);

  elements.financialCard.innerHTML = `
    <h2>4) Financial Health</h2>
    <p>Debt/Equity: <strong>${fmt.n(financial.debtEquity)}</strong></p>
    <p>Current Ratio: <strong>${fmt.n(financial.currentRatio)}</strong></p>
    <p>Interest Coverage: <strong>${fmt.n(financial.interestCoverage)}</strong></p>
    <p>OCF Trend (3Y): <strong>${financial.ocfTrend.map((x) => fmt.curB(x)).join(" → ")}</strong></p>
    <p>FCF Trend (3Y): <strong>${financial.fcfTrend.map((x) => fmt.curB(x)).join(" → ")}</strong></p>
    <p>${financial.cashFlowNegative ? getBadge("Negative cash-flow risk", "danger") : getBadge("Cash-flow quality healthy", "success")}</p>
  `;
  appendProgress(elements.financialCard, "Financial Strength Score", financial.score);

  elements.valuationCard.innerHTML = `
    <h2>5) Valuation Analysis</h2>
    <p>PE: <strong>${fmt.n(valuation.pe)}</strong> (industry proxy: ${valuation.industryPE})</p>
    <p>PB: <strong>${fmt.n(valuation.pb)}</strong></p>
    <p>PEG: <strong>${fmt.n(valuation.peg)}</strong></p>
    <p>EV/EBITDA: <strong>${fmt.n(valuation.evEbitda)}</strong></p>
    <p>${valuation.valuationClass === "Undervalued" ? getBadge(valuation.valuationClass, "success") : valuation.valuationClass === "Overvalued" ? getBadge(valuation.valuationClass, "danger") : getBadge(valuation.valuationClass, "info")}</p>
  `;
  appendProgress(elements.valuationCard, "Valuation Score", valuation.score);

  elements.technicalCard.innerHTML = `
    <h2>6) Technical Overview</h2>
    <p>50 DMA: <strong>${fmt.n(technical.dma50)}</strong></p>
    <p>200 DMA: <strong>${fmt.n(technical.dma200)}</strong></p>
    <p>RSI: <strong>${fmt.n(technical.rsi)}</strong> <span class="muted">(add RSI endpoint if required)</span></p>
    <p>Trend: <strong>${technical.trend}</strong></p>
  `;

  elements.verdictCard.innerHTML = `
    <h2>7) Final Investment Verdict Engine</h2>
    <div class="grid-list">
      <div>Growth (20%): <strong>${fmt.n(growth.score, 1)}</strong></div>
      <div>Profitability (20%): <strong>${fmt.n(profitability.score, 1)}</strong></div>
      <div>Financial Health (20%): <strong>${fmt.n(financial.score, 1)}</strong></div>
      <div>Valuation (20%): <strong>${fmt.n(valuation.score, 1)}</strong></div>
      <div>Business Quality (20%): <strong>${fmt.n(business.score, 1)}</strong></div>
      <div>Total Score (100): <strong>${fmt.n(final.total, 1)}</strong></div>
    </div>
    <p>${final.verdict === "STRONG INVEST" ? getBadge(final.verdict, "success") : final.verdict === "INVEST WITH CAUTION" ? getBadge(final.verdict, "warn") : final.verdict === "HOLD / SPECULATIVE" ? getBadge(final.verdict, "info") : getBadge(final.verdict, "danger")}</p>
    <small>Weighted model: 20% each for Growth, Profitability, Financial Strength, Valuation, and Business Quality.</small>
  `;

  elements.dashboard.classList.remove("hidden");
  void profile; // keeps lint-happy if using strict tooling later
}

// === Event wiring ===
elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();
  elements.dashboard.classList.add("hidden");

  const symbol = sanitizeSymbol(elements.symbolInput.value);
  if (!symbol || symbol.length < 1) {
    showError("Please enter a valid stock ticker or company symbol.");
    return;
  }

  if (API_KEY === "YOUR_API_KEY") {
    showError("Please set your Financial Modeling Prep API key in script.js to fetch live data.");
    return;
  }

  try {
    toggleLoading(true);
    const data = await fetchData(symbol);

    const business = calculateBusinessQuality(data.profile);
    const growth = calculateGrowth(data.income);
    const profitability = calculateProfitability(data.ratios, data.profile);
    const financial = calculateFinancialStrength(data.ratios, data.balance, data.cashFlow);
    const valuation = calculateValuation(data.ratios, data.quote, data.profile);
    const technical = calculateTechnicalOverview(data.prices, data.quote);
    const final = generateFinalScore({ growth, profitability, financial, valuation, business });

    renderUI(data, { business, growth, profitability, financial, valuation, technical, final });
  } catch (error) {
    showError(error.message || "Something went wrong while generating analysis.");
  } finally {
    toggleLoading(false);
  }
});

elements.themeToggle.addEventListener("click", () => {
  const html = document.documentElement;
  const nextTheme = html.dataset.theme === "dark" ? "light" : "dark";
  html.dataset.theme = nextTheme;
  elements.themeToggle.textContent = nextTheme === "dark" ? "🌙 Dark" : "☀️ Light";
});
