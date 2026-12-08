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
    mode: 'welcome', // 'welcome' | 'folder' | 'read' | 'edit'
    editTargetId: null, // null = creating new article, number = editing existing article
    folderModalTargetId: null, // null = creating new folder, number = editing existing folder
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
    sidebarAdminActions: $('sidebarAdminActions'),
    btnNewFolder: $('btnNewFolder'),
    btnNewArticle: $('btnNewArticle'),
    treeContainer: $('treeContainer'),

    welcomeView: $('welcomeView'),
    welcomeActions: $('welcomeActions'),
    btnWelcomeNew: $('btnWelcomeNew'),
    btnWelcomeArticle: $('btnWelcomeArticle'),

    folderView: $('folderView'),
    folderBreadcrumbNav: $('folderBreadcrumbNav'),
    folderViewUpdated: $('folderViewUpdated'),
    folderViewTitle: $('folderViewTitle'),
    adminFolderActions: $('adminFolderActions'),
    btnFolderAddArticle: $('btnFolderAddArticle'),
    btnFolderAddSubfolder: $('btnFolderAddSubfolder'),
    btnFolderEdit: $('btnFolderEdit'),
    btnFolderDelete: $('btnFolderDelete'),
    folderDescSection: $('folderDescSection'),
    folderViewPurpose: $('folderViewPurpose'),
    folderSubfoldersSection: $('folderSubfoldersSection'),
    folderSubfoldersCount: $('folderSubfoldersCount'),
    folderSubfoldersList: $('folderSubfoldersList'),
    folderArticlesSection: $('folderArticlesSection'),
    folderArticlesCount: $('folderArticlesCount'),
    folderArticlesList: $('folderArticlesList'),
    folderEmptyMsg: $('folderEmptyMsg'),

    readerView: $('readerView'),
    breadcrumbNav: $('breadcrumbNav'),
    articleCategory: $('articleCategory'),
    articleUpdated: $('articleUpdated'),
    articleTitle: $('articleTitle'),
    adminArticleActions: $('adminArticleActions'),
    btnEditNode: $('btnEditNode'),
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

    editorView: $('editorView'),
    editorHeading: $('editorHeading'),
    btnCancelEdit: $('btnCancelEdit'),
    btnSaveNode: $('btnSaveNode'),
    inputTitle: $('inputTitle'),
    selectParent: $('selectParent'),
    inputNewFolderName: $('inputNewFolderName'),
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

    folderModal: $('folderModal'),
    folderModalTitle: $('folderModalTitle'),
    folderForm: $('folderForm'),
    folderModalError: $('folderModalError'),
    folderModalTitleInput: $('folderModalTitleInput'),
    folderModalParentSelect: $('folderModalParentSelect'),
    folderModalPurposeInput: $('folderModalPurposeInput'),
    folderModalSortInput: $('folderModalSortInput'),
    btnCloseFolderModal: $('btnCloseFolderModal'),
    btnCancelFolderModal: $('btnCancelFolderModal'),
    btnSaveFolderModal: $('btnSaveFolderModal'),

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
      els.sidebarAdminActions.classList.remove('hidden');
      els.welcomeActions.classList.remove('hidden');
      els.adminFolderActions.classList.remove('hidden');
      els.adminArticleActions.classList.remove('hidden');
    } else {
      els.authBadge.textContent = '';
      els.authBadge.className = 'auth-badge hidden';
      els.btnOpenLogin.classList.remove('hidden');
      els.btnLogout.classList.add('hidden');
      els.sidebarAdminActions.classList.add('hidden');
      els.welcomeActions.classList.add('hidden');
      els.adminFolderActions.classList.add('hidden');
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
        ? 'Chưa có mục nào. Bấm "+ Thêm đầu mục" hoặc "+ Thêm bài viết" để bắt đầu.'
        : 'Chưa có bài thực nghiệm nào được tạo.';
      container.appendChild(empty);
      return;
    }

    const visibleSet = computeVisibleSet(state.searchQuery.trim());

    function buildNodeItem(id) {
      const node = state.nodesById.get(id);
      const isFolder = node.node_type === 'folder';
      const subChildren = (state.childrenMap.get(id) || []).filter(
        (cid) => !visibleSet || visibleSet.has(cid)
      );
      const hasChildren = subChildren.length > 0;
      const isExpanded = Boolean(visibleSet) || state.expandedIds.has(id);

      const li = document.createElement('li');

      const row = document.createElement('div');
      row.className = `tree-row${isFolder ? ' tree-row-folder' : ''}${state.selectedId === id ? ' active' : ''}`;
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

      if (isFolder) {
        const icon = document.createElement('span');
        icon.className = 'tree-icon';
        icon.textContent = hasChildren && isExpanded ? '📂' : '📁';
        row.appendChild(toggleBtn);
        row.appendChild(icon);
      } else {
        row.appendChild(toggleBtn);
      }

      const label = document.createElement('span');
      label.className = 'tree-label';
      label.textContent = node.title;
      label.title = node.title;

      const badges = document.createElement('span');
      badges.className = 'tree-badges';
      if (!isFolder) {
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
      }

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

    container.appendChild(buildBranch(null));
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
    els.folderView.classList.toggle('hidden', mode !== 'folder');
    els.readerView.classList.toggle('hidden', mode !== 'read');
    els.editorView.classList.toggle('hidden', mode !== 'edit');
    if (mode === 'welcome' || mode === 'folder') {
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

  function renderBreadcrumb(navEl, breadcrumb, currentId) {
    navEl.innerHTML = '';
    const homeLink = document.createElement('a');
    homeLink.href = '#/';
    homeLink.textContent = 'Trang chủ';
    homeLink.addEventListener('click', (e) => {
      e.preventDefault();
      navigateHome();
    });
    navEl.appendChild(homeLink);

    for (const bc of breadcrumb || []) {
      const sep = document.createElement('span');
      sep.className = 'breadcrumb-sep';
      sep.textContent = '/';
      navEl.appendChild(sep);

      if (bc.id === currentId) {
        const cur = document.createElement('span');
        cur.textContent = bc.title;
        navEl.appendChild(cur);
      } else {
        const link = document.createElement('a');
        link.href = `#/node/${bc.id}`;
        link.textContent = bc.title;
        link.addEventListener('click', (e) => {
          e.preventDefault();
          navigateToNode(bc.id);
        });
        navEl.appendChild(link);
      }
    }
  }

  function renderFolderView(node) {
    state.selectedId = node.id;
    state.selectedNode = node;
    state.expandedIds.add(node.id);
    expandAncestors(node.id);
    renderTree();

    renderBreadcrumb(els.folderBreadcrumbNav, node.breadcrumb, node.id);
    els.folderViewUpdated.textContent = formatDateTime(node.updated_at);
    els.folderViewTitle.textContent = node.title;
    els.btnFolderAddSubfolder.classList.toggle('hidden', node.depth >= MAX_DEPTH);

    if (node.purpose && node.purpose.trim()) {
      els.folderViewPurpose.textContent = node.purpose;
      els.folderDescSection.classList.remove('hidden');
    } else {
      els.folderDescSection.classList.add('hidden');
    }

    const children = node.children || [];
    const subfolders = children.filter((c) => c.node_type === 'folder');
    const articles = children.filter((c) => c.node_type !== 'folder');

    function buildFolderRow(item, isSubfolder) {
      const a = document.createElement('a');
      a.href = `#/node/${item.id}`;
      a.className = 'folder-item-row';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        navigateToNode(item.id);
      });

      const main = document.createElement('div');
      main.className = 'folder-item-main';
      const t = document.createElement('div');
      t.className = 'folder-item-title';
      t.textContent = `${isSubfolder ? '📁' : '📝'} ${item.title}`;
      main.appendChild(t);
      if (item.purpose) {
        const p = document.createElement('div');
        p.className = 'folder-item-purpose';
        p.textContent = item.purpose;
        main.appendChild(p);
      }
      a.appendChild(main);

      const meta = document.createElement('div');
      meta.className = 'folder-item-meta';
      if (!isSubfolder) {
        if (item.video_count > 0) meta.append(`🎬 ${item.video_count} `);
        if (item.report_count > 0) meta.append(`📋 ${item.report_count} `);
        if (item.paper_count > 0) meta.append(`📄 ${item.paper_count}`);
      }
      a.appendChild(meta);
      return a;
    }

    els.folderSubfoldersList.innerHTML = '';
    if (subfolders.length > 0) {
      els.folderSubfoldersSection.classList.remove('hidden');
      els.folderSubfoldersCount.textContent = String(subfolders.length);
      for (const sf of subfolders) {
        els.folderSubfoldersList.appendChild(buildFolderRow(sf, true));
      }
    } else {
      els.folderSubfoldersSection.classList.add('hidden');
    }

    els.folderArticlesList.innerHTML = '';
    if (articles.length > 0) {
      els.folderArticlesSection.classList.remove('hidden');
      els.folderArticlesCount.textContent = String(articles.length);
      for (const art of articles) {
        els.folderArticlesList.appendChild(buildFolderRow(art, false));
      }
    } else {
      els.folderArticlesSection.classList.add('hidden');
    }

    els.folderEmptyMsg.classList.toggle(
      'hidden',
      subfolders.length > 0 || articles.length > 0
    );

    setMode('folder');
    updateAuthUI();
  }

  function renderReader(node) {
    state.selectedId = node.id;
    state.selectedNode = node;
    expandAncestors(node.id);
    renderTree();

    renderBreadcrumb(els.breadcrumbNav, node.breadcrumb, node.id);

    const parentFolder =
      node.parent_id != null ? state.nodesById.get(node.parent_id) : null;
    const categoryText =
      parentFolder && parentFolder.node_type === 'folder'
        ? parentFolder.title
        : (node.category || '').trim();
    if (categoryText) {
      els.articleCategory.textContent = categoryText;
      els.articleCategory.classList.remove('hidden');
    } else {
      els.articleCategory.textContent = '';
      els.articleCategory.classList.add('hidden');
    }
    els.articleUpdated.textContent = formatDateTime(node.updated_at);
    els.articleTitle.textContent = node.title;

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

    setMode('read');
    updateAuthUI();
  }

  function displayNodeDetail(node) {
    if (node.node_type === 'folder') {
      renderFolderView(node);
    } else {
      renderReader(node);
    }
  }

  async function openNode(id, updateHash = true) {
    if (updateHash) {
      window.location.hash = `#/node/${id}`;
    }
    try {
      const data = await apiFetch(`/api/nodes/${id}`);
      displayNodeDetail(data.node);
    } catch (err) {
      showToast(err.message || 'Không tải được nội dung.', 'error');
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

  function getFolderSubtreeHeight(id) {
    let maxH = 0;
    for (const cid of state.childrenMap.get(id) || []) {
      const c = state.nodesById.get(cid);
      if (c && c.node_type === 'folder') {
        const h = getFolderSubtreeHeight(cid);
        if (h > maxH) maxH = h;
      }
    }
    return 1 + maxH;
  }

  function populateFolderParentSelect(selectedParentId, editingFolderId) {
    els.folderModalParentSelect.innerHTML = '';
    const rootOpt = document.createElement('option');
    rootOpt.value = '';
    rootOpt.textContent = '— Đầu mục lớn nhất —';
    els.folderModalParentSelect.appendChild(rootOpt);

    const forbidden = editingFolderId ? getDescendantSet(editingFolderId) : new Set();
    const movingHeight = editingFolderId ? getFolderSubtreeHeight(editingFolderId) : 1;

    function walk(parentId, prefix) {
      for (const id of state.childrenMap.get(parentId) || []) {
        const n = state.nodesById.get(id);
        if (n.node_type !== 'folder') continue;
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
        els.folderModalParentSelect.appendChild(opt);
        walk(n.id, `${prefix}— `);
      }
    }

    walk(null, '');
    els.folderModalParentSelect.value = selectedParentId ? String(selectedParentId) : '';
  }

  function populateArticleParentSelect(selectedParentId) {
    els.selectParent.innerHTML = '';
    const rootOpt = document.createElement('option');
    rootOpt.value = '';
    rootOpt.textContent = '— Không thuộc đầu mục —';
    els.selectParent.appendChild(rootOpt);

    function walk(parentId, prefix) {
      for (const id of state.childrenMap.get(parentId) || []) {
        const n = state.nodesById.get(id);
        if (n.node_type !== 'folder') continue;
        const opt = document.createElement('option');
        opt.value = String(n.id);
        opt.textContent = `${prefix}${n.title}`;
        els.selectParent.appendChild(opt);
        walk(n.id, `${prefix}— `);
      }
    }

    walk(null, '');

    // Preserve legacy parent if an old article was nested under a non-folder node
    if (selectedParentId != null) {
      const curParent = state.nodesById.get(selectedParentId);
      if (curParent && curParent.node_type !== 'folder') {
        const legacyOpt = document.createElement('option');
        legacyOpt.value = String(curParent.id);
        legacyOpt.textContent = `${curParent.title} (mục hiện tại)`;
        els.selectParent.appendChild(legacyOpt);
      }
    }

    const newOpt = document.createElement('option');
    newOpt.value = '__new_folder__';
    newOpt.textContent = '+ Tạo đầu mục mới...';
    els.selectParent.appendChild(newOpt);

    els.selectParent.value = selectedParentId ? String(selectedParentId) : '';
    els.inputNewFolderName.value = '';
    els.inputNewFolderName.classList.add('hidden');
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
      ? `Chỉnh sửa bài: ${editNode.title}`
      : 'Thêm bài thực nghiệm mới';

    els.inputTitle.value = editNode ? editNode.title : '';
    els.inputPurpose.value = editNode ? editNode.purpose || '' : '';
    els.inputSortOrder.value = editNode ? String(editNode.sort_order ?? 0) : '0';
    els.inputContent.value = editNode ? editNode.content || '' : '';

    const parentId = editNode ? editNode.parent_id : defaultParentId;
    populateArticleParentSelect(parentId);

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
    const title = els.inputTitle.value.trim();
    if (!title) {
      showToast('Vui lòng nhập tên bài thực nghiệm.', 'error');
      els.inputTitle.focus();
      return;
    }

    const parentVal = els.selectParent.value;
    if (parentVal === '__new_folder__' && !els.inputNewFolderName.value.trim()) {
      showToast('Vui lòng nhập tên đầu mục mới hoặc chọn đầu mục khác.', 'error');
      els.inputNewFolderName.focus();
      return;
    }

    els.btnSaveNode.disabled = true;
    try {
      let resolvedParentId = parentVal && parentVal !== '__new_folder__' ? Number(parentVal) : null;
      if (parentVal === '__new_folder__') {
        const folderRes = await apiFetch('/api/nodes', {
          method: 'POST',
          body: JSON.stringify({
            node_type: 'folder',
            title: els.inputNewFolderName.value.trim(),
            parent_id: null,
          }),
        });
        resolvedParentId = folderRes.node.id;
      }

      const payload = {
        node_type: 'article',
        title,
        parent_id: resolvedParentId,
        purpose: els.inputPurpose.value.trim(),
        sort_order: Number(els.inputSortOrder.value || 0),
        content: els.inputContent.value,
        videos: collectLinkRows(els.videoRowsContainer),
        reports: collectLinkRows(els.reportRowsContainer),
        papers: collectLinkRows(els.paperRowsContainer),
      };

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
        displayNodeDetail(data.node);
      }
    } catch (err) {
      showToast(err.message || 'Lưu bài viết thất bại.', 'error');
    } finally {
      els.btnSaveNode.disabled = false;
    }
  }

  // Folder Modal
  function openFolderModal({ editFolder = null, defaultParentId = null }) {
    if (!state.isAdmin) {
      openLoginModal();
      return;
    }
    state.folderModalTargetId = editFolder ? editFolder.id : null;
    els.folderModalError.classList.add('hidden');
    els.folderModalTitle.textContent = editFolder
      ? `Sửa đầu mục: ${editFolder.title}`
      : defaultParentId
        ? 'Thêm đầu mục con'
        : 'Thêm đầu mục mới';
    els.folderModalTitleInput.value = editFolder ? editFolder.title : '';
    els.folderModalPurposeInput.value = editFolder ? editFolder.purpose || '' : '';
    els.folderModalSortInput.value = editFolder ? String(editFolder.sort_order ?? 0) : '0';
    populateFolderParentSelect(
      editFolder ? editFolder.parent_id : defaultParentId,
      editFolder ? editFolder.id : null
    );
    els.folderModal.classList.remove('hidden');
    setTimeout(() => els.folderModalTitleInput.focus(), 30);
  }

  function closeFolderModal() {
    els.folderModal.classList.add('hidden');
  }

  async function handleFolderSubmit(e) {
    e.preventDefault();
    els.folderModalError.classList.add('hidden');
    const title = els.folderModalTitleInput.value.trim();
    if (!title) {
      els.folderModalError.textContent = 'Vui lòng nhập tên đầu mục.';
      els.folderModalError.classList.remove('hidden');
      return;
    }

    const parentVal = els.folderModalParentSelect.value;
    const payload = {
      node_type: 'folder',
      title,
      parent_id: parentVal ? Number(parentVal) : null,
      purpose: els.folderModalPurposeInput.value.trim(),
      sort_order: Number(els.folderModalSortInput.value || 0),
    };

    els.btnSaveFolderModal.disabled = true;
    try {
      let data;
      if (state.folderModalTargetId) {
        data = await apiFetch(`/api/nodes/${state.folderModalTargetId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('Đã cập nhật đầu mục.', 'success');
      } else {
        data = await apiFetch('/api/nodes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Đã tạo đầu mục mới.', 'success');
      }
      closeFolderModal();
      await loadTree();
      if (data.node) {
        window.location.hash = `#/node/${data.node.id}`;
        displayNodeDetail(data.node);
      }
    } catch (err) {
      els.folderModalError.textContent = err.message || 'Không thể lưu đầu mục.';
      els.folderModalError.classList.remove('hidden');
    } finally {
      els.btnSaveFolderModal.disabled = false;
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
        displayNodeDetail(state.selectedNode);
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
    const kindLabel = state.selectedNode.node_type === 'folder' ? 'đầu mục' : 'bài thực nghiệm';
    els.deleteModalMessage.textContent =
      childCount > 0
        ? `Bạn có chắc muốn xóa ${kindLabel} "${state.selectedNode.title}"? Toàn bộ ${childCount} mục con bên trong cũng sẽ bị xóa vĩnh viễn.`
        : `Bạn có chắc muốn xóa ${kindLabel} "${state.selectedNode.title}"? Hành động này không thể hoàn tác.`;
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

    els.btnNewFolder.addEventListener('click', () => {
      closeMobileSidebar();
      openFolderModal({ editFolder: null, defaultParentId: null });
    });
    els.btnNewArticle.addEventListener('click', () => {
      closeMobileSidebar();
      const defaultFolderId =
        state.selectedNode && state.selectedNode.node_type === 'folder'
          ? state.selectedNode.id
          : state.selectedNode?.parent_id || null;
      openEditor({ editNode: null, defaultParentId: defaultFolderId });
    });
    els.btnWelcomeNew.addEventListener('click', () =>
      openFolderModal({ editFolder: null, defaultParentId: null })
    );
    els.btnWelcomeArticle.addEventListener('click', () =>
      openEditor({ editNode: null, defaultParentId: null })
    );

    els.btnFolderAddArticle.addEventListener('click', () => {
      if (state.selectedNode) {
        openEditor({ editNode: null, defaultParentId: state.selectedNode.id });
      }
    });
    els.btnFolderAddSubfolder.addEventListener('click', () => {
      if (state.selectedNode) {
        openFolderModal({ editFolder: null, defaultParentId: state.selectedNode.id });
      }
    });
    els.btnFolderEdit.addEventListener('click', () => {
      if (state.selectedNode) {
        openFolderModal({ editFolder: state.selectedNode });
      }
    });
    els.btnFolderDelete.addEventListener('click', openDeleteModal);

    els.btnEditNode.addEventListener('click', () => {
      if (state.selectedNode) openEditor({ editNode: state.selectedNode });
    });
    els.btnDeleteNode.addEventListener('click', openDeleteModal);

    els.btnCloseFolderModal.addEventListener('click', closeFolderModal);
    els.btnCancelFolderModal.addEventListener('click', closeFolderModal);
    els.folderForm.addEventListener('submit', handleFolderSubmit);

    els.btnCloseDelete.addEventListener('click', closeDeleteModal);
    els.btnCancelDelete.addEventListener('click', closeDeleteModal);
    els.btnConfirmDelete.addEventListener('click', confirmDelete);

    els.btnCancelEdit.addEventListener('click', () => {
      if (state.selectedNode && state.nodesById.has(state.selectedNode.id)) {
        displayNodeDetail(state.selectedNode);
      } else {
        setMode('welcome');
      }
    });
    els.btnSaveNode.addEventListener('click', saveEditor);

    els.selectParent.addEventListener('change', () => {
      if (els.selectParent.value === '__new_folder__') {
        els.inputNewFolderName.classList.remove('hidden');
        els.inputNewFolderName.focus();
      } else {
        els.inputNewFolderName.value = '';
        els.inputNewFolderName.classList.add('hidden');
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
        if (state.selectedId !== id || (state.mode !== 'read' && state.mode !== 'folder')) {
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
