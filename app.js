'use strict';

(function () {
  const THEME_KEY = 'portfolio_theme_v2';

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  function safeExternalUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
      return '';
    } catch {
      return '';
    }
  }

  // Safely resolve relative local upload path (works under both / and /repo-name/)
  function safeUploadPath(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/^\.?\//, '');
    if (!/^uploads\/[a-zA-Z0-9._-]+$/.test(cleaned)) return '';
    return `./${cleaned}`;
  }

  function getInitials(name) {
    if (!name || typeof name !== 'string') return 'TC';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'TC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  let toastTimer;
  function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2600);
  }

  // Theme setup (defaults to Matte Black + Neon Red + White)
  function initTheme() {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') {
      document.documentElement.setAttribute('data-theme', stored);
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
    }

    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem(THEME_KEY, next);
      });
    }
  }

  function initMobileMenu() {
    const toggle = document.getElementById('menu-toggle');
    const menu = document.getElementById('mobile-nav');
    if (!toggle || !menu) return;

    toggle.addEventListener('click', () => {
      const open = !menu.hidden;
      menu.hidden = open;
      toggle.setAttribute('aria-expanded', String(!open));
    });

    menu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        menu.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  function initTiltCard() {
    const scene = document.getElementById('tilt-scene');
    const card = document.getElementById('tilt-card');
    const glare = document.getElementById('tilt-glare');
    if (!scene || !card || !glare) return;

    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const maxTilt = 14;
    let rafId = null;

    function updateTilt(clientX, clientY) {
      const rect = scene.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const rotateY = (px - 0.5) * maxTilt * 2;
      const rotateX = (0.5 - py) * maxTilt * 2;

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        card.classList.add('is-tilting');
        card.style.transform = `rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.02, 1.02, 1.02)`;
        glare.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,255,255,0.34), rgba(255,255,255,0.06) 35%, transparent 68%)`;
      });
    }

    function resetTilt() {
      if (rafId) cancelAnimationFrame(rafId);
      card.classList.remove('is-tilting');
      card.style.transform = 'rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    }

    scene.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      updateTilt(e.clientX, e.clientY);
    });

    scene.addEventListener('pointerleave', resetTilt);

    scene.addEventListener('touchmove', (e) => {
      if (!e.touches.length) return;
      const touch = e.touches[0];
      updateTilt(touch.clientX, touch.clientY);
    }, { passive: true });
    scene.addEventListener('touchend', resetTilt);
  }

  let revealObserver;
  function observeReveals() {
    const items = document.querySelectorAll('.reveal:not(.is-visible)');
    if (!('IntersectionObserver' in window)) {
      items.forEach((n) => n.classList.add('is-visible'));
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12 }
      );
    }
    items.forEach((n) => revealObserver.observe(n));
  }

  function renderHero(data) {
    const profile = data.profile || {};
    const contact = data.contact || {};
    const name = profile.name || 'Portfolio';

    document.title = profile.title ? `${name} — ${profile.title}` : name;
    document.getElementById('nav-brand').textContent = name;
    document.getElementById('hero-name').textContent = name;
    document.getElementById('hero-role').textContent = profile.title || '';
    document.getElementById('hero-intro').textContent = profile.intro || '';
    document.getElementById('float-role').textContent = profile.title || name;
    document.getElementById('footer-copy').textContent = `© ${new Date().getFullYear()} ${name}`;

    const badgeWrap = document.getElementById('hero-badge');
    const badgeText = document.getElementById('hero-badge-text');
    if (profile.badge) {
      badgeText.textContent = profile.badge;
      badgeWrap.hidden = false;
    } else {
      badgeWrap.hidden = true;
    }

    const locWrap = document.getElementById('hero-location');
    const locText = document.getElementById('hero-location-text');
    const locationVal = profile.location || contact.location || '';
    if (locationVal) {
      locText.textContent = locationVal;
      locWrap.hidden = false;
    } else {
      locWrap.hidden = true;
    }

    // Resume direct static download
    const resumeBtn = document.getElementById('resume-btn');
    const resumePath = profile.resume && safeUploadPath(profile.resume.url);
    if (resumePath) {
      resumeBtn.href = resumePath;
      resumeBtn.setAttribute('download', profile.resume.originalName || 'resume');
      resumeBtn.hidden = false;
    } else {
      resumeBtn.hidden = true;
    }

    // Photo
    const photoImg = document.getElementById('profile-photo');
    const placeholder = document.getElementById('photo-placeholder');
    document.getElementById('photo-initials').textContent = getInitials(name);
    const photoPath = safeUploadPath(profile.photoUrl);
    if (photoPath) {
      const ver = data.updatedAt ? `?v=${encodeURIComponent(data.updatedAt)}` : '';
      photoImg.onerror = () => {
        photoImg.hidden = true;
        placeholder.hidden = false;
      };
      photoImg.src = `${photoPath}${ver}`;
      photoImg.alt = `${name} portrait`;
      photoImg.hidden = false;
      placeholder.hidden = true;
    } else {
      photoImg.hidden = true;
      placeholder.hidden = false;
    }

    // Social links
    const socials = document.getElementById('hero-socials');
    socials.replaceChildren();
    const links = [
      { label: 'LinkedIn', url: safeExternalUrl(contact.linkedin) },
      { label: 'GitHub', url: safeExternalUrl(contact.github) },
      { label: 'Website', url: safeExternalUrl(contact.website) }
    ].filter((l) => l.url);

    links.forEach((item) => {
      const a = el('a', 'social-chip', item.label);
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      socials.appendChild(a);
    });

    // Stats strip
    const statsGrid = document.getElementById('stats-grid');
    statsGrid.replaceChildren();
    const stats = Array.isArray(profile.stats) ? profile.stats : [];
    if (stats.length > 0) {
      stats.forEach((s) => {
        const card = el('div', 'stat-item');
        card.appendChild(el('div', 'stat-value', s.value || ''));
        card.appendChild(el('div', 'stat-label', s.label || ''));
        statsGrid.appendChild(card);
      });
      statsGrid.hidden = false;
    } else {
      statsGrid.hidden = true;
    }
  }

  function renderExperience(items) {
    const container = document.getElementById('experience-list');
    container.replaceChildren();
    if (!Array.isArray(items) || items.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No work experience added yet. Add roles in the Admin Dashboard.'));
      return;
    }

    items.forEach((item) => {
      const card = el('article', 'timeline-item reveal');
      const top = el('div', 'timeline-top');
      top.appendChild(el('h3', 'timeline-role', item.role || 'Role'));
      if (item.period) {
        top.appendChild(el('span', 'timeline-period', item.period));
      }
      card.appendChild(top);

      const companyParts = [item.company, item.location].filter(Boolean);
      if (companyParts.length) {
        card.appendChild(el('p', 'timeline-company', companyParts.join(' · ')));
      }

      if (Array.isArray(item.highlights) && item.highlights.length > 0) {
        const ul = el('ul', 'timeline-highlights');
        item.highlights.forEach((h) => ul.appendChild(el('li', '', h)));
        card.appendChild(ul);
      }
      container.appendChild(card);
    });
  }

  function renderProjects(items) {
    const container = document.getElementById('projects-list');
    container.replaceChildren();
    if (!Array.isArray(items) || items.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No projects added yet. Showcase your work from the Admin Dashboard.'));
      return;
    }

    items.forEach((item) => {
      const card = el('article', 'project-card reveal');
      if (item.category) {
        card.appendChild(el('span', 'project-category', item.category));
      }
      card.appendChild(el('h3', 'project-title', item.title || 'Project'));
      if (item.description) {
        card.appendChild(el('p', 'project-desc', item.description));
      }
      if (item.impact) {
        card.appendChild(el('div', 'project-impact', item.impact));
      }
      if (Array.isArray(item.tags) && item.tags.length > 0) {
        const tagRow = el('div', 'tag-row');
        item.tags.forEach((t) => tagRow.appendChild(el('span', 'tag', t)));
        card.appendChild(tagRow);
      }
      const url = safeExternalUrl(item.url);
      if (url) {
        const link = el('a', 'project-link', 'View project →');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        card.appendChild(link);
      }
      container.appendChild(card);
    });
  }

  function renderSkills(items) {
    const container = document.getElementById('skills-list');
    container.replaceChildren();
    if (!Array.isArray(items) || items.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No skills added yet. Add skills from the Admin Dashboard.'));
      return;
    }

    const groups = new Map();
    items.forEach((raw) => {
      const name = typeof raw === 'string' ? raw : raw && raw.name;
      const category = (typeof raw === 'object' && raw && raw.category) || 'General';
      if (!name) return;
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(name);
    });

    groups.forEach((skills, category) => {
      const group = el('div', 'skill-group reveal');
      group.appendChild(el('h3', '', category));
      const chips = el('div', 'skill-chips');
      skills.forEach((skillName) => chips.appendChild(el('span', 'skill-chip', skillName)));
      group.appendChild(chips);
      container.appendChild(group);
    });
  }

  function renderEducation(items) {
    const container = document.getElementById('education-list');
    container.replaceChildren();
    if (!Array.isArray(items) || items.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No education details added yet. Update them in the Admin Dashboard.'));
      return;
    }

    items.forEach((item) => {
      const card = el('article', 'edu-card reveal');
      if (item.period || item.percentage) {
        const meta = el('div', 'edu-meta');
        if (item.period) meta.appendChild(el('span', 'edu-period', item.period));
        if (item.percentage) meta.appendChild(el('span', 'edu-percentage', item.percentage));
        card.appendChild(meta);
      }
      card.appendChild(el('h3', 'edu-degree', item.degree || 'Degree'));
      const schoolParts = [item.institution, item.location].filter(Boolean);
      if (schoolParts.length) {
        card.appendChild(el('p', 'edu-school', schoolParts.join(' · ')));
      }
      if (item.details) {
        card.appendChild(el('p', 'edu-details', item.details));
      }
      container.appendChild(card);
    });
  }

  function renderContact(contact) {
    const container = document.getElementById('contact-list');
    container.replaceChildren();
    const c = contact || {};
    const cards = [];

    if (c.email) {
      const item = el('div', 'contact-item');
      item.appendChild(el('span', 'contact-label', 'Email'));
      const link = el('a', 'contact-value', c.email);
      link.href = `mailto:${c.email}`;
      item.appendChild(link);

      const copyBtn = el('button', 'contact-action', 'Copy email');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(c.email);
          showToast('Email copied to clipboard');
        } catch {
          showToast('Select the email address to copy');
        }
      });
      item.appendChild(copyBtn);
      cards.push(item);
    }

    if (c.phone) {
      const item = el('a', 'contact-item');
      item.href = `tel:${c.phone.replace(/[^\d+]/g, '')}`;
      item.appendChild(el('span', 'contact-label', 'Phone'));
      item.appendChild(el('span', 'contact-value', c.phone));
      cards.push(item);
    }

    if (c.location) {
      const item = el('div', 'contact-item');
      item.appendChild(el('span', 'contact-label', 'Location'));
      item.appendChild(el('span', 'contact-value', c.location));
      cards.push(item);
    }

    const socialEntries = [
      { label: 'LinkedIn', value: safeExternalUrl(c.linkedin) },
      { label: 'GitHub', value: safeExternalUrl(c.github) },
      { label: 'Website', value: safeExternalUrl(c.website) }
    ].filter((s) => s.value);

    socialEntries.forEach((s) => {
      const item = el('a', 'contact-item');
      item.href = s.value;
      item.target = '_blank';
      item.rel = 'noopener noreferrer';
      item.appendChild(el('span', 'contact-label', s.label));
      item.appendChild(el('span', 'contact-value', s.value.replace(/^https?:\/\/(www\.)?/, '')));
      cards.push(item);
    });

    if (cards.length === 0) {
      container.appendChild(el('div', 'empty-state', 'Add your contact details in the Admin Dashboard.'));
      return;
    }

    cards.forEach((card) => container.appendChild(card));
  }

  async function loadPortfolio() {
    try {
      const res = await fetch(`./data/portfolio.json?v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to fetch portfolio data.');
      const data = await res.json();
      renderHero(data);
      renderExperience(data.experience);
      renderProjects(data.projects);
      renderSkills(data.skills);
      renderEducation(data.education);
      renderContact(data.contact);
      observeReveals();
    } catch (err) {
      console.error(err);
      document.getElementById('hero-name').textContent = 'Unable to load portfolio';
      document.getElementById('hero-intro').textContent = 'Please verify that data/portfolio.json is present in your repository.';
    }
  }

  initTheme();
  initMobileMenu();
  initTiltCard();
  loadPortfolio();
})();
