(() => {
  'use strict';

  const TASK_ID = 'KURLY';
  const SAVED_USERNAME_KEY = 'notify_dashboard_saved_username';
  const SHOW_HEARTBEAT_KEY = 'notify_dashboard_show_heartbeat';
  const HIDDEN_DATASETS_KEY = 'notify_dashboard_hidden_datasets';
  const AUTO_REFRESH_KEY = 'notify_dashboard_auto_refresh_sec';
  const PINNED_IDS_KEY = 'notify_dashboard_pinned_ids';
  const PINNED_MIGRATED_KEY = 'notify_dashboard_pinned_migrated';
  const COMPACT_DENSITY_KEY = 'notify_dashboard_compact_density';
  const QUICK_FILTERS_OPEN_KEY = 'notify_dashboard_quick_filters_open';
  const COMPARE_TRAY_STORAGE_KEY = 'notify_dashboard_compare_tray_ids';
  const VALID_STATUSES = new Set(['watched', 'on_sale', 'lowest', 'unavailable', 'unwatched', 'all']);
  const VALID_SORTS = new Set(['discount_rate', 'price_drop', 'lowest_gap', 'updated_at', 'price_asc', 'price_desc', 'name']);
  const VALID_RANGES = new Set(['7d', '30d', '90d', '180d', '1y', 'all']);
  const VALID_VIEWS = new Set(['split', 'table', 'feed']);
  const VALID_PRICE_DIRS = new Set(['down', 'up']);
  const VALID_UNAVAILABLE_SUBS = new Set(['all', '30d']);
  const VALID_UNWATCHED_SUBS = new Set(['all', 'paused', 'excluded']);
  const VALID_HISTORY_FILTERS = new Set(['all', 'down', 'up', 'status']);
  const VALID_AUTO_REFRESH = new Set([0, 60, 300]);
  const VALID_CLIENT_SORT_KEYS = new Set(['name', 'price', 'orig_price', 'discount_rate', 'price_drop', 'lowest_price', 'lowest_gap', 'target_price', 'updated_at']);
  const CLIENT_SORT_LABELS = {
    name: '이름',
    price: '실구매가',
    orig_price: '정가',
    discount_rate: '할인율',
    price_drop: '직전 대비',
    lowest_price: '역대 최저가',
    lowest_gap: '최저가 격차',
    target_price: '목표가',
    updated_at: '최근 변동',
  };
  const MAX_BULK_REFRESH = 20;
  const MAX_TAG_LENGTH = 24;
  const RANGE_SHORTCUT_MAP = { '1': '7d', '2': '30d', '3': '90d', '4': '180d', '5': '1y', '6': 'all' };
  const COMPARE_COLORS_LIGHT = ['#5f0080', '#059669', '#d97706', '#2563eb'];
  const COMPARE_COLORS_DARK = ['#b975f5', '#34d399', '#fbbf24', '#60a5fa'];
  const COLLECT_STALE_MS = 2 * 3600 * 1000;
  const DAY_MS = 24 * 3600 * 1000;

  const state = {
    status: 'watched',
    sort: 'discount_rate',
    query: '',
    range: '30d',
    view: 'split',
    pinnedOnly: false,
    targetReachedOnly: false,
    selectedTag: '',
    changed24h: false,
    priceDir: '',
    unavailableSub: 'all',
    unwatchedSub: 'all',
    quickFiltersOpen: false,
    compactList: false,
    tableDrawerOpen: false,
    lastDrawerIndex: -1,
    clientSort: { key: '', dir: '' },
    historyFilter: 'all',
    showHeartbeat: false,
    hiddenDatasets: new Set(),
    pinnedIds: new Set(),
    autoRefreshSec: 0,
    lastLoadedAt: 0,
    summary: null,
    collectStatus: null,
    resolvedFailedKeys: new Set(),
    products: [],
    watchedBriefingProducts: [],
    watchedBriefingLoaded: false,
    briefingFetchPromise: null,
    allProductsCache: new Map(),
    lastFetchedKey: '',
    selectedProductId: null,
    selectedHistory: null,
    lastHistoryRows: [],
    chart: null,
    chartZoom: null,
    zoomHistoryOnly: true,
    chartDragSelection: null,
    isChartDragging: false,
    chartJustDragged: false,
    compareChart: null,
    compareRange: '30d',
    compareMode: 'price',
    compareProductIds: [],
    compareItems: [],
    compareTrayIds: [],
    compareSource: 'bulk',
    isRetryingFailed: false,
    searchTimer: null,
    relativeTimer: null,
    autoRefreshTimer: null,
    productsAbort: null,
    detailAbort: null,
    liveCheckAbort: null,
    compareAbort: null,
    lookupAbort: null,
    collectStatusAbort: null,
    collectPollAbort: null,
    briefingAbort: null,
    collectPollTimer: null,
    collectTickTimer: null,
    collectStartedAt: 0,
    isCollecting: false,
    isRefreshing: false,
    isBulkProcessing: false,
    bulkAborted: false,
    bulkAbortController: null,
    isBulkAdding: false,
    bulkAddAborted: false,
    bulkAddController: null,
    isRemoving: false,
    removeAborted: false,
    removeAbortController: null,
    isImportingPrefs: false,
    importPrefsAborted: false,
    importPrefsController: null,
    isSavingPrefs: false,
    bulkPrefsTagMode: 'add',
    bulkMode: false,
    bulkOnly: false,
    bulkSelectedIds: new Set(),
    lastBulkAnchorId: null,
    addTab: 'single',
    lookupPreview: null,
    lookupInput: '',
    bulkAddCompleted: false,
    bulkFailedInputs: [],
    liveCheckProductId: null,
    removeTargets: [],
    removeRequiredToken: '',
    pendingConfirmAction: null,
    pendingConfirmKeepOpen: false,
    lastFocusedEl: null,
    lastDrawerFocusedEl: null,
    isReauthMode: false,
    lastSessionUsername: '',
    touchChartZoomEnabled: false,
    scrollTopBtnUpdater: null,
    reauthNeedsCompareReload: false,
  };

  const els = {
    bootLoading: document.getElementById('boot-loading'),
    bootLoadingMsg: document.getElementById('boot-loading-msg'),
    bootRetryBtn: document.getElementById('boot-retry-btn'),
    loginOverlay: document.getElementById('login-overlay'),
    loginSubtitle: document.getElementById('login-subtitle'),
    loginForm: document.getElementById('login-form'),
    loginUsername: document.getElementById('username'),
    loginPassword: document.getElementById('password'),
    togglePasswordBtn: document.getElementById('toggle-password-btn'),
    rememberUsername: document.getElementById('remember-username'),
    loginError: document.getElementById('login-error'),
    loginSubmit: document.getElementById('login-submit'),

    appShell: document.getElementById('app-shell'),
    lastCheckedAt: document.getElementById('last-checked-at'),
    lastCheckedRelative: document.getElementById('last-checked-relative'),
    collectStaleBadge: document.getElementById('collect-stale-badge'),
    collectStatusBadge: document.getElementById('collect-status-badge'),
    collectStatusPopover: document.getElementById('collect-status-popover'),
    collectPopoverTitle: document.getElementById('collect-popover-title'),
    collectPopoverStatusBadge: document.getElementById('collect-popover-status-badge'),
    collectPopoverCloseBtn: document.getElementById('collect-popover-close-btn'),
    collectPopoverMeta: document.getElementById('collect-popover-meta'),
    collectPopoverError: document.getElementById('collect-popover-error'),
    collectPopoverFailedWrap: document.getElementById('collect-popover-failed-wrap'),
    collectRetryAllBtn: document.getElementById('collect-retry-all-btn'),
    collectPopoverFailedList: document.getElementById('collect-popover-failed-list'),
    currentUserPill: document.getElementById('current-user-pill'),
    currentUserBadge: document.getElementById('current-user-badge'),
    openAddModalBtn: document.getElementById('open-add-modal-btn'),
    runCollectBtn: document.getElementById('run-collect-btn'),
    refreshBtn: document.getElementById('refresh-btn'),
    settingsMenuBtn: document.getElementById('settings-menu-btn'),
    settingsMenu: document.getElementById('settings-menu'),
    autoRefreshSelect: document.getElementById('auto-refresh-select'),
    shortcutHelpBtn: document.getElementById('shortcut-help-btn'),
    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    exportPrefsBtn: document.getElementById('export-prefs-btn'),
    importPrefsBtn: document.getElementById('import-prefs-btn'),
    importPrefsFile: document.getElementById('import-prefs-file'),
    menuRefreshBtn: document.getElementById('menu-refresh-btn'),
    menuUserBadge: document.getElementById('menu-user-badge'),
    menuLogoutBtn: document.getElementById('menu-logout-btn'),
    logoutBtn: document.getElementById('logout-btn'),

    kpiWatched: document.getElementById('kpi-watched'),
    kpiOnSale: document.getElementById('kpi-on-sale'),
    kpiLowest: document.getElementById('kpi-lowest'),
    kpiUnavailable: document.getElementById('kpi-unavailable'),
    kpiUnwatched: document.getElementById('kpi-unwatched'),

    briefingBar: document.getElementById('briefing-bar'),
    briefingChips: document.getElementById('briefing-chips'),
    briefingFeedBtn: document.getElementById('briefing-feed-btn'),

    workspace: document.querySelector('.workspace'),
    sidebarPanel: document.querySelector('.sidebar-panel'),
    listLoadingBar: document.getElementById('list-loading-bar'),
    searchInput: document.getElementById('search-input'),
    searchClearBtn: document.getElementById('search-clear-btn'),
    sortSelect: document.getElementById('sort-select'),
    toggleQuickFiltersBtn: document.getElementById('toggle-quick-filters-btn'),
    activeQuickFilterBadge: document.getElementById('active-quick-filter-badge'),
    quickFilterArrow: document.getElementById('quick-filter-arrow'),
    quickFilterSummary: document.getElementById('quick-filter-summary'),
    quickFiltersPanel: document.getElementById('quick-filters-panel'),
    qfPinned: document.getElementById('qf-pinned'),
    qfTargetReached: document.getElementById('qf-target-reached'),
    qfChanged24h: document.getElementById('qf-changed-24h'),
    qfPriceDown: document.getElementById('qf-price-down'),
    qfPriceUp: document.getElementById('qf-price-up'),
    qfCountPinned: document.getElementById('qf-count-pinned'),
    qfCountTarget: document.getElementById('qf-count-target'),
    qfCount24h: document.getElementById('qf-count-24h'),
    qfCountDown: document.getElementById('qf-count-down'),
    qfCountUp: document.getElementById('qf-count-up'),
    tagFiltersRow: document.getElementById('tag-filters-row'),
    unavailableSubfilters: document.getElementById('unavailable-subfilters'),
    uaCountAll: document.getElementById('ua-count-all'),
    uaCount30d: document.getElementById('ua-count-30d'),
    uaBulkSelectOldBtn: document.getElementById('ua-bulk-select-old-btn'),
    unwatchedSubfilters: document.getElementById('unwatched-subfilters'),
    uwCountAll: document.getElementById('uw-count-all'),
    uwCountPaused: document.getElementById('uw-count-paused'),
    uwCountExcluded: document.getElementById('uw-count-excluded'),
    viewSplitBtn: document.getElementById('view-split-btn'),
    viewTableBtn: document.getElementById('view-table-btn'),
    viewFeedBtn: document.getElementById('view-feed-btn'),
    densityToggleBtn: document.getElementById('density-toggle-btn'),
    productCountLabel: document.getElementById('product-count-label'),
    clientSortBadge: document.getElementById('client-sort-badge'),
    resetFiltersBtn: document.getElementById('reset-filters-btn'),
    bulkModeBtn: document.getElementById('bulk-mode-btn'),
    exportProductsBtn: document.getElementById('export-products-btn'),
    productList: document.getElementById('product-list'),
    productTableWrap: document.getElementById('product-table-wrap'),
    productsTable: document.getElementById('products-table'),
    productsTableHead: document.getElementById('products-table-head'),
    productsTableTbody: document.getElementById('products-table-tbody'),
    productFeedWrap: document.getElementById('product-feed-wrap'),
    bulkActionBar: document.getElementById('bulk-action-bar'),
    bulkProgressWrap: document.getElementById('bulk-progress-wrap'),
    bulkProgressText: document.getElementById('bulk-progress-text'),
    bulkAbortBtn: document.getElementById('bulk-abort-btn'),
    bulkProgressFill: document.getElementById('bulk-progress-fill'),
    bulkSelectAll: document.getElementById('bulk-select-all'),
    bulkSelectedCount: document.getElementById('bulk-selected-count'),
    bulkHiddenNote: document.getElementById('bulk-hidden-note'),
    bulkViewSelectedBtn: document.getElementById('bulk-view-selected-btn'),
    bulkClearBtn: document.getElementById('bulk-clear-btn'),
    bulkCancelBtn: document.getElementById('bulk-cancel-btn'),
    bulkCompareBtn: document.getElementById('bulk-compare-btn'),
    bulkPrefsBtn: document.getElementById('bulk-prefs-btn'),
    bulkRefreshBtn: document.getElementById('bulk-refresh-btn'),
    bulkExportBtn: document.getElementById('bulk-export-btn'),
    bulkPauseBtn: document.getElementById('bulk-pause-btn'),
    bulkResumeBtn: document.getElementById('bulk-resume-btn'),
    bulkRemoveBtn: document.getElementById('bulk-remove-btn'),

    drawerBackdrop: document.getElementById('drawer-backdrop'),
    tableDrawerBar: document.getElementById('table-drawer-bar'),
    drawerPrevBtn: document.getElementById('drawer-prev-btn'),
    drawerPosLabel: document.getElementById('drawer-pos-label'),
    drawerNextBtn: document.getElementById('drawer-next-btn'),
    drawerSwitchSplitBtn: document.getElementById('drawer-switch-split-btn'),
    drawerCloseBtn: document.getElementById('drawer-close-btn'),
    mobileBackToListBtn: document.getElementById('mobile-back-to-list-btn'),
    detailPanel: document.querySelector('.detail-panel'),
    detailLoadingBar: document.getElementById('detail-loading-bar'),
    detailEmpty: document.getElementById('detail-empty'),
    detailError: document.getElementById('detail-error'),
    detailErrorMsg: document.getElementById('detail-error-msg'),
    retryDetailBtn: document.getElementById('retry-detail-btn'),
    detailContent: document.getElementById('detail-content'),
    detailMismatchBanner: document.getElementById('detail-mismatch-banner'),
    mismatchFirstBtn: document.getElementById('mismatch-first-btn'),
    mismatchResetBtn: document.getElementById('mismatch-reset-btn'),
    detailThumbLink: document.getElementById('detail-thumb-link'),
    detailThumbImg: document.getElementById('detail-thumb-img'),
    detailThumbFallback: document.getElementById('detail-thumb-fallback'),
    detailBadges: document.getElementById('detail-badges'),
    detailPinBtn: document.getElementById('detail-pin-btn'),
    detailName: document.getElementById('detail-name'),
    detailCode: document.getElementById('detail-code'),
    copyCodeBtn: document.getElementById('copy-code-btn'),
    detailChanged: document.getElementById('detail-changed'),
    detailChecked: document.getElementById('detail-checked'),
    editTargetPriceBtn: document.getElementById('edit-target-price-btn'),
    detailTargetLabel: document.getElementById('detail-target-label'),
    detailTargetReachedBadge: document.getElementById('detail-target-reached-badge'),
    targetPriceForm: document.getElementById('target-price-form'),
    targetPriceInput: document.getElementById('target-price-input'),
    saveTargetPriceBtn: document.getElementById('save-target-price-btn'),
    targetPriceHint: document.getElementById('target-price-hint'),
    clearTargetPriceBtn: document.getElementById('clear-target-price-btn'),
    cancelTargetPriceBtn: document.getElementById('cancel-target-price-btn'),
    detailTagsList: document.getElementById('detail-tags-list'),
    addTagBtn: document.getElementById('add-tag-btn'),
    addTagForm: document.getElementById('add-tag-form'),
    addTagInput: document.getElementById('add-tag-input'),
    knownTagsDatalist: document.getElementById('known-tags-datalist'),
    saveTagBtn: document.getElementById('save-tag-btn'),
    cancelTagBtn: document.getElementById('cancel-tag-btn'),
    copyUrlBtn: document.getElementById('copy-url-btn'),
    detailUrl: document.getElementById('detail-url'),
    liveCheckBtn: document.getElementById('live-check-btn'),
    liveCheckBanner: document.getElementById('live-check-banner'),
    liveCheckBannerBody: document.getElementById('live-check-banner-body'),
    liveCheckCollectBtn: document.getElementById('live-check-collect-btn'),
    liveCheckCloseBtn: document.getElementById('live-check-close-btn'),
    detailCompareBtn: document.getElementById('detail-compare-btn'),
    toggleWatchBtn: document.getElementById('toggle-watch-btn'),
    readdWatchBtn: document.getElementById('readd-watch-btn'),
    removeWatchBtn: document.getElementById('remove-watch-btn'),
    detailMoreBtn: document.getElementById('detail-more-btn'),
    detailMoreMenu: document.getElementById('detail-more-menu'),

    compareModal: document.getElementById('compare-modal'),
    compareQuickAddRow: document.getElementById('compare-quick-add-row'),
    compareQuickAddInput: document.getElementById('compare-quick-add-input'),
    compareQuickAddList: document.getElementById('compare-quick-add-list'),
    compareQuickAddBtn: document.getElementById('compare-quick-add-btn'),
    compareModePrice: document.getElementById('compare-mode-price'),
    compareModePct: document.getElementById('compare-mode-pct'),
    compareModeHint: document.getElementById('compare-mode-hint'),
    compareLoading: document.getElementById('compare-loading'),
    compareError: document.getElementById('compare-error'),
    compareErrorMsg: document.getElementById('compare-error-msg'),
    retryCompareBtn: document.getElementById('retry-compare-btn'),
    compareContent: document.getElementById('compare-content'),
    compareChartCanvas: document.getElementById('compare-chart'),
    compareChartEmptyOverlay: document.getElementById('compare-chart-empty-overlay'),
    compareTbody: document.getElementById('compare-tbody'),
    chartZoomBadge: document.getElementById('chart-zoom-badge'),
    chartSectionDesc: document.getElementById('chart-section-desc'),
    chartTouchZoomBtn: document.getElementById('chart-touch-zoom-btn'),
    resetChartZoomBtn: document.getElementById('reset-chart-zoom-btn'),
    exportChartPngBtn: document.getElementById('export-chart-png-btn'),
    exportCompareCsvBtn: document.getElementById('export-compare-csv-btn'),
    exportComparePngBtn: document.getElementById('export-compare-png-btn'),

    addModal: document.getElementById('add-product-modal'),
    tabSingleAdd: document.getElementById('tab-single-add'),
    tabBulkAdd: document.getElementById('tab-bulk-add'),
    singleAddPanel: document.getElementById('single-add-panel'),
    bulkAddPanel: document.getElementById('bulk-add-panel'),
    bulkFileInput: document.getElementById('bulk-file-input'),
    bulkFileBtn: document.getElementById('bulk-file-btn'),
    bulkAddTextarea: document.getElementById('bulk-add-textarea'),
    bulkAddCount: document.getElementById('bulk-add-count'),
    bulkAddProgress: document.getElementById('bulk-add-progress'),
    bulkRetryFailedBtn: document.getElementById('bulk-retry-failed-btn'),
    bulkAddResults: document.getElementById('bulk-add-results'),
    stopBulkAddBtn: document.getElementById('stop-bulk-add-btn'),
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
    addPrefsDetails: document.getElementById('add-prefs-details'),
    addTargetPriceInput: document.getElementById('add-target-price-input'),
    addTagsInput: document.getElementById('add-tags-input'),
    keepAddingLabel: document.getElementById('keep-adding-label'),
    keepAddingCheckbox: document.getElementById('keep-adding-checkbox'),
    goToExistingBtn: document.getElementById('go-to-existing-btn'),
    confirmResumeBtn: document.getElementById('confirm-resume-btn'),
    confirmAddBtn: document.getElementById('confirm-add-btn'),
    confirmBulkAddBtn: document.getElementById('confirm-bulk-add-btn'),

    confirmActionModal: document.getElementById('confirm-action-modal'),
    confirmActionTitle: document.getElementById('confirm-action-title'),
    confirmActionMsg: document.getElementById('confirm-action-msg'),
    confirmActionProgressWrap: document.getElementById('confirm-action-progress-wrap'),
    confirmActionProgressText: document.getElementById('confirm-action-progress-text'),
    confirmActionProgressFill: document.getElementById('confirm-action-progress-fill'),
    confirmActionAbortBtn: document.getElementById('confirm-action-abort-btn'),
    confirmActionCancel: document.getElementById('confirm-action-cancel'),
    confirmActionSubmit: document.getElementById('confirm-action-submit'),

    shortcutModal: document.getElementById('shortcut-modal'),

    removeModal: document.getElementById('remove-product-modal'),
    removeModalDesc: document.getElementById('remove-modal-desc'),
    removeTargetList: document.getElementById('remove-target-list'),
    removeTargetName: document.getElementById('remove-target-name'),
    removeTargetCode: document.getElementById('remove-target-code'),
    deleteHistoryCheckbox: document.getElementById('delete-history-checkbox'),
    deleteHistoryHint: document.getElementById('delete-history-hint'),
    removeConfirmGuard: document.getElementById('remove-confirm-guard'),
    removeConfirmLabel: document.getElementById('remove-confirm-label'),
    removeConfirmInput: document.getElementById('remove-confirm-input'),
    removeProgressWrap: document.getElementById('remove-progress-wrap'),
    removeProgressText: document.getElementById('remove-progress-text'),
    removeAbortBtn: document.getElementById('remove-abort-btn'),
    removeProgressFill: document.getElementById('remove-progress-fill'),
    removeModalError: document.getElementById('remove-modal-error'),
    cancelRemoveBtn: document.getElementById('cancel-remove-btn'),
    confirmRemoveBtn: document.getElementById('confirm-remove-btn'),

    bulkPrefsModal: document.getElementById('bulk-prefs-modal'),
    bulkPrefsDesc: document.getElementById('bulk-prefs-desc'),
    bulkPrefsExistingTags: document.getElementById('bulk-prefs-existing-tags'),
    bulkPrefsTagInput: document.getElementById('bulk-prefs-tag-input'),
    bulkPrefsTargetMode: document.getElementById('bulk-prefs-target-mode'),
    bulkPrefsTargetCustom: document.getElementById('bulk-prefs-target-custom'),
    confirmBulkPrefsBtn: document.getElementById('confirm-bulk-prefs-btn'),

    compareTray: document.getElementById('compare-tray'),
    compareTrayCount: document.getElementById('compare-tray-count'),
    compareTrayNames: document.getElementById('compare-tray-names'),
    compareTrayClearBtn: document.getElementById('compare-tray-clear-btn'),
    compareTrayOpenBtn: document.getElementById('compare-tray-open-btn'),

    scrollTopBtn: document.getElementById('scroll-top-btn'),
    toastContainer: document.getElementById('toast-container'),

    metricCurrent: document.getElementById('metric-current'),
    metricDiscount: document.getElementById('metric-discount'),
    metricOriginal: document.getElementById('metric-original'),
    metricLowest: document.getElementById('metric-lowest'),
    metricLowestGap: document.getElementById('metric-lowest-gap'),
    metricLowestAt: document.getElementById('metric-lowest-at'),
    metricPeriodMax: document.getElementById('metric-period-max'),
    metricPeriodMin: document.getElementById('metric-period-min'),
    metricPeriodAvg: document.getElementById('metric-period-avg'),
    metricChangeCount: document.getElementById('metric-change-count'),

    pricePositionCard: document.getElementById('price-position-card'),
    pricePositionGaugeWrap: document.getElementById('price-position-gauge-wrap'),
    pricePositionSummary: document.getElementById('price-position-summary'),
    pricePositionFill: document.getElementById('price-position-fill'),
    pricePositionTargetMarker: document.getElementById('price-position-target-marker'),
    pricePositionThumb: document.getElementById('price-position-thumb'),
    pricePositionMin: document.getElementById('price-position-min'),
    pricePositionMax: document.getElementById('price-position-max'),
    priceInsightsRow: document.getElementById('price-insights-row'),

    chartCanvas: document.getElementById('price-chart'),
    chartEmptyOverlay: document.getElementById('chart-empty-overlay'),
    historyCountBadge: document.getElementById('history-count-badge'),
    zoomHistoryFilterLabel: document.getElementById('zoom-history-filter-label'),
    zoomHistoryFilterToggle: document.getElementById('zoom-history-filter-toggle'),
    showHeartbeatToggle: document.getElementById('show-heartbeat-toggle'),
    exportHistoryBtn: document.getElementById('export-history-btn'),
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

  function describeHistoryChange(pt, prevPt) {
    if (!pt) return { text: '-', cls: 'badge-muted' };
    if (pt.reason !== 'change') return reasonLabel(pt.reason);
    if (!prevPt) return { text: '가격 변동', cls: 'badge-amber' };

    const prevUnavail = Boolean(prevPt.is_unavailable);
    const nextUnavail = Boolean(pt.is_unavailable);
    if (!prevUnavail && nextUnavail) return { text: '판매 종료', cls: 'badge-muted' };
    if (prevUnavail && !nextUnavail) return { text: '재입고', cls: 'badge-lowest' };

    if (!nextUnavail && !prevUnavail) {
      const prevRate = prevPt.discount_rate || 0;
      const nextRate = pt.discount_rate || 0;
      if (prevRate === 0 && nextRate > 0) return { text: '할인 시작', cls: 'badge-lowest' };
      if (prevRate > 0 && nextRate === 0) return { text: '할인 종료', cls: 'badge-sale' };
      if (pt.price !== prevPt.price && prevRate === nextRate) {
        return pt.price < prevPt.price
          ? { text: '정가 인하', cls: 'badge-lowest' }
          : { text: '정가 인상', cls: 'badge-sale' };
      }
      if (nextRate > prevRate) return { text: '할인 확대', cls: 'badge-lowest' };
      if (nextRate < prevRate) return { text: '할인 축소', cls: 'badge-amber' };
      if (pt.effective_price < prevPt.effective_price) return { text: '가격 하락', cls: 'badge-lowest' };
      if (pt.effective_price > prevPt.effective_price) return { text: '가격 상승', cls: 'badge-sale' };
    }
    return { text: '가격 변동', cls: 'badge-amber' };
  }

  function getUnavailableDays(p) {
    if (!p || !p.is_unavailable || !isValidTimestamp(p.last_changed_at)) return null;
    return Math.max(0, Math.floor((Date.now() - new Date(p.last_changed_at).getTime()) / DAY_MS));
  }

  function isTargetReached(p) {
    return Boolean(p && !p.is_unavailable && p.target_price > 0 && p.effective_price > 0 && p.effective_price <= p.target_price);
  }

  function getSearchRegisterCandidate(q) {
    const norm = normalizeKurlyInput(q);
    if (!norm.valid || norm.productId.length < 4) return '';
    return norm.productId;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlightMatch(text, query) {
    const raw = String(text ?? '');
    const q = String(query ?? '').trim();
    if (!q) return escapeHtml(raw);
    const lowerRaw = raw.toLowerCase();
    const lowerQ = q.toLowerCase();
    let out = '';
    let idx = 0;
    while (idx < raw.length) {
      const hitIdx = lowerRaw.indexOf(lowerQ, idx);
      if (hitIdx === -1) {
        out += escapeHtml(raw.slice(idx));
        break;
      }
      out += escapeHtml(raw.slice(idx, hitIdx));
      out += `<mark class="search-hit">${escapeHtml(raw.slice(hitIdx, hitIdx + q.length))}</mark>`;
      idx = hitIdx + q.length;
    }
    return out;
  }

  function formatNameSummary(names, maxShow = 2) {
    if (!names || names.length === 0) return '';
    const head = names.slice(0, maxShow).join(', ');
    return names.length > maxShow ? `${head} 외 ${names.length - maxShow}건` : head;
  }

  function formatLowestGap(p) {
    if (!p || p.is_unavailable || p.lowest_price <= 0 || p.effective_price <= p.lowest_price) {
      return null;
    }
    const diff = p.effective_price - p.lowest_price;
    const pct = ((diff / p.lowest_price) * 100).toFixed(1);
    return { diff, pct, text: `+${krwFmt.format(diff)}원 (+${pct}%)` };
  }

  function isChangedWithin24h(p) {
    return Boolean(p && isValidTimestamp(p.last_changed_at) && (Date.now() - new Date(p.last_changed_at).getTime()) <= DAY_MS);
  }

  function compareProductByCol(a, b, key, dir) {
    const mult = dir === 'asc' ? 1 : -1;
    const numCmp = (av, bv, aMissing, bMissing) => {
      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;
      if (av === bv) return 0;
      return (av < bv ? -1 : 1) * mult;
    };

    switch (key) {
      case 'name':
        return (a.name || a.product_id).localeCompare(b.name || b.product_id, 'ko') * mult;
      case 'price':
        return numCmp(a.effective_price, b.effective_price, a.is_unavailable || a.effective_price <= 0, b.is_unavailable || b.effective_price <= 0);
      case 'orig_price':
        return numCmp(a.price, b.price, a.is_unavailable || a.price <= 0, b.is_unavailable || b.price <= 0);
      case 'discount_rate':
        return numCmp(a.discount_rate, b.discount_rate, a.is_unavailable, b.is_unavailable);
      case 'price_drop': {
        const aChanged = !a.is_unavailable && a.prev_effective_price != null && a.price_change !== 0;
        const bChanged = !b.is_unavailable && b.prev_effective_price != null && b.price_change !== 0;
        if (!aChanged && !bChanged) return 0;
        if (!aChanged) return 1;
        if (!bChanged) return -1;
        if (a.price_change === b.price_change) return 0;
        // desc: 하락 큰순(음수 우선: -5000, -1000, +1000), asc: 상승 큰순(양수 우선: +5000, +1000, -1000)
        return dir === 'desc' ? (a.price_change < b.price_change ? -1 : 1) : (a.price_change > b.price_change ? -1 : 1);
      }
      case 'lowest_price':
        return numCmp(a.lowest_price, b.lowest_price, a.lowest_price <= 0, b.lowest_price <= 0);
      case 'lowest_gap': {
        const aGap = !a.is_unavailable && a.lowest_price > 0 && a.effective_price > 0
          ? (a.effective_price - a.lowest_price) / a.lowest_price
          : null;
        const bGap = !b.is_unavailable && b.lowest_price > 0 && b.effective_price > 0
          ? (b.effective_price - b.lowest_price) / b.lowest_price
          : null;
        return numCmp(aGap, bGap, aGap === null, bGap === null);
      }
      case 'target_price':
        return numCmp(a.target_price || 0, b.target_price || 0, !(a.target_price > 0), !(b.target_price > 0));
      case 'updated_at': {
        const at = isValidTimestamp(a.last_changed_at) ? new Date(a.last_changed_at).getTime() : 0;
        const bt = isValidTimestamp(b.last_changed_at) ? new Date(b.last_changed_at).getTime() : 0;
        return numCmp(at, bt, at === 0, bt === 0);
      }
      default:
        return 0;
    }
  }

  function getVisibleProducts() {
    if (state.bulkMode && state.bulkOnly) {
      const selected = getSelectedProductsForBulk();
      const { key, dir } = state.clientSort;
      const hasClientSort = Boolean(key && dir);
      selected.sort((a, b) => {
        const aPin = state.pinnedIds.has(a.product_id) ? 0 : 1;
        const bPin = state.pinnedIds.has(b.product_id) ? 0 : 1;
        if (aPin !== bPin) return aPin - bPin;
        if (hasClientSort) {
          return compareProductByCol(a, b, key, dir);
        }
        return 0;
      });
      return selected;
    }

    let list = (state.products || []).slice();
    if (state.status === 'unavailable' && state.unavailableSub === '30d') {
      list = list.filter((p) => {
        const days = getUnavailableDays(p);
        return days != null && days >= 30;
      });
    }
    if (state.status === 'unwatched') {
      if (state.unwatchedSub === 'paused') {
        list = list.filter((p) => !p.is_watched && p.in_watch_list);
      } else if (state.unwatchedSub === 'excluded') {
        list = list.filter((p) => !p.is_watched && !p.in_watch_list);
      }
    }
    if (state.pinnedOnly) {
      list = list.filter((p) => state.pinnedIds.has(p.product_id));
    }
    if (state.targetReachedOnly) {
      list = list.filter(isTargetReached);
    }
    if (state.selectedTag) {
      list = list.filter((p) => Array.isArray(p.tags) && p.tags.includes(state.selectedTag));
    }
    if (state.changed24h) {
      list = list.filter(isChangedWithin24h);
    }
    if (state.priceDir === 'down') {
      list = list.filter((p) => !p.is_unavailable && p.price_change < 0);
    } else if (state.priceDir === 'up') {
      list = list.filter((p) => !p.is_unavailable && p.price_change > 0);
    }

    const { key, dir } = state.clientSort;
    const hasClientSort = Boolean(key && dir);
    list.sort((a, b) => {
      const aPin = state.pinnedIds.has(a.product_id) ? 0 : 1;
      const bPin = state.pinnedIds.has(b.product_id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      if (hasClientSort) {
        return compareProductByCol(a, b, key, dir);
      }
      return 0;
    });
    return list;
  }

  function getDisplayOrderedProducts() {
    const list = getVisibleProducts();
    if (state.view !== 'feed') return list;

    return list.slice().sort((a, b) => {
      const aDate = isValidTimestamp(a.last_changed_at) ? formatKSTDate(a.last_changed_at) : '';
      const bDate = isValidTimestamp(b.last_changed_at) ? formatKSTDate(b.last_changed_at) : '';
      if (aDate !== bDate) {
        if (!aDate) return 1;
        if (!bDate) return -1;
        return bDate.localeCompare(aDate);
      }
      const aPin = state.pinnedIds.has(a.product_id) ? 0 : 1;
      const bPin = state.pinnedIds.has(b.product_id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      const at = isValidTimestamp(a.last_changed_at) ? new Date(a.last_changed_at).getTime() : 0;
      const bt = isValidTimestamp(b.last_changed_at) ? new Date(b.last_changed_at).getTime() : 0;
      if (bt !== at) return bt - at;
      return (a.name || a.product_id).localeCompare(b.name || b.product_id, 'ko');
    });
  }

  function exportProductsToCSV(items, filenamePrefix) {
    if (!items || items.length === 0) return false;
    const headers = [
      '상품코드',
      '상품명',
      '감시상태',
      '판매상태',
      '실구매가',
      '정가',
      '할인율(%)',
      '직전변동액',
      '역대최저가',
      '역대최저가달성일',
      '즐겨찾기',
      '목표구매가',
      '목표가도달',
      '태그',
      '최근변동일시',
      '최근확인일시',
      '상품URL',
    ];
    const rows = items.map((p) => [
      p.product_id,
      p.name || '',
      p.is_watched ? '감시 중' : (p.in_watch_list ? '감시 중지' : '감시 제외'),
      p.is_unavailable ? '판매 종료' : '판매 중',
      p.is_unavailable ? '' : p.effective_price,
      p.is_unavailable ? '' : p.price,
      p.is_unavailable ? '' : p.discount_rate,
      p.is_unavailable ? '' : p.price_change,
      p.lowest_price > 0 ? p.lowest_price : '',
      p.lowest_price_at ? formatKSTDate(p.lowest_price_at) : '',
      state.pinnedIds.has(p.product_id) ? 'Y' : '',
      p.target_price > 0 ? p.target_price : '',
      isTargetReached(p) ? 'Y' : '',
      Array.isArray(p.tags) && p.tags.length > 0 ? p.tags.join(', ') : '',
      isValidTimestamp(p.last_changed_at) ? formatKSTDateTime(p.last_changed_at) : '',
      isValidTimestamp(p.last_checked_at) ? formatKSTDateTime(p.last_checked_at) : '',
      p.url || '',
    ]);
    downloadCSV(`${filenamePrefix}-${getTodayStamp()}.csv`, headers, rows);
    return true;
  }

  function getSelectedProductsForBulk() {
    const result = [];
    const byId = new Map();
    for (const p of state.products || []) {
      byId.set(p.product_id, p);
    }
    for (const id of state.bulkSelectedIds) {
      const p = byId.get(id) || state.allProductsCache.get(id);
      if (p) result.push(p);
    }
    return result;
  }

  function normalizeKurlyInput(rawToken) {
    const trimmed = String(rawToken || '').trim();
    if (!trimmed) return { raw: trimmed, productId: '', valid: false };
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isSafeInteger(num) && num > 0
        ? { raw: trimmed, productId: String(num), valid: true }
        : { raw: trimmed, productId: '', valid: false };
    }
    let candidate = trimmed;
    if (!candidate.includes('://') && candidate.toLowerCase().includes('kurly.com/')) {
      candidate = `https://${candidate}`;
    }
    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase();
      if (host === 'kurly.com' || host.endsWith('.kurly.com')) {
        const match = parsed.pathname.match(/^\/goods\/(\d+)(?:\/.*)?$/);
        if (match) {
          const num = Number(match[1]);
          if (Number.isSafeInteger(num) && num > 0) {
            return { raw: trimmed, productId: String(num), valid: true };
          }
        }
      }
    } catch {
      // 잘못된 URL 형식
    }
    return { raw: trimmed, productId: '', valid: false };
  }

  function formatRelativeTime(isoStr) {
    if (!isValidTimestamp(isoStr)) return '';
    const diffMs = Date.now() - new Date(isoStr).getTime();
    if (diffMs < 60 * 1000) return '방금 전';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return `${mins}분 전`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}시간 전`;
    const days = Math.floor(hours / 24);
    return `${days}일 전`;
  }

  function updateCheckedMeta() {
    const iso = state.summary?.last_checked_at;
    if (!isValidTimestamp(iso)) {
      els.lastCheckedAt.textContent = '수집 대기 중';
      if (els.lastCheckedRelative) els.lastCheckedRelative.textContent = '';
      if (els.collectStaleBadge) els.collectStaleBadge.classList.add('hidden');
      return;
    }

    els.lastCheckedAt.textContent = formatKSTDateTime(iso);
    if (els.lastCheckedRelative) {
      els.lastCheckedRelative.textContent = `(${formatRelativeTime(iso)})`;
    }
    if (els.collectStaleBadge) {
      const elapsed = Date.now() - new Date(iso).getTime();
      els.collectStaleBadge.classList.toggle('hidden', elapsed < COLLECT_STALE_MS);
    }
  }

  function showToast(message, type = 'info', options = {}) {
    if (!els.toastContainer) return;
    const node = document.createElement('div');
    node.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;

    const bodySpan = document.createElement('span');
    bodySpan.className = 'toast-body';
    bodySpan.textContent = message;
    node.appendChild(bodySpan);

    let timerId = null;
    const removeToast = () => {
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
      node.remove();
    };

    if (options.actionLabel && typeof options.onAction === 'function') {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast-action-btn';
      actionBtn.textContent = options.actionLabel;
      actionBtn.addEventListener('click', () => {
        actionBtn.disabled = true;
        removeToast();
        options.onAction();
      });
      node.appendChild(actionBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close-btn';
    closeBtn.setAttribute('aria-label', '알림 닫기');
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', removeToast);
    node.appendChild(closeBtn);

    els.toastContainer.appendChild(node);
    const totalDuration = options.durationMs || (options.actionLabel ? 6000 : 3600);
    let remainingMs = totalDuration;
    let startedAt = Date.now();

    const startTimer = () => {
      if (timerId) clearTimeout(timerId);
      startedAt = Date.now();
      timerId = setTimeout(removeToast, Math.max(400, remainingMs));
    };

    node.addEventListener('mouseenter', () => {
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
        remainingMs = Math.max(400, remainingMs - (Date.now() - startedAt));
      }
    });
    node.addEventListener('mouseleave', () => {
      if (node.isConnected && !timerId) {
        startTimer();
      }
    });

    startTimer();
  }

  function isImeComposing(e) {
    return Boolean(e && (e.isComposing || e.keyCode === 229));
  }

  function setTouchChartZoom(enabled) {
    state.touchChartZoomEnabled = Boolean(enabled);
    if (els.chartTouchZoomBtn) {
      els.chartTouchZoomBtn.classList.toggle('active', state.touchChartZoomEnabled);
      els.chartTouchZoomBtn.setAttribute('aria-pressed', state.touchChartZoomEnabled ? 'true' : 'false');
      els.chartTouchZoomBtn.textContent = state.touchChartZoomEnabled ? '확대 모드 켜짐' : '구간 확대';
    }
    if (els.chartCanvas) {
      els.chartCanvas.style.touchAction = state.touchChartZoomEnabled ? 'none' : 'pan-y';
    }
  }

  async function copyToClipboard(text, successMsg) {
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const copied = document.execCommand('copy');
        ta.remove();
        if (!copied) {
          throw new Error('copy command failed');
        }
      }
      showToast(successMsg, 'success');
    } catch {
      showToast('클립보드 복사에 실패했습니다.', 'error');
    }
  }

  function escapeCSVCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadCSV(filename, headers, rows) {
    const lines = [headers.map(escapeCSVCell).join(',')];
    for (const row of rows) {
      lines.push(row.map(escapeCSVCell).join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function exportChartPNG(chart, filename) {
    if (!chart || !chart.canvas) return;
    const src = chart.canvas;
    const offscreen = document.createElement('canvas');
    offscreen.width = src.width;
    offscreen.height = src.height;
    const ctx = offscreen.getContext('2d');
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg-surface').trim() || '#ffffff';
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, offscreen.width, offscreen.height);
    ctx.drawImage(src, 0, 0);
    const link = document.createElement('a');
    link.href = offscreen.toDataURL('image/png', 1);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function getTodayStamp() {
    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
    return `${get('year')}${get('month')}${get('day')}`;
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

  const RATE_LIMIT_THROTTLE_MS = 65;

  function createAbortError() {
    return new DOMException('Aborted', 'AbortError');
  }

  function sleepWithSignal(ms, signal) {
    if (signal?.aborted) {
      return Promise.reject(createAbortError());
    }
    return new Promise((resolve, reject) => {
      const timerId = setTimeout(() => {
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timerId);
        reject(createAbortError());
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  function parseRetryAfterMs(res, attempt) {
    const raw = res.headers?.get?.('Retry-After');
    if (raw) {
      const sec = Number(raw);
      if (Number.isFinite(sec) && sec > 0) {
        return Math.min(5000, Math.max(300, Math.round(sec * 1000)));
      }
    }
    return attempt === 0 ? 600 : 1400;
  }

  // --- API 클라이언트 ---
  async function apiFetch(url, options = {}) {
    const retryOn429 = options.retryOn429 !== false;
    const max429Retries = 2;

    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
        ...options,
      });

      if (res.status === 429 && retryOn429 && attempt < max429Retries) {
        await sleepWithSignal(parseRetryAfterMs(res, attempt), options.signal);
        continue;
      }

      if (res.status === 401) {
        const isAppActive = Boolean(els.appShell && !els.appShell.classList.contains('hidden'));
        showLogin('세션이 만료되었습니다. 다시 로그인해 주세요.', { reauth: isAppActive });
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
    if (els.compareModal && !els.compareModal.classList.contains('hidden') && state.compareItems.length > 0) {
      renderCompareModal();
    }
  }

  function saveShowHeartbeat() {
    localStorage.setItem(SHOW_HEARTBEAT_KEY, state.showHeartbeat ? '1' : '0');
  }

  function saveHiddenDatasets() {
    try {
      localStorage.setItem(HIDDEN_DATASETS_KEY, JSON.stringify(Array.from(state.hiddenDatasets)));
    } catch {
      // 스토리지 접근 실패 시 무시
    }
  }

  function savePinnedIds() {
    try {
      localStorage.setItem(PINNED_IDS_KEY, JSON.stringify(Array.from(state.pinnedIds)));
    } catch {
      // 스토리지 접근 실패 시 무시
    }
  }

  let isMigratingPinnedIds = false;
  function syncPinnedIdsFromProducts(products) {
    if (!Array.isArray(products) || products.length === 0) return;
    const migratePending = !isMigratingPinnedIds && localStorage.getItem(PINNED_MIGRATED_KEY) !== '1';
    const toMigrate = [];
    let changed = false;

    for (const p of products) {
      if (!p || !p.product_id) continue;
      if (p.is_pinned) {
        if (!state.pinnedIds.has(p.product_id)) {
          state.pinnedIds.add(p.product_id);
          changed = true;
        }
      } else if (state.pinnedIds.has(p.product_id)) {
        if (migratePending) {
          toMigrate.push(p.product_id);
        } else {
          state.pinnedIds.delete(p.product_id);
          changed = true;
        }
      }
    }

    if (changed) {
      savePinnedIds();
    }

    if (migratePending) {
      const allLocalPinnedConfirmed =
        state.status === 'all' ||
        Array.from(state.pinnedIds).every((id) => products.some((p) => p.product_id === id && p.is_pinned));
      if (toMigrate.length === 0) {
        if (allLocalPinnedConfirmed) {
          localStorage.setItem(PINNED_MIGRATED_KEY, '1');
        }
      } else {
        isMigratingPinnedIds = true;
        (async () => {
          let allOk = true;
          for (const pid of toMigrate) {
            try {
              await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(pid)}/preferences`, {
                method: 'PATCH',
                body: JSON.stringify({ is_pinned: true }),
              });
              const cached = state.allProductsCache.get(pid);
              if (cached) cached.is_pinned = true;
            } catch {
              allOk = false;
            }
          }
          if (allOk) {
            localStorage.setItem(PINNED_MIGRATED_KEY, '1');
          }
          isMigratingPinnedIds = false;
        })();
      }
    }
  }

  function updateSearchClearBtn() {
    if (!els.searchClearBtn || !els.searchInput) return;
    const hasVal = Boolean(els.searchInput.value.trim() || state.query);
    els.searchClearBtn.classList.toggle('hidden', !hasVal);
  }

  function getOpenModal() {
    if (els.loginOverlay && !els.loginOverlay.classList.contains('hidden')) {
      return els.loginOverlay;
    }
    return (
      [els.addModal, els.removeModal, els.confirmActionModal, els.shortcutModal, els.compareModal, els.bulkPrefsModal].find(
        (m) => m && !m.classList.contains('hidden')
      ) || null
    );
  }

  function isAnyModalOpen() {
    return Boolean(getOpenModal());
  }

  function stopAutoRefresh() {
    if (state.autoRefreshTimer) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }
  }

  function canRunAutoRefresh() {
    const isEditingTarget = Boolean(els.targetPriceForm && !els.targetPriceForm.classList.contains('hidden'));
    const isEditingTag = Boolean(els.addTagForm && !els.addTagForm.classList.contains('hidden'));
    const isPopoverOpen = Boolean(
      (els.collectStatusPopover && !els.collectStatusPopover.classList.contains('hidden')) ||
      (els.settingsMenu && !els.settingsMenu.classList.contains('hidden')) ||
      (els.detailMoreMenu && !els.detailMoreMenu.classList.contains('hidden'))
    );
    const isSearchFocused = document.activeElement === els.searchInput;
    return (
      document.visibilityState === 'visible' &&
      !els.appShell.classList.contains('hidden') &&
      (!els.loginOverlay || els.loginOverlay.classList.contains('hidden')) &&
      !state.isCollecting &&
      !state.isRefreshing &&
      !state.isBulkProcessing &&
      !state.isImportingPrefs &&
      !state.isSavingPrefs &&
      !state.isRetryingFailed &&
      !state.liveCheckAbort &&
      !state.isChartDragging &&
      !state.bulkMode &&
      !isEditingTarget &&
      !isEditingTag &&
      !isPopoverOpen &&
      !isSearchFocused &&
      !isAnyModalOpen()
    );
  }

  function startAutoRefresh(sec) {
    stopAutoRefresh();
    const parsed = Number(sec);
    const nextSec = VALID_AUTO_REFRESH.has(parsed) ? parsed : 0;
    state.autoRefreshSec = nextSec;
    localStorage.setItem(AUTO_REFRESH_KEY, String(nextSec));
    if (els.autoRefreshSelect) {
      els.autoRefreshSelect.value = String(nextSec);
    }
    if (nextSec <= 0) return;

    state.autoRefreshTimer = setInterval(() => {
      if (!canRunAutoRefresh()) return;
      state.watchedBriefingLoaded = false;
      loadProducts(false, { historyMode: 'none', keepZoom: true, preserveLiveBanner: true, preserveEditingForms: true });
    }, nextSec * 1000);
  }

  function initUserPrefs() {
    const savedHeartbeat = localStorage.getItem(SHOW_HEARTBEAT_KEY);
    if (savedHeartbeat === '1') {
      state.showHeartbeat = true;
      if (els.showHeartbeatToggle) els.showHeartbeatToggle.checked = true;
    }
    try {
      const savedHidden = JSON.parse(localStorage.getItem(HIDDEN_DATASETS_KEY) || '[]');
      if (Array.isArray(savedHidden)) {
        state.hiddenDatasets = new Set(savedHidden.filter((n) => Number.isInteger(n) && n >= 0 && n <= 4));
      }
    } catch {
      state.hiddenDatasets = new Set();
    }
    try {
      const savedPinned = JSON.parse(localStorage.getItem(PINNED_IDS_KEY) || '[]');
      if (Array.isArray(savedPinned)) {
        state.pinnedIds = new Set(savedPinned.map((id) => String(id).trim()).filter(Boolean));
      }
    } catch {
      state.pinnedIds = new Set();
    }
    const savedRefresh = Number(localStorage.getItem(AUTO_REFRESH_KEY) || '0');
    state.autoRefreshSec = VALID_AUTO_REFRESH.has(savedRefresh) ? savedRefresh : 0;
    if (els.autoRefreshSelect) {
      els.autoRefreshSelect.value = String(state.autoRefreshSec);
    }
    state.compactList = localStorage.getItem(COMPACT_DENSITY_KEY) === '1';
    state.quickFiltersOpen = localStorage.getItem(QUICK_FILTERS_OPEN_KEY) === '1';
    loadCompareTrayIds();
    if (els.productList) {
      els.productList.classList.toggle('is-compact', state.compactList);
    }
    if (els.densityToggleBtn) {
      els.densityToggleBtn.classList.toggle('active', state.compactList);
      els.densityToggleBtn.setAttribute('aria-pressed', state.compactList ? 'true' : 'false');
    }
  }

  function closeMoreMenu() {
    if (els.detailMoreMenu) els.detailMoreMenu.classList.add('hidden');
    if (els.detailMoreBtn) els.detailMoreBtn.setAttribute('aria-expanded', 'false');
  }

  function closeSettingsMenu() {
    if (els.settingsMenu) els.settingsMenu.classList.add('hidden');
    if (els.settingsMenuBtn) els.settingsMenuBtn.setAttribute('aria-expanded', 'false');
  }

  function closeCollectPopover() {
    if (els.collectStatusPopover) els.collectStatusPopover.classList.add('hidden');
    if (els.collectStatusBadge) els.collectStatusBadge.setAttribute('aria-expanded', 'false');
  }

  function closeAllPopovers(except = '') {
    if (except !== 'more') closeMoreMenu();
    if (except !== 'settings') closeSettingsMenu();
    if (except !== 'collect') closeCollectPopover();
  }

  function updateOverlayScrollLock() {
    const hasOverlay = Boolean(getOpenModal()) || Boolean(state.tableDrawerOpen);
    document.body.classList.toggle('is-overlay-open', hasOverlay);
  }

  function setSidebarControlsLocked(locked) {
    const isLocked = Boolean(locked);
    if (isLocked) closeAllPopovers();
    const sidebarControls = document.querySelector('.sidebar-controls');
    if (sidebarControls) {
      sidebarControls.inert = isLocked;
      sidebarControls.classList.toggle('is-locked', isLocked);
    }
    [els.productList, els.productTableWrap, els.productFeedWrap].forEach((el) => {
      if (el) el.inert = isLocked;
    });
    if (els.detailPanel) {
      els.detailPanel.inert = isLocked;
      els.detailPanel.classList.toggle('is-locked', isLocked);
    }
    const kpiGrid = document.querySelector('.kpi-grid');
    if (kpiGrid) {
      kpiGrid.inert = isLocked;
      kpiGrid.classList.toggle('is-locked', isLocked);
    }
    if (els.briefingBar) {
      els.briefingBar.inert = isLocked;
      els.briefingBar.classList.toggle('is-locked', isLocked);
    }
    if (els.bulkModeBtn) els.bulkModeBtn.disabled = isLocked;
    if (els.openAddModalBtn) els.openAddModalBtn.disabled = isLocked;
    if (els.settingsMenuBtn) els.settingsMenuBtn.disabled = isLocked;
    if (els.collectStatusBadge) els.collectStatusBadge.disabled = isLocked;
  }

  function updateDrawerNav() {
    if (!state.tableDrawerOpen || !els.tableDrawerBar) return;
    const visible = getDisplayOrderedProducts();
    const curIdx = visible.findIndex((p) => p.product_id === state.selectedProductId);
    if (curIdx >= 0) {
      state.lastDrawerIndex = curIdx;
    }
    if (els.drawerPosLabel) {
      els.drawerPosLabel.textContent = curIdx >= 0 ? `${curIdx + 1} / ${visible.length}` : `- / ${visible.length}`;
    }
    if (curIdx >= 0) {
      if (els.drawerPrevBtn) els.drawerPrevBtn.disabled = curIdx <= 0;
      if (els.drawerNextBtn) els.drawerNextBtn.disabled = curIdx >= visible.length - 1;
    } else {
      const anchor = state.lastDrawerIndex >= 0 ? state.lastDrawerIndex : 0;
      if (els.drawerPrevBtn) els.drawerPrevBtn.disabled = visible.length === 0 || anchor <= 0;
      if (els.drawerNextBtn) els.drawerNextBtn.disabled = visible.length === 0;
    }
  }

  function loadCompareTrayIds() {
    try {
      const savedTray = JSON.parse(localStorage.getItem(COMPARE_TRAY_STORAGE_KEY) || '[]');
      if (Array.isArray(savedTray)) {
        state.compareTrayIds = savedTray.map((id) => String(id).trim()).filter(Boolean).slice(0, 4);
      }
    } catch {
      state.compareTrayIds = [];
    }
  }

  function syncCompareTrayBodyClass() {
    const isAppVisible = Boolean(els.appShell && !els.appShell.classList.contains('hidden'));
    const visible =
      isAppVisible &&
      state.compareTrayIds.length > 0 &&
      !state.bulkMode &&
      !state.tableDrawerOpen;
    document.body.classList.toggle('has-compare-tray', visible);
  }

  function renderCompareTray() {
    if (!els.compareTray) return;
    const isAppVisible = Boolean(els.appShell && !els.appShell.classList.contains('hidden'));
    const count = state.compareTrayIds.length;
    saveCompareTrayIds();
    syncCompareTrayBodyClass();
    els.compareTray.classList.toggle('hidden', !isAppVisible || count === 0);
    if (els.detailCompareBtn && state.selectedHistory?.product) {
      const inTray = state.compareTrayIds.includes(state.selectedHistory.product.product_id);
      els.detailCompareBtn.textContent = inTray ? `✓ 비교함 (${count}/4)` : `+ 비교함${count > 0 ? ` (${count}/4)` : ''}`;
      els.detailCompareBtn.classList.toggle('active', inTray);
      els.detailCompareBtn.setAttribute('aria-pressed', inTray ? 'true' : 'false');
    }
    document.querySelectorAll('.table-compare-btn[data-compare-id]').forEach((btn) => {
      const active = state.compareTrayIds.includes(btn.dataset.compareId);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (btn.dataset.compareCompact !== 'true') {
        btn.textContent = active ? '✓비교' : '+비교';
      }
    });
    if (!isAppVisible || count === 0) return;

    if (els.compareTrayCount) {
      els.compareTrayCount.textContent = `${count}/4`;
    }
    if (els.compareTrayNames) {
      els.compareTrayNames.innerHTML = state.compareTrayIds
        .map((id) => {
          const item = (state.products || []).find((p) => p.product_id === id) || state.allProductsCache.get(id);
          const name = item?.name || `#${id}`;
          return `
            <span class="compare-tray-chip" title="${escapeHtml(name)}">
              <span class="compare-tray-chip-name">${escapeHtml(name)}</span>
              <button type="button" class="compare-tray-chip-remove" data-tray-remove-id="${escapeHtml(id)}" aria-label="${escapeHtml(name)} 비교함에서 제거">&times;</button>
            </span>`;
        })
        .join('');
    }
    if (els.compareTrayOpenBtn) {
      els.compareTrayOpenBtn.disabled = count < 2;
      els.compareTrayOpenBtn.textContent = count >= 2 ? `비교하기 (${count})` : '2개 이상 필요';
    }
  }

  function openTableDrawer(productId, options = {}) {
    if ((state.view !== 'table' && state.view !== 'feed') || !productId) return;
    closeAllPopovers();
    setTouchChartZoom(false);
    const wasOpen = state.tableDrawerOpen;
    if (!wasOpen) {
      state.lastDrawerFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    state.tableDrawerOpen = true;
    if (els.detailPanel) {
      els.detailPanel.setAttribute('role', 'dialog');
      els.detailPanel.setAttribute('aria-modal', 'true');
    }
    if (els.workspace) els.workspace.classList.add('is-drawer-open');
    if (els.drawerBackdrop) els.drawerBackdrop.classList.remove('hidden');
    if (els.tableDrawerBar) els.tableDrawerBar.classList.remove('hidden');
    if (els.compareTray) els.compareTray.classList.add('is-hidden-by-drawer');
    syncCompareTrayBodyClass();
    updateOverlayScrollLock();
    if (els.detailPanel) els.detailPanel.scrollTop = 0;
    if (state.scrollTopBtnUpdater) state.scrollTopBtnUpdater();
    selectProduct(productId, { historyMode: options.historyMode || 'push' });
    updateDrawerNav();
    if (!wasOpen && els.drawerCloseBtn) {
      requestAnimationFrame(() => els.drawerCloseBtn.focus());
    }
  }

  function closeTableDrawer(options = {}) {
    if (!state.tableDrawerOpen) return;
    const restoreFocus = options.restoreFocus !== false;
    const syncUrl = options.syncUrl !== false;
    const targetPid = state.selectedProductId;
    setTouchChartZoom(false);
    state.tableDrawerOpen = false;
    state.lastDrawerIndex = -1;
    if (els.detailPanel) {
      els.detailPanel.removeAttribute('role');
      els.detailPanel.removeAttribute('aria-modal');
    }
    if (els.workspace) els.workspace.classList.remove('is-drawer-open');
    if (els.drawerBackdrop) els.drawerBackdrop.classList.add('hidden');
    if (els.tableDrawerBar) els.tableDrawerBar.classList.add('hidden');
    if (els.compareTray) els.compareTray.classList.remove('is-hidden-by-drawer');
    syncCompareTrayBodyClass();
    updateOverlayScrollLock();
    if (state.scrollTopBtnUpdater) state.scrollTopBtnUpdater();
    if (syncUrl && (state.view === 'table' || state.view === 'feed')) {
      syncUrlState('push');
    }
    if (restoreFocus) {
      let focusTarget = state.lastDrawerFocusedEl && document.contains(state.lastDrawerFocusedEl)
        ? state.lastDrawerFocusedEl
        : null;
      if (!focusTarget && targetPid) {
        const escaped = CSS.escape(targetPid);
        focusTarget = state.view === 'feed'
          ? els.productFeedWrap?.querySelector(`.feed-card[data-product-id="${escaped}"]`)
          : els.productsTableTbody?.querySelector(`tr[data-product-id="${escaped}"]`);
      }
      if (focusTarget && typeof focusTarget.focus === 'function') {
        focusTarget.focus();
      }
    }
    state.lastDrawerFocusedEl = null;
  }

  function forceCloseAllModals() {
    state.isBulkAdding = false;
    state.bulkAddAborted = false;
    if (state.bulkAddController) {
      state.bulkAddController.abort();
      state.bulkAddController = null;
    }
    state.isBulkProcessing = false;
    state.bulkAborted = false;
    if (state.bulkAbortController) {
      state.bulkAbortController.abort();
      state.bulkAbortController = null;
    }
    setSidebarControlsLocked(false);
    if (els.bulkProgressWrap) els.bulkProgressWrap.classList.add('hidden');
    state.isRemoving = false;
    state.removeAborted = false;
    if (state.removeAbortController) {
      state.removeAbortController.abort();
      state.removeAbortController = null;
    }
    if (els.removeProgressWrap) els.removeProgressWrap.classList.add('hidden');
    state.isImportingPrefs = false;
    state.importPrefsAborted = false;
    if (state.importPrefsController) {
      state.importPrefsController.abort();
      state.importPrefsController = null;
    }
    if (els.confirmActionProgressWrap) els.confirmActionProgressWrap.classList.add('hidden');
    state.pendingConfirmAction = null;
    state.pendingConfirmKeepOpen = false;
    state.lastFocusedEl = null;
    [els.addModal, els.removeModal, els.confirmActionModal, els.shortcutModal, els.compareModal, els.bulkPrefsModal].forEach((m) => {
      if (m) m.classList.add('hidden');
    });
    closeTableDrawer({ restoreFocus: false, syncUrl: false });
    closeAllPopovers();
    updateOverlayScrollLock();
  }

  function abortPendingRequests() {
    [
      'productsAbort',
      'detailAbort',
      'liveCheckAbort',
      'compareAbort',
      'lookupAbort',
      'collectStatusAbort',
      'collectPollAbort',
      'briefingAbort',
    ].forEach((key) => {
      if (state[key]) {
        state[key].abort();
        state[key] = null;
      }
    });
  }

  function resetSessionTransientState() {
    state.selectedProductId = null;
    state.selectedHistory = null;
    state.lastHistoryRows = [];
    state.chartZoom = null;
    state.chartDragSelection = null;
    state.bulkMode = false;
    state.bulkOnly = false;
    state.bulkSelectedIds.clear();
    state.lastBulkAnchorId = null;
    state.allProductsCache.clear();
    state.watchedBriefingProducts = [];
    state.watchedBriefingLoaded = false;
    state.briefingFetchPromise = null;
    state.compareTrayIds = [];
    state.compareItems = [];
    state.compareProductIds = [];
    state.lastFetchedKey = '';
    if (state.chart) {
      state.chart.destroy();
      state.chart = null;
    }
    if (els.detailContent) els.detailContent.classList.add('hidden');
    if (els.detailError) els.detailError.classList.add('hidden');
    if (els.detailEmpty) els.detailEmpty.classList.remove('hidden');
    if (els.compareTray) {
      els.compareTray.classList.add('hidden');
      els.compareTray.classList.remove('is-hidden-by-bulk', 'is-hidden-by-drawer');
    }
    document.body.classList.remove('has-compare-tray');
    if (els.refreshBtn) els.refreshBtn.disabled = false;
    if (els.runCollectBtn) {
      els.runCollectBtn.disabled = false;
      els.runCollectBtn.textContent = '지금 수집 실행';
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

  function showLogin(errorMsg = '', options = {}) {
    if (els.bootLoading) els.bootLoading.classList.add('hidden');
    const reauth = Boolean(options.reauth && els.appShell && !els.appShell.classList.contains('hidden'));
    const alreadyShowing = els.loginOverlay && !els.loginOverlay.classList.contains('hidden');
    if (alreadyShowing) {
      if (errorMsg && els.loginError) {
        els.loginError.textContent = errorMsg;
        els.loginError.classList.remove('hidden');
      }
      return;
    }

    if (reauth) {
      state.isReauthMode = true;
      stopAutoRefresh();
      els.loginOverlay.classList.add('is-reauth');
      if (els.loginSubtitle) {
        els.loginSubtitle.textContent = '세션이 만료되었습니다. 현재 작업을 유지한 채 다시 로그인합니다.';
      }
    } else {
      state.isReauthMode = false;
      setTouchChartZoom(false);
      els.loginOverlay.classList.remove('is-reauth');
      if (els.loginSubtitle) {
        els.loginSubtitle.textContent = 'Notify Server 대시보드 로그인';
      }
      if (state.relativeTimer) {
        clearInterval(state.relativeTimer);
        state.relativeTimer = null;
      }
      stopCollectPolling();
      stopAutoRefresh();
      abortPendingRequests();
      forceCloseAllModals();
      resetSessionTransientState();
      els.appShell.classList.add('hidden');
    }

    els.loginOverlay.classList.remove('hidden');
    if (errorMsg) {
      els.loginError.textContent = errorMsg;
      els.loginError.classList.remove('hidden');
    } else {
      els.loginError.classList.add('hidden');
    }

    let hasSaved = restoreSavedUsername();
    if (reauth && !hasSaved && state.lastSessionUsername) {
      els.loginUsername.value = state.lastSessionUsername;
      hasSaved = true;
    }
    if (hasSaved) {
      els.loginPassword.focus();
    } else {
      els.loginUsername.focus();
    }
  }

  function showApp(user) {
    if (els.bootLoading) els.bootLoading.classList.add('hidden');
    state.isReauthMode = false;
    els.loginOverlay.classList.remove('is-reauth');
    els.loginOverlay.classList.add('hidden');
    els.appShell.classList.remove('hidden');
    const username = user?.username || '인증됨';
    state.lastSessionUsername = username;
    els.currentUserBadge.textContent = username;
    if (els.menuUserBadge) {
      els.menuUserBadge.textContent = username;
    }
    if (els.currentUserPill) {
      els.currentUserPill.title = `로그인 계정: ${username}`;
    }
    if (state.compareTrayIds.length === 0) {
      loadCompareTrayIds();
    }
    renderCompareTray();
    if (!state.relativeTimer) {
      state.relativeTimer = setInterval(updateCheckedMeta, 60000);
    }
    if (state.autoRefreshSec > 0) {
      startAutoRefresh(state.autoRefreshSec);
    }
  }

  function hasActiveFilters() {
    return (
      state.status !== 'watched' ||
      state.query !== '' ||
      state.pinnedOnly ||
      state.targetReachedOnly ||
      state.selectedTag !== '' ||
      state.changed24h ||
      state.priceDir !== '' ||
      (state.status === 'unavailable' && state.unavailableSub !== 'all') ||
      (state.status === 'unwatched' && state.unwatchedSub !== 'all')
    );
  }

  function hasResettableFilterOrSort() {
    const hasClientSort = state.view !== 'feed' && Boolean(state.clientSort.key && state.clientSort.dir);
    return hasActiveFilters() || (state.view !== 'feed' && state.sort !== 'discount_rate') || hasClientSort;
  }

  function syncUrlState(historyMode = 'replace') {
    if (historyMode === 'none') return;
    const params = new URLSearchParams();
    if (state.status !== 'watched') params.set('status', state.status);
    if (state.sort !== 'discount_rate') params.set('sort', state.sort);
    if (state.clientSort.key && state.clientSort.dir) {
      params.set('csort', `${state.clientSort.key}:${state.clientSort.dir}`);
    }
    if (state.query) params.set('q', state.query);
    if (state.range !== '30d') params.set('range', state.range);
    if (state.view !== 'split') params.set('view', state.view);
    if (state.pinnedOnly) params.set('pin', '1');
    if (state.targetReachedOnly) params.set('target', '1');
    if (state.selectedTag) params.set('tag', state.selectedTag);
    if (state.changed24h) params.set('changed', '24h');
    if (state.priceDir) params.set('dir', state.priceDir);
    if (state.status === 'unavailable' && state.unavailableSub !== 'all') params.set('ua', state.unavailableSub);
    if (state.status === 'unwatched' && state.unwatchedSub !== 'all') params.set('uw', state.unwatchedSub);
    if (state.selectedProductId && (state.view === 'split' || state.tableDrawerOpen)) {
      params.set('product', state.selectedProductId);
    }

    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      if (historyMode === 'push') {
        window.history.pushState(null, '', nextUrl);
      } else {
        window.history.replaceState(null, '', nextUrl);
      }
    }
  }

  function restoreStateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const status = params.get('status');
    const sort = params.get('sort');
    const csort = params.get('csort');
    const q = params.get('q');
    const range = params.get('range');
    const view = params.get('view');
    const pin = params.get('pin');
    const target = params.get('target');
    const tag = params.get('tag');
    const changed = params.get('changed');
    const dir = params.get('dir');
    const ua = params.get('ua');
    const uw = params.get('uw');
    const product = params.get('product');

    state.status = VALID_STATUSES.has(status) ? status : 'watched';
    state.sort = VALID_SORTS.has(sort) ? sort : 'discount_rate';
    state.clientSort = { key: '', dir: '' };
    if (csort) {
      const [cKey, cDir] = csort.split(':');
      if (VALID_CLIENT_SORT_KEYS.has(cKey) && (cDir === 'asc' || cDir === 'desc')) {
        state.clientSort = { key: cKey, dir: cDir };
      }
    }
    state.query = q ? q.trim() : '';
    state.range = VALID_RANGES.has(range) ? range : '30d';
    state.view = VALID_VIEWS.has(view) ? view : 'split';
    state.pinnedOnly = pin === '1';
    state.targetReachedOnly = target === '1';
    state.selectedTag = tag ? tag.trim() : '';
    state.changed24h = changed === '24h';
    state.priceDir = VALID_PRICE_DIRS.has(dir) ? dir : '';
    state.unavailableSub = state.status === 'unavailable' && VALID_UNAVAILABLE_SUBS.has(ua) ? ua : 'all';
    state.unwatchedSub = state.status === 'unwatched' && VALID_UNWATCHED_SUBS.has(uw) ? uw : 'all';
    state.selectedProductId = product ? product.trim() : null;
    state.bulkOnly = false;
    if (state.pinnedOnly || state.targetReachedOnly || state.selectedTag || state.changed24h || state.priceDir) {
      state.quickFiltersOpen = true;
    }

    updateFilterUI();
  }

  function updateFilterUI() {
    els.searchInput.value = state.query;
    updateSearchClearBtn();
    els.sortSelect.value = state.sort;

    document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
      const isActive = chip.dataset.status === state.status;
      chip.classList.toggle('active', isActive);
      chip.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    document.querySelectorAll('.kpi-card[data-status-jump]').forEach((card) => {
      const active = card.dataset.statusJump === state.status;
      card.classList.toggle('active', active);
      card.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    document.querySelectorAll('.range-btn').forEach((btn) => {
      const isActive = btn.dataset.range === state.range;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    if (els.qfPinned) {
      els.qfPinned.classList.toggle('active', state.pinnedOnly);
      els.qfPinned.setAttribute('aria-pressed', state.pinnedOnly ? 'true' : 'false');
    }
    if (els.qfTargetReached) {
      els.qfTargetReached.classList.toggle('active', state.targetReachedOnly);
      els.qfTargetReached.setAttribute('aria-pressed', state.targetReachedOnly ? 'true' : 'false');
    }
    if (els.qfChanged24h) {
      els.qfChanged24h.classList.toggle('active', state.changed24h);
      els.qfChanged24h.setAttribute('aria-pressed', state.changed24h ? 'true' : 'false');
    }
    if (els.qfPriceDown) {
      const isDown = state.priceDir === 'down';
      els.qfPriceDown.classList.toggle('active', isDown);
      els.qfPriceDown.setAttribute('aria-pressed', isDown ? 'true' : 'false');
    }
    if (els.qfPriceUp) {
      const isUp = state.priceDir === 'up';
      els.qfPriceUp.classList.toggle('active', isUp);
      els.qfPriceUp.setAttribute('aria-pressed', isUp ? 'true' : 'false');
    }

    const activeQuickLabels = [];
    if (state.pinnedOnly) activeQuickLabels.push('★ 즐겨찾기');
    if (state.targetReachedOnly) activeQuickLabels.push('◎ 목표가 도달');
    if (state.changed24h) activeQuickLabels.push('24시간 변동');
    if (state.priceDir === 'down') activeQuickLabels.push('가격 하락');
    if (state.priceDir === 'up') activeQuickLabels.push('가격 상승');
    if (state.selectedTag) activeQuickLabels.push(`#${state.selectedTag}`);

    const showQuickPanel = state.quickFiltersOpen;
    if (els.quickFiltersPanel) {
      els.quickFiltersPanel.classList.toggle('hidden', !showQuickPanel);
    }
    if (els.toggleQuickFiltersBtn) {
      els.toggleQuickFiltersBtn.classList.toggle('active', showQuickPanel || activeQuickLabels.length > 0);
      els.toggleQuickFiltersBtn.setAttribute('aria-expanded', showQuickPanel ? 'true' : 'false');
    }
    if (els.quickFilterArrow) {
      els.quickFilterArrow.textContent = showQuickPanel ? '▴' : '▾';
    }
    if (els.activeQuickFilterBadge) {
      els.activeQuickFilterBadge.textContent = String(activeQuickLabels.length);
      els.activeQuickFilterBadge.classList.toggle('hidden', activeQuickLabels.length === 0);
    }
    if (els.quickFilterSummary) {
      els.quickFilterSummary.textContent = activeQuickLabels.length > 0
        ? activeQuickLabels.join(' · ')
        : (showQuickPanel ? '' : '즐겨찾기·목표가·태그·변동 필터');
    }

    if (els.unavailableSubfilters) {
      const showUa = state.status === 'unavailable';
      els.unavailableSubfilters.classList.toggle('hidden', !showUa);
      els.unavailableSubfilters.querySelectorAll('[data-unavailable-sub]').forEach((btn) => {
        const active = btn.dataset.unavailableSub === state.unavailableSub;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    if (els.unwatchedSubfilters) {
      const showUw = state.status === 'unwatched';
      els.unwatchedSubfilters.classList.toggle('hidden', !showUw);
      els.unwatchedSubfilters.querySelectorAll('[data-unwatched-sub]').forEach((btn) => {
        const active = btn.dataset.unwatchedSub === state.unwatchedSub;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    const isSplit = state.view === 'split';
    const isTable = state.view === 'table';
    const isFeed = state.view === 'feed';
    const isFullView = isTable || isFeed;
    if (isSplit) {
      closeTableDrawer({ restoreFocus: false, syncUrl: false });
    }
    if (els.appShell) els.appShell.classList.toggle('is-wide-view', isFullView);
    if (els.workspace) els.workspace.classList.toggle('is-table-view', isFullView);
    if (els.viewSplitBtn) {
      els.viewSplitBtn.classList.toggle('active', isSplit);
      els.viewSplitBtn.setAttribute('aria-pressed', isSplit ? 'true' : 'false');
    }
    if (els.viewTableBtn) {
      els.viewTableBtn.classList.toggle('active', isTable);
      els.viewTableBtn.setAttribute('aria-pressed', isTable ? 'true' : 'false');
    }
    if (els.viewFeedBtn) {
      els.viewFeedBtn.classList.toggle('active', isFeed);
      els.viewFeedBtn.setAttribute('aria-pressed', isFeed ? 'true' : 'false');
    }
    if (els.productList) els.productList.classList.toggle('hidden', !isSplit);
    if (els.productTableWrap) els.productTableWrap.classList.toggle('hidden', !isTable);
    if (els.productFeedWrap) els.productFeedWrap.classList.toggle('hidden', !isFeed);
    const hasClientSort = !isFeed && Boolean(state.clientSort.key && state.clientSort.dir);
    if (els.sortSelect) {
      els.sortSelect.classList.toggle('hidden', isFeed);
      els.sortSelect.classList.toggle('is-client-sorted', hasClientSort);
      els.sortSelect.title = hasClientSort
        ? `표 헤더 정렬(${CLIENT_SORT_LABELS[state.clientSort.key] || state.clientSort.key})이 우선 적용 중입니다. 드롭다운을 변경하면 기본 정렬로 전환됩니다.`
        : '정렬 기준';
    }
    if (els.densityToggleBtn) {
      els.densityToggleBtn.classList.toggle('hidden', !isSplit);
      els.densityToggleBtn.classList.toggle('active', state.compactList);
      els.densityToggleBtn.setAttribute('aria-pressed', state.compactList ? 'true' : 'false');
    }

    if (els.clientSortBadge) {
      if (hasClientSort) {
        const label = CLIENT_SORT_LABELS[state.clientSort.key] || state.clientSort.key;
        const arrow = state.clientSort.dir === 'asc' ? '▲' : '▼';
        els.clientSortBadge.textContent = `정렬: ${label} ${arrow} ×`;
        els.clientSortBadge.classList.remove('hidden');
      } else {
        els.clientSortBadge.classList.add('hidden');
      }
    }

    if (els.resetFiltersBtn) {
      els.resetFiltersBtn.classList.toggle('hidden', !hasResettableFilterOrSort());
    }
  }

  function updateQuickFilterCounts() {
    const list = state.products || [];
    const countPinned = list.filter((p) => state.pinnedIds.has(p.product_id)).length;
    const countTarget = list.filter(isTargetReached).length;
    const count24h = list.filter(isChangedWithin24h).length;
    const countDown = list.filter((p) => !p.is_unavailable && p.price_change < 0).length;
    const countUp = list.filter((p) => !p.is_unavailable && p.price_change > 0).length;

    if (els.qfCountPinned) els.qfCountPinned.textContent = krwFmt.format(countPinned);
    if (els.qfCountTarget) els.qfCountTarget.textContent = krwFmt.format(countTarget);
    if (els.qfCount24h) els.qfCount24h.textContent = krwFmt.format(count24h);
    if (els.qfCountDown) els.qfCountDown.textContent = krwFmt.format(countDown);
    if (els.qfCountUp) els.qfCountUp.textContent = krwFmt.format(countUp);

    if (els.tagFiltersRow) {
      const tagMap = new Map();
      for (const p of list) {
        for (const t of p.tags || []) {
          tagMap.set(t, (tagMap.get(t) || 0) + 1);
        }
      }
      if (state.selectedTag && !tagMap.has(state.selectedTag)) {
        tagMap.set(state.selectedTag, 0);
      }
      if (els.knownTagsDatalist) {
        const allTags = new Set();
        const addFromPool = (arr) => {
          for (const item of arr || []) {
            for (const t of item.tags || []) allTags.add(t);
          }
        };
        addFromPool(list);
        addFromPool(state.watchedBriefingProducts);
        state.allProductsCache.forEach((item) => {
          for (const t of item.tags || []) allTags.add(t);
        });
        els.knownTagsDatalist.innerHTML = Array.from(allTags)
          .sort((a, b) => a.localeCompare(b, 'ko'))
          .map((t) => `<option value="${escapeHtml(t)}"></option>`)
          .join('');
      }
      if (tagMap.size > 0) {
        const sortedTags = Array.from(tagMap.entries()).sort((a, b) => {
          if (b[1] !== a[1]) return b[1] - a[1];
          return a[0].localeCompare(b[0], 'ko');
        });
        els.tagFiltersRow.innerHTML = `<span class="subfilter-label">태그:</span>` + sortedTags
          .map(([tag, cnt]) => {
            const active = state.selectedTag === tag;
            return `<button type="button" class="tag-chip ${active ? 'active' : ''}" data-tag-filter="${escapeHtml(tag)}" aria-pressed="${active}">#${escapeHtml(tag)} <span class="chip-count">${krwFmt.format(cnt)}</span></button>`;
          })
          .join('');
        els.tagFiltersRow.classList.remove('hidden');
      } else {
        els.tagFiltersRow.innerHTML = '';
        els.tagFiltersRow.classList.add('hidden');
      }
    }

    if (state.status === 'unavailable') {
      const oldList = list.filter((p) => {
        const days = getUnavailableDays(p);
        return days != null && days >= 30;
      });
      if (els.uaCountAll) els.uaCountAll.textContent = krwFmt.format(list.length);
      if (els.uaCount30d) els.uaCount30d.textContent = krwFmt.format(oldList.length);
      if (els.uaBulkSelectOldBtn) {
        els.uaBulkSelectOldBtn.classList.toggle('hidden', oldList.length === 0);
        els.uaBulkSelectOldBtn.textContent = `30일+ ${krwFmt.format(oldList.length)}건 일괄 선택`;
      }
    }

    if (state.status === 'unwatched') {
      const paused = list.filter((p) => !p.is_watched && p.in_watch_list).length;
      const excluded = list.filter((p) => !p.is_watched && !p.in_watch_list).length;
      if (els.uwCountAll) els.uwCountAll.textContent = krwFmt.format(list.length);
      if (els.uwCountPaused) els.uwCountPaused.textContent = krwFmt.format(paused);
      if (els.uwCountExcluded) els.uwCountExcluded.textContent = krwFmt.format(excluded);
    }
  }

  function renderDetailPinState() {
    if (!els.detailPinBtn) return;
    const id = state.selectedHistory?.product?.product_id;
    const pinned = Boolean(id && state.pinnedIds.has(id));
    els.detailPinBtn.classList.toggle('active', pinned);
    els.detailPinBtn.textContent = pinned ? '★' : '☆';
    els.detailPinBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    els.detailPinBtn.setAttribute('aria-label', pinned ? '즐겨찾기 해제' : '즐겨찾기 고정');
    els.detailPinBtn.title = pinned ? '즐겨찾기 해제' : '즐겨찾기 고정';
  }

  function scrollSelectedIntoView() {
    if (!state.selectedProductId) return;
    const escaped = CSS.escape(state.selectedProductId);
    if (state.view === 'table') {
      const row = els.productsTableTbody?.querySelector(`tr[data-product-id="${escaped}"]`);
      if (row) row.scrollIntoView({ block: 'nearest' });
    } else if (state.view === 'feed') {
      const card = els.productFeedWrap?.querySelector(`.feed-card[data-product-id="${escaped}"]`);
      if (card) card.scrollIntoView({ block: 'nearest' });
    } else {
      const item = els.productList?.querySelector(`.product-item[data-product-id="${escaped}"]`);
      if (item) item.scrollIntoView({ block: 'nearest' });
    }
  }

  function updateMismatchBanner() {
    if (!els.detailMismatchBanner) return;
    const currentId = state.selectedHistory?.product?.product_id || state.selectedProductId;
    if (!currentId || state.productsAbort) {
      els.detailMismatchBanner.classList.add('hidden');
      return;
    }
    const visible = getVisibleProducts();
    const inList = visible.some((p) => p.product_id === currentId);
    els.detailMismatchBanner.classList.toggle('hidden', inList);
    if (!inList && els.mismatchFirstBtn) {
      els.mismatchFirstBtn.classList.toggle('hidden', visible.length === 0);
    }
  }

  function stopCollectPolling() {
    if (state.collectPollTimer) {
      clearInterval(state.collectPollTimer);
      state.collectPollTimer = null;
    }
    if (state.collectTickTimer) {
      clearInterval(state.collectTickTimer);
      state.collectTickTimer = null;
    }
    state.collectStartedAt = 0;
    state.isCollecting = false;
    if (state.collectPollAbort) {
      state.collectPollAbort.abort();
      state.collectPollAbort = null;
    }
    if (els.runCollectBtn) {
      els.runCollectBtn.disabled = state.isBulkProcessing;
      els.runCollectBtn.textContent = '지금 수집 실행';
    }
    if (els.refreshBtn) {
      els.refreshBtn.disabled = state.isBulkProcessing || state.isRefreshing;
      els.refreshBtn.title = '새로고침 (r)';
    }
    if (els.liveCheckCollectBtn) {
      els.liveCheckCollectBtn.disabled = false;
      els.liveCheckCollectBtn.title = '전체 감시 상품을 수집하고 변동 시 알림을 발송합니다';
    }
  }

  function startCollectPolling(alreadyRunning = false, serverStartedAt = null) {
    if (state.collectPollTimer) {
      clearInterval(state.collectPollTimer);
      state.collectPollTimer = null;
    }
    if (state.collectTickTimer) {
      clearInterval(state.collectTickTimer);
      state.collectTickTimer = null;
    }

    let attempts = 0;
    const maxAttempts = 48; // 2.5초 x 48 = 최대 120초
    const prevFinishedAt = state.collectStatus?.finished_at || null;
    let sawRunning = Boolean(alreadyRunning);
    const parsedStart = isValidTimestamp(serverStartedAt) ? new Date(serverStartedAt).getTime() : 0;
    state.collectStartedAt = parsedStart > 0 && parsedStart <= Date.now() ? parsedStart : Date.now();
    state.isCollecting = true;
    if (els.runCollectBtn) {
      els.runCollectBtn.disabled = true;
    }
    if (els.refreshBtn) {
      els.refreshBtn.disabled = true;
      els.refreshBtn.title = '수집이 진행 중입니다. 완료 후 자동으로 갱신됩니다.';
    }
    if (els.liveCheckCollectBtn) {
      els.liveCheckCollectBtn.disabled = true;
      els.liveCheckCollectBtn.title = '수집이 이미 진행 중입니다.';
    }

    renderCollectStatusBadge({
      running: true,
      status: 'running',
      started_at: new Date(state.collectStartedAt).toISOString(),
    });

    const updateElapsedLabel = () => {
      if (!els.runCollectBtn) return;
      const sec = Math.max(1, Math.floor((Date.now() - state.collectStartedAt) / 1000));
      els.runCollectBtn.textContent = `수집 중... ${sec}초`;
    };
    updateElapsedLabel();
    state.collectTickTimer = setInterval(updateElapsedLabel, 1000);

    let isPollingInFlight = false;
    let pollErrorCount = 0;
    state.collectPollTimer = setInterval(async () => {
      if (isPollingInFlight || els.appShell.classList.contains('hidden')) return;
      isPollingInFlight = true;
      attempts++;
      const controller = new AbortController();
      state.collectPollAbort = controller;
      try {
        const res = await apiFetch(`/api/v1/watch-list/${TASK_ID}/status`, {
          signal: controller.signal,
        });
        if (state.collectPollAbort !== controller || els.appShell.classList.contains('hidden')) return;
        pollErrorCount = 0;
        const st = res.data || null;
        if (st) {
          state.collectStatus = st;
          renderCollectStatusBadge(st);
          if (st.running) {
            sawRunning = true;
          }
        }

        const hasNewFinish = Boolean(st?.finished_at && st.finished_at !== prevFinishedAt);
        if (st && !st.running && st.status !== 'idle' && (sawRunning || hasNewFinish)) {
          stopCollectPolling();
          state.watchedBriefingLoaded = false;
          if (!state.isBulkProcessing) {
            await loadProducts(false, { historyMode: 'none', keepZoom: true, preserveLiveBanner: true, preserveEditingForms: true });
          }

          const openCollectDetailAction = {
            actionLabel: '실패 내역 보기',
            onAction: () => {
              if (els.collectStatusBadge && !els.collectStatusBadge.classList.contains('hidden')) {
                els.collectStatusBadge.click();
              }
            },
          };
          if (st.status === 'failed') {
            showToast(`수집 실패: ${st.error_message || '알 수 없는 오류'}`, 'error', { durationMs: 7000, ...openCollectDetailAction });
          } else if (st.status === 'partial_failure') {
            showToast(
              `수집 완료 (${st.success_count}/${st.total_count}건 성공, ${st.fail_count}건 실패)`,
              'error',
              { durationMs: 7000, ...openCollectDetailAction }
            );
          } else if (st.status === 'canceled') {
            showToast('수집 작업이 취소되었습니다.', 'info');
          } else {
            const countInfo = st.total_count > 0 ? ` (${st.success_count}/${st.total_count}건)` : '';
            showToast(`최신 가격 수집이 완료되었습니다.${countInfo}`, 'success');
          }
          return;
        }
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (err.status === 401) {
          stopCollectPolling();
          return;
        }
        pollErrorCount++;
        if (pollErrorCount === 3) {
          showToast('수집 상태를 확인하는 중 네트워크 오류가 발생했습니다. 계속 재시도합니다.', 'error');
        }
      } finally {
        if (state.collectPollAbort === controller) {
          state.collectPollAbort = null;
        }
        isPollingInFlight = false;
      }

      if (attempts >= maxAttempts) {
        stopCollectPolling();
        state.watchedBriefingLoaded = false;
        if (!state.isBulkProcessing) {
          await loadProducts(false, { historyMode: 'none', keepZoom: true, preserveLiveBanner: true, preserveEditingForms: true });
        }
        showToast('수집 작업이 백그라운드에서 계속 진행 중일 수 있습니다. 잠시 후 새로고침해 주세요.', 'info');
      }
    }, 2500);
  }

  function findProductByFailedLabel(label) {
    const target = String(label || '').trim();
    if (!target) return null;
    const pools = [
      ...(state.products || []),
      ...(state.watchedBriefingProducts || []),
      ...Array.from(state.allProductsCache.values()),
    ];
    const hashMatch = target.match(/^#?(\d+)$/);
    if (hashMatch) {
      const id = hashMatch[1];
      const byId = pools.find((p) => p.product_id === id);
      if (byId) return byId;
      return { product_id: id, name: target };
    }
    return pools.find((p) => (p.name || '').trim() === target) || null;
  }

  function getCollectBadgeMeta(st) {
    if (!st || !st.status || st.status === 'idle') return null;
    if (st.running || st.status === 'running') {
      return {
        text: '수집 진행 중',
        shortLabel: '진행 중',
        cls: 'badge badge-brand',
        title: st.started_at ? `시작: ${formatKSTDateTime(st.started_at)} (클릭하여 상세 보기)` : '백그라운드 수집 진행 중',
      };
    }
    if (st.status === 'success') {
      return {
        text: st.total_count > 0 ? `최근 ${st.success_count}/${st.total_count}건 성공` : '최근 수집 완료',
        shortLabel: '성공',
        cls: 'badge badge-lowest',
        title: `${st.finished_at ? `완료: ${formatKSTDateTime(st.finished_at)}` : '완료'} (클릭하여 상세 보기)`,
      };
    }
    if (st.status === 'partial_failure') {
      const failedItems = Array.isArray(st.failed_items) ? st.failed_items : [];
      const batchKey = st.finished_at || st.started_at || 'latest';
      const allResolved = failedItems.length > 0 && failedItems.every((label) => {
        const matched = findProductByFailedLabel(label);
        return Boolean(matched?.product_id && state.resolvedFailedKeys.has(`${batchKey}::${matched.product_id}`));
      });
      if (allResolved) {
        return {
          text: `재확인 완료 (${st.total_count}/${st.total_count})`,
          shortLabel: '재확인 완료',
          cls: 'badge badge-lowest',
          title: '실패했던 모든 상품을 재확인했습니다 (클릭하여 상세 보기)',
        };
      }
      return {
        text: `일부 실패 ${st.fail_count}건 (${st.success_count}/${st.total_count})`,
        shortLabel: '일부 실패',
        cls: 'badge badge-amber',
        title: '일부 상품 수집 실패 (클릭하여 실패 목록 확인)',
      };
    }
    if (st.status === 'failed') {
      return {
        text: '수집 실패',
        shortLabel: '실패',
        cls: 'badge badge-danger',
        title: `${st.error_message || '수집 작업 중 오류'} (클릭하여 상세 보기)`,
      };
    }
    if (st.status === 'canceled') {
      return {
        text: '수집 취소됨',
        shortLabel: '취소됨',
        cls: 'badge badge-muted',
        title: `${st.finished_at ? `취소: ${formatKSTDateTime(st.finished_at)}` : '취소됨'} (클릭하여 상세 보기)`,
      };
    }
    return null;
  }

  function renderCollectPopover(st) {
    if (!els.collectStatusPopover || !st) return;
    const meta = getCollectBadgeMeta(st);
    if (!meta) {
      closeCollectPopover();
      return;
    }

    if (els.collectPopoverStatusBadge) {
      els.collectPopoverStatusBadge.className = meta.cls;
      els.collectPopoverStatusBadge.textContent = meta.shortLabel;
    }

    const metaLines = [];
    if (isValidTimestamp(st.started_at)) {
      metaLines.push(`<div>시작 시각: <strong class="tabular-nums">${formatKSTDateTime(st.started_at)}</strong></div>`);
    }
    if (isValidTimestamp(st.finished_at)) {
      metaLines.push(`<div>완료 시각: <strong class="tabular-nums">${formatKSTDateTime(st.finished_at)}</strong></div>`);
    }
    if (st.total_count > 0) {
      metaLines.push(
        `<div>수집 결과: 총 <strong>${krwFmt.format(st.total_count)}</strong>건 (성공 ${krwFmt.format(st.success_count || 0)}건 · 실패 ${krwFmt.format(st.fail_count || 0)}건)</div>`
      );
    }
    if (els.collectPopoverMeta) {
      els.collectPopoverMeta.innerHTML = metaLines.join('') || '<div>수집 실행 이력이 아직 없습니다.</div>';
    }

    if (els.collectPopoverError) {
      if (st.error_message) {
        els.collectPopoverError.textContent = st.error_message;
        els.collectPopoverError.classList.remove('hidden');
      } else {
        els.collectPopoverError.classList.add('hidden');
      }
    }

    if (els.collectPopoverFailedWrap && els.collectPopoverFailedList) {
      const failedItems = Array.isArray(st.failed_items) ? st.failed_items : [];
      const batchKey = st.finished_at || st.started_at || 'latest';
      if (failedItems.length > 0) {
        let unresolvedCount = 0;
        els.collectPopoverFailedList.innerHTML = failedItems
          .map((label) => {
            const matched = findProductByFailedLabel(label);
            const pid = matched?.product_id || '';
            const safeLabel = escapeHtml(label);
            const resolved = Boolean(pid && state.resolvedFailedKeys.has(`${batchKey}::${pid}`));
            if (pid && !resolved) unresolvedCount++;
            let actions = '';
            if (pid) {
              actions = `<button type="button" class="btn-inline collect-fail-jump-btn" data-product-id="${escapeHtml(pid)}">상세</button>`;
              if (resolved) {
                actions += `<span class="badge badge-lowest">확인 완료</span>`;
              } else {
                actions += `<button type="button" class="btn-inline collect-fail-retry-btn" data-product-id="${escapeHtml(pid)}">재확인</button>`;
              }
            } else {
              actions = `<button type="button" class="btn-inline collect-fail-search-btn" data-search-query="${safeLabel}">검색</button>`;
            }
            return `
              <li class="collect-popover-failed-item">
                <span class="collect-popover-failed-name" title="${safeLabel}">${safeLabel}</span>
                <div class="collect-popover-failed-actions">${actions}</div>
              </li>`;
          })
          .join('');
        if (els.collectRetryAllBtn) {
          els.collectRetryAllBtn.classList.toggle('hidden', unresolvedCount < 2);
          els.collectRetryAllBtn.textContent = `전체 재확인 (${unresolvedCount})`;
        }
        els.collectPopoverFailedWrap.classList.remove('hidden');
      } else {
        els.collectPopoverFailedList.innerHTML = '';
        if (els.collectRetryAllBtn) els.collectRetryAllBtn.classList.add('hidden');
        els.collectPopoverFailedWrap.classList.add('hidden');
      }
    }
  }

  function renderCollectStatusBadge(st) {
    if (!els.collectStatusBadge) return;
    const meta = getCollectBadgeMeta(st);
    if (!meta) {
      els.collectStatusBadge.classList.add('hidden');
      closeCollectPopover();
      return;
    }
    els.collectStatusBadge.className = `${meta.cls} badge-btn`;
    els.collectStatusBadge.textContent = meta.text;
    els.collectStatusBadge.title = meta.title;
    els.collectStatusBadge.classList.remove('hidden');
    if (els.collectStatusPopover && !els.collectStatusPopover.classList.contains('hidden')) {
      if (!state.isRetryingFailed) {
        renderCollectPopover(st);
      }
    }
  }

  async function fetchCollectionStatus() {
    if (state.collectStatusAbort) {
      state.collectStatusAbort.abort();
    }
    const controller = new AbortController();
    state.collectStatusAbort = controller;
    try {
      const res = await apiFetch(`/api/v1/watch-list/${TASK_ID}/status`, {
        signal: controller.signal,
      });
      if (state.collectStatusAbort !== controller || els.appShell.classList.contains('hidden')) return null;
      const st = res.data || null;
      state.collectStatus = st;
      renderCollectStatusBadge(st);
      if (st && st.running && !state.isCollecting) {
        startCollectPolling(true, st.started_at);
      }
      return st;
    } catch {
      return null;
    } finally {
      if (state.collectStatusAbort === controller) {
        state.collectStatusAbort = null;
      }
    }
  }

  function getActiveBriefingMode() {
    if (state.query || state.pinnedOnly || state.selectedTag || (state.bulkMode && state.bulkOnly)) {
      return '';
    }
    if (state.targetReachedOnly && !state.changed24h && state.status === 'watched' && state.priceDir === '') {
      return 'target_reached';
    }
    if (!state.changed24h || state.targetReachedOnly) {
      return '';
    }
    if (state.status === 'watched' && state.priceDir === '') return 'changed_24h';
    if (state.status === 'watched' && state.priceDir === 'down') return 'down';
    if (state.status === 'watched' && state.priceDir === 'up') return 'up';
    if (state.status === 'lowest' && state.priceDir === '') return 'lowest';
    if (state.status === 'unavailable' && state.priceDir === '') return 'unavailable';
    return '';
  }

  function renderBriefingBar() {
    if (!els.briefingBar || !els.briefingChips) return;
    if (!state.summary || !state.watchedBriefingLoaded) {
      els.briefingBar.classList.add('hidden');
      return;
    }
    const base = state.watchedBriefingProducts || [];

    const changed24h = base.filter(isChangedWithin24h);
    const downCount = changed24h.filter((p) => !p.is_unavailable && p.price_change < 0).length;
    const upCount = changed24h.filter((p) => !p.is_unavailable && p.price_change > 0).length;
    const lowestCount = changed24h.filter((p) => !p.is_unavailable && p.is_lowest_now).length;
    const unavailCount = changed24h.filter((p) => p.is_unavailable).length;
    const targetReachedCount = base.filter(isTargetReached).length;

    if (changed24h.length === 0 && targetReachedCount === 0) {
      els.briefingChips.innerHTML = '<span class="count-label">최근 24시간 내 가격·판매 상태 변동 없음</span>';
      els.briefingBar.classList.remove('hidden');
      return;
    }

    const activeMode = getActiveBriefingMode();
    const chipHtml = (mode, extraCls, title, bodyHtml) => {
      const isActive = activeMode === mode;
      return `<button type="button" class="briefing-chip ${extraCls} ${isActive ? 'active' : ''}" data-briefing="${mode}" aria-pressed="${isActive ? 'true' : 'false'}" title="${title}">${bodyHtml}</button>`;
    };

    const parts = [];
    if (changed24h.length > 0) {
      parts.push(chipHtml('changed_24h', 'briefing-chip-brand', '최근 24시간 변동 상품 전체 보기', `변동 <strong>${krwFmt.format(changed24h.length)}</strong>건`));
    } else {
      parts.push('<span class="count-label">최근 24시간 변동 없음</span>');
    }
    if (downCount > 0) {
      parts.push(chipHtml('down', 'briefing-chip-down', '24시간 내 가격 하락 상품 보기', `▼ 하락 <strong>${krwFmt.format(downCount)}</strong>건`));
    }
    if (upCount > 0) {
      parts.push(chipHtml('up', 'briefing-chip-up', '24시간 내 가격 상승 상품 보기', `▲ 상승 <strong>${krwFmt.format(upCount)}</strong>건`));
    }
    if (lowestCount > 0) {
      parts.push(chipHtml('lowest', 'briefing-chip-down', '24시간 내 역대 최저가 달성 상품 보기', `★ 최저가 달성 <strong>${krwFmt.format(lowestCount)}</strong>건`));
    }
    if (unavailCount > 0) {
      parts.push(chipHtml('unavailable', '', '24시간 내 판매 종료 상품 보기', `판매 종료 <strong>${krwFmt.format(unavailCount)}</strong>건`));
    }
    if (targetReachedCount > 0) {
      parts.push('<span class="briefing-chip-sep" aria-hidden="true"></span>');
      parts.push(chipHtml('target_reached', 'briefing-chip-brand', '전체 감시 중 목표 구매가 이하로 내려온 상품 보기', `◎ 현재 목표가 도달 <strong>${krwFmt.format(targetReachedCount)}</strong>건`));
    }

    els.briefingChips.innerHTML = parts.join('');
    els.briefingBar.classList.remove('hidden');
  }

  async function ensureWatchedBriefingProducts() {
    if (state.watchedBriefingLoaded) return;
    if (state.briefingFetchPromise) return state.briefingFetchPromise;

    if (state.briefingAbort) {
      state.briefingAbort.abort();
    }
    const controller = new AbortController();
    state.briefingAbort = controller;

    state.briefingFetchPromise = apiFetch(`/api/v1/price-history/${TASK_ID}/products?status=watched&sort=updated_at`, {
      signal: controller.signal,
    })
      .then((body) => {
        if (state.briefingAbort !== controller || els.appShell.classList.contains('hidden')) return;
        const watched = body.data?.products || [];
        state.watchedBriefingProducts = watched;
        state.watchedBriefingLoaded = true;
        watched.forEach((p) => {
          state.allProductsCache.set(p.product_id, p);
        });
        syncPinnedIdsFromProducts(watched);
        renderBriefingBar();
      })
      .catch(() => {
        // 브리핑 보조 조회 실패는 메인 목록 흐름을 막지 않음
      })
      .finally(() => {
        if (state.briefingAbort === controller) {
          state.briefingAbort = null;
        }
        state.briefingFetchPromise = null;
      });
    return state.briefingFetchPromise;
  }

  async function checkSession() {
    if (els.bootLoading) {
      els.bootLoading.classList.remove('hidden');
      if (els.bootLoadingMsg) els.bootLoadingMsg.textContent = '대시보드 연결 상태를 확인하는 중입니다...';
      if (els.bootRetryBtn) els.bootRetryBtn.classList.add('hidden');
    }
    try {
      const res = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
      if (res.status === 401) {
        showLogin();
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `서버 응답 오류 (HTTP ${res.status})`);
      }
      const body = await res.json();
      showApp(body.data);
      restoreStateFromUrl();
      const urlProductId = state.selectedProductId;
      const loadedOk = await loadProducts(true, { historyMode: 'none', scrollSelected: true, preserveUrlProductId: urlProductId });
      if (loadedOk && urlProductId && (state.view === 'table' || state.view === 'feed')) {
        openTableDrawer(urlProductId, { historyMode: 'replace' });
      } else {
        syncUrlState('replace');
      }
    } catch (err) {
      if (els.bootLoading && els.bootLoadingMsg && els.bootRetryBtn) {
        els.bootLoading.classList.remove('hidden');
        els.bootLoadingMsg.textContent = `서버에 연결할 수 없습니다: ${err?.message || '네트워크 상태를 확인해 주세요.'}`;
        els.bootRetryBtn.classList.remove('hidden');
      } else {
        showLogin('서버 연결 상태를 확인하지 못했습니다.');
      }
    }
  }

  function setListLoading(loading) {
    if (els.listLoadingBar) els.listLoadingBar.classList.toggle('hidden', !loading);
    if (els.productList) els.productList.classList.toggle('is-loading', loading);
    if (els.productTableWrap) els.productTableWrap.classList.toggle('is-loading', loading);
    if (els.productFeedWrap) els.productFeedWrap.classList.toggle('is-loading', loading);
  }

  // --- 데이터 로드 ---
  async function loadProducts(autoSelectFirst = false, options = {}) {
    const historyMode = options.historyMode || 'replace';
    if (state.productsAbort) {
      state.productsAbort.abort();
    }
    const controller = new AbortController();
    state.productsAbort = controller;

    const params = new URLSearchParams({
      status: state.status,
      sort: state.sort,
    });
    if (state.query) {
      params.set('q', state.query);
    }

    updateFilterUI();
    setListLoading(true);

    try {
      const body = await apiFetch(`/api/v1/price-history/${TASK_ID}/products?${params.toString()}`, {
        signal: controller.signal,
      });
      if (state.productsAbort !== controller) return;

      const data = body.data || {};
      const summary = data.summary || {};
      const products = data.products || [];

      state.summary = summary;
      state.products = products;
      products.forEach((p) => state.allProductsCache.set(p.product_id, p));
      syncPinnedIdsFromProducts(products);
      if (state.status === 'watched' && !state.query) {
        state.watchedBriefingProducts = products;
        state.watchedBriefingLoaded = true;
      } else if (state.status === 'all' && !state.query) {
        state.watchedBriefingProducts = products.filter((p) => p.is_watched);
        state.watchedBriefingLoaded = true;
      } else if (!state.watchedBriefingLoaded) {
        ensureWatchedBriefingProducts();
      }
      state.lastLoadedAt = Date.now();
      state.lastFetchedKey = `${state.status}|${state.sort}|${state.query}`;

      const visible = getVisibleProducts();

      renderSummary(summary);
      renderBriefingBar();
      updateQuickFilterCounts();
      renderProductsView({ resetScroll: Boolean(options.resetScroll) });
      if (state.compareTrayIds.length > 0) {
        renderCompareTray();
      }
      if (options.scrollSelected) {
        scrollSelectedIntoView();
      }
      updateDrawerNav();
      updateBulkBar();

      if (!state.isCollecting) {
        fetchCollectionStatus();
      }

      const canShowDetail = !options.skipAutoDetail && (state.view === 'split' || state.tableDrawerOpen);
      const preserveId = options.preserveUrlProductId || '';
      if (visible.length > 0) {
        syncUrlState(historyMode);
        if (canShowDetail) {
          const stillExists = visible.some((p) => p.product_id === state.selectedProductId);
          if (options.autoSelectSingle && visible.length === 1 && visible[0].product_id !== state.selectedProductId) {
            await selectProduct(visible[0].product_id, {
              historyMode: 'replace',
              preserveLiveBanner: options.preserveLiveBanner,
              keepZoom: options.keepZoom,
            });
          } else if (stillExists) {
            const shouldRefreshDetail = options.refreshDetail !== false || !state.selectedHistory || state.selectedHistory?.product?.product_id !== state.selectedProductId;
            if (shouldRefreshDetail) {
              await selectProduct(state.selectedProductId, {
                historyMode: 'none',
                preserveLiveBanner: options.preserveLiveBanner,
                keepZoom: options.keepZoom,
                preserveEditingForms: options.preserveEditingForms,
              });
            }
          } else if (preserveId) {
            await selectProduct(preserveId, {
              historyMode: 'none',
              preserveLiveBanner: options.preserveLiveBanner,
              keepZoom: options.keepZoom,
              preserveEditingForms: options.preserveEditingForms,
            });
          } else if (autoSelectFirst) {
            await selectProduct(visible[0].product_id, {
              historyMode: 'replace',
              preserveLiveBanner: options.preserveLiveBanner,
              keepZoom: options.keepZoom,
              preserveEditingForms: options.preserveEditingForms,
            });
          } else if (state.selectedProductId && (options.preserveLiveBanner || options.refreshSelected)) {
            await selectProduct(state.selectedProductId, {
              historyMode: 'none',
              preserveLiveBanner: options.preserveLiveBanner,
              keepZoom: options.keepZoom,
              preserveEditingForms: options.preserveEditingForms,
            });
          }
        }
      } else if (canShowDetail && (preserveId || (state.selectedProductId && (options.preserveLiveBanner || options.refreshSelected)))) {
        syncUrlState(historyMode);
        await selectProduct(preserveId || state.selectedProductId, {
          historyMode: 'none',
          preserveLiveBanner: options.preserveLiveBanner,
          keepZoom: options.keepZoom,
          preserveEditingForms: options.preserveEditingForms,
        });
      } else if (!preserveId && (autoSelectFirst || !state.selectedProductId)) {
        state.selectedProductId = null;
        state.selectedHistory = null;
        if (state.chart) {
          state.chart.destroy();
          state.chart = null;
        }
        if (state.tableDrawerOpen) {
          closeTableDrawer({ restoreFocus: false, syncUrl: false });
        }
        els.detailError.classList.add('hidden');
        els.detailContent.classList.add('hidden');
        els.detailEmpty.classList.remove('hidden');
        syncUrlState(historyMode);
      } else {
        syncUrlState(historyMode);
      }
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      if (err.status !== 401) {
        if (els.productCountLabel) els.productCountLabel.textContent = '조회 실패';
        if (els.exportProductsBtn) els.exportProductsBtn.disabled = true;
        const errHtml = `
          <div class="list-empty-msg">
            <span>목록을 불러오지 못했습니다: ${escapeHtml(err.message)}</span>
            <button type="button" class="btn btn-outline btn-xs retry-list-btn">다시 시도</button>
          </div>`;
        els.productList.innerHTML = errHtml;
        if (els.productsTableTbody) {
          const colSpan = state.bulkMode ? 12 : 11;
          els.productsTableTbody.innerHTML = `<tr><td colspan="${colSpan}" class="list-empty-msg">${errHtml}</td></tr>`;
        }
        if (els.productFeedWrap) {
          els.productFeedWrap.innerHTML = errHtml;
        }
      }
      return false;
    } finally {
      if (state.productsAbort === controller) {
        state.productsAbort = null;
        setListLoading(false);
        if (!state.isBulkProcessing) {
          setSidebarControlsLocked(false);
        }
        updateBulkBar();
        updateMismatchBanner();
      }
    }
  }

  async function selectProduct(productId, options = {}) {
    if (!productId) return;
    closeMoreMenu();

    if (options.scrollOnMobile && window.matchMedia('(max-width: 1120px)').matches && els.detailPanel) {
      els.detailPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (state.detailAbort) {
      state.detailAbort.abort();
    }
    const isLiveCheckInFlightForSame = Boolean(state.liveCheckAbort && state.liveCheckProductId === productId);
    if (!isLiveCheckInFlightForSame) {
      if (state.liveCheckAbort) {
        state.liveCheckAbort.abort();
        state.liveCheckAbort = null;
      }
      if (els.liveCheckBtn) {
        els.liveCheckBtn.disabled = false;
        els.liveCheckBtn.textContent = '실시간 갱신';
      }
    }
    if (els.liveCheckBanner && !options.preserveLiveBanner) {
      els.liveCheckBanner.classList.add('hidden');
    }

    const controller = new AbortController();
    state.detailAbort = controller;

    const historyMode = options.historyMode || 'push';
    const prevProductId = state.selectedProductId;
    if (prevProductId !== productId || !options.keepZoom) {
      state.chartZoom = null;
      state.chartDragSelection = null;
      setTouchChartZoom(false);
    }
    if (prevProductId && prevProductId !== productId && state.historyFilter !== 'all') {
      state.historyFilter = 'all';
      updateHistoryFilterUI();
    }
    state.selectedProductId = productId;
    highlightSelectedItem();
    updateDrawerNav();
    syncUrlState(historyMode);

    els.detailLoadingBar.classList.remove('hidden');
    els.detailContent.classList.add('is-loading');
    els.detailContent.inert = true;
    els.detailError.classList.add('hidden');
    if (els.detailContent.classList.contains('hidden')) {
      els.detailEmpty.classList.remove('hidden');
    }

    try {
      const body = await apiFetch(
        `/api/v1/price-history/${TASK_ID}/products/${encodeURIComponent(productId)}?range=${encodeURIComponent(state.range)}`,
        { signal: controller.signal }
      );
      if (state.detailAbort !== controller) return;

      state.selectedHistory = body.data;
      if (body.data?.product) {
        state.allProductsCache.set(body.data.product.product_id, body.data.product);
      }
      renderDetail(body.data, {
        preserveEditingForms: Boolean(options.preserveEditingForms && prevProductId === productId),
      });
      updateMismatchBanner();
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (err.status !== 401) {
        state.selectedHistory = null;
        els.detailEmpty.classList.add('hidden');
        els.detailContent.classList.add('hidden');
        els.detailErrorMsg.textContent = err.message || '잠시 후 다시 시도해 주세요.';
        els.detailError.classList.remove('hidden');
        showToast(`상품 이력을 불러오지 못했습니다: ${err.message}`, 'error');
      }
    } finally {
      if (state.detailAbort === controller) {
        state.detailAbort = null;
        els.detailLoadingBar.classList.add('hidden');
        els.detailContent.classList.remove('is-loading');
        els.detailContent.inert = false;
      }
    }
  }

  // --- 렌더링 ---
  function renderSummary(summary) {
    const watched = summary.total_watched_count || 0;
    const onSale = summary.on_sale_count || 0;
    const lowest = summary.lowest_price_count || 0;
    const unavailable = summary.unavailable_count || 0;
    const unwatched = summary.unwatched_count || 0;

    els.kpiWatched.textContent = krwFmt.format(watched);
    els.kpiOnSale.textContent = krwFmt.format(onSale);
    els.kpiLowest.textContent = krwFmt.format(lowest);
    els.kpiUnavailable.textContent = krwFmt.format(unavailable);
    els.kpiUnwatched.textContent = krwFmt.format(unwatched);
    updateCheckedMeta();

    const counts = {
      watched,
      on_sale: onSale,
      lowest,
      unavailable,
      unwatched,
      all: watched + unwatched,
    };
    document.querySelectorAll('[data-chip-count]').forEach((node) => {
      const key = node.dataset.chipCount;
      node.textContent = krwFmt.format(counts[key] ?? 0);
    });
  }

  function buildProductBadges(p) {
    const badges = [];
    if (p.is_unavailable) {
      const days = getUnavailableDays(p);
      if (days != null) {
        const cls = days >= 30 ? 'badge-amber' : 'badge-muted';
        const dayText = days === 0 ? '오늘' : `${days}일째`;
        badges.push(`<span class="badge ${cls}" title="판매 종료 경과일">판매 종료 · ${dayText}</span>`);
      } else {
        badges.push('<span class="badge badge-muted">판매 종료</span>');
      }
    } else {
      if (p.discount_rate > 0) {
        badges.push(`<span class="badge badge-sale">-${p.discount_rate}%</span>`);
      }
      if (p.is_lowest_now) {
        badges.push('<span class="badge badge-lowest">역대 최저가</span>');
      }
      if (isTargetReached(p)) {
        badges.push('<span class="badge badge-blue">목표가 도달</span>');
      }
    }
    if (!p.is_watched) {
      badges.push(
        p.in_watch_list
          ? '<span class="badge badge-amber">감시 중지</span>'
          : '<span class="badge badge-muted">감시 제외</span>'
      );
    }
    return badges;
  }

  function saveCompareTrayIds() {
    try {
      localStorage.setItem(COMPARE_TRAY_STORAGE_KEY, JSON.stringify(state.compareTrayIds));
    } catch {
      // 스토리지 접근 실패 시 무시
    }
  }

  function buildProductTagPillsHtml(p) {
    if (!Array.isArray(p?.tags) || p.tags.length === 0) return '';
    const rawQ = (state.query || '').trim();
    const tagQ = rawQ.startsWith('#') ? rawQ.slice(1).trim() : rawQ;
    const lowerTagQ = tagQ.toLowerCase();
    const ordered = lowerTagQ
      ? p.tags.slice().sort((a, b) => {
          const aHit = a.toLowerCase().includes(lowerTagQ) ? 0 : 1;
          const bHit = b.toLowerCase().includes(lowerTagQ) ? 0 : 1;
          return aHit - bHit;
        })
      : p.tags;
    return ordered
      .slice(0, 4)
      .map((tag) => {
        const isActive = state.selectedTag === tag;
        const labelHtml = tagQ ? highlightMatch(tag, tagQ) : escapeHtml(tag);
        return `<button type="button" class="product-tag-pill product-tag-pill-btn ${isActive ? 'active' : ''}" data-filter-tag="${escapeHtml(tag)}" aria-pressed="${isActive ? 'true' : 'false'}" title="#${escapeHtml(tag)} 태그 필터">#${labelHtml}</button>`;
      })
      .join('');
  }

  function buildProductDeltaHtml(p) {
    if (!p.is_unavailable && p.price_change < 0) {
      return `<span class="delta-down">▼ ${krwFmt.format(Math.abs(p.price_change))}원</span>`;
    }
    if (!p.is_unavailable && p.price_change > 0) {
      return `<span class="delta-up">▲ ${krwFmt.format(p.price_change)}원</span>`;
    }
    return '';
  }

  function renderProductsView(options = {}) {
    const resetScroll = Boolean(options.resetScroll);
    const listScrollTop = !resetScroll && els.productList ? els.productList.scrollTop : 0;
    const tableScrollTop = !resetScroll && els.productTableWrap ? els.productTableWrap.scrollTop : 0;
    const feedScrollTop = !resetScroll && els.productFeedWrap ? els.productFeedWrap.scrollTop : 0;

    const visible = getVisibleProducts();
    els.productCountLabel.textContent = `${visible.length}개 상품`;
    if (els.exportProductsBtn) {
      els.exportProductsBtn.disabled = visible.length === 0;
    }

    if (state.view === 'table') {
      renderProductsTable(visible);
      if (els.productTableWrap) els.productTableWrap.scrollTop = tableScrollTop;
    } else if (state.view === 'feed') {
      renderDiffFeed(visible);
      if (els.productFeedWrap) els.productFeedWrap.scrollTop = feedScrollTop;
    } else {
      renderProductList(visible);
      if (els.productList) els.productList.scrollTop = listScrollTop;
    }
  }

  function buildEmptyActionButtonsHtml() {
    const candidateId = getSearchRegisterCandidate(state.query);
    const btns = [];
    if (
      state.query &&
      (state.status !== 'all' ||
        state.pinnedOnly ||
        state.targetReachedOnly ||
        state.selectedTag !== '' ||
        state.changed24h ||
        state.priceDir !== '' ||
        (state.status === 'unavailable' && state.unavailableSub !== 'all') ||
        (state.status === 'unwatched' && state.unwatchedSub !== 'all'))
    ) {
      btns.push(`<button type="button" class="btn btn-primary btn-xs empty-search-all-btn">'${escapeHtml(state.query)}' 전체 상품에서 찾기</button>`);
    }
    if (candidateId) {
      btns.push(`<button type="button" class="btn btn-outline btn-xs empty-quick-add-btn" data-add-code="${escapeHtml(candidateId)}">#${escapeHtml(candidateId)} 바로 감시 등록</button>`);
    }
    if (hasActiveFilters()) {
      btns.push('<button type="button" class="btn btn-outline btn-xs empty-reset-btn">필터 초기화</button>');
    } else if (state.status === 'watched' && !state.query) {
      btns.push('<button type="button" class="btn btn-primary btn-xs empty-open-add-btn">+ 상품 등록</button>');
    }
    return btns.length > 0 ? `<div class="empty-cta-row">${btns.join('')}</div>` : '';
  }

  function renderProductList(products) {
    if (products.length === 0) {
      const actionsHtml = buildEmptyActionButtonsHtml();
      if (actionsHtml) {
        els.productList.innerHTML = `
          <div class="list-empty-msg">
            <span>검색 또는 필터 조건에 맞는 상품이 없습니다.</span>
            ${actionsHtml}
          </div>`;
      } else {
        els.productList.innerHTML = `
          <div class="list-empty-msg">
            <span>조건에 맞는 상품이 없습니다.<br />첫 수집이 실행되면 가격 이력이 자동으로 쌓입니다.</span>
          </div>`;
      }
      return;
    }

    const q = state.query;
    const lowerQ = q.toLowerCase();

    const html = products
      .map((p) => {
        const isActive = p.product_id === state.selectedProductId;
        const isChecked = state.bulkSelectedIds.has(p.product_id);
        const badges = buildProductBadges(p);
        const displayName = p.name || `상품 #${p.product_id}`;

        let priceHtml = '';
        if (p.is_unavailable) {
          priceHtml = '<span class="price-unavailable">판매 종료</span>';
        } else {
          const origHtml = p.price > p.effective_price ? `<span class="price-orig">${formatKRW(p.price)}</span>` : '';
          priceHtml = `<span class="price-now">${formatKRW(p.effective_price)}</span>${origHtml}`;
        }

        const deltaHtml = buildProductDeltaHtml(p);

        const thumbHtml = p.image_url
          ? `<img class="product-thumb-sm" src="${escapeHtml(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.classList.add('hidden');this.nextElementSibling.classList.remove('hidden');" /><span class="thumb-fallback thumb-fallback-sm hidden" aria-hidden="true">🛍️</span>`
          : `<span class="thumb-fallback thumb-fallback-sm" aria-hidden="true">🛍️</span>`;

        let changedHtml = '';
        if (isValidTimestamp(p.last_changed_at)) {
          changedHtml = `<span class="product-item-changed" title="최근 가격·상태 변동 일시 (KST)">변동 ${formatKSTDateTime(p.last_changed_at, true)}</span>`;
        } else if (state.sort === 'updated_at') {
          changedHtml = '<span class="product-item-changed">변동 이력 없음</span>';
        }

        const gapInfo = formatLowestGap(p);
        const showGap = gapInfo && (state.sort === 'lowest_gap' || p.discount_rate > 0);
        const codeMatched = Boolean(q) && (p.product_id.toLowerCase().includes(lowerQ) || /^\d+$/.test(q));
        const codeHtml = codeMatched
          ? `<span class="product-item-code">#${highlightMatch(p.product_id, q)}</span>`
          : '';
        const gapHtml = showGap
          ? `<span class="product-item-gap" title="역대 최저가(${formatKRW(p.lowest_price)}) 대비 차이">최저가 ${gapInfo.text}</span>`
          : '';
        const tagsHtml = buildProductTagPillsHtml(p);

        const metaLineHtml = codeHtml || gapHtml || tagsHtml
          ? `<div class="product-item-meta-line">${codeHtml}${tagsHtml ? `<div class="table-product-badges">${tagsHtml}</div>` : ''}${gapHtml}</div>`
          : '';

        const badgesHtml = badges.length > 0
          ? `<div class="product-item-badges">${badges.join('')}</div>`
          : '';
        const deltaRowHtml = deltaHtml || changedHtml
          ? `<div class="product-item-delta">${deltaHtml}${changedHtml}</div>`
          : '';

        const checkboxHtml = state.bulkMode
          ? `<input type="checkbox" class="product-item-check" data-bulk-id="${escapeHtml(p.product_id)}" ${isChecked ? 'checked' : ''} aria-label="${escapeHtml(displayName)} 선택" />`
          : '';

        const peekBtnHtml = state.bulkMode
          ? `<button type="button" class="btn-inline product-detail-peek-btn" data-peek-id="${escapeHtml(p.product_id)}" title="상세 차트 보기">상세</button>`
          : '';

        const isPinned = state.pinnedIds.has(p.product_id);
        const inCompare = state.compareTrayIds.includes(p.product_id);
        const pinBtnHtml = `<button type="button" class="btn-pin-sm ${isPinned ? 'active' : ''}" data-pin-id="${escapeHtml(p.product_id)}" aria-pressed="${isPinned}" aria-label="${escapeHtml(displayName)} 즐겨찾기 ${isPinned ? '해제' : '고정'}" title="${isPinned ? '즐겨찾기 해제' : '즐겨찾기 고정'}">${isPinned ? '★' : '☆'}</button>`;
        const compareBtnHtml = !state.bulkMode
          ? `<button type="button" class="btn-inline table-compare-btn ${inCompare ? 'active' : ''}" data-compare-id="${escapeHtml(p.product_id)}" aria-pressed="${inCompare}" title="${inCompare ? '비교함에서 빼기' : '비교함에 담기'}">${inCompare ? '✓비교' : '+비교'}</button>`
          : '';

        return `
          <div role="listitem" tabindex="0" class="product-item ${isActive ? 'active' : ''}" data-product-id="${escapeHtml(p.product_id)}" aria-current="${isActive ? 'true' : 'false'}">
            ${checkboxHtml}
            ${thumbHtml}
            <div class="product-item-body">
              <div class="product-item-top">
                <span class="product-item-name" title="${escapeHtml(displayName)}">${highlightMatch(displayName, q)}</span>
                ${pinBtnHtml}
                ${compareBtnHtml}
                ${peekBtnHtml}
              </div>
              <div class="product-item-bottom">
                <div class="price-group">${priceHtml}</div>
                ${badgesHtml}
              </div>
              ${metaLineHtml}
              ${deltaRowHtml}
            </div>
          </div>`;
      })
      .join('');

    els.productList.innerHTML = html;
  }

  function renderProductsTable(products) {
    if (!els.productsTableHead || !els.productsTableTbody) return;
    if (els.productsTable) {
      els.productsTable.classList.toggle('is-bulk-active', state.bulkMode);
    }

    const sortCol = (key, label, isNum = false, extraThClass = '') => {
      let active = false;
      let arrow = '';
      let ariaSort = 'none';
      if (state.clientSort.key) {
        active = state.clientSort.key === key;
        if (active) {
          arrow = state.clientSort.dir === 'asc' ? '▲' : '▼';
          ariaSort = state.clientSort.dir === 'asc' ? 'ascending' : 'descending';
        }
      } else {
        active = state.sort === key;
        if (key === 'price') {
          active = state.sort === 'price_asc' || state.sort === 'price_desc';
          if (state.sort === 'price_asc') {
            arrow = '▲';
            ariaSort = 'ascending';
          } else if (state.sort === 'price_desc') {
            arrow = '▼';
            ariaSort = 'descending';
          }
        } else if (active) {
          const isAsc = key === 'name' || key === 'lowest_gap';
          arrow = isAsc ? '▲' : '▼';
          ariaSort = isAsc ? 'ascending' : 'descending';
        }
      }
      const cls = [isNum ? 'num' : '', extraThClass].filter(Boolean).join(' ');
      return `<th class="${cls}" aria-sort="${ariaSort}"><button type="button" class="table-sort-btn ${active ? 'active' : ''}" data-table-sort="${key}">${label}${arrow ? ` <span aria-hidden="true">${arrow}</span>` : ''}</button></th>`;
    };

    const checkHeader = state.bulkMode
      ? '<th class="col-check col-sticky-check"><input type="checkbox" id="table-select-all" aria-label="표 전체 선택" /></th>'
      : '';
    els.productsTableHead.innerHTML = `
      <tr>
        ${checkHeader}
        ${sortCol('name', '상품', false, 'col-sticky-product')}
        <th>상품코드</th>
        ${sortCol('price', '실구매가', true)}
        ${sortCol('orig_price', '정가', true)}
        ${sortCol('discount_rate', '할인율', true)}
        ${sortCol('price_drop', '직전 대비', true)}
        ${sortCol('lowest_price', '역대 최저가', true)}
        ${sortCol('lowest_gap', '최저가 격차', true)}
        ${sortCol('target_price', '목표가', true)}
        ${sortCol('updated_at', '최근 변동')}
        <th class="col-sticky-actions">바로가기</th>
      </tr>`;

    const colSpan = state.bulkMode ? 12 : 11;
    if (products.length === 0) {
      const actionsHtml = buildEmptyActionButtonsHtml();
      els.productsTableTbody.innerHTML = `
        <tr>
          <td colspan="${colSpan}" class="list-empty-msg">
            <div class="table-empty-inner">
              <span>${hasActiveFilters() ? '검색 또는 필터 조건에 맞는 상품이 없습니다.' : '조건에 맞는 상품이 없습니다.'}</span>
              ${actionsHtml}
            </div>
          </td>
        </tr>`;
      return;
    }

    const q = state.query;
    els.productsTableTbody.innerHTML = products
      .map((p) => {
        const isActive = p.product_id === state.selectedProductId;
        const isChecked = state.bulkSelectedIds.has(p.product_id);
        const displayName = p.name || `상품 #${p.product_id}`;
        const badges = buildProductBadges(p);
        const tagPillsHtml = buildProductTagPillsHtml(p);
        const deltaHtml = buildProductDeltaHtml(p) || '<span class="delta-flat">-</span>';
        const gapInfo = formatLowestGap(p);
        let gapCell = '<span class="delta-flat">-</span>';
        if (!p.is_unavailable && p.is_lowest_now) {
          gapCell = '<span class="badge badge-lowest">최저가</span>';
        } else if (gapInfo) {
          gapCell = `<span class="product-item-gap">${gapInfo.text}</span>`;
        }

        const thumbHtml = p.image_url
          ? `<img class="product-thumb-sm" src="${escapeHtml(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.classList.add('hidden');this.nextElementSibling.classList.remove('hidden');" /><span class="thumb-fallback thumb-fallback-sm hidden" aria-hidden="true">🛍️</span>`
          : `<span class="thumb-fallback thumb-fallback-sm" aria-hidden="true">🛍️</span>`;

        const checkCell = state.bulkMode
          ? `<td class="col-check col-sticky-check"><input type="checkbox" class="product-item-check" data-bulk-id="${escapeHtml(p.product_id)}" ${isChecked ? 'checked' : ''} aria-label="${escapeHtml(displayName)} 선택" /></td>`
          : '';

        const linkHtml = p.url
          ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer" class="btn-inline table-ext-link" title="마켓컬리에서 보기">컬리 ↗</a>`
          : '';

        let watchBtnHtml = '';
        if (p.is_watched) {
          watchBtnHtml = `<button type="button" class="btn-inline btn-inline-warn table-toggle-watch-btn" data-toggle-id="${escapeHtml(p.product_id)}" data-next-enabled="false" title="이 상품의 가격 감시를 중지합니다">중지</button>`;
        } else if (p.in_watch_list) {
          watchBtnHtml = `<button type="button" class="btn-inline btn-inline-emerald table-toggle-watch-btn" data-toggle-id="${escapeHtml(p.product_id)}" data-next-enabled="true" title="이 상품의 가격 감시를 재개합니다">재개</button>`;
        } else {
          watchBtnHtml = `<button type="button" class="btn-inline btn-inline-brand table-readd-watch-btn" data-readd-id="${escapeHtml(p.product_id)}" title="감시 목록에 다시 등록합니다">재등록</button>`;
        }

        const tableCompareBtnHtml = !state.bulkMode
          ? `<button type="button" class="btn-inline table-compare-btn ${state.compareTrayIds.includes(p.product_id) ? 'active' : ''}" data-compare-id="${escapeHtml(p.product_id)}" data-compare-compact="true" aria-pressed="${state.compareTrayIds.includes(p.product_id)}" title="비교함에 담기/빼기">비교</button>`
          : '';

        return `
          <tr tabindex="0" class="${isActive ? 'active' : ''}" data-product-id="${escapeHtml(p.product_id)}">
            ${checkCell}
            <td class="col-sticky-product">
              <div class="table-product-cell">
                ${thumbHtml}
                <div class="table-product-meta">
                  <span class="table-product-name" title="${escapeHtml(displayName)}">${highlightMatch(displayName, q)}</span>
                  ${(badges.length > 0 || tagPillsHtml) ? `<div class="table-product-badges">${badges.join('')}${tagPillsHtml}</div>` : ''}
                </div>
              </div>
            </td>
            <td>
              <button type="button" class="table-code-copy-btn" data-copy-code="${escapeHtml(p.product_id)}" title="클릭하여 상품코드 복사">
                <span>${highlightMatch(p.product_id, q)}</span>
                <span class="copy-hint" aria-hidden="true">⎘</span>
              </button>
            </td>
            <td class="num"><strong>${p.is_unavailable ? '판매 종료' : formatKRW(p.effective_price)}</strong></td>
            <td class="num">${p.is_unavailable ? '-' : formatKRW(p.price)}</td>
            <td class="num">${p.is_unavailable ? '-' : (p.discount_rate > 0 ? `${p.discount_rate}%` : '-')}</td>
            <td class="num">${p.is_unavailable ? '<span class="delta-flat">-</span>' : deltaHtml}</td>
            <td class="num">${formatKRW(p.lowest_price)}</td>
            <td class="num">${gapCell}</td>
            <td class="num">${p.target_price > 0 ? `<span class="${isTargetReached(p) ? 'target-reached-text' : ''}">${formatKRW(p.target_price)}</span>` : '<span class="delta-flat">-</span>'}</td>
            <td class="tabular-nums">${isValidTimestamp(p.last_changed_at) ? formatKSTDateTime(p.last_changed_at, true) : '-'}</td>
            <td class="col-sticky-actions">
              <div class="table-actions-cell">
                <button type="button" class="btn-pin-sm ${state.pinnedIds.has(p.product_id) ? 'active' : ''}" data-pin-id="${escapeHtml(p.product_id)}" aria-pressed="${state.pinnedIds.has(p.product_id)}" aria-label="${escapeHtml(displayName)} 즐겨찾기 ${state.pinnedIds.has(p.product_id) ? '해제' : '고정'}" title="${state.pinnedIds.has(p.product_id) ? '즐겨찾기 해제' : '즐겨찾기 고정'}">${state.pinnedIds.has(p.product_id) ? '★' : '☆'}</button>
                <button type="button" class="btn-inline table-open-detail-btn" data-peek-id="${escapeHtml(p.product_id)}">상세</button>
                ${tableCompareBtnHtml}
                <button type="button" class="btn-inline table-refresh-btn" data-refresh-id="${escapeHtml(p.product_id)}" title="이 상품의 현재 가격을 실시간 조회해 반영합니다">갱신</button>
                <span class="table-actions-divider" aria-hidden="true"></span>
                ${watchBtnHtml}
                ${linkHtml}
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  function renderDiffFeed(products) {
    if (!els.productFeedWrap) return;
    if (products.length === 0) {
      const actionsHtml = buildEmptyActionButtonsHtml();
      els.productFeedWrap.innerHTML = `
        <div class="list-empty-msg">
          <span>${hasActiveFilters() ? '검색 또는 필터 조건에 맞는 변동 항목이 없습니다.' : '표시할 가격 변동 이력이 없습니다.'}</span>
          ${actionsHtml}
        </div>`;
      return;
    }

    const ordered = getDisplayOrderedProducts();

    const todayKey = formatKSTDate(new Date().toISOString());
    const yesterdayKey = formatKSTDate(new Date(Date.now() - DAY_MS).toISOString());
    const groups = new Map();
    for (const p of ordered) {
      const dateKey = isValidTimestamp(p.last_changed_at) ? formatKSTDate(p.last_changed_at) : 'none';
      if (!groups.has(dateKey)) groups.set(dateKey, []);
      groups.get(dateKey).push(p);
    }

    const q = state.query;
    const html = Array.from(groups.entries())
      .map(([dateKey, items]) => {
        let headerLabel = '변동 이력 없음';
        if (dateKey === todayKey) headerLabel = `오늘 (${dateKey})`;
        else if (dateKey === yesterdayKey) headerLabel = `어제 (${dateKey})`;
        else if (dateKey !== 'none') headerLabel = dateKey;

        const cardsHtml = items
          .map((p) => {
            const isActive = p.product_id === state.selectedProductId;
            const isChecked = state.bulkSelectedIds.has(p.product_id);
            const displayName = p.name || `상품 #${p.product_id}`;
            const badges = buildProductBadges(p);
            const tagPillsHtml = buildProductTagPillsHtml(p);
            const thumbHtml = p.image_url
              ? `<img class="product-thumb-sm" src="${escapeHtml(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.classList.add('hidden');this.nextElementSibling.classList.remove('hidden');" /><span class="thumb-fallback thumb-fallback-sm hidden" aria-hidden="true">🛍️</span>`
              : `<span class="thumb-fallback thumb-fallback-sm" aria-hidden="true">🛍️</span>`;

            let diffPricesHtml = '';
            let diffBadgeHtml = '';
            if (p.is_unavailable) {
              diffPricesHtml = p.price > 0
                ? `<span class="feed-prev-price">${formatKRW(p.price)}</span><span class="feed-arrow">→</span><span class="price-unavailable">판매 종료</span>`
                : `<span class="price-unavailable">판매 종료</span>`;
              diffBadgeHtml = '<span class="badge badge-muted">구매 불가</span>';
            } else if (p.prev_effective_price != null && p.prev_effective_price > 0 && p.price_change !== 0) {
              const pct = ((p.price_change / p.prev_effective_price) * 100).toFixed(1);
              diffPricesHtml = `<span class="feed-prev-price">${formatKRW(p.prev_effective_price)}</span><span class="feed-arrow">→</span><span class="feed-next-price">${formatKRW(p.effective_price)}</span>`;
              diffBadgeHtml = p.price_change < 0
                ? `<span class="delta-down">▼ ${krwFmt.format(Math.abs(p.price_change))}원 (${pct}%)</span>`
                : `<span class="delta-up">▲ ${krwFmt.format(p.price_change)}원 (+${pct}%)</span>`;
            } else {
              diffPricesHtml = `<span class="feed-next-price">${formatKRW(p.effective_price)}</span>`;
              diffBadgeHtml = '<span class="delta-flat">직전 대비 변동 없음</span>';
            }

            const checkboxHtml = state.bulkMode
              ? `<input type="checkbox" class="product-item-check" data-bulk-id="${escapeHtml(p.product_id)}" ${isChecked ? 'checked' : ''} aria-label="${escapeHtml(displayName)} 선택" />`
              : '';

            let watchBtnHtml = '';
            if (p.is_watched) {
              watchBtnHtml = `<button type="button" class="btn-inline btn-inline-warn table-toggle-watch-btn" data-toggle-id="${escapeHtml(p.product_id)}" data-next-enabled="false">중지</button>`;
            } else if (p.in_watch_list) {
              watchBtnHtml = `<button type="button" class="btn-inline btn-inline-emerald table-toggle-watch-btn" data-toggle-id="${escapeHtml(p.product_id)}" data-next-enabled="true">재개</button>`;
            } else {
              watchBtnHtml = `<button type="button" class="btn-inline btn-inline-brand table-readd-watch-btn" data-readd-id="${escapeHtml(p.product_id)}">재등록</button>`;
            }

            const linkHtml = p.url
              ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer" class="btn-inline table-ext-link">컬리 ↗</a>`
              : '';

            const timeLabel = isValidTimestamp(p.last_changed_at) ? formatKSTDateTime(p.last_changed_at, true) : '변동 이력 없음';

            const feedCompareBtnHtml = !state.bulkMode
              ? `<button type="button" class="btn-inline table-compare-btn ${state.compareTrayIds.includes(p.product_id) ? 'active' : ''}" data-compare-id="${escapeHtml(p.product_id)}" data-compare-compact="true" aria-pressed="${state.compareTrayIds.includes(p.product_id)}">비교</button>`
              : '';

            return `
              <article tabindex="0" class="feed-card ${isActive ? 'active' : ''}" data-product-id="${escapeHtml(p.product_id)}">
                <div class="feed-card-top">
                  ${checkboxHtml}
                  ${thumbHtml}
                  <div class="feed-card-meta">
                    <span class="feed-card-name" title="${escapeHtml(displayName)}">${highlightMatch(displayName, q)}</span>
                    <span class="feed-card-time">#${escapeHtml(p.product_id)} · ${timeLabel}</span>
                  </div>
                  <button type="button" class="btn-pin-sm ${state.pinnedIds.has(p.product_id) ? 'active' : ''}" data-pin-id="${escapeHtml(p.product_id)}" aria-pressed="${state.pinnedIds.has(p.product_id)}" aria-label="${escapeHtml(displayName)} 즐겨찾기 ${state.pinnedIds.has(p.product_id) ? '해제' : '고정'}" title="${state.pinnedIds.has(p.product_id) ? '즐겨찾기 해제' : '즐겨찾기 고정'}">${state.pinnedIds.has(p.product_id) ? '★' : '☆'}</button>
                </div>
                <div class="feed-card-diff">
                  <div class="feed-diff-prices">${diffPricesHtml}</div>
                  ${diffBadgeHtml}
                </div>
                <div class="feed-card-footer">
                  <div class="table-product-badges">${badges.join('')}${tagPillsHtml}</div>
                  <div class="feed-card-actions">
                    <button type="button" class="btn-inline table-open-detail-btn" data-peek-id="${escapeHtml(p.product_id)}">상세</button>
                    ${feedCompareBtnHtml}
                    <button type="button" class="btn-inline table-refresh-btn" data-refresh-id="${escapeHtml(p.product_id)}">갱신</button>
                    ${watchBtnHtml}
                    ${linkHtml}
                  </div>
                </div>
              </article>`;
          })
          .join('');

        return `
          <section class="feed-day-group">
            <div class="feed-day-header">
              <span>${escapeHtml(headerLabel)}</span>
              <span>${krwFmt.format(items.length)}건</span>
            </div>
            <div class="feed-card-grid">${cardsHtml}</div>
          </section>`;
      })
      .join('');

    els.productFeedWrap.innerHTML = html;
  }

  function updateBulkBar() {
    if (!els.bulkActionBar) return;
    els.bulkModeBtn.classList.toggle('active', state.bulkMode);
    els.bulkModeBtn.setAttribute('aria-pressed', state.bulkMode ? 'true' : 'false');
    els.bulkActionBar.classList.toggle('hidden', !state.bulkMode);
    document.body.classList.toggle('has-bulk-bar', state.bulkMode);
    if (els.sidebarPanel) {
      els.sidebarPanel.classList.toggle('is-bulk-open', state.bulkMode);
    }
    if (els.compareTray) {
      els.compareTray.classList.toggle('is-hidden-by-bulk', state.bulkMode);
      syncCompareTrayBodyClass();
    }
    if (state.scrollTopBtnUpdater) state.scrollTopBtnUpdater();

    if (!state.bulkMode) {
      setSidebarControlsLocked(false);
      if (els.refreshBtn) els.refreshBtn.disabled = state.isRefreshing || state.isCollecting;
      if (els.runCollectBtn) els.runCollectBtn.disabled = state.isCollecting;
      return;
    }

    const visible = getVisibleProducts();
    const total = visible.length;
    const selectedItems = getSelectedProductsForBulk();
    const selectedCount = state.bulkSelectedIds.size;
    const visibleSelectedCount = visible.filter((p) => state.bulkSelectedIds.has(p.product_id)).length;
    const hiddenSelectedCount = Math.max(0, selectedCount - visibleSelectedCount);

    els.bulkSelectedCount.textContent = krwFmt.format(selectedCount);
    if (els.bulkHiddenNote) {
      els.bulkHiddenNote.textContent = hiddenSelectedCount > 0 ? `(다른 목록 ${hiddenSelectedCount}건 포함)` : '';
      els.bulkHiddenNote.classList.toggle('hidden', hiddenSelectedCount === 0);
    }
    if (els.bulkViewSelectedBtn) {
      const showViewSelected = selectedCount > 0 || state.bulkOnly;
      els.bulkViewSelectedBtn.classList.toggle('hidden', !showViewSelected);
      els.bulkViewSelectedBtn.classList.toggle('active', state.bulkOnly);
      els.bulkViewSelectedBtn.setAttribute('aria-pressed', state.bulkOnly ? 'true' : 'false');
      els.bulkViewSelectedBtn.disabled = state.isBulkProcessing;
    }
    if (els.bulkClearBtn) {
      els.bulkClearBtn.classList.toggle('hidden', selectedCount === 0);
      els.bulkClearBtn.disabled = state.isBulkProcessing;
    }

    els.bulkSelectAll.disabled = state.isBulkProcessing;
    els.bulkCancelBtn.disabled = state.isBulkProcessing;
    els.bulkSelectAll.checked = total > 0 && visibleSelectedCount === total;
    els.bulkSelectAll.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < total;

    const tableSelectAll = document.getElementById('table-select-all');
    if (tableSelectAll) {
      tableSelectAll.disabled = state.isBulkProcessing;
      tableSelectAll.checked = total > 0 && visibleSelectedCount === total;
      tableSelectAll.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < total;
    }

    setSidebarControlsLocked(state.isBulkProcessing);
    if (els.refreshBtn) els.refreshBtn.disabled = state.isBulkProcessing || state.isRefreshing;
    if (els.runCollectBtn) els.runCollectBtn.disabled = state.isBulkProcessing || state.isCollecting;

    const pauseCount = selectedItems.filter((p) => p.is_watched).length;
    const resumeCount = selectedItems.filter((p) => !p.is_watched).length;
    const removeCount = selectedItems.length;

    els.bulkPauseBtn.classList.toggle('hidden', state.status === 'unwatched' && pauseCount === 0);
    els.bulkResumeBtn.classList.toggle('hidden', state.status === 'watched' && resumeCount === 0);
    els.bulkPauseBtn.disabled = state.isBulkProcessing || pauseCount === 0;
    els.bulkResumeBtn.disabled = state.isBulkProcessing || resumeCount === 0;
    els.bulkRemoveBtn.disabled = state.isBulkProcessing || removeCount === 0;
    if (els.bulkCompareBtn) {
      const canCompare = !state.isBulkProcessing && removeCount >= 2 && removeCount <= 4;
      els.bulkCompareBtn.disabled = !canCompare;
      if (!state.isBulkProcessing) {
        els.bulkCompareBtn.textContent = canCompare ? `비교 (${removeCount})` : '비교 (2~4)';
      }
    }
    if (els.bulkPrefsBtn) {
      els.bulkPrefsBtn.disabled = state.isBulkProcessing || removeCount === 0;
      if (!state.isBulkProcessing) {
        els.bulkPrefsBtn.textContent = removeCount > 0 ? `태그·목표가 (${removeCount})` : '태그·목표가';
      }
    }
    if (els.bulkRefreshBtn) {
      const canRefresh = !state.isBulkProcessing && removeCount >= 1 && removeCount <= MAX_BULK_REFRESH;
      els.bulkRefreshBtn.disabled = !canRefresh;
      els.bulkRefreshBtn.title = removeCount > MAX_BULK_REFRESH
        ? `한 번에 최대 ${MAX_BULK_REFRESH}건까지만 실시간 갱신할 수 있습니다.`
        : '선택한 상품을 즉시 스크래핑하여 DB에 반영합니다 (최대 20건)';
      if (!state.isBulkProcessing) {
        els.bulkRefreshBtn.textContent = removeCount > 0
          ? (removeCount > MAX_BULK_REFRESH ? `갱신 (최대 ${MAX_BULK_REFRESH})` : `실시간 갱신 (${removeCount})`)
          : '실시간 갱신';
      }
    }
    if (els.bulkExportBtn) {
      els.bulkExportBtn.disabled = state.isBulkProcessing || removeCount === 0;
      if (!state.isBulkProcessing) {
        els.bulkExportBtn.textContent = removeCount > 0 ? `CSV (${removeCount})` : 'CSV';
      }
    }

    if (!state.isBulkProcessing) {
      els.bulkPauseBtn.textContent = pauseCount > 0 ? `감시 중지 (${pauseCount})` : '감시 중지';
      els.bulkResumeBtn.textContent = resumeCount > 0 ? `감시 재개 (${resumeCount})` : '감시 재개';
      els.bulkRemoveBtn.textContent = removeCount > 0 ? `제거 (${removeCount})` : '제거';
    }
  }

  function highlightSelectedItem() {
    els.productList.querySelectorAll('.product-item').forEach((node) => {
      const matched = node.dataset.productId === state.selectedProductId;
      node.classList.toggle('active', matched);
      node.setAttribute('aria-current', matched ? 'true' : 'false');
    });
    if (els.productsTableTbody) {
      els.productsTableTbody.querySelectorAll('tr[data-product-id]').forEach((row) => {
        row.classList.toggle('active', row.dataset.productId === state.selectedProductId);
      });
    }
    if (els.productFeedWrap) {
      els.productFeedWrap.querySelectorAll('.feed-card[data-product-id]').forEach((card) => {
        card.classList.toggle('active', card.dataset.productId === state.selectedProductId);
      });
    }
  }

  function renderDetailPrefs(p, options = {}) {
    if (!p) return;
    const preserveForms = Boolean(options.preserveEditingForms);
    const isTargetOpen = preserveForms && els.targetPriceForm && !els.targetPriceForm.classList.contains('hidden');
    const isTagOpen = preserveForms && els.addTagForm && !els.addTagForm.classList.contains('hidden');
    if (!isTargetOpen) {
      if (els.targetPriceForm) els.targetPriceForm.classList.add('hidden');
      if (els.editTargetPriceBtn) els.editTargetPriceBtn.classList.remove('hidden');
    }
    if (!isTagOpen) {
      if (els.addTagForm) els.addTagForm.classList.add('hidden');
      if (els.addTagBtn) els.addTagBtn.classList.remove('hidden');
    }

    if (els.detailTargetLabel && els.editTargetPriceBtn) {
      if (p.target_price > 0) {
        els.detailTargetLabel.textContent = `목표가: ${formatKRW(p.target_price)}`;
        els.editTargetPriceBtn.classList.add('has-target');
      } else {
        els.detailTargetLabel.textContent = '+ 목표가 설정';
        els.editTargetPriceBtn.classList.remove('has-target');
      }
    }
    if (els.clearTargetPriceBtn) {
      els.clearTargetPriceBtn.classList.toggle('hidden', !(p.target_price > 0));
    }
    if (els.detailTargetReachedBadge) {
      els.detailTargetReachedBadge.classList.toggle('hidden', !isTargetReached(p));
    }

    if (els.detailTagsList) {
      const tags = Array.isArray(p.tags) ? p.tags : [];
      els.detailTagsList.innerHTML = tags
        .map((tag) => `
          <span class="detail-tag-chip">
            <button type="button" class="detail-tag-label" data-filter-tag="${escapeHtml(tag)}" title="#${escapeHtml(tag)} 태그 상품만 모아보기">#${escapeHtml(tag)}</button>
            <button type="button" class="detail-tag-remove" data-remove-tag="${escapeHtml(tag)}" aria-label="${escapeHtml(tag)} 태그 제거">&times;</button>
          </span>`)
        .join('');
      if (els.addTagBtn) {
        const atLimit = tags.length >= 10;
        els.addTagBtn.disabled = atLimit;
        els.addTagBtn.textContent = atLimit ? '태그 최대 10개' : '+ 태그';
        els.addTagBtn.title = atLimit ? '태그는 상품당 최대 10개까지 등록할 수 있습니다' : '상품 분류용 태그를 추가합니다';
      }
    }
    if (els.detailCompareBtn) {
      const inTray = state.compareTrayIds.includes(p.product_id);
      els.detailCompareBtn.textContent = inTray ? '✓ 비교함' : '+ 비교함';
      els.detailCompareBtn.classList.toggle('active', inTray);
      els.detailCompareBtn.setAttribute('aria-pressed', inTray ? 'true' : 'false');
    }
  }

  function renderDetail(data, options = {}) {
    if (!data || !data.product) return;

    const p = data.product;
    const stats = data.period_stats || {};

    els.detailEmpty.classList.add('hidden');
    els.detailError.classList.add('hidden');
    els.detailContent.classList.remove('hidden');

    const badges = [];
    if (p.is_unavailable) {
      const days = getUnavailableDays(p);
      if (days != null) {
        const cls = days >= 30 ? 'badge-amber' : 'badge-muted';
        const dayText = days === 0 ? '오늘' : `${days}일째`;
        badges.push(`<span class="badge ${cls}" title="판매 종료 경과일">판매 종료 · ${dayText}</span>`);
      } else {
        badges.push('<span class="badge badge-muted">판매 종료</span>');
      }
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
    renderDetailPinState();
    renderDetailPrefs(p, options);
    els.detailCode.textContent = p.product_id;
    els.detailChanged.textContent = isValidTimestamp(p.last_changed_at) ? formatKSTDateTime(p.last_changed_at) : '변동 이력 없음';
    els.detailChecked.textContent = isValidTimestamp(p.last_checked_at) ? formatKSTDateTime(p.last_checked_at) : '수집 대기 중';

    applyThumbElement(els.detailThumbImg, els.detailThumbFallback, p.image_url, p.name);
    if (p.url) {
      els.detailThumbLink.href = p.url;
      els.detailUrl.href = p.url;
      els.detailUrl.classList.remove('hidden');
      els.copyUrlBtn.classList.remove('hidden');
    } else {
      els.detailThumbLink.removeAttribute('href');
      els.detailUrl.classList.add('hidden');
      els.copyUrlBtn.classList.add('hidden');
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

    if (!p.is_unavailable && p.lowest_price > 0 && p.effective_price > 0) {
      if (p.effective_price <= p.lowest_price) {
        els.metricLowestGap.textContent = '최저가 일치';
        els.metricLowestGap.className = 'badge badge-lowest';
      } else {
        const diff = p.effective_price - p.lowest_price;
        const pct = ((diff / p.lowest_price) * 100).toFixed(1);
        els.metricLowestGap.textContent = `+${krwFmt.format(diff)}원 (+${pct}%)`;
        els.metricLowestGap.className = 'badge badge-amber';
      }
      els.metricLowestGap.classList.remove('hidden');
    } else {
      els.metricLowestGap.classList.add('hidden');
    }

    els.metricPeriodMax.textContent = formatKRW(stats.max_price);
    const periodMinStr = stats.min_price > 0 ? `기간 최저: ${formatKRW(stats.min_price)}` : '유효 가격 없음';
    const highestAllStr = p.highest_price > 0 ? ` · 역대 최고: ${formatKRW(p.highest_price)}` : '';
    els.metricPeriodMin.textContent = `${periodMinStr}${highestAllStr}`;
    if (p.highest_price_at) {
      els.metricPeriodMin.title = `역대 최고가 달성일: ${formatKSTDate(p.highest_price_at)}`;
    } else {
      els.metricPeriodMin.removeAttribute('title');
    }

    els.metricPeriodAvg.textContent = formatKRW(stats.avg_price);
    els.metricChangeCount.textContent = `선택 기간 변동 ${krwFmt.format(stats.change_count || 0)}회`;

    const insights = computePeriodInsights(data, state.range);
    if (els.pricePositionCard) {
      const hasGauge = Boolean(
        !p.is_unavailable && p.lowest_price > 0 && p.highest_price > p.lowest_price && p.effective_price > 0
      );
      if (els.pricePositionGaugeWrap) {
        els.pricePositionGaugeWrap.classList.toggle('hidden', !hasGauge);
      }
      if (hasGauge) {
        const span = p.highest_price - p.lowest_price;
        const pct = Math.max(0, Math.min(100, Math.round(((p.effective_price - p.lowest_price) / span) * 100)));
        if (els.pricePositionFill) els.pricePositionFill.style.width = `${pct}%`;
        if (els.pricePositionThumb) els.pricePositionThumb.style.left = `${pct}%`;
        if (els.pricePositionMin) els.pricePositionMin.textContent = `역대 최저 ${formatKRW(p.lowest_price)}`;
        if (els.pricePositionMax) els.pricePositionMax.textContent = `역대 최고 ${formatKRW(p.highest_price)}`;
        if (els.pricePositionSummary) {
          const posLabel = pct <= 15 ? '최저가 구간' : pct <= 40 ? '낮은 구간' : pct <= 70 ? '중간 구간' : '높은 구간';
          els.pricePositionSummary.textContent = `현재가 위치 ${pct}% (${posLabel})`;
        }
        if (els.pricePositionTargetMarker) {
          if (p.target_price > 0 && p.target_price >= p.lowest_price && p.target_price <= p.highest_price) {
            const targetPct = Math.max(0, Math.min(100, Math.round(((p.target_price - p.lowest_price) / span) * 100)));
            els.pricePositionTargetMarker.style.left = `${targetPct}%`;
            els.pricePositionTargetMarker.title = `목표 구매가 ${formatKRW(p.target_price)}`;
            els.pricePositionTargetMarker.classList.remove('hidden');
          } else {
            els.pricePositionTargetMarker.classList.add('hidden');
          }
        }
      }

      const insightPills = [];
      if (insights.validMs > 0) {
        if (insights.salePct > 0) {
          insightPills.push(`<span class="price-insight-pill is-brand">할인 비중 <strong>${insights.salePct}%</strong></span>`);
          if (insights.maxDiscountRate > 0) {
            insightPills.push(`<span class="price-insight-pill">기간 최대 <strong>-${insights.maxDiscountRate}%</strong></span>`);
          }
          if (insights.avgSaleGapDays > 0) {
            insightPills.push(`<span class="price-insight-pill">할인 주기 <strong>평균 ${insights.avgSaleGapDays}일</strong></span>`);
          } else if (insights.daysSinceLastSale != null && (p.discount_rate || 0) === 0) {
            const elapsedText = insights.daysSinceLastSale === 0 ? '오늘' : `${insights.daysSinceLastSale}일 전`;
            insightPills.push(`<span class="price-insight-pill">마지막 할인 <strong>${elapsedText}</strong></span>`);
          }
        } else {
          insightPills.push('<span class="price-insight-pill">기간 내 할인 이력 없음</span>');
        }
      }
      if (!p.is_unavailable && p.target_price > 0 && p.effective_price > 0) {
        const targetDiff = p.effective_price - p.target_price;
        if (targetDiff <= 0) {
          const underStr = targetDiff < 0 ? ` (${formatKRW(Math.abs(targetDiff))} 여유)` : '';
          insightPills.push(`<span class="price-insight-pill is-emerald">◎ 목표가 도달<strong>${underStr}</strong></span>`);
        } else {
          insightPills.push(`<span class="price-insight-pill is-blue">목표가까지 <strong>-${formatKRW(targetDiff)}</strong></span>`);
        }
      }

      if (els.priceInsightsRow) {
        els.priceInsightsRow.innerHTML = insightPills.join('');
        els.priceInsightsRow.classList.toggle('hidden', insightPills.length === 0);
      }
      els.pricePositionCard.classList.toggle('hidden', !hasGauge && insightPills.length === 0);
    }

    renderChart(data);
    renderHistoryTable(data);
  }

  function computePeriodInsights(data, range) {
    const p = data.product || {};
    const history = data.history || [];
    const baseline = data.baseline || null;
    const rangeStartMs = getRangeStartMs(range);
    const timeline = [];

    if (baseline) {
      const baseMs = new Date(baseline.recorded_at).getTime();
      timeline.push({ ...baseline, x: rangeStartMs && rangeStartMs > baseMs ? rangeStartMs : baseMs });
    }
    for (const pt of history) {
      timeline.push({ ...pt, x: new Date(pt.recorded_at).getTime() });
    }
    if (timeline.length === 0) {
      return { validMs: 0, salePct: 0, maxDiscountRate: 0, avgSaleGapDays: 0, daysSinceLastSale: null };
    }

    const lastPtMs = timeline[timeline.length - 1].x;
    const checkedMs = isValidTimestamp(p.last_checked_at) ? new Date(p.last_checked_at).getTime() : 0;
    const endMs = Math.max(Date.now(), lastPtMs, checkedMs);

    let validMs = 0;
    let saleMs = 0;
    let maxDiscountRate = 0;
    const saleStartTimes = [];
    let lastSaleEndMs = null;
    let wasOnSale = false;

    for (let i = 0; i < timeline.length; i++) {
      const cur = timeline[i];
      const nextX = i + 1 < timeline.length ? timeline[i + 1].x : endMs;
      const dur = Math.max(0, nextX - cur.x);
      if (cur.is_unavailable || cur.effective_price <= 0) {
        if (wasOnSale) lastSaleEndMs = cur.x;
        wasOnSale = false;
        continue;
      }
      validMs += dur;
      const isSale = cur.discount_rate > 0;
      if (isSale) {
        if (!wasOnSale && !cur.isAnchor) {
          saleStartTimes.push(cur.x);
        }
        saleMs += dur;
        if (cur.discount_rate > maxDiscountRate) {
          maxDiscountRate = cur.discount_rate;
        }
      } else if (wasOnSale) {
        lastSaleEndMs = cur.x;
      }
      wasOnSale = isSale;
    }

    let avgSaleGapDays = 0;
    if (saleStartTimes.length >= 2) {
      let gapSum = 0;
      for (let i = 1; i < saleStartTimes.length; i++) {
        gapSum += saleStartTimes[i] - saleStartTimes[i - 1];
      }
      avgSaleGapDays = Math.max(1, Math.round(gapSum / (saleStartTimes.length - 1) / DAY_MS));
    }
    const daysSinceLastSale = lastSaleEndMs != null ? Math.max(0, Math.floor((Date.now() - lastSaleEndMs) / DAY_MS)) : null;

    const salePct = validMs > 0 && saleMs > 0 ? Math.max(1, Math.round((saleMs / validMs) * 100)) : 0;
    return { validMs, salePct, maxDiscountRate, avgSaleGapDays, daysSinceLastSale };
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

  function updateHistoryFilterUI() {
    document.querySelectorAll('.history-filter-btn').forEach((btn) => {
      const active = btn.dataset.historyFilter === state.historyFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function highlightHistoryRow(recordedAt) {
    if (!recordedAt || !els.historyTbody) return;
    const rows = Array.from(els.historyTbody.querySelectorAll('tr[data-recorded-at]'));
    const target = rows.find((row) => row.dataset.recordedAt === recordedAt);
    if (!target) {
      const matchedPt = (state.selectedHistory?.history || []).find((pt) => pt.recorded_at === recordedAt);
      if (matchedPt && matchedPt.reason === 'heartbeat' && !state.showHeartbeat) {
        showToast('선택한 시점은 일별 기준점입니다.', 'info', {
          actionLabel: '기준점 포함하여 보기',
          onAction: () => {
            state.showHeartbeat = true;
            if (els.showHeartbeatToggle) els.showHeartbeatToggle.checked = true;
            saveShowHeartbeat();
            if (state.selectedHistory) {
              renderHistoryTable(state.selectedHistory);
              highlightHistoryRow(recordedAt);
            }
          },
        });
        return;
      }
      if (matchedPt && state.historyFilter !== 'all') {
        showToast('선택한 시점은 현재 이력 필터에서 숨겨져 있습니다.', 'info', {
          actionLabel: '전체 이력 보기',
          onAction: () => {
            state.historyFilter = 'all';
            updateHistoryFilterUI();
            if (state.selectedHistory) {
              renderHistoryTable(state.selectedHistory);
              highlightHistoryRow(recordedAt);
            }
          },
        });
        return;
      }
      showToast('선택한 기준점은 현재 이력 테이블에 표시되어 있지 않습니다.', 'info');
      return;
    }
    rows.forEach((r) => r.classList.remove('row-highlight'));
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('row-highlight');
    setTimeout(() => target.classList.remove('row-highlight'), 1800);
  }

  const unavailableBandPlugin = {
    id: 'unavailableBand',
    beforeDatasetsDraw(chart) {
      const opts = chart.options?.plugins?.unavailableBand;
      if (!opts || !Array.isArray(opts.ranges) || opts.ranges.length === 0) return;

      const { ctx, chartArea, scales } = chart;
      const xScale = scales?.x;
      if (!chartArea || !xScale) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
      ctx.clip();

      for (const band of opts.ranges) {
        const leftPx = Math.max(chartArea.left, xScale.getPixelForValue(band.start));
        const rightPx = Math.min(chartArea.right, xScale.getPixelForValue(band.end));
        const width = rightPx - leftPx;
        if (width <= 1) continue;

        ctx.fillStyle = opts.fillColor || 'rgba(148, 163, 184, 0.14)';
        ctx.fillRect(leftPx, chartArea.top, width, chartArea.bottom - chartArea.top);

        ctx.strokeStyle = opts.strokeColor || 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(leftPx, chartArea.top);
        ctx.lineTo(leftPx, chartArea.bottom);
        ctx.stroke();
        ctx.setLineDash([]);

        if (width >= 48) {
          ctx.fillStyle = opts.textColor || '#6b7280';
          ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText('판매 종료', leftPx + width / 2, chartArea.top + 8);
        }
      }

      ctx.restore();
    },
  };

  const chartEnhancementsPlugin = {
    id: 'chartEnhancements',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales, tooltip } = chart;
      const yScale = scales?.y;
      if (!chartArea || !yScale) return;

      const opts = chart.options?.plugins?.chartEnhancements || {};
      ctx.save();

      // 1. 호버 시 수직 가이드라인
      const activeEls = tooltip && typeof tooltip.getActiveElements === 'function' ? tooltip.getActiveElements() : [];
      if (activeEls && activeEls.length > 0) {
        const hoverX = activeEls[0]?.element?.x;
        if (typeof hoverX === 'number' && hoverX >= chartArea.left && hoverX <= chartArea.right) {
          ctx.strokeStyle = opts.crosshairColor || 'rgba(107, 114, 128, 0.35)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(hoverX, chartArea.top);
          ctx.lineTo(hoverX, chartArea.bottom);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // 2. 기준선(역대 최저가 · 기간 평균가 · 목표 구매가) 우측 인라인 금액 태그
      const tags = [];
      const addTag = (datasetIdx, prefix, color) => {
        if (!chart.isDatasetVisible(datasetIdx)) return;
        const ds = chart.data?.datasets?.[datasetIdx];
        const yVal = ds?.data?.[0]?.y;
        if (typeof yVal !== 'number' || yVal <= 0) return;
        const py = yScale.getPixelForValue(yVal);
        if (py < chartArea.top + 8 || py > chartArea.bottom - 8) return;
        tags.push({ text: `${prefix} ${formatKRW(yVal)}`, py, color });
      };
      addTag(2, '최저', opts.lowestColor || '#059669');
      addTag(3, '평균', opts.avgColor || '#d97706');
      addTag(4, '목표', opts.targetColor || '#2563eb');

      if (tags.length > 1) {
        tags.sort((a, b) => a.py - b.py);
        for (let i = 1; i < tags.length; i++) {
          if (tags[i].py - tags[i - 1].py < 20) {
            tags[i].py = Math.min(chartArea.bottom - 10, tags[i - 1].py + 20);
          }
        }
        for (let i = tags.length - 2; i >= 0; i--) {
          if (tags[i + 1].py - tags[i].py < 20) {
            tags[i].py = Math.max(chartArea.top + 10, tags[i + 1].py - 20);
          }
        }
      }

      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const tag of tags) {
        const textWidth = ctx.measureText(tag.text).width;
        const padX = 6;
        const boxW = textWidth + padX * 2;
        const boxH = 18;
        const boxX = chartArea.right - boxW - 4;
        const boxY = Math.max(chartArea.top + 2, Math.min(chartArea.bottom - boxH - 2, tag.py - boxH / 2));

        ctx.fillStyle = opts.tagBgColor || 'rgba(255, 255, 255, 0.9)';
        ctx.strokeStyle = tag.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(boxX, boxY, boxW, boxH, 4);
        } else {
          ctx.rect(boxX, boxY, boxW, boxH);
        }
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = tag.color;
        ctx.fillText(tag.text, boxX + boxW - padX, boxY + boxH / 2);
      }

      // 3. 드래그 줌 선택 영역 표시
      if (state.chartDragSelection) {
        const { startPx, endPx } = state.chartDragSelection;
        const leftPx = Math.max(chartArea.left, Math.min(startPx, endPx));
        const rightPx = Math.min(chartArea.right, Math.max(startPx, endPx));
        const width = rightPx - leftPx;
        if (width >= 4) {
          ctx.fillStyle = opts.zoomFillColor || 'rgba(95, 0, 128, 0.14)';
          ctx.fillRect(leftPx, chartArea.top, width, chartArea.bottom - chartArea.top);
          ctx.strokeStyle = opts.zoomStrokeColor || 'rgba(95, 0, 128, 0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(leftPx, chartArea.top);
          ctx.lineTo(leftPx, chartArea.bottom);
          ctx.moveTo(rightPx, chartArea.top);
          ctx.lineTo(rightPx, chartArea.bottom);
          ctx.stroke();
        }
      }

      ctx.restore();
    },
  };

  function buildSteppedSeriesWithGaps(points, getY) {
    const out = [];
    let prevY = null;
    let prevX = null;
    let prevPt = null;
    for (const pt of points) {
      const y = getY(pt);
      if (y == null && prevY != null && prevX != null && pt.x > prevX && prevPt) {
        out.push({ x: pt.x, y: prevY, meta: { ...prevPt, recorded_at: pt.recorded_at, isGapBoundary: true } });
      }
      out.push({ x: pt.x, y, meta: pt });
      prevY = y;
      prevX = pt.x;
      prevPt = pt;
    }
    return out;
  }

  function renderChart(data) {
    const p = data.product;
    const stats = data.period_stats || {};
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

    // 기간 최저/최고 시점 마커 선정 (변경·최초 기록 우선)
    const periodMin = stats.min_price || 0;
    const periodMax = stats.max_price || 0;
    const realPts = points.filter((pt) => !pt.isAnchor && !pt.isSyntheticEnd && !pt.is_unavailable && pt.effective_price > 0);
    const pickHighlightPoint = (targetPrice) => {
      if (targetPrice <= 0) return null;
      return (
        realPts.find((pt) => pt.effective_price === targetPrice && (pt.reason === 'change' || pt.reason === 'initial')) ||
        realPts.find((pt) => pt.effective_price === targetPrice) ||
        null
      );
    };
    if (periodMin > 0 && periodMax > periodMin) {
      const minPt = pickHighlightPoint(periodMin);
      const maxPt = pickHighlightPoint(periodMax);
      if (minPt) minPt.isPeriodMin = true;
      if (maxPt) maxPt.isPeriodMax = true;
    }

    const effectiveSeries = buildSteppedSeriesWithGaps(points, (pt) =>
      pt.is_unavailable || pt.effective_price <= 0 ? null : pt.effective_price
    );

    const originalSeries = buildSteppedSeriesWithGaps(points, (pt) =>
      pt.is_unavailable || pt.price <= 0 ? null : pt.price
    );

    const hasValidPrice = effectiveSeries.some((pt) => pt.y != null);
    if (els.chartEmptyOverlay) {
      els.chartEmptyOverlay.classList.toggle('hidden', hasValidPrice);
    }

    const xs = points.map((pt) => pt.x);
    let minX = xs.length > 0 ? Math.min(...xs) : Date.now() - 24 * 3600 * 1000;
    let maxX = xs.length > 0 ? Math.max(...xs) : Date.now();
    if (minX === maxX) {
      minX -= 12 * 3600 * 1000;
      maxX += 12 * 3600 * 1000;
    }

    const isZoomed = Boolean(state.chartZoom && state.chartZoom.max > state.chartZoom.min);
    if (isZoomed) {
      minX = state.chartZoom.min;
      maxX = state.chartZoom.max;
    }
    if (els.resetChartZoomBtn) {
      els.resetChartZoomBtn.classList.toggle('hidden', !isZoomed);
    }
    if (els.zoomHistoryFilterLabel) {
      els.zoomHistoryFilterLabel.classList.toggle('hidden', !isZoomed);
    }
    if (els.zoomHistoryFilterToggle) {
      els.zoomHistoryFilterToggle.checked = state.zoomHistoryOnly;
    }
    if (els.chartZoomBadge) {
      if (isZoomed) {
        const lastBeforeMinX = points.filter((pt) => pt.x < minX).pop();
        const inZoomPts = points.filter((pt) => !pt.is_unavailable && pt.effective_price > 0 && pt.x >= minX && pt.x <= maxX);
        if (lastBeforeMinX && !lastBeforeMinX.is_unavailable && lastBeforeMinX.effective_price > 0) {
          inZoomPts.unshift(lastBeforeMinX);
        }
        const zPrices = inZoomPts.map((pt) => pt.effective_price);
        const zSummary = zPrices.length > 0
          ? ` · 최저 ${formatKRW(Math.min(...zPrices))} / 최고 ${formatKRW(Math.max(...zPrices))}`
          : '';
        els.chartZoomBadge.textContent = `확대: ${formatKSTDateTime(new Date(minX).toISOString(), true)} ~ ${formatKSTDateTime(new Date(maxX).toISOString(), true)}${zSummary}`;
        els.chartZoomBadge.classList.remove('hidden');
      } else {
        els.chartZoomBadge.classList.add('hidden');
      }
    }
    const spanMs = maxX - minX;

    // 판매 종료 구간 계산
    const unavailableRanges = [];
    let bandStart = null;
    for (const pt of points) {
      if (pt.is_unavailable && bandStart === null) {
        bandStart = pt.x;
      } else if (!pt.is_unavailable && bandStart !== null) {
        unavailableRanges.push({ start: bandStart, end: pt.x });
        bandStart = null;
      }
    }
    if (bandStart !== null) {
      unavailableRanges.push({ start: bandStart, end: maxX });
    }

    const lowestSeries =
      p.lowest_price > 0
        ? [
            { x: minX, y: p.lowest_price },
            { x: maxX, y: p.lowest_price },
          ]
        : [];

    const avgSeries =
      stats.avg_price > 0
        ? [
            { x: minX, y: stats.avg_price },
            { x: maxX, y: stats.avg_price },
          ]
        : [];

    const targetSeries =
      p.target_price > 0
        ? [
            { x: minX, y: p.target_price },
            { x: maxX, y: p.target_price },
          ]
        : [];

    const styles = getComputedStyle(document.documentElement);
    const brandColor = styles.getPropertyValue('--brand').trim() || '#5f0080';
    const emeraldColor = styles.getPropertyValue('--emerald').trim() || '#047857';
    const redColor = styles.getPropertyValue('--red').trim() || '#dc2626';
    const amberColor = styles.getPropertyValue('--amber').trim() || '#b45309';
    const blueColor = styles.getPropertyValue('--blue').trim() || '#2563eb';
    const surfaceColor = styles.getPropertyValue('--bg-surface').trim() || '#ffffff';
    const textMuted = styles.getPropertyValue('--text-muted').trim() || '#6b7280';
    const gridColor = styles.getPropertyValue('--border-color').trim() || '#e5e7eb';
    const isDarkTheme = document.documentElement.getAttribute('data-theme') === 'dark';

    let zoomedYMin;
    let zoomedYMax;
    if (isZoomed) {
      const yVals = [];
      const showEffective = !state.hiddenDatasets.has(0);
      const showOriginal = !state.hiddenDatasets.has(1);
      const lastBeforeMinX = points.filter((pt) => pt.x < minX).pop();
      if (lastBeforeMinX && !lastBeforeMinX.is_unavailable) {
        if (showEffective && lastBeforeMinX.effective_price > 0) yVals.push(lastBeforeMinX.effective_price);
        if (showOriginal && lastBeforeMinX.price > 0) yVals.push(lastBeforeMinX.price);
      }
      for (const pt of points) {
        if (showEffective && !pt.is_unavailable && pt.effective_price > 0 && pt.x >= minX && pt.x <= maxX) {
          yVals.push(pt.effective_price);
        }
        if (showOriginal && !pt.is_unavailable && pt.price > 0 && pt.x >= minX && pt.x <= maxX) {
          yVals.push(pt.price);
        }
      }
      if (!state.hiddenDatasets.has(2) && p.lowest_price > 0) yVals.push(p.lowest_price);
      if (!state.hiddenDatasets.has(3) && stats.avg_price > 0) yVals.push(stats.avg_price);
      if (!state.hiddenDatasets.has(4) && p.target_price > 0) yVals.push(p.target_price);
      if (yVals.length > 0) {
        const rawMin = Math.min(...yVals);
        const rawMax = Math.max(...yVals);
        const pad = Math.max(100, Math.round((rawMax - rawMin) * 0.12));
        zoomedYMin = Math.max(0, rawMin - pad);
        zoomedYMax = rawMax + pad;
      }
    }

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
      plugins: [unavailableBandPlugin, chartEnhancementsPlugin],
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
            hidden: state.hiddenDatasets.has(0),
            pointRadius: (ctxArg) => {
              const raw = ctxArg.raw;
              if (!raw || !raw.meta) return 0;
              if (raw.meta.isAnchor || raw.meta.isSyntheticEnd || raw.meta.isGapBoundary) return 0;
              if (raw.meta.isPeriodMin || raw.meta.isPeriodMax) return 6.5;
              return raw.meta.reason === 'change' || raw.meta.reason === 'initial' ? 4 : 2;
            },
            pointHoverRadius: 7,
            pointBackgroundColor: (ctxArg) => {
              const meta = ctxArg.raw?.meta;
              if (meta?.isPeriodMin) return emeraldColor;
              if (meta?.isPeriodMax) return redColor;
              return brandColor;
            },
            pointBorderColor: (ctxArg) => {
              const meta = ctxArg.raw?.meta;
              if (meta?.isPeriodMin || meta?.isPeriodMax) return surfaceColor;
              return brandColor;
            },
            pointBorderWidth: (ctxArg) => {
              const meta = ctxArg.raw?.meta;
              return meta?.isPeriodMin || meta?.isPeriodMax ? 2 : 1;
            },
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
            hidden: state.hiddenDatasets.has(1),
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
            hidden: state.hiddenDatasets.has(2),
            pointRadius: 0,
            pointHoverRadius: 0,
          },
          {
            label: '기간 평균가',
            data: avgSeries,
            borderColor: amberColor,
            borderWidth: 1.5,
            borderDash: [2, 3],
            fill: false,
            hidden: state.hiddenDatasets.has(3),
            pointRadius: 0,
            pointHoverRadius: 0,
          },
          {
            label: '목표 구매가',
            data: targetSeries,
            borderColor: blueColor,
            borderWidth: 1.8,
            borderDash: [6, 4],
            fill: false,
            hidden: p.target_price <= 0 || state.hiddenDatasets.has(4),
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
        onHover: (evt, elements) => {
          const hit = elements && (elements.find((el) => el.datasetIndex === 0) || elements.find((el) => el.datasetIndex === 1));
          const meta = hit ? state.chart?.data?.datasets?.[hit.datasetIndex]?.data?.[hit.index]?.meta : null;
          const clickable = Boolean(meta && !meta.isAnchor && !meta.isSyntheticEnd && !meta.isGapBoundary && meta.recorded_at);
          if (evt?.native?.target) {
            evt.native.target.style.cursor = state.isChartDragging ? 'col-resize' : (clickable ? 'pointer' : 'crosshair');
          }
        },
        onClick: (evt, elements) => {
          if (state.chartJustDragged || (evt?.native?.detail || 0) > 1) return;
          const hit = elements && (elements.find((el) => el.datasetIndex === 0) || elements.find((el) => el.datasetIndex === 1));
          if (!hit) return;
          const raw = state.chart?.data?.datasets?.[hit.datasetIndex]?.data?.[hit.index];
          const meta = raw?.meta;
          if (meta && !meta.isAnchor && !meta.isSyntheticEnd && !meta.isGapBoundary && meta.recorded_at) {
            highlightHistoryRow(meta.recorded_at);
          }
        },
        plugins: {
          chartEnhancements: {
            lowestColor: emeraldColor,
            avgColor: amberColor,
            targetColor: blueColor,
            zoomFillColor: isDarkTheme ? 'rgba(185, 117, 245, 0.16)' : 'rgba(95, 0, 128, 0.14)',
            zoomStrokeColor: isDarkTheme ? 'rgba(185, 117, 245, 0.6)' : 'rgba(95, 0, 128, 0.55)',
            crosshairColor: isDarkTheme ? 'rgba(148, 163, 184, 0.4)' : 'rgba(107, 114, 128, 0.35)',
            tagBgColor: isDarkTheme ? 'rgba(23, 26, 35, 0.92)' : 'rgba(255, 255, 255, 0.92)',
          },
          unavailableBand: {
            ranges: unavailableRanges,
            fillColor: isDarkTheme ? 'rgba(148, 163, 184, 0.12)' : 'rgba(107, 114, 128, 0.1)',
            strokeColor: isDarkTheme ? 'rgba(148, 163, 184, 0.32)' : 'rgba(107, 114, 128, 0.28)',
            textColor: textMuted,
          },
          legend: {
            position: 'top',
            align: 'end',
            onClick: (e, legendItem, legend) => {
              Chart.defaults.plugins.legend.onClick.call(legend, e, legendItem, legend);
              const idx = legendItem.datasetIndex;
              if (legend.chart.isDatasetVisible(idx)) {
                state.hiddenDatasets.delete(idx);
              } else {
                state.hiddenDatasets.add(idx);
              }
              saveHiddenDatasets();
              if (state.chartZoom && state.selectedHistory) {
                requestAnimationFrame(() => {
                  if (state.chartZoom && state.selectedHistory) {
                    renderChart(state.selectedHistory);
                  }
                });
              }
            },
            labels: {
              color: textMuted,
              usePointStyle: true,
              boxWidth: 10,
              font: { size: 12 },
              filter: (legendItem, chartData) => {
                const ds = chartData?.datasets?.[legendItem.datasetIndex];
                return Array.isArray(ds?.data) && ds.data.length > 0;
              },
            },
          },
          tooltip: {
            padding: 12,
            borderColor: gridColor,
            borderWidth: 1,
            filter: (item) => item.datasetIndex === 0 || item.datasetIndex === 1,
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
                if (item.datasetIndex === 3) {
                  return `기간 평균가: ${formatKRW(item.parsed.y)}`;
                }
                if (item.datasetIndex === 4) {
                  return `목표 구매가: ${formatKRW(item.parsed.y)}`;
                }
                const meta = item.raw?.meta;
                if (meta && !meta.isGapBoundary && meta.is_unavailable) {
                  return `${item.dataset.label}: 판매 종료`;
                }
                if (item.datasetIndex === 0 && meta) {
                  const rateStr = meta.discount_rate > 0 ? ` (${meta.discount_rate}% 할인)` : '';
                  return `실구매가: ${formatKRW(item.parsed.y)}${rateStr}`;
                }
                return `${item.dataset.label}: ${formatKRW(item.parsed.y)}`;
              },
              afterBody: (items) => {
                const first = items.find((it) => (it.datasetIndex === 0 || it.datasetIndex === 1) && it.raw?.meta && !it.raw.meta.isGapBoundary);
                if (!first) return '';
                const meta = first.raw.meta;
                const dsData = state.chart?.data?.datasets?.[first.datasetIndex]?.data || [];
                let prevIdx = first.dataIndex - 1;
                while (prevIdx >= 0 && dsData[prevIdx]?.meta?.isGapBoundary) {
                  prevIdx--;
                }
                const prevMeta = prevIdx >= 0 ? dsData[prevIdx]?.meta : null;
                const changeInfo = describeHistoryChange(meta, prevMeta);
                const lines = [`기록 구분: ${changeInfo.text}`];
                if (meta.isPeriodMin) lines.push('★ 선택 기간 최저가 시점');
                if (meta.isPeriodMax) lines.push('▲ 선택 기간 최고가 시점');
                return lines;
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
            ...(zoomedYMin !== undefined ? { min: zoomedYMin, max: zoomedYMax } : {}),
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

    // 직전 유효 가격 대비 변동폭 및 상태 변경 계산 (오래된 순으로 계산)
    const allEnriched = [];
    let prevPrice = data.baseline && !data.baseline.is_unavailable ? data.baseline.effective_price : null;
    let prevUnavailable = data.baseline ? Boolean(data.baseline.is_unavailable) : null;
    let prevPoint = data.baseline || null;

    for (const pt of rawHistory) {
      let delta = null;
      let deltaPct = null;
      if (!pt.is_unavailable && pt.effective_price > 0 && prevPrice && prevPrice > 0) {
        delta = pt.effective_price - prevPrice;
        deltaPct = ((delta / prevPrice) * 100).toFixed(1);
      }
      const statusChanged = prevUnavailable !== null && Boolean(pt.is_unavailable) !== prevUnavailable;
      const changeMeta = describeHistoryChange(pt, prevPoint);

      if (!pt.is_unavailable && pt.effective_price > 0) {
        prevPrice = pt.effective_price;
      }
      prevUnavailable = Boolean(pt.is_unavailable);
      prevPoint = pt;

      allEnriched.push({ ...pt, delta, deltaPct, statusChanged, changeMeta });
    }

    const isZoomed = Boolean(state.chartZoom && state.chartZoom.max > state.chartZoom.min);
    const visibleBase = allEnriched.filter((pt) => {
      if (!state.showHeartbeat && pt.reason === 'heartbeat') return false;
      if (isZoomed && state.zoomHistoryOnly) {
        const ms = new Date(pt.recorded_at).getTime();
        if (ms < state.chartZoom.min || ms > state.chartZoom.max) return false;
      }
      return true;
    });
    const historyCounts = {
      all: visibleBase.length,
      down: visibleBase.filter((pt) => !pt.is_unavailable && pt.delta != null && pt.delta < 0).length,
      up: visibleBase.filter((pt) => !pt.is_unavailable && pt.delta != null && pt.delta > 0).length,
      status: visibleBase.filter((pt) => pt.is_unavailable || pt.statusChanged || pt.reason === 'initial').length,
    };
    document.querySelectorAll('[data-history-count]').forEach((node) => {
      const k = node.dataset.historyCount;
      node.textContent = krwFmt.format(historyCounts[k] ?? 0);
    });

    const filtered = visibleBase.filter((pt) => {
      if (state.historyFilter === 'down') {
        return !pt.is_unavailable && pt.delta != null && pt.delta < 0;
      }
      if (state.historyFilter === 'up') {
        return !pt.is_unavailable && pt.delta != null && pt.delta > 0;
      }
      if (state.historyFilter === 'status') {
        return pt.is_unavailable || pt.statusChanged || pt.reason === 'initial';
      }
      return true;
    });

    if (els.historyCountBadge) {
      els.historyCountBadge.textContent = `${krwFmt.format(filtered.length)}건`;
    }
    if (els.exportHistoryBtn) {
      els.exportHistoryBtn.disabled = filtered.length === 0;
    }

    if (filtered.length === 0) {
      state.lastHistoryRows = [];
      const hasHiddenHeartbeat = rawHistory.some((pt) => pt.reason === 'heartbeat') && !state.showHeartbeat && state.historyFilter === 'all';
      const isZoomFilteredEmpty = isZoomed && state.zoomHistoryOnly;
      let msg = '선택한 기간에 기록된 변동 이력이 없습니다.';
      if (isZoomFilteredEmpty) {
        msg = '확대한 차트 구간 내 변동 이력이 없습니다.';
      } else if (state.historyFilter !== 'all') {
        msg = '선택한 이력 구분에 해당하는 기록이 없습니다.';
      } else if (hasHiddenHeartbeat) {
        msg = '선택한 기간에 가격 변동은 없고, 일별 기준점 기록만 존재합니다.';
      }

      const ctaButtons = [];
      if (isZoomFilteredEmpty) {
        ctaButtons.push('<button type="button" id="empty-reset-zoom-filter-btn" class="btn btn-outline btn-xs">확대 구간 필터 해제</button>');
        ctaButtons.push('<button type="button" id="empty-reset-chart-zoom-btn" class="btn btn-outline btn-xs">줌 초기화</button>');
      }
      if (state.historyFilter !== 'all') {
        ctaButtons.push('<button type="button" id="empty-reset-history-filter-btn" class="btn btn-outline btn-xs">전체 이력 보기</button>');
      }
      if (hasHiddenHeartbeat) {
        ctaButtons.push('<button type="button" id="empty-enable-heartbeat-btn" class="btn btn-outline btn-xs">일별 기준점 포함 보기</button>');
      }
      if (state.range !== 'all' && !isZoomFilteredEmpty) {
        ctaButtons.push('<button type="button" id="empty-all-range-btn" class="btn btn-outline btn-xs">전체 기간 보기</button>');
      }

      els.historyTbody.innerHTML = `
        <tr>
          <td colspan="6" class="list-empty-msg">
            <div class="table-empty-inner">
              <span>${msg}</span>
              ${ctaButtons.length ? `<div class="empty-cta-row">${ctaButtons.join('')}</div>` : ''}
            </div>
          </td>
        </tr>`;
      return;
    }

    const ordered = filtered.slice().reverse();
    state.lastHistoryRows = ordered;

    els.historyTbody.innerHTML = ordered
      .map((pt) => {
        const badge = pt.changeMeta || reasonLabel(pt.reason);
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
          <tr tabindex="0" data-recorded-at="${escapeHtml(pt.recorded_at)}" title="클릭하면 차트에서 해당 시점을 강조 표시합니다">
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

  function renderCompareModal() {
    if (!els.compareChartCanvas || !els.compareTbody) return;

    const items = state.compareItems || [];
    const isPct = state.compareMode === 'pct';
    if (els.compareModePrice) {
      els.compareModePrice.classList.toggle('active', !isPct);
      els.compareModePrice.setAttribute('aria-pressed', !isPct ? 'true' : 'false');
    }
    if (els.compareModePct) {
      els.compareModePct.classList.toggle('active', isPct);
      els.compareModePct.setAttribute('aria-pressed', isPct ? 'true' : 'false');
    }
    if (els.compareModeHint) els.compareModeHint.classList.toggle('hidden', !isPct);
    document.querySelectorAll('.compare-range-btn').forEach((btn) => {
      const active = btn.dataset.compareRange === state.compareRange;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    const styles = getComputedStyle(document.documentElement);
    const textMuted = styles.getPropertyValue('--text-muted').trim() || '#6b7280';
    const gridColor = styles.getPropertyValue('--border-color').trim() || '#e5e7eb';
    const isDarkTheme = document.documentElement.getAttribute('data-theme') === 'dark';
    const palette = isDarkTheme ? COMPARE_COLORS_DARK : COMPARE_COLORS_LIGHT;
    const rangeStartMs = getRangeStartMs(state.compareRange);

    const allXs = [];
    const datasets = items.map((data, idx) => {
      const p = data.product || {};
      const history = data.history || [];
      const baseline = data.baseline || null;
      const points = [];

      if (baseline) {
        const baseMs = new Date(baseline.recorded_at).getTime();
        points.push({ ...baseline, x: rangeStartMs && rangeStartMs > baseMs ? rangeStartMs : baseMs });
      }
      for (const pt of history) {
        points.push({ ...pt, x: new Date(pt.recorded_at).getTime() });
      }
      if (points.length > 0 && isValidTimestamp(p.last_checked_at)) {
        const lastPt = points[points.length - 1];
        const checkedMs = new Date(p.last_checked_at).getTime();
        if (checkedMs > lastPt.x + 60 * 1000) {
          points.push({ ...lastPt, recorded_at: p.last_checked_at, x: checkedMs });
        }
      }

      const firstValid = points.find((pt) => !pt.is_unavailable && pt.effective_price > 0);
      const basePrice = firstValid ? firstValid.effective_price : 0;

      const series = buildSteppedSeriesWithGaps(points, (pt) => {
        allXs.push(pt.x);
        if (pt.is_unavailable || pt.effective_price <= 0) {
          return null;
        }
        return isPct && basePrice > 0
          ? Number((((pt.effective_price - basePrice) / basePrice) * 100).toFixed(2))
          : pt.effective_price;
      });

      const color = palette[idx % palette.length];
      return {
        label: p.name || `상품 #${p.product_id}`,
        data: series,
        borderColor: color,
        backgroundColor: color,
        borderWidth: 2.2,
        stepped: 'before',
        fill: false,
        spanGaps: false,
        pointRadius: 2,
        pointHoverRadius: 5,
      };
    });

    const hasValidComparePoint = datasets.some((ds) => ds.data.some((pt) => pt.y != null));
    if (els.compareChartEmptyOverlay) {
      els.compareChartEmptyOverlay.classList.toggle('hidden', hasValidComparePoint);
    }
    if (els.exportCompareCsvBtn) {
      els.exportCompareCsvBtn.disabled = items.length === 0;
    }
    if (els.exportComparePngBtn) {
      els.exportComparePngBtn.disabled = !hasValidComparePoint;
    }

    let minX = allXs.length > 0 ? Math.min(...allXs) : Date.now() - 24 * 3600 * 1000;
    let maxX = allXs.length > 0 ? Math.max(...allXs) : Date.now();
    if (minX === maxX) {
      minX -= 12 * 3600 * 1000;
      maxX += 12 * 3600 * 1000;
    }
    const spanMs = maxX - minX;

    if (state.compareChart) {
      state.compareChart.destroy();
      state.compareChart = null;
    }

    const ctx = els.compareChartCanvas.getContext('2d');
    state.compareChart = new Chart(ctx, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'start',
            labels: {
              color: textMuted,
              usePointStyle: true,
              boxWidth: 10,
              font: { size: 12 },
              filter: (legendItem, chartData) => {
                const ds = chartData?.datasets?.[legendItem.datasetIndex];
                return Array.isArray(ds?.data) && ds.data.length > 0;
              },
            },
          },
          tooltip: {
            padding: 10,
            callbacks: {
              title: (tipItems) => {
                if (!tipItems.length) return '';
                const raw = tipItems[0].raw;
                return formatKSTDateTime(raw?.meta?.recorded_at || new Date(raw.x).toISOString());
              },
              label: (item) => {
                const meta = item.raw?.meta;
                if (meta?.is_unavailable) return `${item.dataset.label}: 판매 종료`;
                if (isPct) {
                  const sign = item.parsed.y > 0 ? '+' : '';
                  const actual = meta?.effective_price > 0 ? ` (${formatKRW(meta.effective_price)})` : '';
                  return `${item.dataset.label}: ${sign}${item.parsed.y}%${actual}`;
                }
                return `${item.dataset.label}: ${formatKRW(item.parsed.y)}`;
              },
            },
          },
        },
        scales: {
          x: {
            type: 'linear',
            min: minX,
            max: maxX,
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              color: textMuted,
              maxTicksLimit: 7,
              callback: (val) => formatAxisTick(Number(val), spanMs),
            },
          },
          y: {
            beginAtZero: false,
            grace: '10%',
            grid: { color: gridColor, drawBorder: false },
            ticks: {
              color: textMuted,
              callback: (val) => (isPct ? `${val > 0 ? '+' : ''}${val}%` : `${krwFmt.format(val)}원`),
            },
          },
        },
      },
    });

    if (els.compareQuickAddRow && els.compareQuickAddInput && els.compareQuickAddList && els.compareQuickAddBtn) {
      const currentIds = new Set(items.map((it) => it?.product?.product_id).filter(Boolean));
      const poolMap = new Map();
      state.allProductsCache.forEach((p, id) => {
        if (!currentIds.has(id)) poolMap.set(id, p);
      });
      (state.products || []).forEach((p) => {
        if (!currentIds.has(p.product_id)) poolMap.set(p.product_id, p);
      });
      const candidates = Array.from(poolMap.values()).sort((a, b) =>
        (a.name || a.product_id).localeCompare(b.name || b.product_id, 'ko')
      );
      if (items.length < 4 && candidates.length > 0) {
        els.compareQuickAddList.innerHTML = candidates
          .map((p) => {
            const label = `${p.name || p.product_id} (#${p.product_id}) · ${p.is_unavailable ? '판매 종료' : formatKRW(p.effective_price)}`;
            return `<option value="${escapeHtml(label)}" data-product-id="${escapeHtml(p.product_id)}"></option>`;
          })
          .join('');
        els.compareQuickAddInput.value = '';
        els.compareQuickAddBtn.disabled = true;
        els.compareQuickAddRow.classList.remove('hidden');
      } else {
        els.compareQuickAddRow.classList.add('hidden');
      }
    }

    els.compareTbody.innerHTML = items
      .map((data, idx) => {
        const p = data.product || {};
        const stats = data.period_stats || {};
        const color = palette[idx % palette.length];
        const gap = formatLowestGap(p);
        let gapHtml = '<span class="delta-flat">-</span>';
        if (!p.is_unavailable && p.is_lowest_now) {
          gapHtml = '<span class="badge badge-lowest">최저가</span>';
        } else if (gap) {
          gapHtml = `<span class="product-item-gap">${gap.text}</span>`;
        }
        return `
          <tr tabindex="0" data-product-id="${escapeHtml(p.product_id)}" title="클릭하면 이 상품의 상세 화면으로 이동합니다">
            <td>
              <div class="compare-product-cell" title="${escapeHtml(p.name || p.product_id)}">
                <span class="compare-dot" style="background:${color};"></span>
                <span class="compare-product-name">${escapeHtml(p.name || `상품 #${p.product_id}`)}</span>
              </div>
            </td>
            <td class="num"><strong>${p.is_unavailable ? '판매 종료' : formatKRW(p.effective_price)}</strong></td>
            <td class="num">${p.is_unavailable ? '-' : (p.discount_rate > 0 ? `${p.discount_rate}%` : '-')}</td>
            <td class="num">${formatKRW(p.lowest_price)}</td>
            <td class="num">${gapHtml}</td>
            <td class="num">${formatKRW(stats.avg_price)}</td>
            <td class="num">${krwFmt.format(stats.change_count || 0)}회</td>
            <td class="col-check">
              <button type="button" class="compare-remove-btn" data-compare-remove-id="${escapeHtml(p.product_id)}" aria-label="${escapeHtml(p.name || p.product_id)} 비교 목록에서 제외" ${items.length <= 2 ? 'disabled title="최소 2개 상품이 필요합니다"' : 'title="비교 목록에서 제외"'}>&times;</button>
            </td>
          </tr>`;
      })
      .join('');
  }

  // --- 이벤트 바인딩 ---
  function bindEvents() {
    if (els.bootRetryBtn) {
      els.bootRetryBtn.addEventListener('click', () => {
        checkSession();
      });
    }

    if (els.togglePasswordBtn && els.loginPassword) {
      els.togglePasswordBtn.addEventListener('click', () => {
        const show = els.loginPassword.type === 'password';
        els.loginPassword.type = show ? 'text' : 'password';
        els.togglePasswordBtn.textContent = show ? '숨김' : '보기';
        els.togglePasswordBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
        els.togglePasswordBtn.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 표시');
      });
    }

    els.loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      els.loginError.classList.add('hidden');
      const username = els.loginUsername.value.trim();
      const password = els.loginPassword.value;
      if (!username || !password.trim()) {
        els.loginError.textContent = '아이디와 비밀번호를 모두 입력해 주세요.';
        els.loginError.classList.remove('hidden');
        return;
      }

      const wasReauth = state.isReauthMode;
      const prevUsername = state.lastSessionUsername;
      const origLoginText = els.loginSubmit.textContent;
      els.loginSubmit.disabled = true;
      els.loginSubmit.textContent = '로그인 중...';

      try {
        const res = await fetch('/api/v1/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            password,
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
        if (els.loginPassword.type === 'text') {
          els.loginPassword.type = 'password';
          if (els.togglePasswordBtn) {
            els.togglePasswordBtn.textContent = '보기';
            els.togglePasswordBtn.setAttribute('aria-pressed', 'false');
            els.togglePasswordBtn.setAttribute('aria-label', '비밀번호 표시');
          }
        }

        const loggedUser = body.data?.username || username;
        if (wasReauth && (!prevUsername || prevUsername === loggedUser)) {
          showApp(body.data);
          startAutoRefresh(state.autoRefreshSec);
          showToast('세션이 갱신되었습니다. 작업을 계속할 수 있습니다.', 'success');
          if (state.reauthNeedsCompareReload && els.compareModal && !els.compareModal.classList.contains('hidden') && state.compareProductIds.length >= 2) {
            state.reauthNeedsCompareReload = false;
            els.compareQuickAddBtn?.closest('.modal-body')?.querySelector('#retry-compare-btn')?.click();
          } else if (state.selectedProductId && (state.view === 'split' || state.tableDrawerOpen) && !state.selectedHistory) {
            selectProduct(state.selectedProductId, { historyMode: 'none' });
          }
          return;
        }
        if (wasReauth) {
          forceCloseAllModals();
          resetSessionTransientState();
        }

        showApp(body.data);
        restoreStateFromUrl();
        const urlProductId = state.selectedProductId;
        const loadedOk = await loadProducts(true, { historyMode: 'none', scrollSelected: true, preserveUrlProductId: urlProductId });
        if (loadedOk && urlProductId && (state.view === 'table' || state.view === 'feed')) {
          openTableDrawer(urlProductId, { historyMode: 'replace' });
        } else {
          syncUrlState('replace');
        }
      } catch (err) {
        els.loginError.textContent = err.message;
        els.loginError.classList.remove('hidden');
      } finally {
        els.loginSubmit.disabled = false;
        els.loginSubmit.textContent = origLoginText;
      }
    });

    if (els.menuRefreshBtn) {
      els.menuRefreshBtn.addEventListener('click', () => {
        closeSettingsMenu();
        els.refreshBtn.click();
      });
    }

    if (els.menuLogoutBtn) {
      els.menuLogoutBtn.addEventListener('click', () => {
        closeSettingsMenu();
        els.logoutBtn.click();
      });
    }

    els.logoutBtn.addEventListener('click', async () => {
      if (els.logoutBtn.disabled) return;
      els.logoutBtn.disabled = true;
      try {
        await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
        closeTableDrawer({ restoreFocus: false, syncUrl: false });
        closeAllPopovers();
        window.history.replaceState(null, '', window.location.pathname);
        showLogin();
      } finally {
        els.logoutBtn.disabled = false;
      }
    });

    if (els.collectStatusBadge && els.collectStatusPopover) {
      els.collectStatusBadge.addEventListener('click', (e) => {
        e.stopPropagation();
        const isHidden = els.collectStatusPopover.classList.contains('hidden');
        if (isHidden) {
          closeAllPopovers('collect');
          if (state.collectStatus) {
            renderCollectPopover(state.collectStatus);
          }
          els.collectStatusPopover.classList.remove('is-align-right');
          els.collectStatusPopover.style.top = '';
          els.collectStatusPopover.style.maxHeight = '';
          els.collectStatusPopover.classList.remove('hidden');
          els.collectStatusBadge.setAttribute('aria-expanded', 'true');
          if (window.innerWidth <= 600) {
            const badgeRect = els.collectStatusBadge.getBoundingClientRect();
            const topPx = Math.max(12, Math.min(window.innerHeight - 180, Math.round(badgeRect.bottom + 8)));
            els.collectStatusPopover.style.top = `${topPx}px`;
            els.collectStatusPopover.style.maxHeight = `${Math.max(160, window.innerHeight - topPx - 12)}px`;
          } else {
            const popRect = els.collectStatusPopover.getBoundingClientRect();
            if (popRect.right > window.innerWidth - 12) {
              els.collectStatusPopover.classList.add('is-align-right');
              const alignedRect = els.collectStatusPopover.getBoundingClientRect();
              if (alignedRect.left < 12) {
                els.collectStatusPopover.classList.remove('is-align-right');
              }
            }
          }
        } else {
          closeCollectPopover();
        }
      });
      if (els.collectPopoverCloseBtn) {
        els.collectPopoverCloseBtn.addEventListener('click', () => {
          closeCollectPopover();
          els.collectStatusBadge?.focus();
        });
      }
      const handleOutsideCollectPopover = (e) => {
        if (!e.target.closest('.collect-status-wrap')) {
          closeCollectPopover();
        }
      };
      document.addEventListener('click', handleOutsideCollectPopover);
      document.addEventListener('pointerdown', handleOutsideCollectPopover);
      window.addEventListener('resize', closeCollectPopover, { passive: true });
      if (els.collectPopoverFailedList) {
        els.collectPopoverFailedList.addEventListener('click', async (e) => {
          const jumpBtn = e.target.closest('.collect-fail-jump-btn');
          if (jumpBtn) {
            const pid = jumpBtn.dataset.productId;
            if (!pid) return;
            closeCollectPopover();
            if (state.view === 'table' || state.view === 'feed') {
              openTableDrawer(pid, { historyMode: 'push' });
            } else {
              await selectProduct(pid, { historyMode: 'push', scrollOnMobile: true });
              scrollSelectedIntoView();
            }
            return;
          }
          const searchBtn = e.target.closest('.collect-fail-search-btn');
          if (searchBtn) {
            const q = searchBtn.dataset.searchQuery || '';
            closeCollectPopover();
            state.status = 'all';
            state.query = q;
            state.pinnedOnly = false;
            state.targetReachedOnly = false;
            state.selectedTag = '';
            state.changed24h = false;
            state.priceDir = '';
            state.unavailableSub = 'all';
            state.unwatchedSub = 'all';
            updateFilterUI();
            await loadProducts(true, { historyMode: 'push', resetScroll: true });
            return;
          }
          const retryBtn = e.target.closest('.collect-fail-retry-btn');
          if (retryBtn && !retryBtn.disabled && !state.isRetryingFailed) {
            const pid = retryBtn.dataset.productId;
            if (!pid) return;
            state.isRetryingFailed = true;
            retryBtn.disabled = true;
            retryBtn.textContent = '확인 중...';
            try {
              const res = await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(pid)}/refresh`, {
                method: 'POST',
              });
              const data = res.data || {};
              const batchKey = state.collectStatus?.finished_at || state.collectStatus?.started_at || 'latest';
              state.resolvedFailedKeys.add(`${batchKey}::${pid}`);
              showToast(
                data.updated
                  ? `상품 #${pid} 실시간 가격을 DB에 반영했습니다.`
                  : `상품 #${pid} 재확인 완료 (변동 없음)`,
                'success'
              );
              state.watchedBriefingLoaded = false;
              const curSelected = state.selectedProductId;
              await loadProducts(false, { historyMode: 'none' });
              if (curSelected === pid && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
                await selectProduct(curSelected, { historyMode: 'none' });
              }
            } catch (err) {
              if (err.status !== 401) {
                showToast(`재확인 실패: ${err.message}`, 'error');
              }
            } finally {
              state.isRetryingFailed = false;
              retryBtn.disabled = false;
              retryBtn.textContent = '재확인';
              if (state.collectStatus) {
                renderCollectStatusBadge(state.collectStatus);
              }
              if (state.collectStatus && !els.collectStatusPopover.classList.contains('hidden')) {
                renderCollectPopover(state.collectStatus);
              }
            }
          }
        });
      }
      if (els.collectRetryAllBtn) {
        els.collectRetryAllBtn.addEventListener('click', async () => {
          const st = state.collectStatus;
          if (!st || !Array.isArray(st.failed_items) || els.collectRetryAllBtn.disabled || state.isRetryingFailed) return;
          const batchKey = st.finished_at || st.started_at || 'latest';
          const targets = [];
          for (const label of st.failed_items) {
            const matched = findProductByFailedLabel(label);
            if (matched?.product_id && !state.resolvedFailedKeys.has(`${batchKey}::${matched.product_id}`)) {
              targets.push(matched.product_id);
            }
          }
          if (targets.length === 0) return;

          state.isRetryingFailed = true;
          els.collectRetryAllBtn.disabled = true;
          let okCount = 0;
          let failCount = 0;
          try {
            for (let i = 0; i < targets.length; i++) {
              if (i > 0) await sleepWithSignal(RATE_LIMIT_THROTTLE_MS);
              const pid = targets[i];
              els.collectRetryAllBtn.textContent = `재확인 중 (${i + 1}/${targets.length})...`;
              try {
                await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(pid)}/refresh`, {
                  method: 'POST',
                });
                state.resolvedFailedKeys.add(`${batchKey}::${pid}`);
                okCount++;
              } catch (err) {
                if (err.status === 401) {
                  return;
                }
                failCount++;
              }
            }
            state.watchedBriefingLoaded = false;
            const curSelected = state.selectedProductId;
            await loadProducts(false, { historyMode: 'none' });
            if (curSelected && targets.includes(curSelected) && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
              await selectProduct(curSelected, { historyMode: 'none' });
            }
            showToast(
              `실패 항목 일괄 재확인 완료: 성공 ${okCount}건${failCount > 0 ? `, 실패 ${failCount}건` : ''}`,
              failCount > 0 ? 'error' : 'success'
            );
          } finally {
            state.isRetryingFailed = false;
            els.collectRetryAllBtn.disabled = false;
            if (state.collectStatus && !els.collectStatusPopover.classList.contains('hidden')) {
              renderCollectPopover(state.collectStatus);
            }
          }
        });
      }
    }

    const toggleActionMenu = (menuEl, btnEl, popoverKey) => {
      const isHidden = menuEl.classList.contains('hidden');
      if (!isHidden) {
        menuEl.classList.add('hidden');
        btnEl.setAttribute('aria-expanded', 'false');
        return;
      }
      closeAllPopovers(popoverKey);
      menuEl.classList.remove('is-align-left');
      menuEl.classList.remove('hidden');
      btnEl.setAttribute('aria-expanded', 'true');
      const rect = menuEl.getBoundingClientRect();
      const boundaryLeft = state.tableDrawerOpen && els.detailPanel && els.detailPanel.contains(menuEl)
        ? els.detailPanel.getBoundingClientRect().left + 12
        : 12;
      if (rect.left < boundaryLeft) {
        menuEl.classList.add('is-align-left');
        const shiftedRect = menuEl.getBoundingClientRect();
        if (shiftedRect.right > window.innerWidth - 12) {
          menuEl.classList.remove('is-align-left');
        }
      }
    };

    if (els.settingsMenuBtn && els.settingsMenu) {
      els.settingsMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleActionMenu(els.settingsMenu, els.settingsMenuBtn, 'settings');
      });
      const handleOutsideSettingsMenu = (e) => {
        if (!e.target.closest('.settings-menu-wrap')) {
          closeSettingsMenu();
        }
      };
      document.addEventListener('click', handleOutsideSettingsMenu);
      document.addEventListener('pointerdown', handleOutsideSettingsMenu);
    }

    if (els.autoRefreshSelect) {
      els.autoRefreshSelect.addEventListener('change', (e) => {
        startAutoRefresh(e.target.value);
        const sec = state.autoRefreshSec;
        showToast(sec > 0 ? `대시보드를 ${sec >= 60 ? `${sec / 60}분` : `${sec}초`}마다 자동 새로고침합니다.` : '자동 새로고침을 껐습니다.', 'info');
      });
    }

    els.refreshBtn.addEventListener('click', async () => {
      if (state.isRefreshing || state.isCollecting) return;
      state.isRefreshing = true;
      els.refreshBtn.disabled = true;
      const origText = els.refreshBtn.textContent;
      els.refreshBtn.textContent = '갱신 중...';
      try {
        state.watchedBriefingLoaded = false;
        const ok = await loadProducts(false, { historyMode: 'none' });
        if (ok) {
          showToast('최신 데이터를 불러왔습니다.', 'info');
        }
      } finally {
        state.isRefreshing = false;
        els.refreshBtn.disabled = false;
        els.refreshBtn.textContent = origText;
      }
    });

    els.retryDetailBtn.addEventListener('click', () => {
      if (state.selectedProductId) {
        selectProduct(state.selectedProductId, { historyMode: 'none' });
      }
    });

    els.themeToggleBtn.addEventListener('click', () => {
      closeSettingsMenu();
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // 탭 복귀 시 자동 갱신 주기가 지났으면 즉시 동기화
    document.addEventListener('visibilitychange', () => {
      if (
        state.autoRefreshSec > 0 &&
        canRunAutoRefresh() &&
        Date.now() - state.lastLoadedAt >= state.autoRefreshSec * 1000
      ) {
        state.watchedBriefingLoaded = false;
        loadProducts(false, { historyMode: 'none', keepZoom: true, preserveLiveBanner: true, preserveEditingForms: true });
      }
    });

    // 브라우저 뒤로/앞으로 이동(popstate) 지원
    window.addEventListener('popstate', async () => {
      if (els.appShell.classList.contains('hidden')) return;
      if (els.loginOverlay && !els.loginOverlay.classList.contains('hidden')) return;
      if (state.isBulkProcessing || state.isBulkAdding || state.isRemoving || state.isImportingPrefs) {
        syncUrlState('replace');
        showToast('진행 중인 작업이 완료되거나 중단된 후 뒤로가기를 사용해 주세요.', 'info');
        return;
      }
      closeAllPopovers();
      const openModalEl = getOpenModal();
      if (openModalEl) closeModal(openModalEl);
      restoreStateFromUrl();
      const nextKey = `${state.status}|${state.sort}|${state.query}`;
      const isFullView = state.view === 'table' || state.view === 'feed';
      if (nextKey !== state.lastFetchedKey) {
        const ok = await loadProducts(false, {
          historyMode: 'none',
          scrollSelected: true,
          preserveUrlProductId: state.selectedProductId,
          skipAutoDetail: isFullView,
        });
        if (!ok) return;
      } else {
        renderBriefingBar();
        updateQuickFilterCounts();
        renderProductsView();
        updateBulkBar();
        updateMismatchBanner();
        if (state.view === 'split') {
          if (state.selectedProductId) {
            await selectProduct(state.selectedProductId, { historyMode: 'none' });
            scrollSelectedIntoView();
          } else {
            state.selectedHistory = null;
            els.detailError.classList.add('hidden');
            els.detailContent.classList.add('hidden');
            els.detailEmpty.classList.remove('hidden');
          }
        }
      }
      if (isFullView) {
        if (state.selectedProductId) {
          openTableDrawer(state.selectedProductId, { historyMode: 'none' });
          scrollSelectedIntoView();
        } else {
          closeTableDrawer({ restoreFocus: false, syncUrl: false });
        }
      }
    });

    // 검색 입력 디바운스 (컬리 URL 자동 코드 추출 + 단일 결과 시 자동 상세 선택)
    if (els.searchClearBtn) {
      els.searchClearBtn.addEventListener('click', () => {
        if (!els.searchInput) return;
        els.searchInput.value = '';
        state.query = '';
        updateSearchClearBtn();
        clearTimeout(state.searchTimer);
        loadProducts(false, { historyMode: 'replace' });
        els.searchInput.focus();
      });
    }

    els.searchInput.addEventListener('input', (e) => {
      updateSearchClearBtn();
      if (state.bulkMode && state.bulkOnly) state.bulkOnly = false;
      const raw = e.target.value;
      const trimmed = raw.trim();
      if (trimmed.toLowerCase().includes('kurly.com/')) {
        const norm = normalizeKurlyInput(trimmed);
        if (norm.valid) {
          e.target.value = norm.productId;
          state.query = norm.productId;
          showToast(`상품 URL에서 코드 #${norm.productId}을 추출해 검색합니다.`, 'info');
          clearTimeout(state.searchTimer);
          loadProducts(false, { historyMode: 'replace', autoSelectSingle: true, refreshDetail: false, resetScroll: true });
          return;
        }
      }
      state.query = trimmed;
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(
        () => loadProducts(false, { historyMode: 'replace', autoSelectSingle: true, refreshDetail: false, resetScroll: true }),
        200
      );
    });
    els.searchInput.addEventListener('keydown', (e) => {
      if (isImeComposing(e)) return;
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        const visible = getDisplayOrderedProducts();
        if (visible.length === 0) return;
        const firstId = visible[0].product_id;
        const escaped = CSS.escape(firstId);
        const firstNode = state.view === 'feed'
          ? els.productFeedWrap?.querySelector(`.feed-card[data-product-id="${escaped}"]`)
          : state.view === 'table'
            ? els.productsTableTbody?.querySelector(`tr[data-product-id="${escaped}"]`)
            : els.productList?.querySelector(`.product-item[data-product-id="${escaped}"]`);
        if (firstNode) {
          e.preventDefault();
          firstNode.focus();
          firstNode.scrollIntoView({ block: 'nearest' });
        }
      }
    });

    // 상태 필터 칩 & KPI 카드 클릭 및 필터 초기화
    const setStatusFilter = (status) => {
      if (!VALID_STATUSES.has(status)) return;
      state.status = status;
      state.unavailableSub = 'all';
      state.unwatchedSub = 'all';
      state.clientSort = { key: '', dir: '' };
      if (state.bulkMode) state.bulkOnly = false;
      updateFilterUI();
      loadProducts(true, { historyMode: 'push', resetScroll: true });
    };

    const resetFilters = () => {
      state.status = 'watched';
      state.sort = 'discount_rate';
      state.query = '';
      state.pinnedOnly = false;
      state.targetReachedOnly = false;
      state.selectedTag = '';
      state.changed24h = false;
      state.priceDir = '';
      state.unavailableSub = 'all';
      state.unwatchedSub = 'all';
      state.clientSort = { key: '', dir: '' };
      if (state.bulkMode) state.bulkOnly = false;
      updateFilterUI();
      loadProducts(true, { historyMode: 'push', resetScroll: true });
    };

    const searchAllForQuery = () => {
      if (!state.query) return;
      state.status = 'all';
      state.pinnedOnly = false;
      state.targetReachedOnly = false;
      state.selectedTag = '';
      state.changed24h = false;
      state.priceDir = '';
      state.unavailableSub = 'all';
      state.unwatchedSub = 'all';
      state.clientSort = { key: '', dir: '' };
      if (state.bulkMode) state.bulkOnly = false;
      updateFilterUI();
      loadProducts(true, { historyMode: 'push' });
    };

    const applyClientFilters = () => {
      if (state.bulkMode && state.bulkOnly) state.bulkOnly = false;
      updateFilterUI();
      renderBriefingBar();
      renderProductsView();
      updateBulkBar();
      updateMismatchBanner();
      syncUrlState('push');
    };

    const inFlightPinIds = new Set();
    const togglePin = async (productId) => {
      if (!productId || inFlightPinIds.has(productId)) return;
      inFlightPinIds.add(productId);
      const nextPinned = !state.pinnedIds.has(productId);
      if (nextPinned) {
        state.pinnedIds.add(productId);
      } else {
        state.pinnedIds.delete(productId);
      }
      savePinnedIds();
      updateQuickFilterCounts();
      renderDetailPinState();
      if (state.pinnedOnly) {
        applyClientFilters();
      } else {
        renderProductsView();
      }

      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(productId)}/preferences`, {
          method: 'PATCH',
          body: JSON.stringify({ is_pinned: nextPinned }),
        });
        const updatePinnedFlag = (obj) => {
          if (obj) obj.is_pinned = nextPinned;
        };
        updatePinnedFlag((state.products || []).find((p) => p.product_id === productId));
        updatePinnedFlag(state.allProductsCache.get(productId));
        updatePinnedFlag((state.watchedBriefingProducts || []).find((p) => p.product_id === productId));
        if (state.selectedHistory?.product?.product_id === productId) {
          updatePinnedFlag(state.selectedHistory.product);
        }
      } catch (err) {
        if (err.status === 401) return;
        if (nextPinned) {
          state.pinnedIds.delete(productId);
        } else {
          state.pinnedIds.add(productId);
        }
        savePinnedIds();
        updateQuickFilterCounts();
        renderDetailPinState();
        renderProductsView();
        showToast(`즐겨찾기 저장 실패: ${err.message}`, 'error');
      } finally {
        inFlightPinIds.delete(productId);
      }
    };

    els.resetFiltersBtn.addEventListener('click', resetFilters);
    if (els.clientSortBadge) {
      els.clientSortBadge.addEventListener('click', () => {
        state.clientSort = { key: '', dir: '' };
        applyClientFilters();
      });
    }
    if (els.mismatchResetBtn) {
      els.mismatchResetBtn.addEventListener('click', resetFilters);
    }
    if (els.mismatchFirstBtn) {
      els.mismatchFirstBtn.addEventListener('click', () => {
        const visible = getVisibleProducts();
        if (visible.length > 0) {
          selectProduct(visible[0].product_id, { historyMode: 'push' });
          scrollSelectedIntoView();
        }
      });
    }

    if (els.detailPinBtn) {
      els.detailPinBtn.addEventListener('click', () => {
        const id = state.selectedHistory?.product?.product_id;
        if (id) togglePin(id);
      });
    }
    if (els.qfPinned) {
      els.qfPinned.addEventListener('click', () => {
        state.pinnedOnly = !state.pinnedOnly;
        applyClientFilters();
      });
    }
    if (els.qfTargetReached) {
      els.qfTargetReached.addEventListener('click', () => {
        state.targetReachedOnly = !state.targetReachedOnly;
        applyClientFilters();
      });
    }
    if (els.toggleQuickFiltersBtn) {
      els.toggleQuickFiltersBtn.addEventListener('click', () => {
        state.quickFiltersOpen = !state.quickFiltersOpen;
        localStorage.setItem(QUICK_FILTERS_OPEN_KEY, state.quickFiltersOpen ? '1' : '0');
        updateFilterUI();
      });
    }
    if (els.tagFiltersRow) {
      els.tagFiltersRow.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tag-filter]');
        if (!btn) return;
        const tag = btn.dataset.tagFilter || '';
        state.selectedTag = state.selectedTag === tag ? '' : tag;
        applyClientFilters();
      });
    }
    if (els.unavailableSubfilters) {
      els.unavailableSubfilters.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-unavailable-sub]');
        if (!btn) return;
        const sub = btn.dataset.unavailableSub;
        if (!VALID_UNAVAILABLE_SUBS.has(sub) || state.unavailableSub === sub) return;
        state.unavailableSub = sub;
        applyClientFilters();
      });
    }
    if (els.uaBulkSelectOldBtn) {
      els.uaBulkSelectOldBtn.addEventListener('click', () => {
        const oldItems = (state.products || []).filter((p) => {
          const days = getUnavailableDays(p);
          return days != null && days >= 30;
        });
        if (oldItems.length === 0) return;
        state.unavailableSub = '30d';
        state.bulkMode = true;
        state.bulkOnly = false;
        oldItems.forEach((p) => state.bulkSelectedIds.add(p.product_id));
        updateFilterUI();
        renderProductsView();
        updateBulkBar();
        syncUrlState('push');
        showToast(`30일 이상 판매 종료 상품 ${oldItems.length}건을 일괄 선택했습니다. 하단에서 감시 중지 또는 제거를 실행하세요.`, 'info');
      });
    }
    if (els.qfChanged24h) {
      els.qfChanged24h.addEventListener('click', () => {
        state.changed24h = !state.changed24h;
        applyClientFilters();
      });
    }
    if (els.qfPriceDown) {
      els.qfPriceDown.addEventListener('click', () => {
        state.priceDir = state.priceDir === 'down' ? '' : 'down';
        applyClientFilters();
      });
    }
    if (els.qfPriceUp) {
      els.qfPriceUp.addEventListener('click', () => {
        state.priceDir = state.priceDir === 'up' ? '' : 'up';
        applyClientFilters();
      });
    }
    if (els.unwatchedSubfilters) {
      els.unwatchedSubfilters.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-unwatched-sub]');
        if (!btn) return;
        const sub = btn.dataset.unwatchedSub;
        if (!VALID_UNWATCHED_SUBS.has(sub) || state.unwatchedSub === sub) return;
        state.unwatchedSub = sub;
        applyClientFilters();
      });
    }
    if (els.briefingChips) {
      els.briefingChips.addEventListener('click', (e) => {
        if (state.isBulkProcessing) return;
        const chip = e.target.closest('[data-briefing]');
        if (!chip) return;
        const mode = chip.dataset.briefing;
        const activeMode = getActiveBriefingMode();
        state.query = '';
        state.pinnedOnly = false;
        state.targetReachedOnly = false;
        state.selectedTag = '';
        state.unavailableSub = 'all';
        state.unwatchedSub = 'all';
        state.clientSort = { key: '', dir: '' };
        if (state.bulkMode) state.bulkOnly = false;

        if (activeMode === mode) {
          state.status = 'watched';
          state.sort = 'discount_rate';
          state.changed24h = false;
          state.priceDir = '';
        } else if (mode === 'target_reached') {
          state.status = 'watched';
          state.sort = 'discount_rate';
          state.changed24h = false;
          state.priceDir = '';
          state.targetReachedOnly = true;
        } else {
          state.sort = 'updated_at';
          state.changed24h = true;
          state.priceDir = '';
          if (mode === 'down') {
            state.status = 'watched';
            state.priceDir = 'down';
          } else if (mode === 'up') {
            state.status = 'watched';
            state.priceDir = 'up';
          } else if (mode === 'lowest') {
            state.status = 'lowest';
          } else if (mode === 'unavailable') {
            state.status = 'unavailable';
          } else {
            state.status = 'watched';
          }
        }
        updateFilterUI();
        loadProducts(true, { historyMode: 'push' });
      });
    }
    if (els.densityToggleBtn) {
      els.densityToggleBtn.addEventListener('click', () => {
        state.compactList = !state.compactList;
        localStorage.setItem(COMPACT_DENSITY_KEY, state.compactList ? '1' : '0');
        if (els.productList) {
          els.productList.classList.toggle('is-compact', state.compactList);
        }
        updateFilterUI();
      });
    }
    if (els.drawerCloseBtn) {
      els.drawerCloseBtn.addEventListener('click', () => closeTableDrawer());
    }
    const navigateDrawerByOffset = (offset) => {
      const visible = getDisplayOrderedProducts();
      if (visible.length === 0) return;
      const curIdx = visible.findIndex((p) => p.product_id === state.selectedProductId);
      let nextIdx = 0;
      if (curIdx === -1) {
        const anchor = state.lastDrawerIndex >= 0 ? state.lastDrawerIndex : 0;
        nextIdx = offset > 0
          ? Math.max(0, Math.min(visible.length - 1, anchor))
          : Math.max(0, Math.min(visible.length - 1, anchor + offset));
      } else {
        nextIdx = Math.max(0, Math.min(visible.length - 1, curIdx + offset));
      }
      const nextProduct = visible[nextIdx];
      if (!nextProduct || nextProduct.product_id === state.selectedProductId) return;
      selectProduct(nextProduct.product_id, { historyMode: 'push' });
      scrollSelectedIntoView();
    };
    if (els.drawerPrevBtn) {
      els.drawerPrevBtn.addEventListener('click', () => navigateDrawerByOffset(-1));
    }
    if (els.drawerNextBtn) {
      els.drawerNextBtn.addEventListener('click', () => navigateDrawerByOffset(1));
    }
    if (els.drawerBackdrop) {
      els.drawerBackdrop.addEventListener('click', () => closeTableDrawer());
    }
    if (els.drawerSwitchSplitBtn) {
      els.drawerSwitchSplitBtn.addEventListener('click', () => {
        closeTableDrawer({ restoreFocus: false, syncUrl: false });
        setViewMode('split');
      });
    }
    if (els.mobileBackToListBtn) {
      els.mobileBackToListBtn.addEventListener('click', () => {
        const sidebar = document.querySelector('.sidebar-panel');
        if (sidebar) {
          sidebar.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    const setViewMode = (view) => {
      if (!VALID_VIEWS.has(view) || state.view === view) return;
      setTouchChartZoom(false);
      state.view = view;
      updateFilterUI();
      renderProductsView();
      updateDrawerNav();
      updateBulkBar();
      if (state.scrollTopBtnUpdater) state.scrollTopBtnUpdater();
      syncUrlState('push');
      if (view === 'split') {
        if (state.selectedProductId) {
          selectProduct(state.selectedProductId, { historyMode: 'none', scrollOnMobile: true });
        } else {
          const visible = getVisibleProducts();
          if (visible.length > 0) {
            selectProduct(visible[0].product_id, { historyMode: 'replace' });
          }
        }
      }
      scrollSelectedIntoView();
    };
    if (els.viewSplitBtn) els.viewSplitBtn.addEventListener('click', () => setViewMode('split'));
    if (els.viewTableBtn) els.viewTableBtn.addEventListener('click', () => setViewMode('table'));
    if (els.viewFeedBtn) els.viewFeedBtn.addEventListener('click', () => setViewMode('feed'));
    if (els.briefingFeedBtn) {
      els.briefingFeedBtn.addEventListener('click', () => {
        if (state.status !== 'watched' && state.status !== 'all') {
          state.status = 'watched';
        }
        state.query = '';
        state.pinnedOnly = false;
        state.targetReachedOnly = false;
        state.selectedTag = '';
        state.changed24h = false;
        state.priceDir = '';
        state.unavailableSub = 'all';
        state.unwatchedSub = 'all';
        state.clientSort = { key: '', dir: '' };
        state.view = 'feed';
        updateFilterUI();
        if (state.lastFetchedKey !== `${state.status}|${state.sort}|${state.query}`) {
          loadProducts(false, { historyMode: 'push', resetScroll: true });
        } else {
          renderProductsView({ resetScroll: true });
          updateDrawerNav();
          updateBulkBar();
          syncUrlState('push');
          scrollSelectedIntoView();
        }
      });
    }

    // 분할 보기 스크롤 시 사이드바 높이 확장
    const updateSidebarStickyHeight = () => {
      if (!els.sidebarPanel) return;
      const shouldStick = state.view === 'split' && window.scrollY > 150 && !window.matchMedia('(max-width: 1120px)').matches;
      els.sidebarPanel.classList.toggle('is-stuck', shouldStick);
    };
    window.addEventListener('scroll', updateSidebarStickyHeight, { passive: true });
    window.addEventListener('resize', updateSidebarStickyHeight, { passive: true });

    document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => setStatusFilter(chip.dataset.status));
    });

    document.querySelectorAll('.kpi-sub-link[data-status-jump]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.isBulkProcessing) return;
        setStatusFilter(link.dataset.statusJump);
      });
    });

    document.querySelectorAll('.kpi-card[data-status-jump]').forEach((card) => {
      card.addEventListener('click', () => {
        if (state.isBulkProcessing) return;
        setStatusFilter(card.dataset.statusJump);
      });
      card.addEventListener('keydown', (e) => {
        if (state.isBulkProcessing) return;
        if (e.target.closest('.kpi-sub-link')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setStatusFilter(card.dataset.statusJump);
        }
      });
    });

    // 정렬 변경
    els.sortSelect.addEventListener('change', (e) => {
      state.sort = e.target.value;
      state.clientSort = { key: '', dir: '' };
      updateFilterUI();
      loadProducts(false, { historyMode: 'push', refreshDetail: false, resetScroll: true });
    });

    // 일괄 선택 모드 (범위 선택 + 카드 클릭 토글 지원)
    const syncCheckboxesInDom = () => {
      els.productList.querySelectorAll('.product-item-check').forEach((chk) => {
        chk.checked = state.bulkSelectedIds.has(chk.dataset.bulkId);
      });
      if (els.productsTableTbody) {
        els.productsTableTbody.querySelectorAll('.product-item-check').forEach((chk) => {
          chk.checked = state.bulkSelectedIds.has(chk.dataset.bulkId);
        });
      }
      if (els.productFeedWrap) {
        els.productFeedWrap.querySelectorAll('.product-item-check').forEach((chk) => {
          chk.checked = state.bulkSelectedIds.has(chk.dataset.bulkId);
        });
      }
    };

    const toggleBulkSelection = (productId, nextChecked, shiftKey = false) => {
      if (!productId || state.isBulkProcessing) return;
      const visible = getDisplayOrderedProducts();
      if (shiftKey && state.lastBulkAnchorId) {
        const anchorIdx = visible.findIndex((p) => p.product_id === state.lastBulkAnchorId);
        const curIdx = visible.findIndex((p) => p.product_id === productId);
        if (anchorIdx !== -1 && curIdx !== -1) {
          const [start, end] = anchorIdx <= curIdx ? [anchorIdx, curIdx] : [curIdx, anchorIdx];
          for (let i = start; i <= end; i++) {
            if (nextChecked) {
              state.bulkSelectedIds.add(visible[i].product_id);
            } else {
              state.bulkSelectedIds.delete(visible[i].product_id);
            }
          }
          state.lastBulkAnchorId = productId;
          syncCheckboxesInDom();
          updateBulkBar();
          return;
        }
      }

      if (nextChecked) {
        state.bulkSelectedIds.add(productId);
      } else {
        state.bulkSelectedIds.delete(productId);
        if (state.bulkSelectedIds.size === 0 && state.bulkOnly) {
          state.bulkOnly = false;
          renderProductsView();
        }
      }
      state.lastBulkAnchorId = productId;
      if (state.bulkOnly) {
        renderProductsView();
      } else {
        syncCheckboxesInDom();
      }
      updateBulkBar();
    };

    const exitBulkMode = () => {
      state.bulkMode = false;
      state.bulkOnly = false;
      state.bulkSelectedIds.clear();
      state.lastBulkAnchorId = null;
      setSidebarControlsLocked(false);
      renderBriefingBar();
      renderProductsView();
      updateBulkBar();
    };

    els.bulkModeBtn.addEventListener('click', () => {
      if (state.isBulkProcessing) return;
      if (state.bulkMode) {
        exitBulkMode();
      } else {
        state.bulkMode = true;
        renderProductsView();
        updateBulkBar();
      }
    });

    els.bulkCancelBtn.addEventListener('click', exitBulkMode);

    if (els.bulkViewSelectedBtn) {
      els.bulkViewSelectedBtn.addEventListener('click', () => {
        if (state.isBulkProcessing) return;
        if (!state.bulkOnly && state.bulkSelectedIds.size === 0) return;
        state.bulkOnly = !state.bulkOnly;
        renderBriefingBar();
        renderProductsView();
        updateBulkBar();
      });
    }

    if (els.bulkClearBtn) {
      els.bulkClearBtn.addEventListener('click', () => {
        if (state.isBulkProcessing) return;
        state.bulkSelectedIds.clear();
        state.lastBulkAnchorId = null;
        state.bulkOnly = false;
        renderBriefingBar();
        renderProductsView();
        updateBulkBar();
      });
    }

    els.bulkSelectAll.addEventListener('change', (e) => {
      const visible = getVisibleProducts();
      if (e.target.checked) {
        visible.forEach((p) => state.bulkSelectedIds.add(p.product_id));
      } else {
        visible.forEach((p) => state.bulkSelectedIds.delete(p.product_id));
        if (state.bulkSelectedIds.size === 0) {
          state.bulkOnly = false;
        }
      }
      state.lastBulkAnchorId = null;
      renderProductsView();
      updateBulkBar();
    });

    const openQuickAddWithCode = (productCode) => {
      if (!productCode || !els.openAddModalBtn) return;
      els.openAddModalBtn.click();
      requestAnimationFrame(() => {
        if (els.addProductInput && els.lookupForm) {
          els.addProductInput.value = productCode;
          els.lookupForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        }
      });
    };

    // 상품 목록 클릭 (이벤트 위임)
    els.productList.addEventListener('click', (e) => {
      if (state.isBulkProcessing) return;
      if (e.target.closest('.retry-list-btn')) {
        loadProducts(true);
        return;
      }
      const quickAddBtn = e.target.closest('.empty-quick-add-btn');
      if (quickAddBtn) {
        openQuickAddWithCode(quickAddBtn.dataset.addCode);
        return;
      }
      if (e.target.closest('.empty-search-all-btn')) {
        searchAllForQuery();
        return;
      }
      if (e.target.closest('.empty-open-add-btn')) {
        if (els.openAddModalBtn) els.openAddModalBtn.click();
        return;
      }
      if (e.target.closest('.empty-reset-btn')) {
        resetFilters();
        return;
      }
      const tagPillBtn = e.target.closest('.product-tag-pill-btn');
      if (tagPillBtn) {
        e.stopPropagation();
        const tag = tagPillBtn.dataset.filterTag || '';
        if (tag) {
          state.selectedTag = state.selectedTag === tag ? '' : tag;
          state.quickFiltersOpen = true;
          applyClientFilters();
        }
        return;
      }
      const compareBtn = e.target.closest('.table-compare-btn');
      if (compareBtn) {
        e.stopPropagation();
        const id = compareBtn.dataset.compareId;
        if (id) toggleCompareTrayItem(id);
        return;
      }
      const pinBtn = e.target.closest('.btn-pin-sm');
      if (pinBtn) {
        e.stopPropagation();
        togglePin(pinBtn.dataset.pinId);
        return;
      }
      const peekBtn = e.target.closest('.product-detail-peek-btn');
      if (peekBtn) {
        e.stopPropagation();
        selectProduct(peekBtn.dataset.peekId, { scrollOnMobile: true });
        return;
      }
      const check = e.target.closest('.product-item-check');
      if (check) {
        e.stopPropagation();
        toggleBulkSelection(check.dataset.bulkId, check.checked, e.shiftKey);
        return;
      }
      const item = e.target.closest('.product-item');
      if (!item) return;
      const productId = item.dataset.productId;
      if (state.bulkMode) {
        toggleBulkSelection(productId, !state.bulkSelectedIds.has(productId), e.shiftKey);
        return;
      }
      selectProduct(productId, { scrollOnMobile: true });
    });

    els.productList.addEventListener('keydown', (e) => {
      if (state.isBulkProcessing || isImeComposing(e)) return;
      if (e.target.closest('button, a, input')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        const item = e.target.closest('.product-item');
        if (item) {
          e.preventDefault();
          e.stopPropagation();
          const productId = item.dataset.productId;
          if (state.bulkMode) {
            toggleBulkSelection(productId, !state.bulkSelectedIds.has(productId), e.shiftKey);
          } else {
            selectProduct(productId, { scrollOnMobile: true });
          }
        }
      }
    });

    // 전체 표 보기 헤더 정렬(클라이언트 양방향) 및 행 클릭(우측 드로어) 이벤트 위임
    const SERVER_SORT_MAP = {
      'discount_rate:desc': 'discount_rate',
      'price_drop:desc': 'price_drop',
      'lowest_gap:asc': 'lowest_gap',
      'updated_at:desc': 'updated_at',
      'price:asc': 'price_asc',
      'price:desc': 'price_desc',
      'name:asc': 'name',
    };

    if (els.productsTableHead) {
      els.productsTableHead.addEventListener('change', (e) => {
        const selectAll = e.target.closest('#table-select-all');
        if (!selectAll || !els.bulkSelectAll) return;
        els.bulkSelectAll.checked = selectAll.checked;
        els.bulkSelectAll.dispatchEvent(new Event('change'));
      });
      els.productsTableHead.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-table-sort]');
        if (!btn) return;
        const key = btn.dataset.tableSort;
        const defaultDir = key === 'name' || key === 'price' || key === 'orig_price' || key === 'lowest_price' || key === 'lowest_gap'
          ? 'asc'
          : 'desc';

        let curKey = state.clientSort.key;
        let curDir = state.clientSort.dir;
        if (!curKey) {
          if (state.sort === 'price_asc') {
            curKey = 'price';
            curDir = 'asc';
          } else if (state.sort === 'price_desc') {
            curKey = 'price';
            curDir = 'desc';
          } else {
            curKey = state.sort;
            curDir = state.sort === 'name' || state.sort === 'lowest_gap' ? 'asc' : 'desc';
          }
        }

        const nextDir = curKey === key ? (curDir === 'asc' ? 'desc' : 'asc') : defaultDir;
        const matchedServerSort = SERVER_SORT_MAP[`${key}:${nextDir}`];
        if (matchedServerSort) {
          state.sort = matchedServerSort;
          state.clientSort = { key: '', dir: '' };
          if (Array.isArray(state.products)) {
            state.products.sort((a, b) => compareProductByCol(a, b, key, nextDir));
            state.lastFetchedKey = `${state.status}|${state.sort}|${state.query}`;
          }
        } else {
          state.clientSort = { key, dir: nextDir };
        }
        updateFilterUI();
        renderProductsView();
        updateBulkBar();
        syncUrlState('push');
      });
    }

    const syncProductWatchStateInCache = (productId, isWatched, inWatchList) => {
      if (!productId) return;
      const updateObj = (obj) => {
        if (!obj) return;
        obj.is_watched = Boolean(isWatched);
        obj.in_watch_list = Boolean(inWatchList);
      };
      updateObj(state.allProductsCache.get(productId));
      updateObj((state.watchedBriefingProducts || []).find((p) => p.product_id === productId));
    };

    const handleInlineWatchToggle = async (productId, nextEnabled, triggerBtn) => {
      const target = (state.products || []).find((p) => p.product_id === productId) || state.allProductsCache.get(productId);
      const targetName = target?.name || `상품 #${productId}`;
      const origText = triggerBtn.textContent;
      triggerBtn.disabled = true;
      triggerBtn.textContent = '...';

      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(productId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        syncProductWatchStateInCache(productId, nextEnabled, true);

        if (nextEnabled) {
          showToast(`'${targetName}' 감시를 재개했습니다.`, 'success');
        } else {
          showToast(`'${targetName}' 감시를 중지했습니다.`, 'success', {
            actionLabel: '실행 취소',
            onAction: async () => {
              try {
                await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(productId)}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ enabled: true }),
                });
                syncProductWatchStateInCache(productId, true, true);
                showToast('감시 중지를 되돌렸습니다.', 'success');
                state.watchedBriefingLoaded = false;
                await loadProducts(false);
              } catch (undoErr) {
                if (undoErr.status !== 401) {
                  showToast(`실행 취소 실패: ${undoErr.message}`, 'error');
                }
              }
            },
          });
        }
        state.watchedBriefingLoaded = false;
        await loadProducts(false);
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    };

    const handleInlineReaddWatch = async (productId, triggerBtn) => {
      const origText = triggerBtn.textContent;
      triggerBtn.disabled = true;
      triggerBtn.textContent = '...';
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
          method: 'POST',
          body: JSON.stringify({ input: productId }),
        });
        syncProductWatchStateInCache(productId, true, true);
        showToast('감시 목록에 다시 등록했습니다.', 'success');
        state.watchedBriefingLoaded = false;
        await loadProducts(false);
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    };

    const handleInlineProductRefresh = async (productId, triggerBtn) => {
      const origText = triggerBtn.textContent;
      triggerBtn.disabled = true;
      triggerBtn.textContent = '...';
      try {
        const res = await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(productId)}/refresh`, {
          method: 'POST',
        });
        const data = res.data || {};
        showToast(
          data.updated
            ? `상품 #${productId} 실시간 가격을 DB에 반영했습니다.`
            : `상품 #${productId} 확인 완료 (변동 없음)`,
          'success'
        );
        state.watchedBriefingLoaded = false;
        const curSelected = state.selectedProductId;
        await loadProducts(false, { historyMode: 'none' });
        if (curSelected === productId && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
          await selectProduct(curSelected, { historyMode: 'none' });
        }
      } catch (err) {
        if (err.status !== 401) {
          showToast(`실시간 갱신 실패: ${err.message}`, 'error');
        }
      } finally {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    };

    const handleCollectionItemClick = (e, itemSelector) => {
      if (state.isBulkProcessing) return;
      if (e.target.closest('.retry-list-btn')) {
        loadProducts(true);
        return;
      }
      const quickAddBtn = e.target.closest('.empty-quick-add-btn');
      if (quickAddBtn) {
        openQuickAddWithCode(quickAddBtn.dataset.addCode);
        return;
      }
      if (e.target.closest('.empty-search-all-btn')) {
        searchAllForQuery();
        return;
      }
      if (e.target.closest('.empty-open-add-btn')) {
        if (els.openAddModalBtn) els.openAddModalBtn.click();
        return;
      }
      if (e.target.closest('.empty-reset-btn')) {
        resetFilters();
        return;
      }
      const tagPillBtn = e.target.closest('.product-tag-pill-btn');
      if (tagPillBtn) {
        e.stopPropagation();
        const tag = tagPillBtn.dataset.filterTag || '';
        if (tag) {
          state.selectedTag = state.selectedTag === tag ? '' : tag;
          state.quickFiltersOpen = true;
          applyClientFilters();
        }
        return;
      }
      const compareBtn = e.target.closest('.table-compare-btn');
      if (compareBtn) {
        e.stopPropagation();
        const id = compareBtn.dataset.compareId;
        if (id) toggleCompareTrayItem(id);
        return;
      }
      const pinBtn = e.target.closest('.btn-pin-sm');
      if (pinBtn) {
        e.stopPropagation();
        togglePin(pinBtn.dataset.pinId);
        return;
      }
      const copyBtn = e.target.closest('.table-code-copy-btn');
      if (copyBtn) {
        e.stopPropagation();
        const code = copyBtn.dataset.copyCode;
        if (code) copyToClipboard(code, `상품코드 ${code} 복사됨`);
        return;
      }
      if (e.target.closest('.table-ext-link')) {
        e.stopPropagation();
        return;
      }
      const refreshBtn = e.target.closest('.table-refresh-btn');
      if (refreshBtn) {
        e.stopPropagation();
        const id = refreshBtn.dataset.refreshId;
        if (id) handleInlineProductRefresh(id, refreshBtn);
        return;
      }
      const toggleWatchBtn = e.target.closest('.table-toggle-watch-btn');
      if (toggleWatchBtn) {
        e.stopPropagation();
        const id = toggleWatchBtn.dataset.toggleId;
        const nextEnabled = toggleWatchBtn.dataset.nextEnabled === 'true';
        if (id) handleInlineWatchToggle(id, nextEnabled, toggleWatchBtn);
        return;
      }
      const readdBtn = e.target.closest('.table-readd-watch-btn');
      if (readdBtn) {
        e.stopPropagation();
        const id = readdBtn.dataset.readdId;
        if (id) handleInlineReaddWatch(id, readdBtn);
        return;
      }
      const openDetailBtn = e.target.closest('.table-open-detail-btn');
      if (openDetailBtn) {
        e.stopPropagation();
        openTableDrawer(openDetailBtn.dataset.peekId);
        return;
      }
      const check = e.target.closest('.product-item-check');
      if (check) {
        e.stopPropagation();
        toggleBulkSelection(check.dataset.bulkId, check.checked, e.shiftKey);
        return;
      }
      const row = e.target.closest(itemSelector);
      if (!row) return;
      const id = row.dataset.productId;
      if (state.bulkMode) {
        toggleBulkSelection(id, !state.bulkSelectedIds.has(id), e.shiftKey);
        return;
      }
      openTableDrawer(id);
    };

    const handleCollectionItemKeydown = (e, itemSelector) => {
      if (state.isBulkProcessing || isImeComposing(e)) return;
      if (e.target.closest('button, a, input')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        const row = e.target.closest(itemSelector);
        if (!row) return;
        e.preventDefault();
        e.stopPropagation();
        const id = row.dataset.productId;
        if (!id) return;
        if (state.bulkMode) {
          toggleBulkSelection(id, !state.bulkSelectedIds.has(id), e.shiftKey);
        } else {
          openTableDrawer(id);
        }
      }
    };

    if (els.productsTableTbody) {
      els.productsTableTbody.addEventListener('click', (e) => handleCollectionItemClick(e, 'tr[data-product-id]'));
      els.productsTableTbody.addEventListener('keydown', (e) => handleCollectionItemKeydown(e, 'tr[data-product-id]'));
    }
    if (els.productFeedWrap) {
      els.productFeedWrap.addEventListener('click', (e) => handleCollectionItemClick(e, '.feed-card[data-product-id]'));
      els.productFeedWrap.addEventListener('keydown', (e) => handleCollectionItemKeydown(e, '.feed-card[data-product-id]'));
    }

    // 이력 테이블 클릭 -> 차트 해당 포인트 강조(스크롤 포함) & 빈 상태 CTA 처리
    els.historyTbody.addEventListener('click', (e) => {
      if (e.target.closest('#empty-reset-zoom-filter-btn')) {
        state.zoomHistoryOnly = false;
        if (els.zoomHistoryFilterToggle) els.zoomHistoryFilterToggle.checked = false;
        if (state.selectedHistory) renderHistoryTable(state.selectedHistory);
        return;
      }
      if (e.target.closest('#empty-reset-chart-zoom-btn')) {
        state.chartZoom = null;
        state.chartDragSelection = null;
        if (state.selectedHistory) {
          renderChart(state.selectedHistory);
          renderHistoryTable(state.selectedHistory);
        }
        return;
      }
      if (e.target.closest('#empty-reset-history-filter-btn')) {
        state.historyFilter = 'all';
        updateHistoryFilterUI();
        if (state.selectedHistory) renderHistoryTable(state.selectedHistory);
        return;
      }
      if (e.target.closest('#empty-enable-heartbeat-btn')) {
        state.showHeartbeat = true;
        els.showHeartbeatToggle.checked = true;
        saveShowHeartbeat();
        if (state.selectedHistory) renderHistoryTable(state.selectedHistory);
        return;
      }
      if (e.target.closest('#empty-all-range-btn')) {
        state.range = 'all';
        updateFilterUI();
        syncUrlState();
        if (state.selectedProductId) selectProduct(state.selectedProductId);
        return;
      }

      const row = e.target.closest('tr[data-recorded-at]');
      if (!row || !state.chart) return;

      els.historyTbody.querySelectorAll('tr.is-active').forEach((tr) => tr.classList.remove('is-active'));
      row.classList.add('is-active');

      const recordedAt = row.dataset.recordedAt;
      if (state.chartZoom && state.selectedHistory) {
        const ms = new Date(recordedAt).getTime();
        if (ms < state.chartZoom.min || ms > state.chartZoom.max) {
          state.chartZoom = null;
          state.chartDragSelection = null;
          renderChart(state.selectedHistory);
          renderHistoryTable(state.selectedHistory);
          const restoredRow = els.historyTbody.querySelector(`tr[data-recorded-at="${CSS.escape(recordedAt)}"]`);
          if (restoredRow) restoredRow.classList.add('is-active');
        }
      }

      const targetDsIndex = state.hiddenDatasets.has(0) && !state.hiddenDatasets.has(1) ? 1 : 0;
      const dsData = state.chart.data?.datasets?.[targetDsIndex]?.data || [];
      const pointIdx = dsData.findIndex(
        (pt) => pt.meta && !pt.meta.isAnchor && !pt.meta.isSyntheticEnd && !pt.meta.isGapBoundary && pt.meta.recorded_at === recordedAt
      );
      if (pointIdx === -1) return;

      const rect = els.chartCanvas.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        els.chartCanvas.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      const ptMeta = dsData[pointIdx]?.meta;
      const ptEl = state.chart.getDatasetMeta(targetDsIndex)?.data?.[pointIdx];
      if (ptMeta?.is_unavailable || !ptEl || typeof ptEl.y !== 'number' || Number.isNaN(ptEl.y)) {
        state.chart.setActiveElements([]);
        state.chart.tooltip.setActiveElements([], { x: 0, y: 0 });
        state.chart.update();
        showToast(`${formatKSTDateTime(recordedAt)} 판매 종료 시점입니다. (차트 회색 음영 구간)`, 'info');
        return;
      }

      const active = [{ datasetIndex: targetDsIndex, index: pointIdx }];
      state.chart.setActiveElements(active);
      state.chart.tooltip.setActiveElements(active, {
        x: typeof ptEl.x === 'number' ? ptEl.x : 0,
        y: typeof ptEl.y === 'number' ? ptEl.y : 0,
      });
      state.chart.update();
    });

    els.historyTbody.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target.closest('tr[data-recorded-at]');
      if (!row) return;
      e.preventDefault();
      row.click();
    });

    // 이력 구분 필터 탭
    document.querySelectorAll('.history-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.historyFilter;
        if (!VALID_HISTORY_FILTERS.has(nextFilter)) return;
        state.historyFilter = nextFilter;
        updateHistoryFilterUI();
        if (state.selectedHistory) {
          renderHistoryTable(state.selectedHistory);
        }
      });
    });

    // 기간 탭 전환
    document.querySelectorAll('.range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.range = btn.dataset.range;
        updateFilterUI();
        syncUrlState('push');
        if (state.selectedProductId) {
          selectProduct(state.selectedProductId, { historyMode: 'none' });
        }
      });
    });

    // 일별 기준점 및 확대 구간 이력 토글
    if (els.zoomHistoryFilterToggle) {
      els.zoomHistoryFilterToggle.addEventListener('change', (e) => {
        state.zoomHistoryOnly = e.target.checked;
        if (state.selectedHistory) {
          renderHistoryTable(state.selectedHistory);
        }
      });
    }
    els.showHeartbeatToggle.addEventListener('change', (e) => {
      state.showHeartbeat = e.target.checked;
      saveShowHeartbeat();
      if (state.selectedHistory) {
        renderHistoryTable(state.selectedHistory);
      }
    });

    // 단건 실시간 가격 갱신 (1회 스크래핑 + 즉시 DB 반영)
    if (els.liveCheckCloseBtn) {
      els.liveCheckCloseBtn.addEventListener('click', () => {
        if (els.liveCheckBanner) els.liveCheckBanner.classList.add('hidden');
      });
    }
    if (els.liveCheckCollectBtn) {
      els.liveCheckCollectBtn.addEventListener('click', () => {
        if (els.runCollectBtn) els.runCollectBtn.click();
      });
    }
    if (els.liveCheckBtn) {
      els.liveCheckBtn.addEventListener('click', async () => {
        const p = state.selectedHistory?.product;
        if (!p) return;

        if (state.liveCheckAbort) {
          state.liveCheckAbort.abort();
        }
        const controller = new AbortController();
        state.liveCheckAbort = controller;
        const targetId = p.product_id;
        state.liveCheckProductId = targetId;

        const prevSnapshot = {
          effective_price: p.effective_price,
          price: p.price,
          discount_rate: p.discount_rate,
          is_unavailable: Boolean(p.is_unavailable),
        };

        els.liveCheckBtn.disabled = true;
        els.liveCheckBtn.textContent = '갱신 중...';

        try {
          const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(targetId)}/refresh`, {
            method: 'POST',
            signal: controller.signal,
          });
          if (state.liveCheckAbort !== controller || state.selectedProductId !== targetId) return;

          const data = body.data || {};
          const pv = data.preview || {};
          const prevUnavailable = prevSnapshot.is_unavailable;
          const nextUnavailable = Boolean(pv.is_unavailable);
          const statusChanged = prevUnavailable !== nextUnavailable;
          const priceChanged =
            !prevUnavailable &&
            !nextUnavailable &&
            (pv.effective_price !== prevSnapshot.effective_price ||
              pv.price !== prevSnapshot.price ||
              pv.discount_rate !== prevSnapshot.discount_rate);

          state.watchedBriefingLoaded = false;
          await loadProducts(false, {
            historyMode: 'none',
            preserveLiveBanner: Boolean(statusChanged || priceChanged || data.updated),
            refreshSelected: true,
          });
          if (state.selectedProductId !== targetId) return;

          if (!statusChanged && !priceChanged && !data.updated) {
            if (els.liveCheckBanner) els.liveCheckBanner.classList.add('hidden');
            showToast('가격·판매 상태 변동 없음 · 최근 확인 시각을 최신화했습니다.', 'success');
            return;
          }

          let bannerCls = 'info-banner';
          let msgHtml = '실시간 가격 변동을 이력에 즉시 반영했습니다.';
          if (statusChanged) {
            if (nextUnavailable) {
              bannerCls = 'info-banner info-banner-danger';
              msgHtml = `실시간 변동 반영 완료: <strong>판매 중 (${formatKRW(prevSnapshot.effective_price)})</strong> → <strong>판매 종료</strong>`;
            } else {
              bannerCls = 'info-banner info-banner-emerald';
              const rateStr = pv.discount_rate > 0 ? ` (${pv.discount_rate}% 할인)` : '';
              msgHtml = `실시간 변동 반영 완료: <strong>판매 종료</strong> → <strong>재입고 ${formatKRW(pv.effective_price)}${rateStr}</strong>`;
            }
          } else if (pv.effective_price > 0) {
            const diff = pv.effective_price - prevSnapshot.effective_price;
            const diffStr = diff < 0
              ? `▼ ${krwFmt.format(Math.abs(diff))}원`
              : diff > 0
                ? `▲ ${krwFmt.format(diff)}원`
                : '정가/할인율 변경';
            bannerCls = diff < 0 ? 'info-banner info-banner-emerald' : diff > 0 ? 'info-banner info-banner-danger' : 'info-banner info-banner-amber';
            msgHtml = `실시간 가격 변동 반영 완료: 직전 <strong>${formatKRW(prevSnapshot.effective_price)}</strong> → 최신 <strong>${formatKRW(pv.effective_price)}</strong> (${diffStr})`;
          }

          if (els.liveCheckBanner && els.liveCheckBannerBody) {
            els.liveCheckBanner.className = bannerCls;
            els.liveCheckBannerBody.innerHTML = msgHtml;
            if (els.liveCheckCollectBtn) els.liveCheckCollectBtn.classList.remove('hidden');
            els.liveCheckBanner.classList.remove('hidden');
          }
          showToast('실시간 가격과 최근 확인 시각을 DB에 반영했습니다.', 'success');
        } catch (err) {
          if (err.name === 'AbortError') return;
          if (err.status !== 401) {
            showToast(`실시간 갱신 실패: ${err.message}`, 'error');
          }
        } finally {
          if (state.liveCheckAbort === controller) {
            state.liveCheckAbort = null;
            els.liveCheckBtn.disabled = false;
            els.liveCheckBtn.textContent = '실시간 갱신';
          }
        }
      });
    }

    // --- 상품별 목표 구매가 & 커스텀 태그 편집 + 설정 JSON 백업/복원 ---
    const applyProductPrefsToLocalState = (productId, prefs) => {
      if (!productId || !prefs) return;
      const updateObj = (obj) => {
        if (!obj) return;
        obj.target_price = prefs.target_price || 0;
        obj.tags = Array.isArray(prefs.tags) ? prefs.tags : [];
      };
      updateObj((state.products || []).find((p) => p.product_id === productId));
      updateObj(state.allProductsCache.get(productId));
      updateObj((state.watchedBriefingProducts || []).find((p) => p.product_id === productId));
      if (state.selectedHistory?.product?.product_id === productId) {
        updateObj(state.selectedHistory.product);
      }
    };

    const setPrefsFormBusy = (busy) => {
      state.isSavingPrefs = busy;
      if (els.saveTargetPriceBtn) {
        els.saveTargetPriceBtn.disabled = busy;
        els.saveTargetPriceBtn.textContent = busy ? '저장 중...' : '저장';
      }
      if (els.clearTargetPriceBtn) els.clearTargetPriceBtn.disabled = busy;
      if (els.saveTagBtn) {
        els.saveTagBtn.disabled = busy;
        els.saveTagBtn.textContent = busy ? '추가 중...' : '추가';
      }
      if (els.targetPriceInput) els.targetPriceInput.disabled = busy;
      if (els.addTagInput) els.addTagInput.disabled = busy;
    };

    const updateTargetPriceHint = () => {
      if (!els.targetPriceHint || !els.targetPriceInput) return;
      const p = state.selectedHistory?.product;
      const val = Number(els.targetPriceInput.value.trim());
      if (!p || !Number.isFinite(val) || val <= 0) {
        els.targetPriceHint.textContent = '';
        return;
      }
      const hints = [];
      if (p.price > 0) {
        const pct = Math.round(((p.price - val) / p.price) * 100);
        if (pct > 0) hints.push(`정가 대비 -${pct}%`);
        else if (pct < 0) hints.push(`정가 대비 +${Math.abs(pct)}%`);
      }
      if (p.lowest_price > 0) {
        const diff = val - p.lowest_price;
        if (diff === 0) hints.push('역대 최저가와 동일');
        else if (diff < 0) hints.push(`최저가보다 ${krwFmt.format(Math.abs(diff))}원 낮음`);
        else hints.push(`최저가 +${krwFmt.format(diff)}원`);
      }
      els.targetPriceHint.textContent = hints.join(' · ');
    };

    const saveProductPreferences = async (productId, payload) => {
      if (state.isSavingPrefs) return null;
      setPrefsFormBusy(true);
      try {
        const res = await apiFetch(
          `/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(productId)}/preferences`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        );
        const saved = res.data || {};
        if (payload.target_price !== undefined && payload.target_price > 0) {
          state.hiddenDatasets.delete(4);
          saveHiddenDatasets();
        }
        applyProductPrefsToLocalState(productId, saved);
        renderBriefingBar();
        updateQuickFilterCounts();
        renderProductsView();
        updateBulkBar();
        updateMismatchBanner();
        updateDrawerNav();
        if (state.selectedHistory?.product?.product_id === productId) {
          if (payload.target_price !== undefined) {
            const histWrap = els.historyTbody?.closest('.table-wrap');
            const prevHistScroll = histWrap ? histWrap.scrollTop : 0;
            renderDetail(state.selectedHistory);
            if (histWrap) histWrap.scrollTop = prevHistScroll;
          } else {
            renderDetailPrefs(state.selectedHistory.product);
          }
        }
        return saved;
      } finally {
        setPrefsFormBusy(false);
      }
    };

    if (els.editTargetPriceBtn && els.targetPriceForm && els.targetPriceInput) {
      els.editTargetPriceBtn.addEventListener('click', () => {
        const p = state.selectedHistory?.product;
        if (!p) return;
        els.editTargetPriceBtn.classList.add('hidden');
        els.targetPriceForm.classList.remove('hidden');
        els.targetPriceInput.value = p.target_price > 0 ? String(p.target_price) : '';
        updateTargetPriceHint();
        els.targetPriceInput.focus();
        els.targetPriceInput.select();
      });
      els.targetPriceInput.addEventListener('input', updateTargetPriceHint);
      els.targetPriceForm.querySelectorAll('.preset-target-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = state.selectedHistory?.product;
          const stats = state.selectedHistory?.period_stats;
          if (!p) return;
          const mode = btn.dataset.targetPreset;
          let nextVal = 0;
          if (mode === 'lowest') {
            nextVal = p.lowest_price > 0 ? p.lowest_price : p.effective_price;
          } else if (mode === 'lowest_minus_5') {
            const base = p.lowest_price > 0 ? p.lowest_price : p.effective_price;
            nextVal = base > 0 ? Math.max(100, Math.floor((base * 0.95) / 100) * 100) : 0;
          } else if (mode === 'period_avg') {
            nextVal = stats?.avg_price > 0 ? stats.avg_price : p.effective_price;
          }
          if (nextVal > 0) {
            els.targetPriceInput.value = String(nextVal);
            updateTargetPriceHint();
            els.targetPriceInput.focus();
          } else {
            showToast('적용할 기준 가격 정보가 없습니다.', 'info');
          }
        });
      });
      if (els.cancelTargetPriceBtn) {
        els.cancelTargetPriceBtn.addEventListener('click', () => {
          els.targetPriceForm.classList.add('hidden');
          els.editTargetPriceBtn.classList.remove('hidden');
          els.editTargetPriceBtn.focus();
        });
      }
      if (els.clearTargetPriceBtn) {
        els.clearTargetPriceBtn.addEventListener('click', async () => {
          const p = state.selectedHistory?.product;
          if (!p || state.isSavingPrefs) return;
          try {
            await saveProductPreferences(p.product_id, { target_price: 0 });
            showToast('목표 구매가를 해제했습니다.', 'info');
            els.editTargetPriceBtn?.focus();
          } catch (err) {
            if (err.status !== 401) showToast(`목표가 해제 실패: ${err.message}`, 'error');
          }
        });
      }
      els.targetPriceForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const p = state.selectedHistory?.product;
        if (!p || state.isSavingPrefs) return;
        const raw = els.targetPriceInput.value.trim();
        const val = raw === '' ? 0 : Number(raw);
        if (!Number.isInteger(val) || val < 0 || val > 100000000) {
          showToast('목표 구매가는 0원 이상 1억원 이하의 정수로 입력해 주세요.', 'error');
          els.targetPriceInput.focus();
          return;
        }
        try {
          await saveProductPreferences(p.product_id, { target_price: val });
          showToast(val > 0 ? `목표 구매가를 ${formatKRW(val)}으로 설정했습니다.` : '목표 구매가를 해제했습니다.', 'success');
          els.editTargetPriceBtn?.focus();
        } catch (err) {
          if (err.status !== 401) showToast(`목표가 저장 실패: ${err.message}`, 'error');
        }
      });
    }

    if (els.addTagBtn && els.addTagForm && els.addTagInput) {
      els.addTagBtn.addEventListener('click', () => {
        els.addTagBtn.classList.add('hidden');
        els.addTagForm.classList.remove('hidden');
        els.addTagInput.value = '';
        els.addTagInput.focus();
      });
      if (els.cancelTagBtn) {
        els.cancelTagBtn.addEventListener('click', () => {
          els.addTagForm.classList.add('hidden');
          els.addTagBtn.classList.remove('hidden');
          els.addTagBtn.focus();
        });
      }
      els.addTagForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const p = state.selectedHistory?.product;
        if (!p || state.isSavingPrefs) return;
        const rawList = els.addTagInput.value
          .split(',')
          .map((s) => s.trim().replace(/^#+/, '').trim())
          .filter(Boolean);
        if (rawList.length === 0) {
          showToast('추가할 태그 이름을 입력해 주세요.', 'info');
          els.addTagInput.focus();
          return;
        }
        const tooLong = rawList.find((t) => t.length > MAX_TAG_LENGTH);
        if (tooLong) {
          showToast(`각 태그는 최대 ${MAX_TAG_LENGTH}자까지 입력할 수 있습니다. (${tooLong})`, 'error');
          return;
        }
        const existingTags = Array.isArray(p.tags) ? p.tags : [];
        const nextTags = Array.from(new Set([...existingTags, ...rawList]));
        if (nextTags.length === existingTags.length) {
          showToast('이미 등록된 태그입니다.', 'info');
          els.addTagForm.classList.add('hidden');
          els.addTagBtn.classList.remove('hidden');
          els.addTagBtn.focus();
          return;
        }
        if (nextTags.length > 10) {
          showToast('태그는 상품당 최대 10개까지 등록할 수 있습니다.', 'error');
          return;
        }
        try {
          await saveProductPreferences(p.product_id, { tags: nextTags });
          showToast('상품 태그를 저장했습니다.', 'success');
          els.addTagBtn?.focus();
        } catch (err) {
          if (err.status !== 401) showToast(`태그 저장 실패: ${err.message}`, 'error');
        }
      });
    }

    if (els.detailTagsList) {
      els.detailTagsList.addEventListener('click', async (e) => {
        const filterBtn = e.target.closest('.detail-tag-label');
        if (filterBtn) {
          const tag = filterBtn.dataset.filterTag || '';
          if (!tag) return;
          state.selectedTag = state.selectedTag === tag ? '' : tag;
          state.quickFiltersOpen = true;
          updateFilterUI();
          renderBriefingBar();
          renderProductsView();
          updateBulkBar();
          updateMismatchBanner();
          updateDrawerNav();
          syncUrlState('push');
          showToast(state.selectedTag ? `#${tag} 태그 상품으로 필터링했습니다.` : '태그 필터를 해제했습니다.', 'info');
          return;
        }
        const removeBtn = e.target.closest('.detail-tag-remove');
        if (!removeBtn || state.isSavingPrefs) return;
        const p = state.selectedHistory?.product;
        if (!p) return;
        const targetTag = removeBtn.dataset.removeTag;
        const nextTags = (p.tags || []).filter((t) => t !== targetTag);
        try {
          removeBtn.disabled = true;
          await saveProductPreferences(p.product_id, { tags: nextTags });
          showToast(`#${targetTag} 태그를 제거했습니다.`, 'info');
        } catch (err) {
          if (err.status !== 401) showToast(`태그 제거 실패: ${err.message}`, 'error');
        } finally {
          if (removeBtn.isConnected) removeBtn.disabled = false;
        }
      });
    }

    if (els.exportPrefsBtn) {
      els.exportPrefsBtn.addEventListener('click', async () => {
        closeSettingsMenu();
        if (els.exportPrefsBtn.disabled) return;
        els.exportPrefsBtn.disabled = true;
        const origText = els.exportPrefsBtn.textContent;
        els.exportPrefsBtn.textContent = '백업 중...';
        showToast('설정 백업 데이터를 준비하는 중입니다...', 'info', { durationMs: 2000 });
        try {
          let pool = new Map(state.allProductsCache);
          (state.products || []).forEach((p) => pool.set(p.product_id, p));
          try {
            const allRes = await apiFetch(`/api/v1/price-history/${TASK_ID}/products?status=all`);
            const freshPool = new Map();
            for (const p of allRes.data?.products || []) {
              freshPool.set(p.product_id, p);
            }
            pool = freshPool;
            state.allProductsCache = new Map(freshPool);
          } catch (err) {
            if (err.status === 401) return;
            showToast('전체 상품 목록을 불러오지 못해 현재 캐시 기준으로만 백업합니다.', 'info');
          }

          const productPrefs = {};
          pool.forEach((p, id) => {
            if (p.target_price > 0 || (Array.isArray(p.tags) && p.tags.length > 0)) {
              productPrefs[id] = {
                target_price: p.target_price || 0,
                tags: Array.isArray(p.tags) ? p.tags : [],
              };
            }
          });
          const payload = {
            version: 1,
            exported_at: new Date().toISOString(),
            theme: document.documentElement.getAttribute('data-theme') || 'light',
            autoRefreshSec: state.autoRefreshSec,
            showHeartbeat: state.showHeartbeat,
            compactList: state.compactList,
            quickFiltersOpen: state.quickFiltersOpen,
            pinnedIds: Array.from(state.pinnedIds),
            productPreferences: productPrefs,
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `kurly-dashboard-settings-${getTodayStamp()}.json`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);
          showToast(`대시보드 설정을 백업했습니다. (목표가·태그 ${Object.keys(productPrefs).length}건 포함)`, 'success');
        } finally {
          els.exportPrefsBtn.disabled = false;
          els.exportPrefsBtn.textContent = origText;
        }
      });
    }

    if (els.importPrefsBtn && els.importPrefsFile) {
      els.importPrefsBtn.addEventListener('click', () => {
        closeSettingsMenu();
        els.importPrefsFile.value = '';
        els.importPrefsFile.click();
      });
      els.importPrefsFile.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          if (!parsed || typeof parsed !== 'object') {
            throw new Error('올바른 설정 JSON 형식이 아닙니다.');
          }
          const hasPinnedArray = Array.isArray(parsed.pinnedIds);
          const desiredPinnedSet = hasPinnedArray
            ? new Set(parsed.pinnedIds.map((id) => String(id).trim()).filter(Boolean))
            : null;
          const pinnedCount = desiredPinnedSet ? desiredPinnedSet.size : 0;
          const prefEntries = parsed.productPreferences && typeof parsed.productPreferences === 'object'
            ? Object.entries(parsed.productPreferences).filter(([, pref]) => pref && typeof pref === 'object')
            : [];

          const syncMap = new Map();
          for (const [pid, pref] of prefEntries) {
            const body = {
              target_price: Number(pref.target_price) || 0,
              tags: Array.isArray(pref.tags) ? pref.tags : [],
            };
            if (desiredPinnedSet) {
              body.is_pinned = desiredPinnedSet.has(pid);
            }
            syncMap.set(pid, body);
          }
          if (desiredPinnedSet) {
            state.allProductsCache.forEach((p, pid) => {
              const shouldPin = desiredPinnedSet.has(pid);
              if (Boolean(p.is_pinned) !== shouldPin && !syncMap.has(pid)) {
                syncMap.set(pid, { is_pinned: shouldPin });
              }
            });
            desiredPinnedSet.forEach((pid) => {
              if (!syncMap.has(pid)) {
                const cached = state.allProductsCache.get(pid);
                if (!cached || !cached.is_pinned) {
                  syncMap.set(pid, { is_pinned: true });
                }
              }
            });
          }
          const syncEntries = Array.from(syncMap.entries());

          openConfirmModal({
            title: '설정 복원 확인',
            message: `선택한 파일(${file.name})로 화면 설정과 즐겨찾기 ${pinnedCount}건을 동기화하고, 백업에 포함된 상품 목표가·태그 ${prefEntries.length}건을 반영하시겠습니까?`,
            submitLabel: '설정 복원 실행',
            submitClass: 'btn-primary',
            keepOpenOnConfirm: syncEntries.length > 0,
            onConfirm: async () => {
              if (state.isImportingPrefs) return;
              if (desiredPinnedSet) {
                state.pinnedIds = new Set(desiredPinnedSet);
                savePinnedIds();
              }
              if (typeof parsed.showHeartbeat === 'boolean') {
                state.showHeartbeat = parsed.showHeartbeat;
                if (els.showHeartbeatToggle) els.showHeartbeatToggle.checked = state.showHeartbeat;
                saveShowHeartbeat();
              }
              if (typeof parsed.compactList === 'boolean') {
                state.compactList = parsed.compactList;
                localStorage.setItem(COMPACT_DENSITY_KEY, state.compactList ? '1' : '0');
                if (els.productList) els.productList.classList.toggle('is-compact', state.compactList);
              }
              if (typeof parsed.quickFiltersOpen === 'boolean') {
                state.quickFiltersOpen = parsed.quickFiltersOpen;
                localStorage.setItem(QUICK_FILTERS_OPEN_KEY, state.quickFiltersOpen ? '1' : '0');
              }
              if (parsed.theme === 'dark' || parsed.theme === 'light') {
                applyTheme(parsed.theme);
              }
              if (VALID_AUTO_REFRESH.has(Number(parsed.autoRefreshSec))) {
                startAutoRefresh(Number(parsed.autoRefreshSec));
              }

              let syncedCount = 0;
              let failedCount = 0;
              const failedIds = [];
              let abortedAt = -1;

              if (syncEntries.length > 0) {
                const origSubmitText = els.confirmActionSubmit.textContent;
                const modalCloseBtn = els.confirmActionModal?.querySelector('.modal-close');
                state.isImportingPrefs = true;
                state.importPrefsAborted = false;
                if (modalCloseBtn) modalCloseBtn.disabled = true;
                if (els.confirmActionCancel) els.confirmActionCancel.disabled = true;
                els.confirmActionSubmit.disabled = true;
                if (els.importPrefsBtn) els.importPrefsBtn.disabled = true;
                if (els.confirmActionProgressWrap) els.confirmActionProgressWrap.classList.remove('hidden');
                if (els.confirmActionAbortBtn) {
                  els.confirmActionAbortBtn.disabled = false;
                  els.confirmActionAbortBtn.textContent = '중단';
                }

                try {
                  for (let i = 0; i < syncEntries.length; i++) {
                    if (state.importPrefsAborted) {
                      abortedAt = i;
                      break;
                    }
                    const [pid, reqBody] = syncEntries[i];
                    const controller = new AbortController();
                    state.importPrefsController = controller;
                    const pct = Math.round(((i + 1) / syncEntries.length) * 100);
                    if (els.confirmActionProgressFill) els.confirmActionProgressFill.style.width = `${pct}%`;
                    if (els.confirmActionProgressText) {
                      els.confirmActionProgressText.textContent = `${i + 1} / ${syncEntries.length}건 동기화 중... (#${pid})`;
                    }
                    els.confirmActionSubmit.textContent = `복원 중 (${i + 1}/${syncEntries.length})...`;

                    try {
                      if (i > 0) {
                        await sleepWithSignal(RATE_LIMIT_THROTTLE_MS, controller.signal);
                      }
                      await apiFetch(
                        `/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(pid)}/preferences`,
                        {
                          method: 'PATCH',
                          signal: controller.signal,
                          body: JSON.stringify(reqBody),
                        }
                      );
                      const cached = state.allProductsCache.get(pid);
                      if (cached && typeof reqBody.is_pinned === 'boolean') {
                        cached.is_pinned = reqBody.is_pinned;
                      }
                      syncedCount++;
                    } catch (syncErr) {
                      if (syncErr.name === 'AbortError' || state.importPrefsAborted) {
                        abortedAt = i;
                        break;
                      }
                      if (syncErr.status === 401) {
                        return;
                      }
                      failedCount++;
                      failedIds.push(`#${pid}`);
                    } finally {
                      if (state.importPrefsController === controller) {
                        state.importPrefsController = null;
                      }
                    }
                  }
                } finally {
                  state.isImportingPrefs = false;
                  state.importPrefsController = null;
                  if (modalCloseBtn) modalCloseBtn.disabled = false;
                  if (els.confirmActionCancel) els.confirmActionCancel.disabled = false;
                  els.confirmActionSubmit.disabled = false;
                  els.confirmActionSubmit.textContent = origSubmitText;
                  if (els.importPrefsBtn) els.importPrefsBtn.disabled = false;
                  if (els.confirmActionProgressWrap) els.confirmActionProgressWrap.classList.add('hidden');
                  if (els.confirmActionProgressFill) els.confirmActionProgressFill.style.width = '0%';
                  closeModal(els.confirmActionModal);
                }
              }

              const wasAborted = state.importPrefsAborted && abortedAt !== -1;
              state.importPrefsAborted = false;
              state.watchedBriefingLoaded = false;
              await loadProducts(false, { historyMode: 'none' });
              updateFilterUI();
              if (wasAborted) {
                const remain = syncEntries.length - abortedAt;
                showToast(
                  `설정 복원 중단됨: 성공 ${syncedCount}건, 실패 ${failedCount}건, 미처리 ${remain}건`,
                  'info',
                  { durationMs: 6000 }
                );
              } else if (failedCount > 0) {
                showToast(
                  `설정 복원 완료: 성공 ${syncedCount}건, 실패·미존재 ${failedCount}건 (${formatNameSummary(failedIds)})`,
                  syncedCount > 0 ? 'info' : 'error',
                  { durationMs: 6000 }
                );
              } else {
                showToast(
                  syncedCount > 0
                    ? `설정을 복원했습니다. (상품 설정·즐겨찾기 ${syncedCount}건 동기화)`
                    : '화면 설정을 복원했습니다.',
                  'success'
                );
              }
            },
          });
        } catch (err) {
          showToast(`설정 복원 실패: ${err.message}`, 'error');
        }
      });
    }

    // --- 차트 구간 드래그 줌 & 초기화 ---
    if (els.chartTouchZoomBtn && els.chartCanvas) {
      els.chartTouchZoomBtn.addEventListener('click', () => {
        setTouchChartZoom(!state.touchChartZoomEnabled);
      });
    }
    if (els.resetChartZoomBtn) {
      els.resetChartZoomBtn.addEventListener('click', () => {
        if (!state.chartZoom) return;
        state.chartZoom = null;
        state.chartDragSelection = null;
        if (state.selectedHistory) {
          renderChart(state.selectedHistory);
          renderHistoryTable(state.selectedHistory);
        }
      });
    }
    if (els.chartCanvas) {
      const getCanvasRelPoint = (evt) => {
        const rect = els.chartCanvas.getBoundingClientRect();
        return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
      };
      const isInsidePlotArea = (x, y) => {
        const area = state.chart?.chartArea;
        if (!area) return false;
        return x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
      };
      let activeChartPointerId = null;
      els.chartCanvas.addEventListener('pointerdown', (evt) => {
        if (evt.pointerType === 'touch' && !state.touchChartZoomEnabled) return;
        if ((evt.pointerType === 'mouse' && evt.button !== 0) || !state.chart?.chartArea) return;
        const { x: relX, y: relY } = getCanvasRelPoint(evt);
        if (!isInsidePlotArea(relX, relY)) return;
        activeChartPointerId = evt.pointerId;
        try {
          els.chartCanvas.setPointerCapture(evt.pointerId);
        } catch {
          // 일부 환경에서 pointer capture 미지원 시 무시
        }
        state.isChartDragging = true;
        state.chartJustDragged = false;
        state.chartDragSelection = { startPx: relX, endPx: relX };
      });
      els.chartCanvas.addEventListener('pointermove', (evt) => {
        if (!state.isChartDragging || evt.pointerId !== activeChartPointerId || !state.chartDragSelection || !state.chart?.chartArea) return;
        const { x } = getCanvasRelPoint(evt);
        const relX = Math.max(state.chart.chartArea.left, Math.min(state.chart.chartArea.right, x));
        state.chartDragSelection.endPx = relX;
        state.chart.draw();
      });
      const finishChartDrag = (evt) => {
        if (!state.isChartDragging) return;
        if (evt && activeChartPointerId !== null && evt.pointerId !== activeChartPointerId) return;
        if (activeChartPointerId !== null) {
          try {
            if (els.chartCanvas.hasPointerCapture?.(activeChartPointerId)) {
              els.chartCanvas.releasePointerCapture(activeChartPointerId);
            }
          } catch {
            // 무시
          }
        }
        activeChartPointerId = null;
        state.isChartDragging = false;
        const sel = state.chartDragSelection;
        state.chartDragSelection = null;
        if (!sel || !state.chart?.scales?.x) return;

        const dragDist = Math.abs(sel.endPx - sel.startPx);
        if (dragDist >= 14) {
          state.chartJustDragged = true;
          const xScale = state.chart.scales.x;
          const v1 = xScale.getValueForPixel(Math.min(sel.startPx, sel.endPx));
          const v2 = xScale.getValueForPixel(Math.max(sel.startPx, sel.endPx));
          if (Number.isFinite(v1) && Number.isFinite(v2) && v2 - v1 >= 60 * 1000) {
            state.chartZoom = { min: v1, max: v2 };
            if (state.touchChartZoomEnabled) {
              setTouchChartZoom(false);
            }
            if (state.selectedHistory) {
              renderChart(state.selectedHistory);
              renderHistoryTable(state.selectedHistory);
            }
            setTimeout(() => { state.chartJustDragged = false; }, 0);
            return;
          }
          showToast('1분 이상 구간을 드래그해 확대할 수 있습니다.', 'info');
          setTimeout(() => { state.chartJustDragged = false; }, 0);
        }
        state.chart.draw();
      };
      els.chartCanvas.addEventListener('pointerup', finishChartDrag);
      els.chartCanvas.addEventListener('pointercancel', finishChartDrag);
      els.chartCanvas.addEventListener('dblclick', (evt) => {
        if (!state.chartZoom) return;
        const { x, y } = getCanvasRelPoint(evt);
        if (!isInsidePlotArea(x, y)) return;
        state.chartZoom = null;
        state.chartDragSelection = null;
        if (state.selectedHistory) {
          renderChart(state.selectedHistory);
          renderHistoryTable(state.selectedHistory);
        }
      });
    }

    // 원클릭 복사 (상품코드 / URL) 및 헤더 더보기 메뉴
    const copyCurrentCode = () => {
      const code = state.selectedHistory?.product?.product_id;
      if (code) {
        copyToClipboard(code, `상품코드 ${code} 복사됨`);
      }
    };
    els.copyCodeBtn.addEventListener('click', copyCurrentCode);

    els.copyUrlBtn.addEventListener('click', () => {
      closeMoreMenu();
      const url = state.selectedHistory?.product?.url;
      if (url) {
        copyToClipboard(url, '마켓컬리 상품 URL을 복사했습니다.');
      }
    });

    if (els.detailMoreBtn && els.detailMoreMenu) {
      els.detailMoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleActionMenu(els.detailMoreMenu, els.detailMoreBtn, 'more');
      });
      const handleOutsideMoreMenu = (e) => {
        if (!e.target.closest('.action-menu-wrap')) {
          closeMoreMenu();
        }
      };
      document.addEventListener('click', handleOutsideMoreMenu);
      document.addEventListener('pointerdown', handleOutsideMoreMenu);
    }

    // CSV 내보내기 (상품 목록 / 가격 변동 이력)
    els.exportProductsBtn.addEventListener('click', () => {
      const visible = getVisibleProducts();
      if (!exportProductsToCSV(visible, `kurly-products-${state.status}`)) return;
      showToast(`${visible.length}개 상품 목록을 CSV로 내보냈습니다.`, 'success');
    });

    els.exportHistoryBtn.addEventListener('click', () => {
      const p = state.selectedHistory?.product;
      if (!p || !state.lastHistoryRows.length) return;
      const headers = ['일시(KST)', '구분', '판매상태', '실구매가', '정가', '할인율(%)', '직전대비변동액', '직전대비변동률(%)'];
      const rows = state.lastHistoryRows.map((pt) => [
        formatKSTDateTime(pt.recorded_at),
        (pt.changeMeta || reasonLabel(pt.reason)).text,
        pt.is_unavailable ? '판매 종료' : '판매 중',
        pt.is_unavailable ? '' : pt.effective_price,
        pt.is_unavailable ? '' : pt.price,
        pt.is_unavailable ? '' : pt.discount_rate,
        pt.is_unavailable || pt.delta == null ? '' : pt.delta,
        pt.is_unavailable || pt.deltaPct == null ? '' : pt.deltaPct,
      ]);
      downloadCSV(`kurly-history-${p.product_id}-${state.range}-${getTodayStamp()}.csv`, headers, rows);
      showToast(`가격 변동 이력 ${rows.length}건을 CSV로 내보냈습니다.`, 'success');
    });

    if (els.exportChartPngBtn) {
      els.exportChartPngBtn.addEventListener('click', () => {
        const p = state.selectedHistory?.product;
        if (!p || !state.chart) return;
        exportChartPNG(state.chart, `kurly-chart-${p.product_id}-${state.range}-${getTodayStamp()}.png`);
        showToast('차트 이미지를 PNG로 저장했습니다.', 'success');
      });
    }

    if (els.exportComparePngBtn) {
      els.exportComparePngBtn.addEventListener('click', () => {
        if (!state.compareChart) return;
        exportChartPNG(state.compareChart, `kurly-compare-${state.compareRange}-${getTodayStamp()}.png`);
        showToast('비교 차트 이미지를 PNG로 저장했습니다.', 'success');
      });
    }

    if (els.exportCompareCsvBtn) {
      els.exportCompareCsvBtn.addEventListener('click', () => {
        const items = state.compareItems || [];
        if (items.length === 0) return;
        const headers = ['상품코드', '상품명', '판매상태', '현재실구매가', '할인율(%)', '역대최저가', '최저가대비격차', '기간평균가', '변동횟수'];
        const rows = items.map((data) => {
          const p = data.product || {};
          const stats = data.period_stats || {};
          const gap = formatLowestGap(p);
          const gapText = !p.is_unavailable && p.is_lowest_now ? '최저가 일치' : (gap ? gap.text : '');
          return [
            p.product_id || '',
            p.name || '',
            p.is_unavailable ? '판매 종료' : '판매 중',
            p.is_unavailable ? '' : p.effective_price,
            p.is_unavailable ? '' : p.discount_rate,
            p.lowest_price > 0 ? p.lowest_price : '',
            gapText,
            stats.avg_price > 0 ? stats.avg_price : '',
            stats.change_count || 0,
          ];
        });
        downloadCSV(`kurly-compare-${state.compareRange}-${getTodayStamp()}.csv`, headers, rows);
        showToast(`비교 요약 ${rows.length}건을 CSV로 내보냈습니다.`, 'success');
      });
    }

    // --- 모달 공통 관리 (포커스 트랩 + 포커스 복귀) ---
    const openModal = (modalEl, initialFocusEl = null, returnFocusEl = null) => {
      if (!modalEl) return;
      const activeEl = returnFocusEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      let fallbackReturn = activeEl;
      if (activeEl && els.settingsMenu?.contains(activeEl)) {
        fallbackReturn = els.settingsMenuBtn;
      } else if (activeEl && els.detailMoreMenu?.contains(activeEl)) {
        fallbackReturn = els.detailMoreBtn;
      } else if (activeEl && els.collectStatusPopover?.contains(activeEl)) {
        fallbackReturn = els.collectStatusBadge;
      }
      closeAllPopovers();
      state.lastFocusedEl = fallbackReturn;
      modalEl.classList.remove('hidden');
      updateOverlayScrollLock();
      const targetFocus =
        initialFocusEl ||
        modalEl.querySelector('input:not([disabled]):not(.hidden), textarea:not([disabled]):not(.hidden), select:not([disabled]):not(.hidden), button:not([disabled]):not(.modal-close):not(.hidden), .modal-close:not([disabled])');
      if (targetFocus) {
        requestAnimationFrame(() => targetFocus.focus());
      }
    };

    const cancelPendingLookup = () => {
      if (state.lookupAbort) {
        state.lookupAbort.abort();
        state.lookupAbort = null;
      }
      if (els.lookupBtn) {
        els.lookupBtn.disabled = false;
        els.lookupBtn.textContent = '상품 조회';
      }
    };

    const closeModal = (modalEl) => {
      if (!modalEl || modalEl.classList.contains('hidden')) return;
      if (modalEl === els.addModal && state.isBulkAdding) return;
      if (modalEl === els.removeModal && state.isRemoving) return;
      if (modalEl === els.confirmActionModal && state.isImportingPrefs) return;
      modalEl.classList.add('hidden');
      updateOverlayScrollLock();
      if (modalEl === els.addModal) {
        cancelPendingLookup();
      }
      if (modalEl === els.confirmActionModal) {
        state.pendingConfirmAction = null;
        state.pendingConfirmKeepOpen = false;
        if (els.confirmActionProgressWrap) els.confirmActionProgressWrap.classList.add('hidden');
      }
      if (modalEl === els.compareModal) {
        if (state.compareAbort) {
          state.compareAbort.abort();
          state.compareAbort = null;
        }
        state.compareItems = [];
        if (els.exportCompareCsvBtn) els.exportCompareCsvBtn.disabled = true;
        if (els.exportComparePngBtn) els.exportComparePngBtn.disabled = true;
        if (state.compareChart) {
          state.compareChart.destroy();
          state.compareChart = null;
        }
      }
      if (!getOpenModal() && state.lastFocusedEl && document.contains(state.lastFocusedEl)) {
        state.lastFocusedEl.focus();
        state.lastFocusedEl = null;
      }
    };

    const openConfirmModal = ({ title, message, submitLabel = '확인', submitClass = 'btn-primary', keepOpenOnConfirm = false, onConfirm }) => {
      els.confirmActionTitle.textContent = title || '작업 확인';
      els.confirmActionMsg.textContent = message || '';
      els.confirmActionSubmit.textContent = submitLabel;
      els.confirmActionSubmit.className = `btn ${submitClass}`;
      els.confirmActionSubmit.disabled = false;
      if (els.confirmActionCancel) els.confirmActionCancel.disabled = false;
      const modalCloseBtn = els.confirmActionModal?.querySelector('.modal-close');
      if (modalCloseBtn) modalCloseBtn.disabled = false;
      if (els.confirmActionProgressWrap) els.confirmActionProgressWrap.classList.add('hidden');
      if (els.confirmActionProgressFill) els.confirmActionProgressFill.style.width = '0%';
      state.pendingConfirmAction = onConfirm;
      state.pendingConfirmKeepOpen = Boolean(keepOpenOnConfirm);
      openModal(els.confirmActionModal, els.confirmActionSubmit);
    };

    if (els.confirmActionAbortBtn) {
      els.confirmActionAbortBtn.addEventListener('click', () => {
        if (!state.isImportingPrefs) return;
        state.importPrefsAborted = true;
        els.confirmActionAbortBtn.disabled = true;
        els.confirmActionAbortBtn.textContent = '중단 중...';
        if (state.importPrefsController) {
          state.importPrefsController.abort();
        }
      });
    }

    els.confirmActionSubmit.addEventListener('click', () => {
      const action = state.pendingConfirmAction;
      const keepOpen = state.pendingConfirmKeepOpen;
      if (!keepOpen) {
        closeModal(els.confirmActionModal);
      }
      if (typeof action === 'function') {
        action();
      }
    });

    els.shortcutHelpBtn.addEventListener('click', () => {
      closeSettingsMenu();
      openModal(els.shortcutModal, null, els.settingsMenuBtn);
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.closeModal);
        if (target) closeModal(target);
      });
    });

    [els.addModal, els.removeModal, els.confirmActionModal, els.shortcutModal, els.compareModal, els.bulkPrefsModal].forEach((modalEl) => {
      if (!modalEl) return;
      let backdropPointerDown = false;
      modalEl.addEventListener('pointerdown', (e) => {
        backdropPointerDown = e.target === modalEl;
      });
      modalEl.addEventListener('click', (e) => {
        if (backdropPointerDown && e.target === modalEl) {
          closeModal(modalEl);
        }
        backdropPointerDown = false;
      });
    });

    // 전역 키보드 단축키 (/, ?, v, b, r, n, 1~6, Esc, ↑/↓, 모달 Tab 트랩)
    document.addEventListener('keydown', (e) => {
      const isLoginOpen = Boolean(els.loginOverlay && !els.loginOverlay.classList.contains('hidden'));
      if (els.appShell.classList.contains('hidden') && !isLoginOpen) return;

      const activeModal = getOpenModal();
      const focusTrapContainer = activeModal || (state.tableDrawerOpen ? els.detailPanel : null);
      if (focusTrapContainer && e.key === 'Tab') {
        const focusables = Array.from(
          focusTrapContainer.querySelectorAll(
            'button:not([disabled]):not(.hidden), input:not([disabled]):not(.hidden), textarea:not([disabled]):not(.hidden), select:not([disabled]):not(.hidden), a[href], [tabindex]:not([tabindex="-1"]):not([disabled])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (!focusTrapContainer.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          } else if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (isImeComposing(e)) return;

      if (e.key === 'Escape') {
        if (isLoginOpen) return;
        if (state.isChartDragging) {
          state.isChartDragging = false;
          state.chartDragSelection = null;
          if (state.chart) state.chart.draw();
          return;
        }
        if (activeModal) {
          closeModal(activeModal);
          return;
        }
        if (els.settingsMenu && !els.settingsMenu.classList.contains('hidden')) {
          closeSettingsMenu();
          els.settingsMenuBtn?.focus();
          return;
        }
        if (els.collectStatusPopover && !els.collectStatusPopover.classList.contains('hidden')) {
          closeCollectPopover();
          els.collectStatusBadge?.focus();
          return;
        }
        if (els.detailMoreMenu && !els.detailMoreMenu.classList.contains('hidden')) {
          closeMoreMenu();
          els.detailMoreBtn?.focus();
          return;
        }
        if (els.targetPriceForm && !els.targetPriceForm.classList.contains('hidden')) {
          els.targetPriceForm.classList.add('hidden');
          if (els.editTargetPriceBtn) {
            els.editTargetPriceBtn.classList.remove('hidden');
            els.editTargetPriceBtn.focus();
          }
          return;
        }
        if (els.addTagForm && !els.addTagForm.classList.contains('hidden')) {
          els.addTagForm.classList.add('hidden');
          if (els.addTagBtn) {
            els.addTagBtn.classList.remove('hidden');
            els.addTagBtn.focus();
          }
          return;
        }
        if (state.tableDrawerOpen) {
          closeTableDrawer();
          return;
        }
        if (document.activeElement === els.searchInput) {
          if (els.searchInput.value.trim() || state.query) {
            clearTimeout(state.searchTimer);
            state.query = '';
            els.searchInput.value = '';
            updateSearchClearBtn();
            loadProducts(false, { historyMode: 'replace', refreshDetail: false, resetScroll: true });
          } else {
            els.searchInput.blur();
          }
          return;
        }
        if (state.bulkMode && !state.isBulkProcessing) {
          exitBulkMode();
        }
        return;
      }

      if (activeModal || isLoginOpen) return;

      const tag = document.activeElement?.tagName;
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) return;

      if (state.isBulkProcessing) return;

      if (e.key === '/') {
        if (state.tableDrawerOpen) return;
        e.preventDefault();
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        openModal(els.shortcutModal);
        return;
      }

      const lowerKey = e.key.toLowerCase();
      if (!e.repeat && !e.shiftKey && (lowerKey === 'v' || e.code === 'KeyV')) {
        if (state.tableDrawerOpen) return;
        e.preventDefault();
        const nextView = state.view === 'split' ? 'table' : state.view === 'table' ? 'feed' : 'split';
        setViewMode(nextView);
        return;
      }
      if (!e.repeat && !e.shiftKey && (lowerKey === 'b' || e.code === 'KeyB')) {
        if (state.tableDrawerOpen) return;
        e.preventDefault();
        els.bulkModeBtn.click();
        return;
      }
      if (!e.repeat && !e.shiftKey && (lowerKey === 'r' || e.code === 'KeyR')) {
        if (state.tableDrawerOpen) return;
        e.preventDefault();
        els.refreshBtn.click();
        return;
      }
      if (!e.repeat && !e.shiftKey && (lowerKey === 'n' || e.code === 'KeyN')) {
        if (state.tableDrawerOpen) return;
        e.preventDefault();
        els.openAddModalBtn.click();
        return;
      }
      if (RANGE_SHORTCUT_MAP[e.key]) {
        if ((state.view === 'table' || state.view === 'feed') && !state.tableDrawerOpen) return;
        e.preventDefault();
        state.range = RANGE_SHORTCUT_MAP[e.key];
        updateFilterUI();
        syncUrlState('push');
        if (state.selectedProductId) {
          selectProduct(state.selectedProductId, { historyMode: 'none' });
        }
        return;
      }

      const visible = getDisplayOrderedProducts();
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && visible.length > 0) {
        e.preventDefault();
        const curIdx = visible.findIndex((p) => p.product_id === state.selectedProductId);
        let nextIdx = 0;
        if (curIdx === -1) {
          if (state.tableDrawerOpen && state.lastDrawerIndex >= 0) {
            nextIdx = e.key === 'ArrowDown'
              ? Math.max(0, Math.min(visible.length - 1, state.lastDrawerIndex))
              : Math.max(0, Math.min(visible.length - 1, state.lastDrawerIndex - 1));
          } else {
            nextIdx = e.key === 'ArrowDown' ? 0 : visible.length - 1;
          }
        } else {
          nextIdx = e.key === 'ArrowDown'
            ? Math.min(visible.length - 1, curIdx + 1)
            : Math.max(0, curIdx - 1);
        }
        const nextProduct = visible[nextIdx];
        if (!nextProduct) return;

        if (state.view === 'split') {
          if (nextProduct.product_id !== state.selectedProductId) {
            selectProduct(nextProduct.product_id, { historyMode: 'replace' });
          }
          const itemNode = els.productList.querySelector(`.product-item[data-product-id="${CSS.escape(nextProduct.product_id)}"]`);
          if (itemNode) {
            itemNode.scrollIntoView({ block: 'nearest' });
            itemNode.focus({ preventScroll: true });
          }
        } else {
          if (state.tableDrawerOpen && nextProduct.product_id !== state.selectedProductId) {
            selectProduct(nextProduct.product_id, { historyMode: 'replace' });
          } else {
            state.selectedProductId = nextProduct.product_id;
            highlightSelectedItem();
          }
          const targetNode = state.view === 'feed'
            ? els.productFeedWrap?.querySelector(`.feed-card[data-product-id="${CSS.escape(nextProduct.product_id)}"]`)
            : els.productsTableTbody?.querySelector(`tr[data-product-id="${CSS.escape(nextProduct.product_id)}"]`);
          if (targetNode) {
            targetNode.scrollIntoView({ block: 'nearest' });
            if (!state.tableDrawerOpen) {
              targetNode.focus({ preventScroll: true });
            }
          }
        }
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && !state.tableDrawerOpen && state.selectedProductId && !document.activeElement?.closest('button, a, input')) {
        const exists = visible.some((p) => p.product_id === state.selectedProductId);
        if (exists) {
          if (state.bulkMode && e.key === ' ') {
            e.preventDefault();
            toggleBulkSelection(state.selectedProductId, !state.bulkSelectedIds.has(state.selectedProductId), e.shiftKey);
          } else if (e.key === 'Enter' && (state.view === 'table' || state.view === 'feed')) {
            e.preventDefault();
            openTableDrawer(state.selectedProductId);
          }
        }
      }
    });

    // 1. 새 상품 등록 모달 (단건 + 다건 일괄 등록 탭)
    const parseBulkInputs = (raw) => {
      const tokens = String(raw || '')
        .split(/[\r\n,\t\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const seenIds = new Set();
      const items = [];
      let duplicateCount = 0;
      let invalidCount = 0;

      for (const token of tokens) {
        const norm = normalizeKurlyInput(token);
        if (!norm.valid) {
          invalidCount++;
          continue;
        }
        if (seenIds.has(norm.productId)) {
          duplicateCount++;
          continue;
        }
        seenIds.add(norm.productId);
        items.push(norm.productId);
      }

      return { items, duplicateCount, invalidCount };
    };

    const extractKurlyInputsFromText = (text) => {
      const cleanedText = String(text || '').replace(/^\uFEFF/, '');
      const lines = cleanedText.split(/\r?\n/);
      const seen = new Set();
      const extracted = [];

      const pushIfValid = (token, requireUrl = false) => {
        const norm = normalizeKurlyInput(token);
        if (!norm.valid) return false;
        if (requireUrl && /^\d+$/.test(String(token || '').trim())) return false;
        // 일반 텍스트/CSV에서 '0', '1' 같은 상태 플래그 숫자가 오인되지 않도록 4자리 이상만 허용
        if (/^\d+$/.test(norm.productId) && norm.productId.length < 4) return false;
        if (!seen.has(norm.productId)) {
          seen.add(norm.productId);
          extracted.push(norm.productId);
        }
        return true;
      };

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.includes(',')) {
          const firstCell = line.split(',')[0].replace(/^["']|["']$/g, '').trim();
          if (pushIfValid(firstCell)) continue;
          // 다중 컬럼 CSV에서 가격 등 일반 숫자가 상품코드로 오인되지 않도록 URL만 폴백 추출
          for (const tok of line.split(/[,\t\s]+/)) {
            pushIfValid(tok.replace(/^["']|["']$/g, ''), true);
          }
          continue;
        }
        for (const tok of line.split(/[\t\s]+/)) {
          pushIfValid(tok);
        }
      }
      return extracted;
    };

    const loadBulkFile = async (file) => {
      if (!file || state.isBulkAdding) return;
      try {
        const content = await file.text();
        const extracted = extractKurlyInputsFromText(content);
        if (extracted.length === 0) {
          showToast('파일에서 유효한 마켓컬리 상품 URL 또는 코드를 찾지 못했습니다.', 'error');
          return;
        }
        const existing = parseBulkInputs(els.bulkAddTextarea.value).items;
        const merged = Array.from(new Set([...existing, ...extracted]));
        els.bulkAddTextarea.value = merged.join('\n');
        state.bulkAddCompleted = false;
        els.confirmBulkAddBtn.textContent = '일괄 등록 시작';
        if (els.bulkRetryFailedBtn) els.bulkRetryFailedBtn.classList.add('hidden');
        updateBulkAddCountUI();
        showToast(`${file.name}에서 ${extracted.length}건의 상품 코드를 불러왔습니다.`, 'success');
      } catch {
        showToast('파일을 읽는 중 오류가 발생했습니다.', 'error');
      }
    };

    const syncSingleAddActionButtons = () => {
      const pv = state.lookupPreview;
      els.goToExistingBtn.classList.add('hidden');
      els.confirmResumeBtn.classList.add('hidden');
      els.confirmAddBtn.classList.remove('hidden');
      els.confirmAddBtn.disabled = true;

      if (!pv || pv.is_unavailable || !pv.name) {
        return;
      }
      if (pv.already_in_watch && pv.watch_enabled) {
        els.confirmAddBtn.classList.add('hidden');
        els.goToExistingBtn.classList.remove('hidden');
      } else if (pv.already_in_watch && !pv.watch_enabled) {
        els.confirmAddBtn.classList.add('hidden');
        els.confirmResumeBtn.classList.remove('hidden');
      } else {
        els.confirmAddBtn.disabled = false;
      }
    };

    const setAddTab = (tab) => {
      if (state.isBulkAdding) return;
      state.addTab = tab;
      const isSingle = tab === 'single';

      els.tabSingleAdd.classList.toggle('active', isSingle);
      els.tabSingleAdd.setAttribute('aria-selected', isSingle ? 'true' : 'false');
      els.tabBulkAdd.classList.toggle('active', !isSingle);
      els.tabBulkAdd.setAttribute('aria-selected', isSingle ? 'false' : 'true');

      els.singleAddPanel.classList.toggle('hidden', !isSingle);
      els.bulkAddPanel.classList.toggle('hidden', isSingle);
      els.keepAddingLabel.classList.toggle('hidden', !isSingle);

      if (isSingle) {
        if (els.stopBulkAddBtn) els.stopBulkAddBtn.classList.add('hidden');
        els.confirmBulkAddBtn.classList.add('hidden');
        syncSingleAddActionButtons();
        els.addProductInput.focus();
      } else {
        els.goToExistingBtn.classList.add('hidden');
        els.confirmResumeBtn.classList.add('hidden');
        els.confirmAddBtn.classList.add('hidden');
        els.confirmBulkAddBtn.classList.remove('hidden');
        els.bulkAddTextarea.focus();
      }
    };

    const updateBulkAddCountUI = () => {
      const { items, duplicateCount, invalidCount } = parseBulkInputs(els.bulkAddTextarea.value);
      const parts = [`유효 입력 ${items.length}건`];
      if (duplicateCount > 0) parts.push(`중복 ${duplicateCount}건 제외`);
      if (invalidCount > 0) parts.push(`형식 오류 ${invalidCount}건`);
      els.bulkAddCount.textContent = parts.join(' · ');
      els.confirmBulkAddBtn.disabled = state.isBulkAdding || state.bulkAddCompleted || items.length === 0;
    };

    const resetBulkAddPanel = () => {
      state.bulkAddCompleted = false;
      state.bulkAddAborted = false;
      state.bulkAddController = null;
      state.bulkFailedInputs = [];
      els.bulkAddTextarea.value = '';
      els.bulkAddCount.textContent = '유효 입력 0건';
      els.bulkAddProgress.textContent = '';
      els.bulkAddResults.innerHTML = '';
      els.bulkAddResults.classList.add('hidden');
      if (els.bulkRetryFailedBtn) els.bulkRetryFailedBtn.classList.add('hidden');
      if (els.stopBulkAddBtn) els.stopBulkAddBtn.classList.add('hidden');
      els.confirmBulkAddBtn.disabled = true;
      els.confirmBulkAddBtn.textContent = '일괄 등록 시작';
    };

    if (els.bulkFileBtn && els.bulkFileInput) {
      els.bulkFileBtn.addEventListener('click', () => {
        if (state.isBulkAdding) return;
        els.bulkFileInput.value = '';
        els.bulkFileInput.click();
      });
      els.bulkFileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) loadBulkFile(file);
      });
    }

    if (els.bulkAddTextarea) {
      els.bulkAddTextarea.addEventListener('dragover', (e) => {
        e.preventDefault();
        els.bulkAddTextarea.classList.add('is-dragover');
      });
      els.bulkAddTextarea.addEventListener('dragleave', () => {
        els.bulkAddTextarea.classList.remove('is-dragover');
      });
      els.bulkAddTextarea.addEventListener('drop', (e) => {
        e.preventDefault();
        els.bulkAddTextarea.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) loadBulkFile(file);
      });
    }

    if (els.stopBulkAddBtn) {
      els.stopBulkAddBtn.addEventListener('click', () => {
        if (!state.isBulkAdding) return;
        state.bulkAddAborted = true;
        els.stopBulkAddBtn.disabled = true;
        els.stopBulkAddBtn.textContent = '중단 중...';
        if (state.bulkAddController) {
          state.bulkAddController.abort();
        }
      });
    }

    const resetAddModal = () => {
      cancelPendingLookup();
      state.lookupPreview = null;
      state.lookupInput = '';
      els.addProductInput.value = '';
      els.addModalError.classList.add('hidden');
      els.lookupPreview.classList.add('hidden');
      els.goToExistingBtn.classList.add('hidden');
      els.confirmResumeBtn.classList.add('hidden');
      els.confirmAddBtn.disabled = true;
      els.confirmAddBtn.classList.remove('hidden');
      if (els.addTargetPriceInput) els.addTargetPriceInput.value = '';
      if (els.addTagsInput) els.addTagsInput.value = '';
      if (els.addPrefsDetails) els.addPrefsDetails.open = false;
    };

    els.tabSingleAdd.addEventListener('click', () => setAddTab('single'));
    els.tabBulkAdd.addEventListener('click', () => setAddTab('bulk'));

    els.bulkAddTextarea.addEventListener('input', () => {
      state.bulkAddCompleted = false;
      els.confirmBulkAddBtn.textContent = '일괄 등록 시작';
      if (els.bulkRetryFailedBtn) els.bulkRetryFailedBtn.classList.add('hidden');
      updateBulkAddCountUI();
    });

    if (els.bulkRetryFailedBtn) {
      els.bulkRetryFailedBtn.addEventListener('click', () => {
        if (state.isBulkAdding || !state.bulkFailedInputs.length) return;
        els.bulkAddTextarea.value = state.bulkFailedInputs.join('\n');
        state.bulkFailedInputs = [];
        state.bulkAddCompleted = false;
        els.bulkRetryFailedBtn.classList.add('hidden');
        els.bulkAddProgress.textContent = '';
        els.bulkAddResults.innerHTML = '';
        els.bulkAddResults.classList.add('hidden');
        els.confirmBulkAddBtn.textContent = '일괄 등록 시작';
        updateBulkAddCountUI();
        els.bulkAddTextarea.focus();
      });
    }

    els.confirmBulkAddBtn.addEventListener('click', async () => {
      const { items } = parseBulkInputs(els.bulkAddTextarea.value);
      if (items.length === 0 || state.isBulkAdding || state.bulkAddCompleted) return;

      state.isBulkAdding = true;
      state.bulkAddAborted = false;
      state.bulkFailedInputs = [];
      els.confirmBulkAddBtn.disabled = true;
      els.bulkAddTextarea.disabled = true;
      els.tabSingleAdd.disabled = true;
      const addCloseBtns = els.addModal ? Array.from(els.addModal.querySelectorAll('.modal-close, [data-close-modal="add-product-modal"]')) : [];
      addCloseBtns.forEach((b) => { b.disabled = true; });
      if (els.bulkFileBtn) els.bulkFileBtn.disabled = true;
      if (els.stopBulkAddBtn) {
        els.stopBulkAddBtn.disabled = false;
        els.stopBulkAddBtn.textContent = '중단';
        els.stopBulkAddBtn.classList.remove('hidden');
        requestAnimationFrame(() => els.stopBulkAddBtn.focus());
      }
      if (els.bulkRetryFailedBtn) els.bulkRetryFailedBtn.classList.add('hidden');
      els.bulkAddResults.innerHTML = '';
      els.bulkAddResults.classList.remove('hidden');

      let addedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      let lastSuccessId = null;
      let pausedIdSet = null;
      let stoppedAtIndex = -1;

      const loadPausedIds = async () => {
        if (pausedIdSet) return pausedIdSet;
        pausedIdSet = new Set();
        for (const p of state.products || []) {
          if (!p.is_watched && p.in_watch_list) pausedIdSet.add(p.product_id);
        }
        if (state.status !== 'unwatched' && state.status !== 'all') {
          try {
            const res = await apiFetch(`/api/v1/price-history/${TASK_ID}/products?status=unwatched`);
            for (const p of res.data?.products || []) {
              if (!p.is_watched && p.in_watch_list) pausedIdSet.add(p.product_id);
            }
          } catch {
            // 보조 조회 실패 시 일반 중복 메시지로 폴백
          }
        }
        return pausedIdSet;
      };

      for (let i = 0; i < items.length; i++) {
        if (state.bulkAddAborted) {
          stoppedAtIndex = i;
          break;
        }
        const input = items[i];
        els.bulkAddProgress.textContent = `진행 중: ${i + 1} / ${items.length}`;
        els.confirmBulkAddBtn.textContent = `등록 중 (${i + 1}/${items.length})...`;

        let displayLabel = input;
        let statusText = '등록 완료';
        let badgeCls = 'badge-lowest';
        let isPausedConflict = false;

        const controller = new AbortController();
        state.bulkAddController = controller;

        try {
          if (i > 0) {
            await sleepWithSignal(RATE_LIMIT_THROTTLE_MS, controller.signal);
          }
          const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
            method: 'POST',
            signal: controller.signal,
            body: JSON.stringify({ input }),
          });
          addedCount++;
          const item = body.data?.item;
          const pv = body.data?.preview;
          const pid = item?.product_id || pv?.product_id || input;
          lastSuccessId = pid || lastSuccessId;
          const pName = pv?.name || item?.name;
          if (pName) {
            const priceStr = pv?.effective_price > 0 ? ` · ${formatKRW(pv.effective_price)}` : '';
            const rateStr = pv?.discount_rate > 0 ? ` (-${pv.discount_rate}%)` : '';
            displayLabel = `${pName} (#${pid})${priceStr}${rateStr}`;
          }
        } catch (err) {
          if (err.name === 'AbortError' || state.bulkAddAborted) {
            stoppedAtIndex = i;
            break;
          }
          if (err.status === 401) {
            state.isBulkAdding = false;
            state.bulkAddController = null;
            els.bulkAddTextarea.disabled = false;
            els.tabSingleAdd.disabled = false;
            addCloseBtns.forEach((b) => { b.disabled = false; });
            if (els.bulkFileBtn) els.bulkFileBtn.disabled = false;
            if (els.stopBulkAddBtn) els.stopBulkAddBtn.classList.add('hidden');
            els.confirmBulkAddBtn.textContent = '일괄 등록 시작';
            closeModal(els.addModal);
            return;
          }
          if (err.status === 409) {
            skippedCount++;
            const cached = state.allProductsCache.get(input);
            if (cached?.name) {
              displayLabel = `${cached.name} (#${input})`;
            }
            const paused = await loadPausedIds();
            if (paused.has(input)) {
              isPausedConflict = true;
              statusText = '감시 중지됨';
              badgeCls = 'badge-amber';
            } else {
              statusText = '이미 등록됨';
              badgeCls = 'badge-muted';
            }
          } else {
            failedCount++;
            state.bulkFailedInputs.push(input);
            statusText = err.message || '실패';
            badgeCls = 'badge-sale';
          }
        } finally {
          if (state.bulkAddController === controller) {
            state.bulkAddController = null;
          }
        }

        const row = document.createElement('div');
        row.className = 'bulk-result-item';
        const resumeBtnHtml = isPausedConflict
          ? `<button type="button" class="btn-inline bulk-resume-item-btn" data-resume-id="${escapeHtml(input)}">재개</button>`
          : '';
        row.innerHTML = `
          <span class="bulk-result-input" title="${escapeHtml(displayLabel)}">${escapeHtml(displayLabel)}</span>
          <div class="bulk-result-actions">
            ${resumeBtnHtml}
            <span class="badge ${badgeCls}">${escapeHtml(statusText)}</span>
          </div>`;
        els.bulkAddResults.appendChild(row);
        els.bulkAddResults.scrollTop = els.bulkAddResults.scrollHeight;
      }

      const wasAborted = state.bulkAddAborted && stoppedAtIndex !== -1;
      if (wasAborted) {
        const remaining = items.slice(stoppedAtIndex);
        state.bulkFailedInputs = Array.from(new Set([...state.bulkFailedInputs, ...remaining]));
      }

      state.isBulkAdding = false;
      state.bulkAddAborted = false;
      state.bulkAddController = null;
      state.bulkAddCompleted = true;
      els.bulkAddTextarea.disabled = false;
      els.tabSingleAdd.disabled = false;
      addCloseBtns.forEach((b) => { b.disabled = false; });
      if (els.bulkFileBtn) els.bulkFileBtn.disabled = false;
      if (els.stopBulkAddBtn) els.stopBulkAddBtn.classList.add('hidden');
      els.confirmBulkAddBtn.textContent = wasAborted ? '중단됨' : '등록 완료';
      els.confirmBulkAddBtn.disabled = true;

      if (wasAborted) {
        const remainingCount = items.length - stoppedAtIndex;
        els.bulkAddProgress.textContent = `중단됨: 성공 ${addedCount}건 · 중복 ${skippedCount}건 · 미처리 ${remainingCount}건`;
      } else {
        els.bulkAddProgress.textContent = `완료: 성공 ${addedCount}건 · 중복 ${skippedCount}건 · 실패 ${failedCount}건`;
      }

      if (els.bulkRetryFailedBtn && state.bulkFailedInputs.length > 0) {
        els.bulkRetryFailedBtn.textContent = wasAborted
          ? `미처리·실패 ${state.bulkFailedInputs.length}건만 남기기`
          : `실패 ${state.bulkFailedInputs.length}건만 남기기`;
        els.bulkRetryFailedBtn.classList.remove('hidden');
      }

      showToast(
        wasAborted
          ? `일괄 등록이 중단되었습니다. (성공 ${addedCount}건, 중복 ${skippedCount}건)`
          : `일괄 등록 완료: 성공 ${addedCount}건, 중복 ${skippedCount}건, 실패 ${failedCount}건`,
        failedCount > 0 && addedCount === 0 ? 'error' : 'success'
      );

      if (addedCount > 0) {
        if (lastSuccessId) {
          state.selectedProductId = lastSuccessId;
        }
        state.status = 'watched';
        state.query = '';
        state.pinnedOnly = false;
        state.targetReachedOnly = false;
        state.selectedTag = '';
        state.changed24h = false;
        state.priceDir = '';
        state.unavailableSub = 'all';
        state.unwatchedSub = 'all';
        state.clientSort = { key: '', dir: '' };
        if (state.bulkMode) state.bulkOnly = false;
        state.watchedBriefingLoaded = false;
        updateFilterUI();
        await loadProducts(false, { scrollSelected: true });
      }
    });

    els.bulkAddResults.addEventListener('click', async (e) => {
      const btn = e.target.closest('.bulk-resume-item-btn');
      if (!btn || btn.disabled || state.isBulkAdding) return;
      const targetId = btn.dataset.resumeId;
      if (!targetId) return;

      btn.disabled = true;
      btn.textContent = '재개 중...';
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(targetId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: true }),
        });
        syncProductWatchStateInCache(targetId, true, true);
        const actionsWrap = btn.closest('.bulk-result-actions');
        const badge = actionsWrap?.querySelector('.badge');
        if (badge) {
          badge.className = 'badge badge-lowest';
          badge.textContent = '감시 재개됨';
        }
        btn.remove();
        state.watchedBriefingLoaded = false;
        showToast(`상품 #${targetId} 감시를 재개했습니다.`, 'success');
        await loadProducts(false, { historyMode: 'none' });
      } catch (err) {
        if (err.status !== 401) {
          btn.disabled = false;
          btn.textContent = '재개';
          showToast(`감시 재개 실패: ${err.message}`, 'error');
        }
      }
    });

    els.openAddModalBtn.addEventListener('click', () => {
      resetAddModal();
      resetBulkAddPanel();
      setAddTab('single');
      openModal(els.addModal, els.addProductInput);
    });

    // 입력 변경 시 이전 미리보기 초기화 및 진행 중 조회 취소
    els.addProductInput.addEventListener('input', () => {
      cancelPendingLookup();
      if (state.lookupPreview && els.addProductInput.value.trim() !== state.lookupInput) {
        state.lookupPreview = null;
        els.lookupPreview.classList.add('hidden');
        els.goToExistingBtn.classList.add('hidden');
        els.confirmResumeBtn.classList.add('hidden');
        els.confirmAddBtn.classList.remove('hidden');
        els.confirmAddBtn.disabled = true;
      }
    });

    // 상품 즉시 조회(검증)
    const submitSingleAddActionOnEnter = (e) => {
      if (isImeComposing(e) || e.key !== 'Enter') return;
      if (!els.confirmAddBtn.classList.contains('hidden') && !els.confirmAddBtn.disabled) {
        e.preventDefault();
        els.confirmAddBtn.click();
      } else if (!els.confirmResumeBtn.classList.contains('hidden') && !els.confirmResumeBtn.disabled) {
        e.preventDefault();
        els.confirmResumeBtn.click();
      }
    };
    if (els.addTargetPriceInput) {
      els.addTargetPriceInput.addEventListener('input', () => els.addModalError.classList.add('hidden'));
      els.addTargetPriceInput.addEventListener('keydown', submitSingleAddActionOnEnter);
    }
    if (els.addTagsInput) {
      els.addTagsInput.addEventListener('input', () => els.addModalError.classList.add('hidden'));
      els.addTagsInput.addEventListener('keydown', submitSingleAddActionOnEnter);
    }

    els.lookupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rawInput = els.addProductInput.value.trim();
      if (!rawInput) {
        els.addModalError.textContent = '마켓컬리 상품 URL 또는 숫자 상품 코드를 입력해 주세요.';
        els.addModalError.classList.remove('hidden');
        els.addProductInput.focus();
        return;
      }

      if (state.lookupAbort) {
        state.lookupAbort.abort();
      }
      const controller = new AbortController();
      state.lookupAbort = controller;

      els.addModalError.classList.add('hidden');
      els.lookupPreview.classList.add('hidden');
      els.goToExistingBtn.classList.add('hidden');
      els.confirmResumeBtn.classList.add('hidden');
      els.confirmAddBtn.classList.remove('hidden');
      els.confirmAddBtn.disabled = true;
      els.lookupBtn.disabled = true;
      els.lookupBtn.textContent = '조회 중...';

      try {
        const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/lookup`, {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({ input: rawInput }),
        });
        if (state.lookupAbort !== controller) return;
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
          if (els.addPrefsDetails) els.addPrefsDetails.classList.add('hidden');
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
            if (els.addPrefsDetails) els.addPrefsDetails.classList.add('hidden');
            els.confirmAddBtn.classList.add('hidden');
            els.goToExistingBtn.classList.remove('hidden');
          } else if (pv.already_in_watch && !pv.watch_enabled) {
            els.previewNotice.textContent = '이미 등록되어 있으며 현재 감시 중지 상태입니다. 아래 버튼으로 바로 감시를 재개할 수 있습니다.';
            els.previewNotice.classList.remove('hidden');
            if (els.addPrefsDetails) els.addPrefsDetails.classList.remove('hidden');
            els.confirmAddBtn.classList.add('hidden');
            els.confirmResumeBtn.classList.remove('hidden');
          } else {
            els.previewNotice.classList.add('hidden');
            if (els.addPrefsDetails) els.addPrefsDetails.classList.remove('hidden');
            els.confirmAddBtn.disabled = false;
          }
        }

        els.lookupPreview.classList.remove('hidden');
        if (!els.confirmResumeBtn.classList.contains('hidden')) {
          requestAnimationFrame(() => els.confirmResumeBtn.focus());
        } else if (!els.goToExistingBtn.classList.contains('hidden')) {
          requestAnimationFrame(() => els.goToExistingBtn.focus());
        } else if (!els.confirmAddBtn.classList.contains('hidden') && !els.confirmAddBtn.disabled) {
          requestAnimationFrame(() => els.confirmAddBtn.focus());
        }
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (err.status !== 401) {
          els.addModalError.textContent = err.message;
          els.addModalError.classList.remove('hidden');
        }
      } finally {
        if (state.lookupAbort === controller) {
          state.lookupAbort = null;
          els.lookupBtn.disabled = false;
          els.lookupBtn.textContent = '상품 조회';
        }
      }
    });

    const resetFiltersForWatchedJump = () => {
      state.status = 'watched';
      state.query = '';
      state.pinnedOnly = false;
      state.targetReachedOnly = false;
      state.selectedTag = '';
      state.changed24h = false;
      state.priceDir = '';
      state.unavailableSub = 'all';
      state.unwatchedSub = 'all';
      state.clientSort = { key: '', dir: '' };
      if (state.bulkMode) state.bulkOnly = false;
    };

    // 이미 감시 중인 상품 상세로 바로 이동
    els.goToExistingBtn.addEventListener('click', async () => {
      const targetId = state.lookupPreview?.product_id;
      if (!targetId) return;
      closeModal(els.addModal);
      state.selectedProductId = targetId;
      resetFiltersForWatchedJump();
      updateFilterUI();
      await loadProducts(false, { scrollSelected: true, skipAutoDetail: true });
      if (state.view === 'table' || state.view === 'feed') {
        openTableDrawer(targetId);
      } else {
        await selectProduct(targetId);
      }
    });

    const parseAndValidateAddPrefs = () => {
      const rawTarget = (els.addTargetPriceInput?.value || '').trim();
      let targetPrice = 0;
      if (rawTarget !== '') {
        const parsedTarget = Number(rawTarget);
        if (!Number.isInteger(parsedTarget) || parsedTarget < 0 || parsedTarget > 100000000) {
          els.addModalError.textContent = '목표 구매가는 0원 이상 1억원 이하의 정수로 입력해 주세요.';
          els.addModalError.classList.remove('hidden');
          if (els.addPrefsDetails) els.addPrefsDetails.open = true;
          els.addTargetPriceInput?.focus();
          return { valid: false };
        }
        targetPrice = parsedTarget;
      }
      const addTags = (els.addTagsInput?.value || '')
        .split(',')
        .map((s) => s.trim().replace(/^#+/, '').trim())
        .filter(Boolean);
      const uniqueAddTags = Array.from(new Set(addTags));
      const tooLongAddTag = uniqueAddTags.find((t) => t.length > MAX_TAG_LENGTH);
      if (tooLongAddTag) {
        els.addModalError.textContent = `각 태그는 최대 ${MAX_TAG_LENGTH}자까지 입력할 수 있습니다. (${tooLongAddTag})`;
        els.addModalError.classList.remove('hidden');
        if (els.addPrefsDetails) els.addPrefsDetails.open = true;
        els.addTagsInput?.focus();
        return { valid: false };
      }
      if (uniqueAddTags.length > 10) {
        els.addModalError.textContent = '태그는 상품당 최대 10개까지 등록할 수 있습니다.';
        els.addModalError.classList.remove('hidden');
        if (els.addPrefsDetails) els.addPrefsDetails.open = true;
        els.addTagsInput?.focus();
        return { valid: false };
      }
      return { valid: true, targetPrice, tags: uniqueAddTags };
    };

    const saveAddPrefsIfProvided = async (productId, prefs, actionVerb = '등록') => {
      if (!prefs || (prefs.targetPrice <= 0 && prefs.tags.length === 0)) return;
      try {
        const prefBody = {};
        if (prefs.targetPrice > 0) prefBody.target_price = prefs.targetPrice;
        if (prefs.tags.length > 0) prefBody.tags = prefs.tags;
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(productId)}/preferences`, {
          method: 'PATCH',
          body: JSON.stringify(prefBody),
        });
      } catch (prefErr) {
        if (prefErr.status !== 401) {
          showToast(`상품은 ${actionVerb}되었으나 목표가·태그 저장에 실패했습니다: ${prefErr.message}`, 'info');
        }
      }
    };

    // 신규 상품 등록 확정
    els.confirmAddBtn.addEventListener('click', async () => {
      if (!state.lookupPreview) return;
      const prefs = parseAndValidateAddPrefs();
      if (!prefs.valid) return;

      const origAddText = els.confirmAddBtn.textContent;
      els.confirmAddBtn.disabled = true;
      els.confirmAddBtn.textContent = '등록 중...';
      if (els.lookupBtn) els.lookupBtn.disabled = true;
      if (els.tabBulkAdd) els.tabBulkAdd.disabled = true;
      els.addModalError.classList.add('hidden');

      try {
        const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
          method: 'POST',
          body: JSON.stringify({ input: state.lookupPreview.product_id }),
        });
        const newProductId = body.data?.item?.product_id || state.lookupPreview.product_id;

        await saveAddPrefsIfProvided(newProductId, prefs, '등록');

        showToast('새 감시 상품을 등록했습니다.', 'success');

        state.selectedProductId = newProductId;
        state.watchedBriefingLoaded = false;

        if (els.keepAddingCheckbox.checked) {
          state.status = 'watched';
          updateFilterUI();
          resetAddModal();
          els.addProductInput.focus();
          loadProducts(false);
        } else {
          resetFiltersForWatchedJump();
          updateFilterUI();
          closeModal(els.addModal);
          await loadProducts(false, { skipAutoDetail: true });
          if (state.view === 'table' || state.view === 'feed') {
            openTableDrawer(newProductId);
          } else {
            await selectProduct(newProductId);
          }
        }
      } catch (err) {
        if (err.status !== 401) {
          els.addModalError.textContent = err.message;
          els.addModalError.classList.remove('hidden');
        }
      } finally {
        els.confirmAddBtn.disabled = !state.lookupPreview;
        els.confirmAddBtn.textContent = origAddText;
        if (els.lookupBtn) els.lookupBtn.disabled = false;
        if (els.tabBulkAdd) els.tabBulkAdd.disabled = false;
      }
    });

    // 등록 모달에서 기존 중지 상품 바로 재개
    els.confirmResumeBtn.addEventListener('click', async () => {
      if (!state.lookupPreview) return;
      const prefs = parseAndValidateAddPrefs();
      if (!prefs.valid) return;

      const targetId = state.lookupPreview.product_id;
      const origResumeText = els.confirmResumeBtn.textContent;
      els.confirmResumeBtn.disabled = true;
      els.confirmResumeBtn.textContent = '재개 중...';
      if (els.lookupBtn) els.lookupBtn.disabled = true;
      if (els.tabBulkAdd) els.tabBulkAdd.disabled = true;
      els.addModalError.classList.add('hidden');
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(targetId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: true }),
        });
        await saveAddPrefsIfProvided(targetId, prefs, '재개');
        showToast('상품 감시를 다시 시작했습니다.', 'success');
        state.selectedProductId = targetId;
        state.watchedBriefingLoaded = false;

        if (els.keepAddingCheckbox.checked) {
          state.status = 'watched';
          updateFilterUI();
          resetAddModal();
          els.addProductInput.focus();
          loadProducts(false);
        } else {
          resetFiltersForWatchedJump();
          updateFilterUI();
          closeModal(els.addModal);
          await loadProducts(false, { skipAutoDetail: true });
          if (state.view === 'table' || state.view === 'feed') {
            openTableDrawer(targetId);
          } else {
            await selectProduct(targetId);
          }
        }
      } catch (err) {
        if (err.status !== 401) {
          els.addModalError.textContent = err.message;
          els.addModalError.classList.remove('hidden');
        }
      } finally {
        els.confirmResumeBtn.disabled = false;
        els.confirmResumeBtn.textContent = origResumeText;
        if (els.lookupBtn) els.lookupBtn.disabled = false;
        if (els.tabBulkAdd) els.tabBulkAdd.disabled = false;
      }
    });

    // 2. 감시 중지 / 재개 토글 버튼 (중지 시 실행 취소 토스트 제공)
    els.toggleWatchBtn.addEventListener('click', async () => {
      const p = state.selectedHistory?.product;
      if (!p) return;

      const nextEnabled = !p.is_watched;
      const targetId = p.product_id;
      const targetName = p.name || `상품 #${targetId}`;
      const origToggleText = els.toggleWatchBtn.textContent;
      els.toggleWatchBtn.disabled = true;
      els.toggleWatchBtn.textContent = nextEnabled ? '재개 중...' : '중지 중...';
      try {
        await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(targetId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        syncProductWatchStateInCache(targetId, nextEnabled, true);

        if (nextEnabled) {
          showToast('상품 감시를 재개했습니다.', 'success');
        } else {
          showToast(`'${targetName}' 감시를 중지했습니다.`, 'success', {
            actionLabel: '실행 취소',
            onAction: async () => {
              try {
                await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(targetId)}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ enabled: true }),
                });
                syncProductWatchStateInCache(targetId, true, true);
                showToast('감시 중지를 되돌렸습니다.', 'success');
                state.watchedBriefingLoaded = false;
                await loadProducts(false, { skipAutoDetail: true });
                if (state.selectedProductId === targetId && (state.view === 'split' || state.tableDrawerOpen)) {
                  await selectProduct(targetId, { historyMode: 'none' });
                }
              } catch (undoErr) {
                if (undoErr.status !== 401) {
                  showToast(`실행 취소 실패: ${undoErr.message}`, 'error');
                }
              }
            },
          });
        }
        state.watchedBriefingLoaded = false;
        await loadProducts(false, { skipAutoDetail: true });
        await selectProduct(targetId);
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        els.toggleWatchBtn.disabled = false;
        if (els.toggleWatchBtn.textContent === '재개 중...' || els.toggleWatchBtn.textContent === '중지 중...') {
          els.toggleWatchBtn.textContent = origToggleText;
        }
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
        syncProductWatchStateInCache(p.product_id, true, true);
        showToast('감시 목록에 다시 등록했습니다.', 'success');
        state.watchedBriefingLoaded = false;
        await loadProducts(false, { skipAutoDetail: true });
        await selectProduct(p.product_id, { historyMode: 'none' });
      } catch (err) {
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      } finally {
        els.readdWatchBtn.disabled = false;
        els.readdWatchBtn.textContent = '다시 감시 등록';
      }
    });

    // 4. 감시 대상 제거 모달 (단건/다건 공용 + 영구 삭제 안전장치)
    const updateRemoveGuard = () => {
      const isPermanent = els.deleteHistoryCheckbox.checked;
      const targets = state.removeTargets || [];
      const inWatchCount = targets.filter((p) => p.in_watch_list).length;
      const excludedCount = targets.length - inWatchCount;

      if (isPermanent) {
        els.deleteHistoryHint.textContent = '주의: 선택한 상품의 모든 과거 가격 변동 이력이 영구 삭제되며 복구할 수 없습니다.';
        els.deleteHistoryHint.classList.add('danger');
        els.removeConfirmGuard.classList.remove('hidden');
        els.confirmRemoveBtn.textContent = targets.length === 1 ? '이력 완전 삭제' : `${targets.length}건 이력 완전 삭제`;

        const token = state.removeRequiredToken;
        if (targets.length === 1) {
          els.removeConfirmLabel.textContent = `영구 삭제를 확인하려면 상품코드(${token})를 입력하세요.`;
          els.removeConfirmInput.placeholder = token;
        } else {
          els.removeConfirmLabel.textContent = `${targets.length}개 상품 이력을 영구 삭제하려면 '${token}'를 입력하세요.`;
          els.removeConfirmInput.placeholder = token;
        }
        els.confirmRemoveBtn.disabled = els.removeConfirmInput.value.trim() !== token;
      } else {
        if (targets.length > 1 && excludedCount > 0) {
          els.deleteHistoryHint.textContent = `체크하지 않으면 감시 목록의 ${inWatchCount}건만 감시 제외(이력 보존)되며, 이미 감시 제외된 ${excludedCount}건은 영구 삭제 방지를 위해 건너뜁니다.`;
        } else {
          els.deleteHistoryHint.textContent = "체크하지 않으면 감시 대상에서 제외되며, 과거 가격 그래프 이력은 '감시 종료' 탭에 그대로 보관됩니다.";
        }
        els.deleteHistoryHint.classList.remove('danger');
        els.removeConfirmGuard.classList.add('hidden');
        els.confirmRemoveBtn.textContent = targets.length === 1 ? '제거하기' : `${inWatchCount}건 감시 제외`;
        els.confirmRemoveBtn.disabled = false;
      }
    };

    const openRemoveModal = (targets) => {
      if (!targets || targets.length === 0) return;
      state.removeTargets = targets;
      state.removeRequiredToken = targets.length === 1 ? targets[0].product_id : '삭제';
      els.removeConfirmInput.value = '';
      els.removeModalError.classList.add('hidden');

      if (targets.length === 1) {
        const p = targets[0];
        els.removeModalDesc.innerHTML = `<strong id="remove-target-name">${escapeHtml(p.name || `상품 #${p.product_id}`)}</strong> (<span id="remove-target-code">${escapeHtml(p.product_id)}</span>) 상품을 감시 목록에서 제거합니다.`;
        if (els.removeTargetList) {
          els.removeTargetList.innerHTML = '';
          els.removeTargetList.classList.add('hidden');
        }
      } else {
        els.removeModalDesc.innerHTML = `선택한 <strong>${targets.length}개 상품</strong>을 감시 목록에서 일괄 제거합니다.`;
        if (els.removeTargetList) {
          els.removeTargetList.innerHTML = targets
            .map((p) => {
              const name = p.name || `상품 #${p.product_id}`;
              const statusBadge = p.is_watched
                ? '<span class="badge badge-brand">감시 중</span>'
                : p.in_watch_list
                  ? '<span class="badge badge-amber">감시 중지</span>'
                  : '<span class="badge badge-muted">감시 제외</span>';
              return `
                <div class="remove-target-row">
                  <div class="remove-target-main">
                    <span class="remove-target-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
                    <span class="remove-target-code">#${escapeHtml(p.product_id)}</span>
                  </div>
                  ${statusBadge}
                </div>`;
            })
            .join('');
          els.removeTargetList.classList.remove('hidden');
        }
      }

      const allExcluded = targets.every((p) => !p.in_watch_list);
      if (allExcluded) {
        els.deleteHistoryCheckbox.checked = true;
        els.deleteHistoryCheckbox.disabled = true;
        els.confirmRemoveBtn.textContent = targets.length === 1 ? '이력 완전 삭제' : `${targets.length}건 이력 완전 삭제`;
      } else {
        els.deleteHistoryCheckbox.checked = false;
        els.deleteHistoryCheckbox.disabled = false;
        els.confirmRemoveBtn.textContent = targets.length === 1 ? '제거하기' : `${targets.length}건 제거하기`;
      }

      updateRemoveGuard();
      openModal(els.removeModal, els.deleteHistoryCheckbox.checked ? els.removeConfirmInput : null);
    };

    els.deleteHistoryCheckbox.addEventListener('change', () => {
      updateRemoveGuard();
      if (els.deleteHistoryCheckbox.checked) {
        els.removeConfirmInput.focus();
      }
    });
    els.removeConfirmInput.addEventListener('input', updateRemoveGuard);
    els.removeConfirmInput.addEventListener('keydown', (e) => {
      if (isImeComposing(e)) return;
      if (e.key === 'Enter' && !els.confirmRemoveBtn.disabled) {
        e.preventDefault();
        els.confirmRemoveBtn.click();
      }
    });

    els.removeWatchBtn.addEventListener('click', () => {
      closeMoreMenu();
      const p = state.selectedHistory?.product;
      if (p) openRemoveModal([p]);
    });

    const setRemoveProgress = (visible, current = 0, total = 0, label = '') => {
      if (!els.removeProgressWrap) return;
      els.removeProgressWrap.classList.toggle('hidden', !visible);
      if (!visible) {
        if (els.removeProgressFill) els.removeProgressFill.style.width = '0%';
        if (els.removeAbortBtn) {
          els.removeAbortBtn.disabled = false;
          els.removeAbortBtn.textContent = '중단';
        }
        return;
      }
      const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
      if (els.removeProgressFill) els.removeProgressFill.style.width = `${pct}%`;
      if (els.removeProgressText) els.removeProgressText.textContent = label || `${current} / ${total}건 처리 중...`;
    };

    if (els.removeAbortBtn) {
      els.removeAbortBtn.addEventListener('click', () => {
        if (!state.isRemoving) return;
        state.removeAborted = true;
        els.removeAbortBtn.disabled = true;
        els.removeAbortBtn.textContent = '중단 중...';
        if (state.removeAbortController) {
          state.removeAbortController.abort();
        }
      });
    }

    const setRemoveModalLocked = (locked) => {
      state.isRemoving = locked;
      const closeBtn = els.removeModal.querySelector('.modal-close');
      if (closeBtn) closeBtn.disabled = locked;
      if (els.cancelRemoveBtn) els.cancelRemoveBtn.disabled = locked;
      els.removeConfirmInput.disabled = locked;
      if (locked) {
        els.deleteHistoryCheckbox.disabled = true;
        els.confirmRemoveBtn.disabled = true;
      } else {
        const allExcluded = (state.removeTargets || []).every((p) => !p.in_watch_list);
        els.deleteHistoryCheckbox.disabled = allExcluded;
      }
    };

    els.confirmRemoveBtn.addEventListener('click', async () => {
      const targets = state.removeTargets;
      if (!targets || targets.length === 0 || state.isRemoving) return;

      const deleteHistory = els.deleteHistoryCheckbox.checked;
      if (deleteHistory && els.removeConfirmInput.value.trim() !== state.removeRequiredToken) {
        return;
      }

      const origText = els.confirmRemoveBtn.textContent;
      els.removeModalError.classList.add('hidden');
      state.removeAborted = false;
      setRemoveModalLocked(true);
      if (targets.length === 1) {
        els.confirmRemoveBtn.textContent = '제거 중...';
      } else {
        setRemoveProgress(true, 0, targets.length, `0 / ${targets.length}건 처리 중...`);
      }

      let successCount = 0;
      let skippedCount = 0;
      let failCount = 0;
      let abortedAt = -1;
      let lastErrMsg = '';
      const failedNames = [];
      const deletedSelectedIds = new Set();
      const updatedSelectedIds = new Set();

      try {
        for (let i = 0; i < targets.length; i++) {
          if (state.removeAborted) {
            abortedAt = i;
            break;
          }
          const target = targets[i];
          if (!deleteHistory && !target.in_watch_list) {
            skippedCount++;
            state.bulkSelectedIds.delete(target.product_id);
            continue;
          }
          if (targets.length > 1) {
            els.confirmRemoveBtn.textContent = `처리 중 (${i + 1}/${targets.length})...`;
            setRemoveProgress(true, i, targets.length, `${i + 1} / ${targets.length}건 처리 중... (${target.name || target.product_id})`);
          }
          const controller = new AbortController();
          state.removeAbortController = controller;
          try {
            if (i > 0) {
              await sleepWithSignal(RATE_LIMIT_THROTTLE_MS, controller.signal);
            }
            await apiFetch(
              `/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(target.product_id)}?delete_history=${deleteHistory ? 'true' : 'false'}`,
              { method: 'DELETE', signal: controller.signal }
            );
            successCount++;
            state.bulkSelectedIds.delete(target.product_id);
            if (deleteHistory) {
              deletedSelectedIds.add(target.product_id);
            } else {
              updatedSelectedIds.add(target.product_id);
            }
            if (targets.length > 1) {
              setRemoveProgress(true, i + 1, targets.length, `${i + 1} / ${targets.length}건 처리 완료`);
            }
          } catch (err) {
            if (err.name === 'AbortError' || state.removeAborted) {
              abortedAt = i;
              break;
            }
            if (err.status === 401) {
              return;
            }
            failCount++;
            lastErrMsg = err.message;
            failedNames.push(target.name || target.product_id);
          } finally {
            if (state.removeAbortController === controller) {
              state.removeAbortController = null;
            }
          }
        }
      } finally {
        els.confirmRemoveBtn.textContent = origText;
        setRemoveProgress(false);
        setRemoveModalLocked(false);
      }

      const wasAborted = state.removeAborted && abortedAt !== -1;
      state.removeAborted = false;

      if (targets.length === 1 && failCount === 1 && !wasAborted) {
        els.removeModalError.textContent = lastErrMsg;
        els.removeModalError.classList.remove('hidden');
        updateRemoveGuard();
        return;
      }

      closeModal(els.removeModal);

      if (targets.length === 1) {
        const singleTarget = targets[0];
        if (deleteHistory) {
          showToast('상품과 과거 가격 이력을 완전히 삭제했습니다.', 'success');
        } else {
          showToast('감시 대상에서 제외했습니다. (과거 이력은 보관됨)', 'success', {
            actionLabel: '다시 등록',
            onAction: async () => {
              try {
                await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
                  method: 'POST',
                  body: JSON.stringify({ input: singleTarget.product_id }),
                });
                syncProductWatchStateInCache(singleTarget.product_id, true, true);
                showToast('감시 목록에 다시 등록했습니다.', 'success');
                state.watchedBriefingLoaded = false;
                await loadProducts(false);
                if (state.selectedProductId === singleTarget.product_id) {
                  await selectProduct(singleTarget.product_id);
                }
              } catch (undoErr) {
                if (undoErr.status !== 401) {
                  showToast(`다시 등록 실패: ${undoErr.message}`, 'error');
                }
              }
            },
          });
        }
      } else {
        const parts = [`성공 ${successCount}건`];
        if (skippedCount > 0) parts.push(`건너뜀 ${skippedCount}건`);
        if (failCount > 0) parts.push(`실패 ${failCount}건`);
        if (wasAborted) parts.push(`미처리 ${targets.length - abortedAt}건`);
        const failedDetail = failedNames.length > 0 ? ` (${formatNameSummary(failedNames)})` : '';
        const keepNote = failCount > 0 || wasAborted ? ' · 실패/미처리 항목은 선택 유지됨' : '';
        showToast(
          `${wasAborted ? '일괄 제거 중단됨' : '일괄 제거 완료'}: ${parts.join(', ')}${failedDetail}${keepNote}`,
          failCount > 0 ? 'error' : (wasAborted ? 'info' : 'success'),
          failCount > 0 || wasAborted ? { durationMs: 6000 } : undefined
        );
      }

      const curSelected = state.selectedProductId;
      state.watchedBriefingLoaded = false;
      if (updatedSelectedIds.size > 0) {
        updatedSelectedIds.forEach((id) => syncProductWatchStateInCache(id, false, false));
      }
      if (deletedSelectedIds.size > 0) {
        let pinnedChanged = false;
        deletedSelectedIds.forEach((id) => {
          state.allProductsCache.delete(id);
          if (state.pinnedIds.delete(id)) pinnedChanged = true;
        });
        if (pinnedChanged) savePinnedIds();
        if (Array.isArray(state.watchedBriefingProducts) && state.watchedBriefingProducts.length > 0) {
          state.watchedBriefingProducts = state.watchedBriefingProducts.filter((p) => !deletedSelectedIds.has(p.product_id));
        }
        const beforeTrayLen = state.compareTrayIds.length;
        state.compareTrayIds = state.compareTrayIds.filter((id) => !deletedSelectedIds.has(id));
        if (state.compareTrayIds.length !== beforeTrayLen) {
          renderCompareTray();
        }
      }
      if (state.bulkMode && state.bulkOnly && state.bulkSelectedIds.size === 0) {
        state.bulkOnly = false;
      }
      if (curSelected && deletedSelectedIds.has(curSelected)) {
        state.selectedProductId = null;
        state.selectedHistory = null;
        els.detailContent.classList.add('hidden');
        els.detailEmpty.classList.remove('hidden');
        if (state.tableDrawerOpen) {
          closeTableDrawer({ restoreFocus: false, syncUrl: false });
        }
        await loadProducts(true);
      } else {
        await loadProducts(false);
        if (curSelected && updatedSelectedIds.has(curSelected) && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
          await selectProduct(curSelected);
        }
      }
    });

    // 일괄 감시 중지 / 재개 / 제거 (확인 모달 + 진행률 바 + 중단 + 실패 항목 유지)
    const setBulkProgress = (visible, current = 0, total = 0, label = '') => {
      if (!els.bulkProgressWrap) return;
      els.bulkProgressWrap.classList.toggle('hidden', !visible);
      if (!visible) {
        if (els.bulkProgressFill) els.bulkProgressFill.style.width = '0%';
        if (els.bulkAbortBtn) {
          els.bulkAbortBtn.disabled = false;
          els.bulkAbortBtn.textContent = '중단';
        }
        return;
      }
      const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
      if (els.bulkProgressFill) els.bulkProgressFill.style.width = `${pct}%`;
      if (els.bulkProgressText) els.bulkProgressText.textContent = label || `${current} / ${total}건 처리 중...`;
    };

    if (els.bulkAbortBtn) {
      els.bulkAbortBtn.addEventListener('click', () => {
        if (!state.isBulkProcessing) return;
        state.bulkAborted = true;
        els.bulkAbortBtn.disabled = true;
        els.bulkAbortBtn.textContent = '중단 중...';
        if (state.bulkAbortController) {
          state.bulkAbortController.abort();
        }
      });
    }

    const runBulkToggle = (enabled, triggerBtn) => {
      const selectedItems = getSelectedProductsForBulk();
      const candidates = selectedItems.filter(
        (p) => enabled ? !p.is_watched : p.is_watched
      );
      if (candidates.length === 0 || state.isBulkProcessing) return;

      const actionLabel = enabled ? '감시 재개' : '감시 중지';
      openConfirmModal({
        title: `일괄 ${actionLabel} 확인`,
        message: `선택한 상품 중 ${candidates.length}건의 상태를 '${actionLabel}'로 변경하시겠습니까?`,
        submitLabel: `${candidates.length}건 ${actionLabel}`,
        submitClass: enabled ? 'btn-emerald' : 'btn-primary',
        onConfirm: async () => {
          state.isBulkProcessing = true;
          state.bulkAborted = false;
          updateBulkBar();
          setBulkProgress(true, 0, candidates.length, `0 / ${candidates.length}건 ${actionLabel} 중...`);
          const origText = triggerBtn.textContent;
          let successCount = 0;
          let abortedAt = -1;
          const failedNames = [];
          const touchedIds = new Set();

          for (let i = 0; i < candidates.length; i++) {
            if (state.bulkAborted) {
              abortedAt = i;
              break;
            }
            const p = candidates[i];
            const controller = new AbortController();
            state.bulkAbortController = controller;
            triggerBtn.textContent = `${i + 1}/${candidates.length} 처리 중...`;
            setBulkProgress(true, i, candidates.length, `${i + 1} / ${candidates.length}건 ${actionLabel} 중...`);
            try {
              if (i > 0) {
                await sleepWithSignal(RATE_LIMIT_THROTTLE_MS, controller.signal);
              }
              if (!p.in_watch_list && enabled) {
                await apiFetch(`/api/v1/watch-list/${TASK_ID}/products`, {
                  method: 'POST',
                  signal: controller.signal,
                  body: JSON.stringify({ input: p.product_id }),
                });
              } else {
                await apiFetch(`/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(p.product_id)}`, {
                  method: 'PATCH',
                  signal: controller.signal,
                  body: JSON.stringify({ enabled }),
                });
              }
              successCount++;
              syncProductWatchStateInCache(p.product_id, enabled, true);
              state.bulkSelectedIds.delete(p.product_id);
              touchedIds.add(p.product_id);
              setBulkProgress(true, i + 1, candidates.length, `${i + 1} / ${candidates.length}건 ${actionLabel} 완료`);
            } catch (err) {
              if (err.name === 'AbortError' || state.bulkAborted) {
                abortedAt = i;
                break;
              }
              if (err.status === 401) {
                state.isBulkProcessing = false;
                state.bulkAbortController = null;
                setBulkProgress(false);
                triggerBtn.textContent = origText;
                updateBulkBar();
                return;
              }
              failedNames.push(p.name || p.product_id);
            } finally {
              if (state.bulkAbortController === controller) {
                state.bulkAbortController = null;
              }
            }
          }

          const wasAborted = state.bulkAborted && abortedAt !== -1;
          state.isBulkProcessing = false;
          state.bulkAborted = false;
          state.bulkAbortController = null;
          setBulkProgress(false);
          triggerBtn.textContent = origText;
          updateBulkBar();

          if (wasAborted) {
            const remainCount = candidates.length - abortedAt;
            showToast(
              `일괄 ${actionLabel} 중단됨: 성공 ${successCount}건, 미처리 ${remainCount}건 (선택 상태 유지됨)`,
              'info',
              { durationMs: 5500 }
            );
          } else if (failedNames.length > 0) {
            showToast(
              `일괄 ${actionLabel}: 성공 ${successCount}건, 실패 ${failedNames.length}건 (${formatNameSummary(failedNames)}) · 실패 항목은 선택 유지됨`,
              'error',
              { durationMs: 6000 }
            );
          } else {
            showToast(`일괄 ${actionLabel} 완료: ${successCount}건 처리됨`, 'success');
          }

          const curSelected = state.selectedProductId;
          state.watchedBriefingLoaded = false;
          if (state.bulkMode && state.bulkOnly && state.bulkSelectedIds.size === 0) {
            state.bulkOnly = false;
          }
          await loadProducts(false);
          if (curSelected && touchedIds.has(curSelected) && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
            await selectProduct(curSelected);
          }
        },
      });
    };

    els.bulkPauseBtn.addEventListener('click', () => runBulkToggle(false, els.bulkPauseBtn));
    els.bulkResumeBtn.addEventListener('click', () => runBulkToggle(true, els.bulkResumeBtn));
    els.bulkRemoveBtn.addEventListener('click', () => {
      const targets = getSelectedProductsForBulk();
      openRemoveModal(targets);
    });

    if (els.bulkExportBtn) {
      els.bulkExportBtn.addEventListener('click', () => {
        const targets = getSelectedProductsForBulk();
        if (!exportProductsToCSV(targets, 'kurly-products-selected')) return;
        showToast(`선택한 ${targets.length}개 상품을 CSV로 내보냈습니다.`, 'success');
      });
    }

    // 일괄 태그·목표가 설정 모달
    const parseBulkPrefsTags = (raw) =>
      String(raw || '')
        .split(',')
        .map((s) => s.trim().replace(/^#+/, '').trim())
        .filter(Boolean);

    const updateBulkPrefsSubmitState = () => {
      if (!els.confirmBulkPrefsBtn) return;
      const parsedTags = parseBulkPrefsTags(els.bulkPrefsTagInput?.value);
      const targetMode = els.bulkPrefsTargetMode?.value || 'keep';
      const hasTags = parsedTags.length > 0;
      const hasTarget = targetMode !== 'keep';
      let targetValid = true;
      if (targetMode === 'custom') {
        const val = Number((els.bulkPrefsTargetCustom?.value || '').trim());
        targetValid = Number.isInteger(val) && val > 0 && val <= 100000000;
      }
      els.confirmBulkPrefsBtn.disabled = (!hasTags && !hasTarget) || !targetValid;
    };

    if (els.bulkPrefsBtn && els.bulkPrefsModal) {
      els.bulkPrefsBtn.addEventListener('click', () => {
        const targets = getSelectedProductsForBulk();
        if (targets.length === 0 || state.isBulkProcessing) return;
        state.bulkPrefsTagMode = 'add';
        els.bulkPrefsModal.querySelectorAll('[data-bulk-tag-mode]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.bulkTagMode === 'add');
        });
        if (els.bulkPrefsDesc) {
          els.bulkPrefsDesc.textContent = `선택한 ${targets.length}개 상품에 태그와 목표 구매가를 일괄 적용합니다.`;
        }
        if (els.bulkPrefsTagInput) els.bulkPrefsTagInput.value = '';
        if (els.bulkPrefsTargetMode) els.bulkPrefsTargetMode.value = 'keep';
        if (els.bulkPrefsTargetCustom) {
          els.bulkPrefsTargetCustom.value = '';
          els.bulkPrefsTargetCustom.classList.add('hidden');
        }
        if (els.bulkPrefsExistingTags) {
          const tagSet = new Set();
          targets.forEach((p) => (p.tags || []).forEach((t) => tagSet.add(t)));
          (state.products || []).forEach((p) => (p.tags || []).forEach((t) => tagSet.add(t)));
          if (tagSet.size > 0) {
            els.bulkPrefsExistingTags.innerHTML = Array.from(tagSet)
              .sort((a, b) => a.localeCompare(b, 'ko'))
              .slice(0, 20)
              .map((t) => `<button type="button" class="tag-chip" data-bulk-pick-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`)
              .join('');
            els.bulkPrefsExistingTags.classList.remove('hidden');
          } else {
            els.bulkPrefsExistingTags.innerHTML = '';
            els.bulkPrefsExistingTags.classList.add('hidden');
          }
        }
        updateBulkPrefsSubmitState();
        openModal(els.bulkPrefsModal, els.bulkPrefsTagInput);
      });

      els.bulkPrefsModal.querySelectorAll('[data-bulk-tag-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.bulkPrefsTagMode = btn.dataset.bulkTagMode === 'remove' ? 'remove' : 'add';
          els.bulkPrefsModal.querySelectorAll('[data-bulk-tag-mode]').forEach((b) => {
            b.classList.toggle('active', b.dataset.bulkTagMode === state.bulkPrefsTagMode);
          });
        });
      });

      if (els.bulkPrefsExistingTags) {
        els.bulkPrefsExistingTags.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-bulk-pick-tag]');
          if (!btn || !els.bulkPrefsTagInput) return;
          const tag = btn.dataset.bulkPickTag;
          const current = els.bulkPrefsTagInput.value
            .split(',')
            .map((s) => s.trim().replace(/^#+/, '').trim())
            .filter(Boolean);
          if (!current.includes(tag)) {
            current.push(tag);
            els.bulkPrefsTagInput.value = current.join(', ');
            updateBulkPrefsSubmitState();
          }
        });
      }

      if (els.bulkPrefsTagInput) {
        els.bulkPrefsTagInput.addEventListener('input', updateBulkPrefsSubmitState);
        els.bulkPrefsTagInput.addEventListener('keydown', (e) => {
          if (isImeComposing(e)) return;
          if (e.key === 'Enter' && !els.confirmBulkPrefsBtn.disabled) {
            e.preventDefault();
            els.confirmBulkPrefsBtn.click();
          }
        });
      }
      if (els.bulkPrefsTargetCustom) {
        els.bulkPrefsTargetCustom.addEventListener('input', updateBulkPrefsSubmitState);
        els.bulkPrefsTargetCustom.addEventListener('keydown', (e) => {
          if (isImeComposing(e)) return;
          if (e.key === 'Enter' && !els.confirmBulkPrefsBtn.disabled) {
            e.preventDefault();
            els.confirmBulkPrefsBtn.click();
          }
        });
      }
      if (els.bulkPrefsTargetMode) {
        els.bulkPrefsTargetMode.addEventListener('change', () => {
          const isCustom = els.bulkPrefsTargetMode.value === 'custom';
          if (els.bulkPrefsTargetCustom) {
            els.bulkPrefsTargetCustom.classList.toggle('hidden', !isCustom);
            if (isCustom) {
              els.bulkPrefsTargetCustom.focus();
            }
          }
          updateBulkPrefsSubmitState();
        });
      }

      if (els.confirmBulkPrefsBtn) {
        els.confirmBulkPrefsBtn.addEventListener('click', async () => {
          const targets = getSelectedProductsForBulk();
          if (targets.length === 0 || state.isBulkProcessing) return;

          const inputTags = (els.bulkPrefsTagInput?.value || '')
            .split(',')
            .map((s) => s.trim().replace(/^#+/, '').trim())
            .filter(Boolean);
          const tooLongBulkTag = inputTags.find((t) => t.length > MAX_TAG_LENGTH);
          if (tooLongBulkTag) {
            showToast(`각 태그는 최대 ${MAX_TAG_LENGTH}자까지 입력할 수 있습니다. (${tooLongBulkTag})`, 'error');
            return;
          }
          const tagMode = state.bulkPrefsTagMode;
          const targetMode = els.bulkPrefsTargetMode?.value || 'keep';
          const customPrice = Number((els.bulkPrefsTargetCustom?.value || '').trim());

          closeModal(els.bulkPrefsModal);
          state.isBulkProcessing = true;
          state.bulkAborted = false;
          updateBulkBar();
          setBulkProgress(true, 0, targets.length, `0 / ${targets.length}건 설정 적용 중...`);

          let successCount = 0;
          let skippedCount = 0;
          let abortedAt = -1;
          const failedNames = [];
          const truncatedNames = [];

          for (let i = 0; i < targets.length; i++) {
            if (state.bulkAborted) {
              abortedAt = i;
              break;
            }
            const p = targets[i];
            const payload = {};
            let isTagTruncated = false;
            if (inputTags.length > 0) {
              const curTags = Array.isArray(p.tags) ? p.tags : [];
              if (tagMode === 'remove') {
                payload.tags = curTags.filter((t) => !inputTags.includes(t));
              } else {
                const mergedTags = Array.from(new Set([...curTags, ...inputTags]));
                if (mergedTags.length > 10) {
                  isTagTruncated = true;
                }
                payload.tags = mergedTags.slice(0, 10);
              }
            }
            if (targetMode === 'clear') {
              payload.target_price = 0;
            } else if (targetMode === 'custom' && Number.isInteger(customPrice) && customPrice > 0) {
              payload.target_price = customPrice;
            } else if (targetMode === 'lowest') {
              const base = p.lowest_price > 0 ? p.lowest_price : p.effective_price;
              if (base > 0) payload.target_price = base;
            } else if (targetMode === 'lowest_minus_5') {
              const base = p.lowest_price > 0 ? p.lowest_price : p.effective_price;
              if (base > 0) payload.target_price = Math.max(100, Math.floor((base * 0.95) / 100) * 100);
            }

            if (payload.tags === undefined && payload.target_price === undefined) {
              skippedCount++;
              continue;
            }

            const controller = new AbortController();
            state.bulkAbortController = controller;
            setBulkProgress(true, i, targets.length, `${i + 1} / ${targets.length}건 설정 적용 중... (${p.name || p.product_id})`);
            try {
              if (i > 0) {
                await sleepWithSignal(RATE_LIMIT_THROTTLE_MS, controller.signal);
              }
              const res = await apiFetch(
                `/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(p.product_id)}/preferences`,
                {
                  method: 'PATCH',
                  signal: controller.signal,
                  body: JSON.stringify(payload),
                }
              );
              if (res?.data) {
                applyProductPrefsToLocalState(p.product_id, res.data);
              }
              successCount++;
              if (isTagTruncated) {
                truncatedNames.push(p.name || p.product_id);
              }
              state.bulkSelectedIds.delete(p.product_id);
            } catch (err) {
              if (err.name === 'AbortError' || state.bulkAborted) {
                abortedAt = i;
                break;
              }
              if (err.status === 401) {
                state.isBulkProcessing = false;
                state.bulkAbortController = null;
                setBulkProgress(false);
                updateBulkBar();
                return;
              }
              failedNames.push(p.name || p.product_id);
            } finally {
              if (state.bulkAbortController === controller) {
                state.bulkAbortController = null;
              }
            }
          }

          const wasAborted = state.bulkAborted && abortedAt !== -1;
          state.isBulkProcessing = false;
          state.bulkAborted = false;
          state.bulkAbortController = null;
          setBulkProgress(false);
          updateBulkBar();

          const parts = [`성공 ${successCount}건`];
          if (skippedCount > 0) parts.push(`건너뜀 ${skippedCount}건`);
          if (truncatedNames.length > 0) parts.push(`태그 10개 초과 일부 누락 ${truncatedNames.length}건 (${formatNameSummary(truncatedNames)})`);
          if (failedNames.length > 0) parts.push(`실패 ${failedNames.length}건 (${formatNameSummary(failedNames)})`);
          if (wasAborted) parts.push(`미처리 ${targets.length - abortedAt}건`);

          const hasWarning = failedNames.length > 0 || truncatedNames.length > 0 || wasAborted;
          showToast(
            `${wasAborted ? '일괄 설정 중단됨' : '일괄 태그·목표가 적용 완료'}: ${parts.join(', ')}`,
            failedNames.length > 0 ? 'error' : (truncatedNames.length > 0 || wasAborted ? 'info' : 'success'),
            hasWarning ? { durationMs: 6000 } : undefined
          );

          state.watchedBriefingLoaded = false;
          if (state.bulkMode && state.bulkOnly && state.bulkSelectedIds.size === 0) {
            state.bulkOnly = false;
          }
          const curSelected = state.selectedProductId;
          const touched = curSelected && targets.some((t) => t.product_id === curSelected);
          await loadProducts(false);
          if (touched && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
            await selectProduct(curSelected, { historyMode: 'none' });
          }
        });
      }
    }

    if (els.bulkRefreshBtn) {
      els.bulkRefreshBtn.addEventListener('click', () => {
        const targets = getSelectedProductsForBulk();
        if (targets.length === 0 || targets.length > MAX_BULK_REFRESH || state.isBulkProcessing) return;

        openConfirmModal({
          title: '선택 상품 실시간 갱신 확인',
          message: `선택한 ${targets.length}개 상품을 마켓컬리에서 즉시 조회해 DB 가격 이력에 반영하시겠습니까? (텔레그램 알림은 발송되지 않습니다.)`,
          submitLabel: `${targets.length}건 실시간 갱신`,
          submitClass: 'btn-primary',
          onConfirm: async () => {
            state.isBulkProcessing = true;
            state.bulkAborted = false;
            updateBulkBar();
            setBulkProgress(true, 0, targets.length, `0 / ${targets.length}건 실시간 확인 중...`);
            const origText = els.bulkRefreshBtn.textContent;
            let updatedCount = 0;
            let unchangedCount = 0;
            let abortedAt = -1;
            const failedNames = [];
            const refreshedIds = new Set();

            for (let i = 0; i < targets.length; i++) {
              if (state.bulkAborted) {
                abortedAt = i;
                break;
              }
              const p = targets[i];
              const controller = new AbortController();
              state.bulkAbortController = controller;
              els.bulkRefreshBtn.textContent = `${i + 1}/${targets.length} 확인 중...`;
              setBulkProgress(true, i, targets.length, `${i + 1} / ${targets.length}건 확인 중... (${p.name || p.product_id})`);
              try {
                if (i > 0) {
                  await sleepWithSignal(RATE_LIMIT_THROTTLE_MS, controller.signal);
                }
                const res = await apiFetch(
                  `/api/v1/watch-list/${TASK_ID}/products/${encodeURIComponent(p.product_id)}/refresh`,
                  { method: 'POST', signal: controller.signal }
                );
                state.bulkSelectedIds.delete(p.product_id);
                refreshedIds.add(p.product_id);
                if (res.data?.updated) {
                  updatedCount++;
                } else {
                  unchangedCount++;
                }
                setBulkProgress(true, i + 1, targets.length, `${i + 1} / ${targets.length}건 확인 완료`);
              } catch (err) {
                if (err.name === 'AbortError' || state.bulkAborted) {
                  abortedAt = i;
                  break;
                }
                if (err.status === 401) {
                  state.isBulkProcessing = false;
                  state.bulkAbortController = null;
                  setBulkProgress(false);
                  els.bulkRefreshBtn.textContent = origText;
                  updateBulkBar();
                  return;
                }
                failedNames.push(p.name || p.product_id);
              } finally {
                if (state.bulkAbortController === controller) {
                  state.bulkAbortController = null;
                }
              }
            }

            const wasAborted = state.bulkAborted && abortedAt !== -1;
            state.isBulkProcessing = false;
            state.bulkAborted = false;
            state.bulkAbortController = null;
            setBulkProgress(false);
            els.bulkRefreshBtn.textContent = origText;
            updateBulkBar();
            state.watchedBriefingLoaded = false;
            if (state.bulkMode && state.bulkOnly && state.bulkSelectedIds.size === 0) {
              state.bulkOnly = false;
            }

            const parts = [];
            if (updatedCount > 0) parts.push(`변동 반영 ${updatedCount}건`);
            if (unchangedCount > 0) parts.push(`변동 없음 ${unchangedCount}건`);
            if (failedNames.length > 0) parts.push(`실패 ${failedNames.length}건 (${formatNameSummary(failedNames)})`);
            if (wasAborted) parts.push(`미처리 ${targets.length - abortedAt}건`);

            showToast(
              `${wasAborted ? '일괄 실시간 갱신 중단됨' : '일괄 실시간 갱신 완료'}: ${parts.join(', ')}${failedNames.length > 0 || wasAborted ? ' · 실패/미처리 항목은 선택 유지됨' : ''}`,
              failedNames.length > 0 ? 'error' : (wasAborted ? 'info' : 'success'),
              failedNames.length > 0 || wasAborted ? { durationMs: 6000 } : undefined
            );

            const curSelected = state.selectedProductId;
            await loadProducts(false, { historyMode: 'none' });
            if (curSelected && refreshedIds.has(curSelected) && (state.view === 'split' || state.tableDrawerOpen) && !getVisibleProducts().some((p) => p.product_id === curSelected)) {
              await selectProduct(curSelected, { historyMode: 'none' });
            }
          },
        });
      });
    }

    // 플로팅 비교함 트레이 & 다중 상품 비교 모달 (2~4건)
    const toggleCompareTrayItem = (productId) => {
      if (!productId) return;
      const idx = state.compareTrayIds.indexOf(productId);
      if (idx >= 0) {
        state.compareTrayIds.splice(idx, 1);
        showToast('비교함에서 제거했습니다.', 'info');
      } else {
        if (state.compareTrayIds.length >= 4) {
          showToast('비교함에는 최대 4개 상품까지 담을 수 있습니다.', 'error');
          return;
        }
        state.compareTrayIds.push(productId);
        showToast(`비교함에 담았습니다 (${state.compareTrayIds.length}/4).`, 'success');
      }
      renderCompareTray();
    };

    if (els.compareTrayNames) {
      els.compareTrayNames.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('.compare-tray-chip-remove');
        if (!removeBtn) return;
        const removeId = removeBtn.dataset.trayRemoveId;
        if (!removeId) return;
        state.compareTrayIds = state.compareTrayIds.filter((id) => id !== removeId);
        renderCompareTray();
      });
    }

    if (els.detailCompareBtn) {
      els.detailCompareBtn.addEventListener('click', () => {
        const p = state.selectedHistory?.product;
        if (p) toggleCompareTrayItem(p.product_id);
      });
    }

    if (els.compareQuickAddInput && els.compareQuickAddList && els.compareQuickAddBtn) {
      const resolveCompareQuickAddId = () => {
        const raw = (els.compareQuickAddInput.value || '').trim();
        if (!raw) return '';
        const options = Array.from(els.compareQuickAddList.options);
        const matchedOpt = options.find((opt) => opt.value === raw);
        if (matchedOpt?.dataset?.productId) return matchedOpt.dataset.productId;
        const codeMatch = raw.match(/#?(\d{4,})/);
        if (codeMatch) {
          const candidateId = codeMatch[1];
          if (options.some((opt) => opt.dataset?.productId === candidateId)) {
            return candidateId;
          }
        }
        const lowerRaw = raw.toLowerCase();
        const partialMatches = options.filter((opt) => (opt.value || '').toLowerCase().includes(lowerRaw));
        if (partialMatches.length === 1 && partialMatches[0].dataset?.productId) {
          return partialMatches[0].dataset.productId;
        }
        return '';
      };
      const syncQuickAddBtn = () => {
        const addId = resolveCompareQuickAddId();
        els.compareQuickAddBtn.disabled = !addId || state.compareProductIds.includes(addId) || state.compareProductIds.length >= 4;
      };
      els.compareQuickAddInput.addEventListener('input', syncQuickAddBtn);
      els.compareQuickAddInput.addEventListener('change', syncQuickAddBtn);
      els.compareQuickAddInput.addEventListener('keydown', (e) => {
        if (isImeComposing(e)) return;
        if (e.key === 'Enter' && !els.compareQuickAddBtn.disabled) {
          e.preventDefault();
          els.compareQuickAddBtn.click();
        }
      });
      els.compareQuickAddBtn.addEventListener('click', async () => {
        const addId = resolveCompareQuickAddId();
        if (!addId || state.compareProductIds.includes(addId) || state.compareProductIds.length >= 4) return;
        const origText = els.compareQuickAddBtn.textContent;
        els.compareQuickAddBtn.disabled = true;
        els.compareQuickAddBtn.textContent = '추가 중...';
        try {
          const res = await apiFetch(
            `/api/v1/price-history/${TASK_ID}/products/${encodeURIComponent(addId)}?range=${encodeURIComponent(state.compareRange)}`
          );
          if (!res?.data) {
            throw new Error('상품 데이터를 찾을 수 없습니다.');
          }
          if (!state.compareProductIds.includes(addId)) {
            state.compareProductIds.push(addId);
            state.compareItems.push(res.data);
          }
          if (state.compareSource === 'tray' && !state.compareTrayIds.includes(addId) && state.compareTrayIds.length < 4) {
            state.compareTrayIds.push(addId);
            renderCompareTray();
          }
          renderCompareModal();
        } catch (err) {
          if (err.status === 401) {
            state.reauthNeedsCompareReload = true;
          } else {
            showToast(`비교 상품 추가 실패: ${err.message}`, 'error');
          }
        } finally {
          els.compareQuickAddBtn.textContent = origText;
          syncQuickAddBtn();
        }
      });
    }

    if (els.compareTrayClearBtn) {
      els.compareTrayClearBtn.addEventListener('click', () => {
        state.compareTrayIds = [];
        renderCompareTray();
      });
    }

    if (els.compareTrayOpenBtn) {
      els.compareTrayOpenBtn.addEventListener('click', () => {
        if (state.compareTrayIds.length < 2) return;
        state.compareSource = 'tray';
        state.compareProductIds = state.compareTrayIds.slice(0, 4);
        state.compareRange = state.range;
        openModal(els.compareModal);
        loadCompareData(state.compareProductIds);
      });
    }

    const loadCompareData = async (productIds) => {
      if (!productIds || productIds.length < 2) return;
      if (state.compareAbort) {
        state.compareAbort.abort();
      }
      const controller = new AbortController();
      state.compareAbort = controller;

      state.compareItems = [];
      if (els.exportCompareCsvBtn) els.exportCompareCsvBtn.disabled = true;
      if (els.exportComparePngBtn) els.exportComparePngBtn.disabled = true;
      document.querySelectorAll('.compare-range-btn').forEach((btn) => {
        const active = btn.dataset.compareRange === state.compareRange;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      els.compareError.classList.add('hidden');
      els.compareContent.classList.add('hidden');
      if (els.compareQuickAddRow) els.compareQuickAddRow.classList.add('hidden');
      els.compareLoading.classList.remove('hidden');

      try {
        const results = await Promise.all(
          productIds.map((id) =>
            apiFetch(
              `/api/v1/price-history/${TASK_ID}/products/${encodeURIComponent(id)}?range=${encodeURIComponent(state.compareRange)}`,
              { signal: controller.signal }
            ).then((res) => res.data)
          )
        );
        if (state.compareAbort !== controller) return;
        state.compareItems = results.filter(Boolean);
        els.compareLoading.classList.add('hidden');
        els.compareContent.classList.remove('hidden');
        renderCompareModal();
      } catch (err) {
        if (err.name === 'AbortError') return;
        els.compareLoading.classList.add('hidden');
        if (err.status === 401) {
          state.reauthNeedsCompareReload = true;
        } else {
          const msg = `비교 데이터를 불러오지 못했습니다: ${err.message}`;
          if (els.compareErrorMsg) {
            els.compareErrorMsg.textContent = msg;
          } else {
            els.compareError.textContent = msg;
          }
          els.compareError.classList.remove('hidden');
        }
      } finally {
        if (state.compareAbort === controller) {
          state.compareAbort = null;
        }
      }
    };

    if (els.retryCompareBtn) {
      els.retryCompareBtn.addEventListener('click', () => {
        if (state.compareProductIds.length >= 2) {
          loadCompareData(state.compareProductIds);
        }
      });
    }

    if (els.bulkCompareBtn) {
      els.bulkCompareBtn.addEventListener('click', () => {
        const targets = getSelectedProductsForBulk();
        if (targets.length < 2 || targets.length > 4) return;
        state.compareSource = 'bulk';
        state.compareProductIds = targets.map((p) => p.product_id);
        state.compareRange = state.range;
        openModal(els.compareModal);
        loadCompareData(state.compareProductIds);
      });
    }

    document.querySelectorAll('.compare-range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRange = btn.dataset.compareRange;
        if (!VALID_RANGES.has(nextRange) || state.compareRange === nextRange) return;
        state.compareRange = nextRange;
        document.querySelectorAll('.compare-range-btn').forEach((b) => {
          const active = b.dataset.compareRange === nextRange;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (state.compareProductIds.length >= 2) {
          loadCompareData(state.compareProductIds);
        }
      });
    });

    [els.compareModePrice, els.compareModePct].forEach((btn) => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.compareMode;
        if ((nextMode !== 'price' && nextMode !== 'pct') || state.compareMode === nextMode) return;
        state.compareMode = nextMode;
        if (state.compareItems.length >= 2) {
          renderCompareModal();
        }
      });
    });

    if (els.compareTbody) {
      els.compareTbody.addEventListener('keydown', (e) => {
        if ((e.key !== 'Enter' && e.key !== ' ') || e.target.closest('button')) return;
        const row = e.target.closest('tr[data-product-id]');
        if (!row) return;
        e.preventDefault();
        row.click();
      });
      els.compareTbody.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('.compare-remove-btn');
        if (removeBtn) {
          e.stopPropagation();
          const removeId = removeBtn.dataset.compareRemoveId;
          if (!removeId || state.compareItems.length <= 2) return;
          const prevIdx = state.compareProductIds.indexOf(removeId);
          state.compareItems = state.compareItems.filter((item) => item?.product?.product_id !== removeId);
          state.compareProductIds = state.compareProductIds.filter((id) => id !== removeId);
          if (state.compareSource === 'tray') {
            state.compareTrayIds = state.compareTrayIds.filter((id) => id !== removeId);
            renderCompareTray();
          }
          renderCompareModal();
          requestAnimationFrame(() => {
            const btns = Array.from(els.compareTbody.querySelectorAll('.compare-remove-btn:not([disabled])'));
            const focusTarget = btns[Math.min(prevIdx, btns.length - 1)] || els.compareModal?.querySelector('[data-close-modal="compare-modal"]');
            focusTarget?.focus();
          });
          return;
        }
        const row = e.target.closest('tr[data-product-id]');
        if (!row) return;
        const targetId = row.dataset.productId;
        if (!targetId) return;
        closeModal(els.compareModal);
        if (state.view === 'table' || state.view === 'feed') {
          openTableDrawer(targetId, { historyMode: 'push' });
        } else {
          selectProduct(targetId, { historyMode: 'push', scrollOnMobile: true });
        }
        scrollSelectedIntoView();
      });
    }

    // 5. 지금 즉시 수집 실행 (확인 가드 + 경과 시간 + 작업 상태 폴링)
    const executeRunCollection = async () => {
      if (state.isCollecting) return;
      state.isCollecting = true;
      els.runCollectBtn.disabled = true;
      els.runCollectBtn.textContent = '수집 요청 중...';

      try {
        const body = await apiFetch(`/api/v1/watch-list/${TASK_ID}/run`, {
          method: 'POST',
        });
        const alreadyRunning = Boolean(body.data?.already_running);
        showToast(body.message || '가격 수집 작업을 시작했습니다.', alreadyRunning ? 'info' : 'success');
        startCollectPolling(alreadyRunning);
      } catch (err) {
        stopCollectPolling();
        if (err.status !== 401) {
          showToast(err.message, 'error');
        }
      }
    };

    els.runCollectBtn.addEventListener('click', () => {
      if (state.isCollecting) return;
      const watchedCount = state.summary?.total_watched_count ?? 0;
      const countText = watchedCount > 0 ? `활성 감시 중인 ${krwFmt.format(watchedCount)}개 상품의` : '전체 감시 상품의';
      openConfirmModal({
        title: '즉시 가격 수집 실행',
        message: `${countText} 현재 가격을 마켓컬리에서 즉시 수집합니다. 가격 변동이 감지되면 알림이 발송될 수 있습니다.`,
        submitLabel: '수집 실행',
        submitClass: 'btn-primary',
        onConfirm: executeRunCollection,
      });
    });

    // WAI-ARIA tablist 좌/우 화살표 키보드 내비게이션
    document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
      tablist.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const tabs = Array.from(tablist.querySelectorAll('[role="tab"]:not([disabled])')).filter((t) => t.offsetParent !== null);
        if (tabs.length < 2) return;
        const curIdx = tabs.indexOf(document.activeElement);
        if (curIdx === -1) return;
        e.preventDefault();
        const nextIdx = e.key === 'ArrowRight' ? (curIdx + 1) % tabs.length : (curIdx - 1 + tabs.length) % tabs.length;
        tabs[nextIdx].focus();
        tabs[nextIdx].click();
      });
    });

    if (els.scrollTopBtn) {
      const getActiveScrollContainer = () => {
        if (state.tableDrawerOpen) {
          return els.detailPanel && els.detailPanel.scrollTop > 280 ? els.detailPanel : null;
        }
        if (state.view === 'table' && els.productTableWrap && els.productTableWrap.scrollTop > 280) {
          return els.productTableWrap;
        }
        if (state.view === 'feed' && els.productFeedWrap && els.productFeedWrap.scrollTop > 280) {
          return els.productFeedWrap;
        }
        if (state.view === 'split' && els.productList && els.productList.scrollTop > 280) {
          return els.productList;
        }
        return null;
      };
      const updateScrollTopVisibility = () => {
        const show = state.tableDrawerOpen
          ? Boolean(getActiveScrollContainer())
          : window.scrollY > 360 || Boolean(getActiveScrollContainer());
        els.scrollTopBtn.classList.toggle('hidden', !show);
      };
      state.scrollTopBtnUpdater = updateScrollTopVisibility;
      window.addEventListener('scroll', updateScrollTopVisibility, { passive: true });
      [els.productList, els.productTableWrap, els.productFeedWrap, els.detailPanel].forEach((el) => {
        if (el) el.addEventListener('scroll', updateScrollTopVisibility, { passive: true });
      });
      els.scrollTopBtn.addEventListener('click', () => {
        const container = getActiveScrollContainer();
        if (container) {
          container.scrollTo({ top: 0, behavior: 'smooth' });
        }
        if (!state.tableDrawerOpen && window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }
  }

  initUserPrefs();
  initTheme();
  bindEvents();
  checkSession();
})();
