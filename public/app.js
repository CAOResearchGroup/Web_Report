(function () {
  'use strict';

  const MAX_DEPTH = 5;

  const state = {
    isAdmin: false,
    username: null,
    configured: true,
    treeNodes: [],
    nodesById: new Map(),
    childrenMap: new Map(),
    expandedIds: new Set(),
    searchQuery: '',
    selectedId: null,
    selectedNode: null,
    mode: 'welcome', // 'welcome' | 'read' | 'edit'
    editTargetId: null, // null = creating new, number = editing existing
    toastTimer: null,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const els = {
    btnToggleSidebar: $('btnToggleSidebar'),
    leftSidebar: $('leftSidebar'),
    sidebarBackdrop: $('sidebarBackdrop'),
    searchInput: $('searchInput'),
    btnClearSearch: $('btnClearSearch'),
    authBadge: $('authBadge'),
    btnOpenLogin: $('btnOpenLogin'),
    btnLogout: $('btnLogout'),
    nodeCountBadge: $('nodeCountBadge'),
    btnNewRoot: $('btnNewRoot'),
    treeContainer: $('treeContainer'),

    welcomeView: $('welcomeView'),
    btnWelcomeNew: $('btnWelcomeNew'),

    readerView: $('readerView'),
    breadcrumbNav: $('breadcrumbNav'),
    articleCategory: $('articleCategory'),
    articleUpdated: $('articleUpdated'),
    articleTitle: $('articleTitle'),
    adminArticleActions: $('adminArticleActions'),
    btnEditNode: $('btnEditNode'),
    btnAddChildNode: $('btnAddChildNode'),
    btnDeleteNode: $('btnDeleteNode'),
    purposeSection: $('purposeSection'),
    articlePurpose: $('articlePurpose'),
    videosSection: $('videosSection'),
    videosCount: $('videosCount'),
    videosGrid: $('videosGrid'),
    reportsSection: $('reportsSection'),
    reportsCount: $('reportsCount'),
    reportsList: $('reportsList'),
    papersSection: $('papersSection'),
    papersCount: $('papersCount'),
    papersList: $('papersList'),
    articleBody: $('articleBody'),
    childrenSection: $('childrenSection'),
    childrenCount: $('childrenCount'),
    childrenGrid: $('childrenGrid'),

    editorView: $('editorView'),
    editorHeading: $('editorHeading'),
    btnCancelEdit: $('btnCancelEdit'),
    btnSaveNode: $('btnSaveNode'),
    selectCategory: $('selectCategory'),
    inputNewCategory: $('inputNewCategory'),
    inputTitle: $('inputTitle'),
    selectParent: $('selectParent'),
    inputPurpose: $('inputPurpose'),
    inputSortOrder: $('inputSortOrder'),
    btnAddVideoRow: $('btnAddVideoRow'),
    videoRowsContainer: $('videoRowsContainer'),
    btnAddReportRow: $('btnAddReportRow'),
    reportRowsContainer: $('reportRowsContainer'),
    btnAddPaperRow: $('btnAddPaperRow'),
    paperRowsContainer: $('paperRowsContainer'),
    latexToolbar: $('latexToolbar'),
    editorSplit: $('editorSplit'),
    inputContent: $('inputContent'),
    editorPreview: $('editorPreview'),

    articleToc: $('articleToc'),

    loginModal: $('loginModal'),
    loginForm: $('loginForm'),
    loginError: $('loginError'),
    loginUsername: $('loginUsername'),
    loginPassword: $('loginPassword'),
    btnCloseLogin: $('btnCloseLogin'),
    btnCancelLogin: $('btnCancelLogin'),
    btnSubmitLogin: $('btnSubmitLogin'),

    deleteModal: $('deleteModal'),
    deleteModalMessage: $('deleteModalMessage'),
    btnCloseDelete: $('btnCloseDelete'),
    btnCancelDelete: $('btnCancelDelete'),
    btnConfirmDelete: $('btnConfirmDelete'),

    toast: $('toast'),
  };

  function showToast(msg, type = 'info') {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    els.toast.textContent = msg;
    els.toast.className = `toast ${type}`;
    els.toast.classList.remove('hidden');
    state.toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 3200);
  }

  async function apiFetch(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    };
    const res = await fetch(url, opts);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok) {
      const err = new Error(data.error || `Lỗi HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return isoStr;
      return `Cập nhật: ${d.toLocaleString('vi-VN')}`;
    } catch {
      return isoStr;
    }
  }

  function closeMobileSidebar() {
    els.leftSidebar.classList.remove('open');
    els.sidebarBackdrop.classList.add('hidden');
  }

  function openMobileSidebar() {
    els.leftSidebar.classList.add('open');
    els.sidebarBackdrop.classList.remove('hidden');
  }

  // Auth UI
  function updateAuthUI() {
    if (state.isAdmin) {
      els.authBadge.textContent = `Admin: ${state.username}`;
      els.authBadge.className = 'auth-badge admin';
      els.btnOpenLogin.classList.add('hidden');
      els.btnLogout.classList.remove('hidden');
      els.btnNewRoot.classList.remove('hidden');
      els.btnWelcomeNew.classList.remove('hidden');
      els.adminArticleActions.classList.remove('hidden');
    } else {
      els.authBadge.textContent = '';
      els.authBadge.className = 'auth-badge hidden';
      els.btnOpenLogin.classList.remove('hidden');
      els.btnLogout.classList.add('hidden');
      els.btnNewRoot.classList.add('hidden');
      els.btnWelcomeNew.classList.add('hidden');
      els.adminArticleActions.classList.add('hidden');
    }
  }

  async function refreshAuth() {
    try {
      const data = await apiFetch('/api/auth/me');
      state.isAdmin = Boolean(data.isAdmin);
      state.username = data.username || null;
      state.configured = data.configured !== false;
      updateAuthUI();
    } catch {
      state.isAdmin = false;
      updateAuthUI();
    }
  }

  // Tree data & rendering
  function indexTree(nodes) {
    state.treeNodes = nodes;
    state.nodesById = new Map();
    state.childrenMap = new Map();
    for (const n of nodes) {
      state.nodesById.set(n.id, n);
      const pKey = n.parent_id ?? null;
      if (!state.childrenMap.has(pKey)) state.childrenMap.set(pKey, []);
      state.childrenMap.get(pKey).push(n.id);
    }
    els.nodeCountBadge.textContent = String(nodes.length);
  }

  function computeVisibleSet(query) {
    if (!query) return null;
    const q = query.toLowerCase();
    const visible = new Set();
    for (const n of state.treeNodes) {
      const match =
        (n.category && n.category.toLowerCase().includes(q)) ||
        n.title.toLowerCase().includes(q) ||
        (n.purpose && n.purpose.toLowerCase().includes(q));
      if (match) {
        let cur = n;
        const guard = new Set();
        while (cur && !guard.has(cur.id)) {
          guard.add(cur.id);
          visible.add(cur.id);
          cur = cur.parent_id != null ? state.nodesById.get(cur.parent_id) : null;
        }
      }
    }
    return visible;
  }

  function renderTree() {
    const container = els.treeContainer;
    container.innerHTML = '';

    const roots = state.childrenMap.get(null) || [];
    if (roots.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty';
      empty.textContent = state.isAdmin
        ? 'Chưa có bài thực nghiệm nào. Bấm "+ Bài thực nghiệm mới" để bắt đầu.'
        : 'Chưa có bài thực nghiệm nào được tạo.';
      container.appendChild(empty);
      return;
    }

    const visibleSet = computeVisibleSet(state.searchQuery.trim());

    function buildNodeItem(id) {
      const node = state.nodesById.get(id);
      const subChildren = (state.childrenMap.get(id) || []).filter(
        (cid) => !visibleSet || visibleSet.has(cid)
      );
      const hasChildren = subChildren.length > 0;
      const isExpanded = Boolean(visibleSet) || state.expandedIds.has(id);

      const li = document.createElement('li');

      const row = document.createElement('div');
      row.className = `tree-row${state.selectedId === id ? ' active' : ''}`;
      row.dataset.id = String(id);

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `tree-toggle${hasChildren ? '' : ' leaf'}`;
      toggleBtn.textContent = hasChildren ? (isExpanded ? '▾' : '▸') : '•';
      if (hasChildren) {
        toggleBtn.title = isExpanded ? 'Thu gọn' : 'Mở rộng';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.expandedIds.has(id)) {
            state.expandedIds.delete(id);
          } else {
            state.expandedIds.add(id);
          }
          renderTree();
        });
      }

      const label = document.createElement('span');
      label.className = 'tree-label';
      label.textContent = node.title;
      label.title = node.title;

      const badges = document.createElement('span');
      badges.className = 'tree-badges';
      if (node.video_count > 0) {
        const b = document.createElement('span');
        b.textContent = `🎬${node.video_count}`;
        b.title = `${node.video_count} video Google Drive`;
        badges.appendChild(b);
      }
      if (node.report_count > 0) {
        const b = document.createElement('span');
        b.textContent = `📋${node.report_count}`;
        b.title = `${node.report_count} báo cáo`;
        badges.appendChild(b);
      }
      if (node.paper_count > 0) {
        const b = document.createElement('span');
        b.textContent = `📄${node.paper_count}`;
        b.title = `${node.paper_count} bài báo`;
        badges.appendChild(b);
      }

      row.appendChild(toggleBtn);
      row.appendChild(label);
      row.appendChild(badges);

      row.addEventListener('click', () => {
        closeMobileSidebar();
        navigateToNode(id);
      });

      li.appendChild(row);
      if (hasChildren && isExpanded) {
        li.appendChild(buildBranch(id));
      }
      return li;
    }

    function buildBranch(parentId) {
      const childIds = state.childrenMap.get(parentId) || [];
      const ul = document.createElement('ul');
      ul.className = parentId === null ? 'tree-list' : 'tree-children';

      for (const id of childIds) {
        if (visibleSet && !visibleSet.has(id)) continue;
        ul.appendChild(buildNodeItem(id));
      }
      return ul;
    }

    const visibleRootIds = roots.filter((id) => !visibleSet || visibleSet.has(id));
    if (visibleRootIds.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tree-empty';
      empty.textContent = 'Không tìm thấy bài thực nghiệm khớp từ khóa.';
      container.appendChild(empty);
      return;
    }

    const hasCategories = visibleRootIds.some((id) => {
      const cat = state.nodesById.get(id)?.category;
      return Boolean(cat && cat.trim());
    });

    if (!hasCategories) {
      container.appendChild(buildBranch(null));
      return;
    }

    // Group visible root nodes by category (preserving order, uncategorized under "Khác" at the end)
    const groups = new Map();
    const uncategorized = [];
    for (const id of visibleRootIds) {
      const cat = (state.nodesById.get(id)?.category || '').trim();
      if (!cat) {
        uncategorized.push(id);
      } else {
        if (!groups.has(cat)) groups.set(cat, []);
        groups.get(cat).push(id);
      }
    }
    if (uncategorized.length > 0) {
      groups.set('Khác', uncategorized);
    }

    for (const [catName, ids] of groups.entries()) {
      const groupWrap = document.createElement('div');
      groupWrap.className = 'tree-group';

      const heading = document.createElement('div');
      heading.className = 'tree-group-title';
      heading.textContent = catName;
      groupWrap.appendChild(heading);

      const ul = document.createElement('ul');
      ul.className = 'tree-list';
      for (const id of ids) {
        ul.appendChild(buildNodeItem(id));
      }
      groupWrap.appendChild(ul);
      container.appendChild(groupWrap);
    }
  }

  function expandAncestors(nodeId) {
    let cur = state.nodesById.get(nodeId);
    const guard = new Set();
    while (cur && cur.parent_id != null && !guard.has(cur.id)) {
      guard.add(cur.id);
      state.expandedIds.add(cur.parent_id);
      cur = state.nodesById.get(cur.parent_id);
    }
  }

  async function loadTree() {
    try {
      const data = await apiFetch('/api/tree');
      indexTree(data.nodes || []);
      renderTree();
    } catch (err) {
      showToast(err.message || 'Không tải được mục lục.', 'error');
    }
  }

  // View switching
  function setMode(mode) {
    state.mode = mode;
    els.welcomeView.classList.toggle('hidden', mode !== 'welcome');
    els.readerView.classList.toggle('hidden', mode !== 'read');
    els.editorView.classList.toggle('hidden', mode !== 'edit');
    if (mode === 'welcome') {
      renderToc([]);
    }
  }

  function renderToc(tocItems) {
    els.articleToc.innerHTML = '';
    if (!tocItems || tocItems.length === 0) {
      const p = document.createElement('p');
      p.className = 'toc-empty';
      p.textContent =
        state.mode === 'read'
          ? 'Bài viết chưa có thẻ tiêu đề (#, ##, ###).'
          : 'Chọn hoặc soạn bài viết có tiêu đề (#, ##, ###) để xem mục lục.';
      els.articleToc.appendChild(p);
      return;
    }
    for (const item of tocItems) {
      const a = document.createElement('a');
      a.href = `#${item.id}`;
      a.className = `toc-link level-${Math.min(5, Math.max(1, item.level))}`;
      a.textContent = item.text;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const target = document.getElementById(item.id);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      els.articleToc.appendChild(a);
    }
  }

  function renderReader(node) {
    state.selectedId = node.id;
    state.selectedNode = node;
    expandAncestors(node.id);
    renderTree();

    // Breadcrumb
    els.breadcrumbNav.innerHTML = '';
    const homeLink = document.createElement('a');
    homeLink.href = '#/';
    homeLink.textContent = 'Trang chủ';
    homeLink.addEventListener('click', (e) => {
      e.preventDefault();
      navigateHome();
    });
    els.breadcrumbNav.appendChild(homeLink);

    for (const bc of node.breadcrumb || []) {
      const sep = document.createElement('span');
      sep.className = 'breadcrumb-sep';
      sep.textContent = '/';
      els.breadcrumbNav.appendChild(sep);

      if (bc.id === node.id) {
        const cur = document.createElement('span');
        cur.textContent = bc.title;
        els.breadcrumbNav.appendChild(cur);
      } else {
        const link = document.createElement('a');
        link.href = `#/node/${bc.id}`;
        link.textContent = bc.title;
        link.addEventListener('click', (e) => {
          e.preventDefault();
          navigateToNode(bc.id);
        });
        els.breadcrumbNav.appendChild(link);
      }
    }

    if (node.category && node.category.trim()) {
      els.articleCategory.textContent = node.category;
      els.articleCategory.classList.remove('hidden');
    } else {
      els.articleCategory.textContent = '';
      els.articleCategory.classList.add('hidden');
    }
    els.articleUpdated.textContent = formatDateTime(node.updated_at);
    els.articleTitle.textContent = node.title;
    els.btnAddChildNode.classList.toggle('hidden', node.depth >= MAX_DEPTH);

    // Purpose
    if (node.purpose && node.purpose.trim()) {
      els.articlePurpose.textContent = node.purpose;
      els.purposeSection.classList.remove('hidden');
    } else {
      els.purposeSection.classList.add('hidden');
    }

    // Videos
    const videos = node.videos || [];
    els.videosGrid.innerHTML = '';
    if (videos.length > 0) {
      els.videosSection.classList.remove('hidden');
      els.videosCount.textContent = String(videos.length);
      videos.forEach((v, idx) => {
        const card = document.createElement('div');
        card.className = 'video-card';

        const embedUrl = window.MarkdownRenderer.toDriveEmbedUrl(v.url);
        if (embedUrl) {
          const wrap = document.createElement('div');
          wrap.className = 'video-frame-wrap';
          const iframe = document.createElement('iframe');
          iframe.src = embedUrl;
          iframe.allow = 'autoplay; fullscreen';
          iframe.allowFullscreen = true;
          iframe.loading = 'lazy';
          iframe.title = v.label || `Video ${idx + 1}`;
          wrap.appendChild(iframe);
          card.appendChild(wrap);
        } else {
          const fb = document.createElement('div');
          fb.className = 'video-fallback-box';
          fb.textContent = 'Link này không phải link file Google Drive chuẩn nên không thể nhúng preview trực tiếp.';
          card.appendChild(fb);
        }

        const footer = document.createElement('div');
        footer.className = 'video-card-footer';
        const title = document.createElement('span');
        title.className = 'video-card-title';
        title.textContent = v.label || `Video thực nghiệm #${idx + 1}`;
        const ext = document.createElement('a');
        ext.href = v.url;
        ext.target = '_blank';
        ext.rel = 'noopener noreferrer';
        ext.className = 'btn btn-outline btn-xs';
        ext.textContent = 'Mở Drive ↗';
        footer.appendChild(title);
        footer.appendChild(ext);
        card.appendChild(footer);

        els.videosGrid.appendChild(card);
      });
    } else {
      els.videosSection.classList.add('hidden');
    }

    // Reports & Papers (shared renderer)
    function renderLinkListSection(sectionEl, countEl, listEl, items, defaultLabel, actionText) {
      listEl.innerHTML = '';
      if (items.length > 0) {
        sectionEl.classList.remove('hidden');
        countEl.textContent = String(items.length);
        items.forEach((item, idx) => {
          const li = document.createElement('li');
          li.className = 'paper-item';

          const info = document.createElement('div');
          info.className = 'paper-info';
          const lbl = document.createElement('span');
          lbl.className = 'paper-label';
          lbl.textContent = item.label || `${defaultLabel} #${idx + 1}`;
          const urlSpan = document.createElement('span');
          urlSpan.className = 'paper-url';
          urlSpan.textContent = item.url;
          info.appendChild(lbl);
          info.appendChild(urlSpan);

          const openBtn = document.createElement('a');
          openBtn.href = item.url;
          openBtn.target = '_blank';
          openBtn.rel = 'noopener noreferrer';
          openBtn.className = 'btn btn-outline btn-xs';
          openBtn.textContent = actionText;

          li.appendChild(info);
          li.appendChild(openBtn);
          listEl.appendChild(li);
        });
      } else {
        sectionEl.classList.add('hidden');
      }
    }

    renderLinkListSection(
      els.reportsSection,
      els.reportsCount,
      els.reportsList,
      node.reports || [],
      'Báo cáo',
      'Mở báo cáo ↗'
    );
    renderLinkListSection(
      els.papersSection,
      els.papersCount,
      els.papersList,
      node.papers || [],
      'Bài báo tham khảo',
      'Đọc bài báo ↗'
    );

    // Markdown + LaTeX
    const rendered = window.MarkdownRenderer.render(node.content || '');
    els.articleBody.innerHTML = rendered.html;
    renderToc(rendered.toc);

    // Direct children
    const children = node.children || [];
    els.childrenGrid.innerHTML = '';
    if (children.length > 0) {
      els.childrenSection.classList.remove('hidden');
      els.childrenCount.textContent = String(children.length);
      for (const ch of children) {
        const card = document.createElement('a');
        card.href = `#/node/${ch.id}`;
        card.className = 'child-card';
        card.addEventListener('click', (e) => {
          e.preventDefault();
          navigateToNode(ch.id);
        });
        const t = document.createElement('div');
        t.className = 'child-card-title';
        t.textContent = ch.title;
        card.appendChild(t);
        if (ch.purpose) {
          const p = document.createElement('div');
          p.className = 'child-card-purpose';
          p.textContent = ch.purpose;
          card.appendChild(p);
        }
        els.childrenGrid.appendChild(card);
      }
    } else {
      els.childrenSection.classList.add('hidden');
    }

    setMode('read');
    updateAuthUI();
  }

  async function openNode(id, updateHash = true) {
    if (updateHash) {
      window.location.hash = `#/node/${id}`;
    }
    try {
      const data = await apiFetch(`/api/nodes/${id}`);
      renderReader(data.node);
    } catch (err) {
      showToast(err.message || 'Không tải được bài viết.', 'error');
      navigateHome();
    }
  }

  function navigateToNode(id) {
    openNode(id, true);
  }

  function navigateHome() {
    state.selectedId = null;
    state.selectedNode = null;
    window.location.hash = '#/';
    renderTree();
    setMode('welcome');
  }

  // Editor helpers
  function getDescendantSet(rootId) {
    const res = new Set();
    const queue = [rootId];
    while (queue.length > 0) {
      const cur = queue.shift();
      res.add(cur);
      for (const cid of state.childrenMap.get(cur) || []) {
        queue.push(cid);
      }
    }
    return res;
  }

  function getSubtreeHeight(id) {
    const children = state.childrenMap.get(id) || [];
    if (children.length === 0) return 1;
    return 1 + Math.max(...children.map((cid) => getSubtreeHeight(cid)));
  }

  function getUniqueCategories() {
    const set = new Set();
    for (const n of state.treeNodes) {
      if (n.category && n.category.trim()) {
        set.add(n.category.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }

  function populateCategorySelect(currentCategory) {
    els.selectCategory.innerHTML = '';

    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '— Chọn tiêu đề mục —';
    els.selectCategory.appendChild(emptyOpt);

    const categories = getUniqueCategories();
    const cleanCurrent = (currentCategory || '').trim();
    if (cleanCurrent && !categories.includes(cleanCurrent)) {
      categories.unshift(cleanCurrent);
    }

    for (const cat of categories) {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      els.selectCategory.appendChild(opt);
    }

    const newOpt = document.createElement('option');
    newOpt.value = '__new__';
    newOpt.textContent = '+ Thêm tiêu đề mục mới...';
    els.selectCategory.appendChild(newOpt);

    els.selectCategory.value = cleanCurrent || '';
    els.inputNewCategory.value = '';
    els.inputNewCategory.classList.add('hidden');
  }

  function getSelectedCategory() {
    if (els.selectCategory.value === '__new__') {
      return els.inputNewCategory.value.trim();
    }
    return els.selectCategory.value.trim();
  }

  function populateParentSelect(selectedParentId, editingNodeId) {
    els.selectParent.innerHTML = '';
    const rootOpt = document.createElement('option');
    rootOpt.value = '';
    rootOpt.textContent = '— Cấp cao nhất —';
    els.selectParent.appendChild(rootOpt);

    const forbidden = editingNodeId ? getDescendantSet(editingNodeId) : new Set();
    const movingHeight = editingNodeId ? getSubtreeHeight(editingNodeId) : 1;

    function walk(parentId, prefix) {
      for (const id of state.childrenMap.get(parentId) || []) {
        const n = state.nodesById.get(id);
        const opt = document.createElement('option');
        opt.value = String(n.id);
        const wouldExceed = n.depth + movingHeight > MAX_DEPTH;
        const isForbidden = forbidden.has(n.id) || wouldExceed;
        opt.disabled = isForbidden;
        const suffix = forbidden.has(n.id)
          ? ' (không hợp lệ)'
          : wouldExceed
            ? ' (đã đạt giới hạn phân cấp)'
            : '';
        opt.textContent = `${prefix}${n.title}${suffix}`;
        els.selectParent.appendChild(opt);
        walk(n.id, `${prefix}— `);
      }
    }

    walk(null, '');
    els.selectParent.value = selectedParentId ? String(selectedParentId) : '';
  }

  function addLinkRow(container, placeholderLabel, placeholderUrl, initial = {}) {
    const row = document.createElement('div');
    row.className = 'link-row';

    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.placeholder = placeholderLabel;
    labelInput.value = initial.label || '';
    labelInput.className = 'link-label-input';

    const urlInput = document.createElement('input');
    urlInput.type = 'url';
    urlInput.placeholder = placeholderUrl;
    urlInput.value = initial.url || '';
    urlInput.className = 'link-url-input';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-xs';
    delBtn.textContent = 'Xóa';
    delBtn.addEventListener('click', () => row.remove());

    row.appendChild(labelInput);
    row.appendChild(urlInput);
    row.appendChild(delBtn);
    container.appendChild(row);
  }

  function collectLinkRows(container) {
    const rows = container.querySelectorAll('.link-row');
    const items = [];
    for (const row of rows) {
      const label = row.querySelector('.link-label-input').value.trim();
      const url = row.querySelector('.link-url-input').value.trim();
      if (!label && !url) continue;
      items.push({ label, url });
    }
    return items;
  }

  function updateEditorPreview() {
    const rendered = window.MarkdownRenderer.render(els.inputContent.value || '');
    els.editorPreview.innerHTML = rendered.html;
    renderToc(rendered.toc);
  }

  function openEditor({ editNode = null, defaultParentId = null }) {
    if (!state.isAdmin) {
      openLoginModal();
      return;
    }

    state.editTargetId = editNode ? editNode.id : null;
    els.editorHeading.textContent = editNode
      ? `Chỉnh sửa: ${editNode.title}`
      : defaultParentId
        ? 'Thêm đầu mục con (Subtag)'
        : 'Tạo bài thực nghiệm mới';

    els.inputTitle.value = editNode ? editNode.title : '';
    els.inputPurpose.value = editNode ? editNode.purpose || '' : '';
    els.inputSortOrder.value = editNode ? String(editNode.sort_order ?? 0) : '0';
    els.inputContent.value = editNode ? editNode.content || '' : '';

    const parentId = editNode ? editNode.parent_id : defaultParentId;
    const defaultCategory = editNode
      ? editNode.category || ''
      : defaultParentId
        ? state.nodesById.get(defaultParentId)?.category || ''
        : '';
    populateCategorySelect(defaultCategory);
    populateParentSelect(parentId, editNode ? editNode.id : null);

    els.videoRowsContainer.innerHTML = '';
    const videos = editNode?.videos?.length ? editNode.videos : [{}];
    videos.forEach((v) =>
      addLinkRow(
        els.videoRowsContainer,
        'Tên video (VD: Lần chạy 1)',
        'https://drive.google.com/file/d/.../view',
        v
      )
    );

    els.reportRowsContainer.innerHTML = '';
    const reports = editNode?.reports?.length ? editNode.reports : [{}];
    reports.forEach((r) =>
      addLinkRow(
        els.reportRowsContainer,
        'Tên báo cáo (VD: Báo cáo 08/12/26)',
        'https://drive.google.com/file/d/.../view',
        r
      )
    );

    els.paperRowsContainer.innerHTML = '';
    const papers = editNode?.papers?.length ? editNode.papers : [{}];
    papers.forEach((p) =>
      addLinkRow(
        els.paperRowsContainer,
        'Tên bài báo (VD: Paper IEEE 2025)',
        'https://arxiv.org/abs/...',
        p
      )
    );

    setMode('edit');
    updateEditorPreview();
    els.inputTitle.focus();
  }

  async function saveEditor() {
    if (els.selectCategory.value === '__new__' && !els.inputNewCategory.value.trim()) {
      showToast('Vui lòng nhập tên tiêu đề mục mới hoặc chọn mục khác.', 'error');
      els.inputNewCategory.focus();
      return;
    }

    const title = els.inputTitle.value.trim();
    if (!title) {
      showToast('Vui lòng nhập tên bài thực nghiệm.', 'error');
      els.inputTitle.focus();
      return;
    }

    const parentVal = els.selectParent.value;
    const payload = {
      category: getSelectedCategory(),
      title,
      parent_id: parentVal ? Number(parentVal) : null,
      purpose: els.inputPurpose.value.trim(),
      sort_order: Number(els.inputSortOrder.value || 0),
      content: els.inputContent.value,
      videos: collectLinkRows(els.videoRowsContainer),
      reports: collectLinkRows(els.reportRowsContainer),
      papers: collectLinkRows(els.paperRowsContainer),
    };

    els.btnSaveNode.disabled = true;
    try {
      let data;
      if (state.editTargetId) {
        data = await apiFetch(`/api/nodes/${state.editTargetId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('Đã cập nhật bài thực nghiệm.', 'success');
      } else {
        data = await apiFetch('/api/nodes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Đã tạo bài thực nghiệm mới.', 'success');
      }

      await loadTree();
      if (data.node) {
        window.location.hash = `#/node/${data.node.id}`;
        renderReader(data.node);
      }
    } catch (err) {
      showToast(err.message || 'Lưu bài viết thất bại.', 'error');
    } finally {
      els.btnSaveNode.disabled = false;
    }
  }

  // LaTeX & Markdown Toolbar insertion
  function insertAtCursor(textarea, text, cursorBack = 0) {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    textarea.value = before + text + after;
    const pos = start + text.length - cursorBack;
    textarea.focus();
    textarea.setSelectionRange(pos, pos);
    updateEditorPreview();
  }

  function wrapSelection(textarea, wrapper, placeholder) {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const selected = textarea.value.slice(start, end) || placeholder;
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    textarea.value = before + wrapper + selected + wrapper + after;
    const selStart = start + wrapper.length;
    const selEnd = selStart + selected.length;
    textarea.focus();
    textarea.setSelectionRange(selStart, selEnd);
    updateEditorPreview();
  }

  function insertLinePrefix(textarea, prefix) {
    const start = textarea.selectionStart ?? 0;
    const val = textarea.value;
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    textarea.value = val.slice(0, lineStart) + prefix + val.slice(lineStart);
    const pos = start + prefix.length;
    textarea.focus();
    textarea.setSelectionRange(pos, pos);
    updateEditorPreview();
  }

  // Login modal
  function openLoginModal() {
    els.loginError.classList.add('hidden');
    els.loginForm.reset();
    els.loginModal.classList.remove('hidden');
    setTimeout(() => els.loginUsername.focus(), 30);
  }

  function closeLoginModal() {
    els.loginModal.classList.add('hidden');
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    els.loginError.classList.add('hidden');
    els.btnSubmitLogin.disabled = true;
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: els.loginUsername.value.trim(),
          password: els.loginPassword.value,
        }),
      });
      state.isAdmin = true;
      state.username = data.username;
      updateAuthUI();
      renderTree();
      closeLoginModal();
      showToast(`Đăng nhập thành công (${data.username}).`, 'success');
    } catch (err) {
      els.loginError.textContent = err.message || 'Đăng nhập thất bại.';
      els.loginError.classList.remove('hidden');
    } finally {
      els.btnSubmitLogin.disabled = false;
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    state.isAdmin = false;
    state.username = null;
    updateAuthUI();
    renderTree();
    if (state.mode === 'edit') {
      if (state.selectedNode) {
        renderReader(state.selectedNode);
      } else {
        setMode('welcome');
      }
    }
    showToast('Đã đăng xuất Admin.');
  }

  // Delete modal
  function openDeleteModal() {
    if (!state.selectedNode) return;
    const childCount = (state.childrenMap.get(state.selectedNode.id) || []).length;
    els.deleteModalMessage.textContent =
      childCount > 0
        ? `Bạn có chắc muốn xóa "${state.selectedNode.title}"? Toàn bộ ${childCount} mục con (và các nhánh bên dưới) cũng sẽ bị xóa vĩnh viễn.`
        : `Bạn có chắc muốn xóa bài thực nghiệm "${state.selectedNode.title}"? Hành động này không thể hoàn tác.`;
    els.deleteModal.classList.remove('hidden');
  }

  function closeDeleteModal() {
    els.deleteModal.classList.add('hidden');
  }

  async function confirmDelete() {
    if (!state.selectedNode) return;
    const target = state.selectedNode;
    els.btnConfirmDelete.disabled = true;
    try {
      await apiFetch(`/api/nodes/${target.id}`, { method: 'DELETE' });
      closeDeleteModal();
      showToast(`Đã xóa "${target.title}".`, 'success');
      await loadTree();
      if (target.parent_id && state.nodesById.has(target.parent_id)) {
        navigateToNode(target.parent_id);
      } else {
        navigateHome();
      }
    } catch (err) {
      showToast(err.message || 'Xóa thất bại.', 'error');
    } finally {
      els.btnConfirmDelete.disabled = false;
    }
  }

  // Hash routing
  function parseHashNodeId() {
    const m = window.location.hash.match(/^#\/node\/(\d+)$/);
    return m ? Number(m[1]) : null;
  }

  function bindEvents() {
    els.btnToggleSidebar.addEventListener('click', () => {
      if (els.leftSidebar.classList.contains('open')) {
        closeMobileSidebar();
      } else {
        openMobileSidebar();
      }
    });
    els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    $('brandLink').addEventListener('click', (e) => {
      e.preventDefault();
      navigateHome();
    });

    els.searchInput.addEventListener('input', () => {
      state.searchQuery = els.searchInput.value;
      els.btnClearSearch.classList.toggle('hidden', !state.searchQuery);
      renderTree();
    });
    els.btnClearSearch.addEventListener('click', () => {
      els.searchInput.value = '';
      state.searchQuery = '';
      els.btnClearSearch.classList.add('hidden');
      renderTree();
    });

    els.btnOpenLogin.addEventListener('click', openLoginModal);
    els.btnCloseLogin.addEventListener('click', closeLoginModal);
    els.btnCancelLogin.addEventListener('click', closeLoginModal);
    els.loginForm.addEventListener('submit', handleLoginSubmit);
    els.btnLogout.addEventListener('click', handleLogout);

    els.btnNewRoot.addEventListener('click', () => {
      closeMobileSidebar();
      openEditor({ editNode: null, defaultParentId: null });
    });
    els.btnWelcomeNew.addEventListener('click', () =>
      openEditor({ editNode: null, defaultParentId: null })
    );

    els.btnEditNode.addEventListener('click', () => {
      if (state.selectedNode) openEditor({ editNode: state.selectedNode });
    });
    els.btnAddChildNode.addEventListener('click', () => {
      if (state.selectedNode) openEditor({ editNode: null, defaultParentId: state.selectedNode.id });
    });
    els.btnDeleteNode.addEventListener('click', openDeleteModal);

    els.btnCloseDelete.addEventListener('click', closeDeleteModal);
    els.btnCancelDelete.addEventListener('click', closeDeleteModal);
    els.btnConfirmDelete.addEventListener('click', confirmDelete);

    els.btnCancelEdit.addEventListener('click', () => {
      if (state.selectedNode && state.nodesById.has(state.selectedNode.id)) {
        renderReader(state.selectedNode);
      } else {
        setMode('welcome');
      }
    });
    els.btnSaveNode.addEventListener('click', saveEditor);

    els.selectCategory.addEventListener('change', () => {
      if (els.selectCategory.value === '__new__') {
        els.inputNewCategory.classList.remove('hidden');
        els.inputNewCategory.focus();
      } else {
        els.inputNewCategory.value = '';
        els.inputNewCategory.classList.add('hidden');
      }
    });

    els.btnAddVideoRow.addEventListener('click', () =>
      addLinkRow(
        els.videoRowsContainer,
        'Tên video (VD: Lần chạy 2)',
        'https://drive.google.com/file/d/.../view'
      )
    );
    els.btnAddReportRow.addEventListener('click', () =>
      addLinkRow(
        els.reportRowsContainer,
        'Tên báo cáo (VD: Báo cáo 08/12/26)',
        'https://drive.google.com/file/d/.../view'
      )
    );
    els.btnAddPaperRow.addEventListener('click', () =>
      addLinkRow(
        els.paperRowsContainer,
        'Tên bài báo',
        'https://arxiv.org/abs/...'
      )
    );

    els.inputContent.addEventListener('input', updateEditorPreview);

    // Editor layout tabs
    document.querySelectorAll('[data-editor-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document
          .querySelectorAll('[data-editor-layout]')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const layout = btn.getAttribute('data-editor-layout');
        els.editorSplit.className = `editor-split layout-${layout}`;
      });
    });

    // LaTeX & Markdown toolbar buttons
    els.latexToolbar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-insert], button[data-wrap]');
      if (!btn) return;
      const wrap = btn.getAttribute('data-wrap');
      if (wrap !== null) {
        wrapSelection(els.inputContent, wrap, btn.getAttribute('data-placeholder') || 'x');
        return;
      }
      const rawInsert = (btn.getAttribute('data-insert') || '')
        .replace(/\\n/g, '\n')
        .replace(/\\\\/g, '\\');
      const mode = btn.getAttribute('data-mode');
      if (mode === 'line') {
        insertLinePrefix(els.inputContent, rawInsert);
      } else {
        const back = Number(btn.getAttribute('data-cursor-back') || 0);
        insertAtCursor(els.inputContent, rawInsert, back);
      }
    });

    window.addEventListener('hashchange', () => {
      const id = parseHashNodeId();
      if (id) {
        if (state.selectedId !== id || state.mode !== 'read') {
          openNode(id, false);
        }
      } else {
        state.selectedId = null;
        state.selectedNode = null;
        renderTree();
        setMode('welcome');
      }
    });
  }

  async function init() {
    bindEvents();
    await Promise.all([refreshAuth(), loadTree()]);
    const initialId = parseHashNodeId();
    if (initialId && state.nodesById.has(initialId)) {
      await openNode(initialId, false);
    } else {
      setMode('welcome');
    }
  }

  init();
})();
