/* GitHub 星标项目检索工作台 - 前端逻辑 */
(function () {
  'use strict';

  const LS_KEY = 'gsw-local-data';
  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

  // 预置分类模板（两级）
  const PRESET_CATEGORIES = [
    { id: 'c-ai', name: 'AI 与智能体', parent: null },
    { id: 'c-ai-coding', name: '编码智能体', parent: 'c-ai' },
    { id: 'c-ai-general', name: '通用智能体与助手', parent: 'c-ai' },
    { id: 'c-ai-app', name: 'AI 垂直应用', parent: 'c-ai' },
    { id: 'c-dev', name: '开发工具与工作流', parent: null },
    { id: 'c-dev-review', name: '代码审查与质量', parent: 'c-dev' },
    { id: 'c-dev-auto', name: '自动化与编排', parent: 'c-dev' },
    { id: 'c-dev-doc', name: '开发规范与文档', parent: 'c-dev' },
    { id: 'c-media', name: '图像与媒体', parent: null },
    { id: 'c-media-img', name: '图像处理', parent: 'c-media' },
    { id: 'c-media-video', name: '视频生成与编辑', parent: 'c-media' },
    { id: 'c-desktop', name: '桌面与系统工具', parent: null },
    { id: 'c-desktop-win', name: 'Windows 效率', parent: 'c-desktop' },
    { id: 'c-desktop-hw', name: '系统安装与硬件', parent: 'c-desktop' },
    { id: 'c-sec', name: '安全与逆向', parent: null },
    { id: 'c-sec-re', name: '逆向工程', parent: 'c-sec' },
    { id: 'c-sec-tool', name: '安全工具', parent: 'c-sec' },
    { id: 'c-fin', name: '金融与量化', parent: null },
    { id: 'c-fin-stock', name: '股票与投研', parent: 'c-fin' },
    { id: 'c-uncat', name: '未分类/待整理', parent: null }
  ];

  let projects = [];
  let local = loadLocal();
  let selectedCategory = 'all';
  let searchQuery = '';
  let activeTags = new Set();
  // 手风琴：同一时间只允许展开一个一级分类
  let expandedRootId = null;
  let manageMode = false;
  let editingId = null;
  let sortBy = 'stars';   // stars | updated

  // DOM
  const $ = (id) => document.getElementById(id);
  const treeEl = $('category-tree');
  const listEl = $('project-list');
  const countEl = $('project-count');
  const titleEl = $('page-title');
  const searchEl = $('search-input');
  const filtersEl = $('active-filters');

  // 旧数据没有 createdAt：预置分类沿用模板顺序，新建分类从 id 中的时间戳还原
  function categoryCreatedAt(c) {
    if (typeof c.createdAt === 'number' && Number.isFinite(c.createdAt)) return c.createdAt;
    const presetIndex = PRESET_CATEGORIES.findIndex(x => x.id === c.id);
    if (presetIndex >= 0) return presetIndex;
    if (c.id && c.id.startsWith('c-')) {
      const t = parseInt(c.id.slice(2), 36);
      if (Number.isFinite(t) && t > 1e12) return t;
    }
    return Number.MAX_SAFE_INTEGER;
  }

  function defaultLocal() {
    return {
      categories: PRESET_CATEGORIES.map(c => ({ ...c, createdAt: categoryCreatedAt(c) })),
      projectCategories: {},   // id -> categoryId
      localTags: {},           // id -> string[]
      manualIntros: {},        // id -> string
      invalidated: []          // ids no longer in latest data
    };
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        const base = defaultLocal();
        const merged = { ...base, ...d };
        (merged.categories || []).forEach(c => {
          if (c.createdAt === undefined) c.createdAt = categoryCreatedAt(c);
        });
        return merged;
      }
    } catch (e) { console.warn('load local failed', e); }
    return defaultLocal();
  }

  function saveLocal() {
    localStorage.setItem(LS_KEY, JSON.stringify(local));
  }

  // 从 localStorage 重新读取，避免其他标签页修改后的数据在当前页面不可见
  function syncLocal() {
    local = loadLocal();
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }

  function isNew(starredAt) {
    if (!starredAt) return false;
    return (Date.now() - new Date(starredAt).getTime()) < SEVEN_DAYS;
  }

  function formatUpdated(updatedAt) {
    if (!updatedAt) return '';
    const d = new Date(updatedAt);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function getIntro(p) {
    return local.manualIntros[p.id] || p.description_zh || '';
  }

  function getAllTags(p) {
    return {
      local: local.localTags[p.id] || [],
      topics: p.topics || []
    };
  }

  function categoryName(catId) {
    const c = local.categories.find(x => x.id === catId);
    return c ? c.name : '未分类/待整理';
  }

  /* ---------- 分类树 ---------- */
  function renderTree() {
    treeEl.innerHTML = '';
    // "全部项目" 根节点
    const allRow = makeCatRow('all', '全部项目', projects.length, null, true);
    treeEl.appendChild(allRow);

    const roots = local.categories.filter(c => !c.parent);
    // “全部项目”已在上面置顶；这里把“未分类/待整理”紧跟其后，其余按创建时间排序
    const pinned = roots.filter(c => c.id === 'c-uncat');
    const others = roots
      .filter(c => c.id !== 'c-uncat')
      .sort((a, b) => categoryCreatedAt(a) - categoryCreatedAt(b) || a.name.localeCompare(b.name, 'zh-CN'));
    [...pinned, ...others].forEach(c => treeEl.appendChild(renderNode(c)));
  }

  function renderNode(cat) {
    const wrap = document.createElement('div');
    wrap.className = 'cat-node';
    const children = local.categories.filter(c => c.parent === cat.id);
    const count = countInCategory(cat.id);
    const row = makeCatRow(cat.id, cat.name, count, children.length > 0, false);
    wrap.appendChild(row);
    if (children.length && expandedRootId === cat.id) {
      const childWrap = document.createElement('div');
      childWrap.className = 'cat-children';
      children.forEach(c => childWrap.appendChild(renderNode(c)));
      wrap.appendChild(childWrap);
    }
    return wrap;
  }

  function makeCatRow(id, name, count, hasChildren, isAll) {
    const row = document.createElement('div');
    row.className = 'cat-row' + (selectedCategory === id ? ' active' : '');

    const toggle = document.createElement('span');
    if (hasChildren && !isAll) {
      const expanded = expandedRootId === id;
      toggle.className = 'cat-toggle';
      toggle.textContent = expanded ? '▾' : '▸';
      toggle.title = expanded ? '收起下级分类' : '展开下级分类';
      toggle.onclick = (e) => {
        e.stopPropagation();
        // 再点一次收起；展开其他分类时自动收起当前分类
        expandedRootId = expandedRootId === id ? null : id;
        renderTree();
      };
    } else {
      toggle.className = 'cat-toggle placeholder';
      toggle.textContent = '';
    }
    row.appendChild(toggle);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'cat-name';
    nameSpan.textContent = name;
    row.appendChild(nameSpan);

    const countSpan = document.createElement('span');
    countSpan.className = 'cat-count';
    countSpan.textContent = count;
    row.appendChild(countSpan);

    if (manageMode && !isAll) {
      const add = document.createElement('span');
      add.className = 'cat-add';
      add.textContent = '＋';
      add.title = '在此分类下新增子分类';
      add.onclick = (e) => { e.stopPropagation(); openCategoryModal(null, id); };
      row.appendChild(add);
      row.onclick = () => openCategoryModal(id);
    } else {
      row.onclick = () => { selectedCategory = id; renderTree(); render(); };
    }
    return row;
  }

  function countInCategory(catId) {
    const cat = local.categories.find(c => c.id === catId);
    // “未分类/待整理”即使分类项被删掉也要能正确计数，因为默认归属不依赖分类项存在
    if (!cat && catId !== 'c-uncat') return 0;
    const children = local.categories.filter(c => c.parent === catId);
    const childIds = new Set(children.map(c => c.id));
    return projects.filter(p => {
      // 与 matchesCategory 保持一致：没有显式分类的项目默认落在“未分类/待整理”
      const pc = local.projectCategories[p.id] || 'c-uncat';
      return pc === catId || childIds.has(pc);
    }).length;
  }

  /* ---------- 筛选与搜索 ---------- */
  function matchesSearch(p) {
    if (!searchQuery) return true;
    const terms = searchQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const tags = getAllTags(p);
    const haystack = [
      p.name, p.full_name, p.description || '', getIntro(p),
      ...tags.local, ...tags.topics
    ].join(' ').toLowerCase();
    return terms.every(t => haystack.includes(t));
  }

  function matchesCategory(p) {
    if (selectedCategory === 'all') return true;
    const pc = local.projectCategories[p.id] || 'c-uncat';
    if (pc === selectedCategory) return true;
    // 父分类包含子分类
    const cat = local.categories.find(c => c.id === selectedCategory);
    if (cat) {
      const children = local.categories.filter(c => c.parent === selectedCategory);
      return children.some(c => c.id === pc);
    }
    if (selectedCategory === 'c-uncat') return !local.projectCategories[p.id];
    return false;
  }

  function matchesTags(p) {
    if (activeTags.size === 0) return true;
    const tags = getAllTags(p);
    const all = new Set([...tags.local, ...tags.topics]);
    return Array.from(activeTags).every(t => all.has(t));
  }

  function filteredProjects() {
    return projects.filter(p => matchesSearch(p) && matchesCategory(p) && matchesTags(p));
  }

  /* ---------- 项目列表 ---------- */
  function render() {
    const list = filteredProjects();
    countEl.textContent = `${list.length} 个项目` +
      (projects.length !== list.length ? `（共 ${projects.length} 个）` : '');

    if (selectedCategory === 'all') {
      titleEl.textContent = '全部项目';
    } else {
      titleEl.textContent = categoryName(selectedCategory);
    }

    renderFilters();
    listEl.innerHTML = '';
    if (list.length === 0) {
      $('empty-state').hidden = false;
      return;
    }
    $('empty-state').hidden = true;

    list.forEach(p => listEl.appendChild(makeCard(p)));
  }

  function makeCard(p) {
    const card = document.createElement('div');
    card.className = 'project-card';

    // header
    const header = document.createElement('div');
    header.className = 'card-header';
    if (p.language) {
      const dot = document.createElement('span');
      dot.className = 'lang-dot';
      dot.style.background = langColor(p.language);
      dot.title = p.language;
      header.appendChild(dot);
    }
    const title = document.createElement('a');
    title.className = 'card-title external';
    title.href = p.html_url;
    title.target = '_blank';
    title.rel = 'noopener noreferrer';
    title.textContent = p.full_name;
    header.appendChild(title);
    if (isNew(p.starred_at)) {
      const badge = document.createElement('span');
      badge.className = 'new-badge';
      badge.textContent = 'NEW';
      header.appendChild(badge);
    }
    card.appendChild(header);

    // intro
    const intro = document.createElement('div');
    intro.className = 'card-intro' + (getIntro(p) ? '' : ' empty');
    intro.textContent = getIntro(p) || '（暂无中文简介）';
    card.appendChild(intro);

    // tags
    const tags = getAllTags(p);
    const tagsEl = document.createElement('div');
    tagsEl.className = 'card-tags';
    tags.local.forEach(t => tagsEl.appendChild(makeTag(t, 'local')));
    tags.topics.slice(0, 6).forEach(t => tagsEl.appendChild(makeTag(t, 'topic')));
    if (tags.topics.length > 6) {
      const more = document.createElement('span');
      more.className = 'tag topic';
      more.textContent = `+${tags.topics.length - 6}`;
      more.title = tags.topics.slice(6).join(', ');
      tagsEl.appendChild(more);
    }
    card.appendChild(tagsEl);

    // footer
    const footer = document.createElement('div');
    footer.className = 'card-footer';
    const left = document.createElement('span');
    const updated = formatUpdated(p.updated_at);
    left.innerHTML = `⭐ ${p.stargazers_count.toLocaleString()}` +
      (updated ? ` · <span class="card-updated${sortBy === 'updated' ? ' sorted' : ''}" title="仓库更新时间：${escapeHtml(p.updated_at)}">更新 ${updated}</span>` : '') +
      ` · ${escapeHtml(categoryName(local.projectCategories[p.id] || 'c-uncat'))}`;
    footer.appendChild(left);
    if (manageMode) {
      const btn = document.createElement('button');
      btn.className = 'card-edit';
      btn.textContent = '编辑';
      btn.onclick = () => openEditModal(p);
      footer.appendChild(btn);
    }
    card.appendChild(footer);
    return card;
  }

  function makeTag(text, cls) {
    const el = document.createElement('span');
    el.className = 'tag ' + cls;
    el.textContent = text;
    el.onclick = () => {
      if (activeTags.has(text)) activeTags.delete(text); else activeTags.add(text);
      render();
    };
    return el;
  }

  function renderFilters() {
    filtersEl.innerHTML = '';
    if (activeTags.size === 0) { filtersEl.hidden = true; return; }
    filtersEl.hidden = false;
    activeTags.forEach(t => {
      const chip = document.createElement('span');
      chip.className = 'filter-chip';
      chip.innerHTML = `${escapeHtml(t)} <span class="x">×</span>`;
      chip.onclick = () => { activeTags.delete(t); render(); };
      filtersEl.appendChild(chip);
    });
  }

  function langColor(lang) {
    const colors = {
      Python: '#3572A5', JavaScript: '#f1e05a', TypeScript: '#3178c6',
      Rust: '#dea584', Go: '#00ADD8', Java: '#b07219', 'C++': '#f34b7d',
      C: '#555555', Ruby: '#701516', Shell: '#89e051', HTML: '#e34c26',
      CSS: '#563d7c', Vue: '#41b883', Swift: '#ffac45', Kotlin: '#A97BFF'
    };
    return colors[lang] || '#888';
  }

  /* ---------- 编辑弹窗 ---------- */
  function openEditModal(p) {
    syncLocal();
    editingId = p.id;
    $('edit-title').textContent = p.full_name;
    $('edit-intro').value = local.manualIntros[p.id] || '';
    $('edit-tags').value = (local.localTags[p.id] || []).join(', ');
    $('edit-topics').innerHTML = '';
    (p.topics || []).forEach(t => {
      const s = document.createElement('span');
      s.className = 'tag topic';
      s.textContent = t;
      $('edit-topics').appendChild(s);
    });

    const sel = $('edit-category');
    sel.innerHTML = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '（未分类/待整理）';
    sel.appendChild(noneOpt);

    // 按两级结构分组展示，顶级分类和子分类都可以直接归属
    const addOpt = (c, prefix) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = prefix + c.name;
      sel.appendChild(opt);
    };
    const roots = local.categories.filter(c => !c.parent);
    roots.forEach(root => {
      addOpt(root, '');
      local.categories.filter(c => c.parent === root.id).forEach(child => addOpt(child, '　└ '));
    });
    // 父分类被删掉的孤儿分类也要显示出来，避免“分类不见了”
    const rootIds = new Set(roots.map(c => c.id));
    local.categories.filter(c => c.parent && !rootIds.has(c.parent)).forEach(c => addOpt(c, '　└ '));

    const pc = local.projectCategories[p.id];
    sel.value = pc && local.categories.some(c => c.id === pc) ? pc : '';
    $('edit-modal').hidden = false;
  }

  function saveEdit() {
    if (!editingId) return;
    const intro = $('edit-intro').value.trim();
    if (intro) local.manualIntros[editingId] = intro;
    else delete local.manualIntros[editingId];

    const tags = $('edit-tags').value.split(',').map(s => s.trim()).filter(Boolean);
    if (tags.length) local.localTags[editingId] = tags;
    else delete local.localTags[editingId];

    const cat = $('edit-category').value;
    if (cat) local.projectCategories[editingId] = cat;
    else delete local.projectCategories[editingId];

    saveLocal();
    $('edit-modal').hidden = true;
    editingId = null;
    renderTree();
    render();
  }

  /* ---------- 分类弹窗 ---------- */
  let editingCatId = null;
  function openCategoryModal(catId, parentId) {
    syncLocal();
    editingCatId = catId;
    const cat = catId ? local.categories.find(c => c.id === catId) : null;
    $('category-modal-title').textContent = cat ? '编辑分类' : '新增分类';
    $('category-name').value = cat ? cat.name : '';
    $('delete-category').hidden = !cat;

    const sel = $('category-parent');
    sel.innerHTML = '<option value="">（顶级分类）</option>';
    local.categories.filter(c => !c.parent && c.id !== catId).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      sel.appendChild(opt);
    });
    sel.value = cat ? (cat.parent || '') : (parentId || '');
    $('category-modal').hidden = false;
  }

  function saveCategory() {
    const name = $('category-name').value.trim();
    if (!name) { alert('请输入分类名称'); return; }
    const parent = $('category-parent').value || null;
    if (editingCatId) {
      const cat = local.categories.find(c => c.id === editingCatId);
      if (cat) { cat.name = name; cat.parent = parent; }
    } else {
      local.categories.push({
        id: 'c-' + Date.now().toString(36),
        name, parent, createdAt: Date.now()
      });
    }
    saveLocal();
    $('category-modal').hidden = true;
    editingCatId = null;
    renderTree();
    render();
  }

  function deleteCategory() {
    if (!editingCatId) return;
    if (!confirm('删除该分类？其子分类将一并删除，项目会移到「未分类/待整理」。')) return;
    const ids = new Set([editingCatId]);
    let changed = true;
    while (changed) {
      changed = false;
      local.categories.forEach(c => {
        if (c.parent && ids.has(c.parent) && !ids.has(c.id)) {
          ids.add(c.id); changed = true;
        }
      });
    }
    local.categories = local.categories.filter(c => !ids.has(c.id));
    Object.keys(local.projectCategories).forEach(pid => {
      if (ids.has(local.projectCategories[pid])) delete local.projectCategories[pid];
    });
    if (ids.has(selectedCategory)) selectedCategory = 'all';
    saveLocal();
    $('category-modal').hidden = true;
    editingCatId = null;
    renderTree();
    render();
  }

  /* ---------- 导入导出 ---------- */
  function exportData() {
    const blob = new Blob([JSON.stringify(local, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gsw-local-data-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const d = JSON.parse(e.target.result);
        const base = defaultLocal();
        local = { ...base, ...d };
        saveLocal();
        renderTree();
        render();
        alert('导入成功');
      } catch (err) {
        alert('导入失败：文件格式不正确');
      }
    };
    reader.readAsText(file);
  }

  /* ---------- 排序 ---------- */
  function sortProjects() {
    if (sortBy === 'updated') {
      projects.sort((a, b) => {
        const ta = Date.parse(a.updated_at || '') || 0;
        const tb = Date.parse(b.updated_at || '') || 0;
        return tb - ta || (b.stargazers_count || 0) - (a.stargazers_count || 0);
      });
    } else {
      projects.sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0));
    }
  }

  /* ---------- 事件绑定 ---------- */
  $('sort-select').addEventListener('change', (e) => {
    sortBy = e.target.value;
    sortProjects();
    render();
  });
  searchEl.addEventListener('input', () => {
    searchQuery = searchEl.value.trim();
    $('clear-search').hidden = !searchQuery;
    render();
  });
  $('clear-search').onclick = () => {
    searchEl.value = ''; searchQuery = ''; $('clear-search').hidden = true; render();
  };
  $('manage-mode').addEventListener('change', (e) => {
    manageMode = e.target.checked;
    $('add-category-btn').hidden = !manageMode;
    renderTree();
    render();
  });
  $('add-category-btn').onclick = () => openCategoryModal(null, null);
  $('close-modal').onclick = () => { $('edit-modal').hidden = true; };
  $('cancel-edit').onclick = () => { $('edit-modal').hidden = true; };
  $('save-edit').onclick = saveEdit;
  $('close-category-modal').onclick = () => { $('category-modal').hidden = true; };
  $('cancel-category').onclick = () => { $('category-modal').hidden = true; };
  $('save-category').onclick = saveCategory;
  $('delete-category').onclick = deleteCategory;
  $('export-btn').onclick = exportData;
  $('import-btn').onclick = () => $('import-file').click();
  $('import-file').addEventListener('change', (e) => {
    if (e.target.files[0]) importData(e.target.files[0]);
    e.target.value = '';
  });

  // 其他标签页修改了本地数据时同步当前页面
  window.addEventListener('storage', (e) => {
    if (e.key !== LS_KEY) return;
    syncLocal();
    renderTree();
    render();
  });

  /* ---------- 初始化 ---------- */
  async function init() {
    try {
      const resp = await fetch('data/stars.json?t=' + Date.now());
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      projects = Array.isArray(data) ? data : (data.projects || []);
      sortProjects();
      // 标记失效项
      const currentIds = new Set(projects.map(p => String(p.id)));
      local.invalidated = Object.keys(local.projectCategories)
        .filter(id => !currentIds.has(id));
      saveLocal();
    } catch (e) {
      console.error('load data failed', e);
      countEl.textContent = '数据加载失败，请检查 data/stars.json';
    }
    renderTree();
    render();
  }

  init();
})();
