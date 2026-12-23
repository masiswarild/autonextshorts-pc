(() => {
  let settings = {
    enabled: true,
    skipSponsoredShorts: true,
    mode: "onEnd", // "onEnd" | "timer"
    delaySec: 15
  };

  let attachedVideo = null;
  let lastUrl = location.href;
  let lastSwitchTime = 0;
  let lastSkipTime = 0;
  let timerId = null;

  function loadSettings() {
    chrome.storage.sync.get(["enabled", "skipSponsoredShorts", "mode", "delaySec"], (res) => {
      if (typeof res.enabled === "boolean") settings.enabled = res.enabled;
      if (typeof res.skipSponsoredShorts === "boolean") settings.skipSponsoredShorts = res.skipSponsoredShorts;
      if (res.mode === "onEnd" || res.mode === "timer") settings.mode = res.mode;
      if (typeof res.delaySec === "number") settings.delaySec = res.delaySec;
      restartTimerIfNeeded();
    });
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.enabled) settings.enabled = changes.enabled.newValue;
    if (changes.skipSponsoredShorts) settings.skipSponsoredShorts = changes.skipSponsoredShorts.newValue;
    if (changes.mode) settings.mode = changes.mode.newValue;
    if (changes.delaySec) settings.delaySec = changes.delaySec.newValue;
    restartTimerIfNeeded();
  });

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && parseFloat(style.opacity || "1") > 0;
  }

  function getPlatform() {
    const host = location.hostname;
    if (host.includes("youtube.com")) return "youtube";
    if (host.includes("instagram.com")) return "instagram";
    if (host.includes("tiktok.com")) return "tiktok";
    return "other";
  }

  function isSupportedShortsPage() {
    const platform = getPlatform();
    const path = location.pathname;
    if (platform === "youtube") return path.startsWith("/shorts/");
    if (platform === "instagram") return path.includes("/reels/") || path.includes("/reel/");
    if (platform === "tiktok") {
      // Sadece video izleme / buyutulmus akis sayfalarinda calis (ana sayfa grid'inde degil)
      if (path.includes("/video/") || path.includes("/photo/") || path.includes("/t/")) return true;
      const hasModal = Boolean(
        document.querySelector("[data-e2e='browse-video']") ||
        document.querySelector("[class*='DivVideoContainer']") ||
        document.querySelector("[class*='TheaterContainer']")
      );
      if (hasModal) return true;
      // /foryou veya /following gibi tam ekran dikey akis
      if (path.startsWith("/foryou") || path.startsWith("/following") || path.startsWith("/explore")) {
        const v = findActiveVideo();
        if (!v) return false;
        const rect = v.getBoundingClientRect();
        return rect.height > window.innerHeight * 0.65 && rect.width > 240;
      }
      return false;
    }
    return false;
  }

  function findActiveVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    if (videos.length === 0) return null;

    let best = null;
    let bestScore = -1;
    const vh = window.innerHeight;
    const vw = window.innerWidth;

    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      const visW = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
      const visH = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
      const area = visW * visH;
      if (area < 1500) continue;
      const playingBonus = v.paused ? 0 : 1000000;
      const score = area + playingBonus;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  function getActiveContainer(video) {
    const platform = getPlatform();
    if (platform === "youtube") {
      return (
        document.querySelector("ytd-reel-video-renderer[is-active]") ||
        document.querySelector("#shorts-container") ||
        document.body
      );
    }
    if (platform === "instagram") {
      if (video) {
        const parent = video.closest("div[role='dialog'], article, section");
        if (parent) return parent;
      }
      return document.querySelector("div[role='dialog']") || document.body;
    }
    if (platform === "tiktok") {
      if (video) {
        const parent = video.closest("[data-e2e='recommend-list-item-container'], [class*='DivBrowserModeContainer'], [class*='DivItemContainer'], article");
        if (parent) return parent;
      }
      return document.body;
    }
    return document.body;
  }

  function isSponsoredShort(video) {
    const platform = getPlatform();
    const container = getActiveContainer(video);
    if (!container) return false;

    const adSelectors = [
      ".ad-showing",
      ".ytp-ad-player-overlay",
      ".ytp-ad-module .ytp-ad-preview-container",
      "[class*='ad-badge' i]",
      "[class*='sponsored' i]",
      "[data-e2e='ad-badge']",
      "[data-e2e='ad-tag']",
      "[aria-label*='sponsorlu' i]",
      "[aria-label*='sponsored' i]",
      "[aria-label*='reklam' i]"
    ];

    for (const sel of adSelectors) {
      const el = container.querySelector(sel) || (platform === "youtube" ? document.querySelector(sel) : null);
      if (el && isVisible(el)) return true;
    }

    const badgeCandidates = container.querySelectorAll("span, a, button, div");
    const keywords = ["sponsorlu", "sponsored", "reklam", "promoted", "ücretli ortaklık", "paid promotion"];
    let checked = 0;

    for (const el of badgeCandidates) {
      if (checked > 140) break;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.height > 56) continue;
      const txt = (el.textContent || "").trim().toLowerCase();
      if (!txt || txt.length > 26) continue;
      checked++;

      if (keywords.some((k) => txt === k || txt.startsWith(k + " ") || txt.includes("sponsorlu") || txt.includes("sponsored"))) {
        if (isVisible(el)) return true;
      }
    }

    return false;
  }

  function clickFirstVisible(selectors) {
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      if (btn && !btn.disabled && isVisible(btn)) {
        btn.click();
        return true;
      }
    }
    return false;
  }

  function dispatchKey(key, code, keyCode) {
    const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
    const evtInit = { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true };
    target.dispatchEvent(new KeyboardEvent("keydown", evtInit));
    target.dispatchEvent(new KeyboardEvent("keyup", evtInit));
    if (target !== document) {
      document.dispatchEvent(new KeyboardEvent("keydown", evtInit));
      document.dispatchEvent(new KeyboardEvent("keyup", evtInit));
    }
  }

  function goToNextShort(force = false) {
    if (!settings.enabled || (!force && !isSupportedShortsPage())) return;
    const now = Date.now();
    if (now - lastSwitchTime < 1100) return;
    lastSwitchTime = now;

    clearTimer();
    const platform = getPlatform();

    if (platform === "youtube") {
      const clicked = clickFirstVisible([
        "#navigation-button-down button",
        "button[aria-label*='Sonraki video' i]",
        "button[aria-label*='Next video' i]",
        "ytd-reel-video-renderer[is-active] #navigation-button-down button"
      ]);
      if (!clicked) dispatchKey("ArrowDown", "ArrowDown", 40);
      return;
    }

    if (platform === "instagram") {
      const clicked = clickFirstVisible([
        "button[aria-label*='Sonraki' i]",
        "button[aria-label*='Next' i]",
        "svg[aria-label*='Sonraki' i]",
        "svg[aria-label*='Next' i]"
      ]);
      if (clicked) return;

      // Reels akisinda dikey kaydirma kapsayicisini bul
      const video = findActiveVideo();
      const scroller = video ? findScrollableAncestor(video) : null;
      if (scroller) {
        scroller.scrollBy({ top: scroller.clientHeight * 0.92, behavior: "smooth" });
      }
      dispatchKey("ArrowDown", "ArrowDown", 40);
      return;
    }

    if (platform === "tiktok") {
      const clicked = clickFirstVisible([
        "[data-e2e='arrow-right']",
        "button[data-e2e='arrow-right']",
        "button[aria-label*='Go to next video' i]",
        "button[aria-label*='Sonraki' i]",
        "button[aria-label*='Next' i]"
      ]);
      if (clicked) return;

      dispatchKey("ArrowDown", "ArrowDown", 40);
      const video = findActiveVideo();
      const scroller = video ? findScrollableAncestor(video) : null;
      if (scroller) {
        scroller.scrollBy({ top: scroller.clientHeight * 0.95, behavior: "smooth" });
      }
    }
  }

  function findScrollableAncestor(el) {
    let cur = el.parentElement;
    while (cur && cur !== document.body) {
      const style = getComputedStyle(cur);
      const canScrollY = (style.overflowY === "auto" || style.overflowY === "scroll") && cur.scrollHeight > cur.clientHeight + 100;
      if (canScrollY) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  function clearTimer() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  }

  function restartTimerIfNeeded() {
    clearTimer();
    if (!settings.enabled || settings.mode !== "timer" || !isSupportedShortsPage()) return;
    const video = findActiveVideo();
    if (settings.skipSponsoredShorts && isSponsoredShort(video)) return;
    const delayMs = Math.max(3, Math.min(180, settings.delaySec)) * 1000;
    timerId = setTimeout(() => {
      goToNextShort();
    }, delayMs);
  }

  function onTimeUpdate(e) {
    if (!settings.enabled || settings.mode !== "onEnd" || !isSupportedShortsPage()) return;
    const v = e.target;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0.5) return;
    if (settings.skipSponsoredShorts && isSponsoredShort(v)) return;

    if (v.currentTime >= v.duration - 0.25) {
      goToNextShort();
    }
  }

  function onEnded(e) {
    if (!settings.enabled || settings.mode !== "onEnd" || !isSupportedShortsPage()) return;
    const v = e.target;
    if (settings.skipSponsoredShorts && isSponsoredShort(v)) return;
    goToNextShort();
  }

  function attachVideoListener(video) {
    if (attachedVideo === video) return;
    if (attachedVideo) {
      attachedVideo.removeEventListener("timeupdate", onTimeUpdate);
      attachedVideo.removeEventListener("ended", onEnded);
    }
    attachedVideo = video;
    if (attachedVideo) {
      if (settings.mode === "onEnd" && isSupportedShortsPage()) {
        attachedVideo.loop = false;
      }
      attachedVideo.addEventListener("timeupdate", onTimeUpdate);
      attachedVideo.addEventListener("ended", onEnded);
    }
  }

  function handleSponsoredShorts(video) {
    if (!settings.enabled || !settings.skipSponsoredShorts || !isSupportedShortsPage()) return;
    const now = Date.now();
    if (now - lastSkipTime < 1000) return;

    if (isSponsoredShort(video)) {
      lastSkipTime = now;
      goToNextShort(true);
    }
  }

  function tick() {
    const supported = isSupportedShortsPage();
    const video = findActiveVideo();

    if (supported && video) {
      handleSponsoredShorts(video);
      attachVideoListener(video);
    } else {
      clearTimer();
    }

    if (location.href !== lastUrl) {
      lastUrl = location.href;
      restartTimerIfNeeded();
    }
  }

  loadSettings();
  setInterval(tick, 350);
})();
