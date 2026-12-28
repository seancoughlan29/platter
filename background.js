// Clicking the toolbar icon opens the turntable, on the second monitor if there is one.
chrome.action.onClicked.addListener(async (tab) => {
  const url = chrome.runtime.getURL('app.html');
  const open = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
  if (open.length) {
    await chrome.windows.update(open[0].windowId, { focused: true });
    return;
  }
  let place = { width: 1280, height: 800 };
  try {
    const displays = await chrome.system.display.getInfo();
    const here = tab ? await chrome.windows.get(tab.windowId) : null;
    const inside = (d) => here &&
      here.left + here.width / 2 >= d.bounds.left && here.left + here.width / 2 < d.bounds.left + d.bounds.width &&
      here.top + here.height / 2 >= d.bounds.top && here.top + here.height / 2 < d.bounds.top + d.bounds.height;
    const target = displays.find((d) => displays.length > 1 && !inside(d));
    if (target) {
      const { left, top, width, height } = target.workArea;
      place = { left, top, width, height };
    }
  } catch { /* fall back to a normal window */ }
  await chrome.windows.create({ url, type: 'popup', ...place });
});
