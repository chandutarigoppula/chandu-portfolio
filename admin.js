'use strict';

(function () {
  const SESSION_KEY = 'gh_portfolio_admin_cfg';
  const DATA_PATH = 'data/portfolio.json';
  const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
  const MAX_RESUME_BYTES = 10 * 1024 * 1024;
  const PHOTO_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);
  const RESUME_EXTS = new Set(['pdf', 'doc', 'docx']);

  let gh = null; // { owner, repo, branch, token }
  let dataSha = null;
  let state = null;
  let dirty = false;
  let toastTimer = null;

  const loginScreen = document.getElementById('login-screen');
  const adminShell = document.getElementById('admin-shell');
  const saveBadge = document.getElementById('save-badge');
  const lastSavedEl = document.getElementById('last-saved');
  const repoIndicator = document.getElementById('repo-indicator');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTimestamp(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function normalizeUploadPath(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/^\.?\//, '');
    if (!/^uploads\/[a-zA-Z0-9._-]+$/.test(cleaned)) return '';
    return cleaned;
  }

  function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 3600);
  }

  function setDirty(flag) {
    dirty = flag;
    if (dirty) {
      saveBadge.textContent = 'Unsaved changes';
      saveBadge.classList.add('is-dirty');
    } else {
      saveBadge.textContent = 'Synced with GitHub';
      saveBadge.classList.remove('is-dirty');
    }
  }

  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Safe UTF-8 <-> Base64 helpers
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = b64.replace(/\s/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const idx = result.indexOf(',');
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });
  }

  // ---------- GitHub REST API helpers ----------
  function encodeRepoPath(repoPath) {
    return repoPath.split('/').map(encodeURIComponent).join('/');
  }

  async function ghRequest(path, options = {}) {
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${gh.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {})
    };
    const res = await fetch(`https://api.github.com${path}`, { ...options, headers });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const msg = (json && json.message) || `GitHub API error (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  async function verifyRepoAccess() {
    const info = await ghRequest(`/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`);
    if (!info.permissions || info.permissions.push !== true) {
      throw new Error('This token does not have write (push) permission for that repository.');
    }
    if (!gh.branch && info.default_branch) {
      gh.branch = info.default_branch;
    }
    return info;
  }

  async function fetchRepoFile(repoPath) {
    return ghRequest(
      `/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(gh.branch)}`
    );
  }

  async function putRepoFile(repoPath, base64Content, message, sha) {
    const body = {
      message,
      content: base64Content,
      branch: gh.branch
    };
    if (sha) body.sha = sha;
    return ghRequest(
      `/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/contents/${encodeRepoPath(repoPath)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }
    );
  }

  async function deleteRepoFileIfExists(repoPath, message) {
    try {
      const existing = await fetchRepoFile(repoPath);
      if (existing && existing.sha) {
        await ghRequest(
          `/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/contents/${encodeRepoPath(repoPath)}`,
          {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message,
              sha: existing.sha,
              branch: gh.branch
            })
          }
        );
      }
    } catch (err) {
      if (err.status !== 404) {
        console.warn('Could not delete old file:', err.message);
      }
    }
  }

  // ---------- Auto-detect GitHub Pages owner/repo ----------
  function detectRepoFromUrl() {
    const host = window.location.hostname.toLowerCase();
    const parts = window.location.pathname.split('/').filter(Boolean);
    if (host.endsWith('.github.io')) {
      const owner = host.replace(/\.github\.io$/, '');
      if (parts.length >= 2 || (parts.length === 1 && parts[0] !== 'admin.html')) {
        return { owner, repo: parts[0] };
      }
      return { owner, repo: `${owner}.github.io` };
    }
    return { owner: '', repo: '' };
  }

  function saveConfig(remember) {
    const payload = JSON.stringify(gh);
    if (remember) {
      localStorage.setItem(SESSION_KEY, payload);
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, payload);
      localStorage.removeItem(SESSION_KEY);
    }
  }

  function loadStoredConfig() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      if (cfg && cfg.owner && cfg.repo && cfg.token) {
        return { owner: cfg.owner, repo: cfg.repo, branch: cfg.branch || 'main', token: cfg.token };
      }
    } catch {
      // ignore corrupted storage
    }
    return null;
  }

  function clearStoredConfig() {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  }

  // ---------- DOM helpers ----------
  function makeField(labelText, inputEl, fullWidth = false) {
    const wrap = el('label', fullWidth ? 'field field-full' : 'field');
    wrap.appendChild(el('span', '', labelText));
    wrap.appendChild(inputEl);
    return wrap;
  }

  function moveItem(arr, index, delta) {
    const next = index + delta;
    if (next < 0 || next >= arr.length) return;
    const [moved] = arr.splice(index, 1);
    arr.splice(next, 0, moved);
    setDirty(true);
  }

  function makeOrderControls(arr, index, rerender, deleteLabel) {
    const controls = el('div', 'item-controls');

    const up = el('button', 'btn btn-ghost btn-xs', '↑');
    up.type = 'button';
    up.title = 'Move up';
    up.disabled = index === 0;
    up.addEventListener('click', () => {
      moveItem(arr, index, -1);
      rerender();
    });

    const down = el('button', 'btn btn-ghost btn-xs', '↓');
    down.type = 'button';
    down.title = 'Move down';
    down.disabled = index === arr.length - 1;
    down.addEventListener('click', () => {
      moveItem(arr, index, 1);
      rerender();
    });

    const del = el('button', 'btn btn-danger-ghost btn-xs', deleteLabel || 'Delete');
    del.type = 'button';
    del.addEventListener('click', () => {
      arr.splice(index, 1);
      setDirty(true);
      rerender();
    });

    controls.append(up, down, del);
    return controls;
  }

  function showLogin() {
    adminShell.hidden = true;
    loginScreen.hidden = false;
    setDirty(false);
  }

  function showDashboard() {
    loginScreen.hidden = true;
    adminShell.hidden = false;
    repoIndicator.textContent = `${gh.owner}/${gh.repo} (${gh.branch})`;
  }

  function normalizeState(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    s.profile = s.profile || {};
    s.profile.stats = Array.isArray(s.profile.stats) ? s.profile.stats : [];
    s.profile.photoUrl = normalizeUploadPath(s.profile.photoUrl);
    s.profile.resume = s.profile.resume || { url: '', originalName: '', size: 0, uploadedAt: '' };
    s.profile.resume.url = normalizeUploadPath(s.profile.resume.url);
    s.experience = Array.isArray(s.experience) ? s.experience : [];
    s.education = Array.isArray(s.education) ? s.education : [];
    s.skills = Array.isArray(s.skills)
      ? s.skills.map((k) => (typeof k === 'string' ? { name: k, category: 'General' } : { name: k.name || '', category: k.category || 'General' }))
      : [];
    s.projects = Array.isArray(s.projects) ? s.projects : [];
    s.contact = s.contact || {};
    return s;
  }

  async function loadDataFromGitHub() {
    try {
      const file = await fetchRepoFile(DATA_PATH);
      dataSha = file.sha;
      const decoded = base64ToUtf8(file.content || '');
      state = normalizeState(JSON.parse(decoded));
    } catch (err) {
      if (err.status === 404) {
        dataSha = null;
        state = normalizeState({ profile: { name: 'Your Name' } });
      } else {
        throw err;
      }
    }
    renderAll();
    setDirty(false);
  }

  async function commitPortfolioData(commitMessage) {
    state.updatedAt = new Date().toISOString();
    const content = utf8ToBase64(JSON.stringify(state, null, 2));
    try {
      const res = await putRepoFile(DATA_PATH, content, commitMessage, dataSha);
      dataSha = res.content.sha;
    } catch (err) {
      if (err.status === 409) {
        // Refresh SHA once and retry
        const latest = await fetchRepoFile(DATA_PATH);
        dataSha = latest.sha;
        const retry = await putRepoFile(DATA_PATH, content, commitMessage, dataSha);
        dataSha = retry.content.sha;
      } else {
        throw err;
      }
    }
  }

  // ---------- Init ----------
  async function init() {
    initTabs();
    initStaticBindings();
    initUploadHandlers();

    const detected = detectRepoFromUrl();
    if (detected.owner) document.getElementById('gh-owner').value = detected.owner;
    if (detected.repo) document.getElementById('gh-repo').value = detected.repo;

    const stored = loadStoredConfig();
    if (stored) {
      gh = stored;
      try {
        await verifyRepoAccess();
        await loadDataFromGitHub();
        showDashboard();
        return;
      } catch {
        clearStoredConfig();
        gh = null;
      }
    }
    showLogin();
  }

  function initTabs() {
    const buttons = document.querySelectorAll('.tab-btn');
    const panels = document.querySelectorAll('.panel');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        buttons.forEach((b) => b.classList.toggle('is-active', b === btn));
        panels.forEach((p) => p.classList.toggle('is-active', p.dataset.panel === tab));
      });
    });
  }

  function initStaticBindings() {
    const loginForm = document.getElementById('login-form');
    const loginError = document.getElementById('login-error');
    const loginSubmit = document.getElementById('login-submit');

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      loginError.hidden = true;
      const owner = document.getElementById('gh-owner').value.trim();
      const repo = document.getElementById('gh-repo').value.trim();
      const branch = document.getElementById('gh-branch').value.trim() || 'main';
      const token = document.getElementById('gh-token').value.trim();
      const remember = document.getElementById('gh-remember').checked;

      if (!owner || !repo || !token) {
        loginError.textContent = 'Please enter your GitHub username, repository name, and token.';
        loginError.hidden = false;
        return;
      }

      loginSubmit.disabled = true;
      loginSubmit.textContent = 'Connecting…';
      gh = { owner, repo, branch, token };
      try {
        await verifyRepoAccess();
        saveConfig(remember);
        await loadDataFromGitHub();
        document.getElementById('gh-token').value = '';
        showDashboard();
        showToast('Connected to GitHub');
      } catch (err) {
        gh = null;
        loginError.textContent = err.message || 'Could not connect to repository.';
        loginError.hidden = false;
      } finally {
        loginSubmit.disabled = false;
        loginSubmit.textContent = 'Connect & Sign In';
      }
    });

    document.getElementById('logout-btn').addEventListener('click', () => {
      if (dirty && !window.confirm('You have unsaved changes. Sign out anyway?')) return;
      clearStoredConfig();
      gh = null;
      dataSha = null;
      showLogin();
      showToast('Signed out');
    });

    document.getElementById('save-all-btn').addEventListener('click', saveAll);

    [
      ['prof-name', 'name'],
      ['prof-title', 'title'],
      ['prof-badge', 'badge'],
      ['prof-location', 'location'],
      ['prof-intro', 'intro']
    ].forEach(([id, key]) => {
      document.getElementById(id).addEventListener('input', (e) => {
        if (!state) return;
        state.profile[key] = e.target.value;
        setDirty(true);
      });
    });

    [
      ['contact-email', 'email'],
      ['contact-phone', 'phone'],
      ['contact-location', 'location'],
      ['contact-linkedin', 'linkedin'],
      ['contact-github', 'github'],
      ['contact-website', 'website']
    ].forEach(([id, key]) => {
      document.getElementById(id).addEventListener('input', (e) => {
        if (!state) return;
        state.contact[key] = e.target.value;
        setDirty(true);
      });
    });

    document.getElementById('add-stat-btn').addEventListener('click', () => {
      if (!state) return;
      if (state.profile.stats.length >= 6) {
        showToast('You can add up to 6 highlight stats.', true);
        return;
      }
      state.profile.stats.push({ value: '', label: '' });
      setDirty(true);
      renderStats();
    });

    document.getElementById('add-exp-btn').addEventListener('click', () => {
      if (!state) return;
      state.experience.unshift({ id: uid('exp'), role: '', company: '', location: '', period: '', highlights: [] });
      setDirty(true);
      renderExperience();
    });

    document.getElementById('add-proj-btn').addEventListener('click', () => {
      if (!state) return;
      state.projects.unshift({ id: uid('proj'), title: '', category: '', description: '', impact: '', tags: [], url: '' });
      setDirty(true);
      renderProjects();
    });

    document.getElementById('add-edu-btn').addEventListener('click', () => {
      if (!state) return;
      state.education.unshift({ id: uid('edu'), degree: '', institution: '', location: '', period: '', percentage: '', details: '' });
      setDirty(true);
      renderEducation();
    });

    const addSkill = () => {
      if (!state) return;
      const nameInput = document.getElementById('new-skill-name');
      const catInput = document.getElementById('new-skill-category');
      const name = nameInput.value.trim();
      const category = catInput.value.trim() || 'General';
      if (!name) {
        nameInput.focus();
        return;
      }
      if (state.skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
        showToast('That skill is already in your list.', true);
        return;
      }
      state.skills.push({ name, category });
      nameInput.value = '';
      setDirty(true);
      renderSkills();
      nameInput.focus();
    };

    document.getElementById('add-skill-btn').addEventListener('click', addSkill);
    document.getElementById('new-skill-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addSkill();
      }
    });
    document.getElementById('new-skill-category').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addSkill();
      }
    });
  }

  // ---------- Renderers ----------
  function renderAll() {
    document.getElementById('prof-name').value = state.profile.name || '';
    document.getElementById('prof-title').value = state.profile.title || '';
    document.getElementById('prof-badge').value = state.profile.badge || '';
    document.getElementById('prof-location').value = state.profile.location || '';
    document.getElementById('prof-intro').value = state.profile.intro || '';

    document.getElementById('contact-email').value = state.contact.email || '';
    document.getElementById('contact-phone').value = state.contact.phone || '';
    document.getElementById('contact-location').value = state.contact.location || '';
    document.getElementById('contact-linkedin').value = state.contact.linkedin || '';
    document.getElementById('contact-github').value = state.contact.github || '';
    document.getElementById('contact-website').value = state.contact.website || '';

    lastSavedEl.textContent = formatTimestamp(state.updatedAt);

    renderStats();
    renderExperience();
    renderProjects();
    renderSkills();
    renderEducation();
    renderMedia();
  }

  function renderStats() {
    const container = document.getElementById('stats-editor');
    container.replaceChildren();
    if (state.profile.stats.length === 0) {
      container.appendChild(el('div', 'empty-note', 'No stats added. Click "+ Add Stat" to highlight key numbers.'));
      return;
    }

    state.profile.stats.forEach((stat, idx) => {
      const card = el('div', 'item-card');
      const row = el('div', 'stat-row');

      const valInput = el('input');
      valInput.type = 'text';
      valInput.maxLength = 30;
      valInput.placeholder = 'e.g. B.Tech';
      valInput.value = stat.value || '';
      valInput.addEventListener('input', (e) => {
        stat.value = e.target.value;
        setDirty(true);
      });

      const labelInput = el('input');
      labelInput.type = 'text';
      labelInput.maxLength = 50;
      labelInput.placeholder = 'e.g. Final Year (Cybersecurity)';
      labelInput.value = stat.label || '';
      labelInput.addEventListener('input', (e) => {
        stat.label = e.target.value;
        setDirty(true);
      });

      row.append(
        makeField('Value', valInput),
        makeField('Label', labelInput),
        makeOrderControls(state.profile.stats, idx, renderStats, 'Remove')
      );
      card.appendChild(row);
      container.appendChild(card);
    });
  }

  function renderExperience() {
    const container = document.getElementById('experience-editor');
    container.replaceChildren();
    if (state.experience.length === 0) {
      container.appendChild(el('div', 'empty-note', 'No work experience added yet. Click "+ Add Role" to start.'));
      return;
    }

    state.experience.forEach((item, idx) => {
      const card = el('div', 'item-card');
      const head = el('div', 'item-card-head');
      const titleEl = el('span', 'item-card-title', item.role || item.company || `Role #${idx + 1}`);
      head.append(titleEl, makeOrderControls(state.experience, idx, renderExperience));
      card.appendChild(head);

      const grid = el('div', 'form-grid');

      const roleIn = el('input');
      roleIn.type = 'text';
      roleIn.value = item.role || '';
      roleIn.addEventListener('input', (e) => {
        item.role = e.target.value;
        titleEl.textContent = item.role || item.company || `Role #${idx + 1}`;
        setDirty(true);
      });

      const compIn = el('input');
      compIn.type = 'text';
      compIn.value = item.company || '';
      compIn.addEventListener('input', (e) => {
        item.company = e.target.value;
        titleEl.textContent = item.role || item.company || `Role #${idx + 1}`;
        setDirty(true);
      });

      const locIn = el('input');
      locIn.type = 'text';
      locIn.value = item.location || '';
      locIn.addEventListener('input', (e) => {
        item.location = e.target.value;
        setDirty(true);
      });

      const periodIn = el('input');
      periodIn.type = 'text';
      periodIn.value = item.period || '';
      periodIn.addEventListener('input', (e) => {
        item.period = e.target.value;
        setDirty(true);
      });

      const hlIn = el('textarea');
      hlIn.rows = 3;
      hlIn.placeholder = 'One achievement or responsibility per line';
      hlIn.value = Array.isArray(item.highlights) ? item.highlights.join('\n') : '';
      hlIn.addEventListener('input', (e) => {
        item.highlights = e.target.value.split('\n').map((l) => l.trim()).filter(Boolean);
        setDirty(true);
      });

      grid.append(
        makeField('Job Title / Role', roleIn),
        makeField('Company', compIn),
        makeField('Location', locIn),
        makeField('Dates / Period', periodIn),
        makeField('Key Highlights (one per line)', hlIn, true)
      );
      card.appendChild(grid);
      container.appendChild(card);
    });
  }

  function renderProjects() {
    const container = document.getElementById('projects-editor');
    container.replaceChildren();
    if (state.projects.length === 0) {
      container.appendChild(el('div', 'empty-note', 'No projects added yet. Click "+ Add Project" to showcase your work.'));
      return;
    }

    state.projects.forEach((item, idx) => {
      const card = el('div', 'item-card');
      const head = el('div', 'item-card-head');
      const titleEl = el('span', 'item-card-title', item.title || `Project #${idx + 1}`);
      head.append(titleEl, makeOrderControls(state.projects, idx, renderProjects));
      card.appendChild(head);

      const grid = el('div', 'form-grid');

      const titleIn = el('input');
      titleIn.type = 'text';
      titleIn.value = item.title || '';
      titleIn.addEventListener('input', (e) => {
        item.title = e.target.value;
        titleEl.textContent = item.title || `Project #${idx + 1}`;
        setDirty(true);
      });

      const catIn = el('input');
      catIn.type = 'text';
      catIn.value = item.category || '';
      catIn.addEventListener('input', (e) => {
        item.category = e.target.value;
        setDirty(true);
      });

      const descIn = el('textarea');
      descIn.rows = 3;
      descIn.value = item.description || '';
      descIn.addEventListener('input', (e) => {
        item.description = e.target.value;
        setDirty(true);
      });

      const impactIn = el('input');
      impactIn.type = 'text';
      impactIn.value = item.impact || '';
      impactIn.addEventListener('input', (e) => {
        item.impact = e.target.value;
        setDirty(true);
      });

      const tagsIn = el('input');
      tagsIn.type = 'text';
      tagsIn.value = Array.isArray(item.tags) ? item.tags.join(', ') : '';
      tagsIn.placeholder = 'Comma-separated: Python, ML, Security';
      tagsIn.addEventListener('input', (e) => {
        item.tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean);
        setDirty(true);
      });

      const urlIn = el('input');
      urlIn.type = 'url';
      urlIn.value = item.url || '';
      urlIn.placeholder = 'Optional link: https://...';
      urlIn.addEventListener('input', (e) => {
        item.url = e.target.value;
        setDirty(true);
      });

      grid.append(
        makeField('Project Title', titleIn),
        makeField('Category', catIn),
        makeField('Description', descIn, true),
        makeField('Impact / Outcome (optional)', impactIn),
        makeField('Tags (comma-separated)', tagsIn),
        makeField('Project Link (optional)', urlIn, true)
      );
      card.appendChild(grid);
      container.appendChild(card);
    });
  }

  function renderSkills() {
    const container = document.getElementById('skills-editor');
    container.replaceChildren();
    if (state.skills.length === 0) {
      container.appendChild(el('span', 'muted', 'No skills added yet. Use the form above to add skills.'));
      return;
    }

    state.skills.forEach((skill, idx) => {
      const chip = el('div', 'skill-edit-chip');
      chip.appendChild(el('strong', '', skill.name));
      if (skill.category) chip.appendChild(el('span', 'skill-edit-cat', skill.category));
      const removeBtn = el('button', 'chip-remove', '×');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', `Remove ${skill.name}`);
      removeBtn.addEventListener('click', () => {
        state.skills.splice(idx, 1);
        setDirty(true);
        renderSkills();
      });
      chip.appendChild(removeBtn);
      container.appendChild(chip);
    });
  }

  function renderEducation() {
    const container = document.getElementById('education-editor');
    container.replaceChildren();
    if (state.education.length === 0) {
      container.appendChild(el('div', 'empty-note', 'No education details added yet. Click "+ Add Education".'));
      return;
    }

    state.education.forEach((item, idx) => {
      const card = el('div', 'item-card');
      const head = el('div', 'item-card-head');
      const titleEl = el('span', 'item-card-title', item.degree || item.institution || `Education #${idx + 1}`);
      head.append(titleEl, makeOrderControls(state.education, idx, renderEducation));
      card.appendChild(head);

      const grid = el('div', 'form-grid');

      const degIn = el('input');
      degIn.type = 'text';
      degIn.value = item.degree || '';
      degIn.addEventListener('input', (e) => {
        item.degree = e.target.value;
        titleEl.textContent = item.degree || item.institution || `Education #${idx + 1}`;
        setDirty(true);
      });

      const instIn = el('input');
      instIn.type = 'text';
      instIn.value = item.institution || '';
      instIn.addEventListener('input', (e) => {
        item.institution = e.target.value;
        titleEl.textContent = item.degree || item.institution || `Education #${idx + 1}`;
        setDirty(true);
      });

      const locIn = el('input');
      locIn.type = 'text';
      locIn.value = item.location || '';
      locIn.addEventListener('input', (e) => {
        item.location = e.target.value;
        setDirty(true);
      });

      const periodIn = el('input');
      periodIn.type = 'text';
      periodIn.value = item.period || '';
      periodIn.placeholder = 'e.g. 2023 – 2027';
      periodIn.addEventListener('input', (e) => {
        item.period = e.target.value;
        setDirty(true);
      });

      const pctIn = el('input');
      pctIn.type = 'text';
      pctIn.maxLength = 30;
      pctIn.value = item.percentage || '';
      pctIn.placeholder = 'e.g. 85% or 8.5 CGPA';
      pctIn.addEventListener('input', (e) => {
        item.percentage = e.target.value;
        setDirty(true);
      });

      const detailsIn = el('textarea');
      detailsIn.rows = 2;
      detailsIn.value = item.details || '';
      detailsIn.placeholder = 'Optional honors or specialization';
      detailsIn.addEventListener('input', (e) => {
        item.details = e.target.value;
        setDirty(true);
      });

      grid.append(
        makeField('Degree / Certification', degIn),
        makeField('Institution', instIn),
        makeField('Location', locIn),
        makeField('Dates / Period', periodIn),
        makeField('Percentage / CGPA', pctIn),
        makeField('Additional Details', detailsIn, true)
      );
      card.appendChild(grid);
      container.appendChild(card);
    });
  }

  function renderMedia(previewDataUrl) {
    const photoImg = document.getElementById('admin-photo-img');
    const photoEmpty = document.getElementById('admin-photo-empty');
    const photoRemove = document.getElementById('photo-remove-btn');
    const photoPath = normalizeUploadPath(state.profile.photoUrl);

    if (previewDataUrl) {
      photoImg.src = previewDataUrl;
      photoImg.hidden = false;
      photoEmpty.hidden = true;
      photoRemove.hidden = false;
    } else if (photoPath) {
      photoImg.src = `./${photoPath}?v=${Date.now()}`;
      photoImg.hidden = false;
      photoEmpty.hidden = true;
      photoRemove.hidden = false;
    } else {
      photoImg.hidden = true;
      photoEmpty.hidden = false;
      photoRemove.hidden = true;
    }

    const resume = state.profile.resume || {};
    const resumeName = document.getElementById('resume-file-name');
    const resumeMeta = document.getElementById('resume-file-meta');
    const resumeTest = document.getElementById('resume-test-link');
    const resumeRemove = document.getElementById('resume-remove-btn');
    const resumePath = normalizeUploadPath(resume.url);

    if (resumePath) {
      resumeName.textContent = resume.originalName || 'Uploaded resume';
      resumeMeta.textContent = `${formatBytes(resume.size)} · Uploaded ${formatTimestamp(resume.uploadedAt)}`;
      resumeTest.href = `./${resumePath}`;
      resumeTest.setAttribute('download', resume.originalName || 'resume');
      resumeTest.hidden = false;
      resumeRemove.hidden = false;
    } else {
      resumeName.textContent = 'No resume uploaded';
      resumeMeta.textContent = 'Upload a file to enable the Download Resume button on your portfolio.';
      resumeTest.hidden = true;
      resumeRemove.hidden = true;
    }
  }

  // ---------- Save ----------
  async function saveAll() {
    if (!state || !gh) return;
    const btn = document.getElementById('save-all-btn');
    btn.disabled = true;
    btn.textContent = 'Publishing…';
    try {
      await commitPortfolioData('Update portfolio content via admin dashboard');
      renderAll();
      setDirty(false);
      showToast('Published to GitHub! Live site updates in ~30–60s.');
    } catch (err) {
      showToast(err.message || 'Could not publish changes.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save & Publish';
    }
  }

  // ---------- Uploads ----------
  function bindDropZone(zoneEl, inputEl, onFile) {
    zoneEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      zoneEl.classList.add('is-dragover');
    });
    zoneEl.addEventListener('dragleave', () => zoneEl.classList.remove('is-dragover'));
    zoneEl.addEventListener('drop', (e) => {
      e.preventDefault();
      zoneEl.classList.remove('is-dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) onFile(file);
    });
    inputEl.addEventListener('change', () => {
      const file = inputEl.files && inputEl.files[0];
      if (file) onFile(file);
      inputEl.value = '';
    });
  }

  function initUploadHandlers() {
    const photoInput = document.getElementById('photo-input');
    document.getElementById('photo-pick-btn').addEventListener('click', () => photoInput.click());
    bindDropZone(document.getElementById('photo-drop-zone'), photoInput, uploadPhoto);

    document.getElementById('photo-remove-btn').addEventListener('click', async () => {
      if (!window.confirm('Remove your profile photo from GitHub?')) return;
      const oldPath = normalizeUploadPath(state.profile.photoUrl);
      try {
        state.profile.photoUrl = '';
        await commitPortfolioData('Remove profile photo');
        if (oldPath) await deleteRepoFileIfExists(oldPath, 'Delete old profile photo');
        lastSavedEl.textContent = formatTimestamp(state.updatedAt);
        renderMedia();
        showToast('Photo removed from GitHub');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    const resumeInput = document.getElementById('resume-input');
    document.getElementById('resume-pick-btn').addEventListener('click', () => resumeInput.click());
    bindDropZone(document.getElementById('resume-drop-zone'), resumeInput, uploadResume);

    document.getElementById('resume-remove-btn').addEventListener('click', async () => {
      if (!window.confirm('Remove your uploaded resume from GitHub?')) return;
      const oldPath = state.profile.resume && normalizeUploadPath(state.profile.resume.url);
      try {
        state.profile.resume = { url: '', originalName: '', size: 0, uploadedAt: '' };
        await commitPortfolioData('Remove resume');
        if (oldPath) await deleteRepoFileIfExists(oldPath, 'Delete old resume');
        lastSavedEl.textContent = formatTimestamp(state.updatedAt);
        renderMedia();
        showToast('Resume removed from GitHub');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  function sanitizeExt(filename, allowed, fallback) {
    const idx = filename.lastIndexOf('.');
    const ext = idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
    return allowed.has(ext) ? ext : fallback;
  }

  async function uploadPhoto(file) {
    const ext = sanitizeExt(file.name || '', PHOTO_EXTS, '');
    if (!ext) {
      showToast('Only JPG, PNG, and WebP images are allowed (max 2 MB).', true);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      showToast('Photo is too large. Maximum allowed size is 2 MB.', true);
      return;
    }

    const oldPath = normalizeUploadPath(state.profile.photoUrl);
    const filename = `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const repoPath = `uploads/${filename}`;

    showToast('Uploading photo to GitHub…');
    try {
      const b64 = await fileToBase64(file);
      await putRepoFile(repoPath, b64, `Upload profile photo ${filename}`);
      state.profile.photoUrl = repoPath;
      await commitPortfolioData('Update profile photo path');
      if (oldPath && oldPath !== repoPath) {
        await deleteRepoFileIfExists(oldPath, 'Remove previous profile photo');
      }
      lastSavedEl.textContent = formatTimestamp(state.updatedAt);
      renderMedia(`data:${file.type || 'image/jpeg'};base64,${b64}`);
      showToast('Photo uploaded! Live site updates in ~30–60s.');
    } catch (err) {
      showToast(err.message || 'Photo upload failed.', true);
    }
  }

  async function uploadResume(file) {
    const ext = sanitizeExt(file.name || '', RESUME_EXTS, '');
    if (!ext) {
      showToast('Only PDF, DOC, and DOCX files are allowed (max 10 MB).', true);
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      showToast('Resume is too large. Maximum allowed size is 10 MB.', true);
      return;
    }

    const oldPath = state.profile.resume && normalizeUploadPath(state.profile.resume.url);
    const filename = `resume-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const repoPath = `uploads/${filename}`;
    const cleanName = (file.name || `resume.${ext}`).replace(/[^a-zA-Z0-9._ -]/g, '_').trim();

    showToast('Uploading resume to GitHub…');
    try {
      const b64 = await fileToBase64(file);
      await putRepoFile(repoPath, b64, `Upload resume ${filename}`);
      state.profile.resume = {
        url: repoPath,
        originalName: cleanName,
        size: file.size,
        uploadedAt: new Date().toISOString()
      };
      await commitPortfolioData('Update resume link');
      if (oldPath && oldPath !== repoPath) {
        await deleteRepoFileIfExists(oldPath, 'Remove previous resume');
      }
      lastSavedEl.textContent = formatTimestamp(state.updatedAt);
      renderMedia();
      showToast('Resume uploaded! Live site updates in ~30–60s.');
    } catch (err) {
      showToast(err.message || 'Resume upload failed.', true);
    }
  }

  init();
})();
