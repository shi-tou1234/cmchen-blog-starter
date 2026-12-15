/**
 * Electron 桌面壳主进程：
 * - 启动时用 serve-handler 在回环地址托管打包内的离线快照（dist/），窗口先显示本地内容
 * - 同时探测线上站点（ONLINE_URL）：可达且用户未开始阅读时切到线上，否则在页面底部提示可手动切换
 * - 离线阅读期间定期重探线上；所有外部导航限制为安全的 http/https 地址
 */
import { app, BrowserWindow, net } from 'electron';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import serveHandler from 'serve-handler';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');
// 窗口/任务栏图标（打包后 exe 图标由 electron-builder 内嵌，这里兜底开发模式）
const ICON = fs.existsSync(path.join(__dirname, 'icon.png'))
  ? path.join(__dirname, 'icon.png')
  : undefined;

// 优先在线（新文章即时可见），断网回落到打包时内置的离线快照。
// 可用环境变量 DESKTOP_ONLINE_URL 覆盖（如换自定义域名）。
const ONLINE_URL = process.env.DESKTOP_ONLINE_URL || 'https://shi-tou1234.github.io/cmchen-blog-starter/';
const PROBE_TIMEOUT_MS = 5000;
const RECOVERY_PROBE_INTERVAL_MS = 15000;

// 出网请求只允许 http/https，且拒绝环回/内网/保留地址
function assertSafeHttpUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`仅支持 http/https：${url.protocol}`);
  }
  const h = url.hostname;
  if (
    h === 'localhost' ||
    /^(127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    throw new Error(`不允许环回/内网地址：${h}`);
  }
  return url;
}

// 只绑回环地址：离线快照完全本地托管，不对外暴露端口
function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      serveHandler(req, res, { public: DIST_DIR }).catch(() => {
        res.statusCode = 500;
        res.end('static server error');
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function probeOnline() {
  try {
    const url = assertSafeHttpUrl(ONLINE_URL);
    const res = await net.fetch(url, {
      method: 'HEAD',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.ok) {
      console.log(`[desktop] 在线模式: ${url} (HTTP ${res.status})`);
      return url.toString();
    }
    console.log(`[desktop] 线上响应异常 HTTP ${res.status}，转离线`);
    return null;
  } catch (err) {
    console.log(`[desktop] 线上不可达（${err?.cause?.code || err?.name || err.message}），转离线`);
    return null;
  }
}

function showDesktopNotice(contents, localOrigin, text, switchUrl) {
  return contents.executeJavaScript(`(() => {
    if (location.origin !== ${JSON.stringify(localOrigin)}) return;
    window.__desktopNotice = ${JSON.stringify({ text, switchUrl })};
    if (!window.__mountDesktopNotice) {
      window.__mountDesktopNotice = () => {
        const { text, switchUrl } = window.__desktopNotice;
        document.getElementById('desktop-mode-notice')?.remove();
        if (!document.body) return;
        const bar = document.createElement('div');
        bar.id = 'desktop-mode-notice';
        bar.setAttribute('role', 'status');
        bar.style.cssText = 'position:fixed;left:50%;bottom:1rem;transform:translateX(-50%);z-index:2147483647;max-width:92vw;padding:.4rem .8rem;border-radius:999px;background:rgba(0,0,0,.78);color:#fff;font:12px/1.5 sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.25)';
        bar.textContent = text;
        if (switchUrl) {
          const link = document.createElement('a');
          link.href = switchUrl;
          link.setAttribute('data-astro-reload', '');
          link.style.cssText = 'margin-left:.6rem;color:inherit;text-underline-offset:2px';
          link.textContent = '切换到在线版';
          bar.appendChild(link);
        }
        document.body.appendChild(bar);
      };
      document.addEventListener('astro:after-swap', window.__mountDesktopNotice);
      try { window.__desktopUserActive = sessionStorage.getItem('__desktopUserActive') === '1'; }
      catch { window.__desktopUserActive = false; }
      ['scroll', 'keydown', 'pointerdown', 'wheel'].forEach((type) => {
        window.addEventListener(type, () => {
          window.__desktopUserActive = true;
          try { sessionStorage.setItem('__desktopUserActive', '1'); } catch {}
        }, { passive: true, once: true });
      });
    }
    window.__mountDesktopNotice();
  })()`);
}

const ERR_ABORTED = -3;
function isAbortError(error) {
  if (!error) return false;
  return error.code === ERR_ABORTED || error.name === 'AbortError' ||
    /ERR_ABORTED|ERR_ABORTED \(-3\)|aborted/i.test(String(error.message || ''));
}

async function createWindow() {
  let server = null;
  let localUrl = null;
  const snapshotPath = path.join(DIST_DIR, 'index.html');
  const snapshotAvailable = fs.existsSync(snapshotPath);

  // 先把可读内容交给用户：有快照就直接起本地服务，不再在窗口创建前等待探测。
  // 本地服务启动失败不能挡住可用的在线版，降级为「无离线快照」继续走在线分支。
  if (snapshotAvailable) {
    try {
      const started = await startStaticServer();
      server = started.server;
      localUrl = `http://127.0.0.1:${started.port}/`;
      console.log(`[desktop] 先用离线快照启动: ${localUrl}`);
    } catch (error) {
      console.warn('[desktop] 本地服务启动失败，改走在线:', error?.message || error);
    }
  }

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'cmchen blog',
    icon: ICON,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const contents = win.webContents;
  const originOf = (url) => URL.canParse(url) ? new URL(url).origin : null;
  const localOrigin = localUrl && originOf(localUrl);
  const switchUrl = localUrl && new URL('/__desktop-switch-online', localUrl).href;
  const onlineOrigin = originOf(ONLINE_URL);
  const builtAt = localUrl && fs.statSync(snapshotPath, { throwIfNoEntry: false })?.mtime;
  const offlineText = builtAt ? `离线快照 · 构建于 ${builtAt.toLocaleString('zh-CN')}` : '离线快照';
  let detectedUrl = null;
  let onlineActive = false;
  let navSeq = 0;
  let navigation = null;
  let documentUrl = null;
  let recoveryTimer = null;
  let probing = false;
  let closed = false;

  const isCurrent = (seq) => !closed && seq === navSeq;
  const isLocal = (url) => !!localOrigin && originOf(url) === localOrigin;
  const isReadingOffline = () => !closed && isLocal(contents.getURL()) &&
    (!navigation || isLocal(navigation.url));
  const mountNotice = async () => {
    if (!isReadingOffline()) return;
    const text = detectedUrl ? '线上已可访问，当前仍是离线快照' : offlineText;
    await showDesktopNotice(contents, localOrigin, text, detectedUrl ? switchUrl : null)
      .catch(() => { /* 导航中的文档可能已销毁 */ });
  };

  const stopRecovery = () => {
    clearTimeout(recoveryTimer);
    recoveryTimer = null;
  };
  const scheduleRecovery = () => {
    if (recoveryTimer || probing || detectedUrl || !isReadingOffline()) return;
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      void checkOnline();
    }, RECOVERY_PROBE_INTERVAL_MS);
  };

  const beginNavigation = (url, controlled) => {
    navigation = { seq: ++navSeq, url, controlled, started: false, fromOnline: onlineActive };
    return navigation;
  };
  const load = async (url) => {
    const operation = beginNavigation(url, true);
    try {
      await win.loadURL(url);
      return { seq: operation.seq };
    } catch (error) {
      return { seq: operation.seq, error, cancelled: isAbortError(error) };
    } finally {
      if (navigation === operation) navigation = null;
    }
  };

  const fallbackToLocal = async (seq, offlineUrl, reason) => {
    if (!isCurrent(seq) || !offlineUrl) return;
    detectedUrl = null;
    console.warn(`[desktop] ${reason}，回落离线快照: ${offlineUrl}`);
    const result = await load(offlineUrl);
    if (!isCurrent(result.seq) || result.cancelled) return;
    if (result.error) console.error('[desktop] 回落离线快照失败:', result.error);
    scheduleRecovery();
  };
  const switchToOnline = async (url, offlineUrl) => {
    stopRecovery();
    const result = await load(url);
    if (!isCurrent(result.seq) || result.cancelled) return;
    if (!result.error) {
      onlineActive = originOf(contents.getURL()) === onlineOrigin;
      return;
    }
    if (!offlineUrl) throw result.error;
    await fallbackToLocal(result.seq, offlineUrl, `切换在线失败（${result.error.message}）`);
  };
  async function checkOnline(autoSeq) {
    if (probing || !isReadingOffline()) return;
    stopRecovery();
    probing = true;
    try {
      const detected = await probeOnline();
      if (!detected || !isReadingOffline()) return;
      detectedUrl = detected;
      if (isCurrent(autoSeq)) {
        const active = await contents.executeJavaScript('window.__desktopUserActive === true').catch(() => true);
        if (!active && isCurrent(autoSeq) && isReadingOffline()) {
          await switchToOnline(detected, contents.getURL());
          return;
        }
      }
      await mountNotice();
    } finally {
      probing = false;
      scheduleRecovery();
    }
  }

  contents.on('console-message', (event) => {
    const { level, message, sourceId, line } = event;
    if (level >= 2 || /error|failed/i.test(message)) {
      console.log(`[renderer:${level}] ${message} @ ${sourceId}:${line}`);
    }
  });
  contents.on('did-finish-load', () => {
    console.log(`[desktop] 已加载: ${contents.getTitle()} (${contents.getURL()})`);
    void mountNotice();
    scheduleRecovery();
  });
  contents.on('will-navigate', (event, url) => {
    if (!switchUrl || (event.url ?? url) !== switchUrl) return;
    event.preventDefault();
    if (!detectedUrl || !isReadingOffline()) return;
    const seq = navSeq;
    // 先让 Electron 完成对本地入口的取消，再由主进程加载已探测的地址。
    queueMicrotask(() => {
      if (isCurrent(seq) && detectedUrl && isReadingOffline()) {
        void switchToOnline(detectedUrl, contents.getURL());
      }
    });
  });
  contents.on('did-start-navigation', (event, url, sameDocument, isMainFrame) => {
    url = event.url ?? url;
    if (!(event.isMainFrame ?? isMainFrame) || url === switchUrl) return;
    if (event.isSameDocument ?? sameDocument) return;
    if (!isLocal(url)) stopRecovery();
    // loadURL 已分配序号；其首个导航事件不能再次递增，否则操作会自行失效。
    if (navigation?.controlled && !navigation.started && navigation.url === url) {
      navigation.started = true;
    } else {
      beginNavigation(url, false);
    }
  });
  contents.on('did-redirect-navigation', (event, url, _sameDocument, isMainFrame) => {
    if ((event.isMainFrame ?? isMainFrame) && navigation) navigation.url = event.url ?? url;
  });
  contents.on('did-navigate', (_event, url) => {
    documentUrl = url;
    onlineActive = originOf(url) === onlineOrigin;
    if (navigation && !navigation.controlled && navigation.url === url) navigation = null;
  });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    // Astro 初始化也会 replaceState；仅地址真的变化才算新的阅读意图。
    if (!isMainFrame || documentUrl === url) return;
    documentUrl = url;
    const switching = navigation?.controlled && !isLocal(navigation.url) && isLocal(url);
    navSeq += 1;
    navigation = null;
    if (switching) contents.stop();
    void mountNotice();
    scheduleRecovery();
  });
  contents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
    const operation = navigation;
    // loadURL 的错误由自己的 Promise 处理；这里只处理当前普通在线站内导航。
    if (!isMainFrame || code === ERR_ABORTED || !operation || operation.controlled || operation.url !== failedUrl) return;
    navigation = null;
    if (operation.fromOnline && originOf(failedUrl) === onlineOrigin) {
      void fallbackToLocal(operation.seq, localUrl, `在线加载失败（${code} ${description}）`);
    } else {
      scheduleRecovery();
    }
  });

  win.on('closed', () => {
    closed = true;
    stopRecovery();
    server?.close();
  });

  if (localUrl) {
    const initial = await load(localUrl);
    if (!isCurrent(initial.seq) || initial.cancelled) return;
    if (!initial.error) {
      await mountNotice();
      await checkOnline(initial.seq);
      return;
    }
    console.warn('[desktop] 本地快照加载失败，改走在线:', initial.error);
  }

  // 没有可读快照时，只能尝试在线；等待探测时若已有新导航，不再接管窗口。
  const seq = navSeq;
  const detected = await probeOnline();
  if (!isCurrent(seq)) return;
  if (detected) {
    await switchToOnline(detected, null);
  } else {
    console.error('[desktop] 无可读离线快照且线上不可达：打包前先运行 build:desktop');
    app.exit(1);
  }
}

app.whenReady().then(createWindow).catch((err) => {
  console.error('[desktop] 启动失败:', err);
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
