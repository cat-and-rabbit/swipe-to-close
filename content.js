(() => {
  if (window !== window.top || !globalThis.navigation?.currentEntry) return;
  const { BackGesture, backCommand, QUIET_MS, SETTLE_MS } = SwipeGesture;
  const initialKey = navigation.currentEntry.key;
  const initialLength = history.length;
  const gesture = new BackGesture();
  let rootKey = null;
  let blankStart = false;
  let quietTimer, settleTimer, activationTimer;
  let syncing = false;
  let gestureId = 0;
  let gestureStartedAt = 0;
  let inFlight = false;
  let suppressed = false;
  const atRoot = () => rootKey && navigation.currentEntry?.key === rootKey;
  const send = message => chrome.runtime.sendMessage(message);

  function reset() {
    clearTimeout(quietTimer);
    clearTimeout(settleTimer);
    settleTimer = null;
    gesture.reset();
    gestureStartedAt = 0;
    gestureId++;
  }
  async function sync() {
    if (syncing) return;
    syncing = true;
    try {
      for (const delay of [0, 50, 150, 400, 1000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const result = await send({ type: 'sync', initialKey, initialLength });
        if (result?.status !== 'pending') { rootKey = result?.rootKey || null; blankStart = !!result?.blankStart; break; }
      }
    } catch { rootKey = null; }
    finally { syncing = false; }
  }

  // Even at the edge, a horizontal scroller owns the whole gesture.
  function horizontalOwner(event) {
    for (const element of event.composedPath()) {
      if (!(element instanceof Element)) continue;
      const style = getComputedStyle(element);
      if (element.scrollWidth > element.clientWidth + 2 &&
          (/auto|scroll|overlay/.test(style.overflowX) ||
           (element === document.scrollingElement && !/hidden|clip/.test(style.overflowX)))) return true;
      if (element.matches('input[type="range"], [role="slider"], canvas, video')) return true;
    }
    return false;
  }
  function suppressUntilQuiet() {
    suppressed = true;
    reset();
    clearTimeout(activationTimer);
    activationTimer = setTimeout(() => { suppressed = false; }, 250);
  }
  const closable = () => !inFlight && !suppressed && atRoot() && document.visibilityState === 'visible';
  async function requestClose(startedAt) {
    if (!closable()) return;
    inFlight = true;
    try { await send({ type: 'close', key: rootKey, gestureId, startedAt }); }
    catch { rootKey = null; }
    finally { inFlight = false; suppressUntilQuiet(); }
  }
  function close() {
    if (gesture.qualifies()) return requestClose(gestureStartedAt);
  }
  function editableFocus() {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    if (!(element instanceof Element)) return false;
    if (element.isContentEditable || element.matches('textarea, select')) return true;
    return element.matches('input') &&
      !/^(button|checkbox|radio|submit|reset|range|color|file|image|hidden)$/i.test(element.type);
  }
  // Keyboard shortcuts and the mouse back button. A page that handles the input itself
  // (preventDefault) keeps it, even if its listener runs after this one.
  function onBackCommand(event) {
    if (!event.isTrusted || event.defaultPrevented || !closable()) return;
    if (!backCommand(event, event.type === 'keydown' && editableFocus())) return;
    const startedAt = Date.now();
    if (blankStart) {
      // The blank new-tab entry before the root: Chrome would navigate there once
      // dispatch ends, so decide now, as the wheel path does.
      if (event.cancelable) event.preventDefault();
      requestClose(startedAt);
    } else {
      // Nothing to go back to: wait for the page's own listeners to finish first.
      setTimeout(() => { if (!event.defaultPrevented) requestClose(startedAt); }, 0);
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.type === 'confirmClose') {
      respond({ confirmed: inFlight && !suppressed && message.gestureId === gestureId &&
        message.key === navigation.currentEntry?.key && atRoot() && document.visibilityState === 'visible' && document.hasFocus() });
    }
  });
  window.addEventListener('wheel', event => {
    if (!event.isTrusted) return;
    if (!atRoot() || document.visibilityState !== 'visible') { reset(); return; }
    const blocked = event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || horizontalOwner(event);
    // At our verified root, stop Chrome starting its native back animation first.
    // This also covers a preceding new-tab/about:blank entry. Elsewhere we never cancel.
    if (!blocked && event.deltaX < 0 && -event.deltaX > Math.abs(event.deltaY) * 1.3 && event.cancelable) event.preventDefault();
    if (suppressed) { suppressUntilQuiet(); return; }
    if (!gestureStartedAt) gestureStartedAt = Date.now();
    const settling = gesture.add({ x: event.deltaX, y: event.deltaY, time: performance.now(), blocked });
    clearTimeout(quietTimer);
    if (!gesture.qualifies()) { clearTimeout(settleTimer); settleTimer = null; }
    if (settling && !settleTimer) settleTimer = setTimeout(close, SETTLE_MS);
    quietTimer = setTimeout(() => { if (gesture.qualifies()) close(); else reset(); }, QUIET_MS);
  }, { passive: false });

  window.addEventListener('keydown', onBackCommand);
  window.addEventListener('mouseup', onBackCommand);

  navigation.addEventListener('navigate', event => {
    if (event.navigationType === 'replace') {
      // The page may redirect before the asynchronous initial sync has answered.
      send({ type: 'replaceRoot', key: navigation.currentEntry?.key, url: event.destination.url }).catch(() => {});
    } else send({ type: 'cancelReplacement' }).catch(() => {});
    reset();
  });
  navigation.addEventListener('navigateerror', () => send({ type: 'cancelReplacement' }).catch(() => {}));
  navigation.addEventListener('currententrychange', reset);
  window.addEventListener('pageshow', () => { reset(); sync(); });
  window.addEventListener('pagehide', () => { reset(); rootKey = null; });
  document.addEventListener('visibilitychange', () => {
    suppressUntilQuiet();
    if (document.visibilityState === 'visible') sync();
  });
  sync();
})();
