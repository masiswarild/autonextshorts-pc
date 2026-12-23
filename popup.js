const enabledEl = document.getElementById("enabled");
const skipSponsoredEl = document.getElementById("skipSponsoredShorts");
const modeEl = document.getElementById("mode");
const delaySecEl = document.getElementById("delaySec");
const delayLabelEl = document.getElementById("delayLabel");
const delayBoxEl = document.getElementById("delayBox");
const statusEl = document.getElementById("status");

function updateDelayVisibility() {
  delayBoxEl.style.display = modeEl.value === "timer" ? "flex" : "none";
}

function showSaved() {
  statusEl.textContent = "Kaydedildi.";
  setTimeout(() => {
    statusEl.textContent = "Ayarlar hazır.";
  }, 1200);
}

chrome.storage.sync.get(["enabled", "skipSponsoredShorts", "mode", "delaySec"], (res) => {
  enabledEl.checked = typeof res.enabled === "boolean" ? res.enabled : true;
  skipSponsoredEl.checked = typeof res.skipSponsoredShorts === "boolean" ? res.skipSponsoredShorts : true;
  modeEl.value = res.mode === "timer" ? "timer" : "onEnd";
  const d = typeof res.delaySec === "number" ? res.delaySec : 15;
  delaySecEl.value = d;
  delayLabelEl.textContent = d;
  updateDelayVisibility();
});

enabledEl.addEventListener("change", () => {
  chrome.storage.sync.set({ enabled: enabledEl.checked }, showSaved);
});

skipSponsoredEl.addEventListener("change", () => {
  chrome.storage.sync.set({ skipSponsoredShorts: skipSponsoredEl.checked }, showSaved);
});

modeEl.addEventListener("change", () => {
  updateDelayVisibility();
  chrome.storage.sync.set({ mode: modeEl.value }, showSaved);
});

delaySecEl.addEventListener("input", () => {
  delayLabelEl.textContent = delaySecEl.value;
});

delaySecEl.addEventListener("change", () => {
  chrome.storage.sync.set({ delaySec: Number(delaySecEl.value) }, showSaved);
});
