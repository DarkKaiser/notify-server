(() => {
  'use strict';

  const TASK_ID = 'KURLY';
  const SAVED_USERNAME_KEY = 'notify_dashboard_saved_username';

  const state = {
    status: 'watched',
    sort: 'discount_rate',
    query: '',
    range: '30d',
    showHeartbeat: false,
    products: [],
    selectedProductId: null,
    selectedHistory: null,
    chart: null,
    searchTimer: null,
    lookupPreview: null,
    lookupInput: '',
    removeTarget: null,
  };

  const els = {
    loginOverlay: document.getElementById('login-overlay'),
    loginForm: document.getElementById('login-form'),
    loginUsername: document.getElementById('username'),
    loginPassword: document.getElementById('password'),
    rememberUsername: document.getElementById('remember-username'),
    loginError: document.getElementById('login-error'),
    loginSubmit: document.getElementById('login-submit'),

    appShell: document.getElementById('app-shell'),
    lastCheckedAt: document.getElementById('last-checked-at'),
    currentUserPill: document.getElementById('current-user-pill'),
    currentUserBadge: document.getElementById('current-user-badge'),
    openAddModalBtn: document.getElementById('open-add-modal-btn'),
    runCollectBtn: document.getElementById('run-collect-btn'),
    refreshBtn: document.getElementById('refresh-btn'),
    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    logoutBtn: document.getElementById('logout-btn'),

    kpiWatched: document.getElementById('kpi-watched'),
    kpiOnSale: document.getElementById('kpi-on-sale'),
    kpiLowest: document.getElementById('kpi-lowest'),
    kpiUnavailable: document.getElementById('kpi-unavailable'),
    kpiUnwatched: document.getElementById('kpi-unwatched'),

    searchInput: document.getElementById('search-input'),
    sortSelect: document.getElementById('sort-select'),
    productCountLabel: document.getElementById('product-count-label'),
    productList: document.getElementById('product-list'),

    detailEmpty: document.getElementById('detail-empty'),
    detailContent: document.getElementById('detail-content'),
    detailThumbLink: document.getElementById('detail-thumb-link'),
    detailThumbImg: document.getElementById('detail-thumb-img'),
    detailThumbFallback: document.getElementById('detail-thumb-fallback'),
    detailBadges: document.getElementById('detail-badges'),
    detailName: document.getElementById('detail-name'),
    detailCode: document.getElementById('detail-code'),
    detailChanged: document.getElementById('detail-changed'),
    detailChecked: document.getElementById('detail-checked'),
    detailUrl: document.getElementById('detail-url'),
    toggleWatchBtn: document.getElementById('toggle-watch-btn'),
    readdWatchBtn: document.getElementById('readd-watch-btn'),
    removeWatchBtn: document.getElementById('remove-watch-btn'),

    addModal: document.getElementById('add-product-modal'),
    lookupForm: document.getElementById('lookup-form'),
    addProductInput: document.getElementById('add-product-input'),
    lookupBtn: document.getElementById('lookup-btn'),
    addModalError: document.getElementById('add-modal-error'),
    lookupPreview: document.getElementById('lookup-preview'),
    previewThumbImg: document.getElementById('preview-thumb-img'),
    previewThumbFallback: document.getElementById('preview-thumb-fallback'),
    previewCode: document.getElementById('preview-code'),
    previewStatusBadge: document.getElementById('preview-status-badge'),
    previewName: document.getElementById('preview-name'),
    previewEffectivePrice: document.getElementById('preview-effective-price'),
    previewOrigPrice: document.getElementById('preview-orig-price'),
    previewDiscount: document.getElementById('preview-discount'),
    previewNotice: document.getElementById('preview-notice'),
    confirmResumeBtn: document.getElementById('confirm-resume-btn'),
    confirmAddBtn: document.getElementById('confirm-add-btn'),

    removeModal: document.getElementById('remove-product-modal'),
    removeTargetName: document.getElementById('remove-target-name'),
    removeTargetCode: document.getElementById('remove-target-code'),
    deleteHistoryCheckbox: document.getElementById('delete-history-checkbox'),
    deleteHistoryHint: document.getElementById('delete-history-hint'),
    removeModalError: document.getElementById('remove-modal-error'),
    confirmRemoveBtn: document.getElementById('confirm-remove-btn'),

    toastContainer: document.getElementById('toast-container'),

    metricCurrent: document.getElementById('metric-current'),
    metricDiscount: document.getElementById('metric-discount'),
    metricOriginal: document.getElementById('metric-original'),
    metricLowest: document.getElementById('metric-lowest'),
    metricLowestAt: document.getElementById('metric-lowest-at'),
    metricPeriodMax: document.getElementById('metric-period-max'),
    metricPeriodMin: document.getElementById('metric-period-min'),
    metricPeriodAvg: document.getElementById('metric-period-avg'),
    metricChangeCount: document.getElementById('metric-change-count'),

    chartCanvas: document.getElementById('price-chart'),
    showHeartbeatToggle: document.getElementById('show-heartbeat-toggle'),
    historyTbody: document.getElementById('history-tbody'),
  };

  // --- 포맷 유틸 ---
  const krwFmt = new Intl.NumberFormat('ko-KR');

  function formatKRW(val) {
    if (val == null || val <= 0) return '-';
    return `${krwFmt.format(val)}원`;
  }

  function isValidTimestamp(isoStr) {
    if (!isoStr) return false;
    const d = new Date(isoStr);
    return !Number.isNaN(d.getTime()) && d.getUTCFullYear() > 1970;
  }

  function formatKSTDateTime(isoStr, compact = false) {
    if (!isValidTimestamp(isoStr)) return '-';
    const d = new Date(isoStr);

    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);

    const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
    if (compact) {
      return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
    }
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
  }

  function formatKSTDate(isoStr) {
    if (!isValidTimestamp(isoStr)) return '-';
    const d = new Date(isoStr);

    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);

    const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  }

  function formatAxisTick(ms, spanMs) {
    const d = new Date(ms);
    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: '2-digit',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';

    if (spanMs <= 3 * 24 * 3600 * 1000) {
      return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
    }
    if (spanMs >= 180 * 24 * 3600 * 1000) {
      return `${get('year')}.${get('month')}.${get('day')}`;
    }
    return `${get('month')}/${get('day')}`;
  }

  function reasonLabel(reason) {
    switch (reason) {
      case 'initial':
        return { text: '최초 기록', cls: 'badge-brand' };
      case 'change':
        return { text: '가격 변동', cls: 'badge-amber' };
      case 'heartbeat':
        return { text: '일별 기준점', cls: 'badge-muted' };
      case 'current':
        return { text: '현재 유지', cls: 'badge-muted' };
      default:
        return { text: reason || '-', cls: 'badge-muted' };
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, type = 'info') {
    if (!els.toastContainer) return;
    const node = document.createElement('div');
    node.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    node.textContent = message;
    els.toastContainer.appendChild(node);
    setTimeout(() => {
      node.remove();
    }, 3600);
  }

  function applyThumbElement(imgEl, fallbackEl, imageUrl, altText) {
    if (!imgEl || !fallbackEl) return;
    if (imageUrl) {
      imgEl.onload = () => {
        imgEl.classList.remove('hidden');
        fallbackEl.classList.add('hidden');
      };
      imgEl.onerror = () => {
        imgEl.classList.add('hidden');
        fallbackEl.classList.remove('hidden');
      };
      imgEl.alt = altText || '';
      imgEl.src = imageUrl;
      imgEl.classList.remove('hidden');
      fallbackEl.classList.add('hidden');
    } else {
      imgEl.removeAttribute('src');
      imgEl.classList.add('hidden');
      fallbackEl.classList.remove('hidden');
    }
  }

  // --- API 클라이언트 ---
  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });

    if (res.status === 401) {
      showLogin();
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData.message || '인증이 필요합니다.');
      err.status = 401;
      throw err;
    }

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body.message || `요청 처리 실패 (HTTP ${res.status})`);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  // --- 테마 관리 ---
  function initTheme() {
    const saved = localStorage.getItem('notify_dashboard_theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'));
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('notify_dashboard_theme', theme);
    els.themeToggleBtn.textContent = theme === 'dark' ? '라이트 모드' : '다크 모드';
    if (state.selectedHistory) {
      renderChart(state.selectedHistory);
    }
  }

  // --- 인증 화면 전환 ---
  function restoreSavedUsername() {
    const saved = localStorage.getItem(SAVED_USERNAME_KEY);
    if (saved) {
      els.loginUsername.value = saved;
      els.rememberUsername.checked = true;
      return true;
    }
    els.rememberUsername.checked = false;
    return false;
  }

  function showLogin(errorMsg = '') {
    els.appShell.classList.add('hidden');
    els.loginOverlay.classList.remove('hidden');
    if (errorMsg) {
      els.loginError.textContent = errorMsg;
      els.loginError.classList.remove('hidden');
    } else {
      els.loginError.classList.add('hidden');
    }

    const hasSaved = restoreSavedUsername();
    if (hasSaved) {
      els.loginPassword.focus();
    } else {
      els.loginUsername.focus();
    }
  }

  function showApp(user) {
    els.loginOverlay.classList.add('hidden');
    els.appShell.classList.remove('hidden');
    const username = user?.username || '인증됨';
    els.currentUserBadge.textContent = username;
    if (els.currentUserPill) {
      els.currentUserPill.title = `로그인 계정: ${username}`;
    }
  }

  async function checkSession() {
    try {
      const res = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
      if (!res.ok) {
        showLogin();
        return;
      }
      const body = await res.json();
      showApp(body.data);
      await loadProducts(true);
    } catch {
      showLogin();
    }
  }

  // --- 데이터 로드 ---
  async function loadProducts(autoSelectFirst = false) {
    const params = new URLSearchParams({
      status: state.status,
      sort: state.sort,
    });
    if (state.query) {
      params.set('q', state.query);
    }

    try {
      const body = await apiFetch(`/api/v1/price-history/${TASK_ID}/products?${params.toString()}`);
      const data = body.data || {};
      const summary = data.summary || {};
      const products = data.products || [];

      state.products = products;
      renderSummary(summary);
      renderProductList(products);

      if (products.length > 0) {
        const stillExists = products.some((p) => p.product_id === state.selectedProductId);
        if (autoSelectFirst && (!state.selectedProductId || !stillExists)) {
          await selectProduct(products[0].product_id);
        } else if (stillExists) {
          await selectProduct(state.selectedProductId);
        }
      } else if (!state.selectedProductId) {
        els.detailContent.classList.add('hidden');
        els.detailEmpty.classList.remove('hidden');
      }
    } catch (err) {
      if (err.status !== 401) {
        els.productList.innerHTML = `<div class="list-empty-msg">목록을 불러오지 못했습니다: ${escapeHtml(err.message)}</div>`;
      }
    }
  }

  async function selectProduct(productId) {
    state.selectedProductId = productId;
    highlightSelectedItem();

    try {
      const body = await apiFetch(
        `/api/v1/price-history/${TASK_ID}/products/${encodeURIComponent(productId)}?range=${encodeURIComponent(state.range)}`
      );
      state.selectedHistory = body.data;
      renderDetail(body.data);
    } catch (err) {
      if (err.status !== 401) {
        console.error('상품 이력 조회 실패:', err);
      }
    }
  }

  // --- 렌더링 ---
  function renderSummary(summary) {
    els.kpiWatched.textContent = krwFmt.format(summary.total_watched_count || 0);
    els.kpiOnSale.textContent = krwFmt.format(summary.on_sale_count || 0);
    els.kpiLowest.textContent = krwFmt.format(summary.lowest_price_count || 0);
    els.kpiUnavailable.textContent = krwFmt.format(summary.unavailable_count || 0);
    els.kpiUnwatched.textContent = krwFmt.format(summary.unwatched_count || 0);
    els.lastCheckedAt.textContent = summary.last_checked_at ? formatKSTDateTime(summary.last_checked_at) : '수집 대기 중';
  }

  function renderProductList(products) {
    els.productCountLabel.textContent = `${products.length}개 상품`;

    if (products.length === 0) {
      els.productList.innerHTML = `
        <div class="list-empty-msg">
          조건에 맞는 상품이 없습니다.<br />
          첫 수집이 실행되면 가격 이력이 자동으로 쌓입니다.
        </div>`;
      return;
    }

    const html = products
      .map((p) => {
        const isActive = p.product_id === state.selectedProductId;
        const badges = [];
        if (p.is_unavailable) {
          badges.push('<span class="badge badge-muted">판매 종료</span>');
        } else {
          if (p.discount_rate > 0) {
            badges.push(`<span class="badge badge-sale">-${p.discount_rate}%</span>`);
          }
          if (p.is_lowest_now) {
            badges.push('<span class="badge badge-lowest">역대 최저가</span>');
          }
        }
        if (!p.is_watched) {
          badges.push(
            p.in_watch_list
              ? '<span class="badge badge-amber">감시 중지</span>'
              : '<span class="badge badge-muted">감시 제외</span>'
          );
        }

        let priceHtml = '';
        if (p.is_unavailable) {
          priceHtml = '<span class="price-unavailable">판매 종료</span>';
        } else {
          const origHtml = p.price > p.effective_price ? `<span class="price-orig">${formatKRW(p.price)}</span>` : '';
          priceHtml = `<span class="price-now">${formatKRW(p.effective_price)}</span>${origHtml}`;
        }

        let deltaHtml = '';
        if (!p.is_unavailable && p.price_change < 0) {
          deltaHtml = `<span class="delta-down">▼ ${krwFmt.format(Math.abs(p.price_change))}원</span>`;
        } else if (!p.is_unavailable && p.price_change > 0) {
          deltaHtml = `<span class="delta-up">▲ ${krwFmt.format(p.price_change)}원</span>`;
        }

        const thumbHtml = p.image_url
          ? `<img class="product-thumb-sm" src="${escapeHtml(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.classList.add('hidden');this.nextElementSibling.classList.remove('hidden');" /><span class="thumb-fallback thumb-fallback-sm hidden" aria-hidden="true">🛍️</span>`
          : `<span class="thumb-fallback thumb-fallback-sm" aria-hidden="true">🛍️</span>`;

        let changedHtml = '';
        if (isValidTimestamp(p.last_changed_at)) {
          changedHtml = `<span class="product-item-changed" title="최근 가격·상태 변동 일시 (KST)">변동 ${formatKSTDateTime(p.last_changed_at, true)}</span>`;
        } else if (state.sort === 'updated_at') {
          changedHtml = '<span class="product-item-changed">변동 이력 없음</span>';
        }

        const badgesHtml = badges.length > 0
          ? `<div class="product-item-badges">${badges.join('')}</div>`
          : '';
        const deltaRowHtml = deltaHtml || changedHtml
          ? `<div class="product-item-delta">${deltaHtml}${changedHtml}</div>`
          : '';

        return `
          <button type="button" class="product-item ${isActive ? 'active' : ''}" data-product-id="${escapeHtml(p.product_id)}" role="option" aria-selected="${isActive}">
            ${thumbHtml}
            <div class="product-item-body">
              <div class="product-item-top">
                <span class="product-item-name">${escapeHtml(p.name || `상품 #${p.product_id}`)}</span>
              </div>
              <div class="product-item-bottom">
                <div class="price-group">${priceHtml}</div>
                ${badgesHtml}
              </div>
              ${deltaRowHtml}
            </div>
          </button>`;
      })
      .join('');

    els.productList.innerHTML = html;
  }

  function highlightSelectedItem() {
    els.productList.querySelectorAll('.product-item').forEach((node) => {
      const matched = node.dataset.productId === state.selectedProductId;
      node.classList.toggle('active', matched);
      node.setAttribute('aria-selected', matched ? 'true' : 'false');
    });
  }

  function renderDetail(data) {
    if (!data || !data.product) return;

    const p = data.product;
    const stats = data.period_stats || {};

    els.detailEmpty.classList.add('hidden');
    els.detailContent.classList.remove('hidden');

    const badges = [];
    if (p.is_unavailable) {
      badges.push('<span class="badge badge-muted">판매 종료</span>');
    } else if (p.is_lowest_now) {
      badges.push('<span class="badge badge-lowest">역대 최저가 달성</span>');
    }
    if (!p.is_watched) {
      badges.push(
        p.in_watch_list
          ? '<span class="badge badge-amber">감시 중지됨</span>'
          : '<span class="badge badge-muted">감시 대상 아님 (이력 보관)</span>'
      );
    }
    els.detailBadges.innerHTML = badges.join('');

    // 감시 상태별 액션 버튼 구성
    if (p.is_watched) {
      els.toggleWatchBtn.textContent = '감시 중지';
      els.toggleWatchBtn.className = 'btn btn-outline';
      els.toggleWatchBtn.classList.remove('hidden');
      els.readdWatchBtn.classList.add('hidden');
      els.removeWatchBtn.textContent = '감시 대상 제거';
      els.removeWatchBtn.classList.remove('hidden');
    } else if (p.in_watch_list) {
      els.toggleWatchBtn.textContent = '감시 재개';
      els.toggleWatchBtn.className = 'btn btn-emerald';
      els.toggleWatchBtn.classList.remove('hidden');
      els.readdWatchBtn.classList.add('hidden');
      els.removeWatchBtn.textContent = '감시 대상 제거';
      els.removeWatchBtn.classList.remove('hidden');
    } else {
      els.toggleWatchBtn.classList.add('hidden');
      els.readdWatchBtn.classList.remove('hidden');
      els.removeWatchBtn.textContent = '이력 완전 삭제';
      els.removeWatchBtn.classList.remove('hidden');
    }

    els.detailName.textContent = p.name || `상품 #${p.product_id}`;
    els.detailCode.textContent = p.product_id;
    els.detailChanged.textContent = isValidTimestamp(p.last_changed_at) ? formatKSTDateTime(p.last_changed_at) : '변동 이력 없음';
    els.detailChecked.textContent = isValidTimestamp(p.last_checked_at) ? formatKSTDateTime(p.last_checked_at) : '수집 대기 중';

    applyThumbElement(els.detailThumbImg, els.detailThumbFallback, p.image_url, p.name);
    if (p.url) {
      els.detailThumbLink.href = p.url;
      els.detailUrl.href = p.url;
      els.detailUrl.classList.remove('hidden');
    } else {
      els.detailThumbLink.removeAttribute('href');
      els.detailUrl.classList.add('hidden');
    }

    // 지표 카드
    if (p.is_unavailable) {
      els.metricCurrent.textContent = '판매 종료';
      els.metricDiscount.classList.add('hidden');
      els.metricOriginal.textContent = p.price > 0 ? `마지막 확인 정가 ${formatKRW(p.price)}` : '현재 구매 불가';
    } else {
      els.metricCurrent.textContent = formatKRW(p.effective_price);
      if (p.discount_rate > 0) {
        els.metricDiscount.textContent = `${p.discount_rate}% 할인`;
        els.metricDiscount.classList.remove('hidden');
        els.metricOriginal.textContent = `정가 ${formatKRW(p.price)}`;
      } else {
        els.metricDiscount.classList.add('hidden');
        els.metricOriginal.textContent = '할인 미적용 (정가 판매)';
      }
    }

    els.metricLowest.textContent = formatKRW(p.lowest_price);
    els.metricLowestAt.textContent = p.lowest_price_at ? `달성일: ${formatKSTDate(p.lowest_price_at)}` : '기록 없음';

    els.metricPeriodMax.textContent = formatKRW(stats.max_price);
    els.metricPeriodMin.textContent = stats.min_price > 0 ? `기간 최저가: ${formatKRW(stats.min_price)}` : '유효 가격 없음';

    els.metricPeriodAvg.textContent = formatKRW(stats.avg_price);
    els.metricChangeCount.textContent = `선택 기간 변동 ${stats.change_count || 0}회`;

    renderChart(data);
    renderHistoryTable(data);
  }

  function getRangeStartMs(range) {
    const now = Date.now();
    const day = 24 * 3600 * 1000;
    switch (range) {
      case '7d': return now - 7 * day;
      case '30d': return now - 30 * day;
      case '90d': return now - 90 * day;
      case '180d': return now - 180 * day;
      case '1y': return now - 365 * day;
      default: return null;
    }
  }

  function renderChart(data) {
    const p = data.product;
    const history = data.history || [];
    const baseline = data.baseline || null;

    const points = [];
    const rangeStartMs = getRangeStartMs(state.range);

    // 기간 시작 직전 기준점이 있다면 기간 시작 지점에 앵커 포인트 추가 (계단선 끊김 방지)
    if (baseline) {
      const baseMs = new Date(baseline.recorded_at).getTime();
      const anchorMs = rangeStartMs && rangeStartMs > baseMs ? rangeStartMs : baseMs;
      points.push({ ...baseline, x: anchorMs, isAnchor: true });
    }

    for (const pt of history) {
      points.push({ ...pt, x: new Date(pt.recorded_at).getTime() });
    }

    // 마지막 기록 이후 마지막 수집 확인 시각까지 현재 가격 수평선 연장
    if (points.length > 0 && isValidTimestamp(p.last_checked_at)) {
      const lastPt = points[points.length - 1];
      const checkedMs = new Date(p.last_checked_at).getTime();
      if (checkedMs > lastPt.x + 60 * 1000) {
        points.push({
          ...lastPt,
          recorded_at: p.last_checked_at,
          reason: 'current',
          x: checkedMs,
          isSyntheticEnd: true,
        });
      }
    }

    const effectiveSeries = points.map((pt) => ({
      x: pt.x,
      y: pt.is_unavailable || pt.effective_price <= 0 ? null : pt.effective_price,
      meta: pt,
    }));

    const originalSeries = points.map((pt) => ({
      x: pt.x,
      y: pt.is_unavailable || pt.price <= 0 ? null : pt.price,
      meta: pt,
    }));

    const xs = points.map((pt) => pt.x);
    let minX = xs.length > 0 ? Math.min(...xs) : Date.now() - 24 * 3600 * 1000;
    let maxX = xs.length > 0 ? Math.max(...xs) : Date.now();
    if (minX === maxX) {
      minX -= 12 * 3600 * 1000;
      maxX += 12 * 3600 * 1000;
    }
    const spanMs = maxX - minX;

    const lowestSeries =
      p.lowest_price > 0
        ? [
            { x: minX, y: p.lowest_price },
            { x: maxX, y: p.lowest_price },
          ]
        : [];

    const styles = getComputedStyle(document.documentElement);
    const brandColor = styles.getPropertyValue('--brand').trim() || '#5f0080';
    const emeraldColor = styles.getPropertyValue('--emerald').trim() || '#059669';
    const textMuted = styles.getPropertyValue('--text-muted').trim() || '#6b7280';
    const gridColor = styles.getPropertyValue('--border-color').trim() || '#e5e7eb';

    if (state.chart) {
      state.chart.destroy();
      state.chart = null;
    }

    const ctx = els.chartCanvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 340);
    gradient.addColorStop(0, brandColor + '33');
    gradient.addColorStop(1, brandColor + '00');

    state.chart = new Chart(ctx, {
      type: 'line',
      data: {
        datasets: [
          {
            label: '실구매가',
            data: effectiveSeries,
            borderColor: brandColor,
            backgroundColor: gradient,
            borderWidth: 2.5,
            stepped: 'before',
            fill: true,
            spanGaps: false,
            pointRadius: (ctxArg) => {
              const raw = ctxArg.raw;
              if (!raw || !raw.meta) return 0;
              if (raw.meta.isAnchor || raw.meta.isSyntheticEnd) return 0;
              return raw.meta.reason === 'change' || raw.meta.reason === 'initial' ? 4 : 2;
            },
            pointHoverRadius: 6,
            pointBackgroundColor: brandColor,
          },
          {
            label: '정가',
            data: originalSeries,
            borderColor: textMuted,
            borderWidth: 1.5,
            borderDash: [5, 5],
            stepped: 'before',
            fill: false,
            spanGaps: false,
            pointRadius: 0,
            pointHoverRadius: 4,
          },
          {
            label: '역대 최저가',
            data: lowestSeries,
            borderColor: emeraldColor,
            borderWidth: 1.5,
            borderDash: [3, 4],
            fill: false,
            pointRadius: 0,
            pointHoverRadius: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'nearest',
          axis: 'x',
          intersect: false,
        },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              color: textMuted,
              usePointStyle: true,
              boxWidth: 10,
              font: { size: 12 },
            },
          },
          tooltip: {
            padding: 12,
            callbacks: {
              title: (items) => {
                if (!items.length) return '';
                const raw = items[0].raw;
                return formatKSTDateTime(raw?.meta?.recorded_at || new Date(raw.x).toISOString());
              },
              label: (item) => {
                if (item.datasetIndex === 2) {
                  return `역대 최저가: ${formatKRW(item.parsed.y)}`;
                }
                const meta = item.raw?.meta;
                if (meta && meta.is_unavailable) {
                  return `${item.dataset.label}: 판매 종료`;
                }
                if (item.datasetIndex === 0 && meta) {
                  const rateStr = meta.discount_rate > 0 ? ` (${meta.discount_rate}% 할인)` : '';
                  return `실구매가: ${formatKRW(item.parsed.y)}${rateStr}`;
                }
                return `${item.dataset.label}: ${formatKRW(item.parsed.y)}`;
              },
              afterBody: (items) => {
                const first = items.find((it) => it.datasetIndex === 0 && it.raw?.meta);
                if (!first) return '';
                const info = reasonLabel(first.raw.meta.reason);
                return `기록 구분: ${info.text}`;
              },
            },
          },
        },
        scales: {
          x: {
            type: 'linear',
            min: minX,
            max: maxX,
            grid: {
              color: gridColor,
              drawBorder: false,
            },
            ticks: {
              color: textMuted,
              maxTicksLimit: 7,
              callback: (val) => formatAxisTick(Number(val), spanMs),
            },
          },
          y: {
            beginAtZero: false,
            grace: '10%',
            grid: {
              color: gridColor,
              drawBorder: false,
            },
            ticks: {
              color: textMuted,
              callback: (val) => `${krwFmt.format(val)}원`,
            },
          },
        },
      },
    });
  }

  function renderHistoryTable(data) {
    const rawHistory = data.history || [];
    const filtered = state.showHeartbeat
      ? rawHistory
      : rawHistory.filter((pt) => pt.reason !== 'heartbeat');

    if (filtered.length === 0) {
      els.historyTbody.innerHTML = `
        <tr>
          <td colspan="6" class="list-empty-msg">선택한 기간에 기록된 변동 이력이 없습니다.</td>
        </tr>`;
      return;
    }

    // 직전 유효 가격 대비 변동폭 계산 (오래된 순으로 계산 후 최신순 표시)
    const enriched = [];
    let prevPrice = data.baseline && !data.baseline.is_unavailable ? data.baseline.effective_price : null;

    for (const pt of rawHistory) {
      let delta = null;
      let deltaPct = null;
      if (!pt.is_unavailable && pt.effective_price > 0 && prevPrice && prevPrice > 0) {
        delta = pt.effective_price - prevPrice;
        deltaPct = ((delta / prevPrice) * 100).toFixed(1);
      }
      if (!pt.is_unavailable && pt.effective_price > 0) {
        prevPrice = pt.effective_price;
      }
      if (state.showHeartbeat || pt.reason !== 'heartbeat') {
        enriched.push({ ...pt, delta, deltaPct });
      }
    }

    enriched.reverse();

    els.historyTbody.innerHTML = enriched
      .map((pt) => {
        const badge = reasonLabel(pt.reason);
        let deltaCell = '<span class="delta-flat">-</span>';
        if (pt.is_unavailable) {
          deltaCell = '<span class="badge badge-muted">판매 종료</span>';
        } else if (pt.delta != null && pt.delta < 0) {
          deltaCell = `<span class="delta-down">▼ ${krwFmt.format(Math.abs(pt.delta))}원 (${pt.deltaPct}%)</span>`;
        } else if (pt.delta != null && pt.delta > 0) {
          deltaCell = `<span class="delta-up">▲ ${krwFmt.format(pt.delta)}원 (+${pt.deltaPct}%)</span>`;
        } else if (pt.delta === 0) {
          deltaCell = '<span class="delta-flat">변동 없음</span>';
        }

        return `
          <tr>
            <td>${formatKSTDateTime(pt.recorded_at)}</td>
            <td><span class="badge ${badge.cls}">${badge.text}</span></td>
            <td class="num"><strong>${pt.is_unavailable ? '판매 종료' : formatKRW(pt.effective_price)}</strong></td>
            <td class="num">${pt.is_unavailable ? '-' : formatKRW(pt.price)}</td>
            <td class="num">${pt.is_unavailable ? '-' : (pt.discount_rate > 0 ? `${pt.discount_rate}%` : '-')}</td>
            <td class="num">${deltaCell}</td>
          </tr>`;
      })
      .join('');
  }

  // --- 이벤트 바인딩 ---
  function bindEvents() {
    els.loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      els.loginError.classList.add('hidden');
      els.loginSubmit.disabled = true;

      try {
        const username = els.loginUsername.value.trim();
        const res = await fetch('/api/v1/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            password: els.loginPassword.value,
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.message || '로그인에 실패했습니다.');
        }

        if (els.rememberUsername.checked && username) {
          localStorage.setItem(SAVED_USERNAME_KEY, username);
        } else {
          localStorage.removeItem(SAVED_USERNAME_KEY);
        }

        els.loginPassword.value = '';
        showApp(body.data);
        await loadProducts(true);
      } catch (err) {
        els.loginError.textContent = err.message;
        els.loginError.classList.remove('hidden');
      } finally {
        els.loginSubmit.disabled = false;
      }
    });

    els.logoutBtn.addEventListener('click', async () => {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      state.selectedProductId = null;
      state.selectedHistory = null;
      showLogin();
    });

    els.refreshBtn.addEventListener('click', () => loadProducts(false));

    els.themeToggleBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // 검색 입력 디바운스
    els.searchInput.addEventListener('input', (e) => {
      state.query = e.target.value.trim();
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => loadProducts(false), 200);
    });

    // '/' 단축키로 검색창 포커스
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && !els.appShell.classList.contains('hidden')) {
        e.preventDefault();
        els.searchInput.focus();
      }
    });

    // 상태 필터 칩 & KPI 카드 클릭
    const setStatusFilter = (status) => {
      state.status = status;
      document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.status === status);
      });
      loadProducts(true);
    };

    document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => setStatusFilter(chip.dataset.status));
    });

    document.querySelectorAll('.kpi-card[data-status-jump]').forEach((card) => {
      card.addEventListener('click', () => setStatusFilter(card.dataset.statusJump));
    });

    // 정렬 변경
    els.sortSelect.addEventListener('change', (e) => {
      state.sort = e.target.value;
      loadProducts(false);
    });

    // 상품 목록 클릭 (이벤트 위임)
    els.productList.addEventListener('click', (e) => {
      const item = e.target.closest('.product-item');
      if (!item) return;
      selectProduct(item.dataset.productId);
    });

    // 기간 탭 전환
    document.querySelectorAll('.range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.range = btn.dataset.range;
        document.querySelectorAll('.range-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.range === state.range);
        });
        if (state.selectedProductId) {
          selectProduct(state.selectedProductId);
        }
      });
    });

    // 일별 기준점 토글
    els.showHeartbeatToggle.addEventListener('change', (e) => {
      state.showHeartbeat = e.target.checked;
      if (state.selectedHistory) {
        renderHistoryTable(state.selectedHistory);
      }
    });

    // --- 감시 대상 관리 및 즉시 수집 이벤트 ---
    const closeModal = (modalEl) => {
      modalEl.classList.add('hidden');
    };

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.closeModal);
        if (target) closeModal(target);
      });
    });

    [els.addModal, els.removeModal].forEach((modalEl) => {
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) closeModal(modalEl);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal(els.addModal);
        closeModal(els.removeModal);
      }
    });

    // 1. 새 상품 등록 모달 열기
    const resetAddModal = () => {
      state.lookupPreview = null;
      state.lookupInput = '';
      els.addProductInput.value = '';
      els.addModalError.classList.add('hidden');
      els.lookupPreview.classList.add('hidden');
      els.confirmResumeBtn.classList.add('hidden');
      els.confirmAddBtn.disabled = true;
      els.confirmAddBtn.classList.remove('hidden');
    };

    els.openAddModalBtn.addEventListener('click', () => {
      resetAddModal();
      els.addModal.classList.remove('hidden');
      els.addProductInput.focus();
    });

    // 입력 변경 시 이전 미리보기 초기화
    els.addProductInput.addEventListener('input', () => {
      if (state.lookupPreview && els.addProductInput.value.trim() !== state.lookupInput) {
        state.lookupPreview = null;
        els.lookupPreview.classList.add('hidden');
        els.confirmResumeBtn.classList.add('hidden');
        els.confirmAddBtn.classList.remove('hidden');
        els.confirmAddBtn.disabled = true;
      }
    });

    // 상품 즉시 조회(검증)
    els.lookupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rawInput = els.addProductInput.value.trim();
      if (!rawInput) return;

      els.addModalError.classList.add('hidden');
      els.lookupPreview.classList.add('hidden');
      els.confirmResumeBtn.classList.add('hidden');
      els.confirmAddBtn.classList.remove('hidden');
      els.confirmAddBtn.disabled = true;
      els.lookupBtn.disabled = true;
      els.lookupBtn.textContent = '조회 중...';

      try {
        const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/lookup`, {
          method: 'POST',
          body: JSON.stringify({ input: rawInput }),
        });
        const pv = body.data;
        state.lookupPreview = pv;
        state.lookupInput = rawInput;

        els.previewCode.textContent = `상품코드 ${pv.product_id}`;
        els.previewName.textContent = pv.name || '(상품명 없음)';
        applyThumbElement(els.previewThumbImg, els.previewThumbFallback, pv.image_url, pv.name);

        if (pv.is_unavailable || !pv.name) {
          els.previewStatusBadge.textContent = '판매 종료 / 미존재';
          els.previewStatusBadge.className = 'badge badge-muted';
          els.previewEffectivePrice.textContent = '구매 불가';
          els.previewOrigPrice.textContent = '';
          els.previewDiscount.classList.add('hidden');
          els.previewNotice.textContent = '현재 판매 종료되었거나 존재하지 않는 상품은 신규 등록할 수 없습니다.';
          els.previewNotice.classList.remove('hidden');
          els.confirmAddBtn.disabled = true;
        } else {
          els.previewStatusBadge.textContent = '판매 중 (검증 완료)';
          els.previewStatusBadge.className = 'badge badge-lowest';
          els.previewEffectivePrice.textContent = formatKRW(pv.effective_price);
          els.previewOrigPrice.textContent = pv.price > pv.effective_price ? formatKRW(pv.price) : '';
          if (pv.discount_rate > 0) {
            els.previewDiscount.textContent = `-${pv.discount_rate}%`;
            els.previewDiscount.classList.remove('hidden');
          } else {
            els.previewDiscount.classList.add('hidden');
          }

          if (pv.already_in_watch && pv.watch_enabled) {
            els.previewNotice.textContent = '이미 감시 중인 상품입니다.';
            els.previewNotice.classList.remove('hidden');
            els.confirmAddBtn.disabled = true;
          } else if (pv.already_in_watch && !pv.watch_enabled) {
            els.previewNotice.textContent = '이미 등록되어 있으며 현재 감시 중지 상태입니다. 아래 버튼으로 바로 감시를 재개할 수 있습니다.';
            els.previewNotice.classList.remove('hidden');
            els.confirmAddBtn.classList.add('hidden');
            els.confirmResumeBtn.classList.remove('hidden');
          } else {
            els.previewNotice.classList.add('hidden');
            els.confirmAddBtn.disabled = false;
          }
        }

        els.lookupPreview.classList.remove('hidden');
      } catch (err) {
        if (err.status !== 401) {
          els.addModalError.textContent = err.message;
          els.addModalError.classList.remove('hidden');
        }
      } finally {
        els.lookupBtn.disabled = false;
        els.lookupBtn.textContent = '상품 조회';
      }
    });

    // 신규 상품 등록 확정
    els.confirmAddBtn.addEventListener('click', async () => {
      if (!state.lookupPreview) return;
      els.confirmAddBtn.disabled = true;
      els.addModalError.classList.add('hidden');

      try {
        const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
          method: 'POST',
          body: JSON.stringify({ input: state.lookupPreview.product_id }),
        });
        const newProductId = body.data?.item?.product_id || state.lookupPreview.product_id;
        closeModal(els.addModal);
        showToast('새 감시 상품을 등록했습니다.', 'success');

        state.selectedProductId = newProductId;
        state.status = 'watched';
        document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
          chip.classList.toggle('active', chip.dataset.status === 'watched');
        });
        await loadProducts(false);
        await selectProduct(newProductId);
      } catch (err) {
        if (err.status !== 401) {
          els.addModalError.textContent = err.message;
          els.addModalError.classList.remove('hidden');
        }
      } finally {
        els.confirmAddBtn.disabled = false;
      }
    });

    // 등록 모달에서 기존 중지 상품 바로 재개
    els.confirmResumeBtn.addEventListener('click', async () => {
      if (!state.lookupPreview) return;
      const targetId = state.lookupPreview.product_id;
      els.confirmResumeBtn.disabled = true;
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(targetId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: true }),
        });
        closeModal(els.addModal);
        showToast('상품 감시를 다시 시작했습니다.', 'success');
        state.selectedProductId = targetId;
        await loadProducts(false);
        await selectProduct(targetId);
      } catch (err) {
        if (err.status !== 401) {
          els.addModalError.textContent = err.message;
          els.addModalError.classList.remove('hidden');
        }
      } finally {
        els.confirmResumeBtn.disabled = false;
      }
    });

    // 2. 감시 중지 / 재개 토글 버튼
    els.toggleWatchBtn.addEventListener('click', async () => {
      const p = state.selectedHistory?.product;
      if (!p) return;

      const nextEnabled = !p.is_watched;
      els.toggleWatchBtn.disabled = true;
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(p.product_id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        showToast(nextEnabled ? '상품 감시를 재개했습니다.' : '상품 감시를 중지했습니다.', 'success');
        await loadProducts(false);
        await selectProduct(p.product_id);
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        els.toggleWatchBtn.disabled = false;
      }
    });

    // 3. 목록 제외(이력 보존) 상품 다시 감시 등록
    els.readdWatchBtn.addEventListener('click', async () => {
      const p = state.selectedHistory?.product;
      if (!p) return;

      els.readdWatchBtn.disabled = true;
      els.readdWatchBtn.textContent = '검증 중...';
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
          method: 'POST',
          body: JSON.stringify({ input: p.product_id }),
        });
        showToast('감시 목록에 다시 등록했습니다.', 'success');
        await loadProducts(false);
        await selectProduct(p.product_id);
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        els.readdWatchBtn.disabled = false;
        els.readdWatchBtn.textContent = '다시 감시 등록';
      }
    });

    // 4. 감시 대상 제거 모달 열기 및 체크박스 힌트 전환
    const updateDeleteHint = () => {
      if (els.deleteHistoryCheckbox.checked) {
        els.deleteHistoryHint.textContent = '주의: 이 상품의 모든 과거 가격 변동 이력이 영구 삭제되며 복구할 수 없습니다.';
        els.deleteHistoryHint.classList.add('danger');
      } else {
        els.deleteHistoryHint.textContent = "체크하지 않으면 감시 대상에서 제외되며, 과거 가격 그래프 이력은 '감시 종료' 탭에 그대로 보관됩니다.";
        els.deleteHistoryHint.classList.remove('danger');
      }
    };

    els.deleteHistoryCheckbox.addEventListener('change', updateDeleteHint);

    els.removeWatchBtn.addEventListener('click', () => {
      const p = state.selectedHistory?.product;
      if (!p) return;

      state.removeTarget = p;
      els.removeTargetName.textContent = p.name || `상품 #${p.product_id}`;
      els.removeTargetCode.textContent = p.product_id;
      els.removeModalError.classList.add('hidden');

      if (!p.in_watch_list) {
        // 이미 목록에서 제외된 이력 보존 상품: 완전 삭제만 가능
        els.deleteHistoryCheckbox.checked = true;
        els.deleteHistoryCheckbox.disabled = true;
        els.confirmRemoveBtn.textContent = '이력 완전 삭제';
      } else {
        els.deleteHistoryCheckbox.checked = false;
        els.deleteHistoryCheckbox.disabled = false;
        els.confirmRemoveBtn.textContent = '제거하기';
      }
      updateDeleteHint();
      els.removeModal.classList.remove('hidden');
    });

    els.confirmRemoveBtn.addEventListener('click', async () => {
      const target = state.removeTarget;
      if (!target) return;

      const deleteHistory = els.deleteHistoryCheckbox.checked;
      els.confirmRemoveBtn.disabled = true;
      els.removeModalError.classList.add('hidden');

      try {
        await apiFetch(
          `/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(target.product_id)}?delete_history=${deleteHistory ? 'true' : 'false'}`,
          { method: 'DELETE' }
        );
        closeModal(els.removeModal);
        showToast(
          deleteHistory ? '상품과 과거 가격 이력을 완전히 삭제했습니다.' : '감시 대상에서 제외했습니다. (과거 이력은 보관됨)',
          'success'
        );

        if (deleteHistory) {
          state.selectedProductId = null;
          state.selectedHistory = null;
          els.detailContent.classList.add('hidden');
          els.detailEmpty.classList.remove('hidden');
          await loadProducts(true);
        } else {
          await loadProducts(false);
          await selectProduct(target.product_id);
        }
      } catch (err) {
        if (err.status !== 401) {
          els.removeModalError.textContent = err.message;
          els.removeModalError.classList.remove('hidden');
        }
      } finally {
        els.confirmRemoveBtn.disabled = false;
      }
    });

    // 5. 지금 즉시 수집 실행
    els.runCollectBtn.addEventListener('click', async () => {
      els.runCollectBtn.disabled = true;
      const origText = els.runCollectBtn.textContent;
      els.runCollectBtn.textContent = '수집 요청 중...';

      try {
        const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/run`, {
          method: 'POST',
        });
        showToast(body.message || '가격 수집 작업을 시작했습니다.', 'success');
        // 백그라운드 수집 반영을 위해 잠시 후 자동 새로고침
        setTimeout(() => loadProducts(false), 6000);
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        setTimeout(() => {
          els.runCollectBtn.disabled = false;
          els.runCollectBtn.textContent = origText;
        }, 2000);
      }
    });
  }

  initTheme();
  bindEvents();
  checkSession();
})();
